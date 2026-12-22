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

/* ───── AI가 일하는 동안 보이는 표시: 도는 표시 · 무엇을 하는지 · 지난 시간 ───── */
/** 이 시간이 넘으면 「평소보다 오래 걸리고 있습니다」를 덧붙임(초) */
export const AI_LATE_SEC = 40;
export const AI_LATE_TEXT = '평소보다 오래 걸리고 있습니다';
/** 일마다 시작 시각. 화면을 다시 그려도 지난 시간이 이어지게 key로 기억 */
const aiSince = new Map<string, number>();
let aiTick: ReturnType<typeof setInterval> | null = null;
/** 하는 일이 중간에 바뀌는 표시(초안 쓰기 → 검수 → 다듬기): 1초마다 문구와 시작 시각을 다시 읽음 */
const aiMsgs = new Map<string, () => string>();
const aiSinces = new Map<string, () => number | undefined>();

/** 「0:07」 */
export function clockText(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** 일을 시작한 시각(처음 부르면 지금으로 정함) */
export function aiStart(key: string): number {
  let t = aiSince.get(key);
  if (t === undefined) aiSince.set(key, (t = Date.now()));
  return t;
}
/** 일이 끝나면 시각을 지움(다음 일은 0:00부터) */
export function aiEnd(key: string): void {
  aiSince.delete(key);
}

/** 화면에 떠 있는 표시의 시간을 1초마다 고침. 표시가 하나도 없으면 멈춤 */
function aiUpdate(): void {
  if (typeof document === 'undefined') return;
  const els = document.querySelectorAll<HTMLElement>('[data-ai-since]');
  if (!els.length) {
    if (aiTick) clearInterval(aiTick);
    aiTick = null;
    aiMsgs.clear();
    aiSinces.clear();
    return;
  }
  const now = Date.now();
  els.forEach((el) => {
    const sinceFn = el.dataset.aiMsg ? aiSinces.get(el.dataset.aiMsg) : undefined;
    if (sinceFn) {
      const nextSince = sinceFn();
      if (nextSince !== undefined && String(nextSince) !== el.dataset.aiSince) {
        el.dataset.aiSince = String(nextSince);
        el.querySelector('.ai-late')?.remove();
      }
    }
    const sec = (now - Number(el.dataset.aiSince)) / 1000;
    const fn = el.dataset.aiMsg ? aiMsgs.get(el.dataset.aiMsg) : undefined;
    const m = fn ? el.querySelector('.ai-msg') : null;
    if (m && fn && m.textContent !== fn()) m.textContent = fn();
    const tm = el.querySelector('.ai-time');
    if (tm) tm.textContent = clockText(sec);
    if (sec >= AI_LATE_SEC && !el.querySelector('.ai-late')) el.insertAdjacentHTML('beforeend', `<span class="ai-late">${AI_LATE_TEXT}</span>`);
  });
}
/** 시간 고침을 멈춤(시험에서 가짜 시계로 바꿀 때) */
export function aiClockStop(): void {
  if (aiTick) clearInterval(aiTick);
  aiTick = null;
}
function aiWatch(): void {
  if (aiTick || typeof setInterval !== 'function') return;
  aiTick = setInterval(aiUpdate, 1000);
}

/** 도는 표시(움직임 줄이기 설정이면 멈춘 점 세 개로 바뀜) */
const AI_SPIN = '<span class="ai-spin" aria-hidden="true"></span><span class="ai-dots" aria-hidden="true"><i></i><i></i><i></i></span>';

/** 표시 안쪽(도는 표시 · 문구 · [개수] · [막대] · 지난 시간 · [늦음 안내]). 감싸는 요소에 data-ai-since를 붙여야 시간이 흐름 */
export function aiParts(msg: string, since: number, extra: Safe | '' = ''): Safe {
  aiWatch();
  const sec = (Date.now() - since) / 1000;
  return html`${raw(AI_SPIN)}<span class="ai-msg">${msg}</span>${extra}<time class="ai-time" aria-hidden="true">${clockText(sec)}</time>${sec >= AI_LATE_SEC ? html`<span class="ai-late">${AI_LATE_TEXT}</span>` : ''}`;
}

/** AI가 일하는 동안 보이는 표시. pct를 주면 진행 막대, 없으면 흐르는 막대. key가 같으면 다시 그려도 시간이 이어짐(setBusy 키를 쓰면 끝날 때 저절로 지움) */
export function aiLoad(
  msg: string,
  opts: { pct?: number; count?: string; inline?: boolean; key?: string; since?: number; msgKey?: string; msgOf?: () => string; sinceOf?: () => number | undefined } = {},
): Safe {
  const bar =
    opts.pct === undefined
      ? raw('<span class="ai-bar indet"><i></i></span>')
      : html`<span class="ai-bar"><i style="width:${Math.max(0, Math.min(100, Math.round(opts.pct)))}%"></i></span>`;
  const since = opts.since ?? (opts.key ? aiStart(opts.key) : Date.now());
  if (opts.msgKey && opts.msgOf) aiMsgs.set(opts.msgKey, opts.msgOf);
  if (opts.msgKey && opts.sinceOf) aiSinces.set(opts.msgKey, opts.sinceOf);
  return html`<div class="ai-load ${opts.inline ? 'inline' : ''}" role="status" aria-live="polite" data-ai-since="${since}"${opts.msgKey ? html` data-ai-msg="${opts.msgKey}"` : ''}>${aiParts(msg, since, html`${opts.count ? html`<span class="ai-cnt">${opts.count}</span>` : ''}${bar}`)}</div>`;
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
 * 8초 안에 다시 누르면 true.
 */
export const CONFIRM_MS = 8000;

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
  }, CONFIRM_MS);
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
  if (v) {
    busySet.add(key);
    aiEnd(key);
    aiStart(key);
  } else {
    busySet.delete(key);
    aiEnd(key);
  }
}

