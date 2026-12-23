import { expect, it } from 'vitest';
import { sampleDrafts } from '../../scripts/sample-drafts';
import '../../src/app/screens/work';
import { demoState } from '../../src/app/demo';
import { mountShell } from '../../src/app/router';
import { setInitial, setMemoryOnly, work } from '../../src/app/store';
import { batchOf } from '../../src/app/workLogic';

it('일괄 작성 단추와 제외 사유가 보이고(접수42) 왼쪽 학생 목록에서 학생을 누르면 바로 오른쪽에 그 학생이 나온다(접수53 2안)', () => {
  setMemoryOnly(true);
  setInitial(demoState());
  document.body.innerHTML = '<div id="app"></div>';
  mountShell(document.getElementById('app')!);
  const button = document.querySelector<HTMLButtonElement>('#batchBtn')!;
  expect(button.closest('[hidden], .hide')).toBeNull();
  expect(document.querySelector('#batchWhy')!.closest('[hidden], .hide')).toBeNull();
  expect(document.querySelector('#todo')!.textContent).toContain('전체 초안');
  expect(batchOf(work()).running).toBe(false);

  // 열고 닫는 학생 목록이 없고, 왼쪽 목록이 늘 보임
  expect(document.querySelector('details.work-strip')).toBeNull();
  const rail = document.querySelector<HTMLElement>('aside.stu-rail')!;
  expect(rail.contains(document.querySelector('#actions'))).toBe(false);
  document.querySelector<HTMLButtonElement>('[data-sort="todo"]')!.click();
  rail.querySelector<HTMLButtonElement>('[data-row="2"]')!.click();
  expect(work().selected).toBe(2);
  expect(document.querySelector('#rosterView')!.textContent).toContain('문제 많은 순');
  // 누른 학생에 초점이 남아 키보드로 이어서 고를 수 있음
  expect(document.activeElement).toBe(rail.querySelector('[data-row="2"]'));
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
