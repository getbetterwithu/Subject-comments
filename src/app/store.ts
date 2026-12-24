import { readToneWork } from './toneFlow';
import { sanitizeStateForSave } from './leakSanitize';
import { fixUnits } from './screens/units.logic';
/** 작업 상태 한 객체, 자동 저장, JSON 내려받기·올리기. 사용법은 docs/UI.md */
import type { AppState, Tab, Work, StudentWork, ScreenId, DraftHistoryEntry, FormJob } from '../types';
import { idbGet, idbSet, idbDel } from './storage';
import { session as tabStorage } from './safeStorage';
import {
  JOB, META, MOVED_KEY, NewerError, OLD_KEY, isStep, makeMeta, moveOld, readJob, readMetas, writeJob, dropBlank, OLD_MAIN,
  type JobMeta, type StoredMeta,
} from './jobStore';
import { isDemoSheet, newId } from './jobId';
import { settings, saveSettings } from './settings';
import { ACTIVITY_PRESET_DATA, CLUB_ACTIVITY_PRESET_DATA } from './activityPresets';

export const FORMAT = 'seteuk-studio' as const;
export const FORMAT_VERSION = 1 as const;

export function emptyWork(mask = true): Work {
  return {
    survey: null,
    mask,
    cup: null,
    tone: { samples: [''], used: false },
    expr: null,
    styleGuide: '',
    students: {},
    selected: null,
  };
}

export function emptyState(mask = true): AppState {
  return {
    app: FORMAT,
    version: FORMAT_VERSION,
    tab: 'subj',
    screen: 'start',
    works: { subj: emptyWork(mask), club: emptyWork(mask) },
    forms: [],
    formId: null,
    savedAt: null,
  };
}

export function emptyStudent(): StudentWork {
  return { draft: '', status: '대기', comps: [], picked: [], review: null, reviewedDraft: '', instruction: '', instructions: [], error: '' };
}

/**
 * 이 창에서 연 작업 하나. 작업을 바꿔도 앞 작업의 AI 쓰기가 끝날 수 있으므로, 연 작업은 창을 닫을 때까지 들고 있다가
 * 바뀐 것이 있으면 그 작업 자리에 저장함(지금 연 작업에 섞이지 않게).
 */
export interface Session {
  readonly id: string;
  readonly kind: JobMeta['kind'];
  /** 새 작업을 만들 때 고른 과목 */
  readonly seed: string;
  state: AppState;
  /** 이 창이 마지막으로 읽거나 쓴 저장본의 시각. 저장소의 것이 이와 다르면 다른 창이 쓴 것 */
  known: string | null;
  blocked: SaveBlock;
  /** 다음 저장은 다른 창의 것을 덮어씀(사용자가 정했을 때) */
  force: boolean;
  /** 이 창에서 마지막으로 본 단계(처음 화면·설정은 단계가 아님) */
  last: ScreenId | null;
  /** 저장하지 않은 고친 것이 있는지 */
  dirty: boolean;
  /** 마지막 저장이 실패했는지 */
  failed: boolean;
  /** 마지막으로 저장한 내용(뒤에 있는 작업이 바뀌었는지 볼 때) */
  text: string | null;
  /** 옛 저장본을 옮기지 못해 옛 자리(state)에 그대로 읽고 쓰는 중 */
  old: boolean;
}

/**
 * 자동 저장을 멈춘 이유. null이면 정상.
 * - load: 남은 작업을 읽지 못함(덮어쓰면 그 작업이 사라지므로 멈춤)
 * - newer: 다른 창이 더 새로 저장했거나 지움(덮어쓰면 그 창의 작업이 사라지므로 멈춤)
 */
export type SaveBlock = 'load' | 'newer' | null;

export function newSession(state: AppState, o: Partial<Pick<Session, 'id' | 'kind' | 'seed' | 'known' | 'old'>> = {}): Session {
  return { id: o.id ?? newId(), kind: o.kind ?? 'real', seed: o.seed ?? '', state, known: o.known ?? null, blocked: null, force: false, last: null, dirty: false, failed: false, text: null, old: o.old ?? false };
}

