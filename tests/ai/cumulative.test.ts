// @vitest-environment node
// 누적 맥락 조항(접수 4): 요청 누적, 반영 확인표 거부·재요청, 최소 변경 거부, 다음 학생으로 이어짐, 초안에 샘플 원문·요청 전체.
import { describe, expect, it } from 'vitest';
import {
  MIN_REFINE_WORD_SIMILARITY, draftTask, runTask, sentencePairTask, styleGuideTask, validateSchema,
  type GenerateJSONParams, type Provider, type SentencePairInput,
} from '../../src/ai';

/** 차례대로 답하는 가짜 프로바이더. 모든 호출을 남김. */
function seqProvider(replies: unknown[]): Provider & { calls: GenerateJSONParams[] } {
  const calls: GenerateJSONParams[] = [];
  return {
    id: 'anthropic',
    model: 'fake',
    calls,
    async generateJSON<T>(params: GenerateJSONParams) {
      calls.push(params);
      const data = replies[Math.min(calls.length - 1, replies.length - 1)];
      const errs = validateSchema(params.schema, data);
      if (errs.length) throw new Error(errs.join('; '));
      return { data: data as T, usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 }, model: 'fake' };
    },
  };
}

const student = {
  label: '가상 학생 1',
  competencies: ['자료 해석력'],
  answers: [{ questionNo: 1, text: '실험 결과를 그래프로 그려 조원들에게 설명했다', sourceStudents: ['학생 A', '학생 B'] }],
};
const questions = [{ no: 1, text: '가장 기억에 남는 활동은?' }];
const base = '실험 결과를 그래프로 나타내고 조원들에게 변화의 이유을 설명함.';

const opt = (text: string, reqs: string[], keptAll = true) => ({
  text,
  evidenceQuestionNos: [1],
  compliance: reqs.map((r, i) => ({ request: r, kept: keptAll || i < reqs.length - 1, how: '반영함' })),
});
const pair = (a: string, b: string, reqs: string[], keptAll = true) => ({ options: [opt(a, reqs, keptAll), opt(b, reqs, keptAll)] });

const input = (over: Partial<SentencePairInput> = {}): SentencePairInput => ({
  mode: 'subject',
  subjectName: '통합과학',
  student,
  questions,
  competency: '자료 해석력',
  chosenSentences: [],
  rejectedSentences: [],
  refineFrom: base,
  ...over,
});

describe('문장 다듬기: 요청 누적', () => {
  it('요청 세 번 누적: 세 번째 호출에 앞 두 요청이 순서대로 들어감', async () => {
    const r = ['더 짧게', '「설명함」 대신 「풀어 말함」으로', '그래프 장면을 살려'];
    const p = seqProvider([
      pair('실험 결과를 그래프로 나타내고 변화의 이유을 설명함.', '실험 결과를 그래프로 나타내고 그 변화의 이유을 설명함.', r.slice(0, 1)),
      pair('실험 결과를 그래프로 나타내고 변화의 이유을 풀어 말함.', '실험 결과를 그래프로 나타내고 그 변화의 이유을 풀어 말함.', r.slice(0, 2)),
      pair('실험 결과를 그래프로 그려 나타내고 변화의 이유을 풀어 말함.', '실험 결과를 그래프로 그려 보이고 그 변화의 이유을 풀어 말함.', r),
    ]);
    for (let i = 1; i <= 3; i++) {
      await runTask(p, sentencePairTask, input({ requests: r.slice(0, i) }));
    }
    expect(p.calls).toHaveLength(3);
    const third = p.calls[2]!.user;
    const at = r.map((x) => third.indexOf(x));
    expect(at.every((x) => x >= 0)).toBe(true);
    expect(at[0]! < at[1]! && at[1]! < at[2]!).toBe(true);
    expect(third).toContain('1. 더 짧게');
    expect(third).toContain('3. 그래프 장면을 살려');
    // 응답 원문과 문항 글
    expect(third).toContain('실험 결과를 그래프로 그려 조원들에게 설명했다');
    expect(third).toContain('가장 기억에 남는 활동은?');
    // 부딪칠 때만 최신 우선 규칙
    expect(p.calls[2]!.system).toContain('부딪칠 때만 더 뒤(최신) 요청을 따르고');
  });

  it('예전 request 칸도 요청 목록 끝에 붙음', async () => {
    const p = seqProvider([pair(base.replace('설명함', '풀어 말함'), base.replace('설명함', '밝힘'), ['더 짧게', '끝을 바꿔'])]);
    await runTask(p, sentencePairTask, input({ requests: ['더 짧게'], request: '끝을 바꿔' }));
    expect(p.calls[0]!.user).toMatch(/1\. 더 짧게\n2\. 끝을 바꿔/);
  });

  it('고른 표현 이력과 떨어진 표현이 함께 감', async () => {
    const p = seqProvider([pair(base.replace('설명함', '풀어 말함'), base.replace('설명함', '밝힘'), ['더 짧게'])]);
    await runTask(p, sentencePairTask, input({
      requests: ['더 짧게'],
      rejectedSentences: ['떨어진 표현임.'],
      choiceTrail: [{ chosen: '처음 고른 표현임.', notChosen: ['처음 안 고른 표현임.'] }, { chosen: base, notChosen: ['둘째 안 고른 표현임.'], request: '더 짧게' }],
    }));
    const u = p.calls[0]!.user;
    for (const x of ['떨어진 표현임.', '처음 고른 표현임.', '처음 안 고른 표현임.', '둘째 안 고른 표현임.', '요청 「더 짧게」 뒤 고름']) expect(u).toContain(x);
  });
});

