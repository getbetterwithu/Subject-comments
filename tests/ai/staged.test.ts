import { describe, expect, it } from 'vitest';
import {
  type MaterialOutput, type ReadOutput, type WriteInput, type WriteOutput, type StageRunner, type StagedInput, type ToneDecision, type VerifyOutput,
  UNPOLISHED_NOTE, canRescue, writeMinBytes, lengthNote, widenScenes, fallbackScenes, usefulAnswer, FILL_FORBIDDEN, FILL_STOP, enoughWritten, groundsOf, joinLeaning, materialTask, rankScenes, sceneLimit, onlyChosen, inOrder, placed, readHints, readTask, renderAnswers, repeated, runStaged, runTask, sentenceFlags, tidy, verifyTask, writeTask,
  thinMaterial, isVeryThin, shortContextLabel, writtenBytesOf, unsupportedEmotionFlags, surveyWordingFlags, repeatedActivityProblems, AVG_BYTES_PER_CHAR,
  materialTier, MATERIAL_TIER_LABEL, unsupportedDegreeFlags,
  inventedActivityFlags, questionActivityEchoProblems, unusedMaterialOf, recoverActivityActionFlags,
  chosenEcho, hasOwnFact, titleOnly, dropChosenEchoes, judgmentEchoesAction, neighborEcho, RECOVER_REASON, ownAnswers,
  echoWithin, EMPTY_DRAFT_NOTE, sentenceCharLimit, effectiveSentenceCharLimit, longSentenceProblems, sceneSplitProblems, TONE_AXES, judgmentAsMeans, judgmentMeansProblems, FILL_ALLOWED,
  recoverFixedAllowed, isEmptyScene, recoverTask,
} from '../../src/ai/tasks';
import { MAX_JEOM_COUNT, MAX_MOSEUP_COUNT, judgmentEnding, nounJudgment, repeatedEndingProblems } from '../../src/rules/judgment';
import { checkQuality } from '../../src/rules/qualityRules';
import { AiError, type AiErrorKind } from '../../src/ai/errors';
import { type Provider, emptyUsage } from '../../src/ai/types';
import { flowProblems } from '../../src/rules/naturalFlow';

const tone: ToneDecision = {
  version: 1, undecided: [], summary: '', requests: [], samples: [], rejected: [],
  rules: [{ axis: '', axisName: '', side: '', sideName: '', rule: '쉬운 말로 쓴다.', evidenceNos: [], requestNos: [], confidence: 'high' }],
} as unknown as ToneDecision;

const input: StagedInput = {
  mode: 'subject', subjectName: '과학', tone, competencyOrder: ['탐구', '해석'], targetBytes: 1500, maxBytes: 1650, classActivities: ['발표'],
  questions: [{ no: 1, text: '한 일', choice: true }, { no: 2, text: '해 본 실험' }, { no: 3, text: '알게 된 것' }, { no: 4, text: '궁금한 것' }],
  student: {
    label: '학생 A',
    answers: [
      { no: 1, text: '표로 정리함' },
      { no: 2, text: '모래와 진흙에 물을 부어 빠지는 시간을 쟀다' },
      { no: 3, text: '알갱이가 큰 모래에서 물이 더 빨리 빠졌다고 발표했다' },
      { no: 4, text: '자갈을 섞으면 어떻게 될지 궁금해서 다시 해 봤다' },
    ],
  },
};
const material: MaterialOutput = {
  status: 'ok', insufficientReason: '',
  scenes: [{ topic: '물 빠짐', steps: [{ kind: '한 일', what: '모래와 진흙에 물을 부어 시간을 잼' }, { kind: '알맹이', what: '모래가 더 빠름' }], questionNos: [2, 3], competency: '탐구', judgment: '', activity: '발표' }, { topic: '자갈', steps: [{ kind: '한 일', what: '자갈을 섞어 다시 함' }, { kind: '알맹이', what: '더 빨라짐' }], questionNos: [4], competency: '탐구', judgment: '', activity: '' }],
  competencies: [{ name: '탐구', reason: '조건을 바꿈', questionNos: [2] }],
};
/** 273a: 매우 짧은 글은 읽기의 삭제를 하한 없이 받으므로, 삭제를 막는 하한 보호는 중간 등급 글로 봄(input은 매우 짧음) */
const midIn: StagedInput = { ...input, student: { ...input.student, answers: input.student.answers.map((a) => (a.no === 4 ? { ...a, text: `${a.text} ${'자갈을 반쯤 섞어 다시 부으니 물이 조금 더 빨리 빠졌다. '.repeat(8)}`.trim() } : a)) } };
const S1 = '모래와 진흙에 물을 부어 빠지는 시간을 비교하고 그 결과를 발표함.';
const S2 = '자갈을 섞음을 통한 다시 해 봄을 실시함.';
const S3 = '알갱이가 크면 물이 매우 빨리 빠진다고 정리함.';
/** ②의 답: 문장마다 장면 번호와 판단 */
const W = (ts: string[], judgment = ''): { parts: { scene: number; text: string; judgment: string }[] } => ({ parts: ts.map((text) => ({ scene: 1, text, judgment })) });
const keep = (no: number): ReadOutput['parts'][number] => ({ nos: [no], snag: '없는 것과 같음', verdict: 'keep', rewrite: '' });

/** 단계마다 정해 둔 답을 돌려주고, 받은 입력을 남김. 오류를 넣으면 그 단계에서 던짐 */
function runner(over: Partial<Record<string, unknown>> = {}): { run: StageRunner; calls: { name: string; input: unknown; weight: string }[] } {
  const calls: { name: string; input: unknown; weight: string }[] = [];
  const base: Record<string, unknown> = { material, write: W([S1, S2, S3]), read: { whole: '', parts: [1, 2, 3].map(keep) }, verify: { issues: [] }, recover: { additions: [] }, ...over };
  return {
    calls,
    run: async (task, i, weight) => {
      calls.push({ name: task.name, input: i, weight });
      const out = base[task.name];
      if (out instanceof Error) throw out;
      return out as never;
    },
  };
}

describe('단계를 나누어 쓰기', () => {
  it('네 번 부르고, 읽는 단계에는 응답과 글감을 주지 않음', async () => {
    const { run, calls } = runner();
    const out = await runStaged(run, input);
    expect(calls.filter((c) => c.name !== 'recover').map((c) => `${c.name}:${c.weight}`)).toEqual(['material:light', 'write:write', 'read:light', 'verify:light']);
    expect(out).toMatchObject({ enough: true, picked: ['탐구'], sentences: [S1, S2, S3], changes: [], open: [] });
    expect(JSON.stringify(calls[2]!.input)).not.toMatch(/student|scenes|tone/);
    const read = readTask.build(calls[2]!.input as never);
    expect(read.system + read.user).not.toMatch(/네가 쓴|당신이 쓴|학생 응답/);
  });

  it('걸린 문장만 새로 쓰고, 새로 쓴 문장도 응답과 맞대어 봄', async () => {
    const again = '자갈을 섞어 같은 과정을 다시 해 봄.';
    const fixed = '알갱이가 크면 물이 빨리 빠진다고 정리함.';
    const { run, calls } = runner({
      read: { whole: '', parts: [keep(1), { nos: [2], snag: '실시함', verdict: 'rewrite', rewrite: again }, keep(3)] },
      verify: { issues: [{ no: 3, kind: 'exaggerated', quote: '매우', reason: '응답에 없는 정도', clause: '', fixed }] } satisfies VerifyOutput,
    });
    const out = await runStaged(run, input);
    expect((calls[3]!.input as { sentences: string[] }).sentences).toEqual([S1, again, S3]);
    expect(out.sentences).toEqual([S1, again, fixed]);
    expect(out.first).toBe([S1, S2, S3].join(' '));
    expect(out.changes.map((c) => c.after)).toEqual([again, fixed]);
  });

  it('되풀이된 문장은 빼되 모두 빼지는 않고, 280d: 하한 밑이 되어도 삭제를 받음', async () => {
    const drop = (no: number): unknown => ({ nos: [no], snag: '되풀이', verdict: 'drop', rewrite: '' });
    const small = { ...input, targetBytes: 60, maxBytes: 70 };
    expect((await runStaged(runner({ read: { whole: '', parts: [drop(1), drop(2), keep(3)] } }).run, small)).sentences).toEqual([S3]);
    expect((await runStaged(runner({ read: { whole: '', parts: [drop(1), drop(2), drop(3)] } }).run, { ...input, targetBytes: 0, maxBytes: 500 })).sentences).toEqual([S1, S2, S3]);
    const taken = await runStaged(runner({ read: { whole: '', parts: [drop(1), keep(2), keep(3)] } }).run, midIn);
    expect(taken.sentences).not.toContain(S1);
    expect(taken.blocked?.some((b) => b.stage === 'read' && b.before === S1)).toBeFalsy();
  });

  it('내용 없는 토막은 이웃 문장과 합침', async () => {
    const one = '모래와 진흙에 물을 부어 빠지는 시간을 비교하고 자갈을 섞어 다시 해 본 결과를 발표함.';
    const small = { ...input, targetBytes: 150, maxBytes: 220 };
    const out = await runStaged(runner({ read: { whole: '토막 남', parts: [{ nos: [1, 2], snag: '비교하고', verdict: 'rewrite', rewrite: one }, keep(3)] } }).run, small);
    expect(out.sentences).toEqual([one, S3]);
    expect(out.changes[0]).toMatchObject({ before: `${S1} ${S2}`, after: one });
  });

  it('고친 문장이 없는 지적은 선생님이 보게 남김', async () => {
    const issue = { no: 3, kind: 'not_in_response', quote: '빨리', reason: '응답과 다름', clause: '', fixed: '' };
    const out = await runStaged(runner({ verify: { issues: [issue] } }).run, input);
    expect(out.sentences).toContain(S3);
    expect(out.open).toEqual([issue]);
  });

  it('글을 쓴 뒤 한도에 걸리면 그때까지의 글을 내고, 쓰기 전이면 그대로 던짐', async () => {
    const limit = new AiError('rate_limit', '한도');
    const rescued = await runStaged(runner({ verify: limit, read: { whole: '', parts: [keep(1), { nos: [2], snag: '실시함', verdict: 'rewrite', rewrite: '자갈을 섞어 같은 과정을 다시 해 봄.' }, keep(3)] } }).run, input, canRescue);
    expect(rescued.rescued).toBe(limit);
    expect(rescued.sentences[1]).toBe('자갈을 섞어 같은 과정을 다시 해 봄.');
    await expect(runStaged(runner({ write: limit }).run, input, canRescue)).rejects.toBe(limit);
    const refused = new AiError('refusal', '거절');
    await expect(runStaged(runner({ read: refused }).run, input, canRescue)).rejects.toBe(refused);
  });

  it('알맹이가 없는 장면은 다른 장면이 넉넉할 때만 뺌(접수38: 좋은 장면이 둘 이상이면 보충하지 않음)', async () => {
    const empty: MaterialOutput['scenes'][number] = { topic: '토의', steps: [{ kind: '한 일', what: '토의에 참여함' }], questionNos: [3], competency: '해석', judgment: '', activity: '' };
    const scenesOf = async (scenes: MaterialOutput['scenes'], targetBytes = 500): Promise<number> => {
      const { run, calls } = runner({ material: { ...material, scenes } });
      await runStaged(run, { ...input, targetBytes, maxBytes: Math.floor(targetBytes * 1.1) });
      return (calls[1]!.input as { scenes: unknown[] }).scenes.length;
    };
    expect(await scenesOf([...material.scenes, empty])).toBe(2);
    // 접수38 검토 반영: 좋은 장면이 2개 이상이면 1500바이트에서도 알맹이 없는 장면은 다시 붙이지 않음
    expect(await scenesOf([...material.scenes, empty], 1500)).toBe(2);
    expect(await scenesOf([material.scenes[0]!, empty])).toBe(2);
    // 「한 일」로만 적혀도 왜 골랐는지, 무엇을 같게 두었는지가 있으면 남김
    const steps = (...what: string[]): typeof empty => ({ ...empty, steps: what.map((x) => ({ kind: '한 일' as const, what: x })) });
    for (const x of [
      steps('아침마다 김이 나는 모습이 우리 동네 같아서 오래된 떡집을 고름', '시루 그림을 그려 넣음'),
      steps('준비물을 사는 곳이어서 문구점을 고름'),
      steps('바꿀 조건으로 날개 길이를 고름', '높이를 같게 맞춤'),
    ]) expect(await scenesOf([...material.scenes, x], 1500)).toBe(3);
    for (const x of [steps('조사할 장소를 고름'), steps('발표에 참여해서 친구와 이야기함'), steps('같은 모둠과 지도를 만듦')]) expect(await scenesOf([...material.scenes, x])).toBe(2);
  });
  it('무엇을 고쳤는지 빠진 답으로 만든 장면은 다른 장면이 둘 이상이면 뺌', async () => {
    const count = async (text: string, others = material.scenes, targetBytes = 500): Promise<number> => {
      const fix: MaterialOutput['scenes'][number] = { topic: '회로', steps: [{ kind: '알맹이', what: '직렬로 잘못 이은 것을 병렬로 고침' }], questionNos: [5], competency: '해석', judgment: '', activity: '' };
      const { run, calls } = runner({ material: { ...material, scenes: [...others, fix] } });
      await runStaged(run, { ...input, targetBytes, maxBytes: Math.floor(targetBytes * 1.1), questions: [...input.questions, { no: 5, text: '막힌 곳' }], student: { ...input.student, answers: [...input.student.answers, { no: 5, text }] } });
      return (calls[1]!.input as { scenes: unknown[] }).scenes.length;
    };
    for (const t of ['직렬을 병렬로 해서 고쳤어요.', '순서를 바꿔서 해결했다']) expect(await count(t)).toBe(2);
    expect(await count('직렬을 병렬로 해서 고쳤어요.', [material.scenes[0]!])).toBe(2);
    for (const t of ['전압계를 직렬로 이어서 바늘이 안 움직였고 병렬로 고쳤어요.', '따지는 말투를 부탁하는 말투로 고침', '음을 고쳤어요. 앱으로 들어 봤어요.']) expect(await count(t, material.scenes, 1500)).toBe(3);
    // 접수38 검토 반영: 좋은 장면이 2개 이상이면 흐린 답의 장면도 다시 붙이지 않음
    expect(await count('직렬을 병렬로 해서 고쳤어요.', material.scenes, 1500)).toBe(2);
  });
  it('답에 없는 정도 말을 붙이면 짚고, 답에 있으면 그대로 둠', () => {
    const flag = (s: string, text: string): string => sentenceFlags(s, { ...input, student: { ...input.student, answers: [{ no: 2, text }] } }).join();
    expect(flag('막대를 덧대어 다리가 더 오래 버틴다는 점을 확인함.', '막대를 덧대고 다시 했더니 더 버텼어요')).toContain('학생 답에 없는 정도 「오래」');
    expect(flag('막대를 덧대어 다리가 더 버틴다는 점을 확인함.', '막대를 덧대고 다시 했더니 더 버텼어요')).not.toContain('정도');
    expect(flag('막대를 덧대어 다리가 더 오래 버틴다는 점을 확인함.', '덧대니 30초나 버텼어요')).not.toContain('정도');
    expect(flag('물이 더 빨리 빠진다는 점을 찾아냄.', '모래가 물이 빠르게 빠졌어요')).not.toContain('정도');
    expect(flag('오래된 떡집을 많이 찾는 이유를 적음.', '떡집에 사람이 많아요')).not.toContain('정도');
  });

  it('내용 있는 답이 하나도 없을 때만 글을 쓰지 않음(254: 글감 고르기가 쓸 장면이 없다고 해도 답이 있으면 씀)', async () => {
    const insufficient = { material: { ...material, status: 'insufficient' as const, insufficientReason: '답이 없음', scenes: [] } };
    const blank: StagedInput = { ...input, student: { label: '학생 A', answers: [{ no: 1, text: '' }, { no: 2, text: '없음' }, { no: 3, text: '모르겠어요' }, { no: 4, text: '  ' }] } };
    const { run, calls } = runner(insufficient);
    expect(await runStaged(run, blank)).toMatchObject({ enough: false, insufficientReason: '답이 없음', sentences: [] });
    expect(calls).toHaveLength(1);
    // 답이 있으면 답마다 한 일 장면을 만들어 끝까지 씀
    const more = runner(insufficient);
    const out = await runStaged(more.run, input);
    expect(out.enough).toBe(true);
    expect(out.sentences.length).toBeGreaterThan(0);
    expect(more.calls.map((c) => c.name).slice(0, 4)).toEqual(['material', 'write', 'read', 'verify']);
    // 쓰는 단계는 답에 적힌 것을 한 일로 받음(지어낸 장면이 없음)
    const got = (more.calls[1]!.input as { scenes: MaterialOutput['scenes'] }).scenes;
    expect(got.map((x) => x.steps.map((y) => y.what).join())).toEqual(input.student.answers.filter((a) => a.no !== 1).map((a) => a.text));
  });
});

