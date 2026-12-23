/** 단계를 나누어 쓴 초안이 작업 표에 들어가는 길: 검수를 다시 부르지 않음, 살린 초안의 알림과 지키는 선 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../src/app/screens/work';
import { mountShell, show } from '../../src/app/router';
import { clearAll, emptyState, replaceState, student, update, work } from '../../src/app/store';
import { AiUnavailable, type AiTasks, type DraftInput, type DraftOutput, setMock, setRealAi } from '../../src/app/ai';
import { UNPOLISHED_NOTE } from '../../src/ai';
import { aiClockStop } from '../../src/app/ui';
import { loadInfo, runDraft, setPolishRunner, unsafeToKeep, type LoadWhat, type PolishRunner } from '../../src/app/workLogic';

const TEXT = '모래와 진흙에 물을 부어 빠지는 시간을 재고 알갱이가 큰 모래에서 물이 더 빨리 빠진다는 점을 찾아 발표함.';
const base: DraftOutput = { enough: true, comps: [], picked: ['탐구'], draft: TEXT };
const review = vi.fn(async () => []);
const polish = vi.fn();
const use = (draft: (a: DraftInput) => Promise<DraftOutput>): void => setRealAi({ draft, review, polish } as unknown as AiTasks);

beforeEach(async () => {
  await clearAll();
  replaceState(emptyState(true));
  review.mockClear();
  polish.mockClear();
  update((w) => {
    const students = [['90101', '가나다'], ['90102', '라마바']].map(([studentId, name], row) => ({ row, studentId: studentId!, name: name!, answers: { 1: '모래와 진흙에 물을 부어 빠지는 시간을 쟀고 모래에서 더 빨리 빠졌다', 2: '알갱이가 크면 틈이 커서 물이 잘 빠진다는 것을 알았다' } }));
    const questions = [1, 2].map((no) => ({ no, col: no + 1, title: `문항 ${no}`, short: false }));
    w.survey = { fileName: 's', table: { sheetName: 's', sheetNames: ['s'], headers: [], rows: [] }, detected: { columns: [], questions, students, missingIdentity: false }, useQuestions: [1, 2], title: '과학', common: false, firstSemester: '' } as never;
    w.activities = ['발표'];
    student(w, 0).activityChecks = ['발표'];
    w.cup = { candidates: [{ name: '탐구', core: '', example: '' }], order: [0], play: null } as never;
  });
  setMock(false);
});

describe('단계를 나누어 쓴 초안', () => {
  it('검수와 자동 수정을 다시 부르지 않고, 고친 곳과 남은 지적을 그대로 보임', async () => {
    const changes = [{ before: '물 빠짐을 봄.', after: TEXT, reason: '무엇을 보았는지 없음' }];
    use(async () => ({ ...base, staged: { first: '물 빠짐을 봄.', changes, review: [{ stage: 3, quote: '더 빨리', message: '응답에 없음: 확인' }] } }));
    await runDraft('subj', work(), 0);
    const st = student(work(), 0);
    expect(st).toMatchObject({ status: '초안', draft: TEXT, reviewedDraft: TEXT });
    expect(st.review).toHaveLength(1);
    expect(st.polishMeta?.changes).toEqual(changes);
    expect(review).not.toHaveBeenCalled();
    expect(polish).not.toHaveBeenCalled();
  });

  it('접수53: 검수에서 걸린 문장은 지적을 넣어 한 번 고쳐 쓰고, 고친 뒤에도 남는 것만 남김', async () => {
    const fixed = '모래와 진흙에 물을 부어 빠지는 시간을 재고 모래에서 물이 빠지는 시간이 짧았음을 찾아 발표함.';
    use(async () => ({ ...base, staged: { first: TEXT, changes: [], review: [{ stage: 3, quote: '알갱이가 큰 모래에서 물이 더 빨리 빠진다는 점', message: '부풀림: 확인' }] } }));
    const runner = vi.fn<PolishRunner>(async () => ({ polished: fixed, changes: [{ before: TEXT, after: fixed, reason: '응답에 맞춤' }], factSuspects: [], unresolved: [] }));
    setPolishRunner(runner);
    try {
      await runDraft('subj', work(), 0);
    } finally {
      setPolishRunner(null);
    }
    // 고쳐 쓰기는 한 번만, 받은 지적을 그대로 넘김
    expect(runner).toHaveBeenCalledTimes(1);
    expect(runner.mock.calls[0]![0].reviewIssues.map((r) => r.message)).toEqual(['부풀림: 확인']);
    const st = student(work(), 0);
    expect(st.draft).toBe(fixed);
    // 고친 글을 다시 검수했고 남은 지적이 없음
    expect(review).toHaveBeenCalledTimes(1);
    expect((st.review ?? []).filter((r) => !r.status || r.status === 'open')).toEqual([]);
  });
});

describe('다시 다듬지 못한 초안', () => {
  it('화면에 알리고, 선생님이 고치면 알림을 거둠', async () => {
    use(async () => ({ ...base, rescued: '한도', warnings: [UNPOLISHED_NOTE] }));
    review.mockRejectedValue(new Error('한도'));
    await runDraft('subj', work(), 0);
    review.mockResolvedValue([]);
    expect(student(work(), 0).draft).toBe(TEXT);
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.getElementById('app')!);
    show('work');
    (document.querySelector('tbody tr') as HTMLElement | null)?.click();
    expect(document.querySelector('#unpolished')?.textContent).toContain(UNPOLISHED_NOTE);
    const area = document.querySelector('textarea') as HTMLTextAreaElement;
    area.value = `${TEXT} 결과를 표로 나타냄.`;
    area.dispatchEvent(new Event('input', { bubbles: true }));
    area.dispatchEvent(new Event('change', { bubbles: true }));
    expect(document.querySelector('#unpolished')).toBeNull();
  });

  it('반 학생 이름이나 학번, 전화번호, 쓰면 안 되는 말이 든 글은 살리지 않음', async () => {
    expect(unsafeToKeep('subj', work(), TEXT)).toBe(false);
    // 276b: 보통명사/의존명사+조사 「대상이 선생님」「이가 선생님」은 살리고 실제 이름 꼴 「김준이 선생님」은 막음
    expect(unsafeToKeep('subj', work(), '읽는 대상이 선생님이나 학교여서 높임말을 씀.')).toBe(false);
    expect(unsafeToKeep('subj', work(), '읽는 이가 선생님이나 학교라서 고려함.')).toBe(false);
    expect(unsafeToKeep('subj', work(), '김준이 선생님께 여쭈어 정리함.')).toBe(true);
    for (const bad of ['라마바에게 발표함.', '90102에게 발표함.', '010-1234-5678로 알림.', '토익 자료로 발표함.']) expect(unsafeToKeep('subj', work(), bad), bad).toBe(true);
    use(async () => ({ ...base, draft: '라마바에게 물 빠짐을 발표함.', rescued: '한도에 걸림', warnings: [UNPOLISHED_NOTE] }));
    await runDraft('subj', work(), 0);
    expect(student(work(), 0)).toMatchObject({ status: '오류', draft: '' });
    expect(student(work(), 0).error).toContain('한도에 걸림');
  });
});

describe('네 단계 진행 표시와 중간 실패 시 앞 초안 보존', () => {
  it('단계가 바뀔 때마다 진행 문구와 지난 시간 기준이 새 단계로 바뀜', async () => {
    let fakeNow = Date.parse('2026-12-21T00:00:00.000Z');
    const spyNow = vi.spyOn(Date, 'now').mockImplementation(() => fakeNow);
    try {
      document.body.innerHTML = '<div id="app"></div>';
      mountShell(document.getElementById('app')!);
      show('work');

      const seenPhases: Array<{ what: LoadWhat | undefined; since: number | undefined; text: string }> = [];

      use(async (a) => {
        for (const stage of ['material', 'write', 'read', 'verify'] as const) {
          a.onPhase?.(stage);
          const info = loadInfo(work(), 0);
          const msg = document.querySelector('#detail .ai-msg')?.textContent ?? '';
          seenPhases.push({ what: info?.what, since: info?.since, text: msg });
          fakeNow += 4000;
          await Promise.resolve();
        }
        return { ...base, staged: { first: TEXT, changes: [], review: [] } };
      });

      await runDraft('subj', work(), 0);
      expect(seenPhases.map((x) => x.what)).toEqual(['material', 'draft', 'read', 'verify']);
      expect(seenPhases.map((x) => x.text)).toEqual([
        '글감 정하는 중',
        'AI가 초안을 쓰고 있어요',
        '낯선 눈으로 읽는 중',
        '사실·기재요령 확인 중',
      ]);
      // 접수38: 단계가 바뀌어도 경과 시간 기준(since)은 처음 시작한 시각 그대로 유지
      for (let k = 1; k < seenPhases.length; k++) {
        expect(seenPhases[k]!.since).toBe(seenPhases[0]!.since);
      }
    } finally {
      aiClockStop();
      spyNow.mockRestore();
    }
  });

  it('중간에 멈추거나 한도·오류가 나도 기존 초안과 이력은 지워지지 않음', async () => {
    const PREV = '기존에 작성해 둔 초안 문장임.';
    const resetStudent = () => {
      update(() => {
        const st = student(work(), 0);
        st.status = '초안';
        st.draft = PREV;
        st.error = '';
        st.history = [{ kind: 'initial', request: '', draft: PREV, at: '2026-12-21T00:00:00.000Z' }];
      });
    };

    // 1) 중간 단계에서 일반 오류/중단
    resetStudent();
    use(async (a) => {
      a.onPhase?.('material');
      a.onPhase?.('write');
      throw new Error('중간에 멈춤');
    });
    await expect(runDraft('subj', work(), 0)).resolves.toBe(true);
    expect(student(work(), 0)).toMatchObject({ status: '초안', draft: PREV });
    expect(student(work(), 0).error).toContain('중간에 멈춤');
    expect(student(work(), 0).history).toHaveLength(1);

    // 2) 진행 중 한도(AiUnavailable)
    resetStudent();
    use(async (a) => {
      a.onPhase?.('material');
      throw new AiUnavailable('사용 한도가 끝났습니다');
    });
    await expect(runDraft('subj', work(), 0)).resolves.toBe(false);
    expect(student(work(), 0)).toMatchObject({ status: '초안', draft: PREV });
    expect(student(work(), 0).error).toContain('한도');

    // 3) 다듬다 멈춰 살린 초안에 이름/금지어가 섞여 거부될 때도 기존 초안 유지
    resetStudent();
    use(async () => ({ ...base, draft: '라마바에게 물 빠짐을 발표함.', rescued: '한도에 걸림', warnings: [UNPOLISHED_NOTE] }));
    await expect(runDraft('subj', work(), 0)).resolves.toBe(true);
    expect(student(work(), 0)).toMatchObject({ status: '초안', draft: PREV });
    expect(student(work(), 0).error).toContain('한도에 걸림');
  });
});
