// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  CACHEABLE_PREFIX, GISAEYORYEONG_KNOWLEDGE, draftSchema, draftTask, keywordsSchema, keywordsTask, reviewTask, runTask,
  sentencePairTask, styleGuideTask, toAnthropicSchema, validateSchema, virtualStudentsTask,
  type Provider, type GenerateJSONParams,
} from '../../src/ai';

const questions = [{ no: 1, text: '가장 기억에 남는 활동은?' }, { no: 2, text: '어려웠던 점은?' }];
const students = [
  { label: '학생 A', answers: [{ no: 1, text: '전기회로 실험' }, { no: 2, text: '그래프 해석' }] },
  { label: '학생 B', answers: [{ no: 1, text: '모둠 발표' }, { no: 2, text: '역할 나누기' }] },
];

function fakeProvider(data: unknown): Provider & { last?: GenerateJSONParams } {
  const p: Provider & { last?: GenerateJSONParams } = {
    id: 'anthropic',
    model: 'fake',
    async generateJSON<T>(params: GenerateJSONParams) {
      p.last = params;
      const errs = validateSchema(params.schema, data);
      if (errs.length) throw new Error(errs.join('; '));
      return { data: data as T, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }, model: 'fake' };
    },
  };
  return p;
}

describe('지식 문서', () => {
  it('필수 조항이 들어 있고 고정 문자열', () => {
    for (const needle of ['명사형 어미', '특수문자', 'AI를 활용하여 생성한 자료', '자기평가서', '학교명, 재단명', '1･2를 합산하여 500자', '3Byte', '동아리활동 영역은']) {
      expect(GISAEYORYEONG_KNOWLEDGE).toContain(needle);
    }
    expect(CACHEABLE_PREFIX.startsWith(GISAEYORYEONG_KNOWLEDGE)).toBe(true);
  });
});

describe('스키마', () => {
  it('Anthropic용 변환은 개수 제약만 빼고 필드 이름은 보존', () => {
    const s = toAnthropicSchema({ type: 'object', properties: { minItems: { type: 'array', minItems: 1, items: { type: 'string' } } }, required: ['minItems'], additionalProperties: false });
    expect(s).toEqual({ type: 'object', properties: { minItems: { type: 'array', items: { type: 'string' } } }, required: ['minItems'], additionalProperties: false });
  });
  it('모든 객체에 additionalProperties:false', () => {
    const walk = (n: unknown): void => {
      if (n && typeof n === 'object') {
        const o = n as Record<string, unknown>;
        if (o.type === 'object') expect(o.additionalProperties).toBe(false);
        Object.values(o).forEach(walk);
      }
    };
    for (const t of [keywordsTask, virtualStudentsTask, sentencePairTask, styleGuideTask, draftTask, reviewTask]) {
      walk(t.build({ mode: 'subject', subjectName: '통합과학', questions, students, competencyOrder: ['a'], student: { label: '가상 학생 1', competencies: [], answers: [] }, competency: 'a', chosenSentences: [], rejectedSentences: [], pastWritings: [], requests: [], styleGuide: '', targetBytes: 750, maxBytes: 1500, draft: '' } as never).schema);
    }
  });
  it('역량 후보는 근거 수에 따라 0개·1개·여럿을 받음', () => {
    const one = { id: 1, name: 'x', description: 'd', action: '비교', criterion: '증감', coreCompetency: '공동체 역량', examples: [{ student: '학생 A', questionNo: 1, quote: 'q' }] };
    expect(validateSchema(keywordsSchema, { candidates: [] })).toEqual([]);
    expect(validateSchema(keywordsSchema, { candidates: [one] })).toEqual([]);
    expect(validateSchema(keywordsSchema, { candidates: Array.from({ length: 15 }, (_, i) => ({ ...one, id: i + 1, name: `x${i}` })) })).toEqual([]);
    expect(validateSchema(keywordsSchema, { candidates: Array.from({ length: 20 }, (_, i) => ({ ...one, id: i + 1, name: `x${i}` })) })).toEqual([]);
    expect(validateSchema(keywordsSchema, { candidates: [{ ...one, coreCompetency: '없는 역량' }] }).join()).toContain('허용 값');
  });
});

