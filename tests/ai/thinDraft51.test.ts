// @vitest-environment node
// 작업군51 B1·B2(세특): 답이 아주 짧은 학생을 분량 하한에 맞추려고 평가 말로 부풀리지 않음, 「~하는 모습을 보임」 되풀이.
// 학생 응답은 재시험 「응답 21」과 같은 꼴로 지어낸 것이며 실제 AI를 부르지 않는다.
import { describe, expect, it } from 'vitest';
import { materialTier, runTwoCall, writtenBytesOf, type StagedInput, type ToneDecision, type TwoCallGenerateOutput, type TwoCallRunner, type TwoCallVerifyOutput } from '../../src/ai/tasks';
import { runTask, type GenerateJSONParams, type Provider } from '../../src/ai';
import { draftSoftCheck, draftTask, type DraftInput, type DraftOutput } from '../../src/ai/tasks/draft';
import { polishTask, type PolishInput } from '../../src/ai/tasks/polish';
import { niceBytes } from '../../src/rules/check';
import { moseupFrameOverflow, repeatedEndingProblems } from '../../src/rules/judgment';
import { QUALITY_RULES } from '../../src/rules/qualityRules';

// 고르기 문항(홀수)과 쓰기 문항(짝수)이 번갈아 나오는 정보 설문(재시험과 같은 짜임)
const QA: [string, string, boolean][] = [
  ['문제를 풀 방법을 짤 때 내가 한 일은?', '순서도로 그림', true],
  ['어떤 문제를 어떤 단계로 나누었는지 쓰세요.', '우산 순서도', false],
  ['프로그램을 만들 때 내가 써 본 것은?', '조건문', true],
  ['만든 프로그램 이름과, 그 프로그램에서 가장 중요했던 코드나 블록의 역할을 쓰세요.', '비면 우산', false],
  ['프로그램이 이상하게 돌아갈 때 내가 한 일은?', '친구와 코드를 맞대어 봄', true],
  ['어떤 오류였는지와, 원인을 찾아 고친 방법을 쓰세요.', '띄어쓰기 때문', false],
  ['자료 수업에서 내가 한 일은?', '표나 그래프로 나타냄', true],
  ['모은 자료의 이름과, 그 자료로 알게 된 것 하나를 쓰세요.', '게임시간 그래프', false],
  ['인공지능이나 인터넷 자료를 쓸 때 내가 한 일은?', '출처를 확인함', true],
  ['확인한 자료와 확인 결과를 쓰세요.', '연도 다름', false],
  ['팀 프로젝트에서 내가 한 일은?', '기능을 나눠 맡음', true],
  ['내가 맡은 기능과 그 기능이 프로젝트에서 한 역할을 쓰세요.', '글 올리는 칸', false],
];
const questions = QA.map(([text, , choice], i) => ({ no: i + 1, text, ...(choice ? { choice: true } : {}) }));
const student = { label: '학생 A', answers: QA.map(([, text], i) => ({ no: i + 1, text })) };
const order = ['순서도 표현', '오류 찾기', '조건문 이해', '자료 확인'];

const staged = (withChoice: boolean): Pick<StagedInput, 'questions' | 'student' | 'targetBytes'> => ({
  questions: withChoice ? questions : questions.map(({ no, text }) => ({ no, text })),
  student,
  targetBytes: 750,
});

// 재시험 응답 21의 첫 초안과 같은 꼴(네 문장 모두 「~하는 모습을 보임」)
const PUFFED = [
  '비가 오는지에 따라 우산을 정하는 문제를 순서도로 그려 해결 방법을 짜며, 처리 순서를 그림으로 나타내는 모습을 보임.',
  '프로그램이 이상하게 돌아갈 때 친구와 코드를 맞대어 보며 오류 원인이 띄어쓰기에 있음을 찾아내어, 두 코드의 차이에서 오류를 좁혀 가는 모습을 보임.',
  '조건문을 써서 비가 오면 우산이 나오는 프로그램을 만들고 이를 가장 중요한 코드로 꼽아, 조건에 따라 실행이 갈리는 조건문의 역할을 짚어 내는 모습을 보임.',
  '자료를 활용할 때 출처를 확인하여 자료의 연도가 다르다는 점을 찾아내며, 자료가 만들어진 시기까지 따져 보는 모습을 보임.',
];
const SHORT = [
  '비가 오면 우산이 나오도록 조건문으로 프로그램을 만들고 순서도로 처리 순서를 나타냄.',
  '친구와 코드를 맞대어 보며 띄어쓰기 오류를 찾음.',
  '게임 시간 자료를 그래프로 나타내고, 출처를 확인해 연도가 다른 점을 찾음.',
];
const draftOut = (texts: string[]): DraftOutput => ({
  status: 'ok',
  evidencedCompetencies: order.map((name, i) => ({ name, reason: '응답에 있음', questionNos: [i * 2 + 2] })),
  selected: order.slice(0, texts.length),
  sentences: texts.map((text, i) => ({ text, questionNos: [i * 2 + 2], evidence: QA[i * 2 + 1]![1], competency: order[i]!, judgment: '' })),
  insufficientReason: '',
  compliance: [],
});
const draftIn: DraftInput = {
  mode: 'subject', subjectName: '정보', questions, student, competencyOrder: order,
  styleGuide: '', targetBytes: 750, maxBytes: 825, sampleSentences: [],
};

