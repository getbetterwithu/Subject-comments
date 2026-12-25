/**
 * 작업 목록: 이름 붙은 작업 여러 개를 만들고, 바꿔 열고, 휴지통으로 보냄. 화면은 이 파일만 씀.
 * 저장 모양은 jobStore.ts, 자동 저장과 지금 연 작업은 store.ts.
 */
import type { AppState, FormJob, ScreenId } from '../types';
import { isDemoWork } from './demoLimit';
import { fillDemo, sampleOf } from './demoJob';
import { autoNameOf, dropBlank, patchMeta, readJob, readMetas, writeJob, type JobMeta, type JobStage, type StoredMeta } from './jobStore';
import { settings } from './settings';
import { local } from './safeStorage';
import { untouched } from './screens/subject.logic';
import {
  currentSession, emptyState, emptyStudent, flushCurrent, hasAnyWork, hasWork, jobMetas, liveMeta, newSession, onMetas, openedSession, readSession,
  saveNow, setMetas, switchSession, type Session,
} from './store';
import { SAMPLES } from '../samples';
import { subjectName } from '../forms/templates';

export type { JobMeta, JobStage };
export { DEMO_DRAFT_LIMIT } from './demoLimit';

/** 자동 이름: 새 작업은 과목을 붙이고, 예전 저장본은 과목 없는 이름 그대로(작업군48) */
const autoNameOfMeta = (m: StoredMeta): string => autoNameOf(m.createdAt, m.version, undefined, m.kind, m.kind === 'demo' || m.autoSubject === true ? m.subject : '');
const plain = (m: StoredMeta): JobMeta => ({
  // 해가 바뀌면 이름에 연도가 붙으므로 자동 이름은 보일 때 정함
  id: m.id, name: m.autoName ? autoNameOfMeta(m) : m.name, autoName: m.autoName, kind: m.kind, subject: m.subject, stage: m.stage, screen: m.screen,
  formId: m.formId, formUrl: m.formUrl, students: m.students, drafted: m.drafted, createdAt: m.createdAt, updatedAt: m.updatedAt,
  version: m.version, groupId: m.groupId, classLabel: m.classLabel,
});

/** 저장된 목록에서 지금 연 작업만 저장을 기다리지 않은 최신으로 바꿔 보임 */
const all = (): StoredMeta[] => {
  const live = liveMeta();
  return jobMetas().map((m) => (live && m.id === live.id ? live : m));
};

/** 최근에 만진 순, 휴지통 제외. 같은 응답에서 나온 차수끼리 붙이고 그 안에서는 새 차수가 앞 */
export function listJobs(): JobMeta[] {
  const list = all().filter((m) => !m.removedAt);
  const touched = new Map<string, string>();
  for (const m of list) if ((touched.get(m.groupId) ?? '') < m.updatedAt) touched.set(m.groupId, m.updatedAt);
  return list
    .sort((a, b) => touched.get(b.groupId)!.localeCompare(touched.get(a.groupId)!) || a.groupId.localeCompare(b.groupId) || b.version - a.version)
    .map(plain);
}

/* ───── 내 과목 ───── */

const SUBJECT_KEY = 'seteuk.subject';
/** 처음에 고른 과목, 없으면 '' */
export const mySubject = (): string => local().getItem(SUBJECT_KEY)?.trim() ?? '';
export async function setMySubject(s: string): Promise<void> {
  const v = s.trim();
  if (v) local().setItem(SUBJECT_KEY, v);
  else local().removeItem(SUBJECT_KEY);
  setMetas(jobMetas());
}

