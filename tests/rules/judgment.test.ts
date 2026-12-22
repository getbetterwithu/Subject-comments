// 170: 장면마다 「한 일(근거) → 역량 → 교사의 판단」인지 보는 코드 검사(종합의견 checkLinks L01·L02·L04에 맞춤). 지어낸 문장만 씀.
import { describe, expect, it } from 'vitest';
import { evidenceBeyond, judgmentKept, judgmentShapeProblems, linkProblems } from '../../src/rules/judgment';
import { draftLinkProblems, type DraftOutput } from '../../src/ai/tasks';
import { TONE_AXES } from '../../src/ai/tasks/tone';

const J = '조건을 하나씩 바꾸어 원인을 좁혀 가는 탐구력';
const S = `종이 다리가 내려앉자 접는 모양을 바꾸어 비교하고 물결 모양이 더 버틴다는 점을 찾아내며 ${J}을 보임.`;

describe('판단이 문장에 남았는가', () => {
  it('글자 그대로이거나 조사·어순만 조금 바뀐 것은 남은 것', () => {
    expect(judgmentKept(S, J)).toBe(true);
    expect(judgmentKept('조건을 하나씩 바꾸며 원인을 좁혀 가는 탐구력을 바탕으로 접는 모양을 비교함.', J)).toBe(true);
    expect(judgmentKept('종이 다리의 접는 모양을 바꾸어 비교함.', J)).toBe(false);
    expect(judgmentKept(S, '')).toBe(false);
  });
  it('판단의 낱말이 남아도 끝말(「모습」, 「탐구력」)이 빠져 한 일로 맺으면 남은 것이 아님', () => {
    const M = '짝지은 카드와 남는 카드의 구실을 가려 처음 답을 바로잡는 모습';
    expect(judgmentKept(`남는 2와 3까지 곱해 72를 구하며 ${M}을 보임.`, M)).toBe(true);
    expect(judgmentKept('짝지은 카드로 만든 12를 최소공배수에도 놓았다가, 남는 2와 3까지 곱해 72로 바로잡으며 두 카드의 구실을 가려냄.', M)).toBe(false);
    expect(judgmentKept('조건을 하나씩 바꾸어 원인을 좁혀 감.', J)).toBe(false);
  });
  it('판단을 뺀 나머지에 한 일이 남아야 함', () => {
    expect(evidenceBeyond(S, J)).toBe(true);
    expect(evidenceBeyond(`${J}을 보임.`, J)).toBe(false);
  });
});

describe('판단의 꼴', () => {
  it('누구에게나 붙는 빈말, 늘 그렇다는 말, 근거보다 큰 말을 짚음', () => {
    expect(judgmentShapeProblems(J)).toEqual([]);
    expect(judgmentShapeProblems('뛰어난 탐구력').join()).toContain('누구에게나');
    expect(judgmentShapeProblems('적극적인 태도').join()).toContain('누구에게나');
    expect(judgmentShapeProblems(`늘 ${J}`).join()).toContain('「늘」');
    expect(judgmentShapeProblems(`탁월하게 ${J}`).join()).toContain('「탁월」');
    expect(judgmentShapeProblems(' ')).toEqual(['교사의 판단이 비어 있음']);
  });
});

describe('장면과 차례', () => {
  it('앞 장면을 건너뛰거나 차례를 바꾸면 짚고, 맨 뒤 장면만 빠진 것은 봐줌', () => {
    const u = (scene: number) => ({ scene, text: S, judgment: J });
    expect(linkProblems([u(1), u(2)], 3)).toEqual([]);
    expect(linkProblems([u(1), u(3)], 3).join()).toContain('장면 2을 쓰지 않음');
    expect(linkProblems([u(2)], 2).join()).toContain('장면 1을 쓰지 않음');
    expect(linkProblems([u(2), u(1)], 2).join()).toContain('장면 차례가 바뀜');
    expect(linkProblems([{ scene: 1, text: S, judgment: '다른 판단 구절을 적어 둠' }], 1).join()).toContain('문장에 없음');
  });
});