let cur: Session = newSession(emptyState());
/** 이 창에서 연 작업들(지금 연 것 포함) */
const opened = new Map<string, Session>([[cur.id, cur]]);
/** 켜면 IndexedDB에 저장하지 않음(#demo, 시험) */
let memoryOnly = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let pending: Promise<void> = Promise.resolve();
const savedListeners = new Set<(at: string | null) => void>();

/* ───── 작업 목록(저장소의 것을 읽어 둔 것) ───── */

let metas = new Map<string, StoredMeta>();
const metaListeners = new Set<() => void>();
export const jobMetas = (): StoredMeta[] => [...metas.values()];
export function setMetas(list: StoredMeta[]): void {
  metas = new Map(list.map((m) => [m.id, m]));
  metaListeners.forEach((f) => f());
}
export function onMetas(fn: () => void): () => void {
  metaListeners.add(fn);
  return () => void metaListeners.delete(fn);
}

/** 새로 고침하면 이 창에서 열었던 작업을 다시 엶 */
const TAB_KEY = 'seteuk.job';
function rememberTab(id: string | null): void {
  try {
    if (id) tabStorage().setItem(TAB_KEY, id);
    else tabStorage().removeItem(TAB_KEY);
  } catch {
    /* 못 쓰면 새로 고침 뒤 목록에서 다시 엶 */
  }
}

export const currentSession = (): Session => cur;
export const openedSession = (id: string): Session | undefined => opened.get(id);
/** 지금 연 작업을 바꿈. 앞 작업에 저장하지 않은 것이 남았으면 곧 그 작업 자리에 저장됨 */
export function switchSession(next: Session): void {
  if (cur === next) return;
  const before = cur;
  cur = next;
  opened.set(next.id, next);
  rememberTab(metas.has(next.id) ? next.id : null);
  if (before.dirty) scheduleTimer();
  savedListeners.forEach((f) => f(next.state.savedAt));
}
const hasBgDirty = (): boolean =>
  [...opened.values()].some((s) => s !== cur && !s.blocked && (s.dirty || (s.text !== null && s.text !== textOf(s.state))));

/** 다른 작업으로 옮기기 전에 지금 작업을 저장. 저장하지 못했으면 false */
export async function flushCurrent(): Promise<boolean> {
  const s = cur;
  await pending;
  // 저장하는 동안 또 바뀌면(뒤에서 도는 AI 등) 저장에 실패한 것이 아니므로 다시 저장함.
  // 계속 바뀌면 그만두고 떠남: 남은 것은 뒤에 있는 작업으로 저장됨
  if (!s.dirty && hasBgDirty()) await saveNow();
  for (let n = 0; s.dirty && n < 3; n++) {
    s.failed = false;
    await saveNow();
    if (s.failed) return false;
  }
  return !s.blocked;
}
/** 지금 연 작업의 목록 정보(저장을 기다리지 않은 최신). 아직 작업이 아니면 null */
export function liveMeta(s: Session = cur): StoredMeta | null {
  const prev = metas.get(s.id);
  if (!prev) return null;
  return { ...makeMeta(metaInput(s, prev.updatedAt), prev), saved: prev.saved };
}
const metaInput = (s: Session, at: string, state = s.state) => ({ id: s.id, kind: s.kind, seed: s.seed, state, last: s.last, blank: !hasWork(state), at });

/** 이 창에서 연 작업들의 설문. 이 컴퓨터로 연결할 때 AI에 이름이 나가는지 막는 명부가 됨(skills의 ROSTER_SENDER가 읽음) */
export function openedSurveys(): { key: string; surveys: { table: unknown; detected: unknown }[] } {
  const list = [cur, ...[...opened.values()].filter((s) => s !== cur)];
  const surveys = list.flatMap((s) => [s.state.works.subj.survey, s.state.works.club.survey])
    .flatMap((v) => (v?.table ? [{ table: v.table, detected: v.detected ?? null }] : []));
  return { key: list.map((s) => `${s.id}@${s.state.savedAt ?? ''}`).join(), surveys };
}
declare global {
  interface Window {
    seteukSurveys?: typeof openedSurveys;
  }
}
if (typeof window !== 'undefined') window.seteukSurveys = openedSurveys;

