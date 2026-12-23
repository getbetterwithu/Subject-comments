// 다른 사람 이름이 남은 AI 초안은 받지 않음 + 전체 초안이 쓴 글·고친 글을 덮지 않음. 지어낸 이름만 씀.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setMock, setRealAi, type AiTasks } from '../../src/app/ai';
import { setMockDelay } from '../../src/app/mockAi';
import { clearAll, emptyState, emptyWork, exportJson, replaceState, student } from '../../src/app/store';
import { runBatch, runDraft, setPolishRunner, NAME_LEAK_MESSAGE, nameLeaksOf, reviewSummary, leakDroppedNote, dropLeakSentences } from '../../src/app/workLogic';
import { stateJson } from '../../src/drive/sheets';
import { sanitizeWorkForSave } from '../../src/app/leakSanitize';
import type { Work } from '../../src/types';

const ANSWER = '철이 녹스는 산화 반응을 실험으로 관찰하고 원리를 표로 정리했다';
const CLEAN = '철이 산소와 결합해 녹스는 산화 반응을 관찰하고 원리를 표로 정리함.';
const NAMES = ['가나람', '다라솔', '마바윤', '사도현'];

function makeWork(n = 2, mask = true): Work {
  const w = emptyWork();
  const students = NAMES.slice(0, n).map((name, i) => ({ row: i, studentId: `9910${i + 1}`, name, answers: { 1: ANSWER } }));
  w.survey = {
    fileName: 'sample.xlsx',
    table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '탐구 내용'], rows: students.map((s) => [s.studentId, s.name, ANSWER]) },
    detected: { columns: [], questions: [{ no: 1, col: 2, title: '탐구 내용', short: false }], students, missingIdentity: false },
    useQuestions: [1],
    title: '통합과학',
    common: true,
    firstSemester: '',
  };
  w.mask = mask;
  return w;
}

function stub(draft: AiTasks['draft'], review: AiTasks['review'] = async () => []): void {
  setMock(false);
  setRealAi({
    keywords: async () => [],
    virtualStudents: async () => [],
    sentencePair: async () => ['a', 'b'],
    styleGuide: async () => '',
    columnRoles: async ({ detected }) => detected,
    draft,
    review,
  });
}

beforeEach(async () => {
  await clearAll();
  replaceState(emptyState(false));
  setMockDelay(0);
  setPolishRunner(null);
});
afterEach(() => {
  setRealAi(null);
  setMock(true);
  setPolishRunner(null);
});

