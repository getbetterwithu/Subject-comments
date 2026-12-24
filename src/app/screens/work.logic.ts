/** 작업 표(한 명씩 검토)의 순수 계산: 학생별 확인할 곳, 걸러 보기, 순서, 같은 지적 묶음, 한 번에 다시 만들기 */
import type { Work, Tab, StudentWork, ReviewIssue, DraftHistoryEntry, DraftHistoryKind } from '../../types';
import type { StudentResponse } from '../../survey/types';
import type { CheckIssue } from '../../rules/check';
import { findOverlaps, findTemplateRepeats, mergeOverlapsIn, type Overlap, type TemplateRepeat } from '../../rules/overlap';
import { findClassJudgmentPairRepeats } from '../../rules/judgment';
import {
  ruleCheck, limitBytes, noRoom, runDraft, BATCH_PARALLEL, studentActivities, toggleActivityCheck, fidelityOf, reviewSummary, isLoading, clearRestoreCursor, isUnpolished,
  byWeight, type CheckWeight, type TeacherCheck,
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
  /** 48-13: 분량 허용 범위 하한에 못 미침(검수 통과와 따로 「분량 부족」으로 보임) */
  short: boolean;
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
  /** 확인할 곳 가운데 「꼭 고칠 것」 수 */
  must: number;
  /** 현재 초안에 대한 검수가 끝났는지(끝나기 전에는 「통과」로 보이지 않게) */
  reviewDone: boolean;
  thin: boolean;
  seen: boolean;
}

/** 아직 남은 검수 지적인가(상태가 없으면 남은 것으로 봄). 이미 반영됨·넘김은 확인할 곳이 아님 */
export const isOpenReview = (r: ReviewIssue): boolean => !r.status || r.status === 'open';

/**
 * 겹침으로 세지 않을 정해진 문구: 선생님이 정한 수업 활동 이름, 설문 문항 글, 고르기 문항의 보기(학생이 고른 답).
 * 같은 수업을 들은 학생의 초안에 같은 활동 이름이 나오는 것은 고칠 일이 아님
 */
export function fixedPhrases(w: Work): string[] {
  const out = new Set<string>();
  const add = (t: string | undefined): void => {
    const x = (t ?? '').trim();
    if (x) out.add(x);
  };
  workActivities(w).forEach(add);
  (w.commonActivities ?? []).forEach(add);
  const d = w.survey?.detected;
  for (const q of d?.questions ?? []) {
    add(q.title);
    if (!q.choice) continue;
    for (const s of d?.students ?? []) {
      const ans = s.answers[q.no];
      if (!ans) continue;
      add(ans);
      // 여러 개 고른 답은 「, 」로 이어 옴: 보기 하나하나도 넣음
      ans.split(/[,\n]/).forEach(add);
    }
  }
  return [...out];
}

/** 학생 전체의 검토 정보(설문 순서) */
export function reviewInfo(kind: Tab, w: Work): StudentInfo[] {
  const list = w.survey?.detected.students ?? [];
  const limit = limitBytes(kind, w);
  const room = !noRoom(kind, w);
  const docs = list
    .map((s) => ({ id: String(s.row), text: w.students[String(s.row)]?.draft ?? '' }))
    .filter((d) => d.text.trim());
  const overlaps = docs.length > 1 ? findOverlaps(docs, { minWords: overlapWords(list.length), ignore: fixedPhrases(w) }) : [];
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
    // 한 학생 글 안에서 이어지거나 겹친 조각은 한 건으로
    const mine = draft ? mergeOverlapsIn(draft, overlaps.filter((o) => o.ids.includes(String(s.row)))) : [];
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
    // 분량(초과·부족)은 안내로만 보이고 「확인할 곳」 숫자에 넣지 않음(접수52)
    const todo = (reviewDone ? sum.items.length : issues.filter((x) => x.kind !== 'bytes').length) + mine.length + myFrames.length + (unpolished ? 1 : 0);
    const must = reviewDone ? sum.items.filter((x) => x.weight === 'must').length : issues.filter((x) => x.kind === 'banned' || x.kind === 'custom').length;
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
      must,
      reviewDone,
      // 48-13: 분량 하한에 못 미친 글. 「확인할 곳」 숫자·걸러 보기에는 넣지 않고 따로 보임
      short: reviewDone && !!sum.short,
      thin: status === '근거 부족',
      seen: st?.seen === true,
    };
  });
}

export const THIN_LABEL = '답이 모자람';

