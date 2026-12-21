import { readToneWork } from './toneFlow';
/** 작업 상태 한 객체, 자동 저장, JSON 내려받기·올리기. 사용법은 docs/UI.md */
import type { AppState, Tab, Work, StudentWork, ScreenId, DraftHistoryEntry, FormJob } from '../types';
import { idbGet, idbSet, idbDel } from './storage';
import { settings, saveSettings } from './settings';
import { ACTIVITY_PRESET_DATA, CLUB_ACTIVITY_PRESET_DATA } from './activityPresets';

const KEY = 'state';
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

let current: AppState = emptyState();
/** 켜면 IndexedDB에 저장하지 않음(#demo, 시험) */
let memoryOnly = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let pending: Promise<void> = Promise.resolve();
const savedListeners = new Set<(at: string | null) => void>();
/** 저장하지 않은 고친 것이 있는지 */
let dirty = false;
/** 이 창이 마지막으로 읽거나 쓴 저장본의 시각. 저장소의 것이 이보다 새로우면 다른 창이 쓴 것 */
let knownSavedAt: string | null = null;
/**
 * 자동 저장을 멈춘 까닭. null이면 정상.
 * - load: 남은 작업을 읽지 못함(덮어쓰면 그 작업이 사라지므로 멈춤)
 * - newer: 다른 창이 더 새로 저장함(덮어쓰면 그 창의 작업이 사라지므로 멈춤)
 */
export type SaveBlock = 'load' | 'newer' | null;
let blocked: SaveBlock = null;
export const saveBlock = (): SaveBlock => blocked;
/** 사용자가 지금 상태로 덮어쓰기로 정했을 때(새 작업, 작업 불러오기, 작업 모두 지우기) */
export function unblockSave(): void {
  blocked = null;
  knownSavedAt = null;
  forceNext = true;
}
let forceNext = false;
export const isDirty = (): boolean => dirty;

/** 전체 상태(읽기용). 고칠 때는 update()로 */
export const state = (): AppState => current;
/** 지금 탭의 작업 */
export const work = (): Work => current.works[current.tab];
export const tab = (): Tab => current.tab;

/** 학생 한 명의 작업(없으면 만들어서 돌려줌). update() 안에서 쓰기 */
export function student(w: Work, row: number): StudentWork {
  return (w.students[String(row)] ??= emptyStudent());
}

/**
 * 상태를 고치는 유일한 길. fn 안에서 w(지금 탭 작업)나 s(전체)를 직접 고치면 자동 저장이 예약됨.
 * 화면은 다시 그리지 않음 → 필요하면 router의 refresh()를 부름.
 */
export function update(fn: (w: Work, s: AppState) => void): void {
  fn(work(), current);
  scheduleSave();
}

export function setMemoryOnly(v: boolean): void {
  memoryOnly = v;
}

/** 두 탭 작업 또는 만들고 있는 설문이 하나라도 있는지 */
export function hasAnyWork(): boolean {
  if ((current.forms?.length ?? 0) > 0) return true;
  return (['subj', 'club'] as const).some((t) => {
    const w = current.works[t];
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
  current.screen = id;
}

function scheduleSave(): void {
  dirty = true;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void saveNow();
  }, 300);
}

/** 바로 저장(시험·창 닫기 직전) */
export function saveNow(): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (blocked) {
    savedListeners.forEach((f) => f(null));
    return Promise.resolve();
  }
  const at = new Date().toISOString();
  current.savedAt = at;
  dirty = false;
  if (memoryOnly) {
    savedListeners.forEach((f) => f(at));
    return Promise.resolve();
  }
  const snapshot = JSON.parse(JSON.stringify(current)) as AppState;
  const force = forceNext;
  forceNext = false;
  pending = pending
    .then(async () => {
      if (blocked) throw new Error('blocked');
      if (!force) {
        // 다른 창이 더 새로 저장했으면 덮어쓰지 않음
        const stored = await idbGet<{ savedAt?: unknown }>(KEY);
        const theirs = stored && typeof stored.savedAt === 'string' ? stored.savedAt : null;
        if (theirs && theirs !== knownSavedAt && (!knownSavedAt || theirs > knownSavedAt)) {
          blocked = 'newer';
          throw new Error('newer');
        }
      }
      await idbSet(KEY, snapshot);
      knownSavedAt = at;
    })
    .then(
      () => savedListeners.forEach((f) => f(at)),
      () => {
        dirty = true;
        savedListeners.forEach((f) => f(null));
      },
    );
  return pending;
}

/** 저장될 때마다 불림(마지막 저장 시각 표시용). null이면 저장 실패 */
export function onSaved(fn: (at: string | null) => void): void {
  savedListeners.add(fn);
}

/**
 * 이 브라우저에 남은 작업 불러오기.
 * - loaded: 읽음 / none: 남은 작업 없음
 * - failed: 읽기 오류이거나 형식이 달라 읽지 못함 → 남은 작업을 덮어쓰지 않도록 자동 저장을 멈춤
 */
