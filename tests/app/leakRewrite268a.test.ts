// 268a: 이름 문장을 빼서 하한(목표의 90%) 밑이면 뺀 자리만 이름 없이 다시 받기 + 판정 기록(ai-trace). 지어낸 이름만 씀.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setMock, setRealAi, type AiTasks } from '../../src/app/ai';
import { setMockDelay } from '../../src/app/mockAi';
import { clearAll, emptyState, emptyWork, replaceState, student } from '../../src/app/store';
import { runDraft, setPolishRunner, leakDroppedNote, leakSentenceNos, onlyLeakSlotsChanged, leakRewriteNote, hideLeakWords, type PolishRunArgs } from '../../src/app/workLogic';
import { setDecisionSink, stagedDecisionMeta, type DecisionMeta } from '../../src/app/decisionLog';
import { decisionTrace } from '../../skills/seteuk-studio/scripts/serve';
import type { Work } from '../../src/types';

const ANSWER = '철이 녹스는 산화 반응을 실험으로 관찰하고 원리를 표로 정리했다';
const CLEAN = '철이 산소와 결합해 녹스는 산화 반응을 관찰하고 원리를 표로 정리함.';
const NAMES = ['가나람', '다라솔'];

function makeWork(): Work {
  const w = emptyWork();
  const students = NAMES.map((name, i) => ({ row: i, studentId: `9910${i + 1}`, name, answers: { 1: ANSWER } }));
  w.survey = {
    fileName: 'sample.xlsx',
    table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '탐구 내용'], rows: students.map((s) => [s.studentId, s.name, ANSWER]) },
    detected: { columns: [], questions: [{ no: 1, col: 2, title: '탐구 내용', short: false }], students, missingIdentity: false },
    useQuestions: [1],
    title: '통합과학',
    // 280: 한 학기 과목 목표 750(학교급과 상관없음. 1·2학기 합산이면 1,500)
    common: false,
    firstSemester: '',
  };
  w.mask = false;
  return w;
}

function stub(draft: AiTasks['draft']): void {
  setMock(false);
  setRealAi({
    keywords: async () => [],
    virtualStudents: async () => [],
    sentencePair: async () => ['a', 'b'],
    styleGuide: async () => '',
    columnRoles: async ({ detected }) => detected,
    draft,
    review: async () => [],
  });
}

/** 이름 문장 자리 고쳐 쓰기 요청에는 rewrite를, 그 밖의 교정 요청에는 받은 글을 그대로 돌려줌 */
function polishWith(rewrite: (draft: string) => string): PolishRunArgs[] {
  const seen: PolishRunArgs[] = [];
  setPolishRunner(async (a) => {
    seen.push(a);
    const leak = a.codeIssues.some((c) => c.startsWith('개인정보:') && c.includes('번 문장'));
    return { polished: leak ? rewrite(a.draft) : a.draft, changes: [], factSuspects: [], unresolved: [] };
  });
  return seen;
}

let notes: { task: string; meta: DecisionMeta }[] = [];
beforeEach(async () => {
  await clearAll();
  replaceState(emptyState(false));
  setMockDelay(0);
  setPolishRunner(null);
  notes = [];
  setDecisionSink((task, meta) => notes.push({ task, meta }));
});
afterEach(() => {
  setRealAi(null);
  setMock(true);
  setPolishRunner(null);
  setDecisionSink(null);
});

const LEAKY = `다라솔과 함께 실험 순서를 정함. ${CLEAN}`;

