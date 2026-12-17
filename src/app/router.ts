/** 공통 레이아웃(위 막대·탭·단계)과 화면 이동. 사용법은 docs/UI.md */
import type { ScreenId, Tab } from '../types';
import { state, update, hasSurvey, onSaved, tab, saveBlock } from './store';
import { html, on, raw, ICON, type Safe } from './ui';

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

/** 이 탭에서 쓰는 단계. 과목 세특과 동아리 특기사항이 같은 단계를 거침 */
export function stepsFor(_t: Tab = tab()): { id: ScreenId; label: string }[] {
  return STEPS;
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
/** 마지막으로 있던 단계 화면(설정·시작 화면에서 단계 표시에 씀) */
let lastStep: ScreenId | null = null;
/** 설정을 열기 전에 있던 화면(설정의 「닫기」가 돌아갈 곳) */
let beforeSettings: ScreenId = 'upload';
/** 브라우저 뒤로·앞으로 가기로 옮길 때는 방문 기록을 새로 쌓지 않음 */
let fromHistory = false;

/** 앱 틀을 한 번 만듦(main.ts가 부름) */
export function mountShell(el: HTMLElement): void {
  host = el;
  el.innerHTML = html`<div class="app">
    <aside class="side">
      <button type="button" class="brand" data-go="start">${raw(ICON.mark)}세특 작업실</button>
      <div class="side-foot"><span class="saved" id="saved"></span><button type="button" class="btn" id="setBtn" data-go="settings">설정</button></div>
      <div class="tabs" id="tabs" role="group" aria-label="기록 종류"></div>
      <nav class="steps" id="steps" aria-label="단계"></nav>
      <div class="mstep" id="mstep"></div>
    </aside>
    <div class="sheet"><div id="screen"></div></div>
  </div>`.s;
  on(el, 'click', '[data-go]', (b) => show(b.dataset.go as ScreenId));
  on(el, 'click', '[data-tab]', (b) => setTab(b.dataset.tab as Tab));
  onSaved(drawSaved);
  drawSaved(state().savedAt);
  show(state().screen);
  // 브라우저 뒤로·앞으로 가기: 방문 기록에 남긴 화면으로 이동(주소는 그대로 둠)
  history.replaceState({ ...(history.state ?? {}), screen: state().screen }, '');
  window.addEventListener('popstate', (e) => {
    const id = (e.state as { screen?: ScreenId } | null)?.screen;
    if (!id || !screens.has(id)) return;
    fromHistory = true;
    try {
      show(id);
    } finally {
      fromHistory = false;
    }
  });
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
  el.textContent = `저장됨 ${p(d.getHours())}:${p(d.getMinutes())}`;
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
  const here = list.findIndex((x) => x.id === s.screen);
  if (here >= 0) lastStep = s.screen;
  // 설정·시작 화면에서는 마지막으로 있던 단계를 「지금」으로 보임(전부 꺼진 것처럼 보이지 않게)
  const idx = here >= 0 ? here : list.findIndex((x) => x.id === lastStep && canOpen(x.id));
  const steps = host.querySelector('#steps') as HTMLElement;
  steps.innerHTML = list
    .map((x, i): Safe => {
      const open = canOpen(x.id);
      const cls = ['step', i === here ? 'on' : '', i === idx ? 'cur' : '', idx >= 0 && i < idx ? 'done' : '', open ? '' : 'lock'].filter(Boolean).join(' ');
      return html`<button type="button" data-go="${x.id}" class="${cls}" ${i === idx ? raw('aria-current="step"') : ''} ${open ? '' : raw('disabled')}><span class="n">${idx >= 0 && i < idx ? raw(ICON.check) : i + 1}</span><span class="l">${x.label}</span></button>`;
    })
    .map((x) => x.s)
    .join('');
  // 폰 폭: 지금 단계 이름과 「5 / 6」
  const m = host.querySelector('#mstep') as HTMLElement;
  m.innerHTML =
    idx >= 0
      ? html`<div class="mstep-t"><span>${list[idx]!.label}</span><span class="of">${idx + 1} / ${list.length}</span></div><div class="mbar">${list.map((_, i) => html`<i class="${i < idx ? 'done' : i === idx ? 'cur' : ''}"></i>`)}</div>`.s
      : '';
  // 설정 화면에서는 같은 자리 단추가 「닫기」(설정을 열기 전 화면으로)
  const setBtn = host.querySelector('#setBtn') as HTMLElement | null;
  if (setBtn) {
    const inSettings = s.screen === 'settings';
    setBtn.classList.toggle('on', inSettings);
    setBtn.textContent = inSettings ? '닫기' : '설정';
    setBtn.dataset.go = inSettings ? beforeSettings : 'settings';
  }
}

/** 화면 이동. 열 수 없는 화면이면 설문 올리기로 */
export function show(id: ScreenId): void {
  if (!canOpen(id) || !screens.has(id)) id = hasSurvey() && screens.has('work') ? 'work' : 'upload';
  const from = state().screen;
  if (id === 'settings' && from !== 'settings') beforeSettings = from;
  if (from !== id) {
    update((_w, s) => void (s.screen = id));
    if (!fromHistory && host) history.pushState({ screen: id }, '');
  }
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
