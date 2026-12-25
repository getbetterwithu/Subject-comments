/** 공통 레이아웃(위 막대·두 묶음 전환·단계 막대·지금 할 일)과 화면 이동. */
import type { ScreenId, Tab } from '../types';
import { setAiChooser } from './ai';
import { isLocalApp } from './aiChoice';
import { askAiChoice } from './aiGate';
import { currentJob, demoSubjects, isDemo, mySubject, onJobs, setMySubject } from './jobs';
import { subjectOf } from './jobStore';
import { subjectName } from '../forms/templates';
import { exitDemoToPreviousJob, leaveDemoForHome, restartOpenDemo, runJobAction } from './jobAction';
import { quitApp } from './quitSave';
import { activeAiLabel, onAiPickerChange, refreshAiStatus } from './screens/aiPicker';
import { state, update, hasSurvey, hasAnyWork, isDirty, saveNow, setScreenQuiet, onSaved, tab, saveBlock, work } from './store';
import {
  BAR_WORD, STEP_GROUPS, WRITE_STEPS, activeFormJob, allSteps, barStates, lockNotes, lockReason, stepGroupOf, type BarState,
  type StepGroup,
} from './steps.logic';
import { mountManage } from './screens/manage';
import schoolMarkUrl from './assets/school-mark.png';
import { fitText, html, on, pressTwice, raw, ICON, type Safe } from './ui';
import { hrView, isPracticeView, setHrView } from '../homeroom/session';
import { hrApi } from '../homeroom/api';
import fakePracticeAnswers from '../homeroom/practice/fake-answers.csv?raw';
import { HR_STEPS, hrGroupOf, isHrScreen } from '../homeroom/steps';
import { APP_NAME, appDef, ownerOf, type AppKind } from './appDef';
import { closeTopModal, skipNextPop, takeSkip, trackModal } from './navHistory';
import { practiceRestartLanding } from './practiceRestart';

/** 연습 반을 처음부터 다시 여는 중. 응답이 오기 전에 다시 누르지 못하게 함 */
let practiceRestarting = false;

/**
 * 앱 종류: 세특(seteuk) / 종합의견(hr). 화면 id로 앱 정의 표(appDef.ts)에서 찾음.
 * 대문·설정처럼 두 앱이 같이 쓰는 화면에서는 마지막으로 연 앱을 따름. 단계 목록·잠금·할 일을 이것으로 고름
 */
export type { AppKind } from './appDef';
let lastKind: AppKind = 'seteuk';
export function appKind(id: ScreenId = state().screen): AppKind {
  return ownerOf(id) ?? lastKind;
}
/** 지금 앱의 정의 */
const curDef = () => appDef(appKind());
/** 화면을 가진 앱의 정의(두 앱이 같이 쓰는 화면이면 지금 앱) */
const defOf = (id: ScreenId) => appDef(ownerOf(id) ?? appKind());
/** 두 앱 모두에서 묶음 찾기 */
const groupOf = (id: ScreenId): StepGroup | null => stepGroupOf(id) ?? hrGroupOf(id);
/** 대문·작업 목록처럼 단계 막대를 숨기는 화면 */
const noStage = (id: ScreenId): boolean => id === 'start' || id === 'home';
/**
 * 본문 틀(class `body`: 여백·최대 너비·가운데 정렬)을 껍데기가 모든 화면에 씌움(화면이 빠뜨릴 수 없게).
 * 대문은 안쪽 `.home`이 자기 틀을 그려서 뺌.
 */
const OWN_FRAME = new Set<ScreenId>(['home']);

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
  const changed = pane !== p;
  pane = p;
  // 설정 칸을 바꾸면 이동 기록에 한 칸(뒤로 = 앞 칸)
  if (changed && state().screen === 'settings' && host && histReady && !fromHistory) pushHist('settings');
}
/** 다음에 여는 설정의 칸을 누가 정했는지(정하지 않고 설정을 열면 늘 첫 칸) */
let paneAsked = false;
export function openSettings(p: SettingsPane): void {
  pane = p;
  paneAsked = true;
  show('settings');
}

let fromHistory = false;
let popBound = false;
let histReady = false;