describe('268a 이름 문장 자리만 다시 받기', () => {
  it('빼고 남은 글이 하한 밑이면 그 문장 자리만 이름 없이 다시 쓰게 하고, 깨끗하면 그 글을 받음(이름은 보내지 않음)', async () => {
    const w = makeWork();
    stub(async () => ({ enough: true, comps: [], picked: [], draft: LEAKY }));
    const seen = polishWith(() => `실험 순서를 정함. ${CLEAN}`);
    await runDraft('subj', w, 0);
    expect(student(w, 0).draft).toBe(`실험 순서를 정함. ${CLEAN}`);
    expect(student(w, 0).draftWarnings ?? []).not.toContain(leakDroppedNote(1));
    const ask = seen.find((a) => a.codeIssues.some((c) => /^개인정보: \d/.test(c)))!;
    expect(ask.codeIssues).toEqual([leakRewriteNote([1])]);
    expect(ask.codeIssues.join(' ')).not.toContain('다라솔');
    const ng = notes.find((n) => n.task === '이름 검사')!.meta.nameGuard!;
    expect(ng).toEqual({ dropped: 0, kinds: { roster: 1 }, regenerated: true, outcome: 'rewritten' });
    expect(JSON.stringify(notes)).not.toContain('다라솔');
  });

  it('다시 받은 글에도 이름이 남으면 지금처럼 그 문장을 빼고 받음', async () => {
    const w = makeWork();
    stub(async () => ({ enough: true, comps: [], picked: [], draft: LEAKY }));
    polishWith(() => `다라솔과 실험 순서를 정함. ${CLEAN}`);
    await runDraft('subj', w, 0);
    expect(student(w, 0).draft).toBe(CLEAN);
    expect(student(w, 0).draftWarnings).toEqual([leakDroppedNote(1)]);
    expect(notes.find((n) => n.task === '이름 검사')!.meta.nameGuard).toMatchObject({ dropped: 1, regenerated: true, outcome: 'dropped' });
  });

  it('다시 받은 글이 다른 문장까지 바꾸면 받지 않고 뺀 글을 씀', async () => {
    const w = makeWork();
    stub(async () => ({ enough: true, comps: [], picked: [], draft: LEAKY }));
    polishWith(() => '실험 순서를 정함. 응답에 없는 새 문장으로 바꿈.');
    await runDraft('subj', w, 0);
    expect(student(w, 0).draft).toBe(CLEAN);
    expect(student(w, 0).draftWarnings).toEqual([leakDroppedNote(1)]);
  });

  it('빼고도 하한 이상이면 다시 받지 않음', async () => {
    const w = makeWork();
    const long = Array.from({ length: 12 }, (_, i) => `철의 산화 반응을 ${i + 1}번째 조건에서 관찰하고 결과를 표로 정리함.`).join(' ');
    stub(async () => ({ enough: true, comps: [], picked: [], draft: `다라솔과 함께 실험 순서를 정함. ${long}` }));
    const seen = polishWith(() => 'x');
    await runDraft('subj', w, 0);
    expect(student(w, 0).draft).toBe(long);
    expect(seen.some((a) => a.codeIssues.some((c) => /^개인정보: \d/.test(c)))).toBe(false);
    expect(notes.find((n) => n.task === '이름 검사')!.meta.nameGuard).toMatchObject({ dropped: 1, regenerated: false, outcome: 'dropped' });
  });

  it('문장 번호와 나머지 문장 보존 검사', () => {
    const w = makeWork();
    expect(leakSentenceNos(w, 0, LEAKY)).toEqual([1]);
    expect(onlyLeakSlotsChanged(LEAKY, `실험 순서를 정함. ${CLEAN}`, [1])).toBe(true);
    expect(onlyLeakSlotsChanged(LEAKY, '실험 순서를 정함.', [1])).toBe(false);
  });
});

describe('268a 판정 기록(ai-trace)', () => {
  it('단계 결과 기록에는 글감 분량 판정과 막힌 고침의 단계·사유·바이트만 들어가고 글은 빠짐', () => {
    const meta = stagedDecisionMeta({
      materialTier: 'medium',
      blocked: [{ stage: 'read', reason: '문장 삭제로 분량이 하한(1350바이트) 밑으로 줄거나 하한 미만이어서 원문 유지', before: '학생 글 원문', after: '', beforeBytes: 300, afterBytes: 0 }],
    });
    expect(meta).toEqual({ materialTier: 'medium', blocked: [{ stage: 'read', reason: '문장 삭제로 분량이 하한(1350바이트) 밑으로 줄거나 하한 미만이어서 원문 유지', beforeBytes: 300, afterBytes: 0 }] });
    expect(JSON.stringify(meta)).not.toContain('학생 글 원문');
    // 265d·265e: 하한 회복(268d recovery)과 교사 활동 수도 남음
    const rec = stagedDecisionMeta({ materialTier: 'medium', checkedActivities: 3, recovery: { attempted: true, addedCount: 1, addedBytes: 80, droppedCount: 2 } });
    expect(rec).toEqual({ materialTier: 'medium', checkedActivities: 3, recovery: { attempted: true, addedCount: 1, addedBytes: 80, droppedCount: 2 }, blocked: [] });
    const d = decisionTrace(JSON.stringify({ task: '초안 단계 결과', meta: rec }));
    expect(d?.meta.recovery).toEqual(rec.recovery);
    const skipped = decisionTrace(JSON.stringify({ task: 'x', meta: { recovery: { attempted: false, addedCount: 0, addedBytes: 0, droppedCount: 0, skippedReason: '안 쓴 사실·활동 없음', text: '글' } } }));
    expect(skipped?.meta.recovery).toEqual({ attempted: false, addedCount: 0, addedBytes: 0, droppedCount: 0, skippedReason: '안 쓴 사실·활동 없음' });
    expect(d?.meta.checkedActivities).toBe(3);
    // 280: 바뀐 문장은 단계·종류별 개수만 남고 글은 빠짐
    const ch = stagedDecisionMeta({ changes: [
      { stage: 'verify', kind: 'ungrounded', before: '학생 글 원문', after: '', reason: '응답에 없음' },
      { stage: 'verify', kind: 'ungrounded', before: '다른 원문', after: '', reason: '응답에 없음' },
      { stage: 'read', kind: 'rewrite', before: '가', after: '나', reason: '고침' },
    ] });
    expect(ch.changes).toEqual({ 'verify:ungrounded': 2, 'read:rewrite': 1 });
    expect(JSON.stringify(ch)).not.toContain('원문');
    const back = decisionTrace(JSON.stringify({ task: 'x', meta: { changes: { ...ch.changes, '학생 글': 3 } } }));
    expect(back?.meta.changes).toEqual({ 'verify:ungrounded': 2, 'read:rewrite': 1 });
  });

  it('서버는 정해진 칸만 남기고 글·모르는 칸은 버림', () => {
    const d = decisionTrace(JSON.stringify({
      task: '이름 검사',
      meta: { nameGuard: { dropped: 2, kinds: { roster: 1, outside: 1, 이름: 3 }, regenerated: true, outcome: 'dropped', text: '다라솔' }, draft: '다라솔과 함께', materialTier: 'rich' },
    }));
    expect(d).toEqual({ task: '이름 검사', meta: { materialTier: 'rich', nameGuard: { dropped: 2, kinds: { roster: 1, outside: 1 }, regenerated: true, outcome: 'dropped' } } });
    expect(JSON.stringify(d)).not.toContain('다라솔');
    expect(decisionTrace('{"task":"x","meta":{"draft":"글"}}')).toBeNull();
    expect(decisionTrace('깨진 글')).toBeNull();
    expect(decisionTrace(JSON.stringify({ task: 'x', meta: { materialTier: '지어낸 값' } }))).toBeNull();
  });
});

