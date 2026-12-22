// 199: 줄 서서 기다리는 학생은 자리를 받은 뒤 재료를 한 번에 읽고, 기다리는 동안 작업이 닫혔으면 AI를 부르지 않음
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearAll, emptyState, replaceState, student, update, work } from '../../src/app/store';
import { setMock, setRealAi } from '../../src/app/ai';
import { mockAi, setMockDelay } from '../../src/app/mockAi';
import { draftSeats, runDraft, workAlive, DRAFT_SEATS } from '../../src/app/workLogic';
import { detectSurvey } from '../../src/survey/detect';
import type { SheetTable } from '../../src/survey/types';

const A = '엘니뇨로 인한 기후 이상 뉴스를 여러 번 봤는데 원인과 결과를 인과관계에 맞춰 배우니 이해가 쉬웠다';
const B = '무역풍이 약해지면서 해수 온도가 바뀌고 그것이 다른 나라의 날씨까지 바꾼다는 점이 흥미로웠다';
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

function seed(): void {
  const t: SheetTable = {
    sheetName: 's', sheetNames: ['s'],
    headers: ['응답일시', '자신의 학번과 이름을 쓰시오.(*)', '기억에 남는 단원과 이유(*)', '흥미로웠던 개념과 이유(*)'],
    rows: [['2026-12-01', '20201 가나다', A, B], ['2026-12-01', '20202 라마바', B, A]],
  };
  const detected = detectSurvey(t);
  update((w) => {
    w.survey = { fileName: 'a.xlsx', table: t, detected, useQuestions: detected.questions.map((q) => q.no), title: '통합과학2', common: false, firstSemester: '' };
    w.styleGuide = '처음 지침';
  });
}

let guides: string[] = [];
let asked: string[][] = [];
beforeEach(async () => {
  setMockDelay(0);
  setMock(false);
  guides = [];
  asked = [];
  setRealAi({ ...mockAi, draft: (a) => { guides.push(a.styleGuide); asked.push([...a.instructions]); return mockAi.draft(a); } });
  await clearAll();
  replaceState(emptyState());
  seed();
});
afterEach(() => {
  setRealAi(null);
  setMock(true);
});

/** 자리를 모두 차지해 두고, 돌려줄 함수를 냄 */
async function fillSeats(): Promise<() => void> {
  for (let i = 0; i < DRAFT_SEATS; i++) await draftSeats.take();
  return () => { for (let i = 0; i < DRAFT_SEATS; i++) draftSeats.leave(); };
}

describe('줄 서서 기다리는 학생', () => {
  it('기다리는 동안 바꾼 재료(쌓인 지시, 말투 지침)는 자리를 받은 뒤 읽어 새 것으로 씀', async () => {
    update((w) => void (student(w, 0).instruction = '처음 지시'));
    const free = await fillSeats();
    const p = runDraft('subj', work(), 0);
    await tick();
    expect(draftSeats.queued).toBe(1);
    expect(guides).toEqual([]);
    // 누른 그 자리에서 입력칸의 지시는 쌓여 있음
    expect(work().students['0']!.instructions).toEqual(['처음 지시']);
    update((w) => {
      w.styleGuide = '바꾼 지침';
      student(w, 0).instructions = ['바꾼 지시'];
    });
    free();
    await p;
    expect(asked[0]).toEqual(['바꾼 지시']);
    expect(guides.length).toBeGreaterThan(0);
    expect(guides.every((g) => g === '바꾼 지침')).toBe(true);
    expect(draftSeats.busy).toBe(0);
  });
  it('기다리는 동안 다른 작업을 열면(지금 작업이 닫히면) AI를 부르지 않고 자리를 돌려줌', async () => {
    const free = await fillSeats();
    const w = work();
    const p = runDraft('subj', w, 0);
    await tick();
    replaceState(emptyState());
    expect(workAlive(w)).toBe(false);
    free();
    expect(await p).toBe(false);
    expect(guides).toEqual([]);
    expect(draftSeats.busy).toBe(0);
    expect(draftSeats.queued).toBe(0);
  });
});