export const saveBlock = (): SaveBlock => cur.blocked;
/** 읽을 수 없는 옛 저장본을 두고 새로 시작하기로 하면, 다음부터는 옮기려 하지 않음(옛 저장본은 그대로 남음) */
let oldUnreadable = false;
/** 사용자가 지금 상태로 덮어쓰기로 정했을 때(새 작업, 작업 불러오기, 작업 모두 지우기) */
export function unblockSave(): void {
  cur.blocked = null;
  cur.known = null;
  cur.force = true;
  if (oldUnreadable) {
    oldUnreadable = false;
    void idbSet(MOVED_KEY, { at: new Date().toISOString(), skipped: true }).catch(() => undefined);
  }
}
export const isDirty = (): boolean => [...opened.values()].some((s) => s.dirty);

/** 전체 상태(읽기용). 고칠 때는 update()로 */
export const state = (): AppState => cur.state;
/** 지금 탭의 작업 */
export const work = (): Work => cur.state.works[cur.state.tab];
export const tab = (): Tab => cur.state.tab;

/** 학생 한 명의 작업(없으면 만들어서 돌려줌). update() 안에서 쓰기 */
export function student(w: Work, row: number): StudentWork {
  return (w.students[String(row)] ??= emptyStudent());
}

/**
 * 상태를 고치는 유일한 길. fn 안에서 w(지금 탭 작업)나 s(전체)를 직접 고치면 자동 저장이 예약됨.
 * 화면은 다시 그리지 않음 → 필요하면 router의 refresh()를 부름.
 */
export function update(fn: (w: Work, s: AppState) => void): void {
  fn(work(), cur.state);
  noteStep();
  scheduleSave();
}

export function setMemoryOnly(v: boolean): void {
  memoryOnly = v;
}

/** 두 탭 작업 또는 만들고 있는 설문이 하나라도 있는지 */
export const hasAnyWork = (): boolean => hasWork(cur.state);
export function hasWork(s: AppState): boolean {
  if ((s.forms?.length ?? 0) > 0) return true;
  return (['subj', 'club'] as const).some((t) => {
    const w = s.works[t];
    return (
      !!w.survey ||
      Object.keys(w.students).length > 0 ||
      w.tone.samples.some((x) => x.trim()) ||
      !!w.styleGuide.trim() ||
      !!w.cup ||
      !!w.expr ||
      !!w.pairs ||
      (w.activities?.length ?? 0) > 0
    );
  });
}

/** 화면 위치만 바꿈(저장하지 않음). 작업이 하나도 없을 때 화면을 옮겼다고 「저장됨」이 되지 않게 */
export function setScreenQuiet(id: AppState['screen']): void {
  cur.state.screen = id;
  noteStep();
}
/** 저장하기 전에 처음 화면이나 설정으로 옮겨도, 보던 단계로 이어 열게 기억함 */
function noteStep(): void {
  if (isStep(cur.state.screen)) cur.last = cur.state.screen;
}

function scheduleTimer(): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void saveNow();
  }, 300);
}
function scheduleSave(): void {
  cur.dirty = true;
  scheduleTimer();
}

const textOf = (s: AppState): string => JSON.stringify({ ...s, savedAt: null });

/** 바로 저장(시험·창 닫기 직전). 뒤에 있는 작업도 바뀐 것이 있으면 저장 */
export async function saveNow(): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  for (const s of opened.values()) {
    if (s !== cur && !s.blocked && (s.dirty || (s.text !== null && s.text !== textOf(s.state)))) void save(s);
  }
  await save(cur);
  await pending;
}