/** 내보내는 파일 이름(확장자 앞까지): 「세특_한문_1학년3반_20261221_1차」 */
export function exportBase(): string {
  const m = liveMeta();
  const d = new Date(m?.createdAt ?? Date.now());
  const day = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return ['세특', m?.kind === 'demo' ? '체험' : '', subjectName(m?.subject || mySubject()), m?.classLabel ?? '', day, `${m?.version ?? 1}차`]
    .map((x) => x.replace(/[\\/:*?"<>|\s]+/g, '')).filter(Boolean).join('_');
}

/** 휴지통. 최근에 버린 순 */
export function listRemoved(): JobMeta[] {
  return all().filter((m) => !!m.removedAt).sort((a, b) => b.removedAt!.localeCompare(a.removedAt!)).map(plain);
}

export function currentJob(): JobMeta | null {
  const m = liveMeta();
  return m && !m.removedAt ? plain(m) : null;
}

/** 지금 연 작업이 체험인지 */
export const isDemo = (): boolean => currentSession().kind === 'demo' || isDemoWork(currentSession().state.works.subj);

/**
 * 체험 세션을 대기열(inLine) 안에서 저장(leave)을 기다린 뒤 닫고 빈 실제 작업으로 돌림(체험 기록은 보존).
 * kind === 'demo'인 세션만 닫으며, 복원할 실제 작업과 조건(shouldRestore)이 맞으면 그 작업으로 돌림.
 */
export function closeDemoSession(o?: {
  restoreId?: string;
  shouldRestore?: (empty: Session) => boolean;
  /** 비동기 전환 직전 화면 id를 이어 받아 'start'로 튀지 않게 함 */
  keepScreen?: () => ScreenId | null;
}): Promise<Session | null> {
  return inLine(async () => {
    if (currentSession().kind !== 'demo') return null;
    await leave();
    if (currentSession().kind !== 'demo') return null;
    const nextState = emptyState(settings().maskDefault);
    const keep = o?.keepScreen?.();
    if (keep) nextState.screen = keep;
    const empty = newSession(nextState);
    switchSession(empty);
    const restoreId = o?.restoreId;
    if (restoreId && (!o.shouldRestore || o.shouldRestore(empty))) {
      await reloadJobs();
      const exists = jobMetas().some((x) => !x.removedAt && x.kind === 'real' && x.id === restoreId);
      if (exists && (!o.shouldRestore || o.shouldRestore(empty))) await open(restoreId);
    }
    return currentSession();
  });
}

/** 표본이 들어 있는 과목 */
export const demoSubjects = (): string[] => SAMPLES.map((s) => s.subject);

/** 작업을 바꾸고 만들고 버리는 일은 한 번에 하나씩(단추를 잇달아 눌러도 섞이지 않게) */
let line: Promise<unknown> = Promise.resolve();
function inLine<T>(fn: () => Promise<T>): Promise<T> {
  const p = line.then(fn, fn);
  line = p.catch(() => undefined);
  return p;
}

/** 다른 창에서 바뀐 목록을 다시 읽음 */
export async function reloadJobs(): Promise<void> {
  try {
    setMetas(await readMetas());
  } catch {
    /* 읽지 못하면 보이던 목록 그대로 */
  }
}

let watching = false;
export function onJobs(fn: () => void): () => void {
  if (!watching && typeof window !== 'undefined') {
    watching = true;
    window.addEventListener('focus', () => void reloadJobs());
  }
  return onMetas(fn);
}

/** 지금 작업을 저장하고 떠날 준비. 저장하지 못하면 바꾸지 않음(다른 창이 더 새로 저장해 멈춘 작업은 그 창의 것이 남으므로 떠나도 됨) */
async function leave(): Promise<void> {
  const s = currentSession();
  if (s.blocked) {
    await saveNow();
    return;
  }
  if (!(await flushCurrent()) && !s.blocked) throw new Error('지금 작업을 저장하지 못해 다른 작업으로 바꾸지 않았습니다. 잠시 뒤 다시 눌러 주세요.');
  // 만들기만 하고 아무것도 하지 않은 작업은 목록에 쌓지 않음
  if (s.kind === 'real' && !hasAnyWork()) await dropBlank((m) => m.id === s.id && m.saved === s.known).then(setMetas, () => undefined);
}

/** 작업의 가림을 설정과 맞춤(설정의 스위치 하나가 모든 작업에 걸림) */
function matchMask(s: Session): void {
  const on = settings().maskDefault;
  const { subj, club } = s.state.works;
  if (subj.mask === on && club.mask === on) return;
  subj.mask = club.mask = on;
  s.dirty = true;
}

function metaOf(id: string): StoredMeta {
  const m = jobMetas().find((x) => x.id === id);
  if (!m) throw new Error('작업을 찾지 못했습니다. 화면을 새로 고쳐 주세요.');
  if (m.removedAt) throw new Error('휴지통에 있는 작업입니다. 되돌린 뒤 열어 주세요.');
  return m;
}

async function open(id: string): Promise<ScreenId> {
  if (currentSession().id === id && !currentSession().blocked) {
    const m = liveMeta();
    if (m && !m.removedAt) {
      currentSession().state.screen = m.screen;
      return m.screen;
    }
  }
  await leave();
  await reloadJobs();
  const m = metaOf(id);
  // 이 창에서 연 적이 있고 그 뒤로 다른 창이 저장하지 않았으면 그대로 이어 씀: 뒤에서 도는 AI 쓰기가 이 작업에 계속 붙음
  const kept = openedSession(id);
  const s = kept && !kept.blocked && kept.known === m.saved ? kept : await readSession(m, settings().maskDefault);
  matchMask(s);
  switchSession(s);
  if (s.dirty) void saveNow();
  const screen = liveMeta(s)?.screen ?? m.screen;
  s.state.screen = screen;
  return screen;
}

/** 앞 작업을 저장한 뒤 바꿔 열고, 열 화면을 돌려줌 */
export const openJob = (id: string): Promise<ScreenId> => inLine(() => open(id));

/** 새 작업을 저장하고 엶 */
async function start(s: Session, o: { force?: boolean; renew?: boolean; version?: number; groupId?: string } = {}): Promise<JobMeta> {
  const at = new Date().toISOString();
  s.state.savedAt = at;
  const snapshot = structuredClone(s.state);
  const meta = await writeJob({ id: s.id, kind: s.kind, seed: s.seed, state: snapshot, blank: s.kind === 'real' && !hasWork(s.state), at, version: o.version, groupId: o.groupId, autoSubject: true }, null, o);
  s.known = at;
  await reloadJobs();
  if (!jobMetas().some((m) => m.id === s.id)) setMetas([...jobMetas(), meta]);
  switchSession(s);
  return plain(meta);
}

/** 빈 작업을 만들어 엶. 과목을 주지 않으면 처음에 고른 과목 */
export function createJob(o: { subject?: string } = {}): Promise<JobMeta> {
  return inLine(async () => {
    await leave();
    const state = emptyState(settings().maskDefault);
    state.screen = 'subject';
    return start(newSession(state, { seed: o.subject?.trim() || mySubject() }));
  });
}

const demoId = (subject: string): string => `demo-${subject}`;

async function freshDemo(subject: string, id: string): Promise<JobMeta> {
  const sample = sampleOf(subject);
  if (!sample) throw new Error('이 과목은 체험 자료가 없습니다.');
  const state = fillDemo(emptyState(settings().maskDefault), sample);
  const was = currentSession();
  if (was.id !== id) await leave();
  const s = newSession(state, { id, kind: 'demo', seed: subject });
  const meta = await start(s, { force: true, renew: true });
  return meta;
}

/** 체험 작업(과목마다 하나, 있으면 그것을 엶) */
export function startDemo(subject: string): Promise<JobMeta> {
  return inLine(async () => {
    await reloadJobs();
    const id = demoId(subject);
    const m = jobMetas().find((x) => x.id === id);
    if (!m || m.removedAt) return freshDemo(subject, id);
    await open(id);
    return plain(liveMeta()!);
  });
}

/** 체험 처음부터 */
export function restartDemo(id: string): Promise<JobMeta> {
  return inLine(async () => {
    const m = metaOf(id);
    if (m.kind !== 'demo') throw new Error('체험 작업만 처음부터 다시 할 수 있습니다.');
    return freshDemo(m.subject, id);
  });
}

/**
 * 같은 응답으로 다시 쓰는 새 차수를 만들어 엶. 응답·활동 체크·역량 순서·정한 말투는 가져오고 초안은 비움.
 * 앞 차수는 그대로 남음
 */
export function newVersion(id: string): Promise<JobMeta> {
  return inLine(async () => {
    await leave();
    await reloadJobs();
    const m = metaOf(id);
    const kept = openedSession(id);
    const from = kept && !kept.blocked && kept.known === m.saved ? kept.state : (await readSession(m, settings().maskDefault)).state;
    const state = structuredClone(from);
    const w = state.works.subj;
    w.students = Object.fromEntries(
      Object.entries(w.students).flatMap(([row, st]) => {
        const { activityChecks, activityOff } = st;
        if (!activityChecks && !activityOff) return [];
        return [[row, { ...emptyStudent(), ...(activityChecks ? { activityChecks } : {}), ...(activityOff ? { activityOff } : {}) }]];
      }),
    );
    w.selected = null;
    state.works.club = emptyState(settings().maskDefault).works.club;
    const s = newSession(state, { kind: m.kind, seed: m.seed });
    // 휴지통에 있는 차수의 번호도 다시 쓰지 않되 체험 작업은 실제 차수에 세지 않음
    const version = Math.max(0, ...jobMetas().filter((x) => x.kind !== 'demo' && x.groupId === m.groupId).map((x) => x.version)) + 1;
    matchMask(s);
    await start(s, { version, groupId: m.groupId });
    state.screen = liveMeta(s)!.screen;
    return plain(liveMeta(s)!);
  });
}

/** 빈 이름이면 자동 이름으로 */
export function renameJob(id: string, name: string): Promise<void> {
  return inLine(async () => {
    const want = name.replace(/\s+/g, ' ').trim().slice(0, 60);
    setMetas(await patchMeta(id, (m) => {
      m.autoName = !want;
      m.name = want || autoNameOf(m.createdAt, m.version, undefined, m.kind, m.kind === 'demo' || m.autoSubject === true ? m.subject : '');
    }));
  });
}

/** 휴지통으로. 지금 연 작업이면 저장한 뒤 아무 작업도 열지 않은 상태가 됨 */
export function removeJob(id: string): Promise<void> {
  return inLine(async () => {
    const cur = currentSession();
    const mine = cur.id === id;
    if (mine) {
      if (!cur.blocked && !(await flushCurrent()) && !cur.blocked) {
        throw new Error('지금 작업을 저장하지 못해 휴지통으로 옮기지 않았습니다. 잠시 뒤 다시 눌러 주세요.');
      }
    } else if (openedSession(id)) {
      await saveNow();
    }
    setMetas(await patchMeta(id, (m) => void (m.removedAt = new Date().toISOString())));
    if (mine) switchSession(newSession(emptyState(settings().maskDefault)));
  });
}

export function restoreJob(id: string): Promise<void> {
  return inLine(async () => {
    setMetas(await patchMeta(id, (m) => void delete m.removedAt));
  });
}

function stateOfMeta(id: string): Promise<AppState | null> {
  const opened = openedSession(id);
  if (opened) return Promise.resolve(opened.state);
  return readJob(id).then((raw) => (raw && typeof raw === 'object' ? (raw as AppState) : null), () => null);
}

/**
 * 다른 작업에 저장된 설문 목록을 읽기 전용으로 모음(현재 연 작업은 제외).
 * 응답 파일을 새 작업에서 올려도 설문을 만들 때 고른 활동과 문항 종류를 찾게 함.
 * 이미 만든(배포된) 설문을 먼저, 각 묶음 안에서는 최근 수정 순.
 */
export async function readSavedForms(): Promise<FormJob[]> {
  const curId = currentSession().id;
  const targets = listJobs().filter((m) => m.kind === 'real' && m.formId !== null && m.id !== curId);
  const made: FormJob[] = [];
  const draft: FormJob[] = [];
  for (const m of targets) {
    const s = await stateOfMeta(m.id);
    for (const f of s?.forms ?? []) {
      if (f.made) made.push(f);
      else draft.push(f);
    }
  }
  return [...made, ...draft];
}

/** 아직 아무것도 손대지 않은 빈 설문 작업인지 */
function isUntouchedFormState(s: AppState): boolean {
  if (hasWork({ ...s, forms: [] })) return false;
  const forms = s.forms ?? [];
  if (forms.length === 0) return true;
  if (forms.length > 1) return false;
  const f = forms[0]!;
  if (f.made) return false;
  if (f.units?.picked.length || f.units?.used?.source.length) return false;
  return untouched(f);
}

/** 같은 과목의 아직 손대지 않은 「설문 작성 중」 작업이 있으면 그 id를 돌려줌(새 설문 작업 쌓임 방지) */
export async function findReusableFormJob(subject: string): Promise<string | null> {
  const want = subject.trim();
  const candidates = listJobs().filter(
    (m) => m.kind === 'real' && m.stage === 'form' && !m.formUrl && m.students === 0 && (!want || m.subject.trim() === want),
  );
  for (const m of candidates) {
    const s = await stateOfMeta(m.id);
    if (s && isUntouchedFormState(s)) return m.id;
  }
  return null;
}
