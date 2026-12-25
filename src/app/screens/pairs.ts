/** 문장 고르기: 한 가지만 다른 두 문장 가운데 하나씩, 10문제를 한 화면에서 고름 */
import './pairs.css';
import type { ToneWork, Work } from '../../types';
import { copyOf } from '../copy';
import { registerScreen, refresh, refreshNav, setStepNext, show, openSettings, type StepNext } from '../router';
import { aiGap, aiGapFor, bindAiGap, isNoAiMessage, renderAiGap } from '../aiNeed';
import { local } from '../safeStorage';
import { state, tab, update, work } from '../store';
import {
  PAIRS_BUSY, TONE_BUSY, allPicked, decideTone, diffWords, ensureFixedPairs, isPairPicked, makePairs, pickPair, takeReadyPairs, toneError, toneStale, type WordPart,
} from '../toneFlow';
import { aiLoad, fitText, html, isBusy, on, CONFIRM_MS, sizeText, type Safe } from '../ui';
import { mergeIntoSamples, pasteCells, pasteNote, sortCells } from './tone.logic';

const DIFF_KEY = 'seteuk.pairs.showDiff';
function readShowDiff(): boolean {
  try {
    return local().getItem(DIFF_KEY) === '1';
  } catch {
    return false;
  }
}
function writeShowDiff(v: boolean): void {
  try {
    local().setItem(DIFF_KEY, v ? '1' : '0');
  } catch {
    /* 저장소를 쓰지 못하면 이번 화면에서만 유지 */
  }
}
let showDiff = readShowDiff();
/** 시험용: 다른 부분 표시 선택을 기본(꺼짐)으로 돌림 */
export function resetPairsDiff(): void {
  showDiff = false;
  try {
    local().removeItem(DIFF_KEY);
  } catch {
    /* 저장소 정리 실패 무시 */
  }
}
let pastOpen = false;
let pasteMsg = '';
let ownOpenNo: number | null = null;
const ownDraft = new Map<number, string>();
let freshFor: Work | null = null;
let freshTimer: ReturnType<typeof setTimeout> | undefined;
function cancelFresh(): void {
  freshFor = null;
  clearTimeout(freshTimer);
  freshTimer = undefined;
}

/** 기다리는 동안 다른 화면으로 옮겼으면 그 화면을 건드리지 않음 */
const redraw = (): void => {
  if (state().screen === 'pairs' || state().screen === 'toneCheck') refresh();
};

const doneCount = (tw: ToneWork): number => tw.pairs.filter((p) => isPairPicked(tw.picks.find((x) => x.no === p.no))).length;
const leftOf = (tw: ToneWork): number => tw.pairs.length - doneCount(tw);
const percent = (tw: ToneWork): number => Math.round((doneCount(tw) / tw.pairs.length) * 100);
const progressText = (tw: ToneWork): string => (leftOf(tw) ? `${leftOf(tw)}개 남았습니다` : `${tw.pairs.length}개를 모두 골랐습니다`);

function goCheck(): void {
  const w = work();
  if (!allPicked(w.pairs)) return;
  show('toneCheck');
  // 고른 것이 그대로면 이미 정한 말투를 보여 주기만 함. 쓸 AI가 없으면 부르지 않고 표현 정하기 화면이 안내함
  if ((!w.pairs!.decision || toneStale(w)) && !aiGap()) void decideTone(tab(), redraw);
}

function next(w: Work): StepNext {
  if (isBusy(PAIRS_BUSY)) return { why: '새 보기를 만들고 있습니다' };
  if (!w.pairs) return { why: '「문장 고르기 시작」을 먼저 눌러 주세요' };
  return allPicked(w.pairs) ? { onNext: goCheck } : { why: `문장을 ${leftOf(w.pairs)}개 더 골라 주세요` };
}

const sentence = (parts: WordPart[]): Safe[] => {
  const out: Safe[] = [];
  for (let i = 0; i < parts.length; ) {
    const p = parts[i]!;
    if (i > 0) out.push(html` `);
    if (!p.diff) {
      out.push(html`${p.text}`);
      i++;
      continue;
    }
    const chunk: string[] = [];
    while (i < parts.length && parts[i]!.diff) chunk.push(parts[i++]!.text);
    out.push(html`<span class="pr-diff">${chunk.join(' ')}</span>`);
  }
  return out;
};

const footText = (picked: boolean): string => (picked ? '이 문장을 골랐습니다' : '이 문장 고르기');

