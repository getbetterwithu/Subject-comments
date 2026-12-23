// 접수52: 2바퀴 생성에서 1바퀴 통과 문장을 지키고, 떨어지면 판단 구절만 덜어 냄. 학생이 답한 장면이 빠지면 2바퀴에서 다시 쓰게 함
import { describe, expect, it } from 'vitest';
import { type StagedInput, type ToneDecision, type TwoCallRunner, canRescue, runTwoCall } from '../../src/ai/tasks';

const tone: ToneDecision = { version: 1, undecided: [], summary: '', requests: [], samples: [], rejected: [], rules: [] };
import { dropJudgment, judgmentOnlyIssue, missingScenes, sameSentence } from '../../src/ai/tasks/twoCall';

const base: StagedInput = {
  mode: 'subject',
  subjectName: '국어',
  school: { level: 'middle', grade: 1 },
  competencyOrder: ['중심 내용 추려 요약', '독자 고려 어조 조절'],
  targetBytes: 750,
  maxBytes: 825,
  tone,
  classActivities: ['설명하는 글을 읽고 중심 내용을 골라 요약하기', '학교에 바라는 점을 근거를 들어 건의하는 글 쓰기'],
  questions: [
    { no: 3, text: '읽기 단원에서 가장 기억에 남는 활동', choice: true },
    { no: 4, text: '고른 이유와 알게 된 점' },
    { no: 5, text: '쓰기 단원에서 가장 기억에 남는 활동', choice: true },
    { no: 6, text: '고른 이유와 알게 된 점' },
  ],
  student: {
    label: '학생 A',
    answers: [
      { no: 3, text: '설명하는 글을 읽고 중심 내용을 골라 요약하기' },
      { no: 4, text: '태양광 발전 글의 셋째 문단이 원리인지 장점인지 애매했어요. 문단마다 한 문장씩 밑줄을 그어 보니 원리였고 장점은 다음 문단에 있었어요.' },
      { no: 5, text: '학교에 바라는 점을 근거를 들어 건의하는 글 쓰기' },
      { no: 6, text: '체육관을 왜 못 쓰게 하냐고 따지는 말투였어요. 비 오는 날 점심시간에만 열어 주시면 좋겠습니다로 고쳤더니 부탁하는 글처럼 됐어요.' },
    ],
  },
};

const S_READ = '태양광 발전 글의 셋째 문단이 원리인지 장점인지 가리려고 문단마다 한 문장씩 밑줄을 그어 살피고, 셋째 문단은 원리이고 장점은 다음 문단에 있음을 찾아냄.';
const S_TONE_JUDGE = '읽는 사람을 헤아려 말투를 다듬으려는 태도를 보임';
const S_TONE = `학교에 바라는 점을 건의하는 글에서 체육관을 왜 못 쓰게 하냐고 따지던 말투를 비 오는 날 점심시간에만 열어 주시길 바란다는 부탁하는 표현으로 고쳐 쓰며 ${S_TONE_JUDGE}.`;

type Verdict = { no: number; ok: boolean; kind: 'ok' | 'exaggerated' | 'not_in_response' | 'rule'; reason: string };

/** 바퀴마다 생성 결과와 검증 결과를 차례로 돌려주는 가짜 AI. 검증에 들어온 문장도 기록 */
function fake(gens: { text: string; judgment: string; questionNos: number[] }[][], verdicts: ((sents: string[]) => Verdict[])[]) {
  const seen: { gen: { kept?: string[]; feedback?: string[] }[]; verify: string[][] } = { gen: [], verify: [] };
  let g = 0;
  let v = 0;
  const run: TwoCallRunner = async (task, input) => {
    if (task.name === 'twoCallGenerate') {
      const inp = input as { kept?: string[]; feedback?: string[] };
      seen.gen.push({ kept: inp.kept, feedback: inp.feedback });
      const sents = gens[g++] ?? [];
      return { enough: true, reason: '', sentences: sents.map((s) => ({ ...s, competency: '', activity: '' })) } as never;
    }
    const sents = (input as { sentences: string[] }).sentences;
    seen.verify.push(sents);
    return { verdicts: verdicts[v++]!(sents) } as never;
  };
  return { run, seen };
}
const allOk = (s: string[]): Verdict[] => s.map((_, i) => ({ no: i + 1, ok: true, kind: 'ok', reason: '' }));
const allBad = (s: string[]): Verdict[] => s.map((_, i) => ({ no: i + 1, ok: false, kind: 'exaggerated', reason: '응답보다 넓은 판단' }));