describe('다른 사람 이름이 남은 초안은 받지 않음', () => {
  it('가림을 꺼 둔 반에서 AI가 다른 학생 이름을 쓰면 받지 않고, 전에 있던 글은 그대로', async () => {
    const w = makeWork(2, false);
    let calls = 0;
    stub(async () => (calls++, { enough: true, comps: [], picked: [], draft: `다라솔과 함께 ${CLEAN}` }));
    student(w, 0).draft = '선생님이 먼저 쓴 글.';
    await runDraft('subj', w, 0);
    expect(student(w, 0).draft).toBe('선생님이 먼저 쓴 글.');
    expect(student(w, 0).error).toBe(NAME_LEAK_MESSAGE);
    // 받기 전에 한 번 이상 고쳐 쓰게 함
    expect(calls).toBeGreaterThan(1);
  });

  it('264: 이름이 든 문장만 빼도 이름이 남지 않으면 그 문장만 빼고 받고, 선생님 확인에 알림(잡힌 말은 적지 않음)', async () => {
    const w = makeWork(2, false);
    stub(async () => ({ enough: true, comps: [], picked: [], draft: `다라솔과 함께 실험 순서를 정함. ${CLEAN}` }));
    await runDraft('subj', w, 0);
    expect(student(w, 0).draft).toBe(CLEAN);
    expect(student(w, 0).error).toBe('');
    expect(student(w, 0).draftWarnings).toEqual([leakDroppedNote(1)]);
    const sum = reviewSummary('subj', w, 0, false);
    // 407 검토: 문장이 통째로 빠졌으므로 「보면 좋은 것」으로 확인할 곳에 셈
    expect(sum.items.filter((x) => x.weight === 'should').map((x) => x.reason)).toContain(leakDroppedNote(1));
    expect(sum.notes.map((x) => x.reason)).not.toContain(leakDroppedNote(1));
    expect(JSON.stringify(student(w, 0))).not.toContain('다라솔');
  });

  it('276b: 반의 두 학생이 함께 쓴 「이음새하고」는 COMMON_NOUNS 표에 있어 이름처럼 잡히지 않고 문장도 그대로 저장됨', async () => {
    const w = makeWork(2, true);
    for (const s of w.survey!.detected.students) s.answers = { 1: `${ANSWER}. 다리 이음새하고 온도계 사진을 비교했다` };
    expect(nameLeaksOf(w, 0, '다리 이음새와 온도계 사진을 비교함.')).toEqual([]);
    const draft = `다리 이음새와 온도계 사진을 비교하여 열팽창을 설명함. ${CLEAN}`;
    stub(async () => ({ enough: true, comps: [], picked: [], draft }));
    await runDraft('subj', w, 0);
    expect(student(w, 0).draft).toBe(draft);
    expect(student(w, 0).error).toBe('');
    expect(student(w, 0).draftWarnings ?? []).toEqual([]);
  });

  it('264g #3: 명단 밖 김지민과 성 뗀 「지민이가」 문장을 모두 빼고 재검사에서도 잡음', () => {
    const w = makeWork(2, false);
    w.survey!.detected.students[0]!.answers = { 1: `${ANSWER}. 옆 반 김지민이랑 실험했다` };
    expect(dropLeakSentences(w, 0, '김지민은 실험을 도왔다. 지민이가 표를 만들었다.')).toBeNull();
    const kept = dropLeakSentences(w, 0, `김지민은 실험을 도왔다. 지민이가 표를 만들었다. ${CLEAN}`);
    expect(kept).toEqual({ text: CLEAN, dropped: 2 });
  });

  it('264g #4: 검수 인용·fixLog(first·changes)·이력(history)의 이름 문장이 실행 결과·파일 저장·드라이브 기록 어디에도 남지 않음', async () => {
    const w = makeWork(2, false);
    const leaked = '다라솔과 함께 실험 순서를 정함.';
    stub(async () => ({
      enough: true,
      comps: [],
      picked: [],
      draft: `${leaked} ${CLEAN}`,
      staged: {
        first: `${leaked} 처음 문장임.`,
        changes: [
          { before: leaked, after: '', reason: '다라솔 관련 고침' },
          { before: '처음 문장임.', after: CLEAN, reason: '문장 다듬기' },
        ],
        review: [
          { stage: 3, quote: leaked, message: '응답에 없음: 다라솔' },
          { stage: 2, quote: '표로 정리함', message: '확인 필요' },
        ],
      },
    }));
    await runDraft('subj', w, 0);
    const st = student(w, 0);
    expect(st.draft).toBe(CLEAN);
    expect(JSON.stringify(st)).not.toContain('다라솔');

    // 저장 직전 필터(exportJson, stateJson, sanitizeWorkForSave): 이미 들어간 오염 기록도 모두 걸러짐
    const appState = emptyState(false);
    appState.works.subj = w;
    st.review = [{ stage: 3, quote: leaked, message: '다라솔 확인', status: 'open' }];
    st.polishMeta = {
      applied: true,
      changes: [{ before: leaked, after: '', reason: '고침' }],
      factSuspects: [{ quote: leaked, reason: '다라솔' }],
      qualityWarnings: [],
      remainingBlocks: [leaked],
      unresolved: [leaked],
      callsUsed: 1,
      capped: false,
      rounds: 1,
      fixLog: [{ before: `${leaked} ${CLEAN}`, after: CLEAN, changes: [{ before: leaked, after: '', reason: '삭제' }], reasons: [leaked] }],
      autoFixed: 1,
    };
    st.history = [
      { kind: 'initial', request: '', draft: `${leaked} ${CLEAN}`, at: '2026-12-22T00:00:00.000Z' },
      { kind: 'auto', request: '다듬기', draft: CLEAN, at: '2026-12-22T00:00:01.000Z' },
    ];
    st.prevDraft = `${leaked} ${CLEAN}`;
    replaceState(appState);

    const savedStudent = sanitizeWorkForSave(w).students['0']!;
    expect(JSON.stringify(savedStudent)).not.toContain('다라솔');
    expect(savedStudent.history?.length).toBe(2);
    expect(savedStudent.history![0]!.draft).toBe(CLEAN);

    const exported = JSON.parse(exportJson());
    expect(JSON.stringify(exported.works.subj.students['0'])).not.toContain('다라솔');
    const driveRecord = JSON.parse(stateJson(appState));
    expect(JSON.stringify(driveRecord.works.subj.students['0'])).not.toContain('다라솔');
  });

  it('이름이 없는 초안은 그대로 받음', async () => {
    const w = makeWork(2, true);
    stub(async () => ({ enough: true, comps: [], picked: [], draft: CLEAN }));
    await runDraft('subj', w, 0);
    expect(student(w, 0).draft).toBe(CLEAN);
    expect(nameLeaksOf(w, 0, CLEAN)).toEqual([]);
  });

  it('교정본의 이름표를 되돌리니 다른 학생 이름이 되면 그 교정본은 받지 않음', async () => {
    const w = makeWork(2, true);
    stub(
      async () => ({ enough: true, comps: [], picked: [], draft: CLEAN }),
      async () => [{ stage: 3, quote: '표로 정리함', message: '부풀림: 표 작성 근거 없음' }],
    );
    let polished = 0;
    setPolishRunner(async () => (polished++, {
      // 학생 B = 다라솔(가림 표에서 되돌리면 이름이 됨)
      polished: '학생 B와 함께 철이 산소와 결합해 녹스는 산화 반응을 관찰하고 원리를 정리함.',
      changes: [{ before: '표로 정리함', after: '정리함', reason: '근거 맞춤' }],
      factSuspects: [],
      unresolved: [],
    }));
    await runDraft('subj', w, 0);
    expect(student(w, 0).draft).toBe(CLEAN);
    expect(student(w, 0).draft).not.toContain('다라솔');
    expect(polished).toBeGreaterThan(0);
  });
});

