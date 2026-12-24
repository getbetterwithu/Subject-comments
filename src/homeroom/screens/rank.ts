/**
 * 종합의견 2단계 「생활역량 순서」. 생활역량 6묶음을 끌어 옮기거나 단추로 줄 세우고, 기준선 아래는 일반 역량으로 두어 뒤로 미룬다.
 * 바꿀 때마다 서버(putRanks)에 저장한다. 모양은 세특 역량 순서(rank.css의 rk-*)를 그대로 쓴다.
 */
import '../../app/screens/rank.css';
import { registerScreen, setStepNext, show, type Screen } from '../../app/router';
import { html, on, type Safe } from '../../app/ui';
import type { ClassView } from '../api';
import { act, banner, hr, hrCall, notReady, redrawer } from './hrState';

type Rank = ClassView['ranks'][number];

const HANDLE = html`<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><circle cx="5.5" cy="4" r="1.2"/><circle cx="10.5" cy="4" r="1.2"/><circle cx="5.5" cy="8" r="1.2"/><circle cx="10.5" cy="8" r="1.2"/><circle cx="5.5" cy="12" r="1.2"/><circle cx="10.5" cy="12" r="1.2"/></svg>`;
const CUT = html`<div class="rk-cut" data-cut><span class="rk-cut-badge">이 선 아래는 일반 역량 · 근거가 있으면 초안에 사용</span></div>`;

/** from 자리의 역량을 to 자리로. 기준선을 넘으면 기준선도 따라 움직임 */
export function moveRank(order: string[], cutoff: number, from: number, to: number): { order: string[]; cutoff: number } | null {
  if (to < 0 || to >= order.length || from === to) return null;
  const next = order.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  let cut = cutoff;
  if (from < cut && to >= cut) cut--;
  else if (from >= cut && to < cut) cut++;
  return { order: next, cutoff: Math.max(1, cut) };
}

/** 일반으로 ↔ 우선으로: 기준선 바로 아래(또는 위) 자리로 옮김 */
export function toggleRank(order: string[], cutoff: number, idx: number): { order: string[]; cutoff: number } | null {
  const next = order.slice();
  const [item] = next.splice(idx, 1);
  if (idx < cutoff) {
    if (cutoff <= 1) return null;
    const cut = cutoff - 1;
    next.splice(cut, 0, item!);
    return { order: next, cutoff: cut };
  }
  next.splice(cutoff, 0, item!);
  return { order: next, cutoff: cutoff + 1 };
}

function row(r: Rank, k: number, n: number, cutoff: number): Safe {
  const unused = k >= cutoff;
  return html`<div class="rk-row${unused ? ' unused' : ''}" data-idx="${k}" tabindex="0" aria-label="${unused ? `일반 역량, ${r.name}` : `${k + 1}위 ${r.name}`}">
      <span class="rk-handle" data-handle title="끌어서 순서 바꾸기" aria-hidden="true">${HANDLE}</span>
      <span class="rk-no">${unused ? '일반' : String(k + 1)}</span>
      <span class="rk-name">${r.name}<span class="rk-sub" style="display:block">${r.hint}</span></span>
      <span class="chip acc">응답 ${r.count}명</span>
      <div class="rk-acts">
        <button type="button" class="btn" data-act="top" ${k === 0 ? 'disabled' : ''}>맨 위로</button>
        <button type="button" class="btn" data-act="up" aria-label="${r.name} 위로" ${k === 0 ? 'disabled' : ''}>▲</button>
        <button type="button" class="btn" data-act="down" aria-label="${r.name} 아래로" ${k === n - 1 ? 'disabled' : ''}>▼</button>
        <button type="button" class="btn" data-act="toggle" ${!unused && cutoff <= 1 ? 'disabled' : ''}>${unused ? '우선으로' : '일반으로'}</button>
      </div>
    </div>`;
}

