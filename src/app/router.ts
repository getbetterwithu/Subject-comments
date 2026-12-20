/** 공통 레이아웃(위 막대·탭·단계)과 화면 이동. 사용법은 docs/UI.md */
import type { ScreenId, Tab } from '../types';
import { copyOf } from './copy';
import { state, update, hasSurvey, hasAnyWork, setScreenQuiet, onSaved, tab, saveBlock, work } from './store';
import { lockNotes, lockReason, stepState, todoLine } from './steps.logic';
import { mountManage } from './screens/manage';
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

/** 이 탭에서 쓰는 단계. 단계 구성은 같고, 2단계 이름은 탭에 맞춤 */
export function stepsFor(t: Tab = tab()): { id: ScreenId; label: string }[] {
  const cupTitle = copyOf(t).cupTitle;
  return STEPS.map((s) => (s.id === 'cup' ? { ...s, label: cupTitle } : s));
}

/**
 * 열 수 있는 화면. 설문을 올리기 전에는 시작·설정·설문 올리기만.
 * 열어도 할 일이 없는 막다른 화면(예: 역량 순서 없이 표현 월드컵)은 잠그고 까닭을 단계 막대에 보임(steps.logic의 lockReason)
 */
export function canOpen(id: ScreenId): boolean {
  if (id === 'start' || id === 'settings' || id === 'upload') return true;
  if (!hasSurvey()) return false;
  return stepsFor().some((s) => s.id === id) && lockReason(work(), id) === null;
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
/** 설정 왼쪽 목록에서 고른 칸(설정을 다시 그려도 남음). 처음은 「이 작업」 */
export type SettingsPane = 'work' | 'ai' | 'priv' | 'ban' | 'google' | 'wipe';
let pane: SettingsPane = 'work';
export const settingsPane = (): SettingsPane => pane;
export function setSettingsPane(p: SettingsPane): void {
  pane = p;
}
/** 설정의 한 칸을 바로 엶(예: 시작 화면의 키 바로가기 → AI 연결) */
export function openSettings(p: SettingsPane): void {
  pane = p;
  show('settings');
}
/** 브라우저 뒤로·앞으로 가기로 옮길 때는 방문 기록을 새로 쌓지 않음 */
let fromHistory = false;

/** 앱 틀을 한 번 만듦(main.ts가 부름) */
export function mountShell(el: HTMLElement): void {
  host = el;
  // 위: 앱 막대(이름·기록 종류·저장 상태·설정) → 단계 막대(T1)와 「지금 할 일」 → 화면
  el.innerHTML = html`<div class="app app-top">
    <header class="topbar">
      <button type="button" class="brand" data-go="start">${raw(ICON.mark)}<span class="brand-name">${copyOf(state().tab).appName}</span></button>
      <div class="tabs" id="tabs" role="group" aria-label="기록 종류"></div>
      <span class="topbar-gap"></span>
      <span class="saved hide" id="saved" aria-hidden="true"></span>
      <div class="manage-slot" id="manage"></div>
      <button type="button" class="btn" id="setBtn" data-go="settings">설정</button>
    </header>
    <div class="stage" id="stage">
      <nav class="steps" id="steps" aria-label="단계"></nav>
      <div class="taskbar" id="todo"></div>
      <div class="mstep" id="mstep"></div>
    </div>
    <div class="sheet"><div id="screen"></div></div>
  </div>`.s;
  on(el, 'click', '[data-nav]', (b) => {
    if ((b as HTMLButtonElement).disabled) return;
    const here = state().screen;
    if (b.dataset.nav === 'prev') {
      const p = prevStep(here);
      if (p) show(p);
      return;
    }
    const n = nextStep(here);
    if (!n) return;
    if (stepNext?.onNext) stepNext.onNext();
    else show(n);
  });
  on(el, 'click', '[data-go]', (b) => {
    if ((b as HTMLButtonElement).disabled) return;
    // data-pane이 있으면 설정의 그 칸을 엶(위 막대 작업 이름 → 「이 작업」, 드라이브 까닭 링크 → 「구글 연결」)
    if (b.dataset.pane) pane = b.dataset.pane as SettingsPane;
    show(b.dataset.go as ScreenId);
  });
  // 단계 막대를 누를 때 입력칸의 포커스가 빠지며 화면이 먼저 다시 그려지면 첫 클릭이 사라질 수 있어,
  // 누르는 순간 포커스 이동을 막음(클릭은 그대로 감)
  el.addEventListener('mousedown', (e) => {
    if ((e.target as Element | null)?.closest?.('#steps [data-go]')) e.preventDefault();
  });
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
  const appName = copyOf(s.tab).appName;
  const brandName = host.querySelector('.brand-name');
  if (brandName) brandName.textContent = appName;
  if (typeof document !== 'undefined') document.title = appName;
  const tabs: [Tab, string][] = [
    ['subj', copyOf('subj').tabName],
    ['club', copyOf('club').tabName],
  ];
  host.querySelector('#tabs')!.innerHTML = tabs
    .map(([t, label]) => html`<button type="button" data-tab="${t}" class="${s.tab === t ? 'on' : ''}">${label}</button>`.s)
    .join('');
  const list = stepsFor();
  const here = list.findIndex((x) => x.id === s.screen);
  if (here >= 0) lastStep = s.screen;
  // 설정·시작 화면에서는 마지막으로 있던 단계를 「지금」으로 보임(전부 꺼진 것처럼 보이지 않게)
  const idx = here >= 0 ? here : list.findIndex((x) => x.id === lastStep && canOpen(x.id));
  // 끝낸 단계만 체크, 건너뛴 말투는 「건너뜀」, 못 여는 단계는 까닭을 함께 보임
  const w = work();
  const states = list.map((x) => stepState(w, x.id));
  const steps = host.querySelector('#steps') as HTMLElement;
  steps.innerHTML = list
    .map((x, i): Safe => {
      const open = canOpen(x.id);
      const st = i === idx ? 'cur' : states[i]!;
      const why = open ? null : (hasSurvey() ? lockReason(w, x.id, s.tab) : '설문을 먼저 올려 주세요');
      const cls = ['step', st, i === here ? 'on' : '', open ? '' : 'lock'].filter(Boolean).join(' ');
      // 지금 서 있는 단계도 실제로 끝났으면 큰 원 안에 체크(「지금」은 원 크기·색으로 구분)
      const finished = states[i] === 'done';
      const mark = st === 'done' || (st === 'cur' && finished) ? raw(ICON.check) : i + 1;
      return html`<button type="button" data-go="${x.id}" class="${cls}${st === 'cur' && finished ? ' cur-done' : ''}" ${i === idx ? raw('aria-current="step"') : ''} ${open ? '' : raw('disabled')} title="${why ?? ''}"><span class="n">${mark}</span><span class="l">${x.label}${
        st === 'skip' ? html`<span class="skip-tag">건너뜀</span>` : ''
      }${st === 'cur' && finished ? html`<span class="skip-tag">완료</span>` : ''}</span></button>`;
    })
    .map((x) => x.s)
    .join('');
  // 「지금 할 일」 한 줄과 「n / 6」(단계 화면일 때만)
  const todo = host.querySelector('#todo') as HTMLElement;
  const line = here >= 0 ? todoLine(w, s.screen, s.tab) : '';
  // 잠긴 단계 까닭은 한 화면에 한 번만: 머리 줄의 이전·다음 단추가 이미 잠김 까닭을 보이면 막대 아래 줄은 생략
  const navLocked = here >= 0 && [prevStep(s.screen), nextStep(s.screen)].some((x) => !!x && !!stepLock(x));
  const notes = (here >= 0 || idx >= 0) && !navLocked ? lockNotes(w, hasSurvey(), s.tab) : [];
  const flashNote = notice && notice.screen === s.screen && notice.tab === s.tab && Date.now() < notice.until ? notice.text : '';
  todo.innerHTML = line
    ? html`${flashNote ? html`<p class="stage-note" role="status">${raw(ICON.check)}${flashNote}</p>` : ''}<div class="task-row"><div class="task-main"><span class="task-eyebrow">지금 할 일 · ${here + 1} / ${list.length}</span><h1 class="task-headline">${line}</h1></div>${navHtml(s.screen)}</div>${
        notes.length ? html`<p class="lock-note">${notes.join(' · ')}</p>` : ''
      }`.s
    : '';
  // 좁은 폭: 지금 단계 이름과 「5 / 6」, 단계 막대는 가로로 넘겨 이동
  const m = host.querySelector('#mstep') as HTMLElement;
  m.innerHTML =
    idx >= 0
      ? html`<div class="mstep-t"><span>${list[idx]!.label}</span><span class="of">${idx + 1} / ${list.length}</span></div><div class="mbar">${list.map((_, i) => html`<i class="${i === idx ? 'cur' : states[i] === 'done' ? 'done' : states[i] === 'skip' ? 'skip' : ''}"></i>`)}</div>`.s
      : '';
  // 작업 이름·저장 표시·가림 표시(이름을 누르면 설정의 「이 작업」): 그릴 때마다 연결(마지막 단계 기록도 여기서 함)
  const slot = host.querySelector('#manage') as HTMLElement | null;
  if (slot) mountManage(slot);
  // 설정 화면에서는 같은 자리 단추가 「닫기」(설정을 열기 전 화면으로)
  const setBtn = host.querySelector('#setBtn') as HTMLElement | null;
  if (setBtn) {
    const inSettings = s.screen === 'settings';
    setBtn.classList.toggle('on', inSettings);
    setBtn.textContent = inSettings ? '닫기' : '설정';
    setBtn.dataset.go = inSettings ? beforeSettings : 'settings';
  }
}

/* ───── 머리 줄 오른쪽 단계 이동(이전 단계 · 다음 단계) ───── */

/** 화면이 그릴 때 알려 주는 「다음 단계」 상태. 없으면 다음 단계가 열려 있는지만 봄 */
export interface StepNext {
  /** 꺼 둘 까닭(버튼 바로 아래에 보임). 없으면 켜짐 */
  why?: string;
  /** 켜져 있을 때 버튼 아래 작은 설명(무엇을 하는지) */
  note?: string;
  /** 누르면 할 일(검사·저장 뒤 이동). 없으면 다음 단계로 이동만 */
  onNext?: () => void;
}
let stepNext: StepNext | null = null;

/** 화면이 render 안에서 부름: 이 화면의 「다음 단계」 버튼 상태 */
export function setStepNext(n: StepNext): void {
  stepNext = n;
}

function navHtml(id: ScreenId): Safe {
  const prev = prevStep(id);
  const next = nextStep(id);
  const prevWhy = prev ? stepLock(prev) : null;
  const nextWhy = next ? (stepNext?.why ?? stepLock(next)) : null;
  return html`<div class="task-nav">${
    prev
      ? html`<div class="nav-prev-wrap"><button type="button" class="btn nav-prev step-prev" data-nav="prev" ${prevWhy ? raw('disabled') : ''} title="${prevWhy ?? ''}">${raw(ICON.left)}이전 단계: ${stepLabel(prev)}</button>${
          prevWhy ? html`<span class="nav-why" role="note">${prevWhy}</span>` : ''
        }</div>`
      : ''
  }${
    next
      ? html`<div class="nav-next-wrap"><button type="button" class="btn primary nav-next" data-nav="next" ${nextWhy ? raw('disabled') : ''}>다음 단계: ${stepLabel(next)}${raw(ICON.right)}</button>${
          nextWhy ? html`<span class="nav-why" role="note">${nextWhy}</span>` : stepNext?.note ? html`<span class="nav-sub">${stepNext.note}</span>` : ''
        }</div>`
      : ''
  }</div>`;
}

/** 단계 이름(없으면 빈 글) */
export const stepLabel = (id: ScreenId | null): string => stepsFor().find((x) => x.id === id)?.label ?? '';

/** 다음 화면 위에 잠시 보일 한 줄 안내(확정한 뒤 자동으로 넘어갈 때). 탭·화면이 같을 때만, 8초 뒤 지움 */
let notice: { text: string; screen: ScreenId; tab: Tab; until: number } | null = null;
let noticeTimer: ReturnType<typeof setTimeout> | null = null;
export const NOTICE_MS = 8000;

function dropNotice(): void {
  notice = null;
  if (noticeTimer) clearTimeout(noticeTimer);
  noticeTimer = null;
  host?.querySelector('.stage-note')?.remove();
}

/** 확정하고 다음 단계로 넘어가며, 넘어간 화면 위에 한 줄 안내를 보임(다음 단계가 잠겨 있으면 넘어가지 않음) */
export function advance(from: ScreenId, text: string): void {
  const to = nextStep(from);
  if (!to || !canOpen(to)) return void refresh();
  dropNotice();
  notice = { text, screen: to, tab: tab(), until: Date.now() + NOTICE_MS };
  noticeTimer = setTimeout(dropNotice, NOTICE_MS);
  show(to);
}

/**
 * 단계 이동 버튼의 공통 규칙: 버튼 이름은 늘 가려는 단계 이름 그대로 두고,
 * 그 단계가 잠겨 있으면 버튼을 끄고 바로 옆에 까닭을 글로 보임(누르면 다른 곳으로 튕기는 일이 없게).
 * 돌려주는 값: 잠긴 까닭(열려 있으면 null)
 */
export function stepLock(target: ScreenId): string | null {
  if (canOpen(target)) return null;
  return hasSurvey() ? lockReason(work(), target, tab()) ?? '아직 열 수 없습니다' : '설문을 먼저 올려 주세요';
}

/** 잠긴 단계로 가는 버튼 옆의 까닭 한 줄 */
export const lockWhy = (why: string | null): Safe => (why ? html`<span class="nav-why">${why}</span>` : html``);

/** 이전 단계 id(첫 단계면 null) */
export function prevStep(from: ScreenId = state().screen): ScreenId | null {
  const list = stepsFor();
  const i = list.findIndex((s) => s.id === from);
  return i > 0 ? list[i - 1]!.id : null;
}

/** 화면 아래 행동 줄 왼쪽의 「이전 단계: ○○」(모든 화면 같은 이름·모양). 첫 단계면 빈 글 */
export function prevStepButton(id: ScreenId): Safe {
  const prev = prevStep(id);
  if (!prev) return html``;
  const why = stepLock(prev);
  return html`<button type="button" class="btn step-prev" data-go="${prev}" ${why ? raw('disabled') : ''}>${raw(ICON.left)}이전 단계: ${stepLabel(prev)}</button>${lockWhy(why)}`;
}

/** 화면 이동. 열 수 없는 화면이면 설문 올리기로 */
export function show(id: ScreenId): void {
  // 못 여는 화면이면: 설문이 없으면 설문 올리기, 역량 순서가 없어 못 여는 표현 월드컵은 역량 월드컵, 그 밖은 작업 표
  if (!canOpen(id) || !screens.has(id)) id = !hasSurvey() ? 'upload' : id === 'expr' && screens.has('cup') ? 'cup' : screens.has('work') ? 'work' : 'upload';
  const from = state().screen;
  if (id === 'settings' && from !== 'settings') beforeSettings = from;
  // 안내는 그 안내를 띄운 화면(같은 탭)에서만: 다른 단계로 옮기면 버림
  if (notice && (notice.screen !== id || notice.tab !== tab())) dropNotice();
  if (from !== id) {
    // 작업이 하나도 없으면 화면만 옮기고 저장하지 않음(위 막대가 「저장됨」으로 바뀌지 않게)
    if (hasAnyWork()) update((_w, s) => void (s.screen = id));
    else setScreenQuiet(id);
    if (!fromHistory && host) history.pushState({ screen: id }, '');
  }
  refresh();
  window.scrollTo?.(0, 0);
}

/** 지금 화면을 처음부터 다시 그림(위 막대·단계 포함) */
export function refresh(): void {
  if (!host) return;
  // 화면을 먼저 그려 「다음 단계」 상태(setStepNext)를 받은 뒤 머리 줄을 그림
  stepNext = null;
  const slot = host.querySelector('#screen') as HTMLElement;
  const root = document.createElement('section');
  root.className = 'screen';
  root.dataset.screen = state().screen;
  screens.get(state().screen)?.render(root);
  drawChrome();
  slot.replaceChildren(root);
}

/** 화면이 다시 그리지 않고 「다음 단계」 상태만 바꿀 때(글 입력 등) 머리 줄만 다시 그림 */
export function refreshNav(n: StepNext): void {
  stepNext = n;
  if (host) drawChrome();
}

/** 탭 바꾸기(과목 세특 / 동아리 특기사항). 화면은 같은 단계를 유지 */
export function setTab(t: Tab): void {
  if (state().tab === t) return;
  dropNotice();
  if (hasAnyWork()) update((_w, s) => void (s.tab = t));
  else state().tab = t;
  show(state().screen);
}