function save(s: Session): Promise<void> {
  const tell = (at: string | null): void => {
    if (s === cur) savedListeners.forEach((f) => f(at));
  };
  if (s.blocked) {
    tell(null);
    return Promise.resolve();
  }
  // 아무것도 하지 않았으면 목록에 빈 작업을 만들지 않음
  if (!memoryOnly && !metas.has(s.id) && !hasWork(s.state)) {
    s.dirty = false;
    tell(null);
    return Promise.resolve();
  }
  const at = new Date().toISOString();
  s.state.savedAt = at;
  s.dirty = false;
  if (memoryOnly) {
    tell(at);
    return Promise.resolve();
  }
  s.text = textOf(s.state);
  const snapshot = JSON.parse(JSON.stringify(s.state)) as AppState;
  const force = s.force;
  s.force = false;
  pending = pending
    .then(async () => {
      if (s.blocked) throw new Error('blocked');
      try {
        if (s.old) await saveOld(s, snapshot, force);
        else {
          const meta = await writeJob(metaInput(s, at, snapshot), s.known, { force });
          metas.set(meta.id, meta);
          if (s === cur) rememberTab(s.id);
        }
      } catch (e) {
        if (e instanceof NewerError) s.blocked = 'newer';
        throw e;
      }
      s.known = at;
    })
    .then(
      () => {
        tell(at);
        metaListeners.forEach((f) => f());
      },
      () => {
        s.dirty = true;
        s.failed = true;
        tell(null);
      },
    );
  return pending;
}

/** 옛 저장본을 옮기지 못했을 때: 전처럼 옛 자리 하나에 저장(다음에 켤 때 다시 옮겨 봄) */
async function saveOld(s: Session, snapshot: AppState, force: boolean): Promise<void> {
  const stored = force ? undefined : await idbGet<{ savedAt?: unknown }>(OLD_KEY);
  if (stored && stored.savedAt !== s.known) throw new NewerError('newer');
  await idbSet(OLD_KEY, snapshot);
  metas.set(s.id, makeMeta(metaInput(s, snapshot.savedAt!, snapshot), metas.get(s.id)));
}

/** 저장될 때마다 불림(마지막 저장 시각 표시용). null이면 저장 실패 */
export function onSaved(fn: (at: string | null) => void): void {
  savedListeners.add(fn);
}

/** 아무것도 하지 않은 작업을 이만큼 지나면 목록에서 뺌 */
const BLANK_KEEP_MS = 24 * 60 * 60 * 1000;

/**
 * 시작할 때 이 브라우저에 남은 작업을 읽음. 옛 저장본이 있으면 먼저 작업으로 옮김.
 * - loaded: 이 창에서 열었던 작업을 다시 엶(새로 고침)
 * - none: 열어 둔 작업 없음(목록은 jobMetas에 있음)
 * - failed: 읽기 오류이거나 형식이 달라 읽지 못함 → 남은 작업을 덮어쓰지 않도록 자동 저장을 멈춤
 */
export async function loadSaved(maskDefault = true): Promise<'loaded' | 'none' | 'failed'> {
  if (memoryOnly) return 'none';
  const failed = (): 'failed' => {
    cur.blocked = 'load';
    return 'failed';
  };
  let maskOn = false;
  try {
    await moveOld((raw) => {
      const old = normalize(raw, maskDefault);
      // 옛 작업 가운데 하나라도 가림이 켜져 있었으면 옮긴 작업 모두 켬
      maskOn = settings().maskDefault || old.works.subj.mask || old.works.club.mask;
      old.works.subj.mask = old.works.club.mask = maskOn;
      return { state: old, empty: () => emptyState(maskDefault), hasWork };
    });
  } catch (e) {
    if (e instanceof FormatError) {
      oldUnreadable = true;
      await readMetas().then(setMetas, () => undefined);
      return failed();
    }
    // 옮긴 것을 저장하지 못함: 옛 저장본을 그 자리에서 그대로 씀
    try {
      const raw = await idbGet<unknown>(OLD_KEY);
      if (!raw) throw new Error('none');
      const s = newSession(normalize(raw, maskDefault), { id: OLD_MAIN, old: true });
      s.known = s.state.savedAt;
      metas.set(s.id, makeMeta(metaInput(s, s.known ?? new Date().toISOString()), undefined));
      switchSession(s);
      unifyMask();
      return 'loaded';
    } catch {
      return failed();
    }
  }
  if (maskOn && !settings().maskDefault) saveSettings({ maskDefault: true });
  let id: string | null = null;
  try {
    id = tabStorage().getItem(TAB_KEY);
  } catch {
    /* 못 읽으면 목록에서 고름 */
  }
  try {
    const old = new Date(Date.now() - BLANK_KEEP_MS).toISOString();
    setMetas(await dropBlank((m) => m.updatedAt < old && m.id !== id));
    const m = id ? metas.get(id) : undefined;
    if (!m || m.removedAt) {
      if (id && cur.id === id) switchSession(newSession(emptyState(maskDefault)));
      rememberTab(null);
      return 'none';
    }
    const s = await readSession(m, maskDefault);
    opened.delete(m.id);
    if (cur.id === m.id) cur = s;
    else switchSession(s);
    opened.set(m.id, s);
    rememberTab(m.id);
  } catch {
    return failed();
  }
  unifyMask();
  return 'loaded';
}