describe('1바퀴 통과 문장 지키기', () => {
  it('2바퀴에서 지킨 문장이 판단 구절 때문에 떨어지면 판단 구절만 덜어 내고 남김(근거 부족이 되지 않음)', async () => {
    const { run, seen } = fake(
      [[{ text: S_TONE, judgment: S_TONE_JUDGE, questionNos: [5, 6] }], [{ text: S_READ, judgment: '', questionNos: [3, 4] }]],
      [allOk, (s) => s.map((x, i) => (x === S_TONE ? { no: i + 1, ok: false, kind: 'exaggerated', reason: '「헤아려」는 응답에 없는 판단' } : { no: i + 1, ok: false, kind: 'exaggerated', reason: '넓음' }))],
    );
    const res = await runTwoCall(run, base, canRescue);
    expect(res.enough).toBe(true);
    // 2바퀴 생성에는 지킨 문장을 넘기고, 빠진 4번 문항 장면을 다시 쓰라고 알림
    expect(seen.gen[1]!.kept).toEqual([S_TONE]);
    expect(seen.gen[1]!.feedback?.some((f) => f.includes('4번 문항'))).toBe(true);
    // 2바퀴 검증에는 지킨 문장도 다시 들어감
    expect(seen.verify[1]![0]).toBe(S_TONE);
    expect(res.sentences).toEqual(['학교에 바라는 점을 건의하는 글에서 체육관을 왜 못 쓰게 하냐고 따지던 말투를 비 오는 날 점심시간에만 열어 주시길 바란다는 부탁하는 표현으로 고쳐 씀.']);
  });

  it('판단 구절을 덜 수 없어도 1바퀴 통과분이 모두 사라지지 않음', async () => {
    const { run } = fake(
      [[{ text: S_READ, judgment: '없는 구절', questionNos: [4] }], []],
      [allOk, allBad],
    );
    const res = await runTwoCall(run, { ...base, targetBytes: 2000, maxBytes: 2200 }, canRescue);
    expect(res.enough).toBe(true);
    expect(res.sentences).toEqual([S_READ]);
  });

  it('지킨 문장이 2바퀴에서도 통과하면 그대로, 새 문장은 통과한 것만 더함', async () => {
    const extra = '체육관을 쓰게 해 달라는 글의 말투를 비 오는 날 점심시간에만 열어 달라는 부탁으로 바꾸어 씀.';
    const { run, seen } = fake(
      [[{ text: S_READ, judgment: '', questionNos: [3, 4] }], [{ text: S_READ, judgment: '', questionNos: [3, 4] }, { text: extra, judgment: '', questionNos: [5, 6] }]],
      [allOk, allOk],
    );
    const res = await runTwoCall(run, base, canRescue);
    // 2바퀴 생성이 지킨 문장을 다시 내도 두 번 들어가지 않음
    expect(seen.verify[1]).toEqual([S_READ, extra]);
    expect(res.sentences).toEqual([S_READ, extra]);
  });
});