describe('작업군51 B1: 응답 21 같은 아주 짧은 답', () => {
  it('단계 쓰기의 글감 분량 판정: 고르기 문항이 표시되면 「매우 짧음」, 표시가 없으면 고른 칸까지 세어 「중간」', () => {
    const written = writtenBytesOf(staged(true));
    const all = writtenBytesOf(staged(false));
    // 경계: 목표 750바이트의 25% = 187.5바이트 미만이면 매우 짧음
    expect(written).toBe(105);
    expect(all).toBe(243);
    expect(materialTier(staged(true))).toBe('veryThin');
    expect(materialTier(staged(false))).toBe('medium');
  });

  it('말투를 정하지 않은 한 번 쓰기에도 「응답이 목표보다 적다」 안내가 붙음', () => {
    const user = draftTask.build(draftIn).user;
    expect(user).toContain('## 이 학생의 분량');
    expect(user).toContain('하한보다 짧아도 된다');
  });

  it('말투를 정하지 않은 한 번 쓰기도 응답보다 크게 길어지면 한 번 다시 쓰게 함', () => {
    expect(niceBytes(PUFFED.join(' '))).toBeGreaterThan(niceBytes(student.answers.map((a) => a.text).join(' ')) * 1.3);
    const soft = draftSoftCheck(draftOut(PUFFED), draftIn);
    expect((soft.once ?? []).join('\n')).toContain('학생 응답');
    const ok = draftSoftCheck(draftOut(SHORT), draftIn);
    expect((ok.once ?? []).join('\n')).not.toContain('크게 길어짐');
  });

  it('교정은 「분량」 지적이 없으면 늘리지 않고, 평가 말을 더 큰 말로 바꾸지 않음', () => {
    const pIn: PolishInput = {
      mode: 'subject', subjectName: '정보', questions, student, draft: PUFFED.join(' '), maxBytes: 825,
      codeIssues: [], reviewIssues: [], targetBytes: 750,
    };
    const sys = polishTask.build(pIn).system;
    expect(sys).toContain('「분량」 지적이 없으면 늘리지 않는다');
    expect(sys).toContain('돋보임');
    expect(sys).toContain('~찾음');
  });
});

describe('작업군51 B2(세특): 「~하는 모습을 보임」 되풀이', () => {
  it('한 번 쓰기 지시는 「모습을 보임」을 기본 꼴로 권하지 않고 한 일로 끝내게 함', () => {
    const sys = draftTask.build(draftIn).system;
    expect(sys).not.toContain('「~하는 모습을 보임」처럼 쓰고');
    expect(sys).toContain('「~하는 모습을 보임」은 한 글에 한 번까지');
  });

  it('검사 기준은 한 글에 2번까지: 3번째부터 짚음', () => {
    expect(moseupFrameOverflow(PUFFED.slice(0, 2))).toBeNull();
    expect(moseupFrameOverflow(PUFFED.slice(0, 3))).toContain('1, 2, 3번 문장');
    const soft = draftSoftCheck(draftOut(PUFFED.slice(0, 3)), { ...draftIn, targetBytes: 300, maxBytes: 330 });
    expect((soft.once ?? []).join('\n')).toContain('모습');
    const two = draftSoftCheck(draftOut([...PUFFED.slice(0, 2), SHORT[2]!]), { ...draftIn, targetBytes: 300, maxBytes: 330 });
    expect((two.once ?? []).join('\n')).not.toContain('모습(을/이)');
  });

  it('품질 규칙의 좋은 보기는 「돋보임·엿보임·뚜렷함」 같은 평가 끝으로 돌려 쓰지 않음', () => {
    const rule = QUALITY_RULES.find((x) => x.id === 'moseup-overuse')!;
    for (const g of rule.goodExamples) expect(g).not.toMatch(/돋보임|엿보임|뚜렷함|강점을 지님/);
  });
});

