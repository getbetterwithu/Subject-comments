/** 말투 화면 (Opus B 담당). 규칙은 docs/UI.md */
import type { Tab } from '../../types';
import { copyOf } from '../copy';
import { registerScreen, refresh, show, nextStep, stepLock, setStepNext, type StepNext } from '../router';
import { work, update, tab } from '../store';
import { fitText, html, on, aiLoad, isBusy, setBusy, sizeText, raw, ICON } from '../ui';
import { ai } from '../ai';
import { toneSamplesForAi } from '../workLogic';
import { mergeIntoSamples, pasteCells, pasteNote, sortCells } from './tone.logic';

const BUSY = 'tone.style';
let errMsg = '';
/** 표 붙여넣기 안내 한 줄과, 「붙여넣기 되돌리기」로 돌아갈 상자들 */
let pasteMsg = '';
let beforePaste: string[] | null = null;

const filled = (samples: string[]): string[] => samples.filter((t) => t.trim());

/** 화면에 보일 칸(저장된 것이 없으면 빈 칸 하나) */
const boxes = (samples: string[]): string[] => (samples.length ? samples : ['']);

function setSamples(fn: (s: string[]) => string[]): void {
  update((w) => {
    w.tone.samples = fn(boxes(w.tone.samples));
  });
}

/** 머리 줄 「다음 단계」: 말투 분석을 마쳐야 켜짐(아니면 건너뛰기 안내) */
function toneNext(): StepNext {
  const n = nextStep('tone');
  const lock = n ? stepLock(n) : null;
  if (lock) return { why: lock };
  if (isBusy(BUSY)) return { why: 'AI가 표현을 분석하고 있습니다' };
  const w = work();
  if (!(w.tone.used && w.styleGuide.trim())) return { why: '「표현 분석」을 마치거나 「건너뛰기」를 눌러 주세요' };
  return { onNext: goNext };
}

/** 다음 단계로(잠겨 있으면 움직이지 않음: 버튼이 꺼져 있고 옆에 이유가 보임) */
function goNext(): void {
  const n = nextStep('tone');
  if (n && !stepLock(n)) show(n);
}

/** 「건너뛰기」: 예전 세특 없이 다음 단계로(단계 막대에 「건너뜀」) */
function skip(): void {
  if (isBusy(BUSY)) return;
  const n = nextStep('tone');
  if (n && stepLock(n)) return;
  const t = tab();
  update((_w, s) => {
    s.works[t].tone.used = false;
    s.works[t].tone.skipped = true;
    // 동아리 탭은 말투 지침이 여기서만 정해지는 경우가 있어 건너뛰면 비움
    if (t === 'club') s.works[t].styleGuide = '';
  });
  goNext();
}

/** 「말투 분석」: 예전 세특으로 말투 지침을 만들어 같은 화면 오른쪽에 보여 줌(넘어가지 않음) */
async function analyze(): Promise<void> {
  if (isBusy(BUSY)) return;
  const t = tab();
  if (!filled(work().tone.samples).length) return;
  setBusy(BUSY, true);
  errMsg = '';
  refresh();
  try {
    const guide = await ai().styleGuide({ chosen: [], toneSamples: toneSamplesForAi(work()), requests: [] });
    update((_w, s) => {
      s.works[t].tone.used = true;
      delete s.works[t].tone.skipped;
      s.works[t].styleGuide = guide;
    });
  } catch (e) {
    errMsg = (e as Error).message;
  } finally {
    setBusy(BUSY, false);
    refresh();
  }
}

/** 말투 지침 글 → 「이름: 내용」 줄은 표로, 나머지는 그대로 */
function guideCard(guide: string, n: number, t: Tab) {
  const c = copyOf(t);
  const lines = guide.split('\n').map((l) => l.trim()).filter(Boolean);
  const kv = lines.map((l) => {
    const i = l.indexOf(':');
    return i > 0 && i < 16 ? html`<dt>${l.slice(0, i).trim()}</dt><dd>${l.slice(i + 1).trim()}</dd>` : html`<dt></dt><dd>${l}</dd>`;
  });
  return html`<div class="tone-result"><div class="h3">분석한 표현 <span class="chip">${c.toneAnalyzedChip(n)}</span></div><dl class="kv">${kv}</dl><p class="up-hint">${c.toneRetryHint}</p></div>`;
}

