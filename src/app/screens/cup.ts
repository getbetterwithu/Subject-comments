/** 역량 순서 화면: 추출한 역량을 한 목록에 놓고 끌어서(또는 단추·방향키로) 줄 세움. 바꿀 때마다 저장 */
import './rank.css';
import type { Tab, Work } from '../../types';
import { copyOf } from '../copy';
import { registerScreen, refresh, nextStep, advance, stepLabel, setStepNext, openSettings } from '../router';
import { html, on, aiLoad, isBusy, setBusy, pressTwice, type Safe } from '../ui';
import { state, update, work, tab } from '../store';
import { ai, NOT_CHOSEN_MESSAGE } from '../ai';
import { aiGapFor, bindAiGap, renderAiGap } from '../aiNeed';
import { maskQuestions } from '../workLogic';
import { aiInputs, newPlay, validOrder } from './cup.logic';
import {
  initialRank, restoreRank, savedOrder, moveUp, moveDown, moveTop, skip, useAgain, dropAt, type Rank,
} from './rank.logic';

/* ───── 후보 불러오기 ───── */

const cupError: Record<Tab, string> = { subj: '', club: '' };

async function loadCandidates(t: Tab): Promise<void> {
  const key = `cup:${t}`;
  if (isBusy(key)) return;
  setBusy(key, true);
  cupError[t] = '';
  try {
    const w = state().works[t];
    const { questions, students } = aiInputs(w);
    // 문항 제목도 가림을 거침(학생 자료는 aiInputs가 이미 가림)
    const cands = await ai().keywords({ kind: t, questions: maskQuestions(w, questions), students });
    const list = cands.filter((c) => c && c.name);
    if (!list.length) throw new Error(`설문 응답에서 근거가 확인된 ${copyOf(t).competency} 후보가 없습니다. 쓸 문항이나 응답을 확인해 주세요.`);
    // 받은 직후에는 아직 저장하지 않아 단계 막대가 완료로 보이지 않고, 순서를 옮기거나 「다음 단계」를 누를 때 저장함
    // 기다리는 동안 다른 작업을 열었어도 물어본 작업에 넣음
    update(() => {
      w.cup = { candidates: list, play: newPlay(list.length, list), order: null };
    });
  } catch (e) {
    cupError[t] = (e as Error)?.message || `${copyOf(t).competency} 후보를 받지 못했습니다`;
  } finally {
    setBusy(key, false);
    if (state().tab === t && state().screen === 'cup') refresh();
  }
}

/* ───── 저장된 순서 읽기·쓰기 ───── */

/**
 * 저장본의 순서. 옛 대결 순서는 그대로, 대결하다 만 것·없는 것은 받은 순서.
 * saved가 false면 아직 저장되지 않은 순서(그리는 쪽이 저장함).
 */
function currentRank(w: Work): { rank: Rank; saved: boolean } {
  const cup = w.cup!;
  const n = cup.candidates.length;
  const order = validOrder(cup.candidates, cup.order, cup.play);
  const r = order ? restoreRank(n, order, cup.used) : null;
  return r ? { rank: r, saved: true } : { rank: initialRank(n), saved: false };
}

function persist(r: Rank): void {
  update((x) => {
    if (!x.cup) return;
    x.cup.order = savedOrder(r);
    x.cup.used = r.used;
    x.cup.play = newPlay(x.cup.candidates.length, x.cup.candidates);
  });
}

/** 다시 그린 뒤 손이 있던 자리(역량·단추)로 초점을 돌려줌 */
let pendingFocus: { cand: number; act?: string } | null = null;

/* ───── 그리기 ───── */

const HANDLE_SVG = html`<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><circle cx="5.5" cy="4" r="1.2"/><circle cx="10.5" cy="4" r="1.2"/><circle cx="5.5" cy="8" r="1.2"/><circle cx="10.5" cy="8" r="1.2"/><circle cx="5.5" cy="12" r="1.2"/><circle cx="10.5" cy="12" r="1.2"/></svg>`;

