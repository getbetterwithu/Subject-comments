/** 작업 상태 한 객체, 자동 저장, JSON 내려받기·올리기. 사용법은 docs/UI.md */
import type { AppState, Tab, Work, StudentWork, ScreenId } from '../types';
import { idbGet, idbSet, idbDel } from './storage';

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
    savedAt: null,
  };
}

export function emptyStudent(): StudentWork {
  return { draft: '', status: '대기', comps: [], picked: [], review: null, reviewedDraft: '', instruction: '', error: '' };
}

let current: AppState = emptyState();
/** 켜면 IndexedDB에 저장하지 않음(#demo, 시험) */
let memoryOnly = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let pending: Promise<void> = Promise.resolve();
const savedListeners = new Set<(at: string | null) => void>();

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

function scheduleSave(): void {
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
  const at = new Date().toISOString();
  current.savedAt = at;
  if (memoryOnly) {
    savedListeners.forEach((f) => f(at));
    return Promise.resolve();
  }
  const snapshot = JSON.parse(JSON.stringify(current)) as AppState;
  pending = pending
    .then(() => idbSet(KEY, snapshot))
    .then(
      () => savedListeners.forEach((f) => f(at)),
      () => savedListeners.forEach((f) => f(null)),
    );
  return pending;
}

/** 저장될 때마다 불림(마지막 저장 시각 표시용). null이면 저장 실패 */
export function onSaved(fn: (at: string | null) => void): void {
  savedListeners.add(fn);
}

/** 이 브라우저에 남은 작업 불러오기. 있었으면 true */
export async function loadSaved(maskDefault = true): Promise<boolean> {
  if (memoryOnly) return false;
  try {
    const v = await idbGet<unknown>(KEY);
    if (!v) return false;
    current = normalize(v, maskDefault);
    return true;
  } catch {
    return false;
  }
}

export function replaceState(next: AppState): void {
  current = next;
  scheduleSave();
}

/** 이 브라우저의 작업 모두 지우기 */
export async function clearAll(maskDefault = true): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  current = emptyState(maskDefault);
  if (!memoryOnly) await pending.then(() => idbDel(KEY));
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
  scheduleSave();
}

const SCREENS: ScreenId[] = ['start', 'upload', 'cup', 'tone', 'expr', 'work', 'export', 'settings'];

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
      cup: src.cup ?? null,
      tone:
        src.tone && Array.isArray(src.tone.samples) && src.tone.samples.every((x) => typeof x === 'string')
          ? { samples: src.tone.samples.length ? src.tone.samples : [''], used: src.tone.used === true }
          : e.tone,
      expr: src.expr ?? null,
      styleGuide: typeof src.styleGuide === 'string' ? src.styleGuide : '',
      students: fixStudents(src.students),
      selected: typeof src.selected === 'number' ? src.selected : null,
    };
  };
  const works = (o.works ?? {}) as Partial<Record<Tab, unknown>>;
  return {
    app: FORMAT,
    version: FORMAT_VERSION,
    tab: o.tab === 'club' ? 'club' : 'subj',
    screen: SCREENS.includes(o.screen as ScreenId) ? (o.screen as ScreenId) : base.screen,
    works: { subj: fix(works.subj), club: fix(works.club) },
    savedAt: typeof o.savedAt === 'string' ? o.savedAt : null,
  };
}

function fixStudents(v: unknown): Record<string, StudentWork> {
  const out: Record<string, StudentWork> = {};
  if (!v || typeof v !== 'object') return out;
  for (const [k, raw] of Object.entries(v as Record<string, Partial<StudentWork>>)) {
    if (!raw || typeof raw !== 'object') continue;
    const e = emptyStudent();
    out[k] = {
      draft: typeof raw.draft === 'string' ? raw.draft : '',
      status: raw.status === '초안' || raw.status === '근거 부족' || raw.status === '오류' ? raw.status : '대기',
      comps: Array.isArray(raw.comps) ? raw.comps : e.comps,
      picked: Array.isArray(raw.picked) ? raw.picked : e.picked,
      review: Array.isArray(raw.review) ? raw.review : null,
      reviewedDraft: typeof raw.reviewedDraft === 'string' ? raw.reviewedDraft : '',
      instruction: typeof raw.instruction === 'string' ? raw.instruction : '',
      error: typeof raw.error === 'string' ? raw.error : '',
    };
  }
  return out;
}