registerScreen({
  id: 'tone',
  render(root) {
    root.classList.add('body');
    const t = tab();
    const c = copyOf(t);
    const w = work();
    const list = boxes(w.tone.samples);
    const busy = isBusy(BUSY);
    const n = filled(list).length;
    const showGuide = w.tone.used && !!w.styleGuide.trim() && n > 0;

    const ready = showGuide;
    const nextLock = stepLock(nextStep('tone') ?? 'expr');
    root.innerHTML = html`<h2 class="h2">표현</h2>
      <div class="tone1">
        <div>
          <div class="label">${c.pastRecord} <span class="opt-tag">선택</span></div>
          <div>${list.map(
            (text, i) => html`<div class="tone"><textarea class="big" data-i="${i}" aria-label="${c.pastRecord} ${i + 1}" placeholder="${c.pastRecordPlaceholder}" ${busy ? 'disabled' : ''}>${text}</textarea>
              <div class="tone-h"><span data-size="${i}">${sizeText(text)}</span>${
                i > 0 ? html`<button type="button" class="btn sm" data-join="${i}" aria-label="${c.pastRecord} ${i + 1}을 위 칸과 합치기" ${busy ? 'disabled' : ''}>위 칸과 합치기</button>` : ''
              }<button type="button" class="btn sm danger" data-x="${i}" aria-label="${c.pastRecord} ${i + 1} 삭제" ${busy ? 'disabled' : ''}>삭제</button></div></div>`,
          )}</div>
          ${pasteMsg ? html`<p class="up-note tone-paste-note" role="status">${pasteMsg}${beforePaste ? html` <button type="button" class="btn sm" data-act="undoPaste">붙여넣기 되돌리기</button>` : ''}</p>` : ''}
          <div class="tone-tools"><button type="button" class="btn sm" data-act="add" ${busy ? 'disabled' : ''}>${c.pastRecord} 추가</button><span class="grow"></span><button type="button" class="btn" data-act="skip" ${busy || nextLock ? 'disabled' : ''} title="${nextLock ?? ''}">건너뛰기</button><button type="button" class="btn primary" data-act="analyze" ${busy || !n ? 'disabled' : ''}>표현 분석</button></div>
          <p class="tone-paste-help">${c.tonePasteHelp}</p>
          ${busy ? aiLoad('AI가 표현을 분석하고 있어요', { inline: true, key: BUSY }) : ''}
          ${errMsg ? html`<p class="err">${errMsg}</p>` : ''}
        </div>
        <div>${ready
          ? guideCard(w.styleGuide, n, t)
          : html`<div class="tone-result empty"><svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 17c0-4 1.5-7 5-9M13 17c0-4 1.5-7 5-9"/></svg><span>${c.toneEmptyGuide}<br>문장 끝·길이·짜임이 여기에 보입니다.</span></div>`}</div>
      </div>
`.s;
    setStepNext(toneNext());
    root.querySelectorAll<HTMLTextAreaElement>('textarea[data-i]').forEach(fitText);

    // 글을 칠 때는 다시 그리지 않고 값과 크기 표시만 고침(커서 유지)
    on(root, 'input', 'textarea[data-i]', (el) => {
      const ta = el as HTMLTextAreaElement;
      const i = Number(ta.dataset.i);
      const v = ta.value;
      setSamples((s) => s.map((x, j) => (j === i ? v : x)));
      fitText(ta);
      const out = root.querySelector(`[data-size="${i}"]`);
      if (out) out.textContent = sizeText(v);
      // 「말투 분석」 버튼은 글이 하나라도 있으면 켬(다시 그리지 않으므로 여기서 고침)
      const btn = root.querySelector('[data-act="analyze"]') as HTMLButtonElement | null;
      if (btn) btn.disabled = isBusy(BUSY) || !filled(work().tone.samples).length;
    });
    on(root, 'click', '[data-x]', (el) => {
      if (isBusy(BUSY)) return;
      const i = Number(el.dataset.x);
      setSamples((s) => {
        const next = s.filter((_, j) => j !== i);
        return next.length ? next : [''];
      });
      refresh();
    });
    // 엑셀·구글 시트·한글 표에서 여러 칸을 붙이면 칸 하나를 예전 세특 하나로 나눔(한 칸·평범한 글은 그대로 붙음)
    on(root, 'paste', 'textarea[data-i]', (el, ev) => {
      const e = ev as ClipboardEvent;
      const cd = e.clipboardData;
      if (!cd || isBusy(BUSY)) return;
      const cells = pasteCells(cd.getData('text/html') ?? '', cd.getData('text/plain') ?? '');
      if (!cells) return;
      e.preventDefault();
      const i = Number((el as HTMLTextAreaElement).dataset.i);
      const { kept, skipped } = sortCells(cells);
      const before = boxes(work().tone.samples);
      const res = mergeIntoSamples(before, i, kept);
      beforePaste = res.added ? [...before] : null;
      setSamples(() => res.samples);
      pasteMsg = res.added ? pasteNote(res.added, skipped, res.dropped, undefined, copyOf(tab()).pastRecord) : `나눠 넣을 글이 없습니다(건너뛴 칸 ${skipped}개${res.dropped ? ` · 상한을 넘은 ${res.dropped}개` : ''})`;
      refresh();
    });
    on(root, 'click', '[data-act="undoPaste"]', () => {
      if (!beforePaste) return;
      const prev = beforePaste;
      beforePaste = null;
      pasteMsg = '';
      setSamples(() => prev);
      refresh();
    });
    on(root, 'click', '[data-join]', (el) => {
      if (isBusy(BUSY)) return;
      const i = Number(el.dataset.join);
      setSamples((s) => {
        if (i <= 0 || i >= s.length) return s;
        const merged = [s[i - 1]!.trim(), s[i]!.trim()].filter(Boolean).join('\n');
        return [...s.slice(0, i - 1), merged, ...s.slice(i + 1)];
      });
      refresh();
    });
    on(root, 'click', '[data-act="add"]', () => {
      if (isBusy(BUSY)) return;
      setSamples((s) => [...s, '']);
      refresh();
    });
    on(root, 'click', '[data-act="skip"]', () => skip());
    on(root, 'click', '[data-act="analyze"]', () => void analyze());
    on(root, 'click', '[data-act="go"]', () => {
      if (isBusy(BUSY) || !(work().tone.used && work().styleGuide.trim())) return;
      goNext();
    });
  },
});