describe('단계마다 받는 것', () => {
  it('직접 쓴 답이 넉넉하면 보기에서 고른 답은 뜻을 알아보는 데만 쓰라고 따로 보임', () => {
    expect(enoughWritten(input.questions, input.student)).toBe(true);
    const shown = renderAnswers(input.questions, input.student);
    expect(shown).toMatch(/### 직접 쓴 답[\s\S]*모래[\s\S]*### 뜻을 알아보는 데만 쓰는 고른 답\(글에 옮기지 않음\)[\s\S]*표로 정리함/);
    expect(shown).not.toContain('### 보기에서 고른 답');
    // 글감 고르기와 사실 확인이 같은 모양으로 받음
    expect(materialTask.build(input).user).toContain(shown);
    expect(verifyTask.build({ mode: 'subject', subjectName: '과학', questions: input.questions, student: input.student, sentences: [S1] }).user).toContain(shown);
    const thin = { ...input.student, answers: input.student.answers.map((a) => (a.no > 2 ? { ...a, text: '모르겠어요 잘 기억이 안 나요' } : a)) };
    expect(enoughWritten(input.questions, thin)).toBe(false);
    expect(renderAnswers(input.questions, thin)).toContain('### 보기에서 고른 답');
  });

  it('글감: 없는 문항·활동·역량을 돌려보내고, 활동은 붙이지 않아도 됨', () => {
    expect(materialTask.check!(material, input)).toEqual([]);
    const bad: MaterialOutput = { ...material, scenes: [{ topic: '', steps: [{ kind: '한 일', what: ' ' }], questionNos: [9], competency: '탐구', judgment: '', activity: '토론' }], competencies: [{ name: '창의', reason: '', questionNos: [] }] };
    const p = materialTask.check!(bad, input).join('\n');
    for (const x of ['steps가 비어', '없는 문항 번호 9', '「토론」', '창의']) expect(p).toContain(x);
    expect(materialTask.check!({ ...material, scenes: material.scenes.map((s) => ({ ...s, activity: '' })) }, input)).toEqual([]);
  });

  it('쓰기: 응답 원문은 주지 않고, 같은 순위에서 고르지 않은 활동은 쓰지 말라고 알림', () => {
    const base = { ...input, classActivities: ['발표', '보고서 제출'] };
    const { user } = writeTask.build({ base, scenes: material.scenes });
    expect(user).toContain('모래와 진흙에 물을 부어 시간을 잼');
    expect(user).not.toContain('궁금해서');
    expect(user).toMatch(/쓰지 않을 활동 말\n보고서 제출/);
    expect(writeTask.build({ base: input, scenes: material.scenes }).user).not.toContain('쓰지 않을 활동 말');
    expect(writeTask.softCheck!(W(['시간을 비교함.']), { base: input, scenes: material.scenes }).note.join()).toContain('발표');
  });

  it('읽기: 문장마다 걸리는 자리를 적지 않으면 돌려보냄', () => {
    const i = { mode: 'subject' as const, subjectName: '과학', sentences: [S1, S2], hints: [] };
    expect(readTask.check!({ whole: '', parts: [keep(1), keep(2)] }, i)).toEqual([]);
    const p = readTask.check!({ whole: '', parts: [{ ...keep(1), snag: ' ' }] }, i).join('\n');
    expect(p).toContain('1번 문장에서 가장 걸리는 자리');
    expect(p).toContain('1~2번 문장을 차례대로');
    expect(readTask.check!({ whole: '', parts: [keep(1), { ...keep(2), verdict: 'rewrite' }] }, i).join()).toContain('새로 쓰지 않음');
  });

  it('사실 확인: 없는 문장 번호만 돌려보내고, 글자가 다른 인용으로는 다시 부르지 않음', () => {
    const i = { mode: 'subject' as const, subjectName: '과학', questions: input.questions, student: input.student, sentences: [S1] };
    const x = { no: 1, kind: 'rule' as const, quote: '없는 구절', reason: '', clause: '', fixed: '' };
    expect(verifyTask.check!({ issues: [x] }, i)).toEqual([]);
    expect(verifyTask.check!({ issues: [{ ...x, quote: '물을 부어' }] }, i)).toEqual([]);
    expect(verifyTask.check!({ issues: [{ ...x, no: 5 }] }, i).join()).toContain('없는 문장 번호');
  });

  it('코드가 짚은 곳에 문장 번호를 붙여 넘김', () => {
    const h = readHints(['물 빠지는 법을 순서를 나누어 정리함.', '★ 표시를 붙여 물이 빠지는 시간을 표로 정리하고 모둠 친구들에게 보여 줌.'], input).join('\n');
    expect(h).toMatch(/1번 문장.*목적어가 겹침/);
    expect(h).toMatch(/2번 문장.*★/);
    const picked = { ...input, student: { ...input.student, answers: [{ no: 1, text: '바꿀 조건 하나를 정함, 표로 정리함' }] } };
    expect(readHints(['바꿀 조건 하나를 정함으로써 물 빠짐을 비교함.'], picked).join()).toContain('「바꿀조건하나를정함」은 설문 보기 글과 똑같음');
    expect(readHints(['결과를 표로 정리하며 모래에서 물이 더 빨리 빠진다는 점을 찾아냄.'], picked).join()).not.toContain('보기 글');
  });
});

describe('코드가 재는 것', () => {
  const flags = (s: string): string => sentenceFlags(s, { ...input, classActivities: ['발표', '토의'] }).join('\n');
  it('앞 문장에 기댄 첫머리, 빈 문장, 긴 문장, 활동 둘, 답에 없는 숫자', () => {
    expect(flags('이 결과를 정리하여 탐구 보고서를 작성함.')).toContain('「이 결과를」');
    expect(flags('그중 모래에서 물이 가장 빨리 빠진다고 봄.')).toContain('「그중」');
    expect(flags('실험 결과를 표로 정리함.')).toContain('했다는 말뿐');
    expect(flags(`${'물이 빠지는 시간을 재고 '.repeat(10)}정리함.`)).toContain('120자가 넘음');
    expect(flags('물 빠짐을 발표하고 빗물 저장을 주제로 한 토의에서 의견을 냄.')).toContain('활동이 둘 이상');
    expect(flags('모래에서 물이 37초 만에 빠진다는 점을 찾아냄.')).toContain('숫자 37');
  });
  it('짧아도 알맹이가 있는 문장은 짚지 않음', () => {
    for (const ok of ['알갱이가 크면 물이 빨리 빠진다고 정리함.', '두 흙의 물 빠짐 차이를 비교함.']) expect(flags(ok), ok).toBe('');
  });
  it('다시 써도 남으면 선생님 확인으로 내고, ④에도 알려 줌', async () => {
    const bad = '이 결과를 표로 정리하여 모래에서 물이 빨리 빠진다는 점을 보임.';
    const { run, calls } = runner({ write: W([S1, bad, S3]) });
    const out = await runStaged(run, input);
    expect((calls[3]!.input as { hints: string[] }).hints.join()).toContain('2번 문장: 「이 결과를」');
    expect(out.open).toMatchObject([{ no: 2, kind: 'rule', quote: bad }]);
  });
});

describe('활동은 답에 드러났을 때만', () => {
  const role: StagedInput = {
    ...input, subjectName: '도덕', classActivities: ['역할극', '사례 발표', '보고서 제출', '모둠 토론'],
    questions: [{ no: 1, text: '상대 입장을 생각해 보는 활동에서 한 일', choice: true }, { no: 2, text: '활동 이름과 새로 알게 된 점' }, { no: 3, text: '다룬 사례와 내 선택' }, { no: 4, text: '대화 주제와 배운 점' }],
    student: { label: '학생 A', answers: [{ no: 1, text: '역할극에서 상대 역을 맡음' }, { no: 2, text: '강아지 입장 말을 글로 썼어요. 목줄이 짧으면 답답하겠다고 느꼈어요' }, { no: 3, text: '공원 목줄 사례요. 결과를 따져 봤어요. 발표는 못 했어요' }, { no: 4, text: '모둠에서 토론을 했고 사람마다 생각이 달랐어요' }] },
  };
  it('답에 나온 활동만 남기고, 보기에서 고른 답에 나온 것도 그 묶음의 장면에 붙임', async () => {
    expect([...groundsOf(role)]).toEqual([['역할극', { nos: [1, 2], quote: '역할극에서 상대 역을 맡음' }], ['보고서 제출', { nos: [1, 2, 3, 4], quote: '', open: true }], ['모둠 토론', { nos: [4], quote: '모둠에서 토론을 했고 사람마다 생각이 달랐어요' }]].sort((a, b) => role.classActivities!.indexOf(a[0] as string) - role.classActivities!.indexOf(b[0] as string)));
    const scene = (questionNos: number[], activity: string): MaterialOutput['scenes'][number] => ({ topic: '목줄', steps: [{ kind: '한 일', what: '살핌' }, { kind: '알맹이', what: '답답함' }], questionNos, competency: '탐구', judgment: '', activity });
    const { run, calls } = runner({ material: { ...material, scenes: [scene([2], '역할극'), scene([3], '역할극'), scene([4], '모둠 토론')] } });
    await runStaged(run, role);
    expect((calls[1]!.input as { scenes: { activity: string }[] }).scenes.map((s) => s.activity)).toEqual(['역할극', '', '모둠 토론']);
    const { user } = materialTask.build(role);
    expect(user).toContain('「역할극」: 1, 2번 문항. 답: 역할극에서 상대 역을 맡음');
    expect(user).toContain('「보고서 제출」: 한 번만');
    // 268b #1: 답에 드러나지 않아도 교사가 체크한 활동은 글감 활동 목록에 표시함(반응 지어내기 금지)
    expect(user).toContain('「사례 발표」: 교사 체크·학생 답에 없음');
  });
  it('답에 없는 발표는 한 장면에만 붙이고, 짝과 다른 내용에 붙은 이름은 이름만 빼게 함', async () => {
    const base: StagedInput = { ...input, student: { ...input.student, answers: input.student.answers.map((a) => ({ ...a, text: a.text.replace('빠졌다고 발표했다', '빠졌다') })) } };
    const both = material.scenes.map((s) => ({ ...s, activity: '발표' }));
    const second = '자갈을 섞어 다시 해 보니 더 빨라짐을 확인하여 발표함.';
    const { run, calls } = runner({ material: { ...material, scenes: both }, write: W([S1, second]), read: { whole: '', parts: [keep(1), keep(2)] } });
    await runStaged(run, base);
    expect((calls[1]!.input as { scenes: { activity: string }[] }).scenes.map((s) => s.activity)).toEqual(['발표', '']);
    const hints = (calls[3]!.input as { hints: string[] }).hints.join('\n');
    expect(hints).toMatch(/2번 문장: 「발표」는 이 내용에 붙은 활동이 아님/);
    expect(hints).not.toMatch(/1번 문장: 「발표」/);
  });
  it('활동을 붙인 장면이 없으면 활동을 쓰라고 하지 않음', () => {
    const scenes = material.scenes.slice(0, 1).map((s) => ({ ...s, activity: '' }));
    const j = '조건을 하나씩 바꾸어 원인을 좁혀 가는 탐구력';
    expect(writeTask.softCheck!(W([`모래와 진흙에 물을 부어 빠지는 시간을 비교하며 ${j}을 보임.`], j), { base: { ...input, targetBytes: 150, maxBytes: 165 }, scenes }).fix).toEqual([]);
  });
});

describe('장면의 자리', () => {
  it('같은 작품을 다룬 장면끼리만 문항 차례로 놓음', () => {
    const scene = (topic: string, no: number): MaterialOutput['scenes'][number] => ({ topic, steps: [{ kind: '알맹이', what: '알아냄' }], questionNos: [no], competency: '', judgment: '', activity: '' });
    const fix = scene('‘바람 부는 언덕’ 고치기', 6);
    const plan = scene('‘바람 부는 언덕’ 주제 정하기', 2);
    const poster = scene('안내 그림', 4);
    expect(inOrder([fix, poster, plan])).toEqual([plan, poster, fix]);
    expect(inOrder([poster, scene('명화 감상', 1)]).map((s) => s.topic)).toEqual(['안내 그림', '명화 감상']);
  });
});

describe('고치지 못한 자리는 추려서 한 번 더', () => {
  const X = '모래와 진흙을 의심하여 물을 부어 빠지는 시간을 비교함.';
  const issue = { no: 1, kind: 'not_in_response' as const, quote: '의심하여', reason: '차례가 바뀜', clause: '', fixed: '' };
  /** 확인 단계가 부를 때마다 차례로 다른 답을 냄 */
  const twice = (first: string[], answers: VerifyOutput[]): ReturnType<typeof runner> => {
    const r = runner({ write: W(first), read: { whole: '', parts: first.map((_, i) => keep(i + 1)) } });
    return { calls: r.calls, run: async (task, i, w) => { const out = await r.run(task, i, w); return (task.name === 'verify' ? answers.shift() ?? { issues: [] } : out) as never; } };
  };
  it('차례가 바뀐 문장을 고쳐 쓰고, 그래도 못 고치면 선생님 확인', async () => {
    const good = '모래와 진흙에 물을 부어 빠지는 시간을 비교한 뒤 이유를 의심함.';
    const a = twice([X, S3], [{ issues: [issue] }, { issues: [{ ...issue, fixed: `1. ${good}` }] }]);
    const out = await runStaged(a.run, input);
    expect(a.calls[4]!.input).toMatchObject({ sentences: [X], again: true, hints: ['1번 문장: 차례가 바뀜'] });
    expect(out.sentences).toEqual([good, S3]);
    expect(out.open).toEqual([]);
    const b = twice([S3, X], [{ issues: [{ ...issue, no: 2 }] }, { issues: [] }]);
    expect((await runStaged(b.run, input)).open).toMatchObject([{ no: 2, reason: '차례가 바뀜' }]);
    expect(b.calls.filter((c) => c.name !== 'recover')).toHaveLength(5); // 280b: 매우 짧은 답도 회복을 부를 수 있어 회복 호출은 셈에서 뺌
  });
  it('지적의 번호가 어긋나면 인용이 든 문장을 고침(다른 문장을 덮어쓰지 않음)', async () => {
    const fixed = '알갱이가 크면 물이 빨리 빠진다고 정리함.';
    const out = await runStaged(twice([S1, S3], [{ issues: [{ ...issue, no: 1, quote: '매우 빨리', fixed }] }]).run, input);
    expect(out.sentences).toEqual([S1, fixed]);
    expect(placed({ ...issue, no: 1, quote: '물이 아주 빨리 빠진다고', fixed }, [S1, S3]).no).toBe(2);
    expect(placed({ ...issue, no: 1, quote: '어디에도 없는 말', fixed: '' }, [S1, S3]).no).toBe(1);
  });
  it('말이 걸리는 자리는 확인 단계에 알리되, 남아도 더 부르지 않음', async () => {
    const other = '공을 몰고 가다가 친구에게 패스했으며, 친구가 득점함.';
    const a = twice([S1, other], [{ issues: [] }]);
    expect((await runStaged(a.run, input)).open).toEqual([]);
    expect((a.calls[3]!.input as { hints: string[] }).hints.join()).toMatch(/2번 문장: 「친구가 득점함」처럼 남이 한 일로 끝남/);
    expect(a.calls.filter((c) => c.name !== 'recover')).toHaveLength(4);
  });
  it('같은 문장이 되풀이되면 긴 쪽만 남기고, 한 활동의 다른 두 문장은 둠', async () => {
    const [p, q] = ['팀 활동에서 공을 몰고 가다 친구에게 패스하여 득점을 도움.', '농구 경기에서 공을 몰고 가다 친구에게 패스하여 득점을 도움.'];
    expect(repeated([p, S1, q])).toEqual([0]);
    expect(repeated([S1, S3])).toEqual([]);
    const a = twice([p, S1, q], [{ issues: [] }]);
    const res = await runStaged(a.run, input);
    expect(res.sentences).toEqual([S1, q]);
    expect(res.changes.at(-1)).toMatchObject({ before: p, after: '' });
    expect(a.calls.filter((c) => c.name !== 'recover')).toHaveLength(4);
  });
  it('한 문장에 되풀이한 「~는 것」을 짚음', () => {
    expect(sentenceFlags('후기를 보는 것보다 직접 가 보는 것이 낫다는 사례와 연결함.', input).join()).toContain('「보는 것」 같은 말이');
    expect(sentenceFlags('후기를 읽는 것보다 직접 가 보는 것이 낫다는 사례와 연결함.', input).join()).not.toContain('같은 말이');
  });
  it('한자가 남으면 한글로 바꾸게 하고, 한자를 쓴 학생에게만 적는 방법을 알림', async () => {
    const note = /뫼 산 자/;
    const learned = { ...input, student: { ...input.student, answers: input.student.answers.map((x) => (x.no === 4 ? { no: 4, text: '「川」은 물이 흐르는 모양이라 내라고 외웠다' } : x)) } };
    expect(materialTask.build(input).system).not.toMatch(note);
    expect(materialTask.build(learned).system).toMatch(note);
    const a = twice([S1, '川을 물이 흐르는 모양과 이어 외움.'], [{ issues: [{ ...issue, no: 2, kind: 'rule', quote: '川', fixed: '내 천 자를 물이 흐르는 모양과 이어 외움.' }] }]);
    expect((await runStaged(a.run, learned)).sentences[1]).toBe('내 천 자를 물이 흐르는 모양과 이어 외움.');
    expect((a.calls[3]!.input as { hints: string[] }).hints.join()).toContain('한자 川이 남음');
    expect(verifyTask.build(a.calls[3]!.input as never).system).toMatch(note);
  });
  it('앞에 붙은 번호 때문에 고친 문장을 버리지 않음', async () => {
    const fixed = '2. 알갱이가 크면 물이 빨리 빠진다고 정리함.';
    const a = twice([S1, S3], [{ issues: [{ ...issue, no: 2, quote: '매우', fixed }] }]);
    expect((await runStaged(a.run, input)).sentences[1]).toBe(fixed.slice(3));
    expect(a.calls.filter((c) => c.name !== 'recover')).toHaveLength(4);
  });
  it('「이를 통해」로 기댄 문장은 부르지 않고 잇고, 잇지 못하면 앞 문장과 한 덩이로 고침', async () => {
    expect(joinLeaning(['중간 결과를 출력해 확인함.', '이를 통해 더하는 부분이 잘못되었음을 찾아냄.'])).toEqual(['중간 결과를 출력해 확인하여 더하는 부분이 잘못되었음을 찾아냄.']);
    const [p, q] = ['모래에 물을 부어 빠지는 시간을 표로 만들어 봄.', '이를 통해 알갱이가 크면 물이 빨리 빠진다는 점을 찾아냄.'];
    const one = '모래에 물을 부어 빠지는 시간을 표로 만들어 알갱이가 크면 물이 빨리 빠진다는 점을 찾아냄.';
    const a = twice([p, q], [{ issues: [] }, { issues: [{ ...issue, quote: '이를 통해', fixed: one }] }]);
    const out = await runStaged(a.run, input);
    expect((a.calls[4]!.input as { sentences: string[] }).sentences).toEqual([`${p} ${q}`]);
    expect(out.sentences).toEqual([one]);
  });
  it('280: 보기를 풀어 쓴 문장도 고른 칸이 근거이므로 코드가 낱말로 지우지 않음', async () => {
    const base: StagedInput = { ...input, student: { ...input.student, answers: input.student.answers.map((a) => (a.no === 1 ? { ...a, text: '제목과 단위를 먼저 확인함, 결과를 한 줄로 요약함' } : a)) } };
    const bare = '제목과 단위를 먼저 살피고 결과를 한 줄로 간추려 요약함.';
    expect(onlyChosen(bare, base)).toBe(true);
    expect(onlyChosen('제목과 단위를 먼저 살핀 뒤 모래의 결과를 요약함.', base)).toBe(false);
    // 보기와 같은 낱말이라도 학생이 직접 쓴 일이면 지우지 않음
    const wrote = { ...base, student: { ...base.student, answers: base.student.answers.map((x) => (x.no === 2 ? { ...x, text: '제목부터 보고 단위를 확인했다. 모래에 물을 부었다' } : x)) } };
    expect(onlyChosen(bare, wrote)).toBe(false);
    // 「보였어요」와 「보인다」는 같은 말
    const stained = { ...base, student: { ...base.student, answers: base.student.answers.map((x) => ({ ...x, text: x.no === 1 ? '염색액을 떨어뜨려 핵을 또렷하게 함' : x.no === 2 ? '염색했더니 잘 보였어요.' : '' })) } };
    expect(onlyChosen('염색액을 떨어뜨려 염색하고, 세포가 잘 보인다는 점을 확인함.', stained)).toBe(false);
    expect(onlyChosen('염색액을 떨어뜨려 핵을 또렷하게 나타냄.', stained)).toBe(true);
    const a = twice([S1, bare, S3], [{ issues: [] }, { issues: [] }]);
    const out = await runStaged(a.run, { ...base, targetBytes: 120, maxBytes: 300 });
    expect(out.sentences).toContain(bare);
    expect(out.changes.some((c) => c.before === bare)).toBe(false);
  });
});

describe('제목과 이름에는 작은따옴표', () => {
  it('큰따옴표와 낫표는 작은따옴표로 바꾸고, 지시에도 같은 규칙이 들어감', () => {
    expect(tidy('「나의 하루」와 "우리 마을"을 읽고 “왜 쓰는가?”를 주제로 글을 씀.')).toBe('‘나의 하루’와 ‘우리 마을’을 읽고 ‘왜 쓰는가?’를 주제로 글을 씀.');
    const read = { mode: 'subject' as const, subjectName: '국어', sentences: [S1], hints: [] };
    for (const t of [materialTask.build(input).system, writeTask.build({ base: input, scenes: material.scenes }).system, readTask.build(read).system]) {
      expect(t).toContain('작은따옴표(‘ ’)로 묶는다');
      expect(t).not.toMatch(/따옴표와 가운뎃점 같은 기호는 쓰지/);
    }
  });
  it('묶은 제목 안의 물음표와 목적어 때문에 걸리지 않음', async () => {
    const s = '‘동네 숲은 누구의 것인가? 우리의 숲’을 읽고 ‘별을 그리는 밤을 걷다’의 장면을 비교해 두 글의 다른 시선을 찾아냄.';
    const out = await runStaged(runner({ write: W([s]), read: { whole: '', parts: [keep(1)] } }).run, input);
    expect(out).toMatchObject({ sentences: [s], open: [] });
    expect(readHints([s], input)).toEqual([]);
  });
});

describe('글 흐름 규칙', () => {
  it('겹친 목적어와 「~자라는 글」만 짚음', () => {
    const p = (s: string): string => flowProblems([s]).join();
    expect(p('드리블하는 법을 동작을 나누어 익힘.')).toContain('목적어가 겹침');
    for (const ok of ['가을을 주제로 글을 씀.', '마을 지도를 색을 칠해 완성함.'.replace('색을 칠해', '색칠해'), '표를, 그래프를 차례로 그림.']) expect(p(ok)).not.toContain('목적어가 겹침');
    expect(p('물을 아껴 쓰고 쓰레기를 줄이자라는 글을 씀.')).toContain('~자는');
    expect(p('빛을 받으며 자라는 식물을 관찰함.')).not.toContain('~자는');
  });
});

describe('다시 쓰는 호출이 실패하면 앞 초안을 살림', () => {
  const task = {
    name: 't', retryOnCheck: 1, build: () => ({ system: '', user: 'u', schema: {}, effort: 'low' as const, maxTokens: 10 }),
    softCheck: () => ({ fix: ['고칠 것'], note: [] }),
  };
  const provider = (err: unknown, okFirst = true): Provider => {
    let n = 0;
    return {
      id: 'anthropic', model: 'fake',
      async generateJSON<T>() {
        if (n++ === 0 && okFirst) return { data: { v: 1 } as T, usage: emptyUsage(), model: 'fake' };
        throw err;
      },
    };
  };
  it.each<AiErrorKind>(['credit', 'rate_limit', 'overloaded', 'network'])('%s 오류면 먼저 받은 글과 알림', async (kind) => {
    const err = new AiError(kind, '막힘');
    const out = await runTask(provider(err), task as never, {});
    expect(out).toMatchObject({ data: { v: 1 }, rescued: err });
    expect(out.warnings[0]).toBe(UNPOLISHED_NOTE);
  });
  it('첫 글부터 실패했거나, 거절·선생님이 멈춘 경우는 그대로 실패', async () => {
    const limit = new AiError('rate_limit', '한도');
    await expect(runTask(provider(limit, false), task as never, {})).rejects.toBe(limit);
    for (const err of [new AiError('refusal', '거절'), new AiError('network', 'This operation was aborted'), new DOMException('멈춤', 'AbortError')]) {
      await expect(runTask(provider(err), task as never, {})).rejects.toBeTruthy();
    }
  });
});

describe('170: 장면마다 한 일 → 역량 → 교사의 판단, 역량 순서가 글을 정함', () => {
  const J1 = '조건을 하나씩 바꾸어 원인을 좁혀 가는 탐구력';
  const J2 = '잰 시간을 알갱이 크기와 이어 풀어내는 모습';
  const sc = (topic: string, competency: string, judgment: string, no: number): MaterialOutput['scenes'][number] => ({
    topic, steps: [{ kind: '한 일', what: `${topic}을 함` }, { kind: '알맹이', what: `${topic}에서 차이를 찾음` }], questionNos: [no], competency, judgment, activity: '',
  });

  it('분량에 맞는 장면 수: 750바이트면 2개, 1500바이트면 4개', () => {
    expect(sceneLimit(750)).toBe(3);
    expect(sceneLimit(1500)).toBe(4);
    expect(sceneLimit(4000)).toBe(4);
  });

  it('역량 순위대로 놓고, 한 역량에 한 장면, 목록에 없는 역량은 뺌', () => {
    const scenes = [sc('해석 장면', '해석', J2, 3), sc('탐구 장면', '탐구', J1, 2), sc('탐구 둘째', '탐구', J1, 4), sc('엉뚱', '창의', J1, 1)];
    expect(rankScenes(scenes, ['탐구', '해석'], 2).map((s) => s.topic)).toEqual(['탐구 장면', '해석 장면']);
    // 분량이 남으면 같은 역량의 둘째 장면은 제 순위 자리에 들어감
    expect(rankScenes(scenes, ['탐구', '해석'], 3).map((s) => s.topic)).toEqual(['탐구 장면', '탐구 둘째', '해석 장면']);
  });

  it('쓰는 단계는 역량 순서대로 놓인 장면과 판단을 받음', async () => {
    const mat: MaterialOutput = { ...material, scenes: [sc('해석 장면', '해석', J2, 3), sc('탐구 장면', '탐구', J1, 2)] };
    const s1 = `모래와 진흙에 물을 부어 빠지는 시간을 비교하며 ${J1}을 보임.`;
    const s2 = `알갱이가 큰 모래에서 물이 더 빨리 빠진다고 정리하며 ${J2}을 보임.`;
    const { run, calls } = runner({ material: mat, write: { parts: [{ scene: 1, text: s1, judgment: J1 }, { scene: 2, text: s2, judgment: J2 }] }, read: { whole: '', parts: [keep(1), keep(2)] } });
    const out = await runStaged(run, input);
    const w = calls[1]!.input as { scenes: MaterialOutput['scenes'] };
    expect(w.scenes.map((s) => s.competency)).toEqual(['탐구', '해석']);
    const user = writeTask.build(w as never).user;
    expect(user).toContain(`판단: ${J1}`);
    expect(user).toContain('역량 순서 1위');
    expect(user.indexOf('탐구 장면')).toBeLessThan(user.indexOf('해석 장면'));
    expect((calls[2]!.input as { judgments: string[] }).judgments).toEqual([J1, J2]);
    expect(out.judged).toEqual([
      { competency: '탐구', judgment: J1, questionNos: [2], kept: true },
      { competency: '해석', judgment: J2, questionNos: [3], kept: true },
    ]);
  });

  it('다시 읽거나 맞대어 고친 문장이 판단을 잃으면 받지 않음', async () => {
    const mat: MaterialOutput = { ...material, scenes: [sc('탐구 장면', '탐구', J1, 2)] };
    const s1 = `모래와 진흙에 물을 부어 빠지는 시간을 비교하며 ${J1}을 보임.`;
    const plain = '모래와 진흙에 물을 부어 빠지는 시간을 비교함.';
    const write = { parts: [{ scene: 1, text: s1, judgment: J1 }] };
    const read = await runStaged(runner({ material: mat, write, read: { whole: '', parts: [{ nos: [1], snag: '보임', verdict: 'rewrite', rewrite: plain }] } }).run, input);
    expect(read.sentences).toEqual([s1]);
    const drop = await runStaged(runner({ material: mat, write, read: { whole: '', parts: [{ nos: [1], snag: '되풀이', verdict: 'drop', rewrite: '' }] } }).run, input);
    expect(drop.sentences).toEqual([s1]);
    const issue = (quote: string, fixed: string): VerifyOutput => ({ issues: [{ no: 1, kind: 'not_in_response', quote, reason: '응답에 없음', clause: '', fixed }] });
    // 판단과 상관없는 곳을 고치면서 판단을 빼면 받지 않고 선생님 확인으로 남김
    const lost = await runStaged(runner({ material: mat, write, read: { whole: '', parts: [keep(1)] }, verify: issue('진흙에', plain) }).run, input);
    expect(lost.sentences).toEqual([s1]);
    expect(lost.open.length).toBeGreaterThan(0);
    // 판단이 지나치다고 짚은 것이면 판단을 줄인 문장을 받음
    const smaller = '모래와 진흙에 물을 부어 빠지는 시간을 비교하며 조건을 바꾸어 보는 모습을 보임.';
    const fixed = await runStaged(runner({ material: mat, write, read: { whole: '', parts: [keep(1)] }, verify: issue(J1, smaller) }).run, input);
    expect(fixed.sentences).toEqual([smaller]);
  });

  it('글감 고르기는 목록 밖 역량과 빈 판단, 늘 그렇다는 판단을 다시 받음', () => {
    const bad: MaterialOutput = { ...material, scenes: [sc('a', '창의', J1, 2), sc('b', '탐구', '', 3), sc('c', '해석', `늘 ${J2}`, 4), sc('d', '탐구', '뛰어난 탐구력', 2)] };
    const fix = materialTask.softCheck!(bad, input).fix.join('\n');
    expect(fix).toContain('장면 1: 역량 「창의」');
    expect(fix).toContain('장면 2: 교사의 판단이 비어 있음');
    expect(fix).toContain('「늘」');
    expect(fix).toContain('장면 4: 판단 「뛰어난 탐구력」이 누구에게나');
    expect(materialTask.softCheck!({ ...material, scenes: [sc('a', '탐구', J1, 2)] }, input).fix).toEqual([]);
  });

  it('쓰는 단계는 판단이 없거나, 판단만 있거나, 장면 차례가 바뀐 글을 다시 받음', () => {
    const scenes = [sc('탐구 장면', '탐구', J1, 2), sc('해석 장면', '해석', J2, 3)];
    const fix = (parts: { scene: number; text: string; judgment: string }[]): string => writeTask.softCheck!({ parts }, { base: input, scenes }).fix.join('\n');
    expect(fix([{ scene: 1, text: '모래와 진흙에 물을 부어 시간을 잼.', judgment: '' }, { scene: 2, text: `빠진 시간을 정리하며 ${J2}을 보임.`, judgment: J2 }])).toContain('장면 1: 교사의 판단이 없음');
    expect(fix([{ scene: 1, text: `${J1}을 보임.`, judgment: J1 }])).toContain('판단만 있고');
    expect(fix([{ scene: 2, text: `빠진 시간을 정리하며 ${J2}을 보임.`, judgment: J2 }, { scene: 1, text: `물을 부어 시간을 비교하며 ${J1}을 보임.`, judgment: J1 }])).toContain('장면 차례가 바뀜');
    // 280d: 뒤 장면이 빠져 하한보다 짧아도 분량만으로 다시 받지 않음(회복이 한 번 채움)
    const one = [{ scene: 1, text: `모래와 진흙에 물을 부어 빠지는 시간을 비교하며 ${J1}을 보임.`, judgment: J1 }];
    expect(writeTask.softCheck!({ parts: one }, { base: { ...input, targetBytes: 150, maxBytes: 165 }, scenes }).fix.join('\n')).toBe('');
    expect(fix(one)).toBe('');
  });
});

describe('199: 검토 반영(분량과 뒤 장면, 판단 지키기, 맺음 되풀이)', () => {
  const J1 = '조건을 하나씩 바꾸어 원인을 좁혀 가는 탐구력';
  const J2 = '잰 시간을 알갱이 크기와 이어 풀어내는 모습';
  const J3 = '다른 모둠의 결과와 맞대어 자기 결론을 다시 따지는 모습';
  const long = (topic: string): string => `${topic}에서 모래와 진흙과 자갈에 같은 양의 물을 부어 빠지는 시간을 초시계로 세 번씩 재고 평균을 내어 표에 적음`;
  const sc = (topic: string, competency: string, judgment: string, no: number): MaterialOutput['scenes'][number] => ({
    topic, steps: [{ kind: '한 일', what: long(topic) }, { kind: '알맹이', what: `${long(topic)} 차이를 찾음` }], questionNos: [no], competency, judgment, activity: '',
  });
  const scenes = [sc('탐구 장면', '탐구', J1, 2), sc('해석 장면', '해석', J2, 3), sc('비교 장면', '탐구', J3, 4)];
  const fix = (parts: { scene: number; text: string; judgment: string }[]): string => writeTask.softCheck!({ parts }, { base: input, scenes }).fix.join('\n');
  const s1 = `모래와 진흙에 물을 부어 빠지는 시간을 비교하며 ${J1}을 보임.`;

  it('280d: 분량이 하한보다 모자라도 쓰기 단계는 분량만으로 다시 쓰게 하지 않음(회복이 한 번 채움)', () => {
    // 254: 글감이 목표(1500)보다 적어도 하한은 선생님이 정한 범위의 하한(글감의 9할로 낮추지 않음)
    expect(writeMinBytes({ base: input, scenes })).toBe(1350);
    expect(fix([{ scene: 1, text: s1, judgment: J1 }])).not.toContain('분량이 모자람');
  });

  it('지적 인용이 문장에 없어 문장 전체로 넓힌 지적은 판단을 뺀 고침을 통과시키지 않음', async () => {
    const mat: MaterialOutput = { ...material, scenes: [sc('탐구 장면', '탐구', J1, 2)] };
    const plain = '모래와 진흙에 물을 부어 빠지는 시간을 비교함.';
    const verify: VerifyOutput = { issues: [{ no: 1, kind: 'not_in_response', quote: '글에 없는 구절', reason: '응답에 없음', clause: '', fixed: plain }] };
    const out = await runStaged(runner({ material: mat, write: { parts: [{ scene: 1, text: s1, judgment: J1 }] }, read: { whole: '', parts: [keep(1)] }, verify }).run, input);
    expect(out.sentences).toEqual([s1]);
    expect(out.open.length).toBeGreaterThan(0);
  });

  it('거의 같은 두 문장 중 짧은 쪽에만 판단이 있으면 긴 쪽을 지우고, 둘 다 저만의 판단이 있으면 남김', () => {
    const short = `물을 부어 빠지는 시간을 비교하며 ${J1}을 보임.`;
    const longer = '모래와 진흙에 물을 부어 빠지는 시간을 비교하며 조건을 하나씩 바꾸어 원인을 좁혀 가는 과정을 표로 정리하여 보임.';
    expect(repeated([short, longer])).toEqual([0]);
    expect(repeated([short, longer], [J1])).toEqual([1]);
    const other = `모래와 진흙에 물을 부어 빠지는 시간을 비교하며 조건을 하나씩 바꾸어 원인을 좁혀 가는 ${J2}을 보임.`;
    expect(repeated([short, other], [J1, J2])).toEqual([]);
  });

  it('판단을 맺은 문장이 잇달아 같은 끝말이면 한 번 다시 쓰게 함', () => {
    const s2 = `알갱이가 큰 모래에서 물이 더 빨리 빠진다고 정리하며 ${J2}을 보임.`;
    const s2b = `알갱이가 큰 모래에서 물이 더 빨리 빠진다고 정리하며 ${J2}이 돋보임.`;
    expect(judgmentEnding(s1)).toBe('보임');
    expect(judgmentEnding('모래와 진흙에 물을 부어 시간을 잼.')).toBe('');
    expect(repeatedEndingProblems([s1, s2]).join()).toContain('「보임」');
    expect(repeatedEndingProblems([s1, s2b])).toEqual([]);
    expect(fix([{ scene: 1, text: s1, judgment: J1 }, { scene: 2, text: s2, judgment: J2 }])).toContain('모두 「보임」으로 끝남');
  });

  it('판단 있는 장면이 하나도 없으면 목록 밖 역량의 장면은 남기지 않음(목록 안 장면이 있을 때)', () => {
    const bare = [sc('엉뚱', '창의', '', 1), sc('탐구 장면', '탐구', '', 2)];
    expect(rankScenes(bare, ['탐구', '해석'], 2).map((s) => s.topic)).toEqual(['탐구 장면']);
    expect(rankScenes([sc('엉뚱', '창의', '', 1)], ['탐구'], 2).map((s) => s.topic)).toEqual(['엉뚱']);
  });
});

describe('254: 응답이 적어도 정한 분량 범위를 채움(지어내지 않음)', () => {
  const long = (t: string): string => `${t}에서 모래와 진흙과 자갈에 같은 양의 물을 부어 빠지는 시간을 초시계로 세 번씩 재고 평균을 내어 표에 적음`;

  it('원인 1. 글감 고르기는 응답이 적으면 답을 버리지 않고 모두 담게 하고, 분량을 알림', () => {
    const { system } = materialTask.build(input);
    expect(system).not.toContain('응답이 적으면 한두 개만 고른다');
    expect(system).not.toContain('고르지 않은 답은 버린다');
    expect(system).toContain('답을 버리지 않고 쓸 수 있는 답을 모두 장면에 담는다');
    expect(system).toContain('분량(612자 안팎)');
  });

  it('원인 1. 고른 장면이 분량에 맞는 수보다 적으면 걸러 낸 장면을 뒤에 붙이고, 같은 장면은 겹치지 않음', () => {
    const [a, b] = material.scenes;
    const c = { ...a!, topic: '토의', questionNos: [1], judgment: '' };
    expect(widenScenes([a!], [a!, b!, c], 4)).toEqual([a, b, c]);
    expect(widenScenes([a!, b!], [a!, b!, c], 2)).toEqual([a, b]);
    expect(widenScenes([{ ...a! }], [a!], 4)).toHaveLength(1);
  });

  it('원인 2. 글감이 적어도 「N자면 충분」이라 하지 않고 선생님이 정한 범위와 채우는 길을 알림', () => {
    const note = lengthNote({ base: input, scenes: material.scenes });
    expect(note).not.toMatch(/충분|늘이지 않는다/);
    expect(note).toContain('612자 안팎(552~673자)');
    // 254-C: 글감이 적으면 하한을 강요하지 않고, 채울 수 있는 것과 없는 것, 못 채우면 짧게 끝냄을 알림
    expect(note).not.toContain('짧게 끝내지 않는다');
    expect(note).toContain(FILL_FORBIDDEN);
    expect(note).toContain(FILL_STOP);
    const { user } = writeTask.build({ base: input, scenes: material.scenes });
    expect(user).toContain('## 수업 맥락');
    expect(user).toContain('- 활동: 발표');
    expect(user).toContain('- 주제: 해 본 실험');
    // 직접 쓴 답이 목표 이상이면 장면 길이와 관계없이 범위만 알리고 수업 맥락은 붙이지 않음
    const richBase: StagedInput = { ...input, student: { label: '학생 A', answers: [{ no: 2, text: '모래와 진흙과 자갈에 같은 양의 물을 부어 빠지는 시간을 초시계로 재어 비교했다. '.repeat(15) }] } };
    const rich = [1, 2, 3, 4, 5].map((n) => ({ ...material.scenes[0]!, topic: `t${n}`, steps: [{ kind: '한 일' as const, what: long(`실험 ${n}`) }, { kind: '알맹이' as const, what: long(`결과 ${n}`) }] }));
    expect(lengthNote({ base: richBase, scenes: rich })).toContain('분량이 넘치면 뒤 장면부터 줄이고');
    expect(lengthNote({ base: richBase, scenes: rich })).toContain('552자보다 짧게 끝내지 않는다');
    expect(lengthNote({ base: richBase, scenes: rich })).not.toContain(FILL_STOP);
    expect(writeTask.build({ base: richBase, scenes: rich }).user).not.toContain('수업 맥락');
  });

  it('280d: 모든 장면을 쓰고도 하한보다 짧아도 분량만으로 다시 받지 않음', () => {
    const j = '조건을 하나씩 바꾸어 원인을 좁혀 가는 탐구력';
    const one = [{ scene: 1, text: `모래와 진흙에 물을 부어 빠지는 시간을 비교하며 ${j}을 보임.`, judgment: j }];
    const medium: StagedInput = { ...input, student: { label: '학생 A', answers: [{ no: 2, text: '모래와 진흙과 자갈에 같은 양의 물을 부어 빠지는 시간을 초시계로 재어 비교했다.'.repeat(4) }] } };
    expect(writeTask.softCheck!({ parts: one }, { base: medium, scenes: material.scenes.slice(0, 1) }).fix.join()).not.toContain('분량이 모자람');
  });

  it('원인 3·280d. 확인 단계의 규칙 고침과 틀린 사실을 바로잡는 고침은 범위 밑으로 줄어도 받음', async () => {
    const big = `${long('모래 실험')}하여 알갱이가 큰 모래에서 물이 더 빨리 빠진다는 점을 찾아냄.`;
    const small = '모래에서 물이 빨리 빠짐을 찾아냄.';
    const run = (kind: VerifyOutput['issues'][number]['kind']) => runner({
      write: W([big, S3]),
      read: { whole: '', parts: [keep(1), keep(2)] },
      verify: { issues: [{ no: 1, kind, quote: '초시계로', reason: '고침', clause: '', fixed: small }] },
    });
    const rule = await runStaged(run('rule').run, input);
    expect(rule.sentences[0]).toBe(small);
    expect(rule.blocked?.some((b) => b.stage === 'verify')).toBeFalsy();
    const fact = await runStaged(run('not_in_response').run, input);
    expect(fact.sentences[0]).toBe(small);
    // 범위가 작아 줄여도 범위 안이면 받음
    const tiny = await runStaged(run('rule').run, { ...input, targetBytes: 120, maxBytes: 132 });
    expect(tiny.sentences[0]).toBe(small);
    // 확인 단계 지시: 빼기만 하지 않고 응답에 있는 말로 채움
    const v = verifyTask.build({ mode: 'subject', subjectName: '과학', questions: input.questions, student: input.student, sentences: [S1], hints: [] });
    expect(v.system).toContain('뺀 자리는 그 장면에 대해 응답에 있는 말로 채워 문장 길이를 지킨다');
  });

  it('원인 5. 짧은 답 한두 개뿐이어도 초안이 나옴(답에 적힌 것만 한 일로)', async () => {
    const two: StagedInput = { ...input, student: { label: '학생 A', answers: [{ no: 2, text: '물 빠짐 실험을 함' }, { no: 3, text: '모래가 빨랐다' }] } };
    const one: StagedInput = { ...input, student: { label: '학생 A', answers: [{ no: 2, text: '물 빠짐 실험' }] } };
    expect(fallbackScenes(two, groundsOf(two)).map((s) => s.steps[0]!.what)).toEqual(['물 빠짐 실험을 함', '모래가 빨랐다']);
    expect(fallbackScenes(one, groundsOf(one))).toMatchObject([{ topic: '2번 문항의 답', questionNos: [2], competency: '', judgment: '' }]);
    for (const st of [two, one]) {
      const { run } = runner({ material: { ...material, status: 'insufficient', insufficientReason: '한 일이 드러나지 않음', scenes: [] }, write: W(['물 빠짐 실험에서 모래와 진흙을 비교함.']), read: { whole: '', parts: [keep(1)] } });
      const out = await runStaged(run, st);
      expect(out.enough).toBe(true);
      expect(out.sentences.join(' ')).toContain('물 빠짐 실험');
    }
    // 글감 고르기 지시도 한두 개 답으로 insufficient를 내지 않게 함
    expect(materialTask.build(one).system).toContain('응답이 한두 개뿐이거나 짧아도 insufficient로 하지 않는다');
  });

  it('254 추가: 고르기만 한 학생과 한 칸에만 짧게 쓴 학생도 범위를 알리고, 고른 답과 답에 드러난 수업 활동·문항으로만 채움', async () => {
    const unit: StagedInput = {
      ...input,
      classActivities: ['물의 순환 모형 만들기', '발표', '보고서 제출'],
      questions: [
        { no: 1, text: '물의 순환 모형 만들기에서 가장 기억에 남는 것', choice: true },
        { no: 2, text: '물의 순환 모형 만들기에서 가장 기억에 남는 것(쓰기)' },
        { no: 3, text: '수업에서 한 활동', choice: true },
      ],
      student: { label: '학생 A', answers: [{ no: 1, text: '비닐 덮개에 맺힌 물방울 관찰' }, { no: 2, text: '' }, { no: 3, text: '물의 순환 모형 만들기, 발표' }] },
    };
    const short: StagedInput = { ...unit, student: { label: '학생 B', answers: [{ no: 1, text: '' }, { no: 2, text: '물방울이 맺힘' }, { no: 3, text: '' }] } };
    const insufficient = { material: { ...material, status: 'insufficient' as const, insufficientReason: '직접 쓴 답이 없음', scenes: [] } };
    // 280c: 고르기만 한 학생은 AI가 장면을 못 내면 고른 칸으로 되메우지 않고 빈 초안(선생님 보충)
    const chosenOnly = await runStaged(runner({ ...insufficient }).run, unit);
    expect(chosenOnly.enough).toBe(false);
    for (const [st, facts] of [[short, ['물방울이 맺힘']]] as const) {
      const { run, calls } = runner({ ...insufficient, write: W(['물의 순환 모형 만들기에서 비닐 덮개에 맺힌 물방울을 관찰함.']), read: { whole: '', parts: [keep(1)] } });
      const out = await runStaged(run, st);
      expect(out.enough).toBe(true);
      const w = calls[1]!.input as { base: StagedInput; scenes: MaterialOutput['scenes'] };
      // 쓰는 단계가 받는 사실은 학생이 고르거나 쓴 답뿐(지어낸 장면 없음)
      expect(w.scenes.flatMap((x) => x.steps.map((y) => y.what))).toEqual(facts);
      const { user } = writeTask.build(w);
      // 분량은 기준 범위를 알리되, 매우 짧은 답은 억지로 채우지 않게 함. 문항 제목 대신 짧은 주제로 넘김
      expect(user).toContain('612자 안팎(552~673자)이 기준이나, 글감이 매우 적으므로 억지로 채우지 않고');
      expect(user).toContain('- 활동: 물의 순환 모형 만들기');
      expect(user).not.toContain('가장 기억에 남는 것');
      expect(user).toContain(FILL_FORBIDDEN);
      // 답에 드러나지 않은 보고서 제출은 채울 거리에도 넣지 않음
      expect(user).not.toContain('보고서 제출');
    }
  });
});

describe('254-C: 지어내기 압력 없애기', () => {
  const one: StagedInput = { ...input, student: { label: '학생 A', answers: [{ no: 2, text: '폭을 바꿈' }] } };
  const insufficient = { material: { ...material, status: 'insufficient' as const, insufficientReason: '짧음', scenes: [] } };

  it('1. 짧은 답 한 개 학생의 쓰기 입력과 다시 받기 지시에 「맡은 일」이나 채우기 강요가 없고, 허용·금지·멈춤이 한 기준으로 들어감', async () => {
    const { run, calls } = runner({ ...insufficient, write: W(['물 빠짐 실험에서 모래 폭을 바꾸어 봄.']), read: { whole: '', parts: [keep(1)] } });
    await runStaged(run, one);
    const w = calls[1]!.input as WriteInput;
    const req = writeTask.build(w);
    const retry = writeTask.softCheck!(W(['폭을 바꿈.']), w).fix.join('\n');
    for (const t of [req.system + req.user, retry]) {
      expect(t).not.toMatch(/학생이 맡은 일|짧게 끝내지 않는다|채울 것|넣어 채운다/);
    }
    expect(req.user).toContain(FILL_FORBIDDEN);
    expect(req.user).toContain(FILL_STOP);
    // 264 #3: 한 단어 수준의 매우 짧은 답은 다시 받기로 억지 채우기를 하지 않음
    expect(retry).toBe('');
    // 문항 글을 한 일로 옮기지 않게 하고, 글감 고르기도 같은 기준
    expect(req.user).toContain('문항 제목을 그대로 옮겨 쓰지 말고');
    const mat = materialTask.build(one).system;
    expect(mat).not.toContain('문항과 활동 목록으로 알 수 있는 만큼');
    expect(mat).not.toContain('가장 가까운 역량');
    expect(mat).toContain('문항 글을 학생이 한 일로 옮기지 않고');
  });

  it('1. 수업 맥락에는 학생이 내용 있는 답을 한 문항의 활동만 들어감(답에 없는 수단과 빈 문항의 활동은 빠짐)', async () => {
    const st: StagedInput = {
      ...input, classActivities: ['물 빠짐 실험', '자갈 실험', '발표'],
      questions: [{ no: 1, text: '물 빠짐 실험에서 한 일' }, { no: 2, text: '자갈 실험에서 한 일' }],
      student: { label: '학생 A', answers: [{ no: 1, text: '모래 폭을 바꿈' }, { no: 2, text: 'ㅋㅋㅋ' }] },
    };
    const { run, calls } = runner({ ...insufficient, write: W(['물 빠짐 실험에서 모래 폭을 바꿈.']), read: { whole: '', parts: [keep(1)] } });
    await runStaged(run, st);
    const user = writeTask.build(calls[1]!.input as WriteInput).user;
    expect(user).toContain('- 활동: 물 빠짐 실험');
    expect(user).not.toContain('- 활동: 자갈 실험');
    expect(user).not.toContain('- 활동: 발표');
  });

  it('2. 내용 없는 답 기준은 충실도 검사와 같고, 「ㅋㅋㅋ」·「그냥」을 쓰고 활동만 고른 학생은 고른 칸으로 되메우지 않음(280c)', async () => {
    for (const t of ['ㅋㅋㅋㅋ', '그냥', '별로 없음', '기억 안 남', 'ㅁㄴㅇㄹ', '---', '...', '모르겠어요']) expect(usefulAnswer(t, '한 일')).toBe(false);
    expect(usefulAnswer('폭을 바꿈', '한 일')).toBe(true);
    const picked: StagedInput = {
      ...input,
      questions: [{ no: 3, text: '가장 기억에 남는 활동', choice: true }, { no: 4, text: '그 활동에서 한 일' }],
      student: { label: '학생 A', answers: [{ no: 3, text: '물 빠짐 실험' }, { no: 4, text: 'ㅋㅋㅋㅋ' }] },
    };
    for (const junk of ['ㅋㅋㅋㅋ', '그냥']) {
      const st = { ...picked, student: { label: '학생 A', answers: [{ no: 3, text: '물 빠짐 실험' }, { no: 4, text: junk }] } };
      expect(fallbackScenes(st, groundsOf(st))).toEqual([]);
      const { run, calls } = runner({ ...insufficient, write: W(['물 빠짐 실험에 참여함.']), read: { whole: '', parts: [keep(1)] } });
      const out = await runStaged(run, st);
      expect(out.enough).toBe(false);
      expect(calls.some((c) => c.name === 'write')).toBe(false);
    }
  });

  it('2. 되메운 장면은 역량과 판단을 비우고, 쓰기는 판단 없이 한 일만으로 쓰게 하며 판단이 없다고 다시 받지 않음', async () => {
    const [scene] = fallbackScenes(one, groundsOf(one));
    expect(scene).toMatchObject({ competency: '', judgment: '' });
    const w: WriteInput = { base: { ...one, targetBytes: 60, maxBytes: 66 }, scenes: [scene!] };
    const req = writeTask.build(w);
    expect(req.user).not.toMatch(/역량:|판단:/);
    expect(req.system).toContain('판단을 지어 붙이지 않고 한 일만으로 쓴다');
    expect(writeTask.softCheck!(W(['물 빠짐 실험에서 모래 폭을 바꾸어 봄.']), w).fix.join()).not.toContain('교사의 판단이 없음');
    // 판단이 있는 장면은 전처럼 판단을 요구함
    expect(writeTask.softCheck!(W(['물 빠짐 실험에서 모래 폭을 바꾸어 봄.']), { ...w, scenes: [{ ...scene!, judgment: '조건을 하나씩 바꾸어 원인을 좁혀 가는 탐구력' }] }).fix.join()).toContain('교사의 판단이 없음');
    // 글감 고르기도 역량과 판단을 함께 비운 장면은 다시 받지 않음
    expect(materialTask.softCheck!({ ...material, scenes: [scene!] }, one).fix).toEqual([]);
  });

  it('3. 글감 고르기가 ok인데 장면이 비어도 답이 있으면 되메우고, 답이 없으면 근거 부족', async () => {
    const okEmpty = { material: { ...material, status: 'ok' as const, insufficientReason: '', scenes: [] } };
    expect(materialTask.check!(okEmpty.material, one)).toEqual([]);
    const { run, calls } = runner({ ...okEmpty, write: W(['모래 폭을 바꿈.']), read: { whole: '', parts: [keep(1)] } });
    expect((await runStaged(run, one)).enough).toBe(true);
    expect((calls[1]!.input as WriteInput).scenes.map((x) => x.steps[0]!.what)).toEqual(['폭을 바꿈']);
    const blank = runner(okEmpty);
    expect(await runStaged(blank.run, { ...one, student: { label: '학생 A', answers: [{ no: 2, text: '없음' }] } })).toMatchObject({ enough: false, insufficientReason: '쓸 장면이 없음' });
  });
});

describe('264: 쓰기 단계 분량·품질 고치기(누적 보호·위쪽 범위·짧은 답·겹침·활동 근거)', () => {
  const bytesOf = (s: string): number => [...s].reduce((n, c) => n + (c.codePointAt(0)! < 128 ? 1 : 3), 0);
  const s1 = '모래와 진흙의 물 빠짐 시간을 초시계로 세 번씩 측정하여 평균값을 구하고 알갱이 크기가 클수록 물이 빨리 통과하는 원리를 표와 그래프로 정리함.';
  const s2 = '유리 깔때기에 거름종이를 깔고 같은 양의 물을 일정 속도로 붓는 조건을 맞추어 오차를 줄이려 했으며 토양의 배수 특성을 해석함.';
  const s3 = '자갈을 섞은 시료를 추가로 구성하여 앞선 결과와 대조해 보며 틈새의 넓이가 유속 변화에 미치는 영향을 단계별로 기록함.';
  const s4 = '빗물이 땅속으로 스며드는 화단 구역을 사례로 삼아 장마철 배수로 설계에 적용할 방안을 도출하고 도식으로 표현하여 정리함.';
  const s5 = '온도 변화에 따른 증발 속도를 비교하려고 창가와 그늘진 선반에 같은 크기의 컵을 두고 하루 동안 수면 높이를 눈금자로 점검함.';
  const s6 = '낮 동안 줄어든 물의 양이 창가 쪽에서 두 배 가까이 큼을 계산해 내어 빛과 바람이 증발에 미치는 영향을 종합하여 정리함.';
  const s7 = '지진파가 지층을 지나가는 속도를 모형 용수철로 재현하며 종파와 횡파의 진동 방향 차이를 관찰하고 파형 모양을 그려 비교함.';
  const s8 = '관측 자료의 도착 시간 차이를 읽어 진원지까지의 거리를 어림해 보는 계산을 수행하며 지각 내부 구조를 추론하는 근거를 정리함.';
  const all8 = [s1, s2, s3, s4, s5, s6, s7, s8];

  it('1·C·280d. 범위 안 글이 read에서 누적 축소되거나 drop되어 하한 밑이 되어도 고침을 받음', async () => {
    const trim = (s: string): string => s.slice(0, s.lastIndexOf('.') - 22).trimEnd() + ' 정리함.';
    const trimmedAll = all8.map(trim);
    all8.forEach((a, i) => expect(bytesOf(a) - bytesOf(trimmedAll[i]!)).toBeLessThan(90));
    const { run } = runner({
      write: W(all8),
      read: {
        whole: '',
        parts: trimmedAll.map((rw, i) => ({ nos: [i + 1], snag: '길음', verdict: 'rewrite' as const, rewrite: rw })),
      },
    });
    const min = writeMinBytes({ base: input, scenes: material.scenes });
    expect(bytesOf(all8.join(' '))).toBeGreaterThanOrEqual(min);
    expect(bytesOf(trimmedAll.join(' '))).toBeLessThan(min);
    const out = await runStaged(run, input);
    expect(out.sentences.slice(0, 8)).toEqual(trimmedAll);
    expect(out.blocked?.some((b) => b.stage === 'read')).toBeFalsy();

    // drop이 범위를 깨뜨려도 받음
    const dropOut = await runStaged(runner({
      write: W(all8),
      read: { whole: '', parts: [{ nos: [1], snag: '겹침', verdict: 'drop', rewrite: '' }, ...[2, 3, 4, 5, 6, 7, 8].map(keep)] },
    }).run, midIn);
    expect(dropOut.sentences).not.toContain(s1);
    expect(dropOut.blocked?.some((b) => b.stage === 'read' && b.after === '')).toBeFalsy();

    // 이미 하한 밑인 글의 큰 축소(예: 과학 3번 193B → 125B)도 받음
    const short193 = '모래와 진흙에 같은 양의 물을 부어 빠지는 시간을 재어 보며 알갱이 크기에 따라 빠지는 속도가 다름을 찾아내어 정리함.';
    const short125 = '모래와 진흙에 물을 부어 빠지는 속도가 다름을 찾아냄.';
    const smallOut = await runStaged(runner({
      write: W([short193]),
      read: { whole: '', parts: [{ nos: [1], snag: '길음', verdict: 'rewrite', rewrite: short125 }] },
    }).run, input);
    expect(smallOut.sentences[0]).toBe(short125);
    expect(smallOut.blocked?.some((b) => b.stage === 'read')).toBeFalsy();
  });

  it('1·280d. verify의 rule 고침과 지어낸 말(not_in_response) 빼기는 하한 밑으로 내려도 받음', async () => {
    const trimmed = '모래와 진흙의 물 빠짐 시간을 측정하여 정리함.';
    const ruleOut = await runStaged(runner({
      write: W(all8),
      read: { whole: '', parts: [1, 2, 3, 4, 5, 6, 7, 8].map(keep) },
      verify: { issues: [{ no: 1, kind: 'rule', quote: '모래와', reason: '규칙 고침', clause: '선생님 기준', fixed: trimmed }] },
    }).run, input);
    expect(ruleOut.sentences[0]).toBe(trimmed);
    expect(ruleOut.blocked?.some((b) => b.stage === 'verify')).toBeFalsy();

    const factOut = await runStaged(runner({
      write: W(all8),
      read: { whole: '', parts: [1, 2, 3, 4, 5, 6, 7, 8].map(keep) },
      verify: { issues: [{ no: 1, kind: 'not_in_response', quote: '모래와', reason: '응답에 없음', clause: '', fixed: trimmed }] },
    }).run, input);
    expect(factOut.sentences[0]).toBe(trimmed);
  });

  it('1. hardHits(특수문자 등)를 실제로 줄이는 read 고침은 하한 밑에서도 허용', async () => {
    const bad = '모래와 진흙에 물을 부어 ★ 빠지는 시간을 비교하고 알갱이가 큰 모래가 빠름을 찾아냄.';
    const good = '모래와 진흙에 물을 부어 빠지는 시간을 비교하고 알갱이가 큰 모래가 빠름을 찾아냄.';
    const out = await runStaged(runner({
      write: W([bad]),
      read: { whole: '', parts: [{ nos: [1], snag: '★', verdict: 'rewrite', rewrite: good }] },
    }).run, input);
    expect(out.sentences).toEqual([good]);
  });

  it('2·A·B·264b. maxBytes=targetBytes=1500이면 실측 비율(2.45B/자)로 552~612자(1350~1500B)로 안내하고 상한 검사는 유지', () => {
    const prodInput: StagedInput = { ...input, targetBytes: 1500, maxBytes: 1500 };
    const note = lengthNote({ base: prodInput, scenes: material.scenes });
    expect(note).toContain('612자 안팎(552~612자)');
    expect(note).toContain('최대 1500바이트를 넘지 않는다');
    // 불변식: 아래 글자 수 × 비율 >= 1350, 위 글자 수 × 비율 <= 1500
    const m = note.match(/\((\d+)~(\d+)자\)/);
    expect(m).not.toBeNull();
    expect(Number(m![1]) * AVG_BYTES_PER_CHAR).toBeGreaterThanOrEqual(1350);
    expect(Number(m![2]) * AVG_BYTES_PER_CHAR).toBeLessThanOrEqual(1500);
    // writeTask.check는 maxBytes(1500B) 초과를 계속 거절함
    expect(writeTask.check!(W(['가'.repeat(501)]), { base: prodInput, scenes: material.scenes }).join()).toContain('너무 김');

    // A: 4장면으로 잘려 장면 사실 바이트가 1500 미만이어도 직접 쓴 답이 1500B 이상이면 thinMaterial=false, FILL_STOP 없음
    const richStudent = {
      ...prodInput,
      student: { label: '학생 A', answers: [{ no: 2, text: '모래와 진흙과 자갈 실험을 비교하며 기록함. '.repeat(25) }] },
    };
    expect(writtenBytesOf(richStudent)).toBeGreaterThanOrEqual(1500);
    expect(thinMaterial({ base: richStudent, scenes: material.scenes })).toBe(false);
    const richNote = lengthNote({ base: richStudent, scenes: material.scenes });
    expect(richNote).not.toContain(FILL_STOP);
    expect(richNote).toContain('552자보다 짧게 끝내지 않는다');
    expect(richNote).toContain('나이스 1350~1500바이트');

    // 750바이트(통년·공통과목 한 학기)도 같은 불변식
    const halfInput: StagedInput = { ...input, targetBytes: 750, maxBytes: 750 };
    const halfNote = lengthNote({ base: halfInput, scenes: material.scenes });
    expect(halfNote).toContain('306자 안팎(276~306자)');
    expect(halfNote).toContain('나이스 675~750바이트');
    const hm = halfNote.match(/\((\d+)~(\d+)자\)/);
    expect(hm).not.toBeNull();
    expect(Number(hm![1]) * AVG_BYTES_PER_CHAR).toBeGreaterThanOrEqual(675);
    expect(Number(hm![2]) * AVG_BYTES_PER_CHAR).toBeLessThanOrEqual(750);
  });

  it('3. 짧은 답 감정어·설문 말투·활동명 되풀이를 지시하고 코드로 잡음', () => {
    const shortInput: StagedInput = {
      ...input,
      questions: [{ no: 1, text: '흥미로웠던 점과 느낌은 무엇인가요?' }, { no: 2, text: '설명하는 글을 읽고 중심 내용을 골라 요약하는 활동에서 한 일' }],
      student: { label: '학생 A', answers: [{ no: 2, text: '귀찮' }] },
      classActivities: ['설명하는 글을 읽고 중심 내용을 골라 요약'],
    };
    expect(isVeryThin({ base: shortInput, scenes: material.scenes.slice(0, 1) })).toBe(true);
    // 문항에 '흥미'·'느낌'이 있어도 학생 응답에 없으면 잡음
    expect(unsupportedEmotionFlags('글 읽기에 흥미를 느낌.', shortInput).join()).toContain('흥미');
    expect(unsupportedEmotionFlags('글 읽기에 흥미를 느낌.', shortInput).join()).toContain('느낌');
    // 학생 응답에 있으면 허용
    const felt = { ...shortInput, student: { label: '학생 A', answers: [{ no: 2, text: '모래 실험에 흥미가 생겨 느꼈다' }] } };
    expect(unsupportedEmotionFlags('글 읽기에 흥미를 느낌.', felt)).toEqual([]);

    // 설문 말투 차단(일반 '이유를 적음', '표에 적음'은 허용)
    expect(surveyWordingFlags('활동이 귀찮았다고 답함.').join()).toContain('설문 말투');
    expect(surveyWordingFlags('활동이 번거로웠다고 적음.').join()).toContain('설문 말투');
    expect(surveyWordingFlags('오래된 떡집을 찾는 이유를 적음.')).toEqual([]);
    expect(surveyWordingFlags('측정 값을 표에 적음.')).toEqual([]);

    // 활동명 되풀이 차단
    const rep = '설명하는 글을 읽고 중심 내용을 골라 요약하며 핵심을 찾음. 설명하는 글을 읽고 중심 내용을 골라 요약하며 다시 점검함.';
    expect(repeatedActivityProblems(rep, shortInput).join()).toContain('2번 되풀이됨');
    expect(writeTask.softCheck!(W([rep]), { base: shortInput, scenes: material.scenes.slice(0, 1) }).fix.join('\n')).toContain('2번 되풀이됨');
    // 한 번만 쓰면 통과
    expect(repeatedActivityProblems('설명하는 글을 읽고 중심 내용을 골라 요약하며 핵심을 찾음.', shortInput)).toEqual([]);
  });

  it('4·5. 긴 문항 제목은 수업 맥락에서 줄어 들어가고, 발표·보고서 제출은 근거 있을 때만 붙이게 지시함', () => {
    expect(shortContextLabel('설명하는 글을 읽고 중심 내용을 골라 요약')).not.toContain('설명하는 글을 읽고');
    expect(shortContextLabel('학교에 바라는 점을 근거를 들어 건의하는 글 쓰기')).toBe('건의하는 글 쓰기');
    expect(shortContextLabel('친구의 의견을 듣고 초고를 고쳐 쓰기')).toBe('초고를 고쳐 쓰기');
    const longQ: StagedInput = {
      ...input,
      questions: [{ no: 2, text: '설명하는 글을 읽고 중심 내용을 골라 요약' }],
      student: { label: '학생 A', answers: [{ no: 2, text: '중요한 문장을 고름' }] },
      classActivities: ['설명하는 글을 읽고 중심 내용을 골라 요약'],
    };
    const wUser = writeTask.build({ base: longQ, scenes: [{ ...material.scenes[0]!, questionNos: [2], activity: '' }] }).user;
    expect(wUser).toContain('## 수업 맥락');
    expect(wUser).not.toContain('설명하는 글을 읽고 중심 내용을 골라 요약');

    // 5: 발표·보고서 제출 기계적 부착 방지 지시
    expect(materialTask.build(input).system).toContain('관련 표현이 없거나 남에게 내보일 구체적인 결과나 의견이 부족하면 붙이지 않고 빈 문자열로 둔다');
    expect(writeTask.build({ base: input, scenes: material.scenes }).system).toContain('근거가 없는 발표, 보고서 제출 같은 수단은 억지로 붙이지 않는다');
    expect(verifyTask.build({ mode: 'subject', subjectName: '과학', questions: input.questions, student: input.student, sentences: [S1] }).system).toContain('근거가 없는 학생에게 기계적으로 붙였거나');
  });

  it('264e #1·280b·280d. 사실 확인이 뜻으로 짚은 고침과 읽기 고침은 하한 밑으로 내려도 받음', async () => {
    // 1) 1,100B 글(하한 1,350B 미만)에서 「흥미를 느끼며」 빼기(200B → 160B, -40B·20%) → read·verify(rule) 모두 허용
    const sFab = '모래와 진흙에 물을 부어 빠지는 시간을 재고 흥미를 느끼며 알갱이가 큰 모래가 더 빠르다는 점을 정리해 적음.';
    const sClean = '모래와 진흙에 물을 부어 빠지는 시간을 재고 알갱이가 큰 모래가 더 빠르다는 점을 정리해 적음.';
    const fill = all8.slice(1, 6); // ~900B+
    const readFab = await runStaged(runner({
      write: W([sFab, ...fill]),
      read: { whole: '', parts: [{ nos: [1], snag: '감정어', verdict: 'rewrite', rewrite: sClean }, ...fill.map((_, i) => keep(i + 2))] },
    }).run, input);
    expect(readFab.sentences[0]).toBe(sClean);

    const verFab = await runStaged(runner({
      write: W([sFab, ...fill]),
      read: { whole: '', parts: [sFab, ...fill].map((_, i) => keep(i + 1)) },
      verify: { issues: [{ no: 1, kind: 'rule', quote: '흥미를 느끼며', reason: '감정어', clause: '선생님 기준', fixed: sClean }] },
    }).run, input);
    expect(verFab.sentences[0]).toBe(sClean);

    // 2) verify 힌트에 (not_in_response)/(exaggerated) 종류가 붙어 나감
    const degInput: StagedInput = { ...input, student: { label: '학생 A', answers: [{ no: 2, text: '막대를 덧대고 다시 했더니 더 버텼어요' }] } };
    const degSent = '막대를 덧대어 다리가 더 오래 버틴다는 점을 찾아냄.';
    const hintRunner = runner({ write: W([degSent, sFab]), read: { whole: '', parts: [keep(1), keep(2)] } });
    await runStaged(hintRunner.run, degInput);
    const verHints = (hintRunner.calls[3]!.input as { hints: string[] }).hints.join('\n');
    expect(verHints).toContain('학생 답에 없는 정도 「오래」');
    expect(verHints).toContain('(exaggerated)');
    expect(verHints).toContain('응답에 없는 감정어 「흥미」');
    expect(verHints).toContain('(not_in_response)');
    expect(unsupportedDegreeFlags(degSent, degInput)).toHaveLength(1);

    // 3) 하한 바로 위(>=1,350B)에서 「흥미」 6B 빼기가 하한 밑으로 내려가도 허용, 깃발 없는 문체 줄임은 차단
    const s8WithFab = '관측 자료의 도착 시간 차이를 읽어 진원지까지의 거리를 어림해 보는 계산을 수행하며 흥미를 바탕으로 지각 구조를 추론함.';
    const s8Clean = s8WithFab.replace('흥미를 ', '');
    const targetFor1355 = bytesOf([...all8.slice(0, 7), s8WithFab].join(' ')) + 6; // 하한이 정확히 clean보다 3B 위
    const edgeInput: StagedInput = { ...input, targetBytes: Math.ceil((bytesOf([...all8.slice(0, 7), s8Clean].join(' ')) + 1) / 0.9), maxBytes: 2000 };
    const edgeMin = writeMinBytes({ base: edgeInput, scenes: material.scenes });
    expect(targetFor1355).toBeGreaterThan(edgeMin);
    expect(bytesOf([...all8.slice(0, 7), s8WithFab].join(' '))).toBeGreaterThanOrEqual(edgeMin);
    expect(bytesOf([...all8.slice(0, 7), s8Clean].join(' '))).toBeLessThan(edgeMin);
    const sixOut = await runStaged(runner({
      write: W([...all8.slice(0, 7), s8WithFab]),
      read: { whole: '', parts: [...all8.slice(0, 7).map((_, i) => keep(i + 1)), { nos: [8], snag: '감정어', verdict: 'rewrite', rewrite: s8Clean }] },
    }).run, edgeInput);
    // 280d: 분량 보호를 거두어 읽기 고침도 하한 밑으로 받음
    expect(sixOut.sentences).toContain(s8Clean);
    expect(sixOut.blocked?.some((b) => b.stage === 'read')).toBeFalsy();
    // 사실 확인이 뜻으로 짚어(not_in_response) 고친 문장은 하한 밑으로 내려가도 받음
    const semOut = await runStaged(runner({
      write: W([...all8.slice(0, 7), s8WithFab]),
      read: { whole: '', parts: all8.map((_, i) => keep(i + 1)) },
      verify: { issues: [{ no: 8, kind: 'not_in_response', quote: '흥미를 바탕으로', reason: '응답에 흥미를 말한 데가 없음', clause: '', fixed: s8Clean }] },
    }).run, edgeInput);
    expect(semOut.sentences.at(-1)).toBe(s8Clean);

    // 280d: 깃발 없는 문장 줄임(하한 밑으로 내려감)도 받음
    const plainTrim = '모래와 진흙의 물 빠짐 시간을 측정하여 정리함.';
    const plainBlock = await runStaged(runner({
      write: W(all8),
      read: { whole: '', parts: [{ nos: [1], snag: '군말', verdict: 'rewrite', rewrite: plainTrim }, ...all8.slice(1).map((_, i) => keep(i + 2))] },
    }).run, input);
    expect(plainBlock.sentences[0]).toBe(plainTrim);
    expect(plainBlock.blocked?.some((b) => b.stage === 'read')).toBeFalsy();
  });

  it('264e #2. 직접 쓴 답 바이트만으로 3단계 판정하고, FILL_STOP은 매우 짧은 답에만 붙이며 쓰기 기록(user)에 판정을 남김', async () => {
    const longScenes = [1, 2, 3, 4].map((n) => ({
      ...material.scenes[0]!,
      topic: `장면${n}`,
      steps: [{ kind: '한 일' as const, what: '모래와 진흙과 자갈에 물을 부어 빠지는 시간을 기록함. '.repeat(6) }],
    }));
    // 직접 쓴 답 30B + 장면 1,600B 이상 → 여전히 「매우 짧음」
    const tiny30: StagedInput = { ...input, targetBytes: 1500, maxBytes: 1500, student: { label: '학생 A', answers: [{ no: 2, text: '실험을 직접 했다' }] } };
    expect(writtenBytesOf(tiny30)).toBeLessThan(1500 * 0.25);
    expect(materialTier(tiny30)).toBe('veryThin');
    expect(isVeryThin({ base: tiny30, scenes: longScenes })).toBe(true);
    expect(thinMaterial({ base: tiny30, scenes: longScenes })).toBe(true);
    expect(lengthNote({ base: tiny30, scenes: longScenes })).toContain(FILL_STOP);
    const tinyBuilt = writeTask.build({ base: tiny30, scenes: longScenes }).user;
    expect(tinyBuilt).toContain('## 글감 분량 판정\n매우 짧음');
    expect(writeTask.softCheck!(W(['실험을 함.']), { base: tiny30, scenes: longScenes.slice(0, 1) }).fix.join()).not.toContain('분량이 모자람');

    // 직접 쓴 답 ~500B(목표 25% 이상 ~ 미만) → 「중간」, 첫 쓰기부터 하한 목표, FILL_STOP 없음, FILL_FORBIDDEN 유지
    const mid500: StagedInput = { ...input, targetBytes: 1500, maxBytes: 1500, student: { label: '학생 A', answers: [{ no: 2, text: '모래와 진흙에 물을 부어 빠지는 시간을 측정했다. '.repeat(7) }] } };
    expect(writtenBytesOf(mid500)).toBeGreaterThanOrEqual(375);
    expect(writtenBytesOf(mid500)).toBeLessThan(1500);
    expect(materialTier(mid500)).toBe('medium');
    const midNote = lengthNote({ base: mid500, scenes: material.scenes });
    expect(midNote).not.toContain(FILL_STOP);
    expect(midNote).toContain(FILL_FORBIDDEN);
    expect(midNote).toContain('552자보다 짧게 끝내지 않는다');
    expect(writeTask.build({ base: mid500, scenes: material.scenes }).user).toContain('## 글감 분량 판정\n중간');

    // runStaged 결과에도 판정이 담김
    const out = await runStaged(runner({ write: W([S1, S2, S3]), read: { whole: '', parts: [1, 2, 3].map(keep) } }).run, mid500);
    expect(out.materialTier).toBe('medium');
    expect(out.materialTierLabel).toBe(MATERIAL_TIER_LABEL.medium);
  });
});

describe('268b: 교사 활동·지어낸 활동명·하한 회복·틀 반복·수업 맥락', () => {
  it('1. 교사 체크 활동은 답에 없어도 글감 활동 목록에 들어가고, 알맹이 있는 장면에 한 번만 붙음', async () => {
    const st: StagedInput = {
      ...input,
      subjectName: '사회',
      classActivities: ['지역 조사 발표'],
      questions: [{ no: 1, text: '동네 지도 만들기' }],
      student: { label: '학생 A', answers: [{ no: 1, text: '가로등이 적은 골목을 표시했어요' }] },
    };
    const matUser = materialTask.build(st).user;
    expect(matUser).toContain('「지역 조사 발표」: 교사 체크·학생 답에 없음');
    const twoScenes: MaterialOutput = {
      status: 'ok',
      insufficientReason: '',
      competencies: [],
      scenes: [
        { topic: '지도 표시', steps: [{ kind: '한 일', what: '골목을 표시함' }, { kind: '알맹이', what: '가로등 부족을 찾음' }], questionNos: [1], competency: '탐구', judgment: '빈 곳을 짚어 내는 태도', activity: '지역 조사 발표' },
        { topic: '보완안', steps: [{ kind: '한 일', what: '설치 자리를 적음' }, { kind: '알맹이', what: '통학로를 먼저 고름' }], questionNos: [1], competency: '해석', judgment: '우선순위를 세우는 힘', activity: '지역 조사 발표' },
      ],
    };
    const { run, calls } = runner({ material: twoScenes, write: W(['가로등이 적은 골목을 표시해 지역 조사 발표로 공유함.']), read: { whole: '', parts: [keep(1)] } });
    await runStaged(run, st);
    const writeScenes = (calls[1]!.input as WriteInput).scenes;
    expect(writeScenes.map((s) => s.activity)).toEqual(['지역 조사 발표', '']);
  });

  it('2. 교사가 고르지 않은 활동 이름을 지어내면 fabricationFlags가 분량 보호보다 먼저 제거를 허용하고, 문항 활동명 Echo를 잡음', async () => {
    const sci: StagedInput = {
      ...input,
      subjectName: '과학',
      classActivities: ['양파 표피와 입안 상피세포를 현미경으로 관찰하기'],
      questions: [{ no: 1, text: '양파 표피와 입안 상피세포를 현미경으로 관찰하기 활동에서 배운 점' }],
      student: { label: '학생 A', answers: [{ no: 1, text: '핵이 뚜렷이 보였어요. '.repeat(20) }] },
    };
    const bad = '식물 세포와 동물 세포의 구조를 살펴보는 활동에서 핵을 관찰함.';
    const good = '양파 표피와 입안 상피세포를 현미경으로 관찰하는 활동에서 핵을 확인함.';
    expect(inventedActivityFlags(bad, sci).join()).toContain('식물 세포와 동물 세포의 구조를 살펴보는 활동');
    expect(inventedActivityFlags(good, sci)).toEqual([]);

    // 분량 보호보다 먼저 허용되는지(하한 1350 위 → 밑으로 줄어도 지어낸 활동명 제거는 허용)
    const pad = '관찰에서 배율을 바꾸며 세포 경계와 핵의 위치를 기록하고 초점을 다시 맞추어 비교함. '.repeat(12).trim();
    const baseSents = [bad, pad.slice(0, 180) + '.', pad.slice(0, 180) + ' 확인함.', pad.slice(0, 180) + ' 정리함.'];
    const fixed = '현미경으로 양파 표피와 입안 상피세포의 핵을 관찰함.';
    const { run } = runner({
      write: W(baseSents),
      read: { whole: '', parts: [{ nos: [1], snag: '지어낸 활동명', verdict: 'rewrite', rewrite: fixed }, keep(2), keep(3), keep(4)] },
    });
    const out = await runStaged(run, { ...sci, targetBytes: 1500, maxBytes: 1650 });
    expect(out.sentences[0]).toBe(fixed);

    // 국어 10115 유형: 문항 활동 제목을 「한 일」로 그대로 옮긴 경우 softCheck가 잡음
    const ko: StagedInput = {
      ...input,
      subjectName: '국어',
      questions: [{ no: 1, text: '논설문의 논증 방법을 찾고 근거가 타당한지 따지기 활동에서 배운 점과 느낀 점을 써 주세요.' }],
      student: { label: '학생 A', answers: [{ no: 1, text: '언니는 주장만 보면 된다고 했는데 근거가 맞는지 따지는 것도 해야 했음' }] },
    };
    const echoedScene: MaterialOutput['scenes'][number] = {
      topic: '논설문',
      steps: [{ kind: '한 일', what: '논설문의 논증 방법을 찾고 근거가 타당한지 따짐' }, { kind: '알맹이', what: '근거의 타당성도 함께 봄' }],
      questionNos: [1], competency: '탐구', judgment: '주장과 근거를 가려 보는 태도', activity: '',
    };
    expect(questionActivityEchoProblems(echoedScene, ko).length).toBeGreaterThan(0);
    const genuineScene: MaterialOutput['scenes'][number] = {
      ...echoedScene,
      steps: [{ kind: '한 일', what: '언니의 말과 비교해 주장만 보지 않고 근거가 맞는지 확인함' }],
    };
    expect(questionActivityEchoProblems(genuineScene, ko)).toEqual([]);
  });

  it('3. 회복 문장 구멍 막기(268d): 그록 실패 입력은 버리고, 뺀 사실은 안 쓴 사실에서 제외하며, 통과한 회복 문장만 검증 뒤 기록함', async () => {
    const mid: StagedInput = {
      ...input,
      targetBytes: 1500,
      maxBytes: 1650,
      classActivities: ['발표'],
      student: { label: '학생 A', answers: [{ no: 2, text: '모래와 진흙에 물을 부어 빠지는 시간을 재고 자갈까지 비교했다. '.repeat(6) }] },
    };
    expect(materialTier(mid)).toBe('medium');
    const long1 = '모래와 진흙에 물을 부어 빠지는 시간을 재고 비교하여 물 빠짐의 차이를 확인하며 변인을 통제해 결과를 살피는 점이 뚜렷함.';
    const long2 = '첫 측정에서 물이 흘러넘친 문제를 확인한 뒤 깔때기 기울기를 바로잡아 다시 재고 결과를 표로 기록하며 오차를 줄이는 태도가 엿보임.';
    const long3 = '자갈과 흙을 섞은 통에서도 같은 양의 물을 부어 시간을 비교하고 알갱이 크기가 빠르기에 미치는 영향을 짚어 내며 실험 조건을 맞추는 힘이 있음.';
    const long4 = '측정한 수치를 막대그래프로 옮겨 한눈에 비교하고 예상과 달랐던 모래의 값을 다시 확인하며 자료의 흐름을 읽어 내는 역량을 보임.';
    const long5 = '모둠 안에서 서로 다른 측정 결과를 대조해 잰 시점의 차이를 찾아내고 기준 시간을 통일하자고 제안하며 합의점을 찾는 강점을 지님.';
    const long6 = '결과표의 빈칸과 단위를 다시 확인해 측정값과 단위 표기가 서로 맞는지 점검하고 누락된 수치를 채워 넣으며 기록을 정확히 맞추는 힘이 있음.';
    const long7 = '모래통과 자갈통의 구멍 크기가 같은지도 미리 살펴보고 다른 변인이 끼어들 여지가 없는지 하나씩 지워 가며 실험 설계를 점검하는 자세를 보임.';
    const long8 = '예상과 다르게 나온 값을 남긴 채 다시 잴 조건을 적음.';
    const unusedStep = '온도 변화까지 추가로 재어 따뜻한 물과 찬물의 통과 속도가 다름을 기록함';
    const richMat: MaterialOutput = {
      status: 'ok', insufficientReason: '', competencies: [],
      scenes: [
        { topic: '물 빠짐', steps: [{ kind: '한 일', what: long1 }, { kind: '알맹이', what: unusedStep }], questionNos: [2], competency: '탐구', judgment: '변인을 통제해 결과를 살피는 점', activity: '' },
        { topic: '재측정', steps: [{ kind: '한 일', what: long2 }, { kind: '알맹이', what: '기울기 보정으로 오차를 줄임' }], questionNos: [2], competency: '해석', judgment: '오차를 줄이는 태도', activity: '' },
      ],
    };
    const shrunk = '모래와 진흙에 물을 부어 빠지는 시간을 재고 비교함.';
    // (가) 그록 실패 입력: 「발표함」은 활동 행동 서술 깃발에, 사실 없는 온도는 verify에 걸려 버려져야 함
    const badAction = '온도 변화까지 추가로 재어 따뜻한 물과 찬물의 통과 속도가 다름을 기록하여 발표함.';
    const badNoFact = '온도 변화까지 추가로 재어 따뜻한 물과 찬물의 통과 속도가 다름을 기록함.';
    expect(recoverActivityActionFlags(badAction, ['발표']).length).toBeGreaterThan(0);
    expect(recoverActivityActionFlags('발표를 다룬 활동에서 기록을 다시 점검함.', ['발표'])).toEqual([]);

    const rBad = runner({
      material: richMat,
      write: W([long1, long2, long3, long4, long5, long6, long7, long8]),
      read: { whole: '', parts: [1, 2, 3, 4, 5, 6, 7, 8].map(keep) },
    });
    let verifyRound = 0;
    let recoverCalls = 0;
    const origBad = rBad.run;
    const outBad = await runStaged(async (task, i, w) => {
      if (task.name === 'verify') {
        verifyRound++;
        if (verifyRound === 1) return { issues: [{ no: 1, kind: 'not_in_response', quote: '변인을 통제해', reason: '응답에 없음', clause: '', fixed: shrunk }] } as never;
        // 회복 문장에 대한 사실 확인: not_in_response로 버려짐
        return { issues: [{ no: 1, kind: 'not_in_response', quote: '온도 변화', reason: '응답에 없음', clause: '', fixed: '' }] } as never;
      }
      if (task.name === 'recover') {
        recoverCalls++;
        const recIn = i as { unusedFacts: string[]; unusedActivities: string[] };
        // #1: verify가 뺀 long1(변인을 통제해)은 안 쓴 사실로 되살아나지 않음
        expect(recIn.unusedFacts).not.toContain(long1);
        expect(recIn.unusedActivities).toContain('발표');
        return { additions: [{ text: badAction, used: unusedStep }, { text: badNoFact, used: unusedStep }, { text: long2, used: '중복' }] } as never;
      }
      return origBad(task, i, w);
    }, mid);
    expect(recoverCalls).toBe(1);
    expect(outBad.sentences).not.toContain(badAction);
    expect(outBad.sentences).not.toContain(badNoFact);
    expect(outBad.sentences.filter((s) => s === long2).length).toBe(1);
    // #5: 원문 없이 결과 요약만 남음
    expect(outBad.recovery).toEqual({ attempted: true, addedCount: 0, addedBytes: 0, droppedCount: 3 });
    // 265d: 쓰기에 건넨 교사 체크 활동 수가 기록 칸에 남음
    expect(outBad.checkedActivities).toBe(mid.classActivities?.length ?? 0);

    // (나) verify를 통과한 안 쓴 사실(맥락만 붙인 활동)은 보태지고 recovery에 기록됨
    const validAdd = '발표를 다룬 활동에서 잰 값의 차이를 정리해 모래와 진흙을 다시 비교함.';
    const rOk = runner({
      material: richMat,
      write: W([long1, long2, long3, long4, long5, long6, long7, long8]),
      read: { whole: '', parts: [1, 2, 3, 4, 5, 6, 7, 8].map(keep) },
    });
    let verifyOkRound = 0;
    const origOk = rOk.run;
    const outOk = await runStaged(async (task, i, w) => {
      if (task.name === 'verify') {
        verifyOkRound++;
        if (verifyOkRound === 1) return { issues: [{ no: 1, kind: 'not_in_response', quote: '변인을 통제해', reason: '응답에 없음', clause: '', fixed: shrunk }] } as never;
        return { issues: [] } as never;
      }
      if (task.name === 'recover') return { additions: [{ text: validAdd, used: '발표' }] } as never;
      return origOk(task, i, w);
    }, mid);
    expect(verifyOkRound).toBe(2);
    expect(outOk.sentences).toContain(validAdd);
    expect(outOk.recovery).toMatchObject({ attempted: true, addedCount: 1, droppedCount: 0 });
    expect(outOk.recovery!.addedBytes).toBeGreaterThan(0);

    // (다) #1 직접 확인: 사실 확인에서 뺀 문장·인용과 겹치는 글감 사실은 제외됨
    expect(unusedMaterialOf([shrunk], [{ ...richMat.scenes[0]!, steps: [{ kind: '한 일', what: long1 }, { kind: '알맹이', what: unusedStep }] }], [], ['변인을 통제해']).unusedFacts).toEqual([unusedStep]);

    // (라) 안 쓴 사실·활동이 없거나 매우 짧음이면 recover를 부르지 않음
    let noMatRecover = 0;
    const noneLeft = unusedMaterialOf([long1, long2], [{ ...richMat.scenes[0]!, steps: [{ kind: '한 일', what: long1 }] }], []);
    expect(noneLeft).toEqual({ unusedFacts: [], unusedActivities: [] });
    const tiny: StagedInput = { ...mid, classActivities: [], student: { label: '학생 A', answers: [{ no: 2, text: '폭을 바꿈' }] } };
    expect(materialTier(tiny)).toBe('veryThin');
    await runStaged(async (task, i, w) => {
      if (task.name === 'recover') { noMatRecover++; return { additions: [] } as never; }
      return origOk(task, i, w);
    }, tiny);
    expect(noMatRecover).toBe(0);
  });

  it('4. 한 글에 「모습」 2번 초과 또는 「~모습(을/이) 보임·돋보임·드러남」 틀 반복을 잡음', () => {
    const bad = [
      '원리를 비교하는 모습을 보임.',
      '오차를 고치는 모습이 돋보임.',
      '자료를 정리하는 모습이 드러남.',
    ];
    expect(MAX_MOSEUP_COUNT).toBe(2);
    const issues = repeatedEndingProblems(bad);
    expect(issues.some((m) => m.includes('「모습」이 3번'))).toBe(true);
    // 작업군51 B2: 틀은 2번까지 받고 3번째부터 짚음
    expect(issues.some((m) => m.includes('꼴로 끝남(한 글에 2번까지)'))).toBe(true);
    expect(repeatedEndingProblems(bad.slice(0, 2)).some((m) => m.includes('꼴로 끝남'))).toBe(false);
    expect(checkQuality(bad.join(' ')).some((x) => x.id === 'moseup-overuse')).toBe(true);

    const good = [
      '원리를 비교해 차이를 짚어 내는 점이 뚜렷함.',
      '오차를 고쳐 조건을 맞추는 태도가 엿보임.',
      '근거의 빈틈을 찾아 질문하는 모습을 보임.',
    ];
    expect(repeatedEndingProblems(good)).toEqual([]);
    expect(checkQuality(good.join(' ')).some((x) => x.id === 'moseup-overuse')).toBe(false);

    const built = writeTask.build({ base: input, scenes: material.scenes }).system;
    expect(built).toContain('「~하는 모습을 보임」은 한 글에 한 번까지만');
  });

  it('5. shortContextLabel이 「배운 점과 느낀 점, 발견한 것, 중요하다고 생각한 것을 써 주세요.」 꼬리를 떼고 활동 주제만 남김', () => {
    const koHeaders = [
      ['설명하는 글을 읽고 중심 내용을 골라 요약하기 활동에서 배운 점과 느낀 점, 발견한 것, 중요하다고 생각한 것을 써 주세요.', '요약하기'],
      ['논설문의 논증 방법을 찾고 근거가 타당한지 따지기 활동에서 배운 점과 느낀 점, 발견한 것, 중요하다고 생각한 것을 써 주세요.', '근거가 타당한지 따지기'],
      ['학교에 바라는 점을 근거를 들어 건의하는 글 쓰기 활동에서 배운 점과 느낀 점, 발견한 것, 중요하다고 생각한 것을 써 주세요.', '건의하는 글 쓰기'],
      ['친구의 의견을 듣고 내 글의 초고 고쳐 쓰기 활동에서 배운 점과 느낀 점, 발견한 것, 중요하다고 생각한 것을 써 주세요.', '내 글의 초고 고쳐 쓰기'],
      ['소설 속 인물의 갈등이 풀리는 과정 정리하기 활동에서 배운 점과 느낀 점, 발견한 것, 중요하다고 생각한 것을 써 주세요.', '갈등이 풀리는 과정 정리하기'],
      ['소설의 서술자를 바꾸어 한 장면 다시 쓰기 활동에서 배운 점과 느낀 점, 발견한 것, 중요하다고 생각한 것을 써 주세요.', '서술자를 바꾸어 한 장면 다시 쓰기'],
    ] as const;
    for (const [raw, expected] of koHeaders) {
      const got = shortContextLabel(raw);
      expect(got).not.toContain('써 주세요');
      expect(got).not.toContain('생각한 것');
      expect(got).toBe(expected);
    }
    const sci = shortContextLabel('양파 표피와 입안 상피세포를 현미경으로 관찰하기 활동에서 배운 점과 느낀 점, 발견한 것, 중요하다고 생각한 것을 써 주세요.');
    expect(sci).not.toContain('써 주세요');
    expect(sci).toContain('관찰하기');
  });
});

describe('271a: 보기·활동 제목을 사실로 쓰지 않기, 회복 재료 넓히기, 맺음 틀과 되풀이', () => {
  // 과학 10110 유형(가상 문장): 보기에서 「새로 배운 점」, 「그때 느낀 점」을 고르고, 실험 칸에는 직접 씀
  const echoIn: StagedInput = {
    ...input,
    classActivities: ['용수철 실험'],
    questions: [{ no: 1, text: '이번 활동에서 얻은 것', choice: true }, { no: 2, text: '용수철 실험에서 한 일' }],
    student: { label: '학생 A', answers: [{ no: 1, text: '새로 배운 점, 그때 느낀 점' }, { no: 2, text: '추를 하나씩 더 달며 용수철 길이를 재어 표에 적었다' }] },
  };
  const echoLine = '새로 배운 점을 정리하고 그때 느낀 점을 나눔.';
  const ownLine = '추를 하나씩 더 달며 용수철 길이를 재고 새로 배운 점을 표에 적음.';

  it('1. 보기 문구만 옮긴 말은 사실이 아니고, 직접 쓴 답의 말이 들어 있으면 사실', () => {
    expect(chosenEcho(echoLine, echoIn)).toBe(true);
    expect(chosenEcho(ownLine, echoIn)).toBe(false);
    expect(hasOwnFact(ownLine, echoIn)).toBe(true);
    // 「정리함」처럼 보기와 한 낱말만 겹치는 흔한 말로는 걸지 않음
    const one: StagedInput = { ...input };
    expect(chosenEcho('지진파가 지층을 지나는 속도를 그림으로 정리함.', one)).toBe(false);
    // 토씨가 붙은 한 글자 말(「핵이」 → 「핵을」)도 직접 쓴 답의 말로 봄
    const cell: StagedInput = { ...input, classActivities: ['세포 관찰'], questions: [{ no: 1, text: '세포 관찰에서 본 것' }], student: { label: '학생 A', answers: [{ no: 1, text: '핵이 뚜렷이 보였어요' }] } };
    expect(hasOwnFact('세포 관찰에서 핵을 확인함.', cell)).toBe(true);
  });

  it('1·280. 고른 보기 칸도 근거이므로 보기 문구를 옮긴 글감 줄을 runStaged가 빼지 않음(dropChosenEchoes는 남아 있으나 부르지 않음)', async () => {
    const scenes: MaterialOutput['scenes'] = [
      { topic: '용수철', steps: [{ kind: '한 일', what: '추를 하나씩 더 달며 길이를 잼' }, { kind: '알맹이', what: '새로 배운 점을 정리함' }], questionNos: [1, 2], competency: '탐구', judgment: '', activity: '' },
      { topic: '느낀 점', steps: [{ kind: '한 일', what: '그때 느낀 점을 나눔' }], questionNos: [1], competency: '해석', judgment: '', activity: '' },
    ];
    expect(dropChosenEchoes(scenes, echoIn).map((s) => s.steps.map((x) => x.what))).toEqual([['추를 하나씩 더 달며 길이를 잼']]);
    const { run, calls } = runner({ material: { ...material, scenes }, write: W([ownLine]), read: { whole: '', parts: [keep(1)] } });
    await runStaged(run, echoIn);
    const facts = JSON.stringify((calls[1]!.input as WriteInput).scenes);
    expect(facts).toContain('새로 배운 점');
    expect(facts).toContain('느낀 점');
  });

  it('1. 되메우기는 직접 쓴 답만 장면으로 삼고, 고르기만 한 학생도 고른 답으로 되메우지 않음(280c)', () => {
    expect(fallbackScenes(echoIn, groundsOf(echoIn)).map((x) => x.steps[0]!.what)).toEqual(['추를 하나씩 더 달며 용수철 길이를 재어 표에 적었다']);
    const pickedOnly: StagedInput = { ...echoIn, student: { label: '학생 B', answers: [{ no: 1, text: '새로 배운 점' }, { no: 2, text: '' }] } };
    expect(fallbackScenes(pickedOnly, groundsOf(pickedOnly))).toEqual([]);
    // 고르기만 한 학생은 보기 말이 유일한 근거이므로 거르지 않음
    expect(chosenEcho('새로 배운 점을 정리함.', pickedOnly)).toBe(false);
  });

  it('1·280. 보기 풀어쓰기 문장은 코드가 지우지 않고, 사실 확인이 문장 전체에 근거가 없다고 볼 때만 빠짐', async () => {
    const { run } = runner({ write: W([ownLine, echoLine]), read: { whole: '', parts: [keep(1), keep(2)] } });
    const out = await runStaged(run, echoIn);
    expect(out.sentences).toEqual([ownLine, echoLine]);
    const gone = await runStaged(runner({
      write: W([ownLine, echoLine]),
      read: { whole: '', parts: [keep(1), keep(2)] },
      verify: { issues: [{ no: 2, kind: 'not_in_response', quote: echoLine, reason: '고른 칸에 나눈 일이 없음', clause: '', fixed: '' }] },
    }).run, echoIn);
    expect(gone.sentences).toEqual([ownLine]);
    expect(gone.changes).toContainEqual(expect.objectContaining({ stage: 'verify', kind: 'ungrounded', before: echoLine, after: '' }));
  });

  it('2·280. 활동 제목만 옮긴 문장도 문항 제목 활동이 근거이므로 코드가 낱말로 지우지 않음(과학 10120 유형)', async () => {
    const st: StagedInput = {
      ...input,
      classActivities: ['정전기 실험'],
      questions: [{ no: 1, text: '정전기 실험에서 한 일' }],
      student: { label: '학생 A', answers: [{ no: 1, text: '풍선을 머리카락에 문질러 종잇조각을 붙였다' }] },
    };
    const title = '정전기 실험 활동에 참여함.';
    const real = '정전기 실험에서 풍선을 머리카락에 문질러 종잇조각을 붙임.';
    expect(titleOnly(title, st)).toBe(true);
    expect(titleOnly(real, st)).toBe(false);
    const { run } = runner({ write: W([real, title]), read: { whole: '', parts: [keep(1), keep(2)] } });
    const out = await runStaged(run, st);
    expect(out.sentences).toEqual([real, title]);
    expect(out.changes.some((c) => c.before === title)).toBe(false);
  });

  // 과학 10109 유형(가상 문장): 장면 수 상한에 걸려 글감에 들지 못한 직접 답이 있음
  const longAns = '모래와 진흙에 물을 부어 빠지는 시간을 재고 자갈까지 비교했다. '.repeat(6);
  const lostAns = '깔때기 기울기를 바로잡아 다시 재니 흘러넘침이 사라졌다';
  const mid: StagedInput = {
    ...input,
    classActivities: ['발표'],
    questions: [{ no: 2, text: '해 본 실험' }, { no: 3, text: '고친 것' }],
    student: { label: '학생 A', answers: [{ no: 2, text: longAns }, { no: 3, text: lostAns }] },
  };
  const usedOnly: MaterialOutput = {
    status: 'ok', insufficientReason: '', competencies: [],
    scenes: [{ topic: '물 빠짐', steps: [{ kind: '한 일', what: '모래와 진흙에 물을 부어 빠지는 시간을 잼' }], questionNos: [2], competency: '탐구', judgment: '', activity: '' }],
  };
  const firstLine = '모래와 진흙에 물을 부어 빠지는 시간을 재고 자갈까지 비교함.';

  it('3·4·5·280. 처음부터 하한 밑인 글도 회복하고, 글감에 들지 못한 직접 답을 재료로 쓰며, 확인한 활동 이름 문장은 낱말로 버리지 않음', async () => {
    expect(materialTier(mid)).toBe('medium');
    const added = '깔때기 기울기를 바로잡아 다시 재어 흘러넘침을 없앰.';
    const titleAdd = '발표 활동을 수업에서 다룸.';
    let recIn: { unusedFacts: string[]; unusedActivities: string[] } | undefined;
    const { run } = runner({ material: usedOnly, write: W([firstLine]), read: { whole: '', parts: [keep(1)] } });
    const out = await runStaged(async (task, i, w) => {
      if (task.name === 'recover') {
        recIn = i as typeof recIn;
        return { additions: [{ text: titleAdd, used: '' }, { text: added, used: lostAns }] } as never;
      }
      return run(task, i, w);
    }, mid);
    expect(recIn?.unusedFacts).toContain(lostAns);
    expect(out.sentences).toEqual([firstLine, titleAdd, added]);
    expect(out.recovery).toMatchObject({ attempted: true, addedCount: 2, droppedCount: 0 });
    const rec = out.changes.find((c) => c.after === added)!;
    expect(rec.reason).toBe(RECOVER_REASON);
    expect(out.changes.some((c) => c.reason.includes('하한'))).toBe(false);
  });

  it('265g(271a 검토 #2). 사실 확인이 응답에 없다고 짚은 구절은 고침을 못 받아도 회복 재료에서 뺌', async () => {
    const line = '모래와 진흙에 물을 부어 빠지는 시간을 재고 흘러넘침이 사라짐을 확인함.';
    const issue = { no: 1, kind: 'not_in_response', quote: '흘러넘침이 사라짐', reason: '응답과 다름', clause: '', fixed: '' };
    const { run, calls } = runner({ material: usedOnly, write: W([line]), read: { whole: '', parts: [keep(1)] }, verify: { issues: [issue] } });
    const out = await runStaged(run, mid);
    expect(calls.some((c) => c.name === 'recover')).toBe(false);
    expect(out.recovery).toMatchObject({ attempted: false, skippedReason: '안 쓴 학생 답 없음' });
  });

  it('3. 안 쓴 학생 답이 없으면 활동만으로 회복을 부르지 않음', async () => {
    const all: StagedInput = { ...mid, student: { label: '학생 A', answers: [{ no: 2, text: longAns }] } };
    const { run, calls } = runner({ material: usedOnly, write: W([firstLine]), read: { whole: '', parts: [keep(1)] } });
    const out = await runStaged(run, all);
    expect(calls.some((c) => c.name === 'recover')).toBe(false);
    expect(out.recovery).toMatchObject({ attempted: false, skippedReason: '안 쓴 학생 답 없음' });
    expect(ownAnswers(all)).toEqual([longAns.trim()]);
  });

  it('6. 「점이 뚜렷함/돋보임/엿보임/분명함」으로 돌려 맺거나 같은 맺음을 두 번 쓰면 짚음(과학·국어 269 유형)', () => {
    const rotated = [
      '조건을 하나씩 바꾸어 원인을 좁혀 가는 점이 뚜렷함.',
      '측정값을 표로 옮겨 흐름을 읽는 점이 돋보임.',
      '예상과 다른 값을 다시 재는 점이 엿보임.',
      '기준을 맞추어 비교하는 점이 분명함.',
    ];
    // 265g: 「점이 ~」 꼴과 같은 평가 맺음은 judgment.ts 한 곳(MAX_JEOM_COUNT=1)에서 세고, 한 문장을 두 번 짚지 않음
    const rp = repeatedEndingProblems(rotated);
    expect(rp.filter((m) => m.includes('「~점/강점 + 판단어」'))).toHaveLength(1);
    expect(rp).toHaveLength(1);
    expect(repeatedEndingProblems(rotated.slice(0, 1))).toEqual([]);
    // 사이를 두고 같은 평가 맺음을 다시 쓰면 짚고, 잇달아 쓴 것은 한 번만 짚음
    expect(repeatedEndingProblems(['원인을 좁혀 가는 끈기가 돋보임.', '값을 다시 잼.', '흐름을 읽어 내는 눈이 돋보임.']).join()).toContain('「돋보임」으로 맺음');
    expect(repeatedEndingProblems(['원인을 좁혀 가는 태도가 돋보임.', '흐름을 읽어 내는 태도가 돋보임.'])).toHaveLength(1);
    // 273b: 「~하는 눈을 지님」처럼 같은 판단 명사+서술어 짝을 두 번 써도 새 공통 틀 이동으로 잡음
    const eyeRepeat = repeatedEndingProblems(['근거를 짚어 내는 눈을 지님.', '값을 다시 잼.', '자료를 맞대어 보는 눈을 지님.']);
    expect(eyeRepeat).toHaveLength(1);
    expect(eyeRepeat[0]).toContain('눈 + 지님');
    expect(MAX_JEOM_COUNT).toBe(1);
  });

  it('273b3: 글감 판단 끝 명사(「감각」 등) 중복은 글감 softCheck에서 다시 받고, 글감 그대로 쓴 글은 쓰기 softCheck에서 fix가 아니라 note로 내림', () => {
    const j1 = '규칙으로 읽어 내는 감각';
    const j2 = '범위를 구분하는 감각';
    const matDup: MaterialOutput = {
      status: 'ok',
      insufficientReason: '',
      competencies: material.competencies,
      scenes: [
        { ...material.scenes[0]!, judgment: j1 },
        { ...material.scenes[1]!, judgment: j2 },
      ],
    };
    const matNote = materialTask.softCheck!(matDup, input).note;
    expect(matNote.some((m) => m.includes('「~하는 감각」으로 끝남'))).toBe(true);

    // 글감 판단 두 개가 이미 「감각」이고 쓰기가 글감 그대로 옮겼으면 fix가 아니라 note로 내림
    const wDup: WriteInput = { base: input, scenes: matDup.scenes };
    const written: WriteOutput = {
      parts: [
        { scene: 1, text: `평평한 구간을 버리지 않고 ${j1}을 드러냄.`, judgment: j1 },
        { scene: 2, text: `모형이 실제와 다른 ${j2}을 갖춤.`, judgment: j2 },
      ],
    };
    const wRes = writeTask.softCheck!(written, wDup);
    expect(wRes.fix.some((m) => m.includes('「감각」'))).toBe(false);
    expect(wRes.note.some((m) => m.includes('「감각」'))).toBe(true);

    // 글감은 서로 다른 명사(감각·태도)인데 쓰기가 스스로 「감각」을 두 번 쓰면 fix에 남음
    const wDiff: WriteInput = {
      base: input,
      scenes: [
        { ...material.scenes[0]!, judgment: j1 },
        { ...material.scenes[1]!, judgment: '범위를 구분하는 태도' },
      ],
    };
    const drifted: WriteOutput = {
      parts: [
        { scene: 1, text: `평평한 구간을 버리지 않고 ${j1}을 드러냄.`, judgment: j1 },
        { scene: 2, text: '모형이 실제와 다른 범위를 구분하는 감각을 갖춤.', judgment: '범위를 구분하는 감각' },
      ],
    };
    const dRes = writeTask.softCheck!(drifted, wDiff);
    expect(dRes.fix.some((m) => m.includes('「감각」'))).toBe(true);
    expect(dRes.note.some((m) => m.includes('「감각」'))).toBe(false);
  });

  it('7. 판단이 같은 문장의 한 일을 다시 말하면 짚음(국어 10115 유형)', () => {
    const j = '눈금 숫자로 남겨야 한다고 가려내는 점';
    const echo = `측정값을 눈금 숫자로 적어야 한다고 판단하여 기록지에 ${j}이 엿보임.`;
    expect(judgmentEchoesAction(echo, j)).toBe(true);
    expect(judgmentEchoesAction('용수철 길이를 세 번 재어 평균을 구하며 오차를 줄이려는 태도를 보임.', '오차를 줄이려는 태도')).toBe(false);
    const w: WriteInput = { base: input, scenes: material.scenes };
    expect(writeTask.softCheck!(W([echo], j), w).note.join()).toContain('같은 문장의 한 일을 다시 말함');
  });

  it('7. 이웃 문장과 같은 장면을 되풀이한 문장은 하한 밑이어도 read 삭제를 받음', async () => {
    const a = '모래와 진흙에 물을 부어 빠지는 시간을 재고 모래에서 더 빨리 빠짐을 확인함.';
    const b = '모래와 진흙에 물을 부어 빠지는 시간을 비교하여 모래 쪽이 빠름을 밝힘.';
    const c = '자갈을 섞어 같은 실험을 다시 해 봄.';
    expect(neighborEcho(b, [a, b, c], [2])).toBe(true);
    expect(neighborEcho(c, [a, b, c], [3])).toBe(false);
    // 265g: 품질 검사 adjacent-fact-repeat가 짚는 짝도 같은 예외로 받음(국어 10105 유형)
    const k1 = '논설문에 쓰인 예시와 근거를 나누어 살펴보고, 예시와 근거가 서로 다른 것임을 배움.';
    const k2 = '논설문 속에서 예시와 근거가 다른 것임을 배우며 논지 요소의 차이를 인식함.';
    expect(neighborEcho(k2, [k1, k2], [2])).toBe(true);
    // 이웃도 함께 빠지면 되풀이로 보지 않음
    expect(neighborEcho(b, [a, b, c], [2], new Set([1]))).toBe(false);
    const drop = (no: number): ReadOutput['parts'][number] => ({ nos: [no], snag: '앞 문장과 같은 사실', verdict: 'drop', rewrite: '' });
    const out = await runStaged(runner({ write: W([a, b, c]), read: { whole: '', parts: [keep(1), drop(2), keep(3)] } }).run, input);
    expect(out.sentences).toEqual([a, c]);
    expect(out.blocked?.some((x) => x.stage === 'read' && x.before === b)).toBeFalsy();
    // 280d: 되풀이가 아닌 문장 삭제도 하한 보호 없이 받음
    const kept = await runStaged(runner({ write: W([a, b, c]), read: { whole: '', parts: [keep(1), keep(2), drop(3)] } }).run, midIn);
    expect(kept.sentences).not.toContain(c);
  });
});

describe('273a: 되풀이 합침·매우 짧은 글의 삭제는 하한 보호 없이, 활동 제목뿐인 마지막 한 줄은 비움(272 과학 trace)', () => {
  const ACTS = [
    '양파 표피와 입안 상피세포를 현미경으로 관찰하기',
    '생물 카드를 기준을 세워 다섯 계로 분류하기',
    '따뜻한 물과 찬물의 온도 변화를 그래프로 그리기',
    '생활 속에서 비열과 열팽창이 쓰인 예 찾기',
    '구슬로 고체, 액체, 기체의 입자 모형 만들기',
    '물이 어는 동안의 온도 그래프에서 규칙 찾기',
  ];
  // 활동마다 「가장 기억에 남는 것」(보기에서 고름)과 「배운 점…」(직접 씀) 두 문항
  const SQ: StagedInput['questions'] = ACTS.flatMap((a, k) => [
    { no: 3 + k * 2, text: `${a} 활동에서 가장 기억에 남는 것은 무엇인가요?`, choice: true },
    { no: 4 + k * 2, text: `${a} 활동에서 배운 점과 느낀 점, 발견한 것, 중요하다고 생각한 것을 써 주세요.` },
  ]);
  const PICKS = ['그때 느낀 점', '새로 배운 점', '새로 발견한 것', '중요하다고 생각한 것', '그때 느낀 점', '해당 없음'];
  /** 직접 쓴 답(문항 4·6·8·10·12·14 차례, 빈 칸은 응답 없음)으로 가상 학생을 만듦 */
  const sci = (own: string[]): StagedInput => ({
    ...input,
    classActivities: ACTS,
    questions: SQ,
    student: { label: '학생 1', answers: own.flatMap((t, k) => [{ no: 3 + k * 2, text: PICKS[k]! }, { no: 4 + k * 2, text: t }]) },
  });
  const mat = (whats: [number, string][]): MaterialOutput => ({
    status: 'ok', insufficientReason: '', competencies: [],
    scenes: whats.map(([no, what]) => ({ topic: what, steps: [{ kind: '한 일', what }], questionNos: [no], competency: '', judgment: '', activity: ACTS[(no - 4) / 2]! })),
  });
  const rw = (nos: number[], rewrite: string): ReadOutput['parts'][number] => ({ nos, snag: '같은 장면을 두 문장으로 나눔', verdict: 'rewrite', rewrite });
  const drop = (no: number): ReadOutput['parts'][number] => ({ nos: [no], snag: '이 학생을 보여 주지 못하는 활동 기록', verdict: 'drop', rewrite: '' });

  // 가상 번호 1(272 과학 10105 유형): 중간 등급, 5·6번이 구슬을 붙이고 떨어뜨린 일을 되풀이
  const m1 = sci([
    '현미경 맞추는 게 어려웠는데 겨우 양파 칸이 보여서 안심했음.',
    '버섯은 식물이 아니라 균계라는 걸 카드 나누면서 배웠음.',
    '시간을 똑같이 맞춰서 재야 모둠끼리 그래프를 비교할 수 있어요.',
    '주스 병을 뜨겁게 두면 뚜껑이 뻑뻑해지던데 그것도 열팽창인가 싶어서 적어 봄.',
    '고체는 구슬이 붙어 있고 기체는 떨어져 있게 만들면 됨.',
    '온도가 안 내려가길래 온도계가 망한 줄 알았는데 다른 조도 비슷했음.',
  ]);
  const w1 = [
    '‘물이 어는 동안의 온도 그래프에서 규칙 찾기’ 활동에서 물이 어는 동안 온도를 재다가 어느 순간부터 온도가 더 내려가지 않고 그대로 머물자 온도계가 고장 난 줄 여겨 다른 조의 결과를 살펴봄.',
    '다른 조의 측정값에서도 온도가 내려가지 않는 구간이 비슷하게 나타난 것을 확인해 온도계 고장 때문이 아님을 알아내며, 의심이 든 결과를 다른 조와 비교하여 확인해 보는 눈을 지님.',
    '‘따뜻한 물과 찬물의 온도 변화를 그래프로 그리기’ 활동에서 모둠끼리 그래프를 비교할 수 있도록 온도를 재는 시간을 똑같이 맞추며, 비교가 되려면 무엇이 같아야 하는지 따져 보는 감각을 드러냄.',
    '‘생물 카드를 기준을 세워 다섯 계로 분류하기’ 활동에서 버섯이 식물이 아니라 균계에 속한다는 것을 알아내며, 겉모습의 선입견을 분류하며 바로잡는 힘을 키움.',
    '‘구슬로 고체, 액체, 기체의 입자 모형 만들기’ 활동에서 고체는 구슬을 붙여 놓아 입자가 붙어 있는 모습을, 기체는 구슬을 떨어뜨려 놓아 입자가 떨어져 있는 상태를 나타냄.',
    '입자가 붙어 있는지 떨어져 있는지로 고체와 기체의 상태를 구별해 표현하며, 입자 사이의 거리 차이를 모형으로 드러내는 방식을 택함.',
  ];
  const merged1 = '‘구슬로 고체, 액체, 기체의 입자 모형 만들기’ 활동에서 고체는 구슬을 붙이고 기체는 구슬을 떨어뜨려, 입자 사이의 거리 차이를 모형으로 드러내는 방식을 택함.';
  const mat1 = mat([[14, '다른 조도 비슷해 온도계 탓이 아님을 앎'], [8, '시간을 똑같이 맞춰 잼'], [6, '버섯이 균계임을 배움'], [12, '고체는 구슬을 붙이고 기체는 떨어뜨림']]);

  it('2. 매우 짧은 등급 판정: 공용 input은 매우 짧음, midIn은 중간(하한 보호 시험의 전제)', () => {
    expect(materialTier(input)).toBe('veryThin');
    expect(materialTier(midIn)).toBe('medium');
  });

  it('1. 묶음 안 문장끼리 되풀이를 봄: 실제 5·6번은 참, 되풀이가 아닌 이웃은 거짓', () => {
    expect(echoWithin([w1[4]!, w1[5]!])).toBe(true);
    expect(echoWithin([w1[2]!, w1[3]!])).toBe(false);
    expect(echoWithin([w1[4]!])).toBe(false);
    // 묶음 밖 이웃만 보는 neighborEcho로는 5·6번 합침을 가리지 못함(273a 전 경로)
    expect(neighborEcho(`${w1[4]} ${w1[5]}`, w1, [5, 6])).toBe(false);
  });

  it('1. 중간 등급 글에서 되풀이하는 두 문장을 합치는 고침은 하한 밑이 되어도 받음(가상 번호 1)', async () => {
    expect(materialTier(m1)).toBe('medium');
    const read = { whole: '', parts: [keep(1), keep(2), keep(3), keep(4), rw([5, 6], merged1)] };
    const out = await runStaged(runner({ material: mat1, write: W(w1), read }).run, m1);
    expect(out.sentences).toContain(merged1);
    expect(out.sentences).not.toContain(w1[5]);
    expect(out.blocked?.some((b) => b.stage === 'read')).toBeFalsy();
  });

  it('1·280d. 되풀이가 아닌 두 문장을 합쳐 줄이는 고침도 하한 보호 없이 받음(가상 번호 1의 3·4번)', async () => {
    const shortened = '모둠끼리 그래프를 비교하도록 온도를 재는 시간을 맞추고 버섯이 균계에 속함을 알아냄.';
    const read = { whole: '', parts: [keep(1), keep(2), rw([3, 4], shortened), keep(5), keep(6)] };
    const out = await runStaged(runner({ material: mat1, write: W(w1), read }).run, m1);
    expect(out.sentences).toContain(shortened);
    expect(out.blocked?.some((b) => b.stage === 'read' && b.after === shortened)).toBeFalsy();
  });

  it('1. 합친 글에 지어내기 깃발이 늘면 예외를 주지 않음', async () => {
    const worse = '구슬로 고체와 기체의 입자 모형을 만들며 흥미를 느끼고 구슬을 붙이고 떨어뜨림.';
    expect(unsupportedEmotionFlags(worse, m1).length).toBeGreaterThan(0);
    const read = { whole: '', parts: [keep(1), keep(2), keep(3), keep(4), rw([5, 6], worse)] };
    const out = await runStaged(runner({ material: mat1, write: W(w1), read }).run, m1);
    expect(out.sentences).not.toContain(worse);
  });

  // 가상 번호 2(272 과학 10115 유형): 1·2번이 버스 손잡이 예를 뺀 일을 되풀이
  const m2 = sci([
    '입안 세포가 겹치면 뭐가 하나인지 모르겠었어요. 얇게 펴니까 동그란 게 몇 개 보였음.',
    '분류 기준을 종이에 먼저 쓰고 카드를 옮겨야 덜 싸웠어요.',
    '온도는 느낌으로 말하지 말고 온도계 숫자로 적어야 한다고 배움.',
    '더운 날 버스 손잡이가 말랑했던 건 열팽창이 아니라고 친구가 말해서 예로 안 넣음. 온도계 속 액체를 예로 찾았어요.',
    '상자 세 개로 만들니까 고체 액체 기체 차이가 바로 보였음.',
    '0도에서 그래프가 멈춰서 시계가 멈춘 줄 알았는데 정상인 거였음.',
  ]);
  const w2 = [
    '더운 날 버스 손잡이가 말랑했던 일을 생활 속에서 열팽창이 쓰인 예로 떠올렸다가 친구가 열팽창이 아니라고 말하자 그 일을 예에서 빼며, 다른 사람의 지적을 받아들여 맞지 않는 예를 가려내는 열린 자세를 보임.',
    '친구의 말을 듣고 버스 손잡이 대신 생활 속에서 다시 예를 찾아 온도에 따라 부피가 달라지는 온도계 속 액체를 비열과 열팽창이 쓰인 예로 골라냄.',
    '물이 어는 동안의 온도 그래프를 살피다 시간이 흘러도 0도에서 그래프가 더 내려가지 않고 멈추자 처음에는 시계가 멈춘 줄 여겼으나, 처음 짐작을 내려놓고 그래프의 멈춤을 정상으로 새로 읽어 내는 눈을 지님.',
    '생물 카드를 다섯 계로 나누는 모둠 활동에서 모둠이 덜 다투도록 기준을 먼저 글로 세워 모둠의 분류를 순조롭게 하는 방식을 택하고, 그렇게 정한 기준에 따라 카드를 옮김.',
    '양파 표피와 입안 상피세포를 현미경으로 관찰하면서 입안 세포가 서로 겹쳐 있으면 어느 것이 하나의 세포인지 가려내기 어렵다는 것을 알아차림.',
    '입안 세포를 얇게 펴서 현미경으로 다시 들여다보고 동그란 것 몇 개를 찾아내며, 겹쳐 보이는 문제를 시료를 고쳐 풀며 대상을 가려 보는 감각을 드러냄.',
  ];
  const merged2 = '더운 날 버스 손잡이가 말랑했던 일을 생활 속 열팽창의 예로 떠올렸다가 친구가 열팽창이 아니라고 하자 그 일을 빼고 온도계 속 액체를 예로 다시 골라내며, 맞지 않는 예를 가려내는 열린 자세를 보임.';
  const mat2 = mat([[10, '버스 손잡이를 예에서 빼고 온도계 속 액체를 찾음'], [14, '0도에서 멈춘 그래프가 정상임을 앎'], [6, '기준을 종이에 먼저 씀'], [4, '입안 세포를 얇게 펴서 다시 봄']]);

  it('1. 1·2번 합침도 묶음 안 되풀이로 받음(가상 번호 2)', async () => {
    expect(materialTier(m2)).toBe('medium');
    expect(echoWithin([w2[0]!, w2[1]!])).toBe(true);
    const read = { whole: '', parts: [rw([1, 2], merged2), keep(3), keep(4), keep(5), keep(6)] };
    const out = await runStaged(runner({ material: mat2, write: W(w2), read }).run, m2);
    expect(out.sentences[0]).toBe(merged2);
    expect(out.sentences).not.toContain(w2[1]);
    expect(out.blocked?.some((b) => b.stage === 'read')).toBeFalsy();
  });

  // 매우 짧은 학생(가상 번호 3~5): 272 과학 10103·10112·10116의 실제 문장
  const thin: [string, string[], string[], [number, string][]][] = [
    ['3', ['', '버섯은 식물 아님', '', '잘 모르겠음', '구슬이 굴러다님', ''],
      ['생물 카드를 다섯 계로 나누는 과정에서 버섯이 속할 계를 따져 식물이 아니라고 가려내며, 겉모습이 비슷해 보여도 한 무리로 묶지 않고 구분하는 눈을 지님.', '구슬로 고체, 액체, 기체의 입자 모형을 만들면서 구슬이 굴러다니는 움직임을 살펴봄.'],
      [[6, '버섯은 식물이 아니라고 판단함'], [12, '구슬이 굴러다님']]],
    ['4', ['입안이 간지러웠음', '', '', '잘 모르겠음', '', '0도에서 멈춤'],
      ['물이 어는 동안에는 온도가 0도로 유지된다는 규칙을 찾아 정리하며, 그래프에서 온도 변화가 멈추는 구간을 짚어 내는 눈을 지님.', '양파 표피와 입안 상피세포를 현미경으로 관찰하고, 입안 상피세포를 관찰할 때 입안이 간지러웠던 경험을 기록함.'],
      [[14, '0도에서 멈춤을 알아냄'], [4, '입안이 간지러웠음']]],
    ['5', ['', '다섯개로 나눔', '물 식는거 그림', '잘 모르겠음', '', '얼음 온도 그대로'],
      ['물이 어는 동안의 온도 그래프를 살펴 얼음 온도가 그대로인 것을 찾아내며 그래프에서 변하지 않는 값을 짚어 내는 눈을 지님.', '생물 카드를 기준을 세워 다섯 계로 분류하는 활동에서 카드를 다섯 묶음으로 나눔.'],
      [[14, '얼음 온도가 그대로인 것을 발견함'], [6, '카드를 다섯 묶음으로 나눔']]],
  ];
  for (const [no, own, ws, whats] of thin) {
    it(`2·280d. 매우 짧은 글에서도 읽기가 뺀 문장은 하한 보호 없이 빠지고 회복을 부름(가상 번호 ${no})`, async () => {
      const st = sci(own);
      expect(materialTier(st)).toBe('veryThin');
      expect(hasOwnFact(ws[1]!, st)).toBe(true);
      const { run, calls } = runner({ material: mat(whats), write: W(ws), read: { whole: '', parts: [keep(1), drop(2)] } });
      const out = await runStaged(run, st);
      expect(out.sentences[0]).toBe(ws[0]);
      expect(out.blocked?.some((b) => b.stage === 'read')).toBeFalsy();
      expect(calls.some((c) => c.name === 'recover')).toBe(true); // 280b: 매우 짧은 답도 안 쓴 직접 답이 있으면 회복을 부름
    });
  }

  it('2·280d. 매우 짧은 글이라도 줄이는 문체 고침을 하한 보호 없이 받음', async () => {
    const st = sci(thin[0]![1]);
    const ws = thin[0]![2];
    const out = await runStaged(runner({ material: mat(thin[0]![3]), write: W(ws), read: { whole: '', parts: [rw([1], '버섯이 식물이 아니라고 가려내는 눈을 지님.'), keep(2)] } }).run, st);
    expect(out.sentences[0]).toBe('버섯이 식물이 아니라고 가려내는 눈을 지님.');
    expect(out.blocked?.some((b) => b.stage === 'read')).toBeFalsy();
  });

  // 가상 번호 6(272 과학 10110 유형): 직접 쓴 답은 「재밌었음」 하나
  const m6 = sci(['재밌었음', '', '', '', '', '']);
  const w6 = '양파 표피와 입안 상피세포를 현미경으로 관찰하는 활동에서 현미경으로 세포를 들여다보는 일을 재미있게 여김.';
  const f6 = '양파 표피와 입안 상피세포를 현미경으로 관찰하는 활동에서 현미경으로 세포를 들여다보며 관찰함.';
  const mat6 = mat([[4, '양파 표피와 입안 상피세포를 현미경으로 관찰함']]);

  it('3·280. 사실 확인이 고친 활동 제목 문장은 남기고, 문장 전체에 근거가 없다고 보면 비우고 보충 안내를 냄(가상 번호 6)', async () => {
    expect(materialTier(m6)).toBe('veryThin');
    expect(titleOnly(f6, m6)).toBe(true);
    const issue = { no: 1, kind: 'not_in_response', quote: '현미경으로 세포를 들여다보는 일을 재미있게 여김', reason: '응답에 없음', clause: '', fixed: f6 };
    const keptOut = await runStaged(runner({ material: mat6, write: W([w6]), read: { whole: '', parts: [keep(1)] }, verify: { issues: [issue] } }).run, m6);
    expect(keptOut.sentences).toEqual([f6]);
    const whole = { ...issue, quote: w6, fixed: '' };
    const { run, calls } = runner({ material: mat6, write: W([w6]), read: { whole: '', parts: [keep(1)] }, verify: { issues: [whole] } });
    const out = await runStaged(run, m6);
    expect(out.enough).toBe(false);
    expect(out.sentences).toEqual([]);
    // 280b: 글이 비면 한 번 다시 쓰고, 그래도 비면 과정(빠진 수·이유, 다시 썼다는 것)을 알림
    expect(out.insufficientReason.startsWith(EMPTY_DRAFT_NOTE)).toBe(true);
    expect(out.insufficientReason).toContain('한 번 다시 썼지만');
    expect(out.insufficientReason).toContain('응답에 없음');
    expect(calls.filter((c) => c.name === 'write')).toHaveLength(2);
    expect((calls.filter((c) => c.name === 'write')[1]!.input as WriteInput).base.instructions?.at(-1)).toContain('근거가 없다고 보여 빠졌습니다');
    expect(out.changes.at(-1)).toMatchObject({ stage: 'verify', kind: 'ungrounded', before: w6, after: '' });
    expect(out.materialTier).toBe('veryThin');
    // 280b: 매우 짧은 답도 회복을 부를 수 있음(이 시험의 회복은 보탤 문장을 내지 않음)
    // 다시 쓴 글이 사실 확인을 통과하면 그 글을 씀
    const own = '양파 표피와 입안 상피세포를 현미경으로 관찰하는 활동을 재밌었다고 돌아봄.';
    let writes = 0;
    let verifies = 0;
    const base = runner({ material: mat6, read: { whole: '', parts: [keep(1)] } });
    const again = await runStaged(async (task, i, wgt) => {
      if (task.name === 'write') return (writes++ ? W([own]) : W([w6])) as never;
      if (task.name === 'verify') return (verifies++ ? { issues: [] } : { issues: [whole] }) as never;
      return base.run(task, i, wgt);
    }, m6);
    expect(again.enough).toBe(true);
    expect(again.sentences).toEqual([own]);
  });

  it('3. 학생 답이 든 마지막 한 문장은 그대로 둠', async () => {
    const own = '양파 표피와 입안 상피세포를 현미경으로 관찰하는 활동을 재밌었다고 돌아봄.';
    expect(hasOwnFact(own, m6)).toBe(true);
    const out = await runStaged(runner({ material: mat6, write: W([own]), read: { whole: '', parts: [keep(1)] } }).run, m6);
    expect(out.enough).toBe(true);
    expect(out.sentences).toEqual([own]);
  });
});

describe('276a: 글감 단계(활동 꼬리표, 빈 장면, 잘린 이름, 문항 제목 옮김, 판단 맺음)', () => {
  it('#1 활동 이름 뒤에 목록 꼬리표를 붙여 내면 목록 이름으로 되돌리고, 목록에 없는 이름은 지금처럼 거절', () => {
    const acts: StagedInput = { ...input, classActivities: ['모둠 실험'] };
    const raw: MaterialOutput = { ...material, scenes: [{ ...material.scenes[0]!, activity: '모둠 실험 (2, 3번 문항. 답: 모래와 진흙에 물을 부음)' }, { ...material.scenes[1]!, activity: '「모둠 실험」: 4번 문항' }] };
    const cleaned = materialTask.clean!(raw);
    expect(cleaned.scenes.map((s) => s.activity)).toEqual(['모둠 실험', '모둠 실험']);
    expect(materialTask.check!(cleaned, acts).filter((p) => p.includes('활동 목록에 없는'))).toEqual([]);
    const other = materialTask.clean!({ ...material, scenes: [{ ...material.scenes[0]!, activity: '현장 견학 (2번 문항)' }] });
    expect(materialTask.check!(other, acts).some((p) => p.includes('활동 목록에 없는 활동 「현장 견학」'))).toBe(true);
    // 목록 줄은 이름을 「」로 감싸고 꼬리표는 뒤에 따로 둠
    expect(materialTask.build(acts).user).toMatch(/- 「모둠 실험」: /);
  });

  it('#2 다시 받은 글감이 비었으면 앞에서 받은 장면 있는 글감을 씀(10108·10117 유형)', async () => {
    const replies = [{ v: [1] }, { v: [] as number[] }];
    let n = 0;
    const p: Provider = { id: 'anthropic', model: 'fake', async generateJSON<T>() { return { data: replies[n++] as T, usage: emptyUsage(), model: 'fake' }; } };
    const task = {
      name: 't', retryOnCheck: 1, build: () => ({ system: '', user: 'u', schema: {}, effort: 'low' as const, maxTokens: 10 }),
      softCheck: (o: { v: number[] }) => ({ fix: o.v.length ? ['판단을 고칠 것'] : [], note: [] }),
      isEmpty: (o: { v: number[] }) => !o.v.length,
    };
    const out = await runTask(p, task as never, {});
    expect(n).toBe(2);
    expect(out.data).toEqual({ v: [1] });
    expect(out.warnings).toContain('판단을 고칠 것');
  });

  it('#2 답이 넉넉한 학생이 빈 장면을 내면 한 번 다시 받고, 매우 짧은 답은 지금처럼 답으로 되메움', () => {
    const none: MaterialOutput = { ...material, scenes: [] };
    expect(materialTier(midIn)).toBe('medium');
    expect(materialTask.softCheck!(none, midIn).fix.some((f) => f.includes('scenes가 비어 있음'))).toBe(true);
    expect(materialTier(input)).toBe('veryThin');
    expect(materialTask.softCheck!(none, input).fix).toEqual([]);
    expect(materialTask.isEmpty!(none)).toBe(true);
    expect(materialTask.isEmpty!(material)).toBe(false);
    expect(materialTask.build(midIn).system).toContain('장면은 낸다');
  });

  it('#2 되메움 장면은 장면 수에 맞춰 이웃한 답을 모으고, 넉넉한 학생의 뒤쪽 답을 버리지 않음', () => {
    const qs = Array.from({ length: 7 }, (_, i) => ({ no: i + 4, text: `탐구 ${i + 1}에서 해 본 것` }));
    const rich: StagedInput = { ...input, questions: qs, student: { label: '학생 A', answers: qs.map((q, i) => ({ no: q.no, text: `가상 실험 ${i + 1}에서 물의 온도를 ${i + 2}번 바꾸어 재 보았다` })) } };
    const got = fallbackScenes(rich, groundsOf(rich), sceneLimit(rich.targetBytes));
    expect(got.length).toBeLessThanOrEqual(sceneLimit(rich.targetBytes));
    expect(got.flatMap((s) => s.questionNos)).toEqual(qs.map((q) => q.no));
    expect(got.flatMap((s) => s.steps.map((x) => x.what))).toHaveLength(7);
    // 이름은 잘린 문항 제목이 아니라 문항 번호
    expect(got[0]!.topic).toMatch(/^4, 5번 문항의 답$/);
    // 장면 수 제한 없이 부르면 지금처럼 답마다 한 장면
    expect(fallbackScenes(rich, groundsOf(rich))).toHaveLength(7);
  });

  it('#3 수업 맥락 이름이 목적어 없이 이음말로 시작하지 않고, 반 전체가 옮겨 쓸 긴 이름으로 돌아가지도 않음', () => {
    const cut = shortContextLabel('생물의 특징을 살펴 공통점을 기준으로 세워 다섯 계로 분류하기 활동에서 배운 점과 느낀 점을 써 주세요.');
    expect(cut).not.toMatch(/^세워 /);
    expect(cut).toContain('다섯 계로 분류하기');
    const longs = [
      '두 가지 식물의 잎을 따서 기공의 수를 세고 환경에 따라 달라지는 원인을 추론하기',
      '가상의 마을 지도를 보고 하천의 흐름을 따라 퇴적 지형이 생기는 위치를 표시하기',
      '자석 두 개와 쇠구슬을 이용하여 자기력선의 모양을 종이에 그리고 비교하기',
    ];
    for (const raw of longs) {
      const got = shortContextLabel(raw);
      expect([...got].length).toBeLessThanOrEqual(22);
      expect(got).not.toBe(raw);
      expect(got).not.toMatch(/^[가-힣]*(?:워|어|아|여|고|며) /);
    }
  });

  it('#4 역량·판단이 빈 장면도 문항 제목을 한 일로 옮기면 다시 받고, 남으면 코드가 그 줄만 뺌(과학 10120 유형)', () => {
    const cellIn: StagedInput = { ...input, classActivities: [], questions: [{ no: 1, text: '세포의 구조를 현미경으로 관찰하고 그림으로 기록하기' }], student: { label: '학생 A', answers: [{ no: 1, text: '양파 껍질에서 벽처럼 생긴 칸이 줄지어 보였다' }] } };
    const scene = { topic: '세포', steps: [{ kind: '한 일' as const, what: '세포의 구조를 현미경으로 관찰하고 그림으로 기록함' }, { kind: '한 일' as const, what: '양파 껍질에서 벽처럼 생긴 칸이 줄지어 있는 것을 찾음' }], questionNos: [1], competency: '', judgment: '', activity: '' };
    const fix = materialTask.softCheck!({ ...material, scenes: [scene] }, cellIn).fix;
    expect(fix.some((f) => f.includes('문항의 활동 이름을 학생이 한 일로 옮긴 것'))).toBe(true);
    expect(dropChosenEchoes([scene], cellIn).map((s) => s.steps.map((x) => x.what))).toEqual([['양파 껍질에서 벽처럼 생긴 칸이 줄지어 있는 것을 찾음']]);
  });

  it('#4 한 줄에 보기 문구와 직접 쓴 짧은 답이 섞이면 보기 문구 마디만 뗌(국어 10120 유형)', () => {
    const koIn: StagedInput = {
      ...input, classActivities: [],
      questions: [{ no: 1, text: '활동에서 한 것', choice: true }, { no: 2, text: '요약하기에서 겪은 일' }],
      student: { label: '학생 A', answers: [{ no: 1, text: '중요하다고 생각한 내용 고르기' }, { no: 2, text: '요약을 세 번이나 다시 해서 귀찮았다' }] },
    };
    const scene = { topic: '요약', steps: [{ kind: '한 일' as const, what: '중요하다고 생각한 내용을 고르고 요약이 귀찮았음을 적음' }], questionNos: [1, 2], competency: '', judgment: '', activity: '' };
    expect(dropChosenEchoes([scene], koIn)[0]!.steps.map((x) => x.what)).toEqual(['요약이 귀찮았음을 적음']);
    // 직접 쓴 답만 있는 줄은 그대로
    const own = { ...scene, steps: [{ kind: '한 일' as const, what: '요약을 세 번 다시 함' }] };
    expect(dropChosenEchoes([own], koIn)[0]!.steps[0]!.what).toBe('요약을 세 번 다시 함');
  });

  it('#5 판단을 명사로만 끝내라고 하지 않고, 쓰기는 판단 명사에 빈 서술어를 붙여 맺지 않게 함(금지어는 늘리지 않음)', () => {
    const sys = materialTask.build(midIn).system;
    expect(sys).not.toContain('명사로 끝남');
    expect(sys).toContain('동사로 맺는다');
    const w = writeTask.build({ base: midIn, scenes: material.scenes }).system;
    expect(w).not.toContain('「판단」 구절을 그대로 넣고');
    expect(w).toContain('문장 속에 녹여 넣고');
    expect(w).toContain('동사로 풀어 맺는다');
  });
});

describe('276b 쓰기·읽기·회복 지어내기 막기', () => {
  const mkProvider = (responses: unknown[]): Provider => {
    let idx = 0;
    return {
      id: 'fake',
      model: 'fake',
      generateJSON: async () => ({
        data: responses[Math.min(idx++, responses.length - 1)] as never,
        usage: emptyUsage(),
        model: 'fake',
      }),
    } as unknown as Provider;
  };
  const rwPart = (nos: number[], rewrite: string, snag = '고침') => ({ nos, snag, verdict: 'rewrite' as const, rewrite });
  const dropPart = (n: number, snag = '뺌') => ({ nos: [n], snag, verdict: 'drop' as const, rewrite: '' });

  it('1·280. writeTask가 활동 이름 누락으로 다시 받은 글은 새 낱말이 늘어도 낱말로 거절하지 않음(지어내기는 사실 확인이 뜻으로 봄)', async () => {
    const base: StagedInput = {
      ...input,
      classActivities: ['발표'],
      questions: [{ no: 1, text: '실험' }],
      student: { label: '학생 A', answers: [{ no: 1, text: '종이 다리의 접는 모양을 바꾸어 버팀을 쟀다' }] },
    };
    const wi: WriteInput = {
      base,
      scenes: [{
        topic: '종이 다리',
        steps: [{ kind: '한 일', what: '접는 모양을 바꾸어 버팀을 잼' }],
        questionNos: [1],
        competency: '탐구',
        judgment: '',
        activity: '발표',
      }],
    };
    const first: WriteOutput = {
      parts: [{ scene: 1, text: '종이 다리의 접는 모양을 바꾸어 버팀을 쟀다고 답함.', judgment: '' }],
    };
    const badRetry: WriteOutput = {
      parts: [{ scene: 1, text: '스스로 세운 기준에 따라 종이 다리의 접는 모양을 바꾸어 버팀을 발표함.', judgment: '' }],
    };
    const goodRetry: WriteOutput = {
      parts: [{ scene: 1, text: '종이 다리의 접는 모양을 바꾸어 버팀을 발표함.', judgment: '' }],
    };

    const reworded = await runTask(mkProvider([first, badRetry]), writeTask, wi);
    expect(reworded.data.parts[0]!.text).toBe(badRetry.parts[0]!.text);

    const acceptedRetry = await runTask(mkProvider([first, goodRetry]), writeTask, wi);
    expect(acceptedRetry.data.parts[0]!.text).toBe(goodRetry.parts[0]!.text);
  });

  it('2·280. 읽기 rewrite가 새 낱말로 바꿔 써도 낱말로 거절하지 않고, 사실 확인이 근거 없다고 본 문장만 뺌', async () => {
    const st: StagedInput = {
      ...input,
      classActivities: [],
      questions: [{ no: 1, text: '실험' }],
      student: { label: '학생 A', answers: [{ no: 1, text: '0도에서 멈춤' }] },
    };
    const w0 = '물이 어는 동안 0도에서 멈춤.';
    const inflated = '물이 어는 동안 0도에서 멈춤을 분석하여 일정하게 유지되는 구간을 정리함.';

    const mat0: MaterialOutput = {
      status: 'ok',
      insufficientReason: '',
      scenes: [{ topic: '어는점', steps: [{ kind: '한 일', what: '0도에서 멈춤' }], questionNos: [1], competency: '탐구', judgment: '', activity: '' }],
      competencies: [{ name: '탐구', reason: '관찰', questionNos: [1] }],
    };
    const out = await runStaged(
      runner({ material: mat0, write: W([w0]), read: { whole: '', parts: [rwPart([1], inflated)] } }).run,
      st,
    );
    expect(out.sentences).toEqual([inflated]);
    expect(out.changes).toEqual([expect.objectContaining({ stage: 'read', kind: 'rewrite', after: inflated })]);
    // 사실 확인이 문장 전체에 근거가 없다고 보면(not_in_response, fixed 빈칸) 그 문장만 뺌
    const w1 = '0도에서 멈춘 이유를 열의 흐름으로 설명한 보고서를 제출함.';
    const out2 = await runStaged(
      runner({
        material: mat0,
        write: W([w0, w1]),
        read: { whole: '', parts: [keep(1), keep(2)] },
        verify: { issues: [{ no: 2, kind: 'not_in_response', quote: w1, reason: '응답 어디에도 보고서를 낸 일이 없음', clause: '', fixed: '' }] },
      }).run,
      st,
    );
    expect(out2.sentences).toEqual([w0]);
    expect(out2.changes).toEqual([expect.objectContaining({ stage: 'verify', kind: 'ungrounded', before: w1, after: '' })]);
  });

  it('2·280. 매우 짧은 글에서 학생 답 낱말이 없다는 것만으로는 읽기 삭제를 하한 없이 받지 않음', async () => {
    const st: StagedInput = {
      ...input,
      classActivities: [],
      questions: [{ no: 1, text: '관찰' }],
      student: { label: '학생 A', answers: [{ no: 1, text: '0도에서 멈춤' }] },
    };
    expect(materialTier(st)).toBe('veryThin');
    const keepLine = '0도에서 멈춤을 기록함.';
    const noFactLine = '수업 내용을 성실하게 정리함.';
    expect(hasOwnFact(noFactLine, st)).toBe(false);
    const mat0: MaterialOutput = {
      status: 'ok',
      insufficientReason: '',
      scenes: [{ topic: '어는점', steps: [{ kind: '한 일', what: '0도에서 멈춤' }], questionNos: [1], competency: '탐구', judgment: '', activity: '' }],
      competencies: [{ name: '탐구', reason: '관찰', questionNos: [1] }],
    };
    const outNoFact = await runStaged(
      runner({ material: mat0, write: W([keepLine, noFactLine]), read: { whole: '', parts: [keep(1), dropPart(2)] } }).run,
      st,
    );
    // 280d: 하한 보호를 거두어 읽기 삭제를 받음
    expect(outNoFact.sentences).toEqual([keepLine]);
    expect(outNoFact.blocked?.some((b) => b.stage === 'read')).toBeFalsy();
  });

  it('3. surveyWordingFlags가 「밝히면서도」를 잡고 recoverFixedAllowed는 낱말 부분집합을 보지 않음(280)', () => {
    expect(surveyWordingFlags('처음에는 어려웠다고 밝히면서도 끝까지 해냄.')).toHaveLength(1);
    expect(surveyWordingFlags('온도가 0도에서 멈춘 원인을 밝혀 냄.')).toEqual([]);

    const neverBad = () => false;
    const alwaysBad = () => true;
    const orig = '모둠 카드의 설명을 보고 흥미를 느끼며 확인함.';
    const used = '모둠 카드의 설명을 확인했다';
    const studentAnswers = [used, '둘째 활동에서는 자갈을 2번 섞어 보았다'];
    const iss = [{ no: 1, kind: 'not_in_response' as const, quote: '흥미를 느끼며', reason: '응답에 없음', clause: '', fixed: '모둠 카드의 설명을 확인함.' }];

    // 280: 낱말·숫자·한 글자 부분집합 검사는 없앰. badRecover 통과 · 지적 인용 제거 · 고친 문장 하나만 봄
    expect(recoverFixedAllowed(orig, iss, neverBad)).toBe('모둠 카드의 설명을 확인함.');
    expect(recoverFixedAllowed(orig, iss, alwaysBad)).toBeNull();
    expect(recoverFixedAllowed(orig, [{ ...iss[0]!, fixed: '모둠 카드의 설명에서 흥미를 느끼며 확인함.' }], neverBad)).toBeNull();
    expect(recoverFixedAllowed(orig, [{ ...iss[0]!, fixed: '모둠 카드의 설명을 꼼꼼히 살펴 확인함.' }], neverBad)).toBe('모둠 카드의 설명을 꼼꼼히 살펴 확인함.');
    expect(recoverFixedAllowed(orig, [iss[0]!, { ...iss[0]!, quote: '보고', fixed: '다른 문장.' }], neverBad)).toBeNull();
    void used; void studentAnswers;
  });

  it('3. 회복 문장의 「설문에 답한 말투임」 힌트는 verify에서 rule로 넘어가 not_in_response로 버려지지 않음', async () => {
    const hintsSeen: string[] = [];
    const st: StagedInput = {
      ...input,
      classActivities: [],
      questions: [
        { no: 1, text: '실험 1' },
        { no: 2, text: '실험 2' },
      ],
      student: {
        label: '학생 A',
        answers: [
          { no: 1, text: '모래와 진흙에 물을 부어 빠지는 시간을 쟀고 알갱이 크기가 다르면 물 빠지는 속도도 달라짐을 반복 측정해 정리했다. '.repeat(3).trim() },
          { no: 2, text: '자갈을 섞어 다시 재니 처음보다 더 빨라졌다고 했다.' },
        ],
      },
    };
    const mat0: MaterialOutput = {
      status: 'ok',
      insufficientReason: '',
      scenes: [{ topic: '물 빠짐', steps: [{ kind: '한 일', what: '모래와 진흙에 물을 부어 시간을 잼' }], questionNos: [1], competency: '탐구', judgment: '', activity: '' }],
      competencies: [{ name: '탐구', reason: '관찰', questionNos: [1] }],
    };
    const run: StageRunner = async (task, inp) => {
      if (task.name === 'material') return mat0 as never;
      if (task.name === 'write') return W(['모래와 진흙에 물을 부어 빠지는 시간을 측정하고 알갱이 크기에 따른 차이를 정리함.']) as never;
      if (task.name === 'read') return { whole: '', parts: [keep(1)] } as never;
      if (task.name === 'recover') return { additions: [{ text: '자갈을 섞어 다시 재니 처음보다 더 빨라졌다고 밝히며 기록함.', used: '자갈을 섞어 다시 재니 처음보다 더 빨라졌다고 했다.' }] } as never;
      if (task.name === 'verify') {
        hintsSeen.push(...(inp as { hints: string[] }).hints);
        return { issues: [] } as never;
      }
      throw new Error(`unexpected task ${task.name}`);
    };
    await runStaged(run, st);
    const ruleHint = hintsSeen.find((h) => h.includes('설문에 답한 말투임'));
    expect(ruleHint).toBeDefined();
    expect(ruleHint).toContain('(rule)');
    expect(ruleHint).not.toContain('(not_in_response)');
  });
});

describe('280b: 나이스 한도를 넘는 초안이 나오지 않음(과학 10113 유형)', () => {
  const nb = (s: string): number => [...s].reduce((n, c) => n + (c.codePointAt(0)! < 128 ? 1 : 3), 0);
  const max = nb(`${S1} ${S3}`);
  const tight: StagedInput = { ...input, targetBytes: max, maxBytes: max };
  const longer = S3.replace('정리함.', '표로 다시 정리함.');

  it('읽기 문체 고침이 글을 한도 위로 늘리면 받지 않음', async () => {
    const out = await runStaged(runner({ write: W([S1, S3]), read: { whole: '', parts: [keep(1), { nos: [2], snag: '고침', verdict: 'rewrite', rewrite: longer }] } }).run, tight);
    expect(out.sentences).toEqual([S1, S3]);
    expect(out.blocked?.some((b) => b.stage === 'read' && b.reason.includes('한도'))).toBe(true);
  });

  it('사실 확인이 낸 고친 문장도 한도 위로 늘리면 받지 않고 선생님이 보게 남김', async () => {
    const out = await runStaged(runner({
      write: W([S1, S3]),
      read: { whole: '', parts: [keep(1), keep(2)] },
      verify: { issues: [{ no: 2, kind: 'rule', quote: '매우', reason: '군말', clause: '선생님 기준', fixed: longer }] },
    }).run, tight);
    expect(out.sentences).toEqual([S1, S3]);
    expect(out.blocked?.some((b) => b.stage === 'verify' && b.reason.includes('한도'))).toBe(true);
    expect(out.open.some((x) => x.no === 2)).toBe(true);
  });

  it('어떤 길로든 한도를 넘으면 마지막에 뒤 문장부터 빼서 한도 안으로 맞춤', async () => {
    const out = await runStaged(runner({ write: W([S1, S3, S2]), read: { whole: '', parts: [keep(1), keep(2), keep(3)] } }).run, tight);
    expect(nb(out.sentences.join(' '))).toBeLessThanOrEqual(max);
    expect(out.changes).toContainEqual(expect.objectContaining({ stage: 'tidy', kind: 'cap', after: '' }));
  });
});

describe('280c: 짧고 무성의한 답(글감 substance·읽기 hollow)', () => {
  type Sc = MaterialOutput['scenes'][number];
  const sc = (over: Partial<Sc>): Sc => ({ topic: '물 빠짐', steps: [{ kind: '한 일', what: '모래와 진흙에 물을 부어 시간을 잼' }], questionNos: [2], competency: '탐구', judgment: '', activity: '', ...over });
  const matOf = (scenes: Sc[]): MaterialOutput => ({ ...material, scenes });
  const emptyScene = sc({ topic: '자갈', steps: [{ kind: '한 일', what: '다리가 아팠음' }], questionNos: [4], competency: '', substance: '없음', substanceReason: '활동과 상관없는 몸의 느낌' });

  it('글감 지시가 장면마다 쓸 만한지를 뜻으로 판정하게 하고, 고른 칸 이름뿐이면 없음, 짧은 감정은 빈약으로 둠(길이 기준 없음)', () => {
    const b = materialTask.build(input);
    expect(b.system).toContain('substance');
    expect(b.system).toContain('글자 수나 낱말 수로 정하지 않는다');
    expect(b.system).toContain('고른 칸 이름뿐인 것');
    expect(b.system).toMatch(/짧은 감정이나 평가뿐이면 빈약/);
    expect(b.system).toContain('「핵심어에 동그라미 치고 묶음」');
    expect(b.system).not.toContain('고른 답으로 장면을 만들되');
    expect(b.system).toContain('직접 쓴 답마다 빠짐없이 장면에 넣고');
    expect(JSON.stringify(b.schema)).toContain('substance');
    expect(isEmptyScene({ substance: '없음' })).toBe(true);
    expect(isEmptyScene({ substance: '빈약' })).toBe(false);
    expect(isEmptyScene({})).toBe(false);
    // 모르는 값은 있음으로 되돌림
    const cleaned = materialTask.clean!(matOf([sc({ substance: '모름' as never })]));
    expect(cleaned.scenes[0]!.substance).toBe('있음');
  });

  it('「없음」 장면은 쓰지 않고, 그 문항의 직접 답은 하한 회복 재료에서도 뺌', async () => {
    const { run, calls } = runner({ material: matOf([sc({ substance: '있음' }), emptyScene]), write: W([S1]), read: { whole: '', parts: [keep(1)] } });
    const out = await runStaged(run, input);
    expect(out.enough).toBe(true);
    const w = calls.find((c) => c.name === 'write')!.input as WriteInput;
    expect(w.scenes.map((x) => x.topic)).toEqual(['물 빠짐']);
    const rec = calls.find((c) => c.name === 'recover');
    expect(rec).toBeTruthy();
    expect(JSON.stringify(rec!.input)).not.toContain('자갈을 섞으면');
    expect(JSON.stringify(rec!.input)).not.toContain('다리가 아팠음');
  });

  it('짧지만 쓸 만한 답(있음)은 그대로 쓰임', async () => {
    const shortOk: StagedInput = { ...input, student: { ...input.student, answers: [{ no: 1, text: '표로 정리함' }, { no: 2, text: '핵심어에 동그라미 치고 묶음' }] } };
    const { run, calls } = runner({ material: matOf([sc({ steps: [{ kind: '한 일', what: '핵심어에 동그라미 치고 묶음' }], substance: '있음', substanceReason: '무엇을 어떻게 했는지 있음' })]), write: W([S1]), read: { whole: '', parts: [keep(1)] } });
    const out = await runStaged(run, shortOk);
    expect(out.enough).toBe(true);
    expect(calls.filter((c) => c.name === 'material')).toHaveLength(1);
    expect((calls.find((c) => c.name === 'write')!.input as WriteInput).scenes[0]!.steps[0]!.what).toBe('핵심어에 동그라미 치고 묶음');
  });

  it('장면이 모두 「없음」이면 한 번 더 판정받고, 그래도 없음이면 답으로 되메우지 않고 문항별 이유를 알림', async () => {
    const { run, calls } = runner({ material: matOf([{ ...emptyScene, questionNos: [2] }, emptyScene]) });
    const out = await runStaged(run, input);
    expect(out.enough).toBe(false);
    expect(calls.map((c) => c.name)).toEqual(['material', 'material']);
    expect((calls[1]!.input as StagedInput).instructions?.at(-1)).toContain('모두 「없음」');
    expect(out.insufficientReason.startsWith(EMPTY_DRAFT_NOTE)).toBe(true);
    expect(out.insufficientReason).toContain('한 번 더 살폈지만');
    expect(out.insufficientReason).toContain('4번 문항(활동과 상관없는 몸의 느낌)');
    // 두 번째 판정이 쓸 만한 장면을 찾으면 그것으로 씀
    let n = 0;
    const base = runner({ write: W([S1]), read: { whole: '', parts: [keep(1)] } });
    const again = await runStaged(async (task, i, wgt) => {
      if (task.name === 'material') return (n++ ? matOf([sc({ substance: '빈약', substanceReason: '짧은 감정뿐' })]) : matOf([emptyScene])) as never;
      return base.run(task, i, wgt);
    }, input);
    expect(again.enough).toBe(true);
    // 빈약 장면으로 쓴 문장에는 선생님 보충 경고
    expect(again.open.some((x) => x.reason.startsWith('내용 빈약: 2번 문항') && x.reason.includes('짧은 감정뿐'))).toBe(true);
  });

  it('고르기만 한 학생은 AI가 장면을 못 내도 고른 칸으로 되메우지 않음', () => {
    const chosenOnly: StagedInput = { ...input, questions: [{ no: 1, text: '한 일', choice: true }, { no: 2, text: '알게 된 것', choice: true }], student: { ...input.student, answers: [{ no: 1, text: '인상 깊은 점' }, { no: 2, text: '더 알고 싶은 것' }] } };
    expect(fallbackScenes(chosenOnly, new Map())).toEqual([]);
    const withOwn = fallbackScenes(input, new Map());
    expect(withOwn.flatMap((x) => x.questionNos)).not.toContain(1);
  });

  it('읽기가 hollow로 본 문장은 빠지고, 회복이 되살리지 않음(280d: drop도 하한 보호 없이 빠짐)', async () => {
    const parts = (v: 'hollow' | 'drop') => ({ whole: '', parts: [keep(1), { nos: [2], snag: '했다는 말뿐', verdict: v, rewrite: '' }, keep(3)] });
    const dropped = await runStaged(runner({ read: parts('drop') }).run, midIn);
    expect(dropped.sentences).not.toContain(S2);
    const { run, calls } = runner({ read: parts('hollow') });
    const out = await runStaged(run, midIn);
    expect(out.sentences).not.toContain(S2);
    expect(out.changes).toContainEqual(expect.objectContaining({ stage: 'read', kind: 'hollow', before: S2, after: '' }));
    const rec = calls.find((c) => c.name === 'recover');
    if (rec) expect(JSON.stringify(rec.input)).not.toContain(S2);
  });

  it('「빈약」 장면을 쓴 문장은 읽기가 hollow로 보아도 빼지 않고 경고로 둠', async () => {
    const write = { parts: [{ scene: 1, text: S1, judgment: '' }, { scene: 2, text: S2, judgment: '' }, { scene: 1, text: S3, judgment: '' }] };
    const out = await runStaged(runner({
      material: matOf([sc({ substance: '있음' }), sc({ topic: '자갈', questionNos: [4], substance: '빈약', substanceReason: '짧은 감정뿐' })]),
      write,
      read: { whole: '', parts: [keep(1), { nos: [2], snag: '느낌뿐', verdict: 'hollow', rewrite: '' }, keep(3)] },
    }).run, midIn);
    expect(out.sentences).toContain(S2);
    expect(out.blocked?.some((b) => b.stage === 'read' && b.reason.includes('빈약'))).toBe(true);
    expect(out.open.some((x) => x.reason.startsWith('내용 빈약: 4번 문항') && x.quote === S2)).toBe(true);
  });

  it('읽기가 모든 문장을 hollow로 보아도 글 전체는 비우지 않음(학생 답을 보지 않는 단계이므로)', async () => {
    const out = await runStaged(runner({ write: W([S1, S3]), read: { whole: '', parts: [1, 2].map((no) => ({ nos: [no], snag: '활동을 했다는 말뿐', verdict: 'hollow' as const, rewrite: '' })) } }).run, input);
    expect(out.enough).toBe(true);
    expect(out.sentences).toEqual([S1, S3]);
    expect(out.changes.some((c) => c.kind === 'hollow')).toBe(false);
  });

  it('소극적인 반응이나 고른 칸 이름을 적극적인 행동으로 바꾸지 않게 읽기·사실 확인·쓰기 지시에 넣음', () => {
    const r = readTask.build({ mode: 'subject', subjectName: '과학', sentences: [S1], hints: [] } as never);
    expect(r.system).toContain('hollow');
    expect(r.system).toContain('적극적인 행동(골라 다룸, 선정함, 되새김)으로 바꾸지 않고');
    expect(JSON.stringify(r.schema)).toContain('hollow');
    const v = verifyTask.build({ mode: 'subject', subjectName: '과학', questions: input.questions, student: input.student, classActivities: [], sentences: [S1], hints: [] } as never);
    expect(v.system).toContain('고른 칸이 가리키는 내용');
    expect(v.system).toContain('「지루했음」을 「내용을 차분히 되짚음」으로');
    const rc = recoverTask.build({ mode: 'subject', subjectName: '과학', sentences: [S1], unusedFacts: ['지도를 봤음'], unusedActivities: [], missingBytes: 100, minBytes: 675, maxBytes: 825 } as never);
    expect(rc.system).toContain('이 학생의 배움, 생각, 행동을 보여 주지 않는 재료는 보태지 않는다');
    const w = writeTask.build({ base: input, scenes: material.scenes } as WriteInput);
    expect(w.system).toContain('고른 칸 이름을 적극적인 행동으로 바꾸지 않는다');
  });
});

describe('280c: 사실 확인은 글감이 뽑은 일과 차례를 받지 않음(과학 10109 계기 엮기)', () => {
  it('사실 확인 입력에는 교사의 판단만 있고, 글감의 일 목록(잘못 읽은 계기가 들 수 있음)은 없음', async () => {
    const wrongReason = '친구가 같은 무리라고 해서 카드를 옮김';
    const mat2: MaterialOutput = { ...material, scenes: [{ ...material.scenes[0]!, steps: [{ kind: '알맹이', what: wrongReason }], judgment: '처음 놓은 자리를 다시 따지는 유연함' }] };
    const { run, calls } = runner({ material: mat2, write: W([S1], '처음 놓은 자리를 다시 따지는 유연함'), read: { whole: '', parts: [keep(1)] } });
    await runStaged(run, input);
    const v = calls.find((c) => c.name === 'verify')!;
    const req = verifyTask.build(v.input as never);
    expect(req.user).not.toContain(wrongReason);
    expect(req.user).toContain('## 교사의 판단');
    expect(req.user).toContain('처음 놓은 자리를 다시 따지는 유연함');
    expect(req.user).toContain('일과 차례, 이유는 위 학생 응답으로만 확인');
  });
});

describe('280d: 판단을 한 일의 수단처럼 끼우지 않기, 활동 이름만 잇지 않기(가상 예문)', () => {
  const J = '막힌 자리에서 조건을 하나씩 바꾸어 원인을 좁혀 가는 탐구력';

  it('판단의 끝 명사 뒤에 「~으로」나 「~을 바탕으로」가 와서 뒤의 한 일을 이끌면 짚음', () => {
    expect(judgmentAsMeans(`${J}으로 종이 다리의 접는 모양을 바꾸어 비교함.`, J)).toBe(true);
    expect(judgmentAsMeans(`${J}을 바탕으로, 접는 모양을 바꾸어 비교함.`, J)).toBe(true);
    // 한 일 뒤에 판단으로 맺거나, 판단을 학생을 가리키는 말로 앞에 두면 짚지 않음
    expect(judgmentAsMeans(`종이 다리의 접는 모양을 바꾸어 비교하며 ${J}을 보임.`, J)).toBe(false);
    expect(judgmentAsMeans(`${J}을 지닌 학생으로, 접는 모양을 바꾸어 비교함.`, J)).toBe(true);
    expect(judgmentAsMeans('접는 모양을 바꾸어 비교함.', '')).toBe(false);
    // 끝 명사가 한 글자거나 「시선」이어도 같은 꼴이면 짚음(가상 예문)
    const eye = '처음 생각의 틀린 곳을 걸러 내는 눈';
    expect(judgmentAsMeans(`표의 결과에 비추어 ${eye}으로, 짝수라고 모두 4의 배수는 아님을 알아냄.`, eye)).toBe(true);
    expect(judgmentAsMeans('조건을 먼저 살피는 시선으로 양쪽에서 같은 수를 뺌.', '조건을 먼저 살피는 시선')).toBe(true);
    expect(judgmentAsMeans(`짝수와 4의 배수를 나란히 적어 보며 ${eye}을 보임.`, eye)).toBe(false);
    // 다른 낱말 속 같은 글자(맨눈)는 짚지 않음
    expect(judgmentAsMeans(`맨눈으로 별을 세어 보며 ${eye}을 보임.`, eye)).toBe(false);
    const msg = judgmentMeansProblems([`${J}으로 접는 모양을 바꾸어 비교함.`, '물결 모양이 더 버팀을 찾아냄.'], [J]);
    expect(msg).toHaveLength(1);
    expect(msg[0]).toMatch(/^1번 문장: /);
  });

  it('쓰기 단계는 판단을 수단처럼 끼운 글을 다시 받고, 읽기에도 같은 곳을 짚어 넘김', async () => {
    const scenes = [{ ...material.scenes[0]!, judgment: J }];
    const bad = { parts: [{ scene: 1, text: `${J}으로 모래와 진흙에 물을 부어 빠지는 시간을 비교함.`, judgment: J }] };
    expect(writeTask.softCheck!(bad, { base: input, scenes }).fix.join('\n')).toContain('수단으로 끼움');
    const good = { parts: [{ scene: 1, text: `모래와 진흙에 물을 부어 빠지는 시간을 비교하며 ${J}을 보임.`, judgment: J }] };
    expect(writeTask.softCheck!(good, { base: input, scenes }).fix.join('\n')).not.toContain('수단으로 끼움');
  });

  it('쓰기와 글감 지시에 판단을 수단처럼 쓰는 보기가 없고, 활동 이름만 잇는 문장과 두 활동 섞기를 막음', () => {
    const w = writeTask.build({ base: input, scenes: material.scenes }).system;
    expect(w).not.toContain('탐구력을 바탕으로,');
    expect(w).not.toMatch(/뒤의 한 일로 맺거나\(「~하는 탐구력으로/);
    expect(w).toContain('한 일을 하는 도구가 아니므로');
    expect(w).toContain('서로 다른 두 활동에서 한 일을 한 문장에 묶어');
    expect(materialTask.build(input).system).toContain('한 일을 하는 도구가 아니므로');
    expect(FILL_ALLOWED).not.toContain('활동 이름만 한 번 연결해 쓸 수 있고');
    expect(FILL_ALLOWED).toContain('한 일 없이 활동 이름만 잇는 문장');
    const r = readTask.build({ mode: 'subject', subjectName: '과학', sentences: ['가상 문장.'], hints: [] } as never).system;
    expect(r).toContain('문장 앞에 끼워 뒤의 한 일을 이끌게 썼다');
    expect(r).toContain('한 장면을 한 일 문장과 평가 문장으로 나누어');
    expect(r).toContain('활동 이름만 잇고 그 활동에서 한 일이 없는 것');
  });

  it('교과와 무관한 답은 활동 안의 일로 엮지 않고, 사실 확인은 보탠 절차와 뜻을 뒤집은 정도 말을 짚음', () => {
    const m = materialTask.build(input).system;
    expect(m).toContain('문항이 물은 활동과 관계없는 일');
    expect(m).toContain('수업 안에서 한 일로 만들지 않는다');
    const v = verifyTask.build({ ...input, sentences: ['가상 문장.'] } as never).system;
    expect(v).toContain('어느 활동에 관한 것인지만 알려 준다');
    expect(v).toContain('활동 제목이나 문항 글에서 끌어온 절차');
    expect(v).toContain('아직 못 한 것을 해낸 것처럼');
  });
});

describe('280d 추가2: 한 장면은 한 문장, 판단을 문장 앞에 세우지 않기(가상 예문)', () => {
  it('한 장면을 두 문장으로 나누면 쓰기 단계가 다시 받음', () => {
    expect(sceneSplitProblems([{ scene: 1, text: '가.', judgment: '' }, { scene: 1, text: '나.', judgment: 'x' }, { scene: 2, text: '다.', judgment: 'y' }])).toEqual([expect.stringContaining('장면 1을 1, 2번 두 문장으로 나눔')]);
    expect(sceneSplitProblems([{ scene: 1, text: '가.', judgment: '' }, { scene: 2, text: '나.', judgment: '' }])).toEqual([]);
  });

  it('쓰기와 분량 지시에 장면을 두 문장까지 허락하는 말이 없고, 판단을 앞에 세운 보기가 없음', () => {
    const w = writeTask.build({ base: input, scenes: material.scenes }).system;
    expect(w).not.toContain('장면 1은 두 문장까지');
    expect(w).not.toContain('120자가 넘을 때만 둘로 나누고');
    expect(w).not.toContain('판단을 앞에 둔 문장');
    expect(w).toContain('장면마다 한 문장으로 쓴다');
    expect(lengthNote({ base: input, scenes: material.scenes })).not.toContain('두 문장까지');
  });

  it('말투 「판단 먼저」를 골라도 판단을 「~하는 학생으로,」처럼 앞에 세우라고 하지 않음', () => {
    const act = TONE_AXES.ending.sides.find((x) => x.id === 'act')!;
    expect(act.how).not.toContain('학생으로, ~을');
    expect(act.how).toContain('한 일 바로 뒤에 이어 맺는다');
  });
});

describe('280e: 평가어 끝맺음 되풀이 줄이기, 문장 길이 검사(가상 예문)', () => {
  it('판단이 「~하는 + 명사」인지 동사로 맺었는지 가림', () => {
    expect(nounJudgment('막힌 자리에서 원인을 좁혀 가는 탐구력')).toBe(true);
    expect(nounJudgment('처음 놓은 자리를 다시 따지는 유연함')).toBe(true);
    expect(nounJudgment('반례 하나로 자기 규칙을 되짚어 고침')).toBe(false);
    expect(nounJudgment('기준을 먼저 세워 차이를 살핌')).toBe(false);
    expect(nounJudgment('')).toBe(false);
  });

  it('글감의 판단이 둘 넘게 명사로 끝나면 note로 알리고 하나만 있을 때는 비움', () => {
    const base = material.scenes[0]!;
    const out = (js: string[]): MaterialOutput => ({ ...material, scenes: js.map((judgment, i) => ({ ...base, topic: `t${i}`, judgment, competency: input.competencyOrder[i % 2]! })) });
    const two = materialTask.softCheck!(out(['원인을 좁혀 가는 탐구력', '자료를 나누어 읽는 신중함']), input).note.join('\n');
    expect(two).toContain('명사로 맺는 판단은 1개까지만');
    const one = materialTask.softCheck!(out(['원인을 좁혀 가는 탐구력', '자료를 나누어 다시 읽어 차이를 찾음']), input).note.join('\n');
    expect(one).not.toContain('명사로 맺는 판단은');
  });

  it('말투에 따라 한 문장 글자 수 상한을 정하고, 크게 넘으면 쓰기 단계가 다시 받음', () => {
    const rule = (side: string) => ({ ...tone, rules: [{ axis: 'join', axisName: '', side, sideName: '', rule: '', evidenceNos: [], requestNos: [], confidence: 'high' }] }) as unknown as ToneDecision;
    expect(sentenceCharLimit(rule('joined'))).toBe(130);
    expect(sentenceCharLimit(rule('split'))).toBe(95);
    expect(sentenceCharLimit(tone)).toBe(160);
    const long = '가'.repeat(140) + '.';
    expect(longSentenceProblems([long, '짧은 문장.'], 130)).toEqual([expect.stringContaining('1번 문장이 141자로 너무 김')]);
    // 접수38: 750B에 장면이 2개뿐이면 하한(675B=276자) 충족에 문장당 138자가 필요하므로, split(95자)이어도 138자까지는 재시도시키지 않음
    const s135 = '가'.repeat(134) + '함.';
    const twoSceneSplit = writeTask.softCheck!(
      { parts: [{ scene: 1, text: s135, judgment: '' }, { scene: 2, text: '나'.repeat(134) + '임.', judgment: '' }] },
      {
        base: {
          mode: 'subject', subjectName: '수학', questions: [], student: { label: 's1', answers: [] },
          competencyOrder: [], targetBytes: 750, maxBytes: 825, tone: rule('split'),
        },
        scenes: [
          { topic: 't1', steps: [{ kind: '한 일', what: 'w1' }], questionNos: [1], competency: '', judgment: '', activity: '' },
          { topic: 't2', steps: [{ kind: '한 일', what: 'w2' }], questionNos: [2], competency: '', judgment: '', activity: '' },
        ],
      },
    );
    expect(twoSceneSplit.fix.some((m) => m.includes('너무 김'))).toBe(false);
    const fix = writeTask.softCheck!({ parts: [{ scene: 1, text: long, judgment: '' }] }, { base: { ...input, tone: rule('joined') }, scenes: material.scenes.slice(0, 1) }).fix.join('\n');
    expect(fix).toContain('너무 김(130자 넘음)');
  });

  it('접수38 검토1: widenScenes는 좋은 장면이 2개 이상이면 약한 장면을 보충하지 않고, 1개 이하일 때만 2개까지 채움', () => {
    const [a, b, c] = [material.scenes[0]!, material.scenes[1]!, { ...material.scenes[0]!, topic: '약한 장면', questionNos: [4] }];
    const weak = (s: (typeof material.scenes)[number]) => s.topic.startsWith('약한 장면');
    expect(widenScenes([a, b], [a, b, c], 3, weak)).toEqual([a, b]);
    expect(widenScenes([a], [c, b], 3, weak)).toEqual([a, b]);
    expect(widenScenes([a], [c, { ...c, topic: '약한 장면2', questionNos: [5] }], 3, weak)).toEqual([a, c]);
  });

  it('접수38 검토2: 읽기 단계가 형식 오류 등으로 실패해도 원문을 유지하고 사실 확인(verify)을 반드시 거침', async () => {
    let verifyCalls = 0;
    const fakeRun: StageRunner = async (task) => {
      if (task.name === 'material') return material as never;
      if (task.name === 'write') {
        return { parts: [{ scene: 1, text: '실험에서 조건을 바꾸어 원인을 확인함.', judgment: '' }] } as never;
      }
      if (task.name === 'read') throw new AiError('schema', '형식 오류');
      if (task.name === 'verify') {
        verifyCalls++;
        return { issues: [] } as never;
      }
      return { additions: [] } as never;
    };
    const res = await runStaged(fakeRun, { ...input, targetBytes: 750, maxBytes: 825 }, canRescue);
    expect(verifyCalls).toBeGreaterThanOrEqual(1);
    expect(res.enough).toBe(true);
    expect(res.rescued).toBeUndefined();
    expect(res.blocked?.some((b) => b.stage === 'read' && b.reason.includes('사실 확인으로 넘김'))).toBe(true);
  });

  it('접수38 검토3: effectiveSentenceCharLimit으로 쓰기·읽기·재확인 지시의 문장 상한을 한 기준으로 맞춤', () => {
    const splitTone = { ...tone, rules: [{ axis: 'join', axisName: '', side: 'split', sideName: '', rule: '', evidenceNos: [], requestNos: [], confidence: 'high' }] } as unknown as ToneDecision;
    const base750 = { ...input, targetBytes: 750, maxBytes: 825, tone: splitTone };
    const twoScenes = [
      { topic: 't1', steps: [{ kind: '한 일' as const, what: 'w1' }], questionNos: [1], competency: '', judgment: '', activity: '' },
      { topic: 't2', steps: [{ kind: '한 일' as const, what: 'w2' }], questionNos: [2], competency: '', judgment: '', activity: '' },
    ];
    const limit = effectiveSentenceCharLimit(base750, 2);
    expect(limit).toBe(138);
    const s135 = '가'.repeat(134) + '함.';
    expect(readHints([s135], base750, limit).some((m) => m.includes('너무 김'))).toBe(false);
    expect(writeTask.build({ base: base750, scenes: twoScenes }).system).toContain(`최대 ${limit}자까지`);
    expect(writeTask.build({ base: base750, scenes: twoScenes }).system).toContain(`문장 상한(${limit}자)`);
    expect(readTask.build({ mode: 'subject', subjectName: '과학', sentences: [s135], hints: [], charLimit: limit }).system).toContain(`${limit}자를 넘으면`);
  });

  it('접수38 검토4: 다시 쓴 문장의 사실 확인(ver2)이 실패하면 확인 없이 통과시키지 않고 거절함', async () => {
    let verifyCount = 0;
    let writeCount = 0;
    const badText = '학생 답에 없는 실험을 진행함.';
    const fakeRun: StageRunner = async (task) => {
      if (task.name === 'material') return material as never;
      if (task.name === 'write') {
        writeCount++;
        return { parts: [{ scene: 1, text: badText, judgment: '' }] } as never;
      }
      if (task.name === 'read') {
        return { whole: '없음', parts: [{ nos: [1], snag: '없음', verdict: 'keep', rewrite: '' }] } as never;
      }
      if (task.name === 'verify') {
        verifyCount++;
        if (verifyCount === 1) {
          return { issues: [{ no: 1, kind: 'not_in_response', quote: badText, reason: '응답에 없음', clause: '', fixed: '' }] } as never;
        }
        throw new AiError('rate_limit', '한도 초과');
      }
      return { additions: [] } as never;
    };
    const res = await runStaged(fakeRun, { ...input, targetBytes: 750, maxBytes: 825 }, canRescue);
    expect(writeCount).toBe(2);
    expect(verifyCount).toBe(2);
    expect(res.enough).toBe(false);
    expect(res.sentences).toEqual([]);
  });
});