describe('문장 다듬기: 받지 않고 다시 요청', () => {
  it('반영표에 false가 있으면 받지 않고 한 번 더 요청, 이유를 붙여 보냄', async () => {
    const r = ['더 짧게', '끝을 「드러남」으로'];
    const good = pair('실험 결과를 그래프로 나타내고 변화의 이유을 설명하는 모습이 드러남.', '실험 결과를 그래프로 나타내고 그 변화의 이유을 설명하는 힘이 드러남.', r);
    const p = seqProvider([pair(base, `${base} 또`, r, false), good]);
    const res = await runTask(p, sentencePairTask, input({ requests: r }));
    expect(p.calls).toHaveLength(2);
    expect(p.calls[1]!.user).toContain('앞 응답을 받지 않은 이유');
    expect(p.calls[1]!.user).toContain('요청을 지키지 않음: 끝을 「드러남」으로');
    expect(res.data).toEqual(good);
    expect(res.usage.inputTokens).toBe(2);
  });

  it('다시 요청해도 어기면 형식 오류로 거부(네 번째는 보내지 않음)', async () => {
    const r = ['더 짧게'];
    const p = seqProvider([pair(base, `${base} 또`, r, false)]);
    const err = await runTask(p, sentencePairTask, input({ requests: r })).catch((e) => e);
    expect(err.kind).toBe('schema');
    expect(err.details.join('\n')).toContain('요청을 지키지 않음: 더 짧게');
    expect(p.calls).toHaveLength(3);
    // 선생님에게 보이는 문장(작업 이름·개발 용어 없음)
    expect(err.message).toBe('요청을 모두 지킨 문장을 만들지 못했습니다. 요청을 줄이거나 바꿔 주세요.');
  });

  it('반영표에서 요청이 빠져도 거부', async () => {
    const p = seqProvider([pair(base.replace('설명함', '밝힘'), base.replace('설명함', '말함'), ['더 짧게'])]);
    const err = await runTask(p, sentencePairTask, input({ requests: ['더 짧게', '쉬운 말로'] })).catch((e) => e);
    expect(err.details.join('\n')).toContain('반영 확인표에 요청이 빠짐: 쉬운 말로');
  });

  it('최소 변경: 고른 글과 너무 다르면 거부·재요청', async () => {
    const r = ['끝을 바꿔'];
    const far = pair('조원과 함께 탐구 보고서를 작성하며 협력하는 태도를 보임.', '조원과 탐구 보고서를 함께 쓰며 협력하는 모습을 보임.', r);
    const near = pair(base.replace('설명함', '풀어 말함'), base.replace('설명함', '밝힘'), r);
    const p = seqProvider([far, near]);
    const res = await runTask(p, sentencePairTask, input({ requests: r }));
    expect(p.calls).toHaveLength(2);
    expect(p.calls[1]!.user).toContain('다듬을 문장에서 너무 많이 바뀜');
    expect(p.calls[1]!.user).toContain(`기준 ${MIN_REFINE_WORD_SIMILARITY}`);
    expect(res.data).toEqual(near);
  });

  it('최신 요청이 「새로 써」면 최소 변경 검사를 하지 않음', async () => {
    const r = ['끝을 바꿔', '완전히 새로 써 줘'];
    const far = pair('조원과 함께 탐구 보고서를 작성하며 협력하는 태도를 보임.', '조원과 탐구 보고서를 함께 쓰며 협력하는 모습을 보임.', r);
    const p = seqProvider([far]);
    await runTask(p, sentencePairTask, input({ requests: r }));
    expect(p.calls).toHaveLength(1);
  });
});

