/**
 * 임시 작업 목록 모듈(합칠 때 r20-works의 진짜 jobs.ts로 교체됨).
 * 64번·78번 약속(날짜·차수 이름, groupId, classLabel, mySubject, newVersion, DEMO_DRAFT_LIMIT) 준수.
 */
import type { AppState, ScreenId } from '../types';
import { TEMPLATES, templateOf } from '../forms/templates';
import { demoState } from './demo';
import { settings } from './settings';
import { emptyState, replaceState, state } from './store';
import { jobFrom } from './screens/subject.logic';

export type JobStage = 'form' | 'waiting' | 'order' | 'tone' | 'write' | 'done';
export interface JobMeta {
  id: string;
  name: string;
  autoName: boolean;
  kind: 'real' | 'demo';
  subject: string;
  version: number;
  groupId: string;
  classLabel: string;
  stage: JobStage;
  screen: ScreenId;
  formId: string | null;
  formUrl: string | null;
  students: number;
  drafted: number;
  createdAt: string;
  updatedAt: string;
}

export const DEMO_DRAFT_LIMIT = 3;

interface JobEntry {
  meta: JobMeta;
  snapshot: AppState;
  removed: boolean;
}

const entries = new Map<string, JobEntry>();
let activeId: string | null = null;
let rememberedSubject = '';
const listeners = new Set<() => void>();
let seq = 0;

function emit(): void {
  listeners.forEach((fn) => fn());
}

function nowIso(): string {
  return new Date().toISOString();
}

function seoulYmd(isoOrDate: string | Date = new Date()): { year: number; month: number; day: number } {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(safe);
  const num = (t: string): number => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { year: num('year'), month: num('month'), day: num('day') };
}

/** 자동 작업 이름: 같은 해면 「M월 D일 · N차」, 다른 해면 「YYYY년 M월 D일 · N차」 */
export function formatDateVersionName(createdAt: string, version: number, kind: 'real' | 'demo' = 'real'): string {
  const { year, month, day } = seoulYmd(createdAt);
  const curYear = seoulYmd(new Date()).year;
  const datePart = year !== curYear ? `${year}년 ${month}월 ${day}일` : `${month}월 ${day}일`;
  const base = `${datePart} · ${version}차`;
  return kind === 'demo' ? `${base} (체험)` : base;
}

/** 학번(예: 10301)으로 「1학년 3반」 또는 「2개 반」 추론 */
export function detectClassLabel(s: AppState): string {
  const list = s.works.subj.survey?.detected.students ?? [];
  if (!list.length) return '';
  const classes = new Set<string>();
  for (const st of list) {
    const id = st.studentId.trim();
    const m5 = /^([1-3])(0?\d)\d{2}$/.exec(id);
    if (m5) {
      const cls = Number(m5[2]);
      if (cls >= 1 && cls <= 20) classes.add(`${m5[1]}학년 ${cls}반`);
    }
  }
  if (classes.size === 1) return [...classes][0]!;
  if (classes.size > 1) return `${classes.size}개 반`;
  return '';
}

function inferStageAndScreen(s: AppState, fallbackScreen: ScreenId): { stage: JobStage; screen: ScreenId } {
  const w = s.works.subj;
  if (!w.survey) {
    const madeForm = (s.forms ?? []).find((f) => f.id === s.formId && !!f.made) ?? (s.forms ?? []).find((f) => !!f.made);
    if (madeForm) return { stage: 'waiting', screen: fallbackScreen === 'upload' ? 'upload' : 'formMake' };
    return { stage: 'form', screen: fallbackScreen === 'questions' || fallbackScreen === 'formMake' ? fallbackScreen : 'subject' };
  }
  const list = w.survey.detected.students;
  const doneCount = list.filter((st) => {
    const sw = w.students[String(st.row)];
    return !!sw && (sw.seen === true || sw.status === '근거 부족');
  }).length;
  if (list.length > 0 && doneCount === list.length) return { stage: 'done', screen: fallbackScreen === 'export' ? 'export' : 'work' };
  const hasDraft = list.some((st) => !!w.students[String(st.row)]?.draft.trim());
  if (hasDraft || fallbackScreen === 'work' || fallbackScreen === 'export') {
    return { stage: 'write', screen: fallbackScreen === 'export' ? 'export' : 'work' };
  }
  if (w.pairs?.confirmed || w.styleGuide.trim()) return { stage: 'write', screen: 'work' };
  if (w.cup?.order?.length) return { stage: 'tone', screen: 'pairs' };
  return { stage: 'order', screen: 'cup' };
}

