/** 역량 월드컵 화면 (Opus A 담당). 규칙은 docs/UI.md */
import type { Competency, Tab, Work } from '../../types';
import { registerScreen, refresh, show, nextStep } from '../router';
import { html, on, aiLoad, isBusy, setBusy, pressTwice, type Safe } from '../ui';
import { state, update, work, tab } from '../store';
import { ai } from '../ai';
import { aiInputs, acceptPlay, newPlay, curPair, matchesLeft, choose, undo, ranking, ROUND_NAME, type Bracket, type Play } from './cup.logic';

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
    const cands = await ai().keywords({ kind: t, questions, students });
    const list = cands.filter((c) => c && c.name);
    if (!list.length) throw new Error('설문 응답에서 근거가 확인된 역량 후보가 없습니다. 쓸 문항이나 응답을 확인해 주세요.');
    update((_w, s) => {
      s.works[t].cup = { candidates: list, play: newPlay(list.length, list), order: list.length === 1 ? [0] : null };
    });
  } catch (e) {
    cupError[t] = (e as Error)?.message || '역량 후보를 받지 못했습니다';
  } finally {
    setBusy(key, false);
    if (state().tab === t && state().screen === 'cup') refresh();
  }
}

/* ───── 그리기 ───── */

function lead(): Safe {
  return html`<p class="lead">선생님께서 학생의 여러 역량 가운데 <span class="em-key">어떤 것에 더 큰 가치</span>를 두시는지 <span class="em-ask">먼저 확인하겠습니다.</span></p>`;
}

function card(c: Competency): Safe {
  return html`<span class="chip gold">${c.core}</span><div class="kw">${c.name}</div>${c.example ? html`<div class="ex">${c.example}</div><div class="from">예</div>` : ''}`;
}

function bracketList(cands: Competency[], b: Bracket): Safe {
  const alive = new Set(b.phase === 'third' ? [...b.pool, ...b.sf] : [...b.pool, ...b.next]);
  return html`${cands.slice(0, b.n).map((c, i) => {
    const o = b.out[i];
    const isSf = b.sf.includes(i);
    const live = alive.has(i) || (isSf && b.third === null);
    const st = live
      ? html`<span class="st-txt alive">남음</span>`
      : isSf
        ? html`<span class="st-txt">${i === b.third ? '3위' : '4위'}</span>`
        : html`<span class="st-txt">${ROUND_NAME[o ?? 0] ?? `${o}강`} 탈락</span>`;
    return html`<li class="${alive.has(i) || isSf ? '' : 'out'}"><span>${c.name}</span>${st}</li>`;
  })}`;
}

function playView(cands: Competency[], p: Play, respondents: number): Safe {
  const b = p.b;
  const [a, c] = curPair(b);
  let label: string;
  let total: number;
  let idx: number;
  if (b.phase === 'third') {
    label = '3·4위전';
    total = 1;
    idx = 0;
  } else {
    label = ROUND_NAME[b.round] ?? `${b.round}강`;
    total = Math.floor(b.round / 2);
    idx = total - Math.floor(b.pool.length / 2);
  }
  const dots = Array.from({ length: total }, (_, i) => html`<i class="${i < idx ? 'd' : ''}"></i>`);
  return html`<div class="grid2 cupl">
      <div>
        <div class="round"><b style="color:var(--ink)">${total > 1 ? `${label} · ${idx + 1} / ${total}` : label}</b><div class="dots">${dots}</div><span style="margin-left:auto">남은 대결 ${matchesLeft(b)}</span></div>
        <div class="cup">
          <button type="button" class="pick" data-win="${a}" data-lose="${c}">${card(cands[a]!)}</button>
          <div class="vs">VS</div>
          <button type="button" class="pick" data-win="${c}" data-lose="${a}">${card(cands[c]!)}</button>
        </div>
        <div class="btns" style="justify-content:space-between;align-items:center">
          <span class="sample-note">후보 ${b.n}개 · 응답 ${respondents}명</span>
          <div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn" data-act="undo" ${p.hist.length ? '' : 'disabled'}>이전</button><button type="button" class="btn" data-act="reset">처음부터</button></div>
        </div>
      </div>
      <div class="brk-panel"><div class="label">대진</div><ul class="brk">${bracketList(cands, b)}</ul></div>
    </div>`;
}