describe('다음 학생으로 이어짐', () => {
  it('앞 학생의 요청·고른 문장이 다음 학생 호출에 들어가고, 반영표도 그 요청을 요구함', async () => {
    const first = ['더 짧게', '끝을 「보임」으로'];
    const p1 = seqProvider([pair('실험 결과를 그래프로 나타내고 이유을 설명하는 모습을 보임.', '실험 결과를 그래프로 나타내고 이유을 설명함을 보임.', first)]);
    const s1 = await runTask(p1, sentencePairTask, input({ requests: first }));
    const chosen1 = s1.data.options[0]!.text;

    // 둘째 학생: 처음 표현(다듬기 아님). 앞 요청은 globalRequests, 앞 문장은 carriedSentences.
    const next = input({
      student: { ...student, label: '가상 학생 2' },
      refineFrom: undefined,
      globalRequests: first,
      carriedSentences: [chosen1],
      requests: ['협업 장면을 넣어'],
    });
    const all = [...first, '협업 장면을 넣어'];
    const missing = pair('조원과 그래프를 함께 그림.', '조원과 그래프를 나누어 그림.', ['협업 장면을 넣어']);
    const ok = pair('조원과 그래프를 함께 그리며 이유을 설명하는 모습을 보임.', '조원과 그래프를 나누어 그리고 이유을 설명함을 보임.', all);
    const p2 = seqProvider([missing, ok]);
    const res = await runTask(p2, sentencePairTask, next);
    const u = p2.calls[0]!.user;
    expect(u).toContain(chosen1);
    expect(u).toMatch(/1\. 더 짧게\n2\. 끝을 「보임」으로\n3\. 협업 장면을 넣어/);
    expect(u).toContain('1~2번은 앞에서 이어진 요청');
    // 첫 응답은 앞 요청을 반영표에 안 써서 거부됨
    expect(p2.calls[1]!.user).toContain('반영 확인표에 요청이 빠짐: 더 짧게');
    expect(res.data).toEqual(ok);
  });
});

