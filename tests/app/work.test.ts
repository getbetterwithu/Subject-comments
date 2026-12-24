import { describe, it, expect, beforeEach, vi } from 'vitest';
import '../../src/app/screens/work';
import { mountShell, show } from '../../src/app/router';
import { replaceState, emptyState, clearAll, update, work, state } from '../../src/app/store';
import { setMock } from '../../src/app/ai';
import { setMockDelay } from '../../src/app/mockAi';
import { detectSurvey } from '../../src/survey/detect';
import type { SheetTable } from '../../src/survey/types';

// 일괄 작성이 다시 켜진 경우의 기존 동작도 검증한다.
vi.mock('../../src/app/features', () => ({ SHOW_BATCH_DRAFT: true }));

const LONG = [
  '엘니뇨로 인한 기후 이상 뉴스를 여러 번 봤는데 원인과 결과를 인과관계에 맞춰 배우니 이해가 쉬웠다',
  '무역풍이 약해지면서 해수 온도가 바뀌고 그것이 다른 나라의 날씨까지 바꾼다는 점이 흥미로웠다',
  '깎아 놓은 사과가 갈색으로 변하는 현상을 찾아보고 레몬즙을 바르면 산화를 늦출 수 있다는 것도 알았다',
];
function table(): SheetTable {
  const headers = ['응답일시', '자신의 학번과 이름을 쓰시오.(*)', '기억에 남는 단원과 이유(*)', '흥미로웠던 개념과 이유(*)', '생활 속 사례(*)'];
  const rows = [
    ['2026-12-01', '20201 가나다', ...LONG],
    ['2026-12-01', '20202 라마바', '없음', '몰라요', '-'],
    ['2026-12-01', '20203 사아자', LONG[1]!, LONG[2]!, LONG[0]!],
    ['2026-12-01', '20204 차카타', LONG[2]!, LONG[0]!, LONG[1]!],
    ['2026-12-01', '20205', LONG[0]!, LONG[2]!, LONG[1]!],
  ];
  return { sheetName: 's', sheetNames: ['s'], headers, rows };
}
const wait = async (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
async function settle(): Promise<void> {
  for (let i = 0; i < 40; i++) await wait(0);
}
const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[];

describe('작업 표', () => {
  beforeEach(async () => {
    setMock(true);
    setMockDelay(0);
    await clearAll();
    replaceState(emptyState());
    const t = table();
    const detected = detectSurvey(t);
    update((w) => {
      w.survey = { fileName: 'a.xlsx', table: t, detected, useQuestions: detected.questions.map((q) => q.no), title: '통합과학2', common: true, firstSemester: '' };
    });
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.getElementById('app')!);
    show('work');
  });

  it('학생 줄과 첫 학생 상세가 보인다', () => {
    expect($$('#rows [data-row]').length).toBe(5);
    expect($('#detail .qa')?.children.length).toBe(3);
    expect($('#meta')?.textContent).toContain('5명');
    expect($('[data-act="draft"]')?.textContent).toBe('초안 만들기');
  });

  it('전체 초안: 끝난 학생부터 채우고, 응답이 부족한 학생은 만들지 않는다', async () => {
    expect($('#batchBtn')!.closest('[hidden], .hide')).toBeNull();
    $('[data-act="batch"]')!.click();
    expect(($('#batchBtn') as HTMLButtonElement).disabled).toBe(true);
    expect($('#batchLoad')?.textContent).toContain('AI가 초안을 쓰고 있어요');
    await settle();
    const w = work();
    const statuses = w.survey!.detected.students.map((s) => w.students[String(s.row)]?.status);
    expect(statuses).toEqual(['초안', '근거 부족', '초안', '초안', '초안']);
    expect(w.students['0']!.draft.length).toBeGreaterThan(10);
    expect(w.students['0']!.review).not.toBeNull();
    expect($('#batchLoad')?.classList.contains('hide')).toBe(true);
    expect(($('#batchBtn') as HTMLButtonElement).disabled).toBe(true);
    // 작업군48: 머리 줄과 진행 막대가 같은 기준(초안 완료·답이 모자람을 따로 셈)
    expect($('#meta')?.textContent).toContain('초안 완료 4');
    // 딥시크 검토: 막대 글에 두 숫자를 함께 보임
    expect($('#prog')?.textContent?.replace(/\s+/g, ' ')).toContain('4 · 답이 모자람 1 / 5');
    expect($('#meta')?.textContent).toContain('답이 모자람 1');
    expect($('#dr')).toBeTruthy();
    expect($$('#checks .rv-more .row').length).toBe(4);
  });

  it('초안을 고치면 바이트와 1단계 검수가 바로 바뀌고 저장된다', async () => {
    $('[data-act="draft"]')!.click();
    expect($('#detail .ai-load')).toBeTruthy();
    await settle();
    expect(($('[data-act="review"]') as HTMLButtonElement).disabled).toBe(true);
    const ta = $('#dr') as HTMLTextAreaElement;
    ta.value = '전국 대회에서 발표했다';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    expect(work().students['0']!.draft).toBe('전국 대회에서 발표했다');
    // 280: 이 설문은 「1·2학기 합산」이라 한도 표시는 1,500 +10% = 1,650(학교급과 상관없음)
    expect($('#drb')?.textContent).toContain('32 / 1,650');
    expect($('#checks')?.textContent).toContain('쓰면 안 되는 말');
    expect($('#checks')?.textContent).toContain('명사형 어미 아님');
    expect(($('[data-act="review"]') as HTMLButtonElement).disabled).toBe(false);
    expect($('#rows [data-row]')?.classList.contains('has')).toBe(true);
    expect($('#pills')?.textContent).toContain('확인할 곳');
    expect(document.activeElement === ta || $('#dr') === ta).toBe(true);
  });

  it('다시 만들기에 적은 지시가 저장되고 초안이 다시 만들어진다', async () => {
    $('[data-act="draft"]')!.click();
    await settle();
    const before = work().students['0']!.draft;
    const inst = $('#inst') as HTMLInputElement;
    inst.value = '더 짧게';
    inst.dispatchEvent(new Event('input', { bubbles: true }));
    expect(work().students['0']!.instruction).toBe('더 짧게');
    $('[data-act="draft"]')!.click();
    await settle();
    expect(work().students['0']!.draft).not.toBe(before);
    expect(work().students['0']!.instructions).toEqual(['더 짧게']);
    // 두 번째 지시는 앞 지시에 쌓임
    const inst2 = $('#inst') as HTMLInputElement;
    inst2.value = '협업 장면을 넣어';
    inst2.dispatchEvent(new Event('input', { bubbles: true }));
    $('[data-act="draft"]')!.click();
    await settle();
    expect(work().students['0']!.instructions).toEqual(['더 짧게', '협업 장면을 넣어']);
    expect(state().savedAt === null || typeof state().savedAt === 'string').toBe(true);
  });

  it('다른 학생을 누르면 상세가 바뀐다', () => {
    $$('#rows [data-row]')[1]!.click();
    expect(work().selected).toBe(1);
    expect($('#rows .sel')?.getAttribute('data-row')).toBe('1');
  });
});
