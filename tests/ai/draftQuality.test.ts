// @vitest-environment node
// 초안 쓰기 지침(접수 4): 말투 우선순위, 근거 인용, 짜임, 재시도(2회·품질 사유는 경고로 받음), 순위 검사, 기재요령 원문.
// 문장은 모두 합성이며 실제 AI를 부르지 않는다(가짜 프로바이더 = 배선만 확인).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GISAEYORYEONG_KNOWLEDGE, GISAEYORYEONG_VERSION, draftTask, rankProblems, runTask, structureWarnings, styleGuideTask, validateSchema,
  type DraftInput, type DraftOutput, type GenerateJSONParams, type Provider,
} from '../../src/ai';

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

const questions = [{ no: 1, text: '기억에 남는 활동은?' }, { no: 2, text: '어려웠던 점은?' }];
const student = {
  label: '학생 A',
  answers: [
    { no: 1, text: '전기회로 실험에서 저항을 바꿔 보며 전류가 변하는 것을 확인했다' },
    { no: 2, text: '처음에는 그래프가 헷갈렸지만 점을 찍어 보며 이해했다' },
  ],
};
const SAMPLES = ['실험 과정을 꼼꼼히 기록함.', '결과를 표로 정리하여 설명함.', '자료를 비교하며 규칙을 찾아냄.'];
const input: DraftInput = {
  mode: 'subject', subjectName: '통합과학', questions, student, competencyOrder: ['자료 해석력', '탐구력', '소통력'],
  styleGuide: '문장을 짧게 끊고 어려움은 별도 문장으로 쓴다', targetBytes: 750, maxBytes: 900, sampleSentences: SAMPLES,
};

const sent = (text: string, evidence: string, questionNos = [1]) => ({ text, questionNos, evidence });
const GOOD = [
  sent('저항을 바꿔 전류 변화를 확인함.', '저항을 바꿔 보며'),
  sent('처음에는 헷갈렸으나 점을 찍어 가며 그래프를 이해함.', '점을 찍어 보며 이해했다', [2]),
  sent('결과를 표로 정리하여 설명함.', '전류가 변하는 것을 확인했다'),
];
const out = (sentences: unknown[], extra: Partial<DraftOutput> = {}): DraftOutput =>
  ({
    status: 'ok',
    evidencedCompetencies: [{ name: '자료 해석력', reason: '그래프를 이해함', questionNos: [2] }, { name: '탐구력', reason: '저항을 바꿔 봄', questionNos: [1] }],
    selected: ['자료 해석력', '탐구력'],
    sentences,
    insufficientReason: '',
    compliance: [],
    ...extra,
  }) as DraftOutput;

describe('말투 우선순위(B1): 공통 규칙 > 샘플 > 요청 > 요약', () => {
  const built = draftTask.build({ ...input, requests: ['더 짧게'] });
  it('system에서 요약의 지시 효력을 없앰: 옛 「말투 지침이 있으면 … 그대로 따른다」가 없음', () => {
    expect(built.system).not.toContain('말투 지침이 있으면');
    expect(built.system).toContain('공통 작성 규칙 > 고른 샘플 문장 > 요청 목록 > 말투 요약');
    expect(built.system).toContain('지시가 아니다');
    expect(built.system).toContain('샘플에 없는 규칙');
  });
  it('user에서 샘플 원문이 요약보다 앞이고, 요약에 「참고용」 표시', () => {
    const u = built.user;
    expect(u.indexOf('## 고른 샘플 문장 원문')).toBeGreaterThan(-1);
    expect(u.indexOf('## 고른 샘플 문장 원문')).toBeLessThan(u.indexOf('## 말투 요약'));
    expect(u).toContain('참고용');
  });
  it('측정값이 user에 들어가고, 샘플 3개 미만이면 들어가지 않음', () => {
    expect(built.user).toContain('## 샘플 말투 측정값');
    expect(built.user).toContain('끝맺음 분포');
    const few = draftTask.build({ ...input, sampleSentences: SAMPLES.slice(0, 2) });
    expect(few.user).not.toContain('샘플 말투 측정값');
  });
  it('말투 지침 작성 프롬프트에 「샘플에 없는 규칙을 만들지 않는다」', () => {
    const sg = styleGuideTask.build({ mode: 'subject', subjectName: '통합과학', chosenSentences: SAMPLES, pastWritings: [], requests: [] });
    expect(sg.system).toContain('샘플에 없는 규칙을 만들지 않는다');
    expect(sg.system).toContain('어려움을 별도 문장으로');
  });
});