describe('한 번에 쓰는 초안(말투를 정하기 전)', () => {
  const out = (sentences: DraftOutput['sentences']): DraftOutput => ({
    status: 'ok', evidencedCompetencies: [], selected: ['탐구력', '해석력'], sentences, insufficientReason: '', compliance: [],
  });
  const J2 = '잰 값을 그래프로 옮겨 흐름을 읽어 내는 모습';
  const S2 = `측정한 시간을 그래프로 옮겨 알갱이가 클수록 빨리 빠진다는 흐름을 정리하며 ${J2}을 보임.`;
  it('역량마다 판단이 선 장면이 역량 순서대로 오면 통과', () => {
    expect(draftLinkProblems(out([
      { text: S, questionNos: [1], competency: '탐구력', judgment: J },
      { text: S2, questionNos: [2], competency: '해석력', judgment: J2 },
    ]))).toEqual([]);
  });
  it('판단 없이 한 일만 늘어놓거나 역량 순서를 뒤집으면 다시 쓰게 함', () => {
    expect(draftLinkProblems(out([
      { text: '종이 다리의 접는 모양을 바꾸어 비교함.', questionNos: [1], competency: '탐구력', judgment: '' },
      { text: S2, questionNos: [2], competency: '해석력', judgment: J2 },
    ])).join()).toContain('역량 「탐구력」: 교사의 판단이 없음');
    expect(draftLinkProblems(out([
      { text: S2, questionNos: [2], competency: '해석력', judgment: J2 },
      { text: S, questionNos: [1], competency: '탐구력', judgment: J },
    ])).join()).toContain('역량 순서와 문장 차례가 다름');
  });
  it('판단 칸이 없는 예전 모양의 초안은 다시 쓰게 하지 않음', () => {
    expect(draftLinkProblems(out([{ text: '종이 다리의 접는 모양을 바꾸어 비교함.', questionNos: [1] }]))).toEqual([]);
  });
});

describe('말투 축은 판단을 빼라고 하지 않음', () => {
  it('끝맺음과 역량 쓰는 말의 두 쪽 모두 판단을 씀', () => {
    for (const side of [...TONE_AXES.ending.sides, ...TONE_AXES.focus.sides]) {
      expect(side.how).toContain('판단');
      expect(side.how).not.toContain('한 일만');
    }
  });
});

describe('예전에 저장한 말투 결정', () => {
  it('「한 일만 쓰기」로 저장된 규칙은 지금 뜻(판단을 모습으로 풀어 씀)으로만 보임. 선생님이 말로 고친 규칙은 그대로', async () => {
    const { renderToneDecision } = await import('../../src/ai/tasks/tone');
    const old = { axis: 'focus', axisName: '한 일과 역량', side: 'act', sideName: '한 일만 쓰기', rule: '역량이나 태도의 이름을 붙이지 않고, 무엇을 어떻게 했는지만 써서 역량이 저절로 드러나게 한다.', evidenceNos: [], requestNos: [], confidence: 'high' as const };
    const said = { ...old, axis: 'ending', side: 'act', rule: '발표로 맺는 문장을 하나 넣는다.', requestNos: [1] };
    const text = renderToneDecision({ version: 1, rules: [old, said], undecided: [], summary: '', requests: ['발표로 맺어 주세요'], samples: [], rejected: [] });
    expect(text).not.toContain('한 일만');
    expect(text).not.toContain('저절로 드러나게');
    expect(text).toContain('역량을 쓰는 말: 모습으로 풀어 쓰기.');
    expect(text).toContain('발표로 맺는 문장을 하나 넣는다.');
  });
});

describe('판단이 한 일을 되풀이하는가', () => {
  it('한 일의 수·이름·물건을 그대로 다시 말하면 짚고, 한 단계 위에서 묶은 판단은 통과', async () => {
    const { repeatsAction } = await import('../../src/rules/judgment');
    const facts = ['홀수인데 지워진 15를 보고 홀수 줄을 통째로 고르면 안 된다고 고침'];
    expect(repeatsAction('홀수인데 지워진 15를 보고 홀수 줄 선택을 바로잡는 모습', facts)).toBe(true);
    expect(repeatsAction('반례 하나로 자기 규칙을 되짚어 고치는 모습', facts)).toBe(false);
  });
});

