/** 작업 표(한 명씩 검토)의 순수 계산: 학생별 확인할 곳, 걸러 보기, 순서, 같은 지적 묶음, 한 번에 다시 만들기 */
import type { Work, Tab, StudentWork, ReviewIssue, DraftHistoryEntry, DraftHistoryKind } from '../../types';
import type { StudentResponse } from '../../survey/types';
import type { CheckIssue } from '../../rules/check';
import { findOverlaps, findTemplateRepeats, type Overlap, type TemplateRepeat } from '../../rules/overlap';
import { findClassJudgmentPairRepeats } from '../../rules/judgment';
import {
  ruleCheck, limitBytes, noRoom, runDraft, BATCH_PARALLEL, studentActivities, toggleActivityCheck, fidelityOf, reviewSummary, isLoading, clearRestoreCursor, isUnpolished,
} from '../workLogic';
import { UNPOLISHED_NOTE } from '../../ai/tasks';
import { shouldSkipDraft } from '../../survey/fidelity';
import { student, update } from '../store';

/** 1단계 규칙 지적의 이름 */
export const ISSUE_NAME: Record<CheckIssue['kind'], string> = {
  bytes: '분량 초과',
  ending: '명사형 어미 아님',
  symbol: '특수문자',
  numbering: '문단 번호',
  banned: '쓰면 안 되는 말',
  custom: '쓰면 안 되는 말',
};
export const STAGE_NAME: Record<2 | 3, string> = { 2: '기재요령', 3: '응답에 없는 말' };
/** 2단계 가운데 기재요령 조항이 아닌 작성 기준(문장 길이·보기 문구·되풀이·끝맺음 등, 근거 칸이 「선생님 기준」이거나 빈 것) */
export const STANDARD_NAME = '작성 기준';
/** 기재요령 조항 근거가 아닌 표시(코드·AI가 「선생님 기준」으로 적은 것) */
const OWN_BASIS = '선생님 기준';

/** 2단계 지적이 실제 기재요령 조항에 근거한 것인지(근거 칸에 조항이 적힌 것) */
export function isClauseIssue(r: Pick<ReviewIssue, 'stage' | 'basis'>): boolean {
  const b = (r.basis ?? '').trim();
  return r.stage === 2 && b !== '' && b !== OWN_BASIS;
}

/** 검수 지적의 표시 이름. 264: 2단계를 모두 「기재요령」으로 보이던 것을 조항 근거가 있는 것과 작성 기준으로 나눔 */
export function reviewName(r: Pick<ReviewIssue, 'stage' | 'basis'>): string {
  if (r.stage === 3) return STAGE_NAME[3];
  return isClauseIssue(r) ? STAGE_NAME[2] : STANDARD_NAME;
}
export const OVERLAP_NAME = '겹치는 문장';
export const FRAME_NAME = '비슷한 문장 꼴';

/** 「한 번에 다시 만들기」 때 지적 이름마다 붙이는 지시 */
export const FIX_INSTRUCTION: Record<string, string> = {
  '분량 초과': '분량을 한도 안으로 줄일 것',
  '명사형 어미 아님': '모든 문장을 「~함」「~임」 꼴로 끝낼 것',
  특수문자: '특수문자를 쓰지 말 것',
  '문단 번호': '문단 번호를 붙이지 말 것',
  '쓰면 안 되는 말': '쓰면 안 되는 말을 빼고 쓸 것',
  기재요령: '기재요령에 어긋난 표현을 고칠 것',
  '작성 기준': '문장 길이·보기 문구·되풀이·끝맺음처럼 작성 기준에 걸린 문장을 고칠 것',
  '응답에 없는 말': '응답에 없는 내용은 쓰지 말 것',
  '겹치는 문장': '다른 학생과 같은 문장을 쓰지 말고 이 학생의 응답에 맞게 달리 쓸 것',
  '비슷한 문장 꼴': '다른 학생의 글과 문장의 짜임이 같으니, 내용은 그대로 두고 이 학생의 장면에 맞는 다른 짜임으로 쓸 것. 없는 내용을 더하지 말 것',
};