// ───── 검토 반영: 경로마다 같은 기준, 다시 쓰기는 학생당 한 번만 ─────
function seqProvider(replies: unknown[]): Provider & { calls: GenerateJSONParams[] } {
  const calls: GenerateJSONParams[] = [];
  return {
    id: 'anthropic',
    model: 'fake',
    calls,
    async generateJSON<T>(params: GenerateJSONParams) {
      calls.push(params);
      const data = replies[Math.min(calls.length - 1, replies.length - 1)];
      return { data: data as T, usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 }, model: 'fake' };
    },
  };
}
const tone: ToneDecision = { version: 1, undecided: [], summary: '', requests: [], samples: [], rejected: [], rules: [] };
const twoBase: StagedInput = {
  mode: 'subject', subjectName: '정보', school: { level: 'middle', grade: 1 }, competencyOrder: order,
  targetBytes: 750, maxBytes: 825, tone, classActivities: [], questions, student,
};
const gen = (texts: string[]): TwoCallGenerateOutput => ({
  enough: true, reason: '',
  sentences: texts.map((text, i) => ({ text, competency: order[i] ?? order[0]!, judgment: '', questionNos: [i * 2 + 2], activity: '' })),
});
const okAll = (n: number): TwoCallVerifyOutput => ({ verdicts: Array.from({ length: n }, (_, i) => ({ no: i + 1, ok: true, kind: 'ok' as const, reason: '' })) });
const twoRunner = (rounds: TwoCallGenerateOutput[]): { run: TwoCallRunner; calls: string[]; feedback: (string[] | undefined)[] } => {
  const calls: string[] = [];
  const feedback: (string[] | undefined)[] = [];
  let g = 0;
  let last = 0;
  const run: TwoCallRunner = async (task, input) => {
    calls.push(task.name);
    if (task.name === 'twoCallGenerate') {
      feedback.push((input as { feedback?: string[] }).feedback);
      const out = rounds[Math.min(g++, rounds.length - 1)]!;
      last = out.sentences.length;
      return out as never;
    }
    return okAll((input as { sentences: string[] }).sentences.length || last) as never;
  };
  return { run, calls, feedback };
};

describe('작업군51 검토: 생성+검증 두 번 쓰기 경로', () => {
  it('「매우 짧음」 학생의 1바퀴 글이 부풀었으면 2바퀴에서 통째로 한 번만 다시 씀', async () => {
    const r = twoRunner([gen(PUFFED), gen(SHORT)]);
    const res = await runTwoCall(r.run, twoBase);
    expect(r.calls).toEqual(['twoCallGenerate', 'twoCallVerify', 'twoCallGenerate', 'twoCallVerify']);
    expect(r.feedback[1]!.join('\n')).toContain('크게 길어짐');
    expect(r.feedback[1]!.join('\n')).toContain('모습');
    expect(res.sentences).toEqual(SHORT);
  });

  it('2바퀴도 부풀어도 더 돌지 않음(최대 2바퀴), 2바퀴가 비면 1바퀴 글로 돌아옴', async () => {
    const again = twoRunner([gen(PUFFED)]);
    const res = await runTwoCall(again.run, twoBase);
    expect(again.calls).toHaveLength(4);
    expect(res.rounds).toBe(2);
    const empty = twoRunner([gen(PUFFED), { enough: false, reason: '쓸 것이 없음', sentences: [] }]);
    const back = await runTwoCall(empty.run, twoBase);
    expect(back.enough).toBe(true);
    expect(back.sentences).toEqual(PUFFED);
  });

  it('「모습을 보임」 2번은 받고 3번째부터 다시 씀(부풀림이 아니어도)', async () => {
    const rich: StagedInput = { ...twoBase, targetBytes: 300, maxBytes: 330 };
    const two = twoRunner([gen([...PUFFED.slice(0, 2), SHORT[2]!])]);
    await runTwoCall(two.run, { ...rich, maxBytes: 825 });
    expect(two.feedback[1]?.join('\n') ?? '').not.toContain('모습(을/이)');
    const three = twoRunner([gen(PUFFED.slice(0, 3)), gen(SHORT)]);
    await runTwoCall(three.run, { ...rich, maxBytes: 825 });
    expect(three.feedback[1]!.join('\n')).toContain('모습(을/이)');
    expect(three.calls).toHaveLength(4);
  });
});

describe('작업군51 검토: 단계 쓰기·한 번 쓰기도 같은 기준', () => {
  it('단계 쓰기 쓰기 검사(repeatedEndingProblems): 「모습을 보임」 2번은 받고 3번째부터 짚음', () => {
    const two = repeatedEndingProblems([PUFFED[0]!, PUFFED[1]!, SHORT[2]!]).join('\n');
    expect(two).not.toContain('모습');
    expect(repeatedEndingProblems(PUFFED.slice(0, 3)).join('\n')).toContain('한 글에 2번까지');
  });

  it('한 번 쓰기: 부풀림·「모습」은 once 사유(같은 글이 계속 와도 호출은 retryOnCheck+1=3번을 넘지 않고, 남으면 기록으로 받음)', async () => {
    const p = seqProvider([draftOut(PUFFED)]);
    const res = await runTask(p, draftTask, draftIn);
    expect(draftTask.retryOnCheck).toBe(2);
    expect(p.calls.length).toBeLessThanOrEqual(3);
    expect(p.calls[1]!.user).toContain('크게 길어짐');
    expect(res.warnings.join('\n')).toContain('크게 길어짐');
    const soft = draftSoftCheck(draftOut(PUFFED), draftIn);
    expect(soft.fix.join('\n')).not.toContain('크게 길어짐');
    expect(soft.fix.join('\n')).not.toContain('꼴로 끝남');
  });
});
