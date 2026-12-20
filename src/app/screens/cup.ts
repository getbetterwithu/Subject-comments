/** 역량 월드컵 화면 (확정 안 1: 왼쪽 두 후보 대결 · 오른쪽 대진 흐름, 부전승 표시). */
import type { Competency, Tab, Work } from '../../types';
import { copyOf } from '../copy';
import { registerScreen, refresh, show, nextStep, advance, stepLabel, setStepNext } from '../router';
import { stepState } from '../steps.logic';
import { html, on, raw, aiLoad, isBusy, setBusy, pressTwice, type Safe } from '../ui';
import { state, update, work, tab } from '../store';
import { ai } from '../ai';
import { maskQuestions } from '../workLogic';
import {
  aiInputs, acceptPlay, newPlay, curPair, matchesLeft, roundByeIndex,
  choose, undo, ranking, ROUND_NAME, type Bracket, type Play,
} from './cup.logic';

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
    update((_w, s) => {
      s.works[t].cup = { candidates: list, play: newPlay(list.length, list), order: list.length === 1 ? [0] : null };
    });
  } catch (e) {
    cupError[t] = (e as Error)?.message || `${copyOf(t).competency} 후보를 받지 못했습니다`;
  } finally {
    setBusy(key, false);
    if (state().tab === t && state().screen === 'cup') refresh();
  }
}

/* ───── 그리기 ───── */

const ARROW_CIRCLE_SVG =
  '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">' +
  '<circle cx="9" cy="9" r="7.5" stroke="#0071E3" stroke-width="1.6"/>' +
  '<path d="M7.5 6L10.8 9L7.5 12" stroke="#0071E3" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function lead(done: boolean): Safe {
  const c = copyOf(tab());
  if (done) {
    return html`<p class="lead">완성된 ${c.competency} 순서를 확인한 뒤 <span class="em-ask">「이 순서로 확정」</span>을 누르세요.</p>`;
  }
  return html`<p class="lead">두 ${c.competency} 가운데 ${c.recordShort}에 <span class="em-key">먼저 담고 싶은 쪽</span>을 누르세요.</p>`;
}

function card(c: Competency): Safe {
  return html`<div>
      <span class="chip acc">${c.core}</span>
      <div class="kw">${c.name}</div>
      ${c.example ? html`<div class="ex"><span class="from">설문 응답 예</span>${c.example}</div>` : ''}
    </div>
    <div class="pick-foot"><span>이 ${copyOf(tab()).competency} 선택</span>${raw(ARROW_CIRCLE_SVG)}</div>`;
}

/** 라운드 진행 흐름 요약 SVG (후보 수 유동 대응: 7강→4강→결승 등) */
function roundFlowSvg(b: Bracket): Safe {
  const rounds: number[] = [];
  let r = b.n;
  while (r >= 2) {
    rounds.push(r);
    if (r === 2) break;
    r = Math.ceil(r / 2);
  }
  if (!rounds.length) return html``;
  const cols = rounds.length;
  const w = 320;
  const stepX = cols > 1 ? (w - 84) / (cols - 1) : 0;
  const nodes = rounds.map((rn, idx) => {
    const cx = cols > 1 ? 42 + idx * stepX : 160;
    const isCur = b.phase === 'main' && b.round === rn;
    const isDone = b.done || b.round < rn || (b.phase === 'third' && rn > 2);
    const hasBye = rn > 2 && rn % 2 === 1;
    const label = ROUND_NAME[rn] ?? `${rn}강`;
    const fill = isCur ? '#0071E3' : isDone ? '#E7F2FF' : '#FFFFFF';
    const stroke = isCur || isDone ? '#0071E3' : '#D4D4DB';
    const txtColor = isCur ? '#FFFFFF' : isDone ? '#0071E3' : '#63636B';
    const line = idx < cols - 1
      ? `<line x1="${cx + 28}" y1="24" x2="${cx + stepX - 28}" y2="24" stroke="${isDone ? '#0071E3' : '#D4D4DB'}" stroke-width="2"/>`
      : '';
    const byeTag = hasBye
      ? `<text x="${cx}" y="52" font-size="10" font-weight="700" fill="#B7791F" text-anchor="middle">부전승 1</text>`
      : '';
    return `${line}<rect x="${cx - 28}" y="10" width="56" height="28" rx="6" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>` +
      `<text x="${cx}" y="28" font-size="11.5" font-weight="700" fill="${txtColor}" text-anchor="middle">${label}</text>${byeTag}`;
  }).join('');
  return html`<div class="brk-svg-wrap"><svg viewBox="0 0 ${w} 60" width="100%" height="58" role="img" aria-label="라운드 진행 흐름">${raw(nodes)}</svg></div>`;
}

function bracketList(cands: Competency[], b: Bracket): Safe {
  const [pa, pc] = b.done ? [-1, -1] : curPair(b);
  const byeIdx = roundByeIndex(b);
  const alive = new Set(b.phase === 'third' ? [...b.pool, ...b.sf] : [...b.pool, ...b.next]);
  return html`${cands.slice(0, b.n).map((c, i) => {
    const o = b.out[i];
    const isSf = b.sf.includes(i);
    const isPlaying = !b.done && (i === pa || i === pc);
    const isBye = i === byeIdx;
    const live = alive.has(i) || (isSf && b.third === null);
    const liCls = isPlaying ? 'playing' : isBye ? 'bye' : live || isSf ? '' : 'out';
    const st = isPlaying
      ? html`<span class="st-txt alive">지금 대결</span>`
      : isBye
        ? html`<span class="st-txt bye-txt">부전승</span>`
        : live
          ? html`<span class="st-txt alive">남음</span>`
          : isSf
            ? html`<span class="st-txt">${i === b.third ? '3위' : '4위'}</span>`
            : html`<span class="st-txt">${ROUND_NAME[o ?? 0] ?? `${o}강`} 탈락</span>`;
    return html`<li class="${liCls}"><span>${c.name}</span>${st}</li>`;
  })}`;
}