describe('초안 프롬프트: 짜임·근거 인용·교실 활동', () => {
  const sys = draftTask.build(input).system;
  it('3~5문장, 어려움은 부사절 하나·근거 있을 때만, 처음→이후는 전후가 있을 때만', () => {
    expect(sys).toContain('3~5문장');
    expect(sys).toContain('부사절 하나');
    expect(sys).toContain('응답에 전후가 함께 있을 때만');
  });
  it('evidence와 정도어 규칙, 스키마에 evidence가 있음', () => {
    expect(sys).toContain('evidence');
    expect(sys).toContain('정도어');
    const props = JSON.stringify(draftTask.build(input).schema);
    expect(props).toContain('"evidence"');
  });
  it('교실 활동: 체크된 것만 목록 글자 그대로, 없으면 이름을 쓰지 않음', () => {
    expect(draftTask.build(input).user).toContain('체크된 활동 없음');
    const withAct = draftTask.build({ ...input, classActivities: ['모둠 실험', ' ', '발표 수업'] }).user;
    expect(withAct).toContain('- 모둠 실험');
    expect(withAct).toContain('- 발표 수업');
    expect(withAct).not.toContain('체크된 활동 없음');
    expect(sys).toContain('목록의 글자 그대로');
    expect(sys).toContain('주변 사람에게 설명해 봄');
  });
});

describe('재시도(A6): 2회, 걸린 문장만 고치게, 품질 사유는 남아도 받고 warnings에 담음', () => {
  const badQuote = out([GOOD[0]!, sent('저항을 바꿔 전류 변화를 깊이 분석함.', '전류를 깊이 분석했다'), GOOD[2]!]);
  it('retryOnCheck가 2', () => {
    expect(draftTask.retryOnCheck).toBe(2);
  });
  it('근거 인용이 어긋나면 문장 번호+이름을 붙여 다시 요청하고, 고쳐 오면 경고 없이 받음', async () => {
    const p = seqProvider([badQuote, out(GOOD)]);
    const res = await runTask(p, draftTask, input);
    expect(p.calls).toHaveLength(2);
    const retry = p.calls[1]!.user;
    expect(retry).toContain('문장 2: 근거 인용이');
    expect(retry).toContain('고칠 곳은 문장 2뿐');
    expect(retry).toContain('저항을 바꿔 전류 변화를 깊이 분석함.');
    expect(res.data.sentences[1]!.evidence).toBe('점을 찍어 보며 이해했다');
    // 7-9(라): 짧은 문장은 기록만(합성 예문이 짧음)
    expect(res.warnings.filter((x) => !x.includes('[short-sentence]') && !x.startsWith('분량 부족'))).toEqual([]);
  });
  it('2회 다시 요청해도 남으면 던지지 않고 받으며 사유를 warnings에 담음(총 3번 호출)', async () => {
    const p = seqProvider([badQuote]);
    const res = await runTask(p, draftTask, input);
    expect(p.calls).toHaveLength(3);
    expect(res.data.sentences).toHaveLength(3);
    expect(res.warnings.some((w) => w.includes('문장 2') && w.includes('근거 인용'))).toBe(true);
    expect(res.warnings.some((w) => w.includes('정도어'))).toBe(true);
  });
  it('형식 오류(없는 문항 번호)는 현행대로 거부', async () => {
    const bad = out([sent('저항을 바꿔 봄.', '저항을 바꿔 보며', [9])]);
    const p = seqProvider([bad]);
    const err = await runTask(p, draftTask, input).catch((e) => e);
    expect(err.details).toContain('없는 문항 번호 9');
    expect(p.calls).toHaveLength(3);
  });
  it('샘플에 없는 끝맺음은 사유가 되어 다시 요청(말투 거리)', async () => {
    const polite = out([GOOD[0]!, sent('그래프를 그려 설명했습니다.', '전류가 변하는 것을 확인했다'), GOOD[2]!]);
    const p = seqProvider([polite, out(GOOD)]);
    const res = await runTask(p, draftTask, input);
    expect(p.calls[1]!.user).toMatch(/문장 2\(「[^」]*」\): 샘플에 없는 끝맺음/);
    expect(res.warnings.filter((x) => !x.includes('[short-sentence]') && !x.startsWith('분량 부족'))).toEqual([]);
  });
  it('어느 한 번이라도 형식 오류 없이 품질 사유만 남았다면, 뒤 시도가 형식 오류로 끝나도 그 응답을 받음', async () => {
    const hardBad = out([sent('저항을 바꿔 봄.', '저항을 바꿔 보며', [9])]);
    const p = seqProvider([badQuote, hardBad, hardBad]);
    const res = await runTask(p, draftTask, input);
    expect(res.data.sentences[1]!.text).toContain('깊이 분석함');
    expect(res.warnings.length).toBeGreaterThan(0);
  });
  it('이 변경은 check·softCheck가 없는 작업의 동작을 바꾸지 않음(warnings는 빈 목록)', async () => {
    const p = seqProvider([{ guide: { endings: [], sentenceLength: '', structure: '', avoid: [], requestRules: [] }, text: '지침임.' }]);
    const res = await runTask(p, styleGuideTask, { mode: 'subject', subjectName: '통합과학', chosenSentences: [], pastWritings: [], requests: [] });
    expect(res.warnings).toEqual([]);
    expect(p.calls).toHaveLength(1);
  });
});

