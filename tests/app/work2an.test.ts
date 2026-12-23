// 작업 표: 접수53 2안(왼쪽 아주 좁은 학급별 학생 목록 + 넓은 오른쪽 상세). 목록은 따로 스크롤되고 위에 붙음.
// 이전·다음 줄은 화면 위에 붙어 따라옴. 합성 자료만 씀.
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import '../../src/app/screens/work';
import { mountShell, show } from '../../src/app/router';
import { clearAll, emptyState, replaceState, update, work, student } from '../../src/app/store';
import { setMock } from '../../src/app/ai';
import { setMockDelay } from '../../src/app/mockAi';
import type { Work } from '../../src/types';
import { classGroups, dotState, reviewInfo, type StudentInfo } from '../../src/app/screens/work.logic';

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
  it('접수53 2안: 학생 목록은 왼쪽 아주 좁은 기둥, 상세는 그 오른쪽 넓은 칸(열고 닫는 목록 없음)', () => {
    expect($('details.work-strip')).toBeNull();
    const rail = $('aside.stu-rail')!;
    expect(rail).not.toBeNull();
    expect(rail.contains($('#rows'))).toBe(true);
    const col = $('.detail-col')!;
    expect(rail.parentElement).toBe(col.parentElement);
    expect(rail.parentElement!.classList.contains('work-split')).toBe(true);
    expect(rail.compareDocumentPosition(col) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect($$('#rows [data-row]')).toHaveLength(30);
    // 걸러 보기·정렬은 목록 위쪽 도구 줄에(좁은 기둥에 넣지 않음)
    expect(rail.contains($('#filters'))).toBe(false);
    expect($('.work-tools')!.contains($('#filters'))).toBe(true);
    expect($('.work-tools')!.contains($('#sort'))).toBe(true);
    // 목록 한 줄은 학번·이름·점만 보임
    const tile = $('#rows [data-row="0"]')!;
    expect(tile.querySelector('.stu-id')?.textContent).toBe('90201');
    expect(tile.querySelector('.stu-nm')?.textContent).toBe('학생1');
    expect(tile.querySelector('.stu-dot')).not.toBeNull();
    expect(tile.querySelector('.stu-st')?.classList.contains('sr-only')).toBe(true);
  });

  it('목록 폭 164px(좁은 화면 148px), 위에 붙고 따로 스크롤, 오른쪽 상세 폭은 줄지 않게 작업 표를 넓힘', () => {
    expect(CSS).toMatch(/\.work-split\{display:grid;grid-template-columns:164px minmax\(0,1fr\)/);
    expect(CSS).toMatch(/@media \(max-width:1100px\)\{\s*\.work-split\{grid-template-columns:148px minmax\(0,1fr\)/);
    expect(CSS).toMatch(/\.stu-rail\{position:sticky;top:8px;max-height:calc\(100vh - 16px\);overflow-y:auto/);
    expect(CSS).toMatch(/\.app-top \.work \.rv\{max-width:1420px\}/);
  });

  it('학생마다 상태 점: 꼭 고칠 것 남음 빨강 / 보면 좋은 것 남음 주황 / 없음 초록 / 초안 없음 회색', () => {
    expect($('#rows [data-row="0"]')!.dataset.dot).toBe('should');
    expect($('#rows [data-row="1"]')!.dataset.dot).toBe('none');
    update((w) => {
      const st = student(w, 0);
      st.review = [{ stage: 3, quote: '관찰함', message: '응답에 없는 말' }];
      const ok = student(w, 3);
      ok.draft = '철이 녹스는 산화 반응을 실험으로 관찰함.';
      ok.status = '초안';
      ok.review = [];
      ok.reviewedDraft = ok.draft;
    });
    show('work');
    expect($('#rows [data-row="0"]')!.dataset.dot).toBe('must');
    expect($('#rows [data-row="0"] .stu-dot')!.classList.contains('dot-must')).toBe(true);
    const infos = reviewInfo('subj', work());
    expect(dotState(infos[3]!)).toBe(infos[3]!.todo ? 'should' : 'ok');
    expect(CSS).toMatch(/\.dot-must\{background:var\(--danger\)\}/);
    expect(CSS).toMatch(/\.dot-should\{background:var\(--warn\)\}/);
    expect(CSS).toMatch(/\.dot-ok\{background:var\(--ok\)\}/);
    expect(CSS).toMatch(/\.dot-none\{background:var\(--line-strong\)\}/);
  });

  it('학급별 묶음: 반 칸 → 학번 앞자리 → 한 묶음, 묶음 위에 학급 이름과 인원', () => {
    const info = (row: number, studentId: string): StudentInfo => ({ s: { row, studentId, name: '', answers: {} } } as unknown as StudentInfo);
    const w = work();
    // 학번(10101 꼴)으로 학년·반
    const byId = classGroups(w, [info(0, '10201'), info(1, '10101'), info(2, '10102')]);
    expect(byId.map((g) => [g.label, g.items.map((i) => i.s.row)])).toEqual([['1학년 1반', [1, 2]], ['1학년 2반', [0]]]);
    // 학번 꼴이 아니면 앞자리로, 학급을 모르는 학생은 맨 뒤
    const byHead = classGroups(w, [info(0, '9020101'), info(1, ''), info(2, '9020102')]);
    expect(byHead.map((g) => [g.label, g.items.length])).toEqual([['학번 90201…', 2], ['학급 모름', 1]]);
    // 아무 정보도 없으면 한 묶음
    expect(classGroups(w, [info(0, ''), info(1, '')]).map((g) => g.label)).toEqual(['전체']);
    // 반 칸이 있으면 그 값으로
    const wc = { survey: { detected: { columns: [{ col: 0, role: 'grade' }, { col: 1, role: 'class' }] }, table: { rows: [['2', '3반'], ['2', '1']] } } } as unknown as Work;
    expect(classGroups(wc, [info(0, ''), info(1, '')]).map((g) => g.label)).toEqual(['2학년 1반', '2학년 3반']);
    // 화면: 묶음 머리에 학급 이름과 인원
    // (이 합성 학번은 90201~90209와 902010~902030이라 앞자리로 두 묶음)
    expect($$('#rows .cls-label').map((x) => x.textContent)).toEqual(['학번 902…9명', '학번 9020…21명']);
    expect($$('#rows .cls-group').map((g) => g.querySelectorAll('[data-row]').length)).toEqual([9, 21]);
    expect($('#railHead')!.textContent).toContain('학생 30명');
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

  it('접수53: 「확인 완료」 단추가 없고, 확인할 곳이 남은 학생 수만 보임', () => {
    $('#rows [data-row="1"]')!.click();
    expect($('#actions [data-act="seen"]')).toBeNull();
    expect($('.actionbar-prog')?.textContent).toMatch(/^확인할 곳이 남은 학생/);
  });

  it('기존 기능 그대로: 걸러 보기·정렬·키보드 이전·다음·학생 눌러 이동', () => {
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
    // 왼쪽 목록에서 학생을 누르면 바로 그 학생, 상세 머리의 「확인할 곳」 칩으로 검수 칸 강조
    $('#rows [data-row="2"]')!.click();
    expect(work().selected).toBe(2);
    $('#pills [data-goto="checks"]')!.click();
    expect($$('#checks .row.hl').length).toBeGreaterThan(0);
  });
});
