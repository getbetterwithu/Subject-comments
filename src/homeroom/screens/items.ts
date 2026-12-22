/**
 * 종합의견 2단계 「항목·메모」(시안 15 1안). 왼쪽 학생 목록, 가운데 그 학생의 답 카드(처음엔 모두 고른 상태, 누르면 빼고 다시 누르면 고름), 오른쪽 관찰 메모.
 * 고를 때마다, 메모 칸을 떠날 때마다 서버(patchStudent)에 저장한다. 모양은 세특 작업 표(work-layout·roster·tile)와 고르는 카드(pr-opt)를 쓴다.
 */
import '../../app/screens/pairs.css';
import './hr.css';
import { registerScreen, setStepNext, type Screen } from '../../app/router';
import { html, on, type Safe } from '../../app/ui';
import type { StudentView, Summary } from '../api';
import { act, banner, forgetFailed, hr, hrCall, loadStudent, notReady, redrawer } from './hrState';

type Row = Summary['students'][number];
type Filter = 'all' | 'few' | 'memo';

let filter: Filter = 'all';
let search = '';

const matches = (s: Row): boolean => {
  if (filter === 'few' && !s.fewAnswers) return false;
  if (filter === 'memo' && !s.hasMemo) return false;
  const q = search.trim().toLowerCase();
  return !q || s.no.toLowerCase().includes(q) || s.name.toLowerCase().includes(q);
};

function tile(s: Row, active: boolean): Safe {
  return html`<button type="button" class="tile${active ? ' sel' : ''}${s.fewAnswers ? ' thin' : ''}" data-stu="${s.id}" aria-pressed="${active ? 'true' : 'false'}"><span class="stu-nm">${s.no} ${s.name}</span>${
    s.fewAnswers ? html`<span class="chip warn stu-st">근거 부족</span>` : html`<span class="chip stu-st">${s.picked}개</span>`
  }</button>`;
}

/** 답 카드 아래 줄: 역량 이름 · 짧은 답 · 뺀 답 */
const footOf = (it: StudentView['items'][number]): string =>
  [it.competency || (it.selected ? '고름' : ''), it.lowEffort ? '짧은 답' : '', it.selected ? '' : '뺀 답'].filter(Boolean).join(' · ');

function itemCards(s: StudentView): Safe {
  if (!s.items.length) {
    return html`<div class="card soft"><strong>설문 응답이 비어 있습니다.</strong><p class="rk-note">보신 모습이 있으면 관찰 메모에 적어 주세요. 비워 두면 「근거 부족」으로 표시합니다.</p></div>`;
  }
  return html`<div class="hr-picks">${s.items.map(
    (it) => html`<button type="button" class="pr-opt${it.selected ? ' on' : it.blocked ? '' : ' off'}${it.lowEffort ? ' hr-low' : ''}" data-item="${it.id}" aria-pressed="${it.selected ? 'true' : 'false'}" ${it.blocked ? 'disabled' : ''}>
        <span class="pick-mark" aria-hidden="true">✓</span>
        <span class="pr-text">${it.text}</span>
        <span class="pr-foot">${it.blocked ? '개인 사정이 적혀 AI로 보내지 않음' : footOf(it)}</span>
      </button>`,
  )}</div>`;
}