describe('도움 함수', () => {
  it('dropJudgment: 「~며 판단」·「~는 모습에서 판단」을 한 일로 맺음', () => {
    expect(dropJudgment({ text: S_TONE, judgment: S_TONE_JUDGE })?.text).toMatch(/고쳐 씀\.$/);
    expect(dropJudgment({ text: '셋째 문단은 원리이고 장점은 다음 문단에 있음을 찾아내는 모습에서 문단의 중심 문장을 짚어 내는 힘이 드러남.', judgment: '문단의 중심 문장을 짚어 내는 힘이 드러남' })?.text)
      .toBe('셋째 문단은 원리이고 장점은 다음 문단에 있음을 찾아냄.');
    expect(dropJudgment({ text: '자료를 여러 번 읽고 표로 만들며 꼼꼼함을 보임.', judgment: '꼼꼼함을 보임' })?.text).toBe('자료를 여러 번 읽고 표로 만듦.');
    // 판단 구절이 문장 끝에 없으면 덜지 않음
    expect(dropJudgment({ text: S_READ, judgment: '밑줄을 그어' })).toBeNull();
  });

  it('missingScenes: 직접 써서 답한 문항 가운데 문장에 쓰이지 않은 것(아주 짧은 답·고르기 문항 제외)', () => {
    expect(missingScenes(base, [{ text: S_TONE, judgment: '', questionNos: [5, 6], competency: '', activity: '' }])).toEqual([4]);
    const thin = { ...base, student: { label: '학생 A', answers: [{ no: 4, text: '표로 그림.' }, { no: 6, text: '사진.' }] } };
    expect(missingScenes(thin, [])).toEqual([]);
  });

  it('sameSentence: 띄어쓰기·마침표만 다르면 같은 문장', () => {
    expect(sameSentence(S_READ, S_READ.replace('.', '').replace('밑줄을 그어', '밑줄을  그어'))).toBe(true);
    expect(sameSentence(S_READ, S_TONE)).toBe(false);
  });
});

