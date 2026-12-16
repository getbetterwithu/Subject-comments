/** 공통 레이아웃(위 막대·탭·단계)과 화면 이동. 사용법은 docs/UI.md */
import type { ScreenId, Tab } from '../types';
import { state, update, hasSurvey, onSaved, tab, saveBlock } from './store';
import { html, on, raw, type Safe } from './ui';

export interface Screen {
  id: ScreenId;
  /**
   * 화면을 그림. root는 부를 때마다 새로 만든 빈 요소이므로
   * 여기서 건 이벤트는 다시 그려도 겹치지 않음.
   */
  render(root: HTMLElement): void;
}

const screens = new Map<ScreenId, Screen>();
export function registerScreen(s: Screen): void {
  screens.set(s.id, s);
}

/** 단계 막대에 보이는 화면(순서대로) */
export const STEPS: { id: ScreenId; label: string }[] = [
  { id: 'upload', label: '설문 올리기' },
  { id: 'cup', label: '역량 월드컵' },
  { id: 'tone', label: '말투' },
  { id: 'expr', label: '표현 월드컵' },
  { id: 'work', label: '작업 표' },
  { id: 'export', label: '내보내기' },
];

/** 이 탭에서 쓰는 단계. 표현 월드컵은 과목 세특에만(와이어프레임 그대로) */
export function stepsFor(t: Tab = tab()): { id: ScreenId; label: string }[] {
  return t === 'club' ? STEPS.filter((s) => s.id !== 'expr') : STEPS;
}

/** 설문을 올리기 전에는 시작·설정·설문 올리기만 */
export function canOpen(id: ScreenId): boolean {
  if (id === 'start' || id === 'settings' || id === 'upload') return true;
  if (!hasSurvey()) return false;
  return stepsFor().some((s) => s.id === id);
}

/** 지금 화면 다음 단계(없으면 null) */
export function nextStep(from: ScreenId = state().screen): ScreenId | null {
  const list = stepsFor();
  const i = list.findIndex((s) => s.id === from);
  return i >= 0 && i < list.length - 1 ? list[i + 1]!.id : null;
}

let host: HTMLElement | null = null;

/** 앱 틀을 한 번 만듦(main.ts가 부름) */
export function mountShell(el: HTMLElement): void {
  host = el;
  el.innerHTML = html`<div class="wrap"><div class="app">
    <div class="appbar">
      <button type="button" class="brand" data-go="start">세특 작업실</button>
      <div class="tabs" id="tabs"></div>
      <div class="bar-right"><span class="saved" id="saved"></span><button type="button" class="btn sm" data-go="settings">설정</button></div>
    </div>
    <nav class="steps" id="steps"></nav>
    <div id="screen"></div>
  </div></div>`.s;
  on(el, 'click', '[data-go]', (b) => show(b.dataset.go as ScreenId));
  on(el, 'click', '[data-tab]', (b) => setTab(b.dataset.tab as Tab));
  onSaved(drawSaved);
  drawSaved(state().savedAt);
  show(state().screen);
}

function drawSaved(at: string | null): void {
  const el = host?.querySelector('#saved');
  if (!el) return;
  el.classList.toggle('err', !!saveBlock());
  if (saveBlock()) {
    el.textContent = '저장 멈춤';
    return;
  }
  if (!at) {
    el.textContent = '';
    return;
  }
  const d = new Date(at);
  const p = (n: number): string => String(n).padStart(2, '0');
  el.textContent = `저장 ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function drawChrome(): void {
  if (!host) return;
  const s = state();
  const tabs: [Tab, string][] = [
    ['subj', '과목 세특'],
    ['club', '동아리 특기사항'],
  ];
  host.querySelector('#tabs')!.innerHTML = tabs
    .map(([t, label]) => html`<button type="button" data-tab="${t}" class="${s.tab === t ? 'on' : ''}">${label}</button>`.s)
    .join('');
  const list = stepsFor();
  const idx = list.findIndex((x) => x.id === s.screen);
  const steps = host.querySelector('#steps') as HTMLElement;
  steps.classList.toggle('hide', s.screen === 'start');
  steps.innerHTML = list
    .map((x, i): Safe => {
      const open = canOpen(x.id);
      const cls = [x.id === s.screen ? 'on' : '', idx >= 0 && i < idx ? 'done' : '', open ? '' : 'lock'].join(' ');
      return html`<button type="button" data-go="${x.id}" class="${cls}" ${open ? '' : raw('disabled')}><b>${i + 1}</b>${x.label}</button>`;
    })
    .map((x) => x.s)
    .join('');
}

/** 화면 이동. 열 수 없는 화면이면 설문 올리기로 */
export function show(id: ScreenId): void {
  if (!canOpen(id) || !screens.has(id)) id = hasSurvey() && screens.has('work') ? 'work' : 'upload';
  if (state().screen !== id) update((_w, s) => void (s.screen = id));
  refresh();
  window.scrollTo?.(0, 0);
}

/** 지금 화면을 처음부터 다시 그림(위 막대·단계 포함) */
export function refresh(): void {
  if (!host) return;
  drawChrome();
  const slot = host.querySelector('#screen') as HTMLElement;
  const root = document.createElement('section');
  root.className = 'screen';
  root.dataset.screen = state().screen;
  screens.get(state().screen)?.render(root);
  slot.replaceChildren(root);
}

/** 탭 바꾸기(과목 세특 / 동아리 특기사항). 화면은 같은 단계를 유지 */
export function setTab(t: Tab): void {
  if (state().tab === t) return;
  update((_w, s) => void (s.tab = t));
  show(state().screen);
}