function syncEntryFromState(entry: JobEntry, s: AppState): void {
  const w = s.works.subj;
  const form = (s.forms ?? []).find((f) => f.id === s.formId) ?? (s.forms ?? []).find((f) => !!f.made) ?? null;
  const subject = w.survey?.title.trim() || form?.template.subject || entry.meta.subject;
  const students = w.survey?.detected.students.length ?? 0;
  const drafted = w.survey
    ? w.survey.detected.students.filter((st) => !!w.students[String(st.row)]?.draft.trim()).length
    : 0;
  const classLabel = detectClassLabel(s) || entry.meta.classLabel;
  const keepScreen = s.screen !== 'start' && s.screen !== 'settings' ? s.screen : entry.meta.screen;
  const { stage, screen } = inferStageAndScreen(s, keepScreen);
  entry.meta = {
    ...entry.meta,
    subject,
    classLabel,
    name: entry.meta.autoName ? formatDateVersionName(entry.meta.createdAt, entry.meta.version, entry.meta.kind) : entry.meta.name,
    stage,
    screen: s.screen !== 'start' && s.screen !== 'settings' ? s.screen : screen,
    formId: s.formId ?? form?.id ?? null,
    formUrl: form?.made?.shareUrl ?? null,
    students,
    drafted,
    updatedAt: s.savedAt ?? entry.meta.updatedAt,
  };
  entry.snapshot = structuredClone(s);
}

function syncActive(): void {
  if (!activeId) return;
  const cur = entries.get(activeId);
  if (!cur) {
    activeId = null;
    return;
  }
  syncEntryFromState(cur, state());
}

export function mySubject(): string {
  return rememberedSubject;
}

export async function setMySubject(s: string): Promise<void> {
  rememberedSubject = s.trim();
  emit();
}

export function listJobs(): JobMeta[] {
  syncActive();
  return [...entries.values()]
    .filter((e) => !e.removed)
    .sort((a, b) => b.meta.updatedAt.localeCompare(a.meta.updatedAt))
    .map((e) => ({ ...e.meta }));
}

export function currentJob(): JobMeta | null {
  syncActive();
  if (!activeId) return null;
  const cur = entries.get(activeId);
  return cur && !cur.removed ? { ...cur.meta } : null;
}

export async function openJob(id: string): Promise<ScreenId> {
  syncActive();
  const target = entries.get(id);
  if (!target || target.removed) return 'start';
  activeId = id;
  replaceState(structuredClone(target.snapshot));
  target.meta.updatedAt = nowIso();
  emit();
  return target.meta.screen;
}

export async function createJob(o?: { subject?: string }): Promise<JobMeta> {
  syncActive();
  const id = `job-${Date.now().toString(36)}-${++seq}`;
  const ts = nowIso();
  const next = emptyState(settings().maskDefault);
  const subj = o?.subject?.trim() || rememberedSubject || '';
  if (subj && !rememberedSubject) rememberedSubject = subj;
  const tpl = subj ? templateOf(subj) : null;
  if (tpl) {
    const fj = jobFrom(tpl);
    next.forms = [fj];
    next.formId = fj.id;
  }
  const screen: ScreenId = tpl ? 'questions' : 'subject';
  next.screen = screen;
  const meta: JobMeta = {
    id,
    name: formatDateVersionName(ts, 1, 'real'),
    autoName: true,
    kind: 'real',
    subject: subj,
    version: 1,
    groupId: id,
    classLabel: '',
    stage: 'form',
    screen,
    formId: next.formId ?? null,
    formUrl: null,
    students: 0,
    drafted: 0,
    createdAt: ts,
    updatedAt: ts,
  };
  entries.set(id, { meta, snapshot: structuredClone(next), removed: false });
  activeId = id;
  replaceState(next);
  emit();
  return { ...meta };
}

export async function newVersion(id: string): Promise<JobMeta> {
  syncActive();
  const src = entries.get(id);
  if (!src) throw new Error('작업을 찾지 못했습니다.');
  const groupId = src.meta.groupId;
  const maxVer = [...entries.values()]
    .filter((e) => e.meta.groupId === groupId)
    .reduce((m, e) => Math.max(m, e.meta.version), src.meta.version);
  const nextVer = maxVer + 1;
  const newId = `job-${Date.now().toString(36)}-${++seq}`;
  const ts = nowIso();
  const snap = structuredClone(src.snapshot);
  // 응답과 활동 체크, 역량 순서, 정한 말투는 가져오고 초안은 비움
  snap.works.subj.students = Object.fromEntries(
    Object.entries(snap.works.subj.students).map(([row, sw]) => [
      row,
      {
        draft: '',
        status: '대기' as const,
        comps: [],
        picked: [],
        review: null,
        reviewedDraft: '',
        instruction: '',
        instructions: [],
        error: '',
        ...(sw.activityChecks ? { activityChecks: [...sw.activityChecks] } : {}),
        ...(sw.activityOff ? { activityOff: [...sw.activityOff] } : {}),
      },
    ]),
  );
  snap.works.subj.selected = snap.works.subj.survey?.detected.students[0]?.row ?? null;
  snap.screen = 'work';
  snap.savedAt = null;
  const students = snap.works.subj.survey?.detected.students.length ?? 0;
  const meta: JobMeta = {
    id: newId,
    name: formatDateVersionName(ts, nextVer, src.meta.kind),
    autoName: true,
    kind: src.meta.kind,
    subject: src.meta.subject,
    version: nextVer,
    groupId,
    classLabel: detectClassLabel(snap) || src.meta.classLabel,
    stage: 'write',
    screen: 'work',
    formId: src.meta.formId,
    formUrl: src.meta.formUrl,
    students,
    drafted: 0,
    createdAt: ts,
    updatedAt: ts,
  };
  entries.set(newId, { meta, snapshot: structuredClone(snap), removed: false });
  activeId = newId;
  replaceState(snap);
  emit();
  return { ...meta };
}

