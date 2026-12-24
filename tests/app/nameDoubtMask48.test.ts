// 48-10(코덱스 검토): 사람 이름인지 애매한 말은 문장을 빼지 않고, 선생님이 「보통 낱말」로 확인할 때까지 가림표로 가림.
// 확인 안내에도 원래 말 대신 가림표와 자리만 보이고, 확인하면 원래 말로 돌아옴. 지어낸 학생만 씀
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setMock, setRealAi, type AiTasks } from '../../src/app/ai';
import { setMockDelay } from '../../src/app/mockAi';
import { clearAll, emptyState, emptyWork, replaceState, student } from '../../src/app/store';
import { runDraft, setPolishRunner, reviewSummary, confirmPlainWord, heldDoubtsOf } from '../../src/app/workLogic';
import { sanitizeWorkForSave } from '../../src/app/leakSanitize';
import { doubtMasks, unmaskDoubtWord } from '../../src/survey/nameGuard';
import type { Work } from '../../src/types';

const ANSWER = '표준어하고 지역 말을 비교해서 차이를 표로 정리하고 발표했다';
const DRAFT = '표준어와 지역 말의 차이를 비교하여 표로 정리하고 발표함.';

function makeWork(answer = ANSWER): Work {
  const w = emptyWork();
  const students = [
    { row: 0, studentId: '99101', name: '가나람', answers: { 1: answer } },
    { row: 1, studentId: '99102', name: '다라솔', answers: { 1: answer } },
  ];
  w.survey = {
    fileName: 'sample.xlsx',
    table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '탐구 내용'], rows: students.map((s) => [s.studentId, s.name, answer]) },
    detected: { columns: [], questions: [{ no: 1, col: 2, title: '탐구 내용', short: false }], students, missingIdentity: false },
    useQuestions: [1],
    title: '국어',
    common: true,
    firstSemester: '',
  };
  w.mask = true;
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

describe('48-10 애매한 이름 후보 가림', () => {
  it('문장은 빼지 않고 그 말만 「표○○」로 가려 저장하고, 확인 안내에는 가림표와 몇째 문장인지만 보임', async () => {
    const w = makeWork();
    stub(async () => ({ enough: true, comps: [], picked: [], draft: DRAFT }));
    await runDraft('subj', w, 0);
    const st = student(w, 0);
    expect(st.draft).toBe(DRAFT.replace('표준어', '표○○'));
    expect(st.draftWarnings ?? []).toEqual([]);
    const reasons = reviewSummary('subj', w, 0, false).items.map((x) => x.reason);
    const ask = reasons.find((r) => r.startsWith('사람 이름인지 확인'));
    expect(ask).toContain('「표○○」(1번째 문장)');
    expect(reasons.join('\n')).not.toContain('표준어');
    expect(JSON.stringify(st)).not.toContain('표준어');
  });

  it('「보통 낱말」로 확인하면 이 반 모든 초안에서 원래 말로 돌아오고, 다시 가리거나 묻지 않음', async () => {
    const w = makeWork();
    student(w, 0).draft = DRAFT.replace('표준어', '표○○');
    student(w, 1).draft = '표○○ 발음을 조사함.';
    expect(heldDoubtsOf(w, 0, student(w, 0).draft).map((x) => x.mask)).toEqual(['표○○']);
    expect(confirmPlainWord(w, 0, '표○○')).toBe('표준어');
    expect(student(w, 0).draft).toBe(DRAFT);
    expect(student(w, 1).draft).toBe('표준어 발음을 조사함.');
    expect(w.plainWords).toEqual(['표준어']);
    expect(heldDoubtsOf(w, 0, student(w, 0).draft)).toEqual([]);
    expect(reviewSummary('subj', w, 0, false).items.some((x) => x.reason.startsWith('사람 이름인지 확인'))).toBe(false);
    expect(sanitizeWorkForSave(w).students['0']!.draft).toBe(DRAFT);
  });

  it('저장 전 정리: 확인하지 않은 말은 초안·이전 초안·이력·검수 인용에서 가림(선생님이 직접 넣은 글도)', () => {
    const w = makeWork();
    const st = student(w, 0);
    st.draft = DRAFT;
    st.prevDraft = DRAFT;
    st.history = [{ kind: 'manual', request: '', draft: DRAFT, at: '2026-12-24T00:00:00.000Z' }];
    st.review = [{ stage: 2, quote: '표준어와 지역 말', message: '확인', status: 'open' } as never];
    const saved = JSON.stringify(sanitizeWorkForSave(w).students['0']);
    expect(saved).not.toContain('표준어');
    expect(saved).toContain('표○○와 지역 말');
    // 원본 응답은 그대로 둠
    expect(sanitizeWorkForSave(w).survey!.detected.students[0]!.answers[1]).toBe(ANSWER);
  });

  it('같은 꼴의 가림표가 둘이면 번호를 붙이고, 하나를 되돌려도 다른 것은 그대로', () => {
    const w = makeWork('표준어하고 표현법하고 비교했다');
    const det = w.survey!.detected;
    const masks = doubtMasks(det, { selfRow: 0, sourceTexts: ['표준어하고 표현법하고 비교했다'] });
    expect(masks.map((x) => x.mask)).toEqual(['표○○', '표○○2']);
    expect(unmaskDoubtWord('표○○와 표○○2를 비교함.', '표○○', '표준어')).toBe('표준어와 표○○2를 비교함.');
  });
});
