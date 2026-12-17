/** 말투 화면 (Opus B 담당). 규칙은 docs/UI.md */
import { registerScreen, refresh, show, nextStep } from '../router';
import { work, update, tab } from '../store';
import { html, on, aiLoad, isBusy, setBusy, sizeText } from '../ui';
import { ai } from '../ai';
import { toneSamplesForAi } from '../workLogic';

const BUSY = 'tone.style';
let errMsg = '';

const filled = (samples: string[]): string[] => samples.filter((t) => t.trim());

/** 화면에 보일 칸(저장된 것이 없으면 빈 칸 하나) */
const boxes = (samples: string[]): string[] => (samples.length ? samples : ['']);

function setSamples(fn: (s: string[]) => string[]): void {
  update((w) => {
    w.tone.samples = fn(boxes(w.tone.samples));
  });
}

function goNext(): void {
  const n = nextStep('tone');
  if (n) show(n);
}

/** 「다음」: 예전 세특이 있으면 말투를 살펴 지침을 만든 뒤 다음 단계로. 없으면 건너뛰기와 같음 */
async function leave(use: boolean): Promise<void> {
  if (isBusy(BUSY)) return;
  const t = tab();
  const samples = filled(work().tone.samples);
  if (!use || !samples.length) {
    update((_w, s) => {
      s.works[t].tone.used = false;
      // 동아리 탭은 표현 월드컵이 없어 말투 지침이 여기서만 정해짐 → 건너뛰면 비움
      if (t === 'club') s.works[t].styleGuide = '';
    });
    goNext();
    return;
  }
  setBusy(BUSY, true);
  errMsg = '';
  refresh();
  try {
    const guide = await ai().styleGuide({ chosen: [], toneSamples: toneSamplesForAi(work()), requests: [] });
    update((_w, s) => {
      s.works[t].tone.used = true;
      s.works[t].styleGuide = guide;
    });
  } catch (e) {
    errMsg = (e as Error).message;
  } finally {
    setBusy(BUSY, false);
    refresh();
  }
  if (!errMsg) goNext();
}

/** 말투 지침 글 → 「이름: 내용」 줄은 표로, 나머지는 그대로 */
function guideCard(guide: string, n: number) {
  const lines = guide.split('\n').map((l) => l.trim()).filter(Boolean);
  const kv = lines.map((l) => {
    const i = l.indexOf(':');
    return i > 0 && i < 16 ? html`<dt>${l.slice(0, i).trim()}</dt><dd>${l.slice(i + 1).trim()}</dd>` : html`<dt></dt><dd>${l}</dd>`;
  });
  return html`<div class="card soft"><div class="label">말투 특징 <span class="chip">${n}편에서 파악</span></div><dl class="kv">${kv}</dl></div>`;
}

registerScreen({
  id: 'tone',
  render(root) {
    root.classList.add('body');
    const w = work();
    const list = boxes(w.tone.samples);
    const busy = isBusy(BUSY);
    const n = filled(list).length;
    const showGuide = w.tone.used && !!w.styleGuide.trim() && n > 0;
    const kind = tab() === 'club' ? '특기사항' : '세특';

    root.innerHTML = html`<h2 class="h2">말투</h2>
      <p class="lead">선생님이 <span class="em-key">과거에 작성한 ${kind} 내용</span>이 있다면 <span class="em-ask">첨부해주세요.</span></p>
      <div class="grid2">
        <div>
          <div class="label">예전 ${kind} <span class="opt-tag">선택</span></div>
          <div>${list.map(
            (t, i) => html`<div class="tone"><textarea class="big" data-i="${i}" aria-label="예전 ${kind} ${i + 1}" ${busy ? 'disabled' : ''}>${t}</textarea>
              <div class="tone-h"><span data-size="${i}">${sizeText(t)}</span><button type="button" class="tone-x" data-x="${i}" aria-label="지우기" ${busy ? 'disabled' : ''}>×</button></div></div>`,
          )}</div>
          <button type="button" class="btn sm" data-act="add" ${busy ? 'disabled' : ''}>한 편 더 넣기</button>
          <div class="btns"><button type="button" class="btn ghost" data-act="skip" ${busy ? 'disabled' : ''}>건너뛰기</button><button type="button" class="btn primary" data-act="go" ${busy ? 'disabled' : ''}>다음</button></div>
          ${busy ? aiLoad('AI가 말투를 살피고 있어요', { inline: true }) : ''}
          ${errMsg ? html`<p class="err">${errMsg}</p>` : ''}
        </div>
        <div>${showGuide ? guideCard(w.styleGuide, n) : ''}</div>
      </div>`.s;

    // 글을 칠 때는 다시 그리지 않고 값과 크기 표시만 고침(커서 유지)
    on(root, 'input', 'textarea[data-i]', (el) => {
      const ta = el as HTMLTextAreaElement;
      const i = Number(ta.dataset.i);
      const v = ta.value;
      setSamples((s) => s.map((x, j) => (j === i ? v : x)));
      const out = root.querySelector(`[data-size="${i}"]`);
      if (out) out.textContent = sizeText(v);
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
    on(root, 'click', '[data-act="add"]', () => {
      if (isBusy(BUSY)) return;
      setSamples((s) => [...s, '']);
      refresh();
    });
    on(root, 'click', '[data-act="skip"]', () => void leave(false));
    on(root, 'click', '[data-act="go"]', () => {
      errMsg = '';
      void leave(true);
    });
  },
});
