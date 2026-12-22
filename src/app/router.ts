/** 공통 레이아웃(위 막대·두 묶음 전환·단계 막대·지금 할 일)과 화면 이동. */
import type { ScreenId, Tab } from '../types';
import { copyOf } from './copy';
import { setAiChooser } from './ai';
import { askAiChoice } from './aiGate';
import { currentJob, demoSubjects, isDemo, mySubject, onJobs, setMySubject } from './jobs';
import { subjectOf } from './jobStore';
import { exitDemoToPreviousJob, restartOpenDemo, runJobAction } from './jobAction';
import { activeAiLabel, onAiPickerChange, refreshAiStatus } from './screens/aiPicker';
import { state, update, hasSurvey, hasAnyWork, setScreenQuiet, onSaved, tab, saveBlock, work } from './store';
import {
  BAR_WORD, STEP_GROUPS, WRITE_STEPS, activeFormJob, allSteps, barStates, formSteps, lockNotes, lockReason, stepGroupOf, stepState, todoLine,
  type StepGroup,
} from './steps.logic';
import { mountManage } from './screens/manage';
import schoolMarkUrl from './assets/school-mark.png';
import { fitText, html, on, pressTwice, raw, ICON, type Safe } from './ui';
import { HR_GROUP_LABEL, hrGroupSteps, hrHeadline, hrLockReason, hrStepState } from '../homeroom/nav';
import { hrView } from '../homeroom/session';
import { HR_STEPS, hrGroupOf, isHrScreen } from '../homeroom/steps';

/**
 * 앱 종류: 세특(seteuk) / 종합의견(hr). 지금 화면이 종합의견 화면이면 hr.
 * 대문·설정처럼 두 앱이 같이 쓰는 화면에서는 마지막으로 연 앱을 따름. 단계 목록·잠금·할 일을 이것으로 고름
 */
export type AppKind = 'seteuk' | 'hr';
let lastKind: AppKind = 'seteuk';
export function appKind(id: ScreenId = state().screen): AppKind {
  if (isHrScreen(id)) return 'hr';
  if (stepGroupOf(id)) return 'seteuk';
  return lastKind;
}
/** 두 앱 모두에서 묶음 찾기 */
const groupOf = (id: ScreenId): StepGroup | null => stepGroupOf(id) ?? hrGroupOf(id);
/** 대문·작업 목록처럼 단계 막대를 숨기는 화면 */
const noStage = (id: ScreenId): boolean => id === 'start' || id === 'home';

export interface Screen {
  id: ScreenId;
  render(root: HTMLElement): void;
}

const screens = new Map<ScreenId, Screen>();
export function registerScreen(s: Screen): void {
  screens.set(s.id, s);
}
export function hasScreen(id: ScreenId): boolean {
  return screens.has(id);
}

/** 하위 호환용 기본 단계 목록(세특 쓰기 묶음) */
export const STEPS: { id: ScreenId; label: string }[] = WRITE_STEPS;

let host: HTMLElement | null = null;
let lastStep: ScreenId | null = null;
let lastGroup: StepGroup = 'write';
let lastFormStep: ScreenId = 'subject';
let lastWriteStep: ScreenId = 'upload';
let lastHrFormStep: ScreenId = 'hrClass';
let lastHrWriteStep: ScreenId = 'hrRank';
let beforeSettings: ScreenId = 'upload';

export type SettingsPane = 'work' | 'ai' | 'priv' | 'ban' | 'wipe';
let pane: SettingsPane = 'work';
export const settingsPane = (): SettingsPane => pane;
export function setSettingsPane(p: SettingsPane): void {
  pane = p;
}
export function openSettings(p: SettingsPane): void {
  pane = p;
  show('settings');
}

let fromHistory = false;
let histReady = false;

