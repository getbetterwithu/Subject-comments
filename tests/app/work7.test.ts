// 접수7 작업 표 화면 개편(7-1 수정 창 초안 곁으로 · 7-2 학생 응답 접기+드러난 역량과 판단 위(170에서 이름 바꿈) · 7-3 수정 이력 누적). 합성 자료만 씀.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import '../../src/app/screens/work';
import { mountShell, show } from '../../src/app/router';
import { clearAll, emptyState, replaceState, update, work, student, exportJson, importJson, state } from '../../src/app/store';
import { setMock, setRealAi, type AiTasks } from '../../src/app/ai';
import { setMockDelay } from '../../src/app/mockAi';
import { appendDraftHistory, draftHistoryOf, syncHistoryAfterRun } from '../../src/app/screens/work.logic';
import { demoState } from '../../src/app/demo';

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[];
const flush = async (n = 20): Promise<void> => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};

function setupDemo(): void {
  const s = demoState();
  replaceState(s);
  update((w) => {
    w.selected = w.survey!.detected.students[0]!.row;
    const st = student(w, w.selected);
    st.draft = '생태계의 생산자, 소비자, 분해자의 역할을 구분하고 환경 보전 포스터로 표현함.';
    st.status = '초안';
    st.comps = [
      { name: '개념의 정확성', reason: '세균을 분해자로 구분해 설명함', questions: [3] },
      { name: '표현력', reason: '환경 문제를 그림으로 전달하고자 함', questions: [6, 7] },
    ];
    st.picked = ['개념의 정확성', '표현력'];
    st.review = [];
    st.reviewedDraft = st.draft;
  });
  document.body.innerHTML = '<div id="app"></div>';
  mountShell(document.getElementById('app')!);
  show('work');
}

beforeEach(async () => {
  await clearAll();
  setMock(true);
  setMockDelay(0);
  setupDemo();
});
afterEach(() => {
  setRealAi(null);
  setMock(true);
});