describe('199: 한 번에 쓰는 초안의 빈 판단 칸, 예전 말투 결정 안내', () => {
  const out = (sentences: DraftOutput['sentences']): DraftOutput => ({
    status: 'ok', evidencedCompetencies: [], selected: ['탐구력'], sentences, insufficientReason: '', compliance: [],
  });
  it('역량 칸은 있는데 판단 칸이 모두 빠진 새 모양 답은 다시 쓰게 하고, 두 칸이 모두 없는 예전 모양은 그대로 받음', () => {
    expect(draftLinkProblems(out([{ text: '종이 다리의 접는 모양을 바꾸어 비교함.', questionNos: [1], competency: '탐구력' }])).join()).toContain('교사의 판단이 없음');
    expect(draftLinkProblems(out([{ text: '종이 다리의 접는 모양을 바꾸어 비교함.', questionNos: [1] }]))).toEqual([]);
  });
  it('예전에 저장한 결정은 바뀐 것을 알리고, 선생님이 말로 고친 글은 새 풀이와 따로 보임', async () => {
    const { ruleView, toneRulesChanged, sideHow, sideName, axisName } = await import('../../src/ai/tasks/tone');
    const old = { axis: 'focus', axisName: '한 일과 역량', side: 'act', sideName: '한 일만 쓰기', rule: '무엇을 어떻게 했는지만 쓴다.', evidenceNos: [], requestNos: [], confidence: 'high' as const };
    const said = { ...old, axis: 'ending', axisName: '문장 끝맺음', side: 'act', sideName: sideName('ending', 'act'), rule: '발표로 맺는 문장을 하나 넣는다.', requestNos: [1] };
    const now = { ...old, axisName: axisName('focus'), sideName: sideName('focus', 'act'), rule: sideHow('focus', 'act') };
    const d = (rules: (typeof old)[]) => ({ version: 1 as const, rules, undecided: [], summary: '', requests: [], samples: [], rejected: [] });
    expect(toneRulesChanged(d([old]))).toBe(true);
    expect(toneRulesChanged(d([now]))).toBe(false);
    expect(ruleView(old)).toMatchObject({ axisName: '역량을 쓰는 말', sideName: '모습으로 풀어 쓰기', how: sideHow('focus', 'act'), own: '' });
    const v = ruleView(said);
    expect(v.how).toBe(sideHow('ending', 'act'));
    expect(v.own).toBe('발표로 맺는 문장을 하나 넣는다.');
  });

  it('271b #1·265g: 「점/강점 + 판단어」 틀이 2번 이상이면 잡고, 「모습」 경고 문구는 「점」을 대안으로 권하지 않음', async () => {
    const { repeatedEndingProblems, MAX_JEOM_COUNT } = await import('../../src/rules/judgment');
    expect(MAX_JEOM_COUNT).toBe(1);
    const sci10101 = [
      '두 세포의 생김새를 나란히 비교하여 차이를 짚어 내는 점이 뚜렷함.',
      '잘못 나눈 결과를 단일 기준으로 바로잡는 점이 돋보임.',
      '예상과 다른 그래프를 기울기로 읽어 판단을 고치는 점이 엿보임.',
      '의심스러운 측정값을 다른 자료와 비교하여 확인하는 점이 분명함.',
    ];
    const jeomIssues = repeatedEndingProblems(sci10101);
    expect(jeomIssues.some((m) => m.includes('「~점/강점 + 판단어」 틀'))).toBe(true);
    // 265g: 1번까지만 허용(271a 검토 단일 기준)
    expect(repeatedEndingProblems(sci10101.slice(0, 2)).some((m) => m.includes('「~점/강점 + 판단어」 틀'))).toBe(true);
    expect(repeatedEndingProblems(sci10101.slice(0, 1))).toEqual([]);
    // 「모습」 경고가 「점」이나 「강점」을 대안으로 권하지 않음
    const moseupIssues = repeatedEndingProblems([
      '원리를 비교하는 모습을 보임.',
      '오차를 고치는 모습이 돋보임.',
      '자료를 정리하는 모습이 드러남.',
    ]);
    const moseupCountMsg = moseupIssues.find((m) => m.includes('「모습」이 3번'));
    expect(moseupCountMsg).toBeDefined();
    expect(moseupCountMsg).not.toContain('점');
    expect(moseupCountMsg).not.toContain('강점');
  });

  it('273b: 「눈을 지님」 등 같은 판단 명사+서술어 짝 및 판단 명사 반복, 반 전체 쏠림을 잡음(272 과학 가상 번호)', async () => {
    const { classPairMinDocs, findClassJudgmentPairRepeats, judgmentEndingPair, repeatedEndingProblems } = await import('../../src/rules/judgment');
    expect(judgmentEndingPair('고칠 방법을 세우는 눈을 지님.')).toEqual({ noun: '눈', verb: '지님', label: '눈 + 지님', display: '눈을 지님' });
    expect(judgmentEndingPair('규칙으로 읽어 내는 감각을 드러냄.')).toEqual({ noun: '감각', verb: '드러냄', label: '감각 + 드러냄', display: '감각을 드러냄' });
    // 273b2: 반 인원별 최소 기준(5명 이하 경고 없음, 6~10명 4명 이상, 11명 이상 max(5, 30%))
    expect(classPairMinDocs(3)).toBe(Infinity);
    expect(classPairMinDocs(5)).toBe(Infinity);
    expect(classPairMinDocs(6)).toBe(4);
    expect(classPairMinDocs(10)).toBe(4);
    expect(classPairMinDocs(15)).toBe(5);
    expect(classPairMinDocs(20)).toBe(6);
    expect(findClassJudgmentPairRepeats([
      { id: 'S1', text: '차이를 짚어 내는 눈을 지님.' },
      { id: 'S2', text: '규칙으로 굳히는 눈을 지님.' },
      { id: 'S3', text: '고칠 방법을 세우는 눈을 지님.' },
      { id: 'S4', text: '이유를 찾아내는 눈을 지님.' },
      { id: 'S5', text: '직접 관찰함.' },
    ])).toEqual([]);
    // 272 과학 18번 유형: 같은 글 안에서 눈(지님·보여줌), 감각(드러냄·갖춤)이 각각 두 번
    const intra = repeatedEndingProblems([
      '결과의 문제를 자기 손놀림에서 찾아 고칠 방법을 세우는 눈을 지님.',
      '튀어 보이는 부분을 버리지 않고 그 자체를 규칙으로 읽어 내는 감각을 드러냄.',
      '예상 밖의 작은 변화를 지나치지 않고 이유를 따져 보는 눈을 보여 줌.',
      '모형이 실제와 다르며 보여 주는 범위가 정해져 있음을 구분하는 감각을 갖춤.',
    ]);
    expect(intra.some((m) => m.includes('판단 명사 「눈」'))).toBe(true);
    expect(intra.some((m) => m.includes('판단 명사 「감각」'))).toBe(true);
    // 272 과학 1·8·17번 유형: 한 글에 1번씩은 통과, 다른 명사 하나씩 섞인 정상 글도 통과
    expect(repeatedEndingProblems([
      '기준 하나로 잘못 나눈 카드를 바로잡는 태도를 보임.',
      '평평한 구간을 규칙으로 읽어 내는 감각을 드러냄.',
      '두 세포의 차이를 나란히 비교해 짚어 냄.',
    ])).toEqual([]);
    // 반 전체 경고: 가상 학생 10명 중 4명이 「눈 + 지님」(40%), 2명이 「방식 + 택함」(20%)
    const classDocs = [
      { id: 'S1', text: '차이를 짚어 내는 눈을 지님.' },
      { id: 'S2', text: '규칙으로 굳히는 눈을 지님.' },
      { id: 'S3', text: '고칠 방법을 세우는 눈을 지님.' },
      { id: 'S4', text: '이유를 찾아내는 눈을 지님.' },
      { id: 'S5', text: '한 그래프에서 비교하는 방식을 택함.' },
      { id: 'S6', text: '색으로 나누어 비교하는 방식을 택함.' },
      { id: 'S7', text: '잘못 나눈 결과를 바로잡음.' },
      { id: 'S8', text: '측정값을 다시 재어 확인함.' },
      { id: 'S9', text: '두 세포의 크기를 칸으로 어림함.' },
      { id: 'S10', text: '염색약을 넣어 핵을 찾음.' },
    ];
    const repeats = findClassJudgmentPairRepeats(classDocs);
    expect(repeats.some((r) => r.pair === '눈 + 지님' && r.display === '눈을 지님' && r.count === 4 && r.level === 'warn')).toBe(true);
    expect(repeats[0]!.reason).toContain('반에서 여러 학생 글이 같은 맺음(「눈을 지님」)으로 끝납니다');
    expect(repeats.some((r) => r.pair === '방식 + 택함')).toBe(false);
  });
});