/** 몇 어절이 이어서 같아야 겹침으로 보나: 학생이 많을수록 길게(흔한 말이 걸리지 않게) */
export function overlapWords(students: number): number {
  return students > 40 ? 6 : students > 15 ? 5 : 4;
}

export interface StudentInfo {
  s: StudentResponse;
  st: StudentWork | undefined;
  /** 대기 · 초안 · 근거 부족 · 오류 · 한도 없음 */
  status: string;
  draft: string;
  bytes: number;
  limit: number;
  over: boolean;
  /** 1단계 규칙 */
  issues: CheckIssue[];
  /** 2·3단계(초안을 고친 뒤 낡았으면 빈 목록). 이미 반영·넘긴 지적도 들어 있음(화면에 흐리게 보임) */
  review: ReviewIssue[];
  /** 2·3단계 가운데 아직 남은 지적(반영·넘김 제외). 확인할 곳 수와 지적 이름은 이것만 셈 */
  openReview: ReviewIssue[];
  /** 다른 학생과 겹치는 구절 */
  overlaps: Overlap[];
  /** 내용은 다르지만 문장의 틀이 여러 학생과 같은 것 */
  frames: TemplateRepeat[];
  /** 지적 이름(겹치지 않게) */
  kinds: string[];
  /** 확인할 곳 수 */
  todo: number;
  /** 현재 초안에 대한 검수가 끝났는지(끝나기 전에는 「통과」로 보이지 않게) */
  reviewDone: boolean;
  thin: boolean;
  seen: boolean;
}

/** 아직 남은 검수 지적인가(상태가 없으면 남은 것으로 봄). 이미 반영됨·넘김은 확인할 곳이 아님 */
export const isOpenReview = (r: ReviewIssue): boolean => !r.status || r.status === 'open';

/** 학생 전체의 검토 정보(설문 순서) */
export function reviewInfo(kind: Tab, w: Work): StudentInfo[] {
  const list = w.survey?.detected.students ?? [];
  const limit = limitBytes(kind, w);
  const room = !noRoom(kind, w);
  const docs = list
    .map((s) => ({ id: String(s.row), text: w.students[String(s.row)]?.draft ?? '' }))
    .filter((d) => d.text.trim());
  const overlaps = docs.length > 1 ? findOverlaps(docs, { minWords: overlapWords(list.length) }) : [];
  const pairFrames: TemplateRepeat[] = docs.length > 1
    ? findClassJudgmentPairRepeats(docs).map((r) => ({
        level: r.level,
        pattern: `「${r.display}」`,
        ids: r.ids,
        reason: r.reason,
      }))
    : [];
  const frames = docs.length > 1 ? [...findTemplateRepeats(docs), ...pairFrames] : [];
  return list.map((s) => {
    const st = w.students[String(s.row)];
    const draft = st?.draft ?? '';
    const res = draft ? ruleCheck(kind, w, draft) : null;
    const issues = res?.issues ?? [];
    const stale = !!st && st.review !== null && st.reviewedDraft !== draft;
    const review = draft && st?.review && !stale ? st.review : [];
    const openReview = review.filter(isOpenReview);
    const mine = draft ? overlaps.filter((o) => o.ids.includes(String(s.row))) : [];
    const myFrames = draft ? frames.filter((f) => f.ids.includes(String(s.row))) : [];
    const kinds: string[] = [];
    const add = (k: string): void => void (kinds.includes(k) || kinds.push(k));
    issues.forEach((i) => add(ISSUE_NAME[i.kind]));
    openReview.forEach((r) => add(reviewName(r)));
    if (mine.length) add(OVERLAP_NAME);
    if (myFrames.length) add(FRAME_NAME);
    const unpolished = isUnpolished(st);
    if (unpolished) add(UNPOLISHED_NOTE);
    // 초안을 만들기 전이라도 응답이 모자라 만들지 않을 학생은 처음부터 「근거 부족」으로 보임
    // (위쪽 「제외: 근거 부족 n명」·걸러 보기·타일·상세 칩이 같은 기준을 씀)
    const saved = st?.status ?? '대기';
    const status = !draft && !room ? '한도 없음' : !draft && saved === '대기' && shouldSkipDraft(fidelityOf(w, s)) ? '근거 부족' : saved;
    const sum = reviewSummary(kind, w, s.row, isLoading(w, s.row));
    const reviewDone = !isLoading(w, s.row) && sum.state !== 'wait';
    const todo = (reviewDone ? sum.items.length : issues.length) + mine.length + myFrames.length + (unpolished ? 1 : 0);
    return {
      s, st, status, draft,
      bytes: res?.bytes ?? 0,
      limit,
      over: !!res && res.bytes > limit,
      issues, review, openReview,
      overlaps: mine,
      frames: myFrames,
      kinds,
      todo,
      reviewDone,
      thin: status === '근거 부족',
      seen: st?.seen === true,
    };
  });
}