function detail(s: StudentView, idx: number, total: number, showPrev: boolean): Safe {
  const pickable = s.items.filter((it) => !it.blocked);
  const allOn = pickable.length > 0 && pickable.every((it) => it.selected);
  const noneOn = !s.items.some((it) => it.selected);
  const memoBlocks = s.memo.messages.filter((m) => m.level === 'block');
  return html`<div class="hr-split">
      <section class="work-detail-card">
        <div class="title-row">
          <h3 class="h3">${s.no} ${s.name}</h3>
          ${s.fewAnswers ? html`<span class="chip warn">근거 부족</span>` : ''}
          <span style="flex:1"></span>
          <button type="button" class="btn sm" data-act="all" ${allOn || !pickable.length ? 'disabled' : ''}>일괄 선택</button>
          <button type="button" class="btn sm" data-act="none" ${noneOn ? 'disabled' : ''}>일괄 선택 해제</button>
        </div>
        <p class="rk-note">학생의 응답은 모두 선택된 상태입니다. 선생님이 판단하실 때 해당하지 않는 내용은 제외시켜 주세요.</p>
        ${s.problem ? html`<p class="err">${s.problem}</p>` : ''}
        ${itemCards(s)}
      </section>
      <aside class="card">
        <h3 class="rk-title">관찰 메모 <span class="opt-tag">선택</span></h3>
        <textarea class="big" id="hrMemo" rows="3" placeholder="직접 보신 일이 있으면 적어 주세요.">${s.memo.text}</textarea>
        ${memoBlocks.map((m) => html`<p class="err">${m.text}</p>`)}
        ${showPrev
          ? html`<div style="margin-top:12px">
              <div class="title-row"><strong>이미 적은 다른 학기 글</strong><span class="chip ${s.existing.problem ? 'warn' : 'acc'}">남은 분량 약 ${s.existing.remainChars}자</span></div>
              <textarea class="big" id="hrPrev" rows="2" placeholder="있으면 붙여 넣으세요.">${s.existing.text}</textarea>
              ${s.existing.problem ? html`<p class="err">${s.existing.problem}</p>` : ''}
            </div>`
          : ''}
        <div class="btns" style="margin-top:12px;justify-content:space-between">
          <button type="button" class="btn sm" data-act="prev" ${idx <= 0 ? 'disabled' : ''}>← 이전 학생</button>
          <button type="button" class="btn sm" data-act="next" ${idx < 0 || idx >= total - 1 ? 'disabled' : ''}>다음 학생 →</button>
        </div>
      </aside>
    </div>`;
}

