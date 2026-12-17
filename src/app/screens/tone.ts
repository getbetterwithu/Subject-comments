/** 말투 화면 (Opus B 담당). 규칙은 docs/UI.md */
import { registerScreen, refresh, show, nextStep, prevStepButton, stepLock, lockWhy, stepLabel } from '../router';
import { work, update, tab } from '../store';
import { html, on, aiLoad, isBusy, setBusy, sizeText, raw, ICON } from '../ui';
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

/** 다음 단계로(잠겨 있으면 움직이지 않음: 버튼이 꺼져 있고 옆에 까닭이 보임) */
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
function guideCard(guide: string, n: number) {
  const lines = guide.split('\n').map((l) => l.trim()).filter(Boolean);
  const kv = lines.map((l) => {
    const i = l.indexOf(':');
    return i > 0 && i < 16 ? html`<dt>${l.slice(0, i).trim()}</dt><dd>${l.slice(i + 1).trim()}</dd>` : html`<dt></dt><dd>${l}</dd>`;
  });
  return html`<div class="tone-result"><div class="h3">분석한 말투 <span class="chip">예전 세특 ${n}편 분석</span></div><dl class="kv">${kv}</dl><p class="up-hint">말투가 다르면 예전 세특을 고친 뒤 다시 분석해 주세요.</p></div>`;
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

    const ready = showGuide;
    const nextLock = stepLock(nextStep('tone') ?? 'expr');
    root.innerHTML = html`<h2 class="h2">말투</h2>
      <div class="tone1">
        <div>
          <div class="label">예전 ${kind} <span class="opt-tag">선택</span></div>
          <div>${list.map(
            (t, i) => html`<div class="tone"><textarea class="big" data-i="${i}" aria-label="예전 ${kind} ${i + 1}" placeholder="예전에 쓴 ${kind}을 붙여 넣어 주세요" ${busy ? 'disabled' : ''}>${t}</textarea>
              <div class="tone-h"><span data-size="${i}">${sizeText(t)}</span><button type="button" class="btn sm" data-x="${i}" aria-label="예전 ${kind} ${i + 1} 삭제" ${busy ? 'disabled' : ''}>삭제</button></div></div>`,
          )}</div>
          <div class="tone-tools"><button type="button" class="btn sm" data-act="add" ${busy ? 'disabled' : ''}>예전 ${kind} 추가</button><span class="grow"></span><button type="button" class="btn" data-act="analyze" ${busy || !n ? 'disabled' : ''}>말투 분석</button></div>
          ${busy ? aiLoad('AI가 말투를 분석하고 있어요', { inline: true }) : ''}
          ${errMsg ? html`<p class="err">${errMsg}</p>` : ''}
        </div>
        <div>${ready
          ? guideCard(w.styleGuide, n)
          : html`<div class="tone-result empty"><svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 17c0-4 1.5-7 5-9M13 17c0-4 1.5-7 5-9"/></svg><span>예전 ${kind}을 넣고 「말투 분석」을 누르면<br>문장 끝·길이·짜임이 여기에 보입니다.</span></div>`}</div>
      </div>
      <div class="actionbar actfoot">
        ${prevStepButton('tone')}
        <span class="grow"></span>
        ${n && !ready ? html`<span class="exp">말투 분석을 마치면 다음 단계로 갈 수 있습니다</span>` : ''}
        ${lockWhy(nextLock)}
        <button type="button" class="btn" data-act="skip" ${busy || nextLock ? 'disabled' : ''}>건너뛰기</button>
        <button type="button" class="btn primary" data-act="go" ${busy || !ready || nextLock ? 'disabled' : ''}>다음 단계: ${stepLabel(nextStep('tone'))}${raw(ICON.right)}</button>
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
    on(root, 'click', '[data-act="skip"]', () => skip());
    on(root, 'click', '[data-act="analyze"]', () => void analyze());
    on(root, 'click', '[data-act="go"]', () => {
      if (isBusy(BUSY) || !(work().tone.used && work().styleGuide.trim())) return;
      goNext();
    });
  },
});
