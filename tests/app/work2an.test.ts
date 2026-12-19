// 작업 표 2안: 학생 목록을 위쪽 띠로, 상세는 전체 폭, 안쪽 스크롤 없이 페이지 스크롤 하나,
// 이전·다음·확인 완료 줄은 화면 위에 붙어 따라옴, 초안이 없는 학생은 확인 완료를 켤 수 없음. 합성 자료만 씀.
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import '../../src/app/screens/work';
import { mountShell, show } from '../../src/app/router';
import { clearAll, emptyState, replaceState, update, work, student } from '../../src/app/store';
import { setMock } from '../../src/app/ai';
import { setMockDelay } from '../../src/app/mockAi';
import type { Work } from '../../src/types';

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[];
const CSS = fs.readFileSync('src/app/styles.claude.css', 'utf8');
const LONG = '철이 녹스는 산화 반응을 실험으로 관찰하고 원리를 정리함';

function survey(n: number): NonNullable<Work['survey']> {
  const students = Array.from({ length: n }, (_, i) => ({ row: i, studentId: `9020${i + 1}`, name: `학생${i + 1}`, answers: { 1: LONG } }));
  return {
    fileName: 'sample.xlsx',
    table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '활동'], rows: students.map((s) => [s.studentId, s.name, s.answers[1]]) },
    detected: { columns: [], questions: [{ no: 1, col: 2, title: '활동', short: false }], students, missingIdentity: false },
    useQuestions: [1],
    title: '통합과학',
    common: false,
    firstSemester: '',
  } as never;
}

beforeEach(async () => {
  await clearAll();
  replaceState(emptyState());
  setMock(true);
  setMockDelay(0);
  document.body.innerHTML = '<div id="app"></div>';
  mountShell(document.getElementById('app')!);
  update((w) => {
    w.survey = survey(30);
    for (const r of [0, 2]) {
      const st = student(w, r);
      st.draft = '산화 반응을 관찰함.';
      st.status = '초안';
      st.review = [{ stage: 2, quote: '관찰함', message: '구체적인 장면 넣기' }];
      st.reviewedDraft = st.draft;
    }
    w.selected = 0;
  });
  show('work');
});

describe('작업 표 2안 배치', () => {
  it('학생 목록은 상세 위쪽 띠(옆 기둥 아님)에 있고, 걸러 보기·정렬도 띠 안', () => {
    const strip = $('.work-strip')!;
    expect(strip).not.toBeNull();
    expect($('aside.work-roster-panel')).toBeNull();
    expect(strip.contains($('#rows'))).toBe(true);
    expect(strip.contains($('#filters'))).toBe(true);
    expect(strip.contains($('#sort'))).toBe(true);
    const col = $('.detail-col')!;
    // 띠가 상세보다 앞(위)에 있고, 둘은 같은 세로 쌓기 안
    expect(strip.parentElement).toBe(col.parentElement);
    expect(strip.parentElement!.classList.contains('work-stack')).toBe(true);
    expect(strip.compareDocumentPosition(col) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect($$('#rows [data-row]')).toHaveLength(30);
    expect(CSS).toMatch(/\.work-stack\{display:flex;flex-direction:column/);
  });

  it('학생 띠는 칸 안 스크롤 없이 모두 보임(줄을 더 씀)', () => {
    expect(CSS).toMatch(/\.work-strip \.roster,\.work-strip #rows\{display:grid;grid-template-columns:repeat\(auto-fill,minmax\(168px,1fr\)\);gap:6px;max-height:none;overflow:visible/);
    // 좁은 폭(640px 이하)에서도 칸을 줄여 줄바꿈
    expect(CSS).toMatch(/@media \(max-width:640px\)\{\s*\.work-strip\{padding:10px\}\s*\.work-strip \.roster,\.work-strip #rows\{grid-template-columns:repeat\(auto-fill,minmax\(132px,1fr\)\)\}/);
  });

  it('초안 칸은 칸 안 스크롤 없이 글 길이만큼 늘고, 다시 만들기 지시는 초안 바로 곁에, 검수는 초안 아래에 있음', () => {
    const dr = $('#dr') as HTMLTextAreaElement;
    expect(dr).not.toBeNull();
    expect(CSS).toMatch(/textarea\.draft#dr\{overflow-y:hidden;resize:none\}/);
    expect(dr.style.height).toMatch(/px$/);
    expect(dr.closest('.duo')).not.toBeNull();
    expect(CSS).toMatch(/\.work-stack \.duo\{grid-template-columns:minmax\(0,4fr\) minmax\(0,8fr\)\}/);
    const col = dr.closest('.draft-col')!;
    expect(col).not.toBeNull();
    expect(col.contains($('#inst'))).toBe(true);
    const below = $('.work-detail-card .below')!;
    expect(below.children).toHaveLength(1);
    expect(below.children[0]!.contains($('#checks'))).toBe(true);
    expect($('.duo')!.contains($('#checks'))).toBe(false);
  });

  it('이전·다음·확인 완료 줄은 화면 위에 붙어 따라오고 지금 학생 이름을 보임', () => {
    const bar = $('#actions')!;
    expect(bar.classList.contains('student-bar')).toBe(true);
    expect(bar.querySelector('.who')?.textContent).toBe('학생1');
    expect(CSS).toMatch(/\.work-stack \.student-bar\{position:sticky;top:8px/);
  });

  it('초안이 없는 학생은 「확인 완료」가 꺼지고 까닭을 보임, 눌러도 수가 오르지 않음', () => {
    $('#rows [data-row="1"]')!.click();
    const btn = $('#actions [data-act="seen"]') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect($('#seenWhy')?.textContent).toBe('초안이 없어 확인할 수 없습니다');
    expect(btn.getAttribute('aria-describedby')).toBe('seenWhy');
    btn.disabled = false; // 꺼진 단추를 억지로 눌러도
    btn.click();
    expect(student(work(), 1).seen).toBeUndefined();
    expect($('.actionbar-prog')?.textContent).toContain('확인 완료 0 /');
    // 초안이 있는 학생은 그대로 켜고 끔
    $('#rows [data-row="0"]')!.click();
    const on = $('#actions [data-act="seen"]') as HTMLButtonElement;
    expect(on.disabled).toBe(false);
    expect($('#seenWhy')).toBeNull();
    on.click();
    expect(student(work(), 0).seen).toBe(true);
    expect($('.actionbar-prog')?.textContent).toContain('확인 완료 1 /');
  });

  it('기존 기능 그대로: 걸러 보기·정렬·키보드 이전·다음·칩 눌러 이동', () => {
    $('[data-f="rv"]')!.click();
    expect($('[data-f="rv"]')!.getAttribute('aria-pressed')).toBe('true');
    expect($$('#rows .tile:not(.dim)').map((b) => b.dataset.row)).toEqual(['0', '2']);
    $('[data-sort="todo"]')!.click();
    expect($$('#rows [data-row]')[0]!.dataset.row).toBe('0');
    // 걸러 본 학생 안에서 → 로 다음
    $('.work')!.parentElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(work().selected).toBe(2);
    $('[data-act="prev"]')!.click();
    expect(work().selected).toBe(0);
    // 띠의 「확인할 곳」 칩을 누르면 그 학생으로 옮기고 검수 칸 강조
    $('#rows [data-row="2"] [data-goto="checks"]')!.click();
    expect(work().selected).toBe(2);
    expect($$('#checks .row.hl').length).toBeGreaterThan(0);
  });
});