/** 지금 화면 또는 지정한 묶음의 단계 목록 */
export function stepsFor(target?: Tab | StepGroup): { id: ScreenId; label: string }[] {
  if (appKind() === 'hr') return hrGroupSteps(target === 'form' || target === 'write' ? target : (groupOf(state().screen) ?? lastGroup));
  if (target === 'form') return formSteps(state());
  if (target === 'write') return groupSteps('write');
  const curGroup = stepGroupOf(state().screen) ?? lastGroup;
  if (curGroup === 'form') return formSteps(state());
  const t = target ?? tab();
  const cupTitle = copyOf(t).cupTitle;
  return groupSteps('write').map((s) => (s.id === 'cup' ? { ...s, label: cupTitle } : s));
}

/** 묶음의 단계 목록(STEP_GROUPS 한곳에서 읽음) */
function groupSteps(g: StepGroup): { id: ScreenId; label: string }[] {
  return STEP_GROUPS.find((x) => x.id === g)?.steps ?? [];
}

function activeGroup(): StepGroup {
  return groupOf(state().screen) ?? lastGroup;
}

/** 열 수 있는 화면인지 */
export function canOpen(id: ScreenId): boolean {
  if (isHrScreen(id)) return hrLockReason(id, hrView()) === null;
  if (id === 'home') return true;
  if (id === 'start' || id === 'settings' || id === 'subject' || id === 'upload') return true;
  if (id === 'units' || id === 'questions' || id === 'formMake') return lockReason(work(), id, tab(), state()) === null;
  if (!hasSurvey()) return false;
  return groupSteps('write').some((s) => s.id === id) && lockReason(work(), id, tab(), state()) === null;
}

/** 지금 화면 다음 단계(같은 묶음 안, 없으면 null) */
export function nextStep(from: ScreenId = state().screen): ScreenId | null {
  const g = groupOf(from);
  if (!g) return null;
  const list = stepsFor(g);
  const i = list.findIndex((s) => s.id === from);
  return i >= 0 && i < list.length - 1 ? list[i + 1]!.id : null;
}

/** 이전 단계 id(같은 묶음 안에서 닫힌 단계는 건너뛰고 가장 가까운 열린 단계, 없으면 null) */
export function prevStep(from: ScreenId = state().screen): ScreenId | null {
  const g = groupOf(from);
  if (!g) return null;
  const list = stepsFor(g);
  const i = list.findIndex((s) => s.id === from);
  for (let j = i - 1; j >= 0; j--) {
    if (canOpen(list[j]!.id)) return list[j]!.id;
  }
  return null;
}