function render(root: HTMLElement): void {
  view.bind(root);
  root.classList.add('body');
  hr.draftsAuto = false;
  const title = html`<h2 class="h2">초안에 쓸 답 고르기</h2>`;
  const wait = notReady(view.redraw);
  if (wait) {
    setStepNext({ why: '반 자료를 불러온 뒤 고를 수 있습니다' });
    root.innerHTML = html`${title}${wait}`.s;
    return;
  }
  const cv = hr.cv!;
  const sum = cv.summary;
  const list = sum.students;
  if (!list.length) {
    setStepNext({ why: '학생 응답을 올린 뒤 고를 수 있습니다' });
    root.innerHTML = html`${title}${banner()}<div class="card"><h3 class="h3">학생 응답이 없습니다</h3><p class="lead">1단계 「응답 올리기」에서 설문 응답을 올리면 여기에서 학생마다 초안에 쓸 답을 고를 수 있습니다.</p></div>`.s;
    return;
  }
  const pending = sum.counts7?.pending ?? 0;
  setStepNext(pending ? { note: `다음 단계로 가면 아직 초안이 없는 ${pending}명의 초안을 한꺼번에 만듭니다` } : {});

  if (!hr.itemsStudent || !list.some((s) => s.id === hr.itemsStudent)) hr.itemsStudent = list[0]!.id;
  const activeId = hr.itemsStudent;
  const shown = list.filter(matches);
  const s = hr.students.get(activeId);
  if (!s) void loadStudent(activeId, view.redraw);
  const idx = list.findIndex((x) => x.id === activeId);
  const c6 = sum.counts6;
  const showPrev = cv.settings.hasPrevTerm === 'some' || !!s?.existing.text.trim();
  const seg = (id: Filter, label: string, n: number): Safe =>
    html`<button type="button" class="${filter === id ? 'on' : ''}" data-filter="${id}" aria-pressed="${filter === id ? 'true' : 'false'}">${label} ${n}</button>`;

  root.innerHTML = html`${title}${banner()}
    <div class="work-layout">
      <aside class="work-roster-panel">
        <div class="roster-controls">
          <div class="seg" role="group" aria-label="걸러 보기">${seg('all', '전체', c6.total)}${seg('few', '근거 부족', c6.few)}${seg('memo', '메모 있음', c6.memo)}</div>
          <input type="search" class="input" id="hrItemsSearch" value="${search}" placeholder="학번·이름 찾기" aria-label="학번·이름 찾기">
        </div>
        <div class="roster" role="group" aria-label="학생">${shown.length ? shown.map((x) => tile(x, x.id === activeId)) : html`<p class="dim">해당 학생 없음</p>`}</div>
      </aside>
      <div class="detail-col">${s ? detail(s, idx, list.length, showPrev) : html`<div class="card"><p class="lead" role="status">학생 내용을 불러오는 중입니다…</p></div>`}</div>
    </div>`.s;

  const id = cv.id;
  const open = (sid: string): void => {
    hr.itemsStudent = sid;
    forgetFailed();
    // 열 때마다 새로 받음(다른 화면에서 바뀐 것이 남지 않게)
    hr.students.delete(sid);
    view.redraw();
  };
  on(root, 'click', '[data-filter]', (b) => {
    filter = b.dataset.filter as Filter;
    view.redraw();
  });
  const se = root.querySelector<HTMLInputElement>('#hrItemsSearch')!;
  se.addEventListener('input', () => {
    search = se.value;
    const pos = se.selectionStart ?? search.length;
    view.redraw();
    const again = document.querySelector<HTMLInputElement>('#hrItemsSearch');
    again?.focus();
    again?.setSelectionRange(pos, pos);
  });
  on(root, 'click', '[data-stu]', (b) => open(b.dataset.stu!));
  if (!s) return;

  const saveSelected = (ids: string[], label: string): void => {
    if (hr.busy) return;
    void act(label, () => hrCall().patchStudent(id, s.id, { selected: ids }), view.redraw);
  };
  on(root, 'click', '[data-item]', (b) => {
    const it = b.dataset.item!;
    saveSelected(s.items.filter((x) => (x.id === it ? !x.selected : x.selected)).map((x) => x.id), '고른 답을 저장하는 중입니다…');
  });
  on(root, 'click', '[data-act=all]', () => saveSelected(s.items.filter((x) => !x.blocked).map((x) => x.id), '모두 고르는 중입니다…'));
  on(root, 'click', '[data-act=none]', () => saveSelected([], '고른 답을 모두 빼는 중입니다…'));
  on(root, 'click', '[data-act=prev]', () => idx > 0 && open(list[idx - 1]!.id));
  on(root, 'click', '[data-act=next]', () => idx >= 0 && idx < list.length - 1 && open(list[idx + 1]!.id));

  const memo = root.querySelector<HTMLTextAreaElement>('#hrMemo')!;
  memo.addEventListener('input', () => void (s.memo.text = memo.value));
  memo.addEventListener('change', () => {
    void act('관찰 메모를 저장하는 중입니다…', () => hrCall().patchStudent(id, s.id, { memo: memo.value }), view.redraw);
  });
  const prev = root.querySelector<HTMLTextAreaElement>('#hrPrev');
  prev?.addEventListener('input', () => void (s.existing.text = prev.value));
  prev?.addEventListener('change', () => {
    void act('다른 학기 글을 반영하는 중입니다…', () => hrCall().patchStudent(id, s.id, { existingText: prev.value }), view.redraw);
  });
}

const view = redrawer('hrItems', render);

export const hrItemsScreen: Screen = { id: 'hrItems', render };
/** 앱에 등록(main.ts가 부름) */
export function registerHrItems(): void {
  registerScreen(hrItemsScreen);
}
/** 시험용 */
export function resetHrItems(): void {
  filter = 'all';
  search = '';
}