describe('말투 지침·초안: 샘플 원문과 요청 전체', () => {
  it('말투 지침은 요청 전체를 순서대로 받음', async () => {
    const p = seqProvider([{ guide: { endings: ['~함'], sentenceLength: '40~60자', structure: '장면 → 행동', avoid: [], requestRules: ['짧게'] }, text: '지침' }]);
    await runTask(p, styleGuideTask, { mode: 'subject', subjectName: '통합과학', chosenSentences: ['샘플 하나임.', '샘플 둘임.'], pastWritings: [], requests: ['더 짧게', '끝을 바꿔'] });
    expect(p.calls[0]!.user).toMatch(/1\. 더 짧게\n2\. 끝을 바꿔/);
    expect(p.calls[0]!.system).toContain('요청을 빠뜨리지 않고 순서대로');
  });

  const dInput = {
    mode: 'subject' as const,
    subjectName: '통합과학',
    questions,
    student: { label: '학생 A', answers: [{ no: 1, text: '실험 결과를 그래프로 그려 설명했다' }] },
    competencyOrder: ['자료 해석력'],
    styleGuide: '~함으로 끝냄',
    targetBytes: 750,
    maxBytes: 900,
    sampleSentences: ['고른 샘플 문장 하나임.', '고른 샘플 문장 둘임.'],
    requests: ['더 짧게'],
    instructions: ['협업 장면을 넣어', '300자로'],
    instruction: '문장을 둘로',
  };
  const draftOut = (reqs: string[], keptAll = true) => ({
    status: 'ok',
    evidencedCompetencies: [{ name: '자료 해석력', reason: '그래프로 설명함', questionNos: [1] }],
    selected: ['자료 해석력'],
    sentences: [{ text: '실험 결과를 그래프로 그려 설명함.', questionNos: [1], evidence: '그래프로 그려 설명했다' }],
    insufficientReason: '',
    compliance: reqs.map((r, i) => ({ request: r, kept: keptAll || i > 0, how: '반영함' })),
  });

  it('초안에 말투 지침 + 샘플 원문 전체 + 요청 전체 + 이 학생 지시 누적', async () => {
    const all = ['더 짧게', '협업 장면을 넣어', '300자로', '문장을 둘로'];
    const p = seqProvider([draftOut(all)]);
    await runTask(p, draftTask, dInput);
    const u = p.calls[0]!.user;
    expect(u).toContain('~함으로 끝냄');
    expect(u).toContain('고른 샘플 문장 하나임.');
    expect(u).toContain('고른 샘플 문장 둘임.');
    expect(u).toMatch(/1\. 더 짧게\n2\. 협업 장면을 넣어\n3\. 300자로\n4\. 문장을 둘로/);
    expect(u).toContain('뒤의 3개는 이 학생');
  });

  it('초안 반영표에 false가 있으면 다시 요청', async () => {
    const all = ['더 짧게', '협업 장면을 넣어', '300자로', '문장을 둘로'];
    const p = seqProvider([draftOut(all, false), draftOut(all)]);
    await runTask(p, draftTask, dInput);
    expect(p.calls).toHaveLength(2);
    expect(p.calls[1]!.user).toContain('요청을 지키지 않음: 더 짧게');
  });
});

describe('표현 대진의 같은 근거와 분량', () => {
  const check = (a: string, b: string, nos = [1]) => {
    const data = pair(a, b, []);
    data.options[1]!.evidenceQuestionNos = nos;
    return sentencePairTask.check!(data, input({ refineFrom: undefined, rejectedSentences: [] }));
  };
  it.each([
    ['자료의 변화를 설명함.', '자료의 변화를 풀이함.'],
    ['평균 2.5점을 기록함.', '평균 2.5점을 적어 둠.'],
    ['결과가 같지 않음을 설명함.', '결과가 같지 않음을 밝힘.'],
    ['대안 마련 과정을 소개함.', '대안 마련 과정을 설명함.'],
    ['가'.repeat(20), '나'.repeat(23)],
  ])('허용 %s', (a, b) => expect(check(a, b, [1, 1])).toEqual([]));
  it.each([
    ['가'.repeat(20), '나'.repeat(28), '길이'],
    ['안 함.', '   ', '빈 표현'],
    ['분석함. 발표함.', '분석과 발표를 함.', '한 문장이 아님'],
    ['평균 2.5점을 기록함.', '평균 2.6점을 기록함.', '수치'],
    ['원리를 이해하지 않음.', '원리를 정확하게 이해함.', '부정'],
    ['표를 읽음.', '표를 읽음!', '같음'],
  ])('차단 %s', (a, b, reason) => expect(check(a, b).join()).toContain(reason));
  it('근거 번호 집합이 다르면 거부', () => {
    expect(check('자료를 읽음.', '자료를 살핌.', [2]).join()).toContain('근거 문항');
  });
  it('길이 실패 후 탈락 표현 재사용도 같은 한도에서 재시도', async () => {
    const good = pair('자료를 읽음.', '자료를 살핌.', []);
    const p = seqProvider([pair('짧음.', '아주 긴 표현을 사용함.', []), pair('자료를 정리함.', '자료를 비교함.', []), good]);
    const res = await runTask(p, sentencePairTask, input({ refineFrom: undefined, rejectedSentences: ['자료를 정리함.'] }));
    expect(res.data).toEqual(good);
    expect(p.calls).toHaveLength(3);
  });
});