/** 저장된 작업 하나를 읽음(지금 작업은 그대로). 읽지 못하면 던짐 */
export async function readSession(m: StoredMeta, maskDefault = true): Promise<Session> {
  const state = normalize(await readJob(m.id), maskDefault);
  const s = newSession(state, { id: m.id, kind: m.kind, seed: m.seed, known: state.savedAt });
  s.text = textOf(state);
  return s;
}

/** 저장을 예약하지 않고 상태만 놓음(시작할 때) */
export function setInitial(next: AppState): void {
  cur.state = next;
}

export function replaceState(next: AppState): void {
  cur.state = next;
  scheduleSave();
}

/**
 * 학번·이름 가림을 설정의 스위치 하나로 맞춤. 예전 저장본·불러온 파일에서 작업 가운데 하나라도 가림이 켜져 있었거나
 * 설정이 켜져 있으면 켜짐(가림이 저절로 꺼지는 일이 없게), 그 값을 모든 작업에 씀
 */
export function unifyMask(): void {
  const { works } = cur.state;
  const on = settings().maskDefault || works.subj.mask || works.club.mask;
  if (on !== settings().maskDefault) saveSettings({ maskDefault: on });
  works.subj.mask = on;
  works.club.mask = on;
}

/** 설정의 가림 스위치를 바꿈: 설정과 이 창에서 연 모든 작업의 가림을 함께 바꾸고 저장. 다른 작업은 열 때 맞춤(jobs.ts openJob) */
export function setMaskAll(on: boolean): void {
  saveSettings({ maskDefault: on });
  for (const s of opened.values()) {
    s.state.works.subj.mask = on;
    s.state.works.club.mask = on;
  }
  // 작업이 없으면 저장할 것이 없음(설정은 따로 저장됨)
  if (hasAnyWork()) scheduleSave();
}

/**
 * 이 브라우저의 작업 모두 지우기(휴지통, 옛 저장본까지). 브라우저 저장소에서 먼저 지우고, 성공했을 때만 화면의 작업을 비움.
 * 지우지 못하면 작업은 그대로 두고 거부(reject)함: 부른 쪽이 안내하고 다시 누르게 함
 */
export async function clearAll(maskDefault = true): Promise<void> {
  // 지우는 동안 예약된 저장이 끼어들어 지운 것을 되살리지 않게 멈춤
  if (timer) clearTimeout(timer);
  timer = null;
  if (!memoryOnly) {
    try {
      // 앞선 저장이 실패했어도 지우기는 시도함
      await pending.catch(() => undefined).then(() => idbDel(OLD_KEY, JOB, META, MOVED_KEY));
    } catch (e) {
      if (isDirty()) scheduleTimer();
      throw e;
    }
  }
  oldUnreadable = false;
  opened.clear();
  cur = newSession(emptyState(maskDefault));
  opened.set(cur.id, cur);
  rememberTab(null);
  setMetas([]);
  savedListeners.forEach((f) => f(null));
}

