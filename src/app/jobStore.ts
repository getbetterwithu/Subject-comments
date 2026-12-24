/**
 * 작업 하나하나의 저장본과 목록. 화면은 jobs.ts를 쓰고, 이 파일은 store.ts와 jobs.ts만 부름.
 *
 * 저장소(IndexedDB kv)의 열쇠
 * - job:<id>  작업 하나의 AppState
 * - meta:<id> 목록에 보일 정보. job과 늘 한 번에 저장해 둘이 어긋나지 않음
 * - state     작업이 하나뿐이던 때의 저장본. 옮긴 뒤에도 지우지 않고, 다시 쓰지도 않음
 * - jobs-moved 옮겼다는 표시(두 번 옮기지 않게)
 */
import type { AppState, FormJob, ScreenId } from '../types';
import type { DetectedSurvey } from '../survey/types';
import { idbTx } from './storage';
import { activeFormJob, lockReason, stepState, WRITE_STEPS, FORM_STEPS } from './steps.logic';
import { matchSurveyTemplate } from './screens/upload.logic';
import { formScreen } from './screens/units.logic';
import { subjectName } from '../forms/templates';

export type JobStage = 'form' | 'waiting' | 'order' | 'tone' | 'write' | 'done';
export interface JobMeta {
  id: string;
  name: string;
  autoName: boolean;
  /**
   * 자동 이름에 과목을 붙이는 작업인지(작업군48). 새 작업만 참.
   * 예전 저장본에는 없으므로 이미 저장된 작업의 이름은 그대로 둠
   */
  autoSubject?: boolean;
  kind: 'real' | 'demo';
  /** 과목 이름, 모르면 '' */
  subject: string;
  stage: JobStage;
  /** 이어 하기를 누르면 열 화면 */
  screen: ScreenId;
  formId: string | null;
  /** 학생에게 보낼 주소 */
  formUrl: string | null;
  students: number;
  drafted: number;
  createdAt: string;
  updatedAt: string;
  /** 차수. 1부터. 앞 차수를 지워도 바뀌지 않음 */
  version: number;
  /** 같은 응답(또는 같은 설문)에서 나온 차수끼리 같음. 1차의 id */
  groupId: string;
  /** 「1학년 3반」 · 「2개 반」. 모르면 '' */
  classLabel: string;
}

/** 저장소에 두는 목록 한 줄: 화면에 줄 정보 + 안에서만 쓰는 것 */
export interface StoredMeta extends JobMeta {
  /** 새 작업을 만들 때 고른 과목 */
  seed: string;
  /** 마지막으로 있던 단계 화면(시작·설정 말고) */
  last: ScreenId | null;
  /** 아무것도 하지 않은 작업 */
  blank: boolean;
  /** 저장본의 savedAt. 다른 창이 그사이 저장했는지 볼 때 씀 */
  saved: string;
  removedAt?: string;
}

export const OLD_KEY = 'state';
export const MOVED_KEY = 'jobs-moved';
export const JOB = 'job:';
export const META = 'meta:';
/** 옛 저장본에서 옮긴 응답 작업의 id */
export const OLD_MAIN = 'old-main';
/** 다른 창이 먼저 저장했거나 지운 작업 */
export class NewerError extends Error {}

/* ───── 자료를 보고 정하는 것: 단계·이어 열 화면·이름 ───── */

const isDraft = (d: { draft: string } | undefined): boolean => !!d?.draft.trim();