/** 화면에서 쓰는 작은 그림(인라인 SVG, 고정 문자열) */
const svg = (d: string, size = 16, sw = 2): string =>
  `<svg viewBox="0 0 16 16" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ICON = {
  check: svg('<path d="M3 8.6l3.1 3.1L13 4.7"/>', 14, 2.4),
  left: svg('<path d="M10 3L5 8l5 5"/>'),
  right: svg('<path d="M6 3l5 5-5 5"/>'),
  x: svg('<path d="M4 4l8 8M12 4l-8 8"/>', 14),
  /** 앱 표지(사람과 말풍선). 바탕색은 currentColor라 앱마다 색만 바꿔 씀(세특 초록, 종합의견 남색) */
  mark: '<svg class="app-mark" viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><rect x="2" y="2" width="28" height="28" rx="8" fill="currentColor"/><circle cx="12" cy="12.5" r="3.6" fill="#fff"/><path d="M5.8 24c.6-4 3.2-6.2 6.2-6.2s5.6 2.2 6.2 6.2z" fill="#fff"/><path d="M17 7h9.5a1.5 1.5 0 0 1 1.5 1.5v5a1.5 1.5 0 0 1-1.5 1.5H22l-3 2.6V15h-2a1.5 1.5 0 0 1-1.5-1.5v-5A1.5 1.5 0 0 1 17 7z" fill="#7FE0C9"/><path d="M18.5 10.2h6M18.5 12.4h4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
} as const;

/** 여러 줄 칸을 글 길이만큼 늘림(칸 안 스크롤 없이 다 보이게). 한 줄 칸은 그대로 둠 */
export function fitText(el: Element | null | undefined): void {
  if (!(el instanceof HTMLTextAreaElement)) return;
  // 라우터가 화면을 붙인 뒤 실제 폭으로 다시 잰다.
  if (!el.isConnected) queueMicrotask(() => { if (el.isConnected) fitText(el); });
  el.style.height = 'auto';
  const b = el.offsetHeight - el.clientHeight;
  el.style.height = `${el.scrollHeight + Math.max(0, b)}px`;
}