/** 적용 예: 역량이 여럿 보이는 학생과 둘만 보이는 학생 */
function applyExamples(cands: Competency[], order: number[]): Safe {
  const pos = (i: number): number => order.indexOf(i);
  // 후보가 적으면 보이는 역량 수가 줄어드므로 제목의 개수는 실제로 보이는 수로
  const pickSets: number[][] = [[0, 2, 5, 8, 12], [9, 3]].map((set) => set.filter((i) => i < cands.length));
  return html`${pickSets
    .filter((set) => set.length >= 2)
    .map((set) => {
      const sorted = [...set].sort((x, y) => pos(x) - pos(y));
      return html`<div class="ap"><div class="ap-t">역량 ${set.length}개가 보이는 학생</div><div class="chips">${sorted.map(
        (i, k) => html`<span class="chip ${k < 2 ? 'acc' : ''}"><b>${k + 1}</b> ${cands[i]!.name}</span>`,
      )}</div></div>`;
    })}`;
}

function doneView(cands: Competency[], order: number[]): Safe {
  return html`<div class="grid2 cupd">
      <div class="card">
        <div class="label">${tab() === 'club' ? '특기사항' : '세특'}에 쓰는 순서</div>
        <ol class="final">${order.map(
          (i, k) => html`<li class="${k < 3 ? 'top' : ''}"><span class="no">${k + 1}</span><span class="nm">${cands[i]!.name}</span><span class="chip">${cands[i]!.core}</span></li>`,
        )}</ol>
      </div>
      <div>
        ${cands.length >= 3 ? html`<div class="card soft"><div class="label">적용 예</div>${applyExamples(cands, order)}</div>` : ''}
        <div class="btns"><button type="button" class="btn" data-act="reset">처음부터</button><button type="button" class="btn primary" data-act="save">이 순서로 정하기</button></div>
      </div>
    </div>`;
}

function playOf(w: Work): Play | null {
  // 예전 저장본(candidateKey 없음)도 후보 수가 맞으면 받아 줌(acceptPlay가 키를 채움)
  return acceptPlay(w.cup?.candidates ?? [], w.cup?.play);
}

registerScreen({
  id: 'cup',
  render(root) {
    root.classList.add('body');
    const t = tab();
    const w = work();
    const cands = w.cup?.candidates ?? [];

    if (!w.cup || cands.length === 0) {
      if (!isBusy(`cup:${t}`) && !cupError[t]) void loadCandidates(t);
      const body = cupError[t]
        ? html`<p class="err">${cupError[t]}</p><div class="btns"><button type="button" class="btn primary" data-act="retry">다시 시도</button></div>`
        : aiLoad('AI가 응답에서 역량을 찾고 있어요');
      root.innerHTML = html`<h2 class="h2">역량 월드컵</h2>${lead()}${body}`.s;
      on(root, 'click', '[data-act=retry]', () => {
        cupError[t] = '';
        void loadCandidates(t);
        refresh();
      });
      return;
    }

    let p = playOf(w);
    if (!p) {
      p = newPlay(cands.length, cands);
      const fresh = p;
      update((x) => { if (x.cup) { x.cup.play = fresh; x.cup.order = cands.length === 1 ? [0] : null; } });
    }
    const respondents = w.survey?.detected.students.length ?? 0;
    const body = p.b.done ? doneView(cands, ranking(p.b)) : playView(cands, p, respondents);
    root.innerHTML = html`<h2 class="h2">역량 월드컵</h2>${lead()}${body}`.s;

    const setPlay = (np: Play): void => {
      update((x) => { if (x.cup) { x.cup.play = np; x.cup.order = cands.length === 1 ? [0] : null; } });
      refresh();
    };

    on(root, 'click', '.pick', (el) => {
      const cur = playOf(work());
      if (!cur) return;
      setPlay(choose(cur, Number(el.dataset.win), Number(el.dataset.lose)));
    });
    on(root, 'click', '[data-act]', (el) => {
      const cur = playOf(work());
      const act = el.dataset.act;
      if (act === 'undo' && cur) setPlay(undo(cur));
      else if (act === 'reset') {
        if (cur && cur.hist.length > 0 && !pressTwice(el, '모두 지우기')) return;
        setPlay(newPlay(cands.length, cands));
      } else if (act === 'save') {
        if (!cur?.b.done) return;
        const order = ranking(cur.b);
        update((x) => void (x.cup && (x.cup.order = order)));
        show(nextStep('cup') ?? 'work');
      }
    });
  },
});