function playView(cands: Competency[], p: Play, respondents: number): Safe {
  const b = p.b;
  const [a, c] = curPair(b);
  const byeIdx = roundByeIndex(b);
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
  const dots = Array.from({ length: total }, (_, i) => html`<i class="${i < idx ? 'd' : i === idx ? 'now' : ''}"></i>`);
  return html`<div class="grid2 cupl">
      <div class="stage-box">
        <div class="round">
          <div class="round-left">
            <span class="round-badge">${total > 1 ? `${label} · ${idx + 1} / ${total}경기` : label}</span>
            <div class="dots" aria-hidden="true">${dots}</div>
            ${byeIdx !== null && cands[byeIdx] ? html`<span class="chip warn">부전승: ${cands[byeIdx]!.name}</span>` : ''}
          </div>
          <span>남은 대결 ${matchesLeft(b)}경기</span>
        </div>
        <div class="cup">
          <button type="button" class="pick" data-win="${a}" data-lose="${c}">${card(cands[a]!)}</button>
          <div class="vs"><span class="vs-badge" aria-hidden="true">VS</span></div>
          <button type="button" class="pick" data-win="${c}" data-lose="${a}">${card(cands[c]!)}</button>
        </div>
        <div class="stage-foot">
          <span class="sample-note">후보 ${b.n}개 · 응답 ${respondents}명</span>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn" data-act="undo" ${p.hist.length ? '' : 'disabled'}>이전 대결</button>
            <button type="button" class="btn" data-act="reset">대결 다시 시작</button>
          </div>
        </div>
      </div>
      <aside class="brk-panel" aria-label="전체 대진 흐름">
        <div class="label"><span>대진 흐름</span><span class="opt-tag">후보 ${b.n}개</span></div>
        ${roundFlowSvg(b)}
        <ul class="brk">${bracketList(cands, b)}</ul>
        <div class="brk-legend">
          <span class="leg-item"><i class="leg-dot" style="background:var(--primary)"></i>지금 대결</span>
          <span class="leg-item"><i class="leg-dot" style="background:var(--primary-soft);border:1px solid var(--primary)"></i>남음</span>
          <span class="leg-item"><i class="leg-dot" style="background:var(--warn-soft);border:1px solid var(--warn)"></i>부전승</span>
          <span class="leg-item"><i class="leg-dot" style="background:var(--line)"></i>탈락</span>
        </div>
      </aside>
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
      return html`<div class="ap"><div class="ap-t">${copyOf(tab()).competency} ${set.length}개가 보이는 학생</div><div class="chips">${sorted.map(
        (i, k) => html`<span class="chip ${k < 2 ? 'acc' : ''}"><b>${k + 1}</b> ${cands[i]!.name}</span>`,
      )}</div></div>`;
    })}`;
}

function doneView(cands: Competency[], order: number[]): Safe {
  return html`<div class="grid2 cupd">
      <div class="card">
        <div class="label"><span>${copyOf(tab()).cupOrderLabel}</span><span class="opt-tag">${order.length}개 완료</span></div>
        <ol class="final">${order.map(
          (i, k) => html`<li class="${k < 3 ? 'top' : ''}"><span class="no">${k + 1}</span><span class="nm">${cands[i]!.name}</span><span class="chip">${cands[i]!.core}</span></li>`,
        )}</ol>
      </div>
      <div class="card soft">
        ${cands.length >= 3 ? html`<div class="label"><span>적용 예</span><span class="opt-tag">상위 1~2개 우선 반영</span></div>${applyExamples(cands, order)}` : ''}
        <div class="btns">
          <button type="button" class="btn" data-act="reset">대결 다시 시작</button>
          <button type="button" class="btn primary" data-act="save">이 순서로 확정</button>
        </div>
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
    const c = copyOf(t);
    const w = work();
    const cands = w.cup?.candidates ?? [];

    if (!w.cup || cands.length === 0) {
      if (!isBusy(`cup:${t}`) && !cupError[t]) void loadCandidates(t);
      const body = cupError[t]
        ? html`<p class="err">${cupError[t]}</p><div class="btns"><button type="button" class="btn primary" data-act="retry">다시 시도</button></div>`
        : aiLoad(`AI가 응답에서 ${c.competency}을 찾고 있어요`, { key: `cup:${t}` });
      root.innerHTML = html`<h2 class="h2">${c.cupTitle}</h2>${lead(false)}${body}`.s;
      setStepNext({ why: `${c.competency} 후보를 받은 뒤 순서를 확정해 주세요` });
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
    root.innerHTML = html`<h2 class="h2">${c.cupTitle}</h2>${lead(p.b.done)}${body}`.s;
    // 순서를 확정해야 다음 단계로(확정하면 자동으로 넘어감)
    setStepNext(stepState(w, 'cup') === 'done' ? {} : { why: p.b.done ? '「이 순서로 확정」을 눌러 주세요' : '대결을 끝까지 고른 뒤 「이 순서로 확정」을 눌러 주세요' });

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
        advance('cup', `${c.competency} 순서를 확정했습니다. 다음은 ${stepLabel(nextStep('cup'))}입니다`);
      }
    });
  },
});