export async function loadSaved(maskDefault = true): Promise<'loaded' | 'none' | 'failed'> {
  if (memoryOnly) return 'none';
  let v: unknown;
  try {
    v = await idbGet<unknown>(KEY);
  } catch {
    blocked = 'load';
    return 'failed';
  }
  if (!v) return 'none';
  try {
    current = normalize(v, maskDefault);
  } catch {
    blocked = 'load';
    return 'failed';
  }
  unifyMask();
  knownSavedAt = current.savedAt;
  dirty = false;
  return 'loaded';
}

/** 저장을 예약하지 않고 상태만 놓음(시작할 때) */
export function setInitial(next: AppState): void {
  current = next;
}

export function replaceState(next: AppState): void {
  current = next;
  scheduleSave();
}

/**
 * 학번·이름 가림을 설정의 스위치 하나로 맞춤. 예전 저장본·불러온 파일에서 작업 가운데 하나라도 가림이 켜져 있었거나
 * 설정이 켜져 있으면 켜짐(가림이 저절로 꺼지는 일이 없게), 그 값을 모든 작업에 씀
 */
export function unifyMask(): void {
  const on = settings().maskDefault || current.works.subj.mask || current.works.club.mask;
  if (on !== settings().maskDefault) saveSettings({ maskDefault: on });
  current.works.subj.mask = on;
  current.works.club.mask = on;
}

/** 설정의 가림 스위치를 바꿈: 설정과 모든 작업의 가림을 함께 바꾸고 저장 */
export function setMaskAll(on: boolean): void {
  saveSettings({ maskDefault: on });
  current.works.subj.mask = on;
  current.works.club.mask = on;
  // 작업이 없으면 저장할 것이 없음(설정은 따로 저장됨)
  if (hasAnyWork()) scheduleSave();
}

/**
 * 이 브라우저의 작업 모두 지우기. 브라우저 저장소에서 먼저 지우고, 성공했을 때만 화면의 작업을 비움.
 * 지우지 못하면 작업은 그대로 두고 거부(reject)함: 부른 쪽이 안내하고 다시 누르게 함
 */
export async function clearAll(maskDefault = true): Promise<void> {
  // 지우는 동안 예약된 저장이 끼어들어 지운 것을 되살리지 않게 멈춤
  if (timer) clearTimeout(timer);
  timer = null;
  if (!memoryOnly) {
    try {
      // 앞선 저장이 실패했어도 지우기는 시도함
      await pending.catch(() => undefined).then(() => idbDel(KEY));
    } catch (e) {
      if (dirty) scheduleSave();
      throw e;
    }
  }
  current = emptyState(maskDefault);
  blocked = null;
  knownSavedAt = null;
  dirty = false;
  savedListeners.forEach((f) => f(null));
}

/** 초안이 하나라도 있는지(탭을 주면 그 탭만, 없으면 두 탭 모두) */
export function hasDrafts(t?: Tab): boolean {
  const tabs: Tab[] = t ? [t] : ['subj', 'club'];
  return tabs.some((x) => Object.values(current.works[x].students).some((s) => s.draft.trim()));
}

/** 설문을 올렸는지(탭별) */
export const hasSurvey = (t: Tab = current.tab): boolean => !!current.works[t].survey;

/* ───── JSON 내려받기·올리기 ───── */

/** 작업 파일 글자. 키는 상태에 없으므로 들어가지 않음 */
export function exportJson(): string {
  return JSON.stringify({ ...current, exportedAt: new Date().toISOString() }, null, 2);
}

export class FormatError extends Error {}

/** 작업 파일을 읽어 상태로 바꿈. 형식 검사를 통과한 뒤에만 바꾸고, 다르면 FormatError(지금 작업은 그대로) */
export function importJson(text: string, maskDefault = true): void {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    throw new FormatError('JSON 아님');
  }
  current = normalize(v, maskDefault);
  unifyMask();
  // 사용자가 고른 파일로 바꾸는 것이므로 멈춘 저장을 풀고 덮어씀
  unblockSave();
  scheduleSave();
}

const SCREENS: ScreenId[] = [
  'start', 'subject', 'questions', 'formMake', 'upload', 'cup', 'pairs', 'toneCheck', 'work', 'export', 'settings',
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
    out.push({
      id: f.id,
      template: JSON.parse(JSON.stringify(f.template)),
      createdAt: typeof f.createdAt === 'string' ? f.createdAt : '',
      ...(made ? { made } : {}),
    });
  }
  return out;
}

function normalize(v: unknown, maskDefault: boolean): AppState {
  const o = v as Partial<AppState> | null;
  if (!o || typeof o !== 'object' || o.app !== FORMAT) throw new FormatError('세특 작업실 파일 아님');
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