const cutLine = (record: string): Safe => html`<div class="rk-cut" data-cut><span class="rk-cut-badge">이 선 아래는 ${record}에 쓰지 않음</span></div>`;

function rowView(w: Work, r: Rank, k: number): Safe {
  const cand = r.order[k]!;
  const c = w.cup!.candidates[cand]!;
  const unused = k >= r.used;
  const zoneTop = unused ? r.used : 0;
  const zoneBottom = unused ? r.order.length - 1 : r.used - 1;
  return html`<div class="rk-row${unused ? ' unused' : ''}" data-cand="${cand}" data-pos="${k}" tabindex="0" aria-label="${unused ? `쓰지 않음, ${c.name}` : `${k + 1}위 ${c.name}`}">
      <span class="rk-handle" data-handle title="끌어서 순서 바꾸기" aria-hidden="true">${HANDLE_SVG}</span>
      <span class="rk-no">${unused ? '제외' : String(k + 1)}</span>
      <span class="rk-name">${c.name}</span>
      ${c.core ? html`<span class="chip">${c.core}</span>` : ''}
      <div class="rk-acts">
        <button type="button" class="btn" data-act="top" ${k === 0 ? 'disabled' : ''}>맨 위로</button>
        <button type="button" class="btn" data-act="up" aria-label="${c.name} 위로" ${k === zoneTop ? 'disabled' : ''}>▲</button>
        <button type="button" class="btn" data-act="down" aria-label="${c.name} 아래로" ${k === zoneBottom ? 'disabled' : ''}>▼</button>
        <button type="button" class="btn" data-act="toggle" ${!unused && r.used <= 1 ? 'disabled' : ''}>${unused ? '다시 쓰기' : '쓰지 않음'}</button>
      </div>
    </div>`;
}

function listView(w: Work, r: Rank, record: string): Safe {
  const rows: Safe[] = [];
  for (let k = 0; k < r.order.length; k++) {
    if (k === r.used) rows.push(cutLine(record));
    rows.push(rowView(w, r, k));
  }
  if (r.used === r.order.length) rows.push(cutLine(record));
  return html`${rows}`;
}