function card(tw: ToneWork, i: number): Safe {
  const p = tw.pairs[i]!;
  const pick = tw.picks.find((x) => x.no === p.no);
  const picked = pick?.picked;
  const [a, b] = diffWords(p.a, p.b);
  const aHas = a.some((x) => x.diff);
  const bHas = b.some((x) => x.diff);
  const opt = (side: 'a' | 'b', parts: WordPart[], emptyOtherSide: boolean): Safe =>
    html`<button type="button" class="pr-opt${picked === side ? ' on' : picked ? ' off' : ''}" data-no="${p.no}" data-side="${side}" aria-pressed="${picked === side ? 'true' : 'false'}"><span class="pick-mark" aria-hidden="true">✓</span><span class="pr-text">${sentence(parts)}</span>${emptyOtherSide ? html`<span class="pr-diff-note">표시한 부분을 뺀 문장입니다</span>` : ''}<span class="pr-foot">${footText(picked === side)}</span></button>`;
  const ownOpen = ownOpenNo === p.no;
  const ownVal = ownDraft.get(p.no) ?? (picked === 'own' ? (pick?.text ?? '') : '');
  return html`<article class="pr-card" role="group" aria-label="${i + 1}번째 보기"><div class="pr-no">${i + 1} / ${tw.pairs.length}${picked === 'own' ? html` <span class="chip">직접 쓴 문장</span>` : ''}</div><div class="pr-opts">${opt('a', a, !aHas && bHas)}${opt('b', b, !bHas && aHas)}</div>
    <div class="pr-own-row">${ownOpen
      ? html`<div class="pr-own-box"><label class="pr-help" for="pr-own-${p.no}">마음에 드는 한 문장을 직접 써 주세요. 직접 쓴 문장은 말투를 정할 때 본보기로 씁니다.</label><textarea class="big" id="pr-own-${p.no}" data-own="${p.no}" rows="2" placeholder="마음에 드는 말투로 한 문장을 써 주세요">${ownVal}</textarea><div class="pr-own-btns"><button type="button" class="btn sm primary" data-own-save="${p.no}">이 문장으로 저장</button><button type="button" class="btn sm" data-own-cancel="${p.no}">취소</button></div></div>`
      : html`<button type="button" class="btn sm ghost pr-own-btn" data-act="own" data-no="${p.no}" aria-expanded="false">${picked === 'own' ? '직접 쓴 문장 고치기' : '둘 다 어색해요 · 직접 쓰기'}</button>${picked === 'own' && pick?.text ? html`<p class="pr-own-saved">${pick.text}</p>` : ''}`}</div></article>`;
}

function pastBox(w: Work): Safe {
  const c = copyOf(tab());
  const list = w.tone.samples.length ? w.tone.samples : [''];
  const n = list.filter((x) => x.trim()).length;
  return html`<details class="pr-past" ${pastOpen ? 'open' : ''}><summary>${c.pastRecord}도 함께 참고하기 <span class="opt-tag">선택</span>${n ? html` <span class="chip">${n}편</span>` : ''}</summary>
    <p class="pr-help">${c.tonePasteHelp}</p>
    ${list.map(
      (text, i) => html`<div class="pr-past-row"><textarea class="big" data-i="${i}" rows="4" aria-label="${c.pastRecord} ${i + 1}" placeholder="${c.pastRecordPlaceholder}">${text}</textarea><div class="pr-past-foot"><span data-size="${i}">${sizeText(text)}</span><button type="button" class="btn sm danger" data-x="${i}" aria-label="${c.pastRecord} ${i + 1} 지우기">지우기</button></div></div>`,
    )}
    ${pasteMsg ? html`<p class="pr-help" role="status">${pasteMsg}</p>` : ''}
    <button type="button" class="btn sm" data-act="addPast">칸 추가</button></details>`;
}