/** 초안이 하나라도 있는지(탭을 주면 그 탭만, 없으면 두 탭 모두) */
export function hasDrafts(t?: Tab): boolean {
  const tabs: Tab[] = t ? [t] : ['subj', 'club'];
  return tabs.some((x) => Object.values(cur.state.works[x].students).some((s) => s.draft.trim()));
}

/** 설문을 올렸는지(탭별) */
export const hasSurvey = (t: Tab = cur.state.tab): boolean => !!cur.state.works[t].survey;

/* ───── JSON 내려받기·올리기 ───── */

/** 작업 파일 글자. 키는 상태에 없으므로 들어가지 않음 */
export function exportJson(): string {
  return JSON.stringify({ ...sanitizeStateForSave(cur.state), exportedAt: new Date().toISOString() }, null, 2);
}

export class FormatError extends Error {}

/**
 * 작업 파일을 읽어 엶. 형식 검사를 통과한 뒤에만 열고, 다르면 FormatError(지금 작업은 그대로).
 * 지금 작업에 한 것이 있으면 덮어쓰지 않고 새 작업으로 엶
 */
export function importJson(text: string, maskDefault = true): void {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    throw new FormatError('JSON 아님');
  }
  const next = normalize(v, maskDefault);
  const kind = isDemoSheet(next.works.subj.survey?.table?.sheetName) ? 'demo' : 'real';
  if (hasAnyWork() || cur.kind !== kind || !!cur.blocked) {
    if (cur.dirty) void saveNow();
    switchSession(newSession(next, { kind }));
  } else {
    cur.state = next;
    // 사용자가 고른 파일로 바꾸는 것이므로 멈춘 저장을 풀고 덮어씀
    unblockSave();
  }
  unifyMask();
  scheduleSave();
}

const SCREENS: ScreenId[] = [
  'start', 'subject', 'units', 'questions', 'formMake', 'upload', 'cup', 'pairs', 'toneCheck', 'work', 'export', 'settings',
];

function fixScreen(screen: unknown, fallback: ScreenId): ScreenId {
  // 옛 저장본의 tone·expr는 새 흐름의 pairs(문장 고르기)로 엶
  if (screen === 'tone' || screen === 'expr') return 'pairs';
  return SCREENS.includes(screen as ScreenId) ? (screen as ScreenId) : fallback;
}

function fixCup(cup: unknown): Work['cup'] {
  if (!cup || typeof cup !== 'object') return null;
  const c = cup as Partial<NonNullable<Work['cup']>>;
  if (!Array.isArray(c.candidates)) return null;
  const used = typeof c.used === 'number' && Number.isInteger(c.used) && c.used >= 1 ? c.used : undefined;
  return {
    candidates: c.candidates,
    play: c.play ?? null,
    order: Array.isArray(c.order) ? c.order : null,
    ...(used !== undefined ? { used } : {}),
  };
}

function fixForms(v: unknown): FormJob[] {
  if (!Array.isArray(v)) return [];
  const out: FormJob[] = [];
  for (const x of v) {
    if (!x || typeof x !== 'object') continue;
    const f = x as Partial<FormJob>;
    if (typeof f.id !== 'string' || !f.id || !f.template || typeof f.template !== 'object') continue;
    const made =
      f.made && typeof f.made === 'object'
      && typeof f.made.formId === 'string' && typeof f.made.editUrl === 'string'
      && typeof f.made.shareUrl === 'string' && typeof f.made.at === 'string'
        ? { formId: f.made.formId, editUrl: f.made.editUrl, shareUrl: f.made.shareUrl, at: f.made.at }
        : undefined;
    const units = fixUnits(f.units);
    out.push({
      id: f.id,
      template: JSON.parse(JSON.stringify(f.template)),
      createdAt: typeof f.createdAt === 'string' ? f.createdAt : '',
      ...(units ? { units } : {}),
      ...(made ? { made } : {}),
    });
  }
  return out;
}