registerScreen({
  id: 'cup',
  render(root) {
    root.classList.add('body');
    const t = tab();
    const c = copyOf(t);
    const w = work();
    const cands = w.cup?.candidates ?? [];

    const title = html`<h2 class="h2">${c.competency} 순서 정하기</h2>`;

    if (!w.cup || cands.length === 0) {
      // 쓸 AI가 없으면 부르지 않고, 무엇이 비었는지와 설정으로 가는 단추를 보임(「API 키가 없습니다」만 보이지 않게)
      const gap = isBusy(`cup:${t}`) ? null : aiGapFor(cupError[t]);
      if (!gap && !isBusy(`cup:${t}`) && !cupError[t]) void loadCandidates(t);
      const body = gap
        ? renderAiGap(gap, c.cupTitle)
        : cupError[t]
          ? html`<p class="err">${cupError[t] === NOT_CHOSEN_MESSAGE ? '함께 쓸 AI를 골라 주세요. 고르면 바로 이어서 합니다.' : cupError[t]}</p><div class="btns"><button type="button" class="btn primary" data-act="retry">${cupError[t] === NOT_CHOSEN_MESSAGE ? 'AI 고르기' : '다시 시도'}</button></div>`
          : aiLoad(`응답에서 ${c.competency}을 찾고 있어요`, { key: `cup:${t}` });
      root.innerHTML = html`${title}${body}`.s;
      setStepNext({ why: gap ? 'AI를 연결한 뒤 순서를 정할 수 있습니다' : `${c.competency} 후보를 받은 뒤 순서를 정할 수 있습니다` });
      bindAiGap(root, () => openSettings('ai'), () => {
        cupError[t] = '';
        refresh();
      });
      on(root, 'click', '[data-act=retry]', () => {
        cupError[t] = '';
        void loadCandidates(t);
        refresh();
      });
      return;
    }

    const cur = currentRank(w);
    let r = cur.rank;
    // 열기만 해서는 옛 대진 자료를 덮어쓰지 않음. 명시한 이동·선택 때 저장함.
    const n = r.order.length;
    const next = nextStep('cup');

    root.innerHTML = html`${title}
      <div class="rk-wrap">
        <section class="card">
          <div class="rk-toolbar">
            <div>
              <h3 class="rk-title">추출한 ${c.competency} ${n}개 줄 세우기</h3>
              <p class="rk-sub">처음 순서는 받은 순서입니다. 끌어서 놓거나 위·아래 단추, 방향키(↑↓)로 옮기세요. 바꿀 때마다 저장됩니다.</p>
            </div>
            <button type="button" class="btn sm" data-act="reset">받은 순서로 되돌리기</button>
          </div>
          <div class="rk-list" id="rkList">${listView(w, r, c.recordShort)}</div>
        </section>
        <aside class="rk-side">
          <section class="card">
            <h3 class="rk-title">순서 요약</h3>
            <div class="rk-chips">
              <span class="chip acc">${c.recordShort}에 쓸 ${c.competency} ${r.used}개</span>
              <span class="chip">쓰지 않음 ${n - r.used}개</span>
            </div>
            <p class="rk-note">위에 있는 ${c.competency}일수록 ${c.recordShort} 문장 앞쪽과 핵심 내용에 먼저 담습니다. 기준선 아래로 내린 ${c.competency}은 초안을 쓸 때 빼고 씁니다.</p>
          </section>
          <section class="card soft">
            <h3 class="rk-title">이동 방법</h3>
            <ul class="rk-how">
              <li>왼쪽 점 여섯 개 손잡이를 잡아 위아래로 끕니다. 기준선을 넘기면 쓰지 않음으로 바뀝니다.</li>
              <li>한 칸씩 옮길 때는 <strong>▲ / ▼</strong>, 바로 1위로 보낼 때는 <strong>맨 위로</strong>를 누릅니다.</li>
              <li>줄을 선택한 뒤 키보드 <strong>↑ / ↓</strong>, <strong>Home</strong>(맨 위로)으로도 움직입니다.</li>
            </ul>
          </section>
        </aside>
      </div>`.s;
    // 순서는 바뀔 때마다 저장되므로 따로 확정하지 않아도 다음 단계가 열려 있음. 미저장 옛 대진은 누를 때 저장함
    setStepNext({
      why: cur.saved ? undefined : '',
      note: cur.saved ? undefined : '다음 단계를 누르면 지금 순서가 저장됩니다',
      onNext: () => {
        const cur = currentRank(w);
        if (!cur.saved) persist(cur.rank);
        advance('cup', `${c.competency} 순서를 저장했습니다. 다음은 ${stepLabel(nextStep('cup'))}입니다`);
      },
    });

    if (pendingFocus) {
      const pf = pendingFocus;
      pendingFocus = null;
      // 라우터가 화면을 붙인 다음에 초점을 줌
      queueMicrotask(() => {
        if (!root.isConnected) return;
        const row = root.querySelector<HTMLElement>(`.rk-row[data-cand="${pf.cand}"]`);
        const btn = pf.act ? row?.querySelector<HTMLElement>(`[data-act="${pf.act}"]:not([disabled])`) : null;
        (btn ?? row)?.focus();
      });
    }

    const live = (): Rank => currentRank(work()).rank;
    const commit = (nr: Rank, from: Rank, focus?: { cand: number; act?: string }): void => {
      if (nr === from) return;
      persist(nr);
      pendingFocus = focus ?? null;
      refresh();
    };

    on(root, 'click', '[data-act]', (el) => {
      const act = el.dataset.act;
      const rowEl = el.closest<HTMLElement>('.rk-row');
      if (act === 'next') {
        advance('cup', `${c.competency} 순서를 저장했습니다. 다음은 ${stepLabel(nextStep('cup'))}입니다`);
        return;
      }
      if (act === 'reset') {
        const base = live();
        const changed = base.order.some((v, i) => v !== i) || base.used !== base.order.length;
        if (changed && !pressTwice(el, '순서 모두 되돌리기')) return;
        persist(initialRank(base.order.length));
        refresh();
        return;
      }
      if (!rowEl) return;
      r = live();
      const pos = Number(rowEl.dataset.pos);
      const cand = r.order[pos]!;
      if (act === 'top') commit(moveTop(r, pos), r, { cand, act: 'top' });
      else if (act === 'up') commit(moveUp(r, pos), r, { cand, act: 'up' });
      else if (act === 'down') commit(moveDown(r, pos), r, { cand, act: 'down' });
      else if (act === 'toggle') commit(pos < r.used ? skip(r, pos) : useAgain(r, pos), r, { cand, act: 'toggle' });
    });

    on<KeyboardEvent>(root, 'keydown', '.rk-row', (el, ev) => {
      if (ev.target !== el || ev.altKey || ev.ctrlKey || ev.metaKey) return;
      const pos = Number(el.dataset.pos);
      r = live();
      let nr: Rank | null = null;
      if (ev.key === 'ArrowUp') nr = moveUp(r, pos);
      else if (ev.key === 'ArrowDown') nr = moveDown(r, pos);
      else if (ev.key === 'Home') nr = moveTop(r, pos);
      if (!nr) return;
      ev.preventDefault();
      commit(nr, r, { cand: r.order[pos]! });
    });

    // 끌기: 손잡이를 잡은 줄의 가운데가 놓인 자리와 기준선 위아래로 새 자리를 정함
    on<PointerEvent>(root, 'pointerdown', '[data-handle]', (handle, ev) => {
      if (ev.button) return;
      const row = handle.closest<HTMLElement>('.rk-row');
      const list = row?.parentElement;
      if (!row || !list) return;
      ev.preventDefault();
      const rows = [...list.querySelectorAll<HTMLElement>('.rk-row')];
      const rects = rows.map((x) => x.getBoundingClientRect());
      const cut = list.querySelector<HTMLElement>('[data-cut]')?.getBoundingClientRect();
      const from = rows.indexOf(row);
      const mid = (rc: DOMRect): number => rc.top + rc.height / 2;
      const startY = ev.clientY;
      let dy = 0;
      row.classList.add('dragging');
      handle.setPointerCapture?.(ev.pointerId);
      const indicator=document.createElement('div');indicator.className='rk-drop-line';indicator.setAttribute('aria-hidden','true');list.append(indicator);
      const onMove = (e: PointerEvent): void => {
        dy = e.clientY - startY;
        row.style.transform = `translateY(${dy}px)`;
        const y=mid(rects[from]!)+dy;const others=rects.filter((_,i)=>i!==from);const slot=others.filter(rc=>mid(rc)<y).length;
        const top=slot<others.length?others[slot]!.top:others.at(-1)?.bottom??rects[from]!.bottom;
        indicator.style.top=(top-list.getBoundingClientRect().top+list.scrollTop)+'px';
      };
      const end = (apply: boolean): void => {
        handle.removeEventListener('pointermove', onMove);
        handle.removeEventListener('pointerup', onUp);
        handle.removeEventListener('pointercancel', onCancel);
        indicator.remove();
        row.classList.remove('dragging');
        row.style.transform = '';
        if (!apply) return;
        const y = mid(rects[from]!) + dy;
        const slot = rects.filter((rc, i) => i !== from && mid(rc) < y).length;
        const before = live();
        commit(dropAt(before, from, slot, !!cut && y > mid(cut)), before, { cand: before.order[from]! });
      };
      const onUp = (): void => end(true);
      const onCancel = (): void => end(false);
      handle.addEventListener('pointermove', onMove);
      handle.addEventListener('pointerup', onUp);
      handle.addEventListener('pointercancel', onCancel);
    });
  },
});