export const THIN_LABEL = '답이 모자람';

export type FilterId = 'all' | 'rv' | 'over' | 'thin' | 'unseen';
export const FILTERS: { id: FilterId; label: string; test: (i: StudentInfo) => boolean }[] = [
  { id: 'all', label: '전체', test: () => true },
  { id: 'rv', label: '확인할 학생', test: (i) => i.kinds.some((k) => k !== ISSUE_NAME.bytes) },
  { id: 'over', label: '바이트 초과', test: (i) => i.over },
  { id: 'thin', label: THIN_LABEL, test: (i) => i.thin },
  { id: 'unseen', label: '확인 전', test: (i) => !i.seen },
];

/* ───── 수업 활동 데이터 계약(Work.activities / StudentWork.activityChecks) ───── */

export type WorkWithActivities = Work & { activities?: string[] };
export type StudentWithActivities = StudentWork & { activityChecks?: string[] };

/** 수업 전체 활동 목록(없거나 비었으면 빈 배열) */
export function workActivities(w: Work): string[] {
  const raw = (w as WorkWithActivities).activities;
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of raw) {
    if (typeof x !== 'string') continue;
    const t = x.trim();
    if (t && !seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

/** 학생이 참여한 활동 목록(목록 순서). 「모든 학생 공통」 활동은 이 학생만 끈 것을 빼고 모두 */
export function studentActivityChecks(w: Work, st: StudentWork | undefined): string[] {
  return studentActivities(w, st);
}

/** 학생의 특정 수업 활동 참여 여부를 토글해 저장(공통 활동은 이 학생만 빼거나 되돌림) */
export function toggleStudentActivity(w: Work, row: number, activity: string): string[] {
  if (!workActivities(w).includes(activity)) return [];
  toggleActivityCheck(w, row, activity);
  return studentActivities(w, w.students[String(row)]);
}

export type SortId = 'no' | 'todo';

/** 걸러 보기와 순서를 적용한 학생 목록. group이 있으면 그 지적이 난 학생만 */
export function visible(infos: StudentInfo[], filter: FilterId, sort: SortId, group: string | null): StudentInfo[] {
  const f = FILTERS.find((x) => x.id === filter) ?? FILTERS[0]!;
  const out = infos.filter((i) => f.test(i) && (!group || i.kinds.includes(group)));
  if (sort !== 'todo') return out;
  const weight = (i: StudentInfo): number => i.todo + (i.thin ? 0.5 : 0);
  return out
    .map((i, n) => ({ i, n }))
    .sort((a, b) => weight(b.i) - weight(a.i) || a.n - b.n)
    .map((x) => x.i);
}

/** 여러 학생(2명 이상)에게 난 같은 지적: 많은 순으로 여섯 개까지 */
export function groups(infos: StudentInfo[]): { name: string; rows: number[] }[] {
  const by = new Map<string, number[]>();
  for (const i of infos) for (const k of i.kinds) by.set(k, [...(by.get(k) ?? []), i.s.row]);
  return [...by]
    .map(([name, rows]) => ({ name, rows }))
    .filter((g) => g.rows.length >= 2)
    .sort((a, b) => b.rows.length - a.rows.length)
    .slice(0, 6);
}

/** 다시 만들기를 시작한 뒤: 입력칸의 지시가 지시 목록에 쌓였으면 입력칸을 비움 */
export function clearCommitted(st: StudentWork): void {
  const t = st.instruction.trim();
  if (t && st.instructions[st.instructions.length - 1] === t) st.instruction = '';
}

/* ───── 초안 수정 이력(7-3: 오래된 것 → 최신 저장, 화면에는 최신이 위) ───── */
export const HISTORY_KIND_LABEL: Record<DraftHistoryKind, string> = {
  initial: '처음 초안',
  redo: '다시 만들기',
  auto: '자동 수정',
  manual: '직접 수정',
  restore: '되돌리기',
};

/** 학생 수정 이력 끝에 한 건 추가(바로 앞 항목과 종류·요청·초안이 모두 같으면 중복 추가하지 않음) */
export function appendDraftHistory(st: StudentWork, entry: DraftHistoryEntry): boolean {
  if (!entry.draft.trim()) return false;
  if (!Array.isArray(st.history)) st.history = [];
  const last = st.history[st.history.length - 1];
  if (last && last.kind === entry.kind && last.request === entry.request && last.draft === entry.draft) return false;
  st.history.push(entry);
  return true;
}

export interface RunHistoryBefore {
  beforeDraft: string;
  beforeLen: number;
  hadDraft: boolean;
  request: string;
}

/**
 * 초안 작성·다시 만들기 완료 뒤 수정 이력을 맞춤.
 * workLogic.ts(7-6 자동 수정 순환 등)가 이미 이력을 기록해 두었으면 중복 추가하지 않음.
 */
export function syncHistoryAfterRun(st: StudentWork, before: RunHistoryBefore, now: string = new Date().toISOString()): boolean {
  if (st.status !== '초안' || !!st.error || !st.draft.trim()) return false;
  clearRestoreCursor(st);
  const curLen = st.history?.length ?? 0;
  if (curLen > before.beforeLen && st.history![curLen - 1]!.draft === st.draft) return false;

  let changed = false;
  if (before.hadDraft && before.beforeDraft.trim()) {
    if (!st.history?.length) {
      changed = appendDraftHistory(st, { kind: 'initial', request: '', draft: before.beforeDraft, at: now }) || changed;
    } else if (st.history[st.history.length - 1]!.draft !== before.beforeDraft) {
      changed = appendDraftHistory(st, { kind: 'manual', request: '', draft: before.beforeDraft, at: now }) || changed;
    }
  }

  const req = before.request.trim();
  // 7-6: 이번 실행의 자동 수정 기록(fixLog)이 있으면 처음 초안 → 자동 수정 한 번 한 번을 그대로 쌓음
  const log = st.polishMeta?.fixLog ?? [];
  if (log.length && log[log.length - 1]!.after === st.draft) {
    changed = appendDraftHistory(st, { kind: before.hadDraft ? 'redo' : 'initial', request: req, draft: log[0]!.before, at: now }) || changed;
    for (const step of log) {
      const why = [...new Set((step.changes ?? []).map((c) => c.reason.trim()).filter(Boolean))].join(', ');
      const n = step.changes?.length ?? 0;
      changed = appendDraftHistory(st, { kind: 'auto', request: why || (n ? `자동 수정 ${n}건` : '자동 수정'), draft: step.after, at: now }) || changed;
    }
    return changed;
  }
  const autoApplied = !!st.polishMeta?.applied && !!st.prevDraft?.trim() && st.prevDraft !== before.beforeDraft && st.prevDraft !== st.draft;
  if (autoApplied) {
    changed = appendDraftHistory(st, {
      kind: before.hadDraft ? 'redo' : 'initial',
      request: req,
      draft: st.prevDraft!,
      at: now,
    }) || changed;
    const n = st.polishMeta?.changes.length ?? 0;
    changed = appendDraftHistory(st, {
      kind: 'auto',
      request: n > 0 ? `자동 수정 ${n}건` : '자동 수정',
      draft: st.draft,
      at: now,
    }) || changed;
    return changed;
  }

  if (!before.hadDraft || st.draft !== before.beforeDraft || !!req) {
    changed = appendDraftHistory(st, {
      kind: before.hadDraft ? 'redo' : 'initial',
      request: req,
      draft: st.draft,
      at: now,
    }) || changed;
  }
  return changed;
}

/** 「되돌리기」 뒤 수정 이력에 기록(직접 수정해 둔 초안이 있으면 먼저 보존) */
export function recordRestoreHistory(st: StudentWork, beforeDraft: string, now: string = new Date().toISOString()): boolean {
  if (!st.draft.trim() || st.draft === beforeDraft) return false;
  let changed = false;
  if (beforeDraft.trim()) {
    if (!st.history?.length) {
      changed = appendDraftHistory(st, { kind: 'initial', request: '', draft: beforeDraft, at: now }) || changed;
    } else if (st.history[st.history.length - 1]!.draft !== beforeDraft) {
      changed = appendDraftHistory(st, { kind: 'manual', request: '', draft: beforeDraft, at: now }) || changed;
    }
  }
  return appendDraftHistory(st, { kind: 'restore', request: '', draft: st.draft, at: now }) || changed;
}

/** 화면 표시용 수정 이력(오래된 것 → 최신). 예전 저장본(history 없음)은 prevDraft·draft로 복원 */
export function draftHistoryOf(st: StudentWork | undefined): DraftHistoryEntry[] {
  if (!st) return [];
  if (Array.isArray(st.history) && st.history.length > 0) return st.history;
  if (st.prevDraft?.trim() && st.draft.trim() && st.prevDraft !== st.draft) {
    return [
      { kind: 'initial', request: '', draft: st.prevDraft, at: '' },
      { kind: 'redo', request: st.instructions[st.instructions.length - 1] ?? '', draft: st.draft, at: '' },
    ];
  }
  return [];
}

/* ───── 한 번에 다시 만들기(저장하지 않는 실행 상태) ───── */
export interface Bulk {
  running: boolean;
  done: number;
  total: number;
  /** 시작 시각(ms) */
  since?: number;
}
const bulks = new WeakMap<Work, Bulk>();
export const bulkOf = (w: Work): Bulk => bulks.get(w) ?? { running: false, done: 0, total: 0 };

/** 같은 지적이 난 학생들을 그 지적을 고치라는 지시와 함께 다시 만듦(동시에 3명씩) */
export async function runBulk(kind: Tab, w: Work, rows: number[], name: string, tick: () => void): Promise<void> {
  if (bulkOf(w).running || !rows.length) return;
  const b: Bulk = { running: true, done: 0, total: rows.length, since: Date.now() };
  bulks.set(w, b);
  tick();
  const inst = FIX_INSTRUCTION[name] ?? '';
  let next = 0;
  let stop = false;
  const worker = async (): Promise<void> => {
    while (!stop && next < rows.length) {
      const row = rows[next++]!;
      const st = student(w, row);
      const before = { beforeDraft: st.draft, beforeLen: st.history?.length ?? 0, hadDraft: !!st.draft.trim(), request: inst };
      if (inst) update(() => void (student(w, row).instruction = inst));
      const p = runDraft(kind, w, row);
      update(() => clearCommitted(student(w, row)));
      const ok = await p;
      if (syncHistoryAfterRun(student(w, row), before)) update(() => {});
      if (!ok) stop = true;
      b.done++;
      tick();
    }
  };
  await Promise.all(Array.from({ length: Math.min(BATCH_PARALLEL, rows.length) }, worker));
  b.running = false;
  tick();
}