function normalize(v: unknown, maskDefault: boolean): AppState {
  const o = v as Partial<AppState> | null;
  if (!o || typeof o !== 'object' || o.app !== FORMAT) throw new FormatError('학생부 작업실 파일 아님');
  if (o.version !== FORMAT_VERSION) throw new FormatError('형식 버전 다름');
  const base = emptyState(maskDefault);
  const fix = (w: unknown): Work => {
    const src = (w && typeof w === 'object' ? w : {}) as Partial<Work>;
    const e = emptyWork(maskDefault);
    return {
      survey: src.survey ?? null,
      mask: typeof src.mask === 'boolean' ? src.mask : e.mask,
      cup: fixCup(src.cup),
      tone:
        src.tone && Array.isArray(src.tone.samples) && src.tone.samples.every((x) => typeof x === 'string')
          ? {
              samples: src.tone.samples.length ? src.tone.samples : [''],
              used: src.tone.used === true,
              ...(src.tone.skipped === true ? { skipped: true } : {}),
            }
          : e.tone,
      expr: src.expr ?? null,
      ...(readToneWork(src.pairs) ? {pairs: readToneWork(src.pairs)} : {}),
      styleGuide: typeof src.styleGuide === 'string' ? src.styleGuide : '',
      students: fixStudents(src.students),
      selected: typeof src.selected === 'number' ? src.selected : null,
      ...(Array.isArray(src.activities) ? { activities: cleanNames(src.activities) } : {}),
      ...(Array.isArray(src.commonActivities) ? { commonActivities: cleanNames(src.commonActivities) } : {}),
      ...(typeof src.activitiesFor === 'string' ? { activitiesFor: src.activitiesFor } : {}),
      ...(Array.isArray(src.plainWords) ? { plainWords: cleanNames(src.plainWords) } : {}),
    };
  };
  const works = (o.works ?? {}) as Partial<Record<Tab, unknown>>;
  const forms = fixForms(o.forms);
  const formId = typeof o.formId === 'string' && o.formId.trim() ? o.formId : null;
  return {
    app: FORMAT,
    version: FORMAT_VERSION,
    // 동아리 탭은 화면에 보이지 않으므로 저장본이 club이어도 과목으로 엶(works.club 데이터는 그대로 보존)
    tab: 'subj',
    screen: fixScreen(o.screen, base.screen),
    works: { subj: fix(works.subj), club: clubPresetSwap(fix(works.club)) },
    forms,
    formId,
    savedAt: typeof o.savedAt === 'string' ? o.savedAt : null,
  };
}

/**
 * 동아리 작업의 활동 목록이 과목 기본 목록과 이름·순서까지 똑같으면(동아리 기본 목록이 생기기 전 저장본) 동아리 기본 목록으로 바꿈.
 * 하나라도 고치거나 더한 목록은 그대로 둠. 옛 이름에 걸려 있던 학생 체크·공통 표시는 새 목록에 없으므로 뺌
 */
function clubPresetSwap(w: Work): Work {
  const old = ACTIVITY_PRESET_DATA.map((p) => p.name);
  const cur = w.activities ?? [];
  if (cur.length !== old.length || cur.some((a, i) => a !== old[i])) return w;
  const list = CLUB_ACTIVITY_PRESET_DATA.map((p) => p.name);
  w.activities = list;
  if (w.commonActivities) w.commonActivities = w.commonActivities.filter((a) => list.includes(a));
  for (const st of Object.values(w.students)) {
    for (const key of ['activityChecks', 'activityOff'] as const) {
      const kept = st[key]?.filter((a) => list.includes(a));
      if (!st[key]) continue;
      if (kept?.length) st[key] = kept;
      else delete st[key];
    }
  }
  return w;
}