/** 앱 틀을 한 번 만듦(main.ts가 부름) */
export function mountShell(el: HTMLElement): void {
  host = el;
  setAiChooser(askAiChoice);
  el.innerHTML = html`<div class="app app-top">
    <header class="topbar">
      <button type="button" class="brand" data-go="home" aria-label="${copyOf('subj').appName}: 처음 화면으로">${raw(ICON.mark)}<span class="brand-name">${copyOf('subj').appName}</span></button>
      <button type="button" class="btn sm nav-jobs-btn" id="jobsBtn" data-go="start">작업 목록</button>
      <button type="button" class="subj-pill hide" id="mySubjectBtn" data-act="pick-my-subject" title="내 과목 바꾸기"></button>
      <div class="tabs group-tabs" id="tabs" role="group" aria-label="작업 묶음"></div>
      <span class="topbar-gap"></span>
      <span class="chip demo hide" id="demoTopBadge">체험</span>
      <button type="button" class="btn sm hide" id="exitDemoBtn" data-act="exit-demo" aria-label="내 작업으로 돌아가기"><span class="exit-long">내 작업으로&nbsp;</span>돌아가기</button>
      <button type="button" class="ai-pill hide" id="aiBadge" data-go="settings" data-pane="ai" title="쓰고 있는 AI 바꾸기"><span class="ai-dot" aria-hidden="true"></span><span id="aiBadgeText"></span></button>
      <span class="saved hide" id="saved" aria-hidden="true"></span>
      <div class="manage-slot" id="manage"></div>
      <button type="button" class="btn" id="setBtn" data-go="settings">설정</button>
    </header>
    <div class="stage" id="stage">
      <nav class="steps" id="steps" aria-label="단계"></nav>
      <div class="taskbar" id="todo"></div>
      <div class="mstep" id="mstep"></div>
    </div>
    <div class="sheet">
      <div id="screen"></div>
      <footer class="app-footer" id="appFooter">
        <img class="school-mark" src="${schoolMarkUrl}" alt="" aria-hidden="true">
        <span class="school-copy">© 2026 서울대학교사범대학부설중학교. <span class="copy-tail">All rights reserved.</span></span>
      </footer>
    </div>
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
    if (b.dataset.pane) pane = b.dataset.pane as SettingsPane;
    show(b.dataset.go as ScreenId);
  });

  on(el, 'click', '[data-group]', (b) => {
    const g = b.dataset.group as StepGroup;
    if (appKind() === 'hr') {
      const last = g === 'form' ? lastHrFormStep : lastHrWriteStep;
      lastGroup = g;
      show(canOpen(last) ? last : hrGroupSteps(g)[0]!.id);
      return;
    }
    if (g === 'form') {
      const target = canOpen(lastFormStep) ? lastFormStep : 'subject';
      lastGroup = 'form';
      show(target);
      return;
    }
    const target = canOpen(lastWriteStep) ? lastWriteStep : 'upload';
    lastGroup = 'write';
    show(target);
  });

  on(el, 'click', '[data-act="exit-demo"]', (b) => {
    exitDemoToPreviousJob(b, show);
  });

  // 체험에서 쓴 것이 지워지므로 두 번 눌러야 함
  on(el, 'click', '[data-act="demo-restart"]', (b) => {
    if (pressTwice(b, '한 번 더 누르면 모두 지우고 처음부터')) restartOpenDemo(b, show);
  });

  on(el, 'click', '[data-act="pick-my-subject"]', () => openSubjectModal());

  el.addEventListener('mousedown', (e) => {
    if ((e.target as Element | null)?.closest?.('#steps [data-go]')) e.preventDefault();
  });

  // 여러 줄 칸은 쓰는 대로 늘어남. 창 폭이 바뀌면 다시 잼
  el.addEventListener('input', (e) => {
    if (e.target instanceof HTMLTextAreaElement) fitText(e.target);
  });
  window.addEventListener('resize', () => fitAll(host?.querySelector('#screen')));

  onSaved(drawSaved);
  onAiPickerChange(() => drawChrome());
  onJobs(() => drawChrome());
  drawSaved(state().savedAt);
  histReady = false;
  show(state().screen);
  void refreshAiStatus();

  history.replaceState({ ...(history.state ?? {}), screen: state().screen, jobId: currentJob()?.id ?? null }, '');
  histReady = true;
  window.addEventListener('popstate', (e) => {
    const st = e.state as { screen?: ScreenId; jobId?: string | null } | null;
    const id = st?.screen;
    if (!id || !screens.has(id)) return;
    const curJobId = currentJob()?.id ?? null;
    const target = st?.jobId !== undefined && st.jobId !== curJobId ? 'start' : id;
    fromHistory = true;
    try {
      show(target);
      if (target === 'start' && st?.jobId !== curJobId) {
        history.replaceState({ screen: 'start', jobId: curJobId }, '');
      }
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
  const appName = copyOf('subj').appName;
  const brandName = host.querySelector('.brand-name');
  if (brandName) brandName.textContent = appName;
  if (typeof document !== 'undefined') document.title = appName;

  const grp = activeGroup();
  const hr = appKind() === 'hr';
  const groups = hr ? (['form', 'write'] as const).map((id) => ({ id, label: HR_GROUP_LABEL[id] })) : STEP_GROUPS;
  host.querySelector('#tabs')!.innerHTML = noStage(s.screen)
    ? ''
    : groups.map(({ id: g, label }) => html`<button type="button" data-group="${g}" class="${grp === g ? 'on' : ''}">${label}</button>`.s).join('');

  const stageEl = host.querySelector('#stage') as HTMLElement | null;
  const hideStage = noStage(s.screen);
  if (stageEl) stageEl.classList.toggle('hide', hideStage);

  const list = stepsFor(grp);
  const here = list.findIndex((x) => x.id === s.screen);
  if (here >= 0) {
    lastStep = s.screen;
    if (hr) {
      if (grp === 'form') lastHrFormStep = s.screen;
      else lastHrWriteStep = s.screen;
    } else if (grp === 'form') lastFormStep = s.screen;
    else lastWriteStep = s.screen;
  }

  const idx = here >= 0 ? here : list.findIndex((x) => x.id === lastStep && canOpen(x.id));
  const w = work();
  const stateOfStep = (id: ScreenId) => (isHrScreen(id) ? hrStepState(id, hrView()) : stepState(w, id, s));
  const whyLocked = (id: ScreenId): string | null => (isHrScreen(id) ? hrLockReason(id, hrView()) : lockReason(w, id, s.tab, s));
  const states = list.map((x) => stateOfStep(x.id));
  const steps = host.querySelector('#steps') as HTMLElement;
  const bars = barStates(states, idx);
  steps.innerHTML = hideStage
    ? ''
    : list
      .map((x, i): Safe => {
        const open = canOpen(x.id);
        const st = bars[i]!;
        const why = open ? null : (whyLocked(x.id) ?? '이전 단계를 먼저 마쳐 주세요');
        const finished = st === 'cur' && states[i] === 'done';
        const cls = ['step', 'step-btn', st, i === here ? 'on' : '', open ? '' : 'lock', finished ? 'cur-done' : ''].filter(Boolean).join(' ');
        const word = finished ? `${BAR_WORD.cur} · ${BAR_WORD.done}` : BAR_WORD[st];
        return html`<button type="button" data-go="${x.id}" data-state="${st}" class="${cls}" ${i === idx ? raw('aria-current="step"') : ''} ${open ? '' : raw('disabled')} title="${why ?? ''}"><span class="step-num">${i + 1}단계</span><span class="step-label">${x.label}</span><span class="step-state">${word}</span>${
          why ? html`<span class="step-why">${why}</span>` : ''
        }</button>`;
      })
      .map((x) => x.s)
      .join('');

  const todo = host.querySelector('#todo') as HTMLElement;
  const line = !hideStage && here >= 0 ? (isHrScreen(s.screen) ? hrHeadline(s.screen) : todoLine(w, s.screen, s.tab)) : '';
  const navLocked = here >= 0 && [prevStep(s.screen), nextStep(s.screen)].some((x) => !!x && !!stepLock(x));
  const notes = !hr && !hideStage && (here >= 0 || idx >= 0) && !navLocked ? lockNotes(w, hasSurvey(), s.tab, grp, s) : [];
  const flashNote = notice && notice.screen === s.screen && notice.tab === s.tab && Date.now() < notice.until ? notice.text : '';
  const quickUpload = !hr && grp === 'form' && here >= 0
    ? html`<button type="button" class="btn sm quick-upload-btn" data-go="upload">이미 받은 응답 올리기${raw(ICON.right)}</button>`
    : '';
  todo.innerHTML = line
    ? html`${flashNote ? html`<p class="stage-note" role="status">${raw(ICON.check)}${flashNote}</p>` : ''}<div class="task-row"><div class="task-main"><div class="task-top"><span class="task-eyebrow">지금 할 일 · ${here + 1} / ${list.length}</span>${
        !hr && isDemo() ? html`<button type="button" class="demo-restart" data-act="demo-restart">체험 처음부터</button>` : ''
      }</div><h1 class="task-headline">${line}</h1></div>${navHtml(s.screen, quickUpload)}</div>${
        notes.length ? html`<p class="lock-note">${notes.join(' · ')}</p>` : ''
      }`.s
    : '';

  const m = host.querySelector('#mstep') as HTMLElement;
  m.innerHTML =
    !hideStage && idx >= 0
      ? html`<div class="mstep-t"><span class="of">${idx + 1}/${list.length}</span> <span>${list[idx]!.label}</span></div><div class="mbar">${list.map((_, i) => html`<i class="${i === idx ? 'cur' : states[i] === 'done' ? 'done' : states[i] === 'skip' ? 'skip' : ''}"></i>`)}</div>`.s
      : '';

  const slot = host.querySelector('#manage') as HTMLElement | null;
  if (slot) mountManage(slot);

  const jobsBtn = host.querySelector('#jobsBtn') as HTMLElement | null;
  if (jobsBtn) {
    jobsBtn.classList.toggle('on', s.screen === 'start');
    jobsBtn.classList.toggle('hide', hr || s.screen === 'home');
  }

  const inJob = !hr && !noStage(s.screen) && !(s.screen === 'settings' && noStage(beforeSettings));
  const jobSubj = inJob
    ? (grp === 'form' ? activeFormJob(s)?.template.subject.trim() : '') || currentJob()?.subject || subjectOf(s)
    : '';
  const subj = hr ? '' : jobSubj || mySubject();
  const subjBtn = host.querySelector('#mySubjectBtn') as HTMLElement | null;
  if (subjBtn) {
    subjBtn.classList.toggle('hide', !subj);
    subjBtn.textContent = subj;
    subjBtn.title = jobSubj ? '이 작업의 과목 · 누르면 내 과목을 바꿉니다' : '내 과목 바꾸기';
  }

  const demo = !hr && isDemo() && !noStage(s.screen);
  host.querySelector('#demoTopBadge')?.classList.toggle('hide', !demo);
  host.querySelector('#exitDemoBtn')?.classList.toggle('hide', !demo);

  const aiLabel = activeAiLabel();
  const aiBadge = host.querySelector('#aiBadge') as HTMLElement | null;
  const aiBadgeText = host.querySelector('#aiBadgeText') as HTMLElement | null;
  if (aiBadge && aiBadgeText) {
    aiBadge.classList.toggle('hide', !aiLabel);
    aiBadgeText.textContent = aiLabel ?? '';
  }

  const setBtn = host.querySelector('#setBtn') as HTMLElement | null;
  if (setBtn) {
    const inSettings = s.screen === 'settings';
    setBtn.classList.toggle('on', inSettings);
    setBtn.textContent = inSettings ? '닫기' : '설정';
    setBtn.dataset.go = inSettings ? beforeSettings : 'settings';
  }
}

/* ───── 머리 줄 오른쪽 단계 이동(이전 단계 · 다음 단계) ───── */

export interface StepNext {
  why?: string;
  note?: string;
  onNext?: () => void;
}
let stepNext: StepNext | null = null;

export function setStepNext(n: StepNext): void {
  stepNext = n;
}

function navHtml(id: ScreenId, extra: Safe | '' = ''): Safe {
  const prev = prevStep(id);
  const next = nextStep(id);
  const prevWhy = prev ? stepLock(prev) : null;
  const nextWhy = next ? (stepNext?.why ?? stepLock(next)) : null;
  return html`<div class="task-nav">${extra}${
    prev
      ? html`<div class="nav-prev-wrap"><button type="button" class="btn step-nav-btn nav-prev step-prev" data-nav="prev" ${prevWhy ? raw('disabled') : ''} title="${prevWhy ?? ''}">${raw(ICON.left)}이전 단계: ${stepLabel(prev)}</button>${
          prevWhy ? html`<span class="nav-why" role="note">${prevWhy}</span>` : ''
        }</div>`
      : ''
  }${
    next
      ? html`<div class="nav-next-wrap"><button type="button" class="btn step-nav-btn primary nav-next" data-nav="next" ${nextWhy ? raw('disabled') : ''}>다음 단계: ${stepLabel(next)}${raw(ICON.right)}</button>${
          nextWhy ? html`<span class="nav-why" role="note">${nextWhy}</span>` : stepNext?.note ? html`<span class="nav-sub">${stepNext.note}</span>` : ''
        }</div>`
      : ''
  }</div>`;
}

export const stepLabel = (id: ScreenId | null): string => {
  if (!id) return '';
  return [...allSteps(), ...HR_STEPS].find((x) => x.id === id)?.label ?? '';
};

let notice: { text: string; screen: ScreenId; tab: Tab; until: number } | null = null;
let noticeTimer: ReturnType<typeof setTimeout> | null = null;
export const NOTICE_MS = 8000;

function dropNotice(): void {
  notice = null;
  if (noticeTimer) clearTimeout(noticeTimer);
  noticeTimer = null;
  host?.querySelector('.stage-note')?.remove();
}

export function advance(from: ScreenId, text: string): void {
  const to = nextStep(from);
  if (!to || !canOpen(to)) return void refresh();
  showWithNote(to, text);
}

/** 화면을 열고 위쪽에 잠깐 보이는 안내 한 줄을 붙임 */
export function showWithNote(to: ScreenId, text: string): void {
  dropNotice();
  notice = { text, screen: to, tab: tab(), until: Date.now() + NOTICE_MS };
  noticeTimer = setTimeout(dropNotice, NOTICE_MS);
  show(to);
}

export function stepLock(target: ScreenId): string | null {
  if (canOpen(target)) return null;
  if (isHrScreen(target)) return hrLockReason(target, hrView()) ?? '아직 열 수 없습니다';
  return lockReason(work(), target, tab(), state()) ?? '아직 열 수 없습니다';
}

export const lockWhy = (why: string | null): Safe => (why ? html`<span class="nav-why">${why}</span>` : html``);

export function prevStepButton(id: ScreenId): Safe {
  const prev = prevStep(id);
  if (!prev) return html``;
  const why = stepLock(prev);
  return html`<button type="button" class="btn step-prev" data-go="${prev}" ${why ? raw('disabled') : ''}>${raw(ICON.left)}이전 단계: ${stepLabel(prev)}</button>${lockWhy(why)}`;
}

/** 화면 이동 */
export function show(id: ScreenId): void {
  if (id === 'tone' || id === 'expr') id = 'pairs';
  if (isHrScreen(id) && (!canOpen(id) || !screens.has(id))) id = screens.has('hrClass') ? 'hrClass' : 'home';
  if (!isHrScreen(id) && (!canOpen(id) || !screens.has(id))) {
    const g = stepGroupOf(id);
    // 단원을 담다 만 설문은 단원 고르기로 돌아감
    if (g === 'form' && screens.has('units') && !canOpen('questions') && canOpen('units')) id = 'units';
    else if (g === 'form') id = screens.has('subject') ? 'subject' : 'start';
    else id = !hasSurvey() ? 'upload' : screens.has('work') ? 'work' : 'upload';
  }
  const g = groupOf(id);
  if (g) lastGroup = g;
  else if (id === 'start' && activeFormJob(state()) && !hasSurvey()) lastGroup = 'form';
  if (isHrScreen(id)) lastKind = 'hr';
  else if (stepGroupOf(id) || id === 'start') lastKind = 'seteuk';

  const from = state().screen;
  if (id === 'settings' && from !== 'settings') beforeSettings = from;
  if (notice && (notice.screen !== id || notice.tab !== tab())) dropNotice();
  if (from !== id) {
    if (hasAnyWork()) update((_w, s) => void (s.screen = id));
    else setScreenQuiet(id);
  }
  const curJobId = currentJob()?.id ?? null;
  if (!fromHistory && host && histReady) {
    const hs = history.state as { screen?: ScreenId; jobId?: string | null } | null;
    if (hs?.screen === id) {
      if (id !== 'start' && (hs?.jobId ?? null) !== curJobId) {
        history.pushState({ screen: id, jobId: curJobId }, '');
      } else if (id === 'start' && (hs?.jobId ?? null) !== curJobId) {
        history.replaceState({ screen: 'start', jobId: curJobId }, '');
      }
    } else {
      history.pushState({ screen: id, jobId: curJobId }, '');
    }
  }
  refresh();
  window.scrollTo?.(0, 0);
}

/** 지금 화면을 처음부터 다시 그림 */
export function refresh(): void {
  if (!host) return;
  stepNext = null;
  const slot = host.querySelector('#screen') as HTMLElement;
  const root = document.createElement('section');
  root.className = 'screen';
  root.dataset.screen = state().screen;
  screens.get(state().screen)?.render(root);
  drawChrome();
  slot.replaceChildren(root);
  fitAll(root);
}

/** 화면 속 여러 줄 칸을 글 길이만큼 늘림(칸 안에 따로 스크롤이 생기지 않고 페이지 하나로 내려가게) */
function fitAll(root: ParentNode | null | undefined): void {
  // 숨은 칸(접힌 상자 안)은 잴 수 없으므로 건드리지 않음. 펼칠 때 그 화면이 다시 잼
  root?.querySelectorAll?.('textarea').forEach((t) => {
    if (t.scrollHeight > 0) fitText(t);
  });
}

export function refreshNav(n: StepNext): void {
  stepNext = n;
  if (host) drawChrome();
}

function openSubjectModal(): void {
  const prev = document.activeElement as HTMLElement | null;
  document.querySelector('#subjModal')?.remove();
  const cur = mySubject();
  const wrap = document.createElement('div');
  wrap.className = 'qr-modal-backdrop';
  wrap.id = 'subjModal';
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-modal', 'true');
  wrap.setAttribute('aria-labelledby', 'subjModalTitle');
  wrap.innerHTML = html`<div class="qr-modal subj-modal">
    <div class="qr-modal-head">
      <h2 class="qr-modal-title" id="subjModalTitle">내 과목 바꾸기</h2>
      <button type="button" class="btn sm" id="subjModalClose">닫기</button>
    </div>
    <p class="dim" style="margin-bottom:12px;">새 작업·체험·설문 만들기는 여기서 고른 과목으로 바로 시작합니다.</p>
    <p class="err job-action-err hide" data-job-err role="alert"></p>
    <div class="subj-modal-grid">${demoSubjects().map((s) => html`<button type="button" class="btn sm ${s === cur ? 'primary' : ''}" data-choose-subj="${s}">${s}</button>`)}</div>
    <form class="subj-modal-custom" id="subjModalForm">
      <input class="input" id="subjModalIn" type="text" maxlength="20" placeholder="다른 과목 이름" value="${demoSubjects().includes(cur) ? '' : cur}" aria-label="다른 과목 이름">
      <button type="submit" class="btn sm primary">정하기</button>
    </form>
  </div>`.s;
  const close = () => {
    document.removeEventListener('keydown', onKey);
    wrap.remove();
    prev?.focus?.();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };
  const apply = (val: string, trigger?: HTMLElement | null) => {
    const trimmed = val.trim();
    if (!trimmed) return;
    void runJobAction({
      key: 'job:subject',
      trigger,
      errorSlot: wrap.querySelector<HTMLElement>('[data-job-err]'),
      errorText: '과목을 저장하지 못했습니다. 다시 눌러 주세요.',
      run: () => setMySubject(trimmed),
      onSuccess: () => {
        close();
        if (state().screen === 'start') refresh();
        else drawChrome();
      },
    });
  };
  document.addEventListener('keydown', onKey);
  on(wrap, 'click', '#subjModalClose', close);
  on(wrap, 'click', '[data-choose-subj]', (b) => apply(b.dataset.chooseSubj ?? '', b));
  on(wrap, 'submit', '#subjModalForm', (f, ev) => {
    ev.preventDefault();
    apply((wrap.querySelector('#subjModalIn') as HTMLInputElement | null)?.value ?? '', f);
  });
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) close();
  });
  document.body.appendChild(wrap);
  wrap.querySelector<HTMLElement>('#subjModalClose')?.focus();
}

/** 하위 호환용: 동아리 탭은 화면에서 쓰지 않지만 호출부가 있으면 과목으로 유지 */
export function setTab(t: Tab): void {
  if (state().tab === t) return;
  dropNotice();
  if (hasAnyWork()) update((_w, s) => void (s.tab = 'subj'));
  else state().tab = 'subj';
  show(state().screen);
}
