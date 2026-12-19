import { expect, it } from 'vitest';
import { sampleDrafts } from '../../scripts/sample-drafts';
import '../../src/app/screens/work';
import { demoState } from '../../src/app/demo';
import { mountShell } from '../../src/app/router';
import { setInitial, setMemoryOnly, work } from '../../src/app/store';
import { batchOf } from '../../src/app/workLogic';

it('시험 중 일괄 작성과 제외 사유는 숨기고 명렬을 열어 학생을 고르면 다시 접는다', () => {
  setMemoryOnly(true);
  setInitial(demoState());
  document.body.innerHTML = '<div id="app"></div>';
  mountShell(document.getElementById('app')!);
  const button = document.querySelector<HTMLButtonElement>('#batchBtn')!;
  expect(button.closest('[hidden]')).toBeTruthy();
  expect(button.disabled).toBe(true);
  expect(document.querySelector('#batchWhy')!.closest('[hidden]')).toBeTruthy();
  expect(document.querySelector('#todo')!.textContent).not.toContain('전체 초안');
  button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  expect(batchOf(work()).running).toBe(false);

  const roster = document.querySelector<HTMLDetailsElement>('details.work-strip')!;
  const summary = roster.querySelector('summary')!;
  expect(roster.open).toBe(false);
  expect(roster.contains(document.querySelector('#actions'))).toBe(false);
  summary.click();
  roster.querySelector<HTMLButtonElement>('[data-sort="todo"]')!.click();
  expect(roster.open).toBe(true);
  roster.querySelector<HTMLButtonElement>('[data-row="2"]')!.click();
  expect(work().selected).toBe(2);
  expect(roster.open).toBe(false);
  expect(summary.textContent).toContain('문제 많은 순');
  expect(document.activeElement).toBe(summary);
  expect(document.querySelector('[data-act="draft"]')).toBeTruthy();
});

it.each([3, 4, 5])('무작위 %i명만 작성하고 중복·이름·학번 없이 번호와 초안을 출력한다', async (count) => {
  const source = await sampleDrafts(count);
  const page = new DOMParser().parseFromString(source, 'text/html');
  const numbers = [...page.querySelectorAll('article h2')].map((el) => el.textContent);
  expect(numbers).toHaveLength(count);
  expect(new Set(numbers).size).toBe(count);
  const drafts = Object.entries(work().students).filter(([, s]) => s.draft);
  expect(drafts).toHaveLength(count);
  for (const [row, draft] of drafts) {
    const i = numbers.indexOf(`${Number(row) + 1}번`);
    expect(page.querySelectorAll('article p')[i]?.textContent === draft.draft).toBe(true);
  }
  const ids = work().survey!.detected.students.flatMap((s) => [s.name, s.studentId]);
  expect(ids.some((v) => v && source.includes(v))).toBe(false);
  expect(page.querySelector('script,[src],[href]')).toBeNull();
});

it.each([2, 6])('시험 범위 밖인 %i명은 작성하지 않는다', async (count) => {
  await expect(sampleDrafts(count)).rejects.toThrow('3~5명');
});