/**
 * 작업 표의 학생 수를 한 기준으로 셈(서로 겹치지 않아 더하면 전체 학생 수).
 * 종합의견 초안 단계(homeroom/screens/drafts.ts doneNotice)처럼 완료·실패·근거 부족·아직 없음을 따로 셈.
 * - done: 초안 글이 있음(다시 만들기에서 근거 부족이 나와도 앞 글이 남으면 완료)
 * - thin: 글이 없고 답이 모자라 쓰지 않음
 * - error: 글이 없고 작성 중 오류
 * - noRoom: 글이 없고 분량 한도가 없어 쓸 수 없음
 * - none: 아직 만들지 않음
 */
export interface DraftCounts { total: number; done: number; thin: number; error: number; noRoom: number; none: number }
export function draftCounts(infos: readonly Pick<StudentInfo, 'draft' | 'thin' | 'status'>[]): DraftCounts {
  const c: DraftCounts = { total: infos.length, done: 0, thin: 0, error: 0, noRoom: 0, none: 0 };
  for (const i of infos) {
    if (i.draft) c.done++;
    else if (i.thin) c.thin++;
    else if (i.status === '오류') c.error++;
    else if (i.status === '한도 없음') c.noRoom++;
    else c.none++;
  }
  return c;
}

/**
 * 초안 만들기 직전 과목·활동 일치 검사. 수업 활동 목록을 맞춘 과목과 지금 설문 제목이 다르면 알릴 말, 같거나 알 수 없으면 ''.
 * (예전 작업 파일처럼 어느 과목으로 맞췄는지 기록이 없으면 검사하지 않음)
 */
export function activityMismatch(w: Work): string {
  const was = w.activitiesFor?.trim() ?? '';
  const now = w.survey?.title.trim() ?? '';
  if (!was || !now || was === now || !w.activities?.length) return '';
  return `수업 활동 목록이 「${was}」 과목 것으로 남아 있습니다. 지금 과목은 「${now}」입니다. 「응답 올리기」에서 활동을 확인하거나, 목록이 맞으면 「지금 목록이 맞습니다」를 눌러 주세요.`;
}

/** 검수 지적 한 건(화면용): 무게와 선생님이 읽을 글 */
export interface WeightedCheck { quote: string; reason: string; weight: CheckWeight }

/**
 * 화면에 내보내는 지적 글에서 내부 말과 기호를 걷어 냄(접수53).
 * 「quote」「reason」 같은 칸 이름, 규칙 id 괄호, 중괄호 묶음을 빼고 공백을 정리.
 * 따옴표는 JSON 꼴(「{"quote": …}」)일 때만 지움. 보통 글의 인용 따옴표·대괄호는 그대로 둠
 */
