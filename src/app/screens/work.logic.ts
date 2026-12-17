/** 작업 표(한 명씩 검토)의 순수 계산: 학생별 확인할 곳, 걸러 보기, 순서, 같은 지적 묶음, 한 번에 다시 만들기 */
import type { Work, Tab, StudentWork, ReviewIssue } from '../../types';
import type { StudentResponse } from '../../survey/types';
import type { CheckIssue } from '../../rules/check';
import { findOverlaps, type Overlap } from '../../rules/overlap';
import { ruleCheck, limitBytes, noRoom, runDraft, aiStudents, BATCH_PARALLEL } from '../workLogic';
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
export const OVERLAP_NAME = '겹치는 문장';

/** 「한 번에 다시 만들기」 때 지적 이름마다 붙이는 지시 */
export const FIX_INSTRUCTION: Record<string, string> = {
  '분량 초과': '분량을 한도 안으로 줄일 것',
  '명사형 어미 아님': '모든 문장을 「~함」「~임」 꼴로 끝낼 것',
  특수문자: '특수문자를 쓰지 말 것',
  '문단 번호': '문단 번호를 붙이지 말 것',
  '쓰면 안 되는 말': '쓰면 안 되는 말을 빼고 쓸 것',
  기재요령: '기재요령에 어긋난 표현을 고칠 것',
  '응답에 없는 말': '응답에 없는 내용은 쓰지 말 것',
  '겹치는 문장': '다른 학생과 같은 문장을 쓰지 말고 이 학생의 응답에 맞게 달리 쓸 것',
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
  /** 2·3단계(초안을 고친 뒤 낡았으면 빈 목록) */
  review: ReviewIssue[];
  /** 다른 학생과 겹치는 구절 */
  overlaps: Overlap[];
  /** 지적 이름(겹치지 않게) */
  kinds: string[];
  /** 확인할 곳 수 */
  todo: number;
  thin: boolean;
  seen: boolean;
}

/** 학생 전체의 검토 정보(설문 순서) */
export function reviewInfo(kind: Tab, w: Work): StudentInfo[] {
  const list = w.survey?.detected.students ?? [];
  const limit = limitBytes(kind, w);
  const room = !noRoom(kind, w);
  const docs = list
    .map((s) => ({ id: String(s.row), text: w.students[String(s.row)]?.draft ?? '' }))
    .filter((d) => d.text.trim());
  const overlaps = docs.length > 1 ? findOverlaps(docs, { minWords: overlapWords(list.length) }) : [];
  return list.map((s) => {
    const st = w.students[String(s.row)];
    const draft = st?.draft ?? '';
    const res = draft ? ruleCheck(kind, w, draft) : null;
    const issues = res?.issues ?? [];
    const stale = !!st && st.review !== null && st.reviewedDraft !== draft;
    const review = draft && st?.review && !stale ? st.review : [];
    const mine = draft ? overlaps.filter((o) => o.ids.includes(String(s.row))) : [];
    const kinds: string[] = [];
    const add = (k: string): void => void (kinds.includes(k) || kinds.push(k));
    issues.forEach((i) => add(ISSUE_NAME[i.kind]));
    review.forEach((r) => add(STAGE_NAME[r.stage]));
    if (mine.length) add(OVERLAP_NAME);
    const status = !draft && !room ? '한도 없음' : (st?.status ?? '대기');
    return {
      s, st, status, draft,
      bytes: res?.bytes ?? 0,
      limit,
      over: !!res && res.bytes > limit,
      issues, review,
      overlaps: mine,
      kinds,
      todo: issues.length + review.length + mine.length,
      thin: status === '근거 부족',
      seen: st?.seen === true,
    };
  });
}

export type FilterId = 'all' | 'rv' | 'over' | 'thin' | 'unseen';
export const FILTERS: { id: FilterId; label: string; test: (i: StudentInfo) => boolean }[] = [
  { id: 'all', label: '전체', test: () => true },
  { id: 'rv', label: '확인할 곳', test: (i) => i.kinds.some((k) => k !== ISSUE_NAME.bytes) },
  { id: 'over', label: '바이트 초과', test: (i) => i.over },
  { id: 'thin', label: '근거 부족', test: (i) => i.thin },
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

/** 학생이 참여한 활동 목록(수업 전체 활동 목록에 있는 것만 유지) */
export function studentActivityChecks(st: StudentWork | undefined, activities: readonly string[]): string[] {
  const raw = (st as StudentWithActivities | undefined)?.activityChecks;
  if (!Array.isArray(raw) || !activities.length) return [];
  const allow = new Set(activities);
  return [...new Set(raw.filter((x): x is string => typeof x === 'string' && allow.has(x)))];
}

/** 학생의 특정 수업 활동 참여 여부를 토글해 저장 */
export function toggleStudentActivity(w: Work, row: number, activity: string): string[] {
  const allowed = workActivities(w);
  if (!allowed.includes(activity)) return [];
  let next: string[] = [];
  update(() => {
    const st = student(w, row) as StudentWithActivities;
    const cur = studentActivityChecks(st, allowed);
    next = cur.includes(activity) ? cur.filter((x) => x !== activity) : [...cur, activity];
    if (next.length) st.activityChecks = next;
    else delete st.activityChecks;
  });
  return next;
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

/* ───── 한 번에 다시 만들기(저장하지 않는 실행 상태) ───── */
export interface Bulk {
  running: boolean;
  done: number;
  total: number;
}
const bulks = new WeakMap<Work, Bulk>();
export const bulkOf = (w: Work): Bulk => bulks.get(w) ?? { running: false, done: 0, total: 0 };

/** 같은 지적이 난 학생들을 그 지적을 고치라는 지시와 함께 다시 만듦(동시에 3명씩) */
export async function runBulk(kind: Tab, w: Work, rows: number[], name: string, tick: () => void): Promise<void> {
  if (bulkOf(w).running || !rows.length) return;
  const b: Bulk = { running: true, done: 0, total: rows.length };
  bulks.set(w, b);
  tick();
  const inst = FIX_INSTRUCTION[name] ?? '';
  const sent = aiStudents(w);
  let next = 0;
  let stop = false;
  const worker = async (): Promise<void> => {
    while (!stop && next < rows.length) {
      const row = rows[next++]!;
      if (inst) update(() => void (student(w, row).instruction = inst));
      const p = runDraft(kind, w, row, sent);
      update(() => clearCommitted(student(w, row)));
      if (!(await p)) stop = true;
      b.done++;
      tick();
    }
  };
  await Promise.all(Array.from({ length: Math.min(BATCH_PARALLEL, rows.length) }, worker));
  b.running = false;
  tick();
}