registerScreen({
  id: 'pairs',
  render(root) {
    root.classList.add('body', 'pr');
    const w = work();
    const t = tab();
    // 들어오면 과목의 고정 10문제를 바로 띄움. AI는 「새 문제 받기」를 누를 때만 부름
    ensureFixedPairs(t);
    const tw = w.pairs;
    const isCombo = !!tw?.pairs.some((p) => !!p.aSides);
    const making = isBusy(PAIRS_BUSY);
    const busy = making || isBusy(TONE_BUSY);
    const load = making ? aiLoad('새 보기를 만들고 있어요', { inline: true, key: PAIRS_BUSY }) : '';
    // 「새 문제 받기」가 AI가 없어 막혔으면 무엇이 비었는지와 설정 단추를 보임
    const pairsGap = toneError.pairs && !making && isNoAiMessage(toneError.pairs) ? aiGapFor(toneError.pairs) : null;
    const err = pairsGap
      ? renderAiGap(pairsGap, '새 문제 받기')
      : toneError.pairs && !making ? html`<p class="err" role="alert">${toneError.pairs}</p>` : '';
    root.innerHTML = (tw
      ? html`<div class="pr-bar"><div class="pr-prog"><strong data-left role="status">${progressText(tw)}</strong><span class="pr-meter" aria-hidden="true"><i style="width:${percent(tw)}%"></i></span></div>
          <div class="pr-tools"><button type="button" class="btn sm" data-act="diff" aria-pressed="${showDiff ? 'true' : 'false'}" title="두 문장에서 달라진 부분에 색으로 표시합니다">다른 부분 표시</button>${isCombo ? '' : html`<button type="button" class="btn sm" data-act="fresh" ${busy ? 'disabled' : ''} title="지금 보기 대신 AI가 다른 문장 10쌍을 새로 만듭니다(1~2분)">${freshFor === w ? '고른 문장을 지우고 새로 받기' : '새 문제 받기'}</button>`}<button type="button" class="btn primary" data-act="check" ${busy || !allPicked(tw) ? 'disabled' : ''}>고른 결과로 표현 정하기</button></div>
          <p class="pr-help pr-bar-note">${isCombo
            ? '「다른 부분 표시」는 두 문장에서 달라진 곳을 색으로 짚어 줍니다.'
            : '「다른 부분 표시」는 두 문장에서 달라진 곳을 색으로 짚어 주며, 「새 문제 받기」는 AI가 다른 보기 10쌍을 새로 만듭니다(1~2분).'}</p></div>
        ${!isCombo && freshFor === w ? html`<div class="pr-confirm" role="status"><p>지금까지 고른 결과가 지워집니다. 고친 말과 확정한 표현은 남습니다.</p><button type="button" class="btn sm" data-act="cancel-fresh">취소</button></div>` : ''}
        ${err}${pastBox(w)}<p class="pr-sample-note" id="pairsSampleNote">빠르게 읽고 덜 어색한 쪽을 고르세요. 정답은 없습니다. 아래 보기는 표현을 고르기 위한 샘플 문장이며 우리 반 학생의 실제 기록이 아닙니다.</p><div aria-busy="${making ? 'true' : 'false'}" class="pr-list${showDiff ? ' show-diff' : ''}">${making ? load : tw.pairs.map((_, i) => card(tw, i))}</div>`
      : html`<div class="card pr-start"><h2 class="h2">비슷한 두 문장 가운데 하나를 열 번 고릅니다</h2>
          <p class="lead">고른 문장을 보고 선생님이 쓰시는 표현을 정합니다. 정답은 없으니 더 마음에 드는 쪽을 고르세요.</p>
          <p class="pr-help">예전 방식으로 정해 둔 표현이 있어 그대로 두었습니다. 시작하면 고른 문장으로 표현을 다시 정합니다.</p>
          <button type="button" class="btn primary" data-act="ready" ${busy ? 'disabled' : ''}>문장 고르기 시작</button>${err}</div>${pastBox(w)}`).s;
    setStepNext(next(w));
    root.querySelectorAll<HTMLTextAreaElement>('textarea[data-i]').forEach(fitText);
    bindAiGap(root, () => openSettings('ai'), () => {
      toneError.pairs = '';
      refresh();
    });

    on(root, 'click', '[data-act="ready"]', () => {
      takeReadyPairs(t);
      refresh();
    });
    on(root, 'click', '[data-act="fresh"]', (b) => {
      if (isBusy(PAIRS_BUSY) || isBusy(TONE_BUSY) || work().pairs?.pairs.some((p) => !!p.aSides)) return;
      if (work().pairs?.picks.length && freshFor !== work()) {
        cancelFresh();
        freshFor = work();
        freshTimer = setTimeout(() => { cancelFresh(); if (state().screen === 'pairs') refresh(); }, CONFIRM_MS);
        refresh();
        return;
      }
      cancelFresh();
      void makePairs(t, redraw);
    });
    on(root, 'click', '[data-act="cancel-fresh"]', () => { cancelFresh(); refresh(); });
    on(root, 'click', '[data-act="check"]', goCheck);
    on(root, 'click', '[data-act="diff"]', (b) => {
      showDiff = !showDiff;
      writeShowDiff(showDiff);
      b.setAttribute('aria-pressed', String(showDiff));
      root.querySelector('.pr-list')?.classList.toggle('show-diff', showDiff);
    });
    on(root, 'click', '[data-act="own"]', (b) => {
      if (isBusy(PAIRS_BUSY)) return;
      const no = Number(b.dataset.no);
      const existing = work().pairs?.picks.find((x) => x.no === no);
      if (!ownDraft.has(no) && existing?.picked === 'own' && existing.text) ownDraft.set(no, existing.text);
      ownOpenNo = no;
      refresh();
      root.querySelector<HTMLTextAreaElement>(`textarea[data-own="${no}"]`)?.focus();
    });
    on(root, 'input', 'textarea[data-own]', (el) => {
      const ta = el as HTMLTextAreaElement;
      ownDraft.set(Number(ta.dataset.own), ta.value);
      fitText(ta);
    });
    on(root, 'click', '[data-own-cancel]', (b) => {
      ownDraft.delete(Number(b.dataset.ownCancel));
      ownOpenNo = null;
      refresh();
    });
    on(root, 'click', '[data-own-save]', (b) => {
      const cur = work();
      if (!cur.pairs || isBusy(PAIRS_BUSY)) return;
      const no = Number(b.dataset.ownSave);
      const ta = root.querySelector<HTMLTextAreaElement>(`textarea[data-own="${no}"]`);
      const text = (ta?.value ?? ownDraft.get(no) ?? '').trim();
      if (!text) {
        ta?.focus();
        return;
      }
      pickPair(cur, no, 'own', text);
      ownDraft.delete(no);
      ownOpenNo = null;
      refresh();
    });
    // 고를 때마다 화면을 다시 그리지 않음(보던 자리와 키보드 위치 유지)
    on(root, 'click', '.pr-opt', (b) => {
      const cur = work();
      if (!cur.pairs || isBusy(PAIRS_BUSY)) return;
      const no = Number(b.dataset.no);
      const wasOwnOpen = ownOpenNo === no;
      pickPair(cur, no, b.dataset.side === 'b' ? 'b' : 'a');
      if (wasOwnOpen) ownOpenNo = null;
      ownDraft.delete(no);
      if (wasOwnOpen) {
        refresh();
        return;
      }
      b.parentElement!.querySelectorAll<HTMLElement>('.pr-opt').forEach((x) => {
        const me = x === b;
        x.classList.toggle('on', me);
        x.classList.toggle('off', !me);
        x.setAttribute('aria-pressed', String(me));
        x.querySelector('.pr-foot')!.textContent = footText(me);
      });
      const cardEl = b.closest('.pr-card');
      cardEl?.querySelector('.pr-own-saved')?.remove();
      cardEl?.querySelector('.pr-no .chip')?.remove();
      const ownBtn = cardEl?.querySelector('.pr-own-btn');
      if (ownBtn) ownBtn.textContent = '둘 다 어색해요 · 직접 쓰기';
      root.querySelector('[data-left]')!.textContent = progressText(cur.pairs);
      (root.querySelector('.pr-meter i') as HTMLElement).style.width = `${percent(cur.pairs)}%`;
      (root.querySelector('[data-act="check"]') as HTMLButtonElement).disabled = isBusy(TONE_BUSY) || !allPicked(cur.pairs);
      refreshNav(next(cur));
    });

    root.querySelector('.pr-past')?.addEventListener('toggle', (e) => {
      pastOpen = (e.target as HTMLDetailsElement).open;
      if (pastOpen) root.querySelectorAll<HTMLTextAreaElement>('textarea[data-i]').forEach(fitText);
    });
    const setPast = (fn: (s: string[]) => string[]): void =>
      update((x) => void (x.tone.samples = fn(x.tone.samples.length ? x.tone.samples : [''])));
    on(root, 'input', 'textarea[data-i]', (el) => {
      const ta = el as HTMLTextAreaElement;
      const i = Number(ta.dataset.i);
      setPast((s) => s.map((x, j) => (j === i ? ta.value : x)));
      fitText(ta);
      root.querySelector(`[data-size="${i}"]`)!.textContent = sizeText(ta.value);
    });
    // 엑셀·구글 시트에서 여러 칸을 붙이면 칸마다 한 편으로 나눔(한 칸이나 평범한 글은 그대로 붙음)
    on(root, 'paste', 'textarea[data-i]', (el, ev) => {
      const cd = (ev as ClipboardEvent).clipboardData;
      const cells = cd && pasteCells(cd.getData('text/html') ?? '', cd.getData('text/plain') ?? '');
      if (!cells) return;
      ev.preventDefault();
      const { kept, skipped } = sortCells(cells);
      const cur = work().tone.samples;
      const res = mergeIntoSamples(cur.length ? cur : [''], Number(el.dataset.i), kept);
      setPast(() => res.samples);
      pasteMsg = res.added ? pasteNote(res.added, skipped, res.dropped, undefined, copyOf(tab()).pastRecord) : '나눠 넣을 글이 없습니다';
      refresh();
    });
    on(root, 'click', '[data-x]', (el) => {
      setPast((s) => s.filter((_, j) => j !== Number(el.dataset.x)));
      pasteMsg = '';
      refresh();
    });
    on(root, 'click', '[data-act="addPast"]', () => {
      setPast((s) => [...s, '']);
      refresh();
    });
  },
});