function render(root: HTMLElement): void {
  view.bind(root);
  root.classList.add('body');
  hr.draftsAuto = false;
  const title = html`<h2 class="h2">생활역량 순서 정하기</h2>`;
  const wait = notReady(view.redraw);
  setStepNext({ onNext: () => { if (!hr.cv) return; const c = hr.cv; void act('생활역량 순서를 확인하는 중입니다…', () => hrCall().putRanks(c.id, c.ranks.map(r => r.name), c.cutoff), view.redraw).then(v => { if (v) show('hrTone'); }); } });
  if (wait) {
    root.innerHTML = html`${title}${wait}`.s;
    return;
  }
  const cv = hr.cv!;
  const ranks = cv.ranks;
  const n = ranks.length;
  const cutoff = Math.max(1, Math.min(typeof cv.cutoff === 'number' ? cv.cutoff : n, n));
  const rows: Safe[] = [];
  ranks.forEach((r, k) => {
    if (k === cutoff) rows.push(CUT);
    rows.push(row(r, k, n, cutoff));
  });
  if (cutoff >= n) rows.push(CUT);

  root.innerHTML = html`${title}${banner()}
    <div class="rk-wrap">
      <section class="card">
        <div class="rk-toolbar">
          <div>
            <h3 class="rk-title">생활역량 ${n}묶음 줄 세우기</h3>
            <p class="rk-sub">점 여섯 개 손잡이를 잡아 끌거나 ▲·▼, 「맨 위로」 단추로 옮기세요. 바꿀 때마다 저장됩니다.</p>
          </div>
          <button type="button" class="btn sm" data-act="reset" ${hr.busy ? 'disabled' : ''}>응답 많은 순으로 되돌리기</button>
        </div>
        <div class="rk-list" id="hrRankList">${rows}</div>
      </section>
      <aside class="rk-side">
        <section class="card">
          <h3 class="rk-title">순서 요약</h3>
          <div class="rk-chips">
            <span class="chip acc">우선순위에 둠 ${cutoff}개</span>
            <span class="chip">일반 역량 ${n - cutoff}개</span>
          </div>
          <div class="rk-chips">${ranks.slice(0, cutoff).map((r, i) => html`<span class="chip">${i + 1}순위 ${r.name}</span>`)}</div>
          <p class="rk-note">학생이 실제로 한 일에서 역량을 최대 3개 고릅니다. 고른 역량 중 선 위에 있는 것은 정하신 순서대로 먼저 쓰고, 선 아래 역량도 근거가 있으면 씁니다.</p>
        </section>
        <section class="card soft">
          <h3 class="rk-title">1인 1역</h3>
          <p class="rk-note">학생이 설문에 적은 1인 1역은 순서와 관계없이 초안 재료로 함께 봅니다. 맡은 일을 꾸준히 해낸 모습은 주로 「성실·책임」으로 씁니다.</p>
        </section>
      </aside>
    </div>`.s;

  const id = cv.id;
  const names = ranks.map((r) => r.name);
  const save = (next: { order: string[]; cutoff: number } | null): void => {
    if (!next || hr.busy) return;
    void act('생활역량 순서를 저장하는 중입니다…', () => hrCall().putRanks(id, next.order, next.cutoff), view.redraw);
  };
  on(root, 'click', '.rk-row [data-act]', (b) => {
    const k = Number(b.closest<HTMLElement>('.rk-row')!.dataset.idx);
    const a = b.dataset.act;
    if (a === 'top') save(moveRank(names, cutoff, k, 0));
    else if (a === 'up') save(moveRank(names, cutoff, k, k - 1));
    else if (a === 'down') save(moveRank(names, cutoff, k, k + 1));
    else if (a === 'toggle') save(toggleRank(names, cutoff, k));
  });
  on(root, 'click', '[data-act=reset]', () => {
    if (hr.busy) return;
    void act('응답 많은 순으로 되돌리는 중입니다…', () => hrCall().putRanks(id, null, n), view.redraw);
  });
  on<KeyboardEvent>(root, 'keydown', '.rk-row', (el, ev) => {
    const k = Number(el.dataset.idx);
    if (ev.key === 'ArrowUp') save(moveRank(names, cutoff, k, k - 1));
    else if (ev.key === 'ArrowDown') save(moveRank(names, cutoff, k, k + 1));
    else if (ev.key === 'Home') save(moveRank(names, cutoff, k, 0));
    else return;
    ev.preventDefault();
  });

  // 끌어 옮기기: 손잡이를 잡고 위아래로. 놓은 자리와 기준선 위아래로 순서·기준선을 정함
  const list = root.querySelector<HTMLElement>('#hrRankList')!;
  list.addEventListener('pointerdown', (e) => {
    const handle = (e.target as Element).closest<HTMLElement>('[data-handle]');
    const rowEl = handle?.closest<HTMLElement>('.rk-row');
    if (!handle || !rowEl || hr.busy) return;
    e.preventDefault();
    const from = Number(rowEl.dataset.idx);
    const startY = e.clientY;
    const rowsEl = [...list.querySelectorAll<HTMLElement>('.rk-row')];
    const rects = rowsEl.map((r) => r.getBoundingClientRect());
    const cut = list.querySelector<HTMLElement>('[data-cut]')?.getBoundingClientRect();
    const box = rowEl.getBoundingClientRect();
    let to = from;
    let below = from >= cutoff;
    rowEl.classList.add('dragging');
    handle.setPointerCapture?.(e.pointerId);
    const move = (ev: PointerEvent): void => {
      const dy = ev.clientY - startY;
      rowEl.style.transform = `translateY(${dy}px)`;
      const mid = box.top + box.height / 2 + dy;
      to = rects.reduce((best, r, i) => (Math.abs(r.top + r.height / 2 - mid) < Math.abs(rects[best]!.top + rects[best]!.height / 2 - mid) ? i : best), from);
      if (cut) below = mid > cut.top + cut.height / 2;
    };
    const up = (): void => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      rowEl.classList.remove('dragging');
      rowEl.style.transform = '';
      const moved = moveRank(names, cutoff, from, to) ?? { order: names, cutoff };
      // 기준선을 넘긴 경우: 놓은 쪽에 맞춤
      let { order, cutoff: c } = moved;
      const at = order.indexOf(names[from]!);
      if (below && at < c) ({ order, cutoff: c } = toggleRank(order, c, at) ?? { order, cutoff: c });
      else if (!below && at >= c) ({ order, cutoff: c } = toggleRank(order, c, at) ?? { order, cutoff: c });
      if (order.join('|') !== names.join('|') || c !== cutoff) save({ order, cutoff: c });
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  });
}

const view = redrawer('hrRank', render);

export const hrRankScreen: Screen = { id: 'hrRank', render };
/** 앱에 등록(main.ts가 부름) */
export function registerHrRank(): void {
  registerScreen(hrRankScreen);
}