describe('7-1: 초안 수정 창을 초안 바로 곁으로', () => {
  it('다시 만들기 지시 칸이 초안(.draft-col) 바로 아래에 있고 검수(.below)보다 앞이며 설명 문장이 없음', () => {
    const dr = $('#dr')!;
    const inst = $('#inst')!;
    const checks = $('#checks')!;
    const col = dr.closest('.draft-col')!;
    expect(col).not.toBeNull();
    expect(col.contains(inst)).toBe(true);
    expect($('.below')!.contains(inst)).toBe(false);
    expect($('.below')!.contains(checks)).toBe(true);
    // 문서 순서: 초안 -> 다시 만들기 지시 -> 검수
    expect(dr.compareDocumentPosition(inst) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(inst.compareDocumentPosition(checks) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // 사용법 설명 문장 금지
    expect($('.redo-help')).toBeNull();
    expect($('label[for="inst"]')?.textContent).toBe('다시 만들기 지시');
  });
});

describe('7-2: 왼쪽 드러난 역량과 판단(위) + 학생 응답 기본 접힘(아래)', () => {
  it('「드러난 역량과 판단」 카드(제목·요약·응답 번호)가 학생 응답 접기보다 위에 있고, 학생 응답은 기본 접힘', () => {
    const ev = $('.duo .ev')!;
    const why = ev.querySelector('.why')!;
    const fold = ev.querySelector('#qaFold') as HTMLDetailsElement;
    expect(why).not.toBeNull();
    expect(fold).not.toBeNull();
    expect(fold.tagName).toBe('DETAILS');
    expect(fold.open).toBe(false);
    // 순서: 드러난 역량과 판단 -> 학생 응답
    expect(ev.querySelector('.sec .label')?.textContent).toBe('드러난 역량과 판단');
    expect(why.compareDocumentPosition(fold) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // 연결 카드 내용(제목·요약·응답 번호)
    const cards = $$('.ev .why p');
    expect(cards).toHaveLength(2);
    expect(cards[0]!.textContent).toContain('개념의 정확성');
    expect(cards[0]!.textContent).toContain('세균을 분해자로 구분해 설명함');
    expect(cards[0]!.textContent).toContain('3번');
    expect(cards[1]!.textContent).toContain('6, 7번');
    // 둘 다 글에 넣은 역량이면 「글에 넣지 않음」 표시가 없음
    expect(cards.some((c) => c.textContent!.includes('글에 넣지 않음'))).toBe(false);
    // 학생 응답 summary와 본문
    expect(fold.querySelector('summary')?.textContent).toContain('학생 응답');
    expect(fold.querySelectorAll('.qa > div').length).toBeGreaterThan(0);
  });

  it('199: 글에 쓴 역량(판단)과 쓰지 않은 역량(근거 한 줄)을 나누어, 쓰지 않은 쪽에 「글에 넣지 않음」을 붙이고 뒤에 둠', () => {
    update((w) => void (student(w, w.selected!).picked = ['표현력']));
    show('work');
    const cards = $$('.ev .why p');
    expect(cards[0]!.textContent).toContain('표현력');
    expect(cards[0]!.textContent).not.toContain('글에 넣지 않음');
    expect(cards[1]!.textContent).toContain('개념의 정확성');
    expect(cards[1]!.textContent).toContain('글에 넣지 않음');
  });

  it('학생 응답 펼침 상태는 같은 학생 재그리기에서는 유지되고, 다른 학생은 기본 접힘', () => {
    const fold = $('#qaFold') as HTMLDetailsElement;
    fold.open = true;
    fold.dispatchEvent(new Event('toggle'));
    // 활동 추가 후 다시 그려도 현재 학생 펼침 유지
    update((w) => void (w.activities = ['발표']));
    show('work');
    expect(($('#qaFold') as HTMLDetailsElement).open).toBe(true);
    // 다른 학생으로 옮기면 기본 접힘
    const rows = $$('#rows [data-row]');
    rows[1]!.click();
    expect(($('#qaFold') as HTMLDetailsElement).open).toBe(false);
  });
});

describe('7-3: 초안 수정 이력 누적(최신이 위, 오래된 것이 아래)', () => {
  it('요청 1 -> 수정본 1 -> 요청 2 -> 수정본 2가 누적되고 최신이 위, 이전 초안이 사라지지 않음', async () => {
    const drafts = [
      '수정본 1: 생태계 분해자 역할을 간결하게 정리함.',
      '수정본 2: 생태계 분해자 역할을 모둠 활동과 함께 정리함.',
    ];
    let idx = 0;
    setMock(false);
    setRealAi({
      keywords: async () => [],
      virtualStudents: async () => [],
      sentencePair: async () => ['a', 'b'],
      styleGuide: async () => '',
      columnRoles: async ({ detected }) => detected,
      draft: async () => ({
        enough: true,
        comps: [{ name: '개념의 정확성', reason: '세균을 분해자로 구분함', questions: [3] }],
        picked: ['개념의 정확성'],
        draft: drafts[idx++] ?? drafts[drafts.length - 1]!,
      }),
      review: async () => [],
    } satisfies AiTasks);

    const w = work();
    const row = w.selected!;
    const initialDraft = student(w, row).draft;
    // 아직 수정 전에는 이력 칸 없음
    expect($('#history')).toBeNull();

    // 1차 수정 요청
    const inst1 = $('#inst') as HTMLInputElement;
    inst1.value = '더 짧게';
    inst1.dispatchEvent(new Event('input', { bubbles: true }));
    $('[data-act="draft"]')!.click();
    await flush();

    // 2차 수정 요청
    const inst2 = $('#inst') as HTMLInputElement;
    inst2.value = '모둠 장면을 넣어';
    inst2.dispatchEvent(new Event('input', { bubbles: true }));
    $('[data-act="draft"]')!.click();
    await flush();

    const hist = student(w, row).history!;
    expect(hist).toHaveLength(3);
    expect(hist.map((h) => [h.kind, h.request, h.draft])).toEqual([
      ['initial', '', initialDraft],
      ['redo', '더 짧게', drafts[0]],
      ['redo', '모둠 장면을 넣어', drafts[1]],
    ]);

    // 화면 표시: 최신(3차)이 맨 위, 오래된(1차)이 맨 아래
    const items = $$('#history .hist-item');
    expect(items).toHaveLength(3);
    expect(items[0]!.dataset.step).toBe('3');
    expect(items[0]!.classList.contains('is-latest')).toBe(true);
    expect(items[0]!.textContent).toContain('최신');
    expect(items[0]!.textContent).toContain('모둠 장면을 넣어');
    expect(items[0]!.textContent).toContain(drafts[1]);

    expect(items[1]!.dataset.step).toBe('2');
    expect(items[1]!.textContent).toContain('더 짧게');
    expect(items[1]!.textContent).toContain(drafts[0]);

    expect(items[2]!.dataset.step).toBe('1');
    expect(items[2]!.textContent).toContain('처음 초안');
    expect(items[2]!.textContent).toContain(initialDraft);
  });

  it('자동 수정(7-6) 이력이 있으면 「자동 수정」으로 함께 누적 표시됨', () => {
    const w = work();
    const row = w.selected!;
    update((wk) => {
      const st = student(wk, row);
      appendDraftHistory(st, { kind: 'initial', request: '', draft: '초기 초안임.', at: '2026-12-19T01:00:00.000Z' });
      appendDraftHistory(st, { kind: 'auto', request: '기재요령 1건 자동 수정', draft: '자동 수정된 초안임.', at: '2026-12-19T01:00:05.000Z' });
      st.draft = '자동 수정된 초안임.';
    });
    show('work');
    const items = $$('#history .hist-item');
    expect(items).toHaveLength(2);
    expect(items[0]!.dataset.kind).toBe('auto');
    expect(items[0]!.textContent).toContain('자동 수정');
    expect(items[0]!.textContent).toContain('기재요령 1건 자동 수정');
    expect(items[1]!.dataset.kind).toBe('initial');
  });

  it('직접 수정한 뒤 다시 만들기 시 직접 수정본도 이력에 보존되고, 되돌리기도 기록됨', async () => {
    const w = work();
    const row = w.selected!;
    const ta = $('#dr') as HTMLTextAreaElement;
    ta.value = '교사가 직접 고친 초안임.';
    ta.dispatchEvent(new Event('input', { bubbles: true }));

    const inst = $('#inst') as HTMLInputElement;
    inst.value = '간결하게';
    inst.dispatchEvent(new Event('input', { bubbles: true }));
    $('[data-act="draft"]')!.click();
    await flush();

    const histAfterRedo = student(w, row).history!;
    expect(histAfterRedo[0]!.draft).toBe('교사가 직접 고친 초안임.');
    expect(histAfterRedo[histAfterRedo.length - 1]!.request).toBe('간결하게');

    $('[data-act="restore"]')!.click();
    const histAfterRestore = student(w, row).history!;
    expect(histAfterRestore[histAfterRestore.length - 1]!.kind).toBe('restore');
    expect(histAfterRestore[histAfterRestore.length - 1]!.draft).toBe('교사가 직접 고친 초안임.');
  });

  it('workLogic이 이미 이력을 넣은 경우 syncHistoryAfterRun은 중복 추가하지 않음', () => {
    const st = student(work(), work().selected!);
    st.history = [
      { kind: 'initial', request: '', draft: '1차 초안임.', at: '2026-12-19T01:00:00.000Z' },
      { kind: 'auto', request: '자동 수정 1건', draft: '2차 자동 수정본임.', at: '2026-12-19T01:00:02.000Z' },
    ];
    st.draft = '2차 자동 수정본임.';
    const added = syncHistoryAfterRun(st, { beforeDraft: '1차 초안임.', beforeLen: 1, hadDraft: true, request: '' });
    expect(added).toBe(false);
    expect(st.history).toHaveLength(2);
  });

  it('저장·불러오기(exportJson/importJson)에서 수정 이력이 보존되고, 예전 저장본(prevDraft만 있음)도 호환됨', () => {
    const w = work();
    const row = w.selected!;
    update((wk) => {
      const st = student(wk, row);
      st.history = [
        { kind: 'initial', request: '', draft: '첫 초안임.', at: '2026-12-19T01:00:00.000Z' },
        { kind: 'redo', request: '짧게', draft: '둘째 초안임.', at: '2026-12-19T01:01:00.000Z' },
      ];
      st.draft = '둘째 초안임.';
    });
    const saved = exportJson();
    replaceState(emptyState());
    importJson(saved);
    const loaded = state().works.subj.students[String(row)]!;
    expect(loaded.history).toHaveLength(2);
    expect(loaded.history![1]!.request).toBe('짧게');

    // 예전 저장본(history 없음, prevDraft만 있음)
    const legacy = JSON.parse(saved);
    delete legacy.works.subj.students[String(row)].history;
    legacy.works.subj.students[String(row)].prevDraft = '예전 초안임.';
    importJson(JSON.stringify(legacy));
    const legacySt = state().works.subj.students[String(row)]!;
    expect(legacySt.history).toBeUndefined();
    expect(draftHistoryOf(legacySt).map((h) => h.draft)).toEqual(['예전 초안임.', '둘째 초안임.']);
  });
});