function makeDemoState(subject: string): AppState {
  const s = demoState();
  if (subject.trim() && s.works.subj.survey) {
    s.works.subj.survey.title = subject.trim();
  }
  s.screen = 'work';
  return s;
}

export async function startDemo(subject: string): Promise<JobMeta> {
  syncActive();
  const subj = subject.trim() || rememberedSubject || '과학';
  const existing = [...entries.values()].find((e) => !e.removed && e.meta.kind === 'demo' && e.meta.subject === subj);
  if (existing) {
    await openJob(existing.meta.id);
    return { ...existing.meta };
  }
  const id = `demo-${Date.now().toString(36)}-${++seq}`;
  const ts = nowIso();
  const snap = makeDemoState(subj);
  const students = snap.works.subj.survey?.detected.students.length ?? 0;
  const meta: JobMeta = {
    id,
    name: formatDateVersionName(ts, 1, 'demo'),
    autoName: true,
    kind: 'demo',
    subject: subj,
    version: 1,
    groupId: id,
    classLabel: detectClassLabel(snap),
    stage: 'write',
    screen: 'work',
    formId: null,
    formUrl: null,
    students,
    drafted: 0,
    createdAt: ts,
    updatedAt: ts,
  };
  entries.set(id, { meta, snapshot: structuredClone(snap), removed: false });
  activeId = id;
  replaceState(snap);
  emit();
  return { ...meta };
}

export async function restartDemo(id: string): Promise<JobMeta> {
  const target = entries.get(id);
  if (!target || target.meta.kind !== 'demo') throw new Error('체험 작업을 찾지 못했습니다.');
  const snap = makeDemoState(target.meta.subject);
  target.removed = false;
  target.snapshot = structuredClone(snap);
  target.meta.drafted = 0;
  target.meta.stage = 'write';
  target.meta.screen = 'work';
  target.meta.updatedAt = nowIso();
  if (activeId === id) replaceState(snap);
  emit();
  return { ...target.meta };
}

export async function renameJob(id: string, name: string): Promise<void> {
  syncActive();
  const target = entries.get(id);
  if (!target) return;
  const trimmed = name.trim();
  if (!trimmed) {
    target.meta.autoName = true;
    target.meta.name = formatDateVersionName(target.meta.createdAt, target.meta.version, target.meta.kind);
  } else {
    target.meta.autoName = false;
    target.meta.name = trimmed;
  }
  target.meta.updatedAt = nowIso();
  emit();
}

export async function removeJob(id: string): Promise<void> {
  syncActive();
  const target = entries.get(id);
  if (!target) return;
  target.removed = true;
  target.meta.updatedAt = nowIso();
  if (activeId === id) {
    activeId = null;
    replaceState(emptyState(settings().maskDefault));
  }
  emit();
}

export function listRemoved(): JobMeta[] {
  return [...entries.values()]
    .filter((e) => e.removed)
    .sort((a, b) => b.meta.updatedAt.localeCompare(a.meta.updatedAt))
    .map((e) => ({ ...e.meta }));
}

export async function restoreJob(id: string): Promise<void> {
  const target = entries.get(id);
  if (!target) return;
  target.removed = false;
  target.meta.updatedAt = nowIso();
  emit();
}

export function onJobs(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function demoSubjects(): string[] {
  return TEMPLATES.map((t) => t.subject);
}

export function isDemo(): boolean {
  return currentJob()?.kind === 'demo';
}

/** 내보내는 파일 이름(확장자 앞까지): 「세특_한문_1학년3반_20261221_1차」 */
export function exportBase(): string {
  const m = currentJob();
  const d = new Date(m?.createdAt ?? Date.now());
  const day = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return ['세특', m?.kind === 'demo' ? '체험' : '', m?.subject || mySubject(), m?.classLabel ?? '', day, `${m?.version ?? 1}차`]
    .map((x) => x.replace(/[\\/:*?"<>|\s]+/g, '')).filter(Boolean).join('_');
}

/** 시험 초기화용(화면 파일에서는 쓰지 않음) */
export function _resetJobsForTest(): void {
  entries.clear();
  activeId = null;
  rememberedSubject = '';
  listeners.clear();
  seq = 0;
}