describe('268e 다시 받기 전 잡힌 말 가림(그록 268a 검토 실패 입력 3·4)', () => {
  const sentAll = (a: PolishRunArgs): string => JSON.stringify([a.draft, a.student, a.samples, a.classActivities]);

  for (const mask of [true, false]) {
    it(`3. 명단 밖 이름·짐작 후보를 초안과 학생 답 양쪽에서 가려 보냄(가림 ${mask ? '켬' : '끔'})`, async () => {
      const w = makeWork();
      w.mask = mask;
      w.survey!.detected.students[0]!.answers = { 1: `${ANSWER}. 옆 반 김지민이랑 실험했고 김준이랑 표를 그렸다` };
      stub(async () => ({ enough: true, comps: [], picked: [], draft: `지민이가 표를 만들었다. 김준은 표를 고쳤다. ${CLEAN}` }));
      const seen = polishWith(() => `표를 만들었다. 표를 고쳤다. ${CLEAN}`);
      await runDraft('subj', w, 0);
      const ask = seen.find((a) => a.codeIssues.some((c) => /^개인정보: \d/.test(c)))!;
      expect(ask).toBeDefined();
      for (const word of ['지민', '김준', '김지민']) expect(sentAll(ask)).not.toContain(word);
      expect(ask.draft).toContain('인물');
      expect(student(w, 0).draft).toBe(`표를 만들었다. 표를 고쳤다. ${CLEAN}`);
    });
  }

  it('4. 다시 받은 글이 표지에 없던 조사(「지민은」)로 이름을 남기면 고친 표지로 잡아 그 문장을 뺌', async () => {
    const w = makeWork();
    w.survey!.detected.students[0]!.answers = { 1: `${ANSWER}. 옆 반 김지민이랑 실험했다` };
    stub(async () => ({ enough: true, comps: [], picked: [], draft: `지민이가 표를 만들었다. ${CLEAN}` }));
    polishWith(() => `지민은 표를 만들었다. ${CLEAN}`);
    await runDraft('subj', w, 0);
    expect(student(w, 0).draft).toBe(CLEAN);
    expect(student(w, 0).draftWarnings).toEqual([leakDroppedNote(1)]);
    expect(JSON.stringify(student(w, 0))).not.toContain('지민');
  });

  it('hideLeakWords: 긴 말부터, 가림표와 겹치지 않는 번호로 바꿈', () => {
    expect(hideLeakWords(['김지민이랑 지민이가'], ['지민', '김지민'])).toEqual(['인물1이랑 인물2이가']);
    expect(hideLeakWords(['지민이가'], ['지민'], new Set(['인물1']))).toEqual(['인물2이가']);
    expect(hideLeakWords(['그대로'], [])).toEqual(['그대로']);
  });
});