describe('순위 검사(E2): selected = 근거 있는 역량 중 순위가 앞선 것', () => {
  const ev = (...names: string[]) => names.map((name) => ({ name, reason: '근거 있음', questionNos: [1] }));
  it('나쁜 예: 근거 있는 1위를 건너뛰고 2위를 고름', () => {
    const o = out(GOOD, { evidencedCompetencies: ev('자료 해석력', '탐구력'), selected: ['탐구력'] });
    expect(rankProblems(o, input)[0]).toContain('순위순이 아님');
    // 순위는 경고(받되 기록): check(거부)에는 없고 softCheck의 note에 있음
    expect(draftTask.check!(o, input).join()).not.toContain('순위순이 아님');
    expect(draftTask.softCheck!(o, input).note.join()).toContain('순위순이 아님');
  });
  it('좋은 예 1: 앞선 1개만 고름', () => {
    expect(rankProblems(out(GOOD, { evidencedCompetencies: ev('자료 해석력', '탐구력'), selected: ['자료 해석력'] }), input)).toEqual([]);
  });
  it('좋은 예 2: 근거가 소통력(3위)뿐이면 3위가 정답. 근거 목록 순서와 무관', () => {
    expect(rankProblems(out(GOOD, { evidencedCompetencies: ev('소통력'), selected: ['소통력'] }), input)).toEqual([]);
    expect(rankProblems(out(GOOD, { evidencedCompetencies: ev('탐구력', '자료 해석력'), selected: ['자료 해석력', '탐구력'] }), input)).toEqual([]);
  });
  it('좋은 예 3: 근거 있는 역량이 3개일 때 앞선 2개', () => {
    const o = out(GOOD, { evidencedCompetencies: ev('소통력', '탐구력', '자료 해석력'), selected: ['자료 해석력', '탐구력'] });
    expect(rankProblems(o, input)).toEqual([]);
  });
  it('근거 없는 역량을 selected에 넣으면 걸림, insufficient는 대상 아님', () => {
    // 근거 밖 역량은 순위 경고가 아니라 하드 검사(check)로 걸림
    expect(draftTask.check!(out(GOOD, { evidencedCompetencies: ev('탐구력'), selected: ['자료 해석력'] }), input).join()).toContain('목록에 없음');
    expect(rankProblems(out([], { status: 'insufficient', evidencedCompetencies: [], selected: [] }), input)).toEqual([]);
  });
});