export function teacherText(s: string): string {
  const jsonish = /\{\s*"?[A-Za-z_]+"?\s*:/.test(s);
  return (jsonish ? s.replace(/[{}]/g, ' ').replace(/"/g, '') : s.replace(/[{}]/g, ' '))
    .replace(/["']?\b(?:quote|reason|message|kind|clause|basis|stage|sentenceNo|id|level|weight)\b["']?\s*[:=]\s*/gi, '')
    .replace(/\((?:[a-z]+(?:[-_][a-z0-9]+)+|not_in_response|exaggerated|rule|ending|symbol|numbering|banned|custom|bytes)\)/gi, '')
    .replace(/\b(?:not_in_response|exaggerated)\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,)」])/g, '$1')
    .trim();
}

/** 학생 한 명의 검수 지적을 모두 무게 순으로: 검수 요약 + 겹치는 구절 + 비슷한 문장 꼴 + 다듬지 못한 글 */
export function weightedChecks(i: Pick<StudentInfo, 'overlaps' | 'frames' | 'st'>, items: readonly TeacherCheck[]): WeightedCheck[] {
  const all: WeightedCheck[] = [
    ...items.map((t) => ({ quote: t.quote, reason: teacherText(t.reason), weight: t.weight ?? ('should' as const) })),
    ...i.overlaps.map((o) => ({ quote: o.phrase, reason: `다른 학생 ${o.ids.length - 1}명의 초안에도 같은 구절이 있습니다`, weight: 'should' as const })),
    ...i.frames.map((f) => ({ quote: '', reason: teacherText(f.reason), weight: 'should' as const })),
    ...(isUnpolished(i.st) ? [{ quote: '', reason: '다듬기를 끝내지 못한 글입니다. 문장을 한 번 읽어 봐 주세요', weight: 'should' as const }] : []),
  ];
  return byWeight(all);
}

/** 검수 칸 맨 위 세 줄(선생님 말): 무엇이 문제인지 · 고쳤는지 · 선생님이 할 일 */
export function reviewLines(checks: readonly WeightedCheck[], autoFixed: number): { problem: string; fixed: string; todo: string } {
  const must = checks.filter((c) => c.weight === 'must').length;
  const should = checks.filter((c) => c.weight === 'should').length;
  const parts = [must ? `꼭 고칠 것 ${must}곳` : '', should ? `보면 좋은 것 ${should}곳` : ''].filter(Boolean);
  return {
    problem: parts.length ? `${parts.join(', ')}이 남아 있습니다.` : '걸린 곳이 없습니다.',
    fixed: autoFixed ? `AI가 걸린 문장 ${autoFixed}곳을 고쳐 다시 썼습니다.` : 'AI가 고쳐 쓴 문장은 없습니다.',
    todo: must
      ? '「꼭 고칠 것」 문장을 학생 답과 맞추어 읽고 고쳐 주세요.'
      : should
        ? '「보면 좋은 것」은 읽어 보고 필요할 때만 고치세요.'
        : '따로 할 일은 없습니다.',
  };
}

export type FilterId = 'all' | 'rv' | 'over' | 'thin' | 'unseen';
export const FILTERS: { id: FilterId; label: string; test: (i: StudentInfo) => boolean }[] = [
  { id: 'all', label: '전체', test: () => true },
  { id: 'rv', label: '확인할 학생', test: (i) => i.kinds.some((k) => k !== ISSUE_NAME.bytes) },
  { id: 'over', label: '바이트 초과', test: (i) => i.over },
  { id: 'thin', label: THIN_LABEL, test: (i) => i.thin },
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

/* ───── 왼쪽 학급별 학생 목록(접수53 2안) ───── */

/** 학생 목록 점 색: 꼭 고칠 것 남음 · 보면 좋은 것 남음 · 없음 · 초안 없음 */
export type DotState = 'must' | 'should' | 'ok' | 'none';
export const DOT_LABEL: Record<DotState, string> = {
  must: '꼭 고칠 것 남음',
  should: '보면 좋은 것 남음',
  ok: '확인할 곳 없음',
  none: '초안 없음',
};

export function dotState(i: StudentInfo): DotState {
  if (!i.draft) return 'none';
  if (i.must > 0) return 'must';
  if (i.todo > 0 || i.status === '오류') return 'should';
  return 'ok';
}

export interface ClassGroup {
  /** 묶음 열쇠(정렬용). 학급 정보가 없으면 '' */
  key: string;
  label: string;
  items: StudentInfo[];
}

const digits = (v: string | undefined): string => String(Number(/\d+/.exec(v ?? '')?.[0] ?? 0) || '');

/**
 * 학급 이름: 응답 파일의 반 칸(있으면 학년 칸도) → 학번(10305·1305 꼴이면 1학년 3반) → 학번 앞자리 → 없음('')
 */
function classKeyOf(w: Work, s: StudentResponse): { key: string; label: string } {
  const cols = w.survey?.detected.columns ?? [];
  const row = w.survey?.table.rows?.[s.row];
  const at = (role: string): number | undefined => cols.find((c) => c.role === role)?.col;
  const clsCol = at('class');
  const gradeCol = at('grade');
  const c = clsCol === undefined ? '' : digits(row?.[clsCol]);
  if (c) {
    const g = gradeCol === undefined ? '' : digits(row?.[gradeCol]);
    return { key: `${g.padStart(2, '0')}-${c.padStart(3, '0')}`, label: g ? `${g}학년 ${c}반` : `${c}반` };
  }
  const id = s.studentId.trim();
  const m = /^([1-6])(\d{2})(\d{2})$/.exec(id) ?? /^([1-6])(\d)(\d{2})$/.exec(id);
  if (m && Number(m[2]) >= 1) {
    const cls = String(Number(m[2]));
    return { key: `0${m[1]}-${cls.padStart(3, '0')}`, label: `${m[1]}학년 ${cls}반` };
  }
  if (/^\d{3,}$/.test(id)) {
    const head = id.slice(0, -2);
    return { key: `~${head.padStart(8, '0')}`, label: `학번 ${head}…` };
  }
  return { key: '', label: '' };
}

/** 학생을 학급별로 묶음. 묶음 안 순서는 받은 순서 그대로, 묶음은 학년·반 순(학급을 모르는 학생은 맨 뒤). 하나도 모르면 한 묶음 */
export function classGroups(w: Work, infos: readonly StudentInfo[]): ClassGroup[] {
  const map = new Map<string, ClassGroup>();
  for (const i of infos) {
    const { key, label } = classKeyOf(w, i.s);
    let g = map.get(key);
    if (!g) map.set(key, (g = { key, label, items: [] }));
    g.items.push(i);
  }
  const list = [...map.values()].sort((a, b) => (a.key === '' ? 1 : b.key === '' ? -1 : a.key.localeCompare(b.key)));
  for (const g of list) if (!g.label) g.label = list.length === 1 ? '전체' : '학급 모름';
  return list;
}