/** 활동 이름 목록: 글만, 앞뒤 공백 없이, 빈 것·겹치는 것 빼고 */
export function cleanNames(v: unknown[]): string[] {
  const out: string[] = [];
  for (const x of v) {
    if (typeof x !== 'string') continue;
    const t = x.trim();
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}

/** 저장본의 교정 메타가 쓸 만한 모양인지(원문·교정본 글, 목록들) */
function isPolishMeta(v: unknown): v is NonNullable<StudentWork['polishMeta']> {
  if (!v || typeof v !== 'object') return false;
  const m = v as Record<string, unknown>;
  return ['originalDraft', 'polishedDraft'].every((k) => m[k] === undefined || typeof m[k] === 'string') && typeof m.applied === 'boolean'
    && ['changes', 'factSuspects', 'qualityWarnings', 'remainingBlocks', 'unresolved'].every((k) => Array.isArray(m[k]));
}

const HISTORY_KINDS = new Set<DraftHistoryEntry['kind']>(['initial', 'redo', 'auto', 'manual', 'restore']);

function fixHistory(v: unknown): DraftHistoryEntry[] {
  if (!Array.isArray(v)) return [];
  const out: DraftHistoryEntry[] = [];
  for (const x of v) {
    if (!x || typeof x !== 'object') continue;
    const o = x as Record<string, unknown>;
    if (
      typeof o.kind === 'string' && HISTORY_KINDS.has(o.kind as DraftHistoryEntry['kind'])
      && typeof o.request === 'string' && typeof o.draft === 'string' && typeof o.at === 'string'
    ) {
      out.push({ kind: o.kind as DraftHistoryEntry['kind'], request: o.request, draft: o.draft, at: o.at });
    }
  }
  return out;
}

function fixStudents(v: unknown): Record<string, StudentWork> {
  const out: Record<string, StudentWork> = {};
  if (!v || typeof v !== 'object') return out;
  for (const [k, raw] of Object.entries(v as Record<string, Partial<StudentWork>>)) {
    if (!raw || typeof raw !== 'object') continue;
    const e = emptyStudent();
    const history = fixHistory(raw.history);
    out[k] = {
      draft: typeof raw.draft === 'string' ? raw.draft : '',
      status: raw.status === '초안' || raw.status === '근거 부족' || raw.status === '오류' ? raw.status : '대기',
      comps: Array.isArray(raw.comps) ? raw.comps : e.comps,
      picked: Array.isArray(raw.picked) ? raw.picked : e.picked,
      review: Array.isArray(raw.review) ? raw.review : null,
      reviewedDraft: typeof raw.reviewedDraft === 'string' ? raw.reviewedDraft : '',
      instruction: typeof raw.instruction === 'string' ? raw.instruction : '',
      // 예전 저장본은 지시가 글 하나뿐: 비어 있지 않으면 첫 지시로 옮김
      instructions: Array.isArray(raw.instructions)
        ? raw.instructions.filter((x): x is string => typeof x === 'string' && !!x.trim())
        : typeof raw.instruction === 'string' && raw.instruction.trim() ? [raw.instruction.trim()] : [],
      error: typeof raw.error === 'string' ? raw.error : '',
      ...(typeof raw.prevDraft === 'string' && raw.prevDraft ? { prevDraft: raw.prevDraft } : {}),
      ...(history.length ? { history } : {}),
      ...(raw.seen === true ? { seen: true } : {}),
      ...(Array.isArray(raw.draftWarnings) && raw.draftWarnings.some((x) => typeof x === 'string')
        ? { draftWarnings: raw.draftWarnings.filter((x): x is string => typeof x === 'string') }
        : {}),
      ...(isPolishMeta(raw.polishMeta) ? { polishMeta: raw.polishMeta } : {}),
      ...(Array.isArray(raw.activityChecks) ? { activityChecks: cleanNames(raw.activityChecks) } : {}),
      ...(Array.isArray(raw.activityOff) ? { activityOff: cleanNames(raw.activityOff) } : {}),
      ...(Array.isArray(raw.typoFixes)
        ? { typoFixes: raw.typoFixes.filter((f): f is { from: string; to: string; questionNo: number } => !!f && typeof f.from === 'string' && typeof f.to === 'string' && typeof f.questionNo === 'number') }
        : {}),
      ...(typeof raw.basisKey === 'string' && raw.basisKey ? { basisKey: raw.basisKey } : {}),
    };
  }
  return out;
}
