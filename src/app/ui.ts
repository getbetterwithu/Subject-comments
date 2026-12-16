/** 화면 공통 부품. 사용법은 docs/UI.md */

/** 이미 안전하게 만든 HTML 조각 */
export class Safe {
  constructor(readonly s: string) {}
  toString(): string {
    return this.s;
  }
}

export function esc(v: unknown): string {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** 글자를 그대로 HTML로 넣을 때만(직접 쓴 고정 문구). 학생 응답·AI 응답에는 쓰지 않음 */
export const raw = (s: string): Safe => new Safe(s);

function part(v: unknown): string {
  if (v instanceof Safe) return v.s;
  if (Array.isArray(v)) return v.map(part).join('');
  if (v === null || v === undefined || v === false || v === true) return '';
  return esc(v);
}

/** 값이 자동으로 이스케이프되는 템플릿. 배열은 이어 붙이고, false·null은 빈 칸 */
export function html(strings: TemplateStringsArray, ...values: unknown[]): Safe {
  let out = strings[0]!;
  for (let i = 0; i < values.length; i++) out += part(values[i]) + strings[i + 1]!;
  return new Safe(out);
}

/** root 안에서 selector에 맞는 요소의 이벤트를 한 번에 받음 */
export function on<E extends Event = Event>(
  root: HTMLElement,
  type: string,
  selector: string,
  handler: (el: HTMLElement, ev: E) => void,
): void {
  root.addEventListener(type, (ev) => {
    const t = ev.target as Element | null;
    const el = t?.closest?.(selector) as HTMLElement | null;
    if (el && root.contains(el)) handler(el, ev as E);
  });
}

/** AI가 일하는 동안 보이는 표시. pct를 주면 진행 막대, 없으면 흐르는 막대 */
export function aiLoad(msg: string, opts: { pct?: number; count?: string; inline?: boolean } = {}): Safe {
  const bar =
    opts.pct === undefined
      ? raw('<span class="ai-bar indet"><i></i></span>')
      : html`<span class="ai-bar"><i style="width:${Math.max(0, Math.min(100, Math.round(opts.pct)))}%"></i></span>`;
  return html`<div class="ai-load ${opts.inline ? 'inline' : ''}" role="status" aria-live="polite"><span class="ai-dots"><i></i><i></i><i></i></span><span>${msg}</span>${opts.count ? html`<span class="ai-cnt">${opts.count}</span>` : ''}${bar}</div>`;
}

/** 나이스 바이트: 한글 3, 영문·숫자 1, 줄바꿈 1 */
export function nisBytes(s: string): number {
  let b = 0;
  for (const ch of s) b += ch === '\n' ? 1 : ch.codePointAt(0)! < 128 ? 1 : 3;
  return b;
}

/** 「1,234바이트 · 411자」 */
export function sizeText(s: string): string {
  return `${nisBytes(s).toLocaleString('ko-KR')}바이트 · ${[...s].length}자`;
}

/** 파일로 내려받기 */
export function download(fileName: string, data: Blob): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data);
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** 파일 고르기 창을 열고 고른 파일을 돌려줌(취소하면 null) */
export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

/**
 * 지우기처럼 되돌릴 수 없는 단추: 첫 번째 누름에는 글자만 armedLabel로 바뀌고 false,
 * 3초 안에 다시 누르면 true.
 */
export function pressTwice(btn: HTMLElement, armedLabel: string): boolean {
  if (btn.dataset.armed) {
    delete btn.dataset.armed;
    btn.textContent = btn.dataset.label ?? btn.textContent;
    return true;
  }
  btn.dataset.armed = '1';
  btn.dataset.label = btn.textContent ?? '';
  btn.textContent = armedLabel;
  setTimeout(() => {
    if (btn.dataset.armed) {
      delete btn.dataset.armed;
      btn.textContent = btn.dataset.label ?? '';
    }
  }, 3000);
  return false;
}

/** 단추 글자를 2초 동안 바꿨다 되돌림(「불러오기 실패」 등) */
export function flash(btn: HTMLElement, msg: string): void {
  const label = btn.dataset.label || btn.textContent || '';
  btn.dataset.label = label;
  btn.textContent = msg;
  setTimeout(() => {
    btn.textContent = label;
  }, 2000);
}

/* ───── 바쁨 표시: 같은 일을 두 번 시키지 않게 ───── */
const busySet = new Set<string>();
export const isBusy = (key: string): boolean => busySet.has(key);
export function setBusy(key: string, v: boolean): void {
  if (v) busySet.add(key);
  else busySet.delete(key);
}

/** 화면에서 쓰는 작은 그림(인라인 SVG, 고정 문자열) */
const svg = (d: string, size = 16, sw = 2): string =>
  `<svg viewBox="0 0 16 16" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ICON = {
  check: svg('<path d="M3 8.6l3.1 3.1L13 4.7"/>', 14, 2.4),
  left: svg('<path d="M10 3L5 8l5 5"/>'),
  right: svg('<path d="M6 3l5 5-5 5"/>'),
  x: svg('<path d="M4 4l8 8M12 4l-8 8"/>', 14),
  mark: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h9l4 4v14H6z"/><path d="M9.5 10h6M9.5 14h3"/><path d="M12.5 18l1.8 1.8 3.4-3.9"/></svg>',
} as const;