export function stageOf(s: AppState, last: ScreenId | null): { stage: JobStage; screen: ScreenId } {
  const w = s.works.subj;
  if (!w.survey) {
    const job = activeFormJob(s) ?? s.forms?.[0];
    if (job?.made || last === 'upload') return { stage: 'waiting', screen: 'upload' };
    if (!job) return { stage: 'form', screen: 'subject' };
    return { stage: 'form', screen: last && last !== 'subject' && FORM_STEPS.some((x) => x.id === last) && !lockReason(w, last, 'subj', s) ? last : formScreen(job) };
  }
  const done = (id: ScreenId): boolean => stepState(w, id, s) !== 'todo';
  if (done('work')) return { stage: 'done', screen: last === 'work' ? 'work' : 'export' };
  // 말투를 정하지 않아도 초안을 쓸 수 있으므로, 쓴 글이 있으면 쓰는 단계
  if (Object.values(w.students).some(isDraft)) return { stage: 'write', screen: last === 'export' ? 'export' : 'work' };
  if (!done('upload') || (!done('cup') && last === 'upload')) return { stage: 'order', screen: 'upload' };
  if (!done('cup')) return { stage: 'order', screen: 'cup' };
  if (!done('pairs')) return { stage: 'tone', screen: 'pairs' };
  if (!done('toneCheck')) return { stage: 'tone', screen: last === 'pairs' ? 'pairs' : 'toneCheck' };
  return { stage: 'write', screen: 'work' };
}

const squash = (s: string): string => s.replace(/\s+/g, '');

/** 과목 이름. 설문 제목이 파일 이름에서 왔을 수 있어, 학생 이름·학번이 들어 있으면 쓰지 않음 */
export function subjectOf(s: AppState, seed = ''): string {
  const sv = s.works.subj.survey ?? s.works.club.survey;
  const title = sv?.title.trim() ?? '';
  if (title && sv) {
    const t = squash(title);
    const people = [...sv.detected.students, ...(sv.detected.duplicates ?? []).flatMap((g) => g.candidates)];
    const hit = people.some((p) => [p.name, p.studentId].some((x) => squash(x).length >= 2 && t.includes(squash(x))));
    if (!hit) return title.slice(0, 30);
  }
  return ((activeFormJob(s) ?? s.forms?.[0])?.template.subject.trim() || seed.trim()).slice(0, 30);
}

/** 학번 한 개에서 학년·반. 다섯 자리(10305 → 1학년 3반)나 네 자리(1305 → 1학년 3반)만 봄 */
function gradeClass(id: string): string | null {
  const m = /^([1-6])(\d{2})(\d{2})$/.exec(id) ?? /^([1-3])(\d)(\d{2})$/.exec(id);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 30 || Number(m[3]) < 1 || Number(m[3]) > 60) return null;
  return `${m[1]}-${Number(m[2])}`;
}