describe('전체 초안은 쓴 글·고친 글을 덮지 않음', () => {
  it('차례를 기다리는 동안 선생님이 글을 넣은 학생은 건너뜀', async () => {
    const w = makeWork(4, true);
    const sent: string[] = [];
    stub(async (a) => {
      sent.push(a.student.label);
      // 첫 요청이 나가는 순간 넷째 학생(아직 차례가 오지 않음)에 선생님이 글을 씀
      if (sent.length === 1) student(w, 3).draft = '선생님이 직접 쓴 글.';
      await new Promise((r) => setTimeout(r, 0));
      return { enough: true, comps: [], picked: [], draft: CLEAN };
    });
    await runBatch('subj', w);
    expect(student(w, 3).draft).toBe('선생님이 직접 쓴 글.');
    expect(sent).toHaveLength(3);
    for (const r of [0, 1, 2]) expect(student(w, r).draft).toBe(CLEAN);
  });

  it('AI가 쓰는 동안 선생님이 글을 넣으면 그 글을 덮지 않음', async () => {
    const w = makeWork(1, true);
    stub(async () => {
      student(w, 0).draft = '쓰는 동안 선생님이 넣은 글.';
      return { enough: true, comps: [], picked: [], draft: CLEAN };
    });
    await runBatch('subj', w);
    expect(student(w, 0).draft).toBe('쓰는 동안 선생님이 넣은 글.');
    expect(student(w, 0).prevDraft).toBeUndefined();
  });

  it('이미 초안이 있는 학생은 처음부터 넣지 않음', async () => {
    const w = makeWork(2, true);
    student(w, 1).draft = '선생님이 고친 글.';
    const sent: string[] = [];
    stub(async (a) => (sent.push(a.student.label), { enough: true, comps: [], picked: [], draft: CLEAN }));
    await runBatch('subj', w);
    expect(sent).toHaveLength(1);
    expect(student(w, 1).draft).toBe('선생님이 고친 글.');
  });

  it('자동 교정 중에 선생님이 글을 고치면 교정본으로 덮지 않음', async () => {
    const w = makeWork(1, true);
    stub(
      async () => ({ enough: true, comps: [], picked: [], draft: CLEAN }),
      async () => [{ stage: 3, quote: '표로 정리함', message: '부풀림: 표 작성 근거 없음' }],
    );
    let polished = 0;
    setPolishRunner(async () => {
      polished++;
      student(w, 0).draft = '교정 중에 선생님이 고친 글.';
      return { polished: '철이 산소와 결합해 녹스는 산화 반응을 관찰하고 원리를 정리함.', changes: [], factSuspects: [], unresolved: [] };
    });
    await runDraft('subj', w, 0);
    expect(polished).toBe(1);
    expect(student(w, 0).draft).toBe('교정 중에 선생님이 고친 글.');
  });
});