/** 지금 화면 또는 지정한 묶음의 단계 목록 */
export function stepsFor(target?: Tab | StepGroup): { id: ScreenId; label: string }[] {
  const def = curDef();
  if (target === 'form' || target === 'write') return def.steps(target);
  return def.steps(groupOf(state().screen) ?? lastGroup, target ?? tab());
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
  if (isHrScreen(id)) return appDef('hr').lockReason(id) === null;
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

const ICON_POWER = raw('<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18.36 6.64a9 9 0 1 1-12.73 0"/><line x1="12" y1="2" x2="12" y2="12"/></svg>');

function canShowQuit(): boolean {
  if (isDemo()) return false;
  if (typeof location !== 'undefined' && /(^#|[#&])demo\b/.test(location.hash)) return false;
  return isLocalApp();
}

/**
 * 위에 붙는 머리글(.topbar)의 실제 높이를 --topbar-h로 알림. 작업군46에서 머리글이 두 줄(약 110px)이 되어
 * 그 아래에 붙는 막대(문장 고르기 진행 막대 등, 세특·종합의견 공통)가 고정값 62px이면 머리글 뒤로 가려졌음
 */
function watchTopbarHeight(el: HTMLElement): void {
  const app = el.querySelector<HTMLElement>('.app');
  const bar = el.querySelector<HTMLElement>('.topbar');
  if (!app || !bar) return;
  const put = (): void => {
    const h = Math.ceil(bar.getBoundingClientRect().height);
    if (h > 0) app.style.setProperty('--topbar-h', `${h}px`);
  };
  put();
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(put).observe(bar);
  else if (typeof window !== 'undefined') window.addEventListener('resize', put);
}

/** 앱 틀을 한 번 만듦(main.ts가 부름) */
export function mountShell(el: HTMLElement): void {
  host = el;
  setAiChooser(askAiChoice);
  el.innerHTML = html`<div class="app app-top">
    <header class="topbar">
      <div class="topbar-left">
        <button type="button" class="brand" data-go="home" aria-label="${APP_NAME}: 처음 화면으로">${raw(ICON.mark)}<span class="brand-name">${APP_NAME}</span></button>
        <span class="app-kind hide" id="appKindTag"></span>
      </div>
      <div class="tabs group-tabs phase-switch" id="tabs" role="group" aria-label="단계 이동"></div>
      <div class="topbar-right top-actions">
        <button type="button" class="ai-pill hide" id="aiBadge" data-go="settings" data-pane="ai" title="쓰고 있는 AI 바꾸기"><span class="ai-dot" aria-hidden="true"></span><span id="aiBadgeText"></span></button>
        <button type="button" class="btn" id="setBtn" data-go="settings" data-pane="work">설정</button>
        <button type="button" class="btn btn-quit hide" id="quitBtn" data-act="open-quit" aria-label="학생부 작업실 종료">${ICON_POWER}<span>종료</span></button>
      </div>
      <div class="topbar-meta hide" id="topbarMeta">
        <span class="chip demo hide" id="demoTopBadge">체험</span>
        <button type="button" class="btn sm hide" id="exitDemoBtn" data-act="exit-demo" aria-label="내 작업으로 돌아가기"><span class="exit-long">내 작업으로&nbsp;</span>돌아가기</button>
        <button type="button" class="subj-pill hide" id="mySubjectBtn" data-act="pick-my-subject" title="내 과목 바꾸기"></button>
        <div class="manage-slot" id="manage"></div>
        <span class="saved hide" id="saved" aria-hidden="true"></span>
      </div>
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

  watchTopbarHeight(el);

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
    if (b.dataset.closeSettings !== undefined && state().screen === 'settings') return void closeSettings();
    if (b.dataset.pane) {
      pane = b.dataset.pane as SettingsPane;
      paneAsked = true;
    }
    show(b.dataset.go as ScreenId);
  });

  on(el, 'click', '[data-group]', (b) => {
    const g = b.dataset.group as StepGroup;
    if (appKind() === 'hr') {
      const last = g === 'form' ? lastHrFormStep : lastHrWriteStep;
      lastGroup = g;
      show(canOpen(last) ? last : appDef('hr').steps(g)[0]!.id);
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
    if (isPracticeView(hrView())) { setHrView(null); show('home'); return; }
    exitDemoToPreviousJob(b, show);
  });

  // 체험에서 쓴 것이 지워지므로 두 번 눌러야 함
  on(el, 'click', '[data-act="demo-restart"]', (b) => {
    if (isPracticeView(hrView())) {
      if (practiceRestarting) return;
      if (!pressTwice(b, '한 번 더 누르면 연습 반을 처음부터')) return;
      const v = hrView()!;
      const pressed = { screen: state().screen as string, classId: v.id };
      practiceRestarting = true;
      (b as HTMLButtonElement).disabled = true;
      void hrApi.uploadResponses(v.id, new File([fakePracticeAnswers], '연습반_샘플응답.csv', { type: 'text/csv' }), true)
        .then(next => {
          // 기다리는 동안 다른 화면(첫 화면 포함)이나 다른 반으로 옮겼으면 끌어오지 않음
          const now = { screen: state().screen as string, classId: hrView()?.id ?? null };
          const landing = practiceRestartLanding(pressed, now, isHrScreen(state().screen));
          if (landing === 'stay') return;
          setHrView(next);
          if (landing === 'go') show('hrRank');
        })
        .catch(() => { if (b.isConnected) b.textContent = '다시 열지 못했습니다. 다시 눌러 주세요.'; })
        .finally(() => { practiceRestarting = false; (b as HTMLButtonElement).disabled = false; });
      return;
    }
    if (pressTwice(b, '한 번 더 누르면 모두 지우고 처음부터')) restartOpenDemo(b, show);
  });

  on(el, 'click', '[data-act="pick-my-subject"]', () => openSubjectModal());
  on(el, 'click', '[data-act="open-quit"]', () => openQuitModal());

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

  history.replaceState({ ...(history.state ?? {}), ...histEntry(state().screen) }, '');
  histReady = true;
  // 듣는 곳은 한 번만(틀을 다시 만들어도 popstate 하나에 한 번만 처리)
  if (popBound) return;
  popBound = true;
  window.addEventListener('popstate', (e) => {
    // 이 앱이 스스로 뒤로 간 것(설정 닫기·창 닫기)은 화면을 이미 맞춰 두었음
    if (takeSkip()) return;
    // 겹쳐 뜨는 창이 열려 있으면 뒤로 = 창 닫기
    if (closeTopModal()) return;
    const st = e.state as HistEntry | null;
    const id = st?.screen;
    if (!id || !screens.has(id)) return;
    const curJobId = currentJob()?.id ?? null;
    const curClassId = hrView()?.id ?? null;
    // 다른 세특 작업의 기록이면 작업 목록으로, 다른 반의 기록이면 학년·반으로
    const otherJob = !isHrScreen(id) && st?.jobId !== undefined && st.jobId !== curJobId;
    const otherClass = isHrScreen(id) && st?.classId !== undefined && st.classId !== curClassId;
    const target: ScreenId = otherJob ? 'start' : otherClass ? 'hrClass' : id;
    if (target === 'settings' && st?.pane) {
      pane = st.pane;
      paneAsked = true;
    }
    fromHistory = true;
    try {
      show(target);
      // 열려던 화면이 잠겨 다른 화면이 열렸으면 기록을 지금 화면에 맞춤
      if (state().screen !== id || otherJob || otherClass) {
        history.replaceState({ ...histEntry(state().screen) }, '');
      }
    } finally {
      fromHistory = false;
    }
  });
}

/** 이동 기록 한 칸: 화면, 세특 작업 번호, 종합의견 반 번호, 설정 칸 */
interface HistEntry {
  screen: ScreenId;
  jobId: string | null;
  classId?: string | null;
  pane?: SettingsPane;
  /** 설정 화면을 연 뒤 이어서 쌓인 설정 칸 수(「닫기」가 이만큼 뒤로 감) */
  setDepth?: number;
  modal?: string;
}

function histEntry(id: ScreenId): HistEntry {
  const e: HistEntry = { screen: id, jobId: currentJob()?.id ?? null };
  if (isHrScreen(id)) e.classId = hrView()?.id ?? null;
  if (id === 'settings') e.pane = pane;
  return e;
}

function pushHist(id: ScreenId): void {
  const prev = history.state as HistEntry | null;
  const e = histEntry(id);
  if (id === 'settings') e.setDepth = prev?.screen === 'settings' ? (prev.setDepth ?? 1) + 1 : 1;
  history.pushState(e, '');
}

/** 같은 화면이어도 새 칸이 필요한지(작업·반·설정 칸이 바뀜) */
function sameEntry(hs: HistEntry | null, id: ScreenId): boolean {
  if (!hs || hs.screen !== id || hs.modal) return false;
  const e = histEntry(id);
  if (id !== 'start' && (hs.jobId ?? null) !== e.jobId) return false;
  if (isHrScreen(id) && (hs.classId ?? null) !== (e.classId ?? null)) return false;
  if (id === 'settings' && hs.pane !== e.pane) return false;
  return true;
}

/**
 * 설정 「닫기」: 설정을 열기 전 화면으로. 새 기록을 쌓지 않고 설정을 연 칸들만큼 뒤로 감
 * (그래서 닫은 뒤 뒤로를 눌러도 설정이 다시 열리지 않음).
 */
function closeSettings(): void {
  const hs = history.state as HistEntry | null;
  const depth = hs?.screen === 'settings' ? (hs.setDepth ?? 0) : 0;
  fromHistory = true;
  try {
    show(beforeSettings);
  } finally {
    fromHistory = false;
  }
  if (depth > 0) {
    skipNextPop();
    history.go(-depth);
  } else if (histReady) {
    history.replaceState({ ...histEntry(state().screen) }, '');
  }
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
  const def = curDef();
  // 앱 이름(두 작성기 공통) 옆에 지금 작성기 이름. 대문에서는 작성기를 고르기 전이라 앱 이름만
  const onHome = s.screen === 'home';
  const kindTag = host.querySelector('#appKindTag') as HTMLElement | null;
  if (kindTag) {
    kindTag.textContent = def.tagName;
    kindTag.classList.toggle('hide', onHome);
  }
  host.querySelector('.app')?.setAttribute('data-app', def.kind);
  if (typeof document !== 'undefined') document.title = onHome ? APP_NAME : `${APP_NAME} · ${def.tagName}`;

  const grp = activeGroup();
  const hr = def.kind === 'hr';
  const hideStage = noStage(s.screen);
  host.querySelector('.app')?.setAttribute('data-stage', hideStage ? 'home' : grp);
  const groups = (['form', 'write'] as const).map((id) => ({ id, label: def.groupLabel[id] }));
  const tabsEl = host.querySelector('#tabs') as HTMLElement;
  tabsEl.innerHTML = hideStage
    ? ''
    : groups
      .map(({ id: g, label }, idx) => {
        const sCls = g === 'form' ? 's1' : 's2';
        const num = idx + 1;
        return html`<button type="button" data-group="${g}" class="phase-tab ${sCls}${grp === g ? ' on' : ''}"${grp === g ? raw(' aria-current="true"') : ''}><span class="phase-num" aria-hidden="true">${num}</span><span class="phase-label">${num}단계 ${label}</span></button>`.s;
      })
      .join(html`<span class="phase-arrow" aria-hidden="true">→</span>`.s);
  // 묶음 단추가 없을 때 빈 테두리 고리가 남지 않게
  tabsEl.classList.toggle('hide', hideStage);

  const stageEl = host.querySelector('#stage') as HTMLElement | null;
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
  const stateOfStep = (id: ScreenId) => defOf(id).stepState(id);
  const whyLocked = (id: ScreenId): string | null => defOf(id).lockReason(id);
  const states = list.map((x) => stateOfStep(x.id));
  const steps = host.querySelector('#steps') as HTMLElement;
  const bars = barStates(states, idx);
  steps.innerHTML = hideStage
    ? ''
    : list
      .map((x, i): Safe => {
        const open = canOpen(x.id);
        // 작업군48: 잠긴 단계는 예전에 마친 기록이 있어도 「완료」로 보이지 않게 「아직 안 함」 모양으로 둠(잠긴 이유는 아래 줄에)
        const st: BarState = !open && bars[i] === 'done' ? 'todo' : bars[i]!;
        const why = open ? null : (whyLocked(x.id) ?? '이전 단계를 먼저 마쳐 주세요');
        const finished = st === 'cur' && states[i] === 'done';
        const cls = ['step', 'step-btn', st, i === here ? 'on' : '', open ? '' : 'lock', finished ? 'cur-done' : ''].filter(Boolean).join(' ');
        // 지금 보는 단계를 이미 마쳤으면 「하는 중 · 완료」를 함께 쓰지 않고 「완료」 하나만(지금 단계인 것은 색과 aria-current로 알림)
        const word = finished ? BAR_WORD.done : BAR_WORD[st];
        return html`<button type="button" data-go="${x.id}" data-state="${st}" class="${cls}" ${i === idx ? raw('aria-current="step"') : ''} ${open ? '' : raw('disabled')} title="${why ?? ''}"><span class="step-num">${i + 1}단계</span><span class="step-label">${x.label}</span><span class="step-state">${word}</span>${
          why ? html`<span class="step-why">${why}</span>` : ''
        }</button>`;
      })
      .map((x) => x.s)
      .join('');

  const todo = host.querySelector('#todo') as HTMLElement;
  const line = !hideStage && here >= 0 ? defOf(s.screen).headline(s.screen) : '';
  const navLocked = here >= 0 && [prevStep(s.screen), nextStep(s.screen)].some((x) => !!x && !!stepLock(x));
  const notes = !hr && !hideStage && (here >= 0 || idx >= 0) && !navLocked ? lockNotes(w, hasSurvey(), s.tab, grp, s) : [];
  const flashNote = notice && notice.screen === s.screen && notice.tab === s.tab && Date.now() < notice.until ? notice.text : '';
  const quickUpload = !hr && grp === 'form' && here >= 0
    ? html`<button type="button" class="btn sm quick-upload-btn" data-go="upload">이미 받은 응답 올리기${raw(ICON.right)}</button>`
    : '';
  todo.innerHTML = line
    ? html`${flashNote ? html`<p class="stage-note" role="status">${raw(ICON.check)}${flashNote}</p>` : ''}<div class="task-row"><div class="task-main"><div class="task-top"><span class="task-eyebrow">지금 할 일 · ${here + 1} / ${list.length}</span>${
        ((!hr && isDemo()) || (hr && isPracticeView(hrView()))) ? html`<button type="button" class="demo-restart" data-act="demo-restart" ${practiceRestarting ? 'disabled' : ''}>체험 처음부터</button>` : ''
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
  if (slot) mountManage(slot, def.kind);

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
    subjBtn.textContent = subjectName(subj);
    subjBtn.title = jobSubj ? '이 작업의 과목 · 누르면 내 과목을 바꿉니다' : '내 과목 바꾸기';
    subjBtn.dataset.jobSubj = jobSubj ?? '';
  }

  const demo = ((!hr && isDemo()) || (hr && isPracticeView(hrView()))) && !noStage(s.screen);
  host.querySelector('#demoTopBadge')?.classList.toggle('hide', !demo);
  host.querySelector('#exitDemoBtn')?.classList.toggle('hide', !demo);
  host.querySelector('#topbarMeta')?.classList.toggle('hide', onHome);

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
    // 「설정」은 늘 첫 칸(이 작업), 「닫기」는 기록을 쌓지 않고 앞 화면으로
    if (inSettings) {
      delete setBtn.dataset.pane;
      setBtn.dataset.closeSettings = '';
    } else {
      setBtn.dataset.pane = 'work';
      delete setBtn.dataset.closeSettings;
    }
  }

  const quitBtn = host.querySelector('#quitBtn') as HTMLElement | null;
  if (quitBtn) quitBtn.classList.toggle('hide', !canShowQuit());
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
  return defOf(target).lockReason(target) ?? '아직 열 수 없습니다';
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
  if (id === 'home') {
    if (isPracticeView(hrView())) setHrView(null);
    if (isDemo()) {
      void leaveDemoForHome(
        () => {
          if (host?.querySelector('[data-screen="home"]')) {
            setScreenQuiet('home');
            refresh();
          } else if (host) {
            drawChrome();
          }
        },
        () => !!host?.querySelector('[data-screen="home"]'),
        () => (host?.querySelector('.screen') as HTMLElement | null)?.dataset.screen as ScreenId | null ?? null,
      );
    }
  }
  const g = groupOf(id);
  if (g) lastGroup = g;
  else if (id === 'start' && activeFormJob(state()) && !hasSurvey()) lastGroup = 'form';
  if (isHrScreen(id)) lastKind = 'hr';
  else if (stepGroupOf(id) || id === 'start') lastKind = 'seteuk';

  const from = state().screen;
  if (id === 'settings' && from !== 'settings') {
    beforeSettings = from;
    if (!paneAsked) pane = 'work';
  }
  paneAsked = false;
  if (notice && (notice.screen !== id || notice.tab !== tab())) dropNotice();
  if (from !== id) {
    // 종합의견 화면 이름은 세특 작업에 적지 않음(종합의견을 돌아다니는 것만으로 세특 작업이 다시 저장되지 않게)
    if (hasAnyWork() && !isHrScreen(id)) update((_w, s) => void (s.screen = id));
    else setScreenQuiet(id);
  }
  if (!fromHistory && host && histReady) {
    const hs = history.state as HistEntry | null;
    if (!sameEntry(hs, id)) {
      // 작업 목록은 같은 화면이면 작업 번호만 고쳐 씀(같은 화면이 두 번 쌓이지 않게)
      if (id === 'start' && hs?.screen === 'start' && !hs.modal) history.replaceState(histEntry('start'), '');
      else pushHist(id);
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
  root.className = OWN_FRAME.has(state().screen) ? 'screen' : 'screen body';
  root.dataset.screen = state().screen;
  screens.get(state().screen)?.render(root);
  drawChrome();
  if (state().screen === 'settings') {
    // 설정은 보던 화면 위에 겹쳐 뜨는 창: 보던 화면은 그대로 두고(누를 수 없게) 창만 새로 그림
    const under = [...slot.children].find((c) => !c.classList.contains('set-overlay') && (c as HTMLElement).dataset.screen !== 'settings') as HTMLElement | undefined;
    if (under) {
      under.setAttribute('inert', '');
      under.setAttribute('aria-hidden', 'true');
    }
    // 창을 문서에서 앞에 둠(창은 화면에 고정되어 있어 순서와 상관없이 위에 보임. 찾기·초점 차례는 창이 먼저)
    slot.replaceChildren(settingsOverlay(root), ...(under ? [under] : []));
    document.addEventListener('keydown', onSettingsKey);
  } else {
    document.removeEventListener('keydown', onSettingsKey);
    slot.replaceChildren(root);
  }
  fitAll(root);
}

/** 설정 창 틀: 가운데 겹쳐 뜨는 창, 바깥을 누르거나 Esc·「닫기」로 닫음(닫으면 보던 화면 그대로) */
function settingsOverlay(root: HTMLElement): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'set-overlay';
  const box = document.createElement('div');
  box.className = 'set-dialog';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', '설정');
  box.innerHTML = html`<button type="button" class="btn sm set-close" data-set-close>닫기</button>`.s;
  box.append(root);
  wrap.append(box);
  wrap.addEventListener('click', (e) => {
    const t = e.target as Element;
    if (t === wrap || t.closest('[data-set-close]')) closeSettings();
  });
  return wrap;
}

function onSettingsKey(e: KeyboardEvent): void {
  if (e.key !== 'Escape' || state().screen !== 'settings') return;
  // 다른 겹쳐 뜨는 창이 위에 있으면 그 창이 먼저 닫힘
  if (document.querySelector('.qr-modal-backdrop')) return;
  e.preventDefault();
  closeSettings();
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
  // 지금 열린 작업의 과목(작업 안에서 열었을 때만). 내 과목을 바꿔도 이 작업의 과목은 바뀌지 않음
  const jobSubj = host?.querySelector<HTMLElement>('#mySubjectBtn')?.dataset.jobSubj?.trim() ?? '';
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
    <p class="dim" style="margin-bottom:12px;">새 작업·체험·설문 만들기는 여기서 고른 과목으로 바로 시작합니다.${jobSubj ? ` 지금 열린 「${subjectName(jobSubj)}」 작업의 과목은 바뀌지 않으며, 다른 과목을 고르면 그 과목의 설문 만들기 화면으로 갑니다.` : ''}</p>
    <p class="err job-action-err hide" data-job-err role="alert"></p>
    <div class="subj-modal-grid">${demoSubjects().map((s) => html`<button type="button" class="btn sm ${s === cur ? 'primary' : ''}" data-choose-subj="${s}">${subjectName(s)}</button>`)}</div>
    <form class="subj-modal-custom" id="subjModalForm">
      <input class="input" id="subjModalIn" type="text" maxlength="20" placeholder="다른 과목 이름" value="${demoSubjects().includes(cur) ? '' : cur}" aria-label="다른 과목 이름">
      <button type="submit" class="btn sm primary">정하기</button>
    </form>
  </div>`.s;
  // 뒤로를 누르면 창만 닫힘(이동 기록 한 칸)
  const hide = () => {
    document.removeEventListener('keydown', onKey);
    wrap.remove();
    prev?.focus?.();
  };
  const untrack = trackModal('subject', hide);
  const close = () => {
    hide();
    untrack();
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
        // 작업 안에서 다른 과목을 골랐으면 앞 과목 화면에 머물지 않고 과목 고르기(1단계 첫 화면)로 감. 하던 작업은 그대로 남음
        if (jobSubj && trimmed !== jobSubj) {
          showWithNote('subject', `내 과목: 「${trimmed}」. 하던 「${jobSubj}」 작업은 「작업 목록」에 그대로 있습니다. 아래에서 과목을 골라 설문을 시작해 주세요.`);
          return;
        }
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

/** 종료 확인 창: 「저장하고 종료」를 누르면 저장 뒤 서버에 종료 요청 */
export function openQuitModal(): void {
  const prev = document.activeElement as HTMLElement | null;
  document.querySelector('#quitModal')?.remove();
  let busy = false;
  const wrap = document.createElement('div');
  wrap.className = 'qr-modal-backdrop';
  wrap.id = 'quitModal';
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-modal', 'true');
  wrap.setAttribute('aria-labelledby', 'quitModalTitle');
  wrap.innerHTML = html`<div class="qr-modal quit-modal">
    <h2 class="qr-modal-title" id="quitModalTitle">학생부 작업실을 종료할까요?</h2>
    <p class="quit-modal-desc" id="quitModalDesc">지금까지 작성한 내용을 저장한 뒤 작업실을 종료합니다. 다음에 다시 열면 지금 자리에서 이어서 할 수 있습니다.</p>
    <p class="quit-modal-err hide" id="quitModalErr" role="alert"></p>
    <div class="quit-modal-btns">
      <button type="button" class="btn" id="quitCancel">취소</button>
      <button type="button" class="btn danger" id="quitConfirm">저장하고 종료</button>
    </div>
  </div>`.s;
  const hide = () => {
    document.removeEventListener('keydown', onKey);
    wrap.remove();
    prev?.focus?.();
  };
  const untrack = trackModal('quit', hide);
  const close = () => {
    if (busy) return;
    hide();
    untrack();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };
  document.addEventListener('keydown', onKey);
  on(wrap, 'click', '#quitCancel', close);
  on(wrap, 'click', '#quitConfirm', () => {
    if (busy) return;
    busy = true;
    const cancelBtn = wrap.querySelector<HTMLButtonElement>('#quitCancel');
    const confirmBtn = wrap.querySelector<HTMLButtonElement>('#quitConfirm');
    const errEl = wrap.querySelector<HTMLElement>('#quitModalErr');
    const descEl = wrap.querySelector<HTMLElement>('#quitModalDesc');
    if (errEl) {
      errEl.textContent = '';
      errEl.classList.add('hide');
    }
    if (cancelBtn) cancelBtn.disabled = true;
    if (confirmBtn) {
      confirmBtn.disabled = true;
      confirmBtn.textContent = '저장하고 종료하는 중';
    }
    void quitApp({ fetch: (u, i) => fetch(u, i), isDirty, saveNow }).then(
      () => {
        if (descEl) descEl.textContent = '학생부 작업실을 종료하고 있습니다. 잠시 뒤 이 창을 닫으셔도 됩니다.';
        if (confirmBtn) confirmBtn.textContent = '종료됨';
      },
      (e: unknown) => {
        busy = false;
        if (cancelBtn) cancelBtn.disabled = false;
        if (confirmBtn) {
          confirmBtn.disabled = false;
          confirmBtn.textContent = '저장하고 종료';
        }
        if (errEl) {
          errEl.textContent = e instanceof Error && e.message ? e.message : '작업실을 종료하지 못했습니다. 다시 시도해 주세요.';
          errEl.classList.remove('hide');
        }
      },
    );
  });
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) close();
  });
  document.body.appendChild(wrap);
  wrap.querySelector<HTMLElement>('#quitCancel')?.focus();
}

/** 하위 호환용: 동아리 탭은 화면에서 쓰지 않지만 호출부가 있으면 과목으로 유지 */
export function setTab(t: Tab): void {
  if (state().tab === t) return;
  dropNotice();
  if (hasAnyWork()) update((_w, s) => void (s.tab = 'subj'));
  else state().tab = 'subj';
  show(state().screen);
}