/** 「1학년 3반」 · 「1학년」 · 「2개 반」. 모르면 '' */
export function classOf(rows: readonly (readonly string[])[], d: DetectedSurvey): string {
  const at = (role: string): number | undefined => d.columns.find((c) => c.role === role)?.col;
  const cls = at('class');
  const grade = at('grade');
  const num = (v: string | undefined): string => String(Number(/\d+/.exec(v ?? '')?.[0] ?? 0) || '');
  const counts = new Map<string, number>();
  for (const s of d.students) {
    const c = cls === undefined ? '' : num(rows[s.row]?.[cls]);
    const key = c ? `${grade === undefined ? '' : num(rows[s.row]?.[grade])}-${c}` : gradeClass(s.studentId.trim());
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  // 학번을 잘못 쓴 한두 명 때문에 반이 늘어나지 않게
  const keys = [...counts].filter(([, n]) => total < 10 || (n >= 2 && n / total >= 0.05)).map(([k]) => k.split('-') as [string, string]);
  if (!keys.length) return '';
  const grades = new Set(keys.map(([g]) => g));
  const g = grades.size === 1 && keys[0]![0] ? `${keys[0]![0]}학년` : '';
  if (keys.length === 1) return `${g ? `${g} ` : ''}${keys[0]![1]}반`;
  return g || `${keys.length}개 반`;
}

/** 「국어 · 12월 21일 · 1차」. 해가 바뀌면 「국어 · 2026년 12월 21일 · 1차」. 과목을 모르면 「12월 21일 · 1차」. 체험은 「체험 · 한문」 */
export function autoNameOf(createdAt: string, version: number, now = new Date(), kind: JobMeta['kind'] = 'real', subject = ''): string {
  const name = subjectName(subject.trim());
  if (kind === 'demo') return name ? `체험 · ${name}` : '체험 작업';
  const d = new Date(createdAt);
  const day = `${d.getMonth() + 1}월 ${d.getDate()}일`;
  const stamp = `${d.getFullYear() === now.getFullYear() ? '' : `${d.getFullYear()}년 `}${day} · ${version}차`;
  return name ? `${name} · ${stamp}` : stamp;
}

export const isStep = (id: ScreenId): boolean => [...FORM_STEPS, ...WRITE_STEPS].some((x) => x.id === id);

export interface MetaInput {
  id: string;
  kind: JobMeta['kind'];
  seed: string;
  state: AppState;
  blank: boolean;
  at: string;
  /** 이 창에서 마지막으로 본 단계 */
  last?: ScreenId | null;
  /** 새로 만드는 차수일 때만 */
  version?: number;
  groupId?: string;
  /** 새로 만드는 작업만 참(자동 이름에 과목을 붙임). 예전 저장본을 옮길 때는 주지 않음 */
  autoSubject?: boolean;
}

export function makeMeta(x: MetaInput, prev?: StoredMeta): StoredMeta {
  const { state: s } = x;
  const last = isStep(s.screen) ? s.screen : (x.last ?? prev?.last ?? null);
  const autoName = prev?.autoName ?? true;
  // 예전 저장본에는 표시가 없어 과목 없는 이름을 그대로 씀
  const autoSubject = prev ? prev.autoSubject === true : x.autoSubject === true;
  const createdAt = prev?.createdAt ?? x.at;
  const version = prev?.version ?? x.version ?? 1;
  const form = activeFormJob(s) ?? s.forms?.[0];
  const sv = s.works.subj.survey ?? s.works.club.survey;
  const rows = s.works.subj.survey?.detected.students ?? [];
  const subj = subjectOf(s, x.seed);
  const nameSubject = x.kind === 'demo' || autoSubject ? subj : '';
  return {
    id: x.id,
    name: autoName ? autoNameOf(createdAt, version, undefined, x.kind, nameSubject) : prev!.name,
    autoName,
    autoSubject,
    kind: x.kind,
    subject: subj,
    ...stageOf(s, last),
    formId: form?.id ?? null,
    formUrl: form?.made?.shareUrl ?? null,
    students: rows.length,
    drafted: rows.filter((r) => isDraft(s.works.subj.students[String(r.row)])).length,
    createdAt,
    updatedAt: x.at,
    version,
    groupId: prev?.groupId ?? x.groupId ?? x.id,
    classLabel: sv ? classOf(sv.table.rows, sv.detected) : '',
    seed: x.seed,
    last,
    blank: x.blank,
    saved: x.at,
    ...(prev?.removedAt ? { removedAt: prev.removedAt } : {}),
  };
}

/* ───── 읽기·쓰기 ───── */

export const readMetas = (): Promise<StoredMeta[]> => idbTx('readonly', (k) => k.all<StoredMeta>(META));
export const readJob = (id: string): Promise<unknown> => idbTx('readonly', (k) => k.get(JOB + id));

/**
 * 작업 하나를 목록 정보와 함께 저장. 보고 쓰는 일을 한 번에 묶어, 두 창이 같은 때 저장해도 하나만 들어감.
 * known: 이 창이 마지막으로 읽거나 쓴 저장본의 시각(처음이면 null)
 */
export function writeJob(x: MetaInput, known: string | null, o: { force?: boolean; renew?: boolean } = {}): Promise<StoredMeta> {
  return idbTx('readwrite', async (k) => {
    const all = await k.all<StoredMeta>(META);
    const prev = all.find((m) => m.id === x.id);
    if (!o.force && (prev?.saved ?? null) !== known) throw new NewerError('newer');
    // renew: 처음부터 다시 하는 체험. 차수만 이어받음
    const meta = o.renew ? makeMeta({ ...x, version: prev?.version, groupId: prev?.groupId }) : makeMeta(x, prev);
    await k.put(JOB + x.id, x.state);
    await k.put(META + x.id, meta);
    return meta;
  });
}

/** 목록 정보만 고침(이름·휴지통). 고친 뒤의 목록 전체를 돌려줌 */
export function patchMeta(id: string, fn: (m: StoredMeta) => void): Promise<StoredMeta[]> {
  return idbTx('readwrite', async (k) => {
    const all = await k.all<StoredMeta>(META);
    const m = all.find((x) => x.id === id);
    if (!m) throw new Error('작업을 찾지 못했습니다.');
    fn(m);
    await k.put(META + id, m);
    return all;
  });
}

/** 아무것도 하지 않은 작업을 목록에서 뺌. 그사이 달라졌으면 그대로 둠 */
export function dropBlank(test: (m: StoredMeta) => boolean): Promise<StoredMeta[]> {
  return idbTx('readwrite', async (k) => {
    const all = await k.all<StoredMeta>(META);
    const out = all.filter((m) => m.blank && m.autoName && m.kind === 'real' && test(m));
    for (const m of out) {
      await k.del(JOB + m.id);
      await k.del(META + m.id);
    }
    return all.filter((m) => !out.includes(m));
  });
}

/* ───── 옛 저장본 옮기기 ───── */

export interface OldParts {
  /** 옛 저장본 전체를 읽은 것 */
  state: AppState;
  empty: () => AppState;
  hasWork: (s: AppState) => boolean;
}

/** 옛 저장본 하나를 작업들로 나눔: 응답이 올라간 작업 하나, 나머지 설문마다 하나 */
export function splitOld({ state: old, empty, hasWork }: OldParts): { id: string; state: AppState }[] {
  const forms = old.forms ?? [];
  const sv = old.works.subj.survey;
  const active = activeFormJob(old);
  // 올린 응답이 어느 설문의 것인지: 지금 고른 설문을 먼저 보고, 문항 제목으로 맞춰 봄
  const order = active ? [active, ...forms.filter((f) => f !== active)] : forms;
  const mine: FormJob | undefined = sv ? order.find((f) => matchSurveyTemplate(sv.detected.questions, [f], f.id, [])) : undefined;
  const out: { id: string; state: AppState }[] = [];
  if (hasWork({ ...old, forms: [] })) {
    out.push({
      id: OLD_MAIN,
      state: { ...old, forms: mine ? [mine] : [], formId: mine?.id ?? null },
    });
  }
  for (const f of forms) {
    if (f === mine) continue;
    const s = empty();
    s.forms = [f];
    s.formId = f.id;
    s.screen = f === active && !sv ? old.screen : f.made ? 'formMake' : formScreen(f);
    s.works.subj.mask = s.works.club.mask = old.works.subj.mask;
    out.push({ id: `old-${f.id}`, state: s });
  }
  return out;
}

/**
 * 옛 저장본을 작업으로 옮김. 옮긴 작업과 「옮겼음」 표시를 한 번에 저장하므로
 * 중간에 실패하면 아무것도 남지 않고, 창 둘이 함께 켜져도 한 번만 옮겨짐.
 * read가 던지면(읽을 수 없는 저장본) 그대로 던짐.
 */
export function moveOld(read: (raw: unknown) => OldParts): Promise<boolean> {
  return idbTx('readwrite', async (k) => {
    if (await k.get(MOVED_KEY)) return false;
    const raw = await k.get(OLD_KEY);
    if (!raw) return false;
    const parts = read(raw);
    const all = await k.all<StoredMeta>(META);
    // 최근에 만진 순서를 지키게 조금씩 어긋난 시각을 줌
    const t0 = Date.parse(parts.state.savedAt ?? '') || Date.now();
    let i = 0;
    for (const j of splitOld(parts)) {
      if (all.some((m) => m.id === j.id)) continue;
      const at = new Date(t0 - i++).toISOString();
      const state: AppState = { ...j.state, savedAt: at };
      // 이름의 날짜는 옛 저장본을 마지막으로 저장한 날
      const meta = makeMeta({ id: j.id, kind: 'real', seed: '', state, blank: false, at });
      await k.put(JOB + j.id, state);
      await k.put(META + j.id, meta);
    }
    await k.put(MOVED_KEY, { at: new Date().toISOString() });
    return true;
  });
}