describe('407 교차 검토', () => {
  const extra = '체육관을 쓰게 해 달라는 글의 말투를 비 오는 날 점심시간에만 열어 달라는 부탁으로 바꾸어 씀.';

  it('1. 2바퀴 검증이 응답에 없는 말(지어냄)로 걸러 낸 지킨 문장은 되살리지 않고, 다 빠지면 근거 부족으로 돌려줌', async () => {
    const { run } = fake(
      [[{ text: S_READ, judgment: '', questionNos: [3, 4] }], []],
      [allOk, (x) => x.map((_, i) => ({ no: i + 1, ok: false, kind: 'not_in_response', reason: '「셋째 문단」은 응답에 없음' }))],
    );
    const res = await runTwoCall(run, base, canRescue);
    expect(res.enough).toBe(false);
    expect(res.sentences).toEqual([]);
    expect(res.insufficientReason).toContain('응답에 없는 내용');
  });

  it('1. 과장으로만 걸려 되살린 문장은 2바퀴 지적을 선생님 확인(open)으로 넘김', async () => {
    const { run } = fake(
      [[{ text: S_READ, judgment: '없는 구절', questionNos: [4] }], []],
      [allOk, allBad],
    );
    const res = await runTwoCall(run, { ...base, targetBytes: 2000, maxBytes: 2200 }, canRescue);
    expect(res.enough).toBe(true);
    expect(res.sentences).toEqual([S_READ]);
    expect(res.open.map((o) => [o.kind, o.quote])).toEqual([['exaggerated', S_READ]]);
  });

  it('1. 지어낸 문장과 과장 문장이 섞여 모두 떨어지면 과장 문장만 되살림', async () => {
    const { run } = fake(
      [[{ text: S_READ, judgment: '없는 구절', questionNos: [3, 4] }, { text: extra, judgment: '', questionNos: [5] }], []],
      [allOk, (x) => x.map((t, i) => (t === extra ? { no: i + 1, ok: false, kind: 'not_in_response', reason: '「체육관」 응답과 다름' } : { no: i + 1, ok: false, kind: 'exaggerated', reason: '넓음' }))],
    );
    const res = await runTwoCall(run, { ...base, targetBytes: 2000, maxBytes: 2200 }, canRescue);
    expect(res.sentences).toEqual([S_READ]);
  });

  it('2. 과장 이유가 한 일 쪽 말을 인용하면 판단 구절을 자르지 않고 그 문장을 뺌', async () => {
    const { run } = fake(
      [[{ text: S_TONE, judgment: S_TONE_JUDGE, questionNos: [5, 6] }], [{ text: S_READ, judgment: '', questionNos: [3, 4] }]],
      [allOk, (x) => x.map((t, i) => (t === S_TONE ? { no: i + 1, ok: false, kind: 'exaggerated', reason: '「점심시간에만」은 응답보다 부풀림' } : { no: i + 1, ok: true, kind: 'ok', reason: '' }))],
    );
    const res = await runTwoCall(run, { ...base, targetBytes: 300 }, canRescue);
    expect(res.sentences).toEqual([S_READ]);
  });

  it('2. 과장 이유에 인용이 없으면(어디가 문제인지 모르면) 자르지 않음', async () => {
    const { run } = fake(
      [[{ text: S_TONE, judgment: S_TONE_JUDGE, questionNos: [5, 6] }], [{ text: S_READ, judgment: '', questionNos: [3, 4] }]],
      [allOk, (x) => x.map((t, i) => (t === S_TONE ? { no: i + 1, ok: false, kind: 'exaggerated', reason: '횟수를 부풀림' } : { no: i + 1, ok: true, kind: 'ok', reason: '' }))],
    );
    const res = await runTwoCall(run, { ...base, targetBytes: 300 }, canRescue);
    expect(res.sentences).toEqual([S_READ]);
  });

  it('2. judgmentOnlyIssue: 인용한 말이 모두 판단 구절 안에 있을 때만 true', () => {
    const s = { text: '한 달 동안 매일 관찰하고 탐구력을 보임.', judgment: '탐구력을 보임' };
    expect(judgmentOnlyIssue(s, '「탐구력」은 응답에 없는 능력')).toBe(true);
    expect(judgmentOnlyIssue(s, '「매일」은 응답에 없는 횟수')).toBe(false);
    expect(judgmentOnlyIssue(s, '「매일」 부풀림, 「탐구력」도 넓음')).toBe(false);
    expect(judgmentOnlyIssue(s, '횟수와 기간을 부풀림')).toBe(false);
    expect(judgmentOnlyIssue({ ...s, judgment: '관찰하고' }, '「탐구력」')).toBe(false);
  });

  it('3. 불규칙 활용 받침(ㅅ·ㄷ·ㅂ)과 ㄹ이 떨어진 「~는」은 자르지 않고, 맞게 바꿀 수 있는 꼴은 맞게 바꿈', () => {
    const cut = (head: string) => dropJudgment({ text: `관찰한 내용을 바탕으로 새 이름을 ${head} 표현력을 보임.`, judgment: '표현력을 보임' })?.text ?? null;
    expect(cut('짓고')).toBeNull();
    expect(cut('짓는')).toBeNull();
    expect(cut('듣고')).toBeNull();
    expect(cut('돕고')).toBeNull();
    expect(cut('낫고')).toBeNull();
    expect(cut('붓고')).toBeNull();
    expect(cut('걷고')).toBeNull();
    expect(cut('만드는')).toBeNull();
    expect(cut('지으며')).toBe('관찰한 내용을 바탕으로 새 이름을 지음.');
    expect(cut('들으며')).toBe('관찰한 내용을 바탕으로 새 이름을 들음.');
    expect(cut('도우며')).toBe('관찰한 내용을 바탕으로 새 이름을 도움.');
    expect(cut('받고')).toBe('관찰한 내용을 바탕으로 새 이름을 받음.');
    expect(cut('씻고')).toBe('관찰한 내용을 바탕으로 새 이름을 씻음.');
    expect(cut('만들며')).toBe('관찰한 내용을 바탕으로 새 이름을 만듦.');
    expect(cut('찾아내는')).toBe('관찰한 내용을 바탕으로 새 이름을 찾아냄.');
  });
});