describe('작업 실행과 규칙 검사', () => {
  it('runTask는 캐시 앞부분과 작업별 effort를 넘김', async () => {
    const p = fakeProvider({ guide: { endings: ['~함'], sentenceLength: '40~60자', structure: '장면 → 행동', avoid: [], requestRules: [] }, text: '지침' });
    await runTask(p, styleGuideTask, { mode: 'subject', subjectName: '통합과학', chosenSentences: ['실험을 설계함.'], pastWritings: [], requests: [] });
    expect(p.last?.cacheable).toBe(CACHEABLE_PREFIX);
    expect(p.last?.effort).toBe('medium');
    expect(p.last?.user).toContain('실험을 설계함.');
  });
  it('키워드: 역량 이름 겹침은 규칙 오류', async () => {
    const one = { id: 1, name: '같음', description: 'd', action: '비교', criterion: '증감', coreCompetency: '공동체 역량', examples: [{ student: '학생 A', questionNo: 1, quote: '실험' }] };
    const p = fakeProvider({ candidates: Array.from({ length: 16 }, () => one) });
    const err = await runTask(p, keywordsTask, { mode: 'subject', subjectName: '통합과학', questions, students }).catch((e) => e);
    expect(err.kind).toBe('schema');
    expect(p.last?.effort).toBe('low');
  });
  it('가상 학생: 한 학생 응답 통째로 쓰기·같은 조합은 거부', async () => {
    const vs = (label: string, comps: string[], src: string[], answers = students[0].answers.map((a) => ({ questionNo: a.no, text: a.text, sourceStudents: src }))) => ({ label, competencies: comps, answers });
    const bad = { students: [vs('가상 학생 1', ['a', 'b', 'c'], ['학생 A']), vs('가상 학생 2', ['a', 'b', 'c'], ['학생 A', '학생 B']), vs('가상 학생 3', ['a', 'b', 'd'], ['학생 A', '학생 B'])] };
    const err = await runTask(fakeProvider(bad), virtualStudentsTask, { mode: 'subject', subjectName: '통합과학', questions, students, competencyOrder: ['a', 'b', 'c', 'd'] }).catch((e) => e);
    expect(err.details.join('\n')).toMatch(/조합이 같은/);
    expect(err.details.join('\n')).toMatch(/한 학생 응답만/);
    expect(err.details.join('\n')).toMatch(/학생 A의 응답을 그대로/);
  });
  it('문장 두 표현: 떨어진 표현 재사용 거부, 요청·다듬기 대상 전달', async () => {
    const student = { label: '가상 학생 1', competencies: ['a'], answers: [{ questionNo: 1, text: '실험', sourceStudents: ['학생 A', '학생 B'] }] };
    const input = { mode: 'subject' as const, subjectName: '통합과학', student, competency: 'a', chosenSentences: [], rejectedSentences: ['떨어진 문장임.'], request: '더 짧게', refineFrom: '고른 문장임.' };
    const err = await runTask(fakeProvider({ options: [{ text: '떨어진  문장임.', evidenceQuestionNos: [1], compliance: [] }, { text: '새 문장임.', evidenceQuestionNos: [1], compliance: [] }] }), sentencePairTask, input).catch((e) => e);
    expect(err.details).toContain('떨어진 표현을 다시 씀');
    const kept = [{ request: '더 짧게', kept: true, how: '줄임' }];
    const p = fakeProvider({ options: [{ text: '고른 문장을 살펴봄.', evidenceQuestionNos: [1], compliance: kept }, { text: '고른 문장을 확인함.', evidenceQuestionNos: [1], compliance: kept }] });
    await runTask(p, sentencePairTask, input);
    expect(p.last?.user).toContain('더 짧게');
    expect(p.last?.user).toContain('고른 문장임.');
    expect(p.last?.user).toContain('떨어진 문장임.');
  });
  it('초안: 분량·말투가 프롬프트에 들어가고, 부족 판정은 문장 없음', async () => {
    const p = fakeProvider({ status: 'insufficient', evidencedCompetencies: [], selected: [], sentences: [], insufficientReason: '응답이 짧음', compliance: [] });
    const res = await runTask(p, draftTask, { mode: 'subject', subjectName: '통합과학', questions, student: students[0], competencyOrder: ['a'], styleGuide: '~함으로 끝냄', targetBytes: 750, maxBytes: 900 });
    expect(res.data.status).toBe('insufficient');
    expect(p.last?.system).toContain('750바이트');
    expect(p.last?.system).toContain('900바이트');
    expect(p.last?.user).toContain('~함으로 끝냄');
    const good = fakeProvider({ status: 'ok', evidencedCompetencies: [{ name: 'a', reason: '실험 결과를 그래프로 해석함', questionNos: [2] }], selected: ['a'], sentences: [{ text: '그래프를 해석함.', questionNos: [2] }], insufficientReason: '', compliance: [] });
    const ok = await runTask(good, draftTask, { mode: 'subject', subjectName: '통합과학', questions, student: students[0], competencyOrder: ['a'], styleGuide: '', targetBytes: 750, maxBytes: 900 });
    expect(ok.data.evidencedCompetencies[0]!.reason).toBe('실험 결과를 그래프로 해석함');
    expect(good.last?.system).toContain('reason');
    const noReason = fakeProvider({ status: 'ok', evidencedCompetencies: [{ name: 'a', reason: ' ', questionNos: [2] }, { name: 'z', reason: 'r', questionNos: [7] }], selected: ['a'], sentences: [{ text: '함.', questionNos: [2] }], insufficientReason: '', compliance: [] });
    const err2 = await runTask(noReason, draftTask, { mode: 'subject', subjectName: '통합과학', questions, student: students[0], competencyOrder: ['a'], styleGuide: '', targetBytes: 750, maxBytes: 900 }).catch((e) => e);
    expect(err2.details).toEqual(expect.arrayContaining(['a: 이유가 비어 있음', '순서 목록에 없는 역량 z', 'z: 없는 문항 번호 7']));
    // 스키마: reason이 빠지면 형식 오류
    expect(validateSchema(draftSchema, { status: 'ok', evidencedCompetencies: [{ name: 'a', questionNos: [1] }], selected: [], sentences: [], insufficientReason: '', compliance: [] }).join()).toContain('reason: 빠짐');
    const bad = fakeProvider({ status: 'ok', evidencedCompetencies: [], selected: ['a'], sentences: [{ text: '함.', questionNos: [9] }], insufficientReason: '', compliance: [] });
    const err = await runTask(bad, draftTask, { mode: 'subject', subjectName: '통합과학', questions, student: students[0], competencyOrder: ['a'], styleGuide: '', targetBytes: 750, maxBytes: 900 }).catch((e) => e);
    expect(err.details).toContain('없는 문항 번호 9');
  });
  it('검수: 초안에 없는 구절 인용은 거부, 정상 결과 통과', async () => {
    const input = { mode: 'club' as const, subjectName: '방송반', questions, student: students[1], draft: '모둠 발표에서 역할을 나누어 진행함.' };
    const err = await runTask(fakeProvider({ violations: [{ quote: '없는 말', clause: '1-3', reason: 'r', suggestion: 's' }], evidenceIssues: [] }), reviewTask, input).catch((e) => e);
    expect(err.kind).toBe('schema');
    const ok = await runTask(fakeProvider({ violations: [], evidenceIssues: [{ quote: '역할을 나누어', type: 'exaggerated', reason: 'r', suggestion: 's' }] }), reviewTask, input);
    expect(ok.data.evidenceIssues).toHaveLength(1);
  });
});