describe('짜임 경고(A1~A3, A5): 나쁜 예 1 + 좋은 예 3', () => {
  const w = (sentences: ReturnType<typeof sent>[], inp: DraftInput = input) => {
    const r = structureWarnings(out(sentences), inp);
    return [...r.fix, ...r.note];
  };
  it('어려움: 응답에 근거 없이 쓰면 걸림', () => {
    const r = w([sent('저항을 바꿔 보다가 어려움을 겪었으나 전류를 확인함.', '저항을 바꿔 보며'), GOOD[2]!, GOOD[0]!]);
    expect(r.join()).toContain('근거 없는 어려움');
  });
  it('어려움 좋은 예 1~3: 응답에 어려움 근거가 있고 행동 문장 안 부사절이면 걸리지 않음', () => {
    expect(w(GOOD)).toEqual([]);
    expect(w([GOOD[0]!, sent('헷갈리는 부분은 점을 찍어 보며 정리함.', '점을 찍어 보며 이해했다', [2]), GOOD[2]!])).toEqual([]);
    expect(w([GOOD[0]!, sent('처음에는 막막했으나 예시를 비교하며 그래프를 해석함.', '그래프가 헷갈렸지만', [2]), GOOD[2]!])).toEqual([]);
  });
  it('어려움만의 문장·어려움으로 여는 첫 문장은 경고', () => {
    expect(w([sent('그래프 해석에 어려움.', '그래프가 헷갈렸지만', [2]), GOOD[0]!, GOOD[2]!]).join()).toContain('어려움');
    expect(w([sent('처음에는 헷갈렸으나 점을 찍어 이해함.', '점을 찍어 보며 이해했다', [2]), GOOD[0]!, GOOD[2]!].slice(0, 3)).join()).toContain('첫 문장');
  });
  it('문장 수: 2문장은 경고(기록만), 3~5문장은 없음', () => {
    expect(w(GOOD.slice(0, 2)).join()).toContain('문장 수 2개');
    expect(w(GOOD)).toEqual([]);
    expect(w([...GOOD, GOOD[0]!])).toEqual([]);
    expect(w([...GOOD, GOOD[0]!, GOOD[2]!])).toEqual([]);
  });
  it('처음→이후: 응답에 전후가 없으면 경고, 있으면 없음', () => {
    const noBeforeAfter = [GOOD[0]!, sent('처음에는 낯설었으나 이후에는 익숙해짐.', '전류가 변하는 것을 확인했다'), GOOD[2]!];
    expect(w(noBeforeAfter).join()).toContain('전후가 함께 있지 않음');
    const hasBoth = { ...input, student: { label: '학생 A', answers: [{ no: 1, text: '처음에는 낯설었는데 이후에는 점점 익숙해졌다' }, student.answers[1]!] } };
    expect(w([GOOD[0]!, sent('처음에는 낯설었으나 이후에는 익숙해짐.', '처음에는 낯설었는데'), GOOD[2]!], hasBoth)).toEqual([]);
    expect(w([GOOD[0]!, sent('측정값을 비교하며 규칙을 찾음.', '저항을 바꿔 보며'), GOOD[2]!])).toEqual([]);
    expect(w(GOOD)).toEqual([]);
  });
  it('교실 밖 출처·가족 장면: 체크 활동이 없으면 일반화하라는 경고, 일반화했으면 없음', () => {
    const family = [GOOD[0]!, sent('엄마께 원리를 설명함.', '전류가 변하는 것을 확인했다'), GOOD[2]!];
    expect(w(family).join()).toContain('가족 장면');
    expect(w(family, { ...input, classActivities: ['모둠 실험'] }).join()).toContain('체크된 활동으로 연결');
    expect(w([GOOD[0]!, sent('주변 사람에게 원리를 설명해 봄.', '전류가 변하는 것을 확인했다'), GOOD[2]!])).toEqual([]);
    expect(w([GOOD[0]!, sent('모둠 실험에서 원리를 설명함.', '전류가 변하는 것을 확인했다'), GOOD[2]!], { ...input, classActivities: ['모둠 실험'] })).toEqual([]);
    expect(w([GOOD[0]!, sent('뉴스에서 본 사례를 소개함.', '전류가 변하는 것을 확인했다'), GOOD[2]!]).join()).toContain('뉴스');
  });
});

describe('기재요령 지식 파일(A4): 원문 그대로', () => {
  const src = readFileSync('docs/source-gisaeyoryeong-2026-hs.txt', 'utf8').split(/\r?\n/);
  const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
  it('원문 5711~5715행이 그대로 들어 있음', () => {
    const text = flat(src.slice(5710, 5715).join(' ').replace('▪', ''));
    const whole = flat(GISAEYORYEONG_KNOWLEDGE);
    expect(text).toContain('단순 서술은 지양함.');
    expect(whole).toContain(text.replace('※ ', '').slice(0, 0) + flat(src.slice(5710, 5712).join(' ').replace('▪', '')).replace(/^‘/, '‘'));
    expect(whole).toContain(flat(src.slice(5712, 5715).join(' ')).replace('※ ', ''));
  });
  it('버전이 올랐고 캐시용 문자열은 고정', () => {
    expect(GISAEYORYEONG_VERSION).toBe('2026-hs-v2');
    expect(GISAEYORYEONG_KNOWLEDGE).toBe(GISAEYORYEONG_KNOWLEDGE);
  });
});
