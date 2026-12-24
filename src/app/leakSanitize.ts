/**
 * 264g #4: 이름 문장을 뺐을 때 검수 인용·교정 기록(fixLog·changes)·이력(history) 등 저장본 어디에도
 * 다른 사람 이름으로 보이는 말이 남지 않게 한 곳에서 거른다.
 * 원본 설문 응답(w.survey)은 건드리지 않는다.
 */
import { findNameLeaks, maskDoubtWords, type LeakOptions } from '../survey/nameGuard';
import type { DetectedSurvey } from '../survey/types';
import type { AppState, FixStep, DraftHistoryEntry, PolishMeta, StudentWork, Work } from '../types';

const SENT_SPLIT_RE = /(?<=[.!?。])\s+/;

function leakOpts(det: DetectedSurvey | undefined, row: number, plainWords: readonly string[] = []): LeakOptions {
  const me = det?.students.find((s) => s.row === row);
  return { selfRow: row, sourceTexts: me ? Object.values(me.answers) : [], plainWords };
}

/**
 * 48-10(코덱스 검토): 저장본의 초안과 AI 파생 기록에서, 선생님이 「보통 낱말」로 확인하지 않은 애매한 이름 후보를 가림표로 바꿈.
 * 문장은 빼지 않음(「표준어」 같은 보통 낱말 문장이 통째로 빠지지 않게)
 */
function maskStudentDoubts(st: StudentWork, det: DetectedSurvey, opts: LeakOptions): StudentWork {
  const m = (t: string): string => maskDoubtWords(t, det, opts);
  const next: StudentWork = { ...st, draft: m(st.draft) };
  if (st.prevDraft !== undefined) next.prevDraft = m(st.prevDraft);
  if (st.reviewedDraft !== undefined) next.reviewedDraft = m(st.reviewedDraft);
  if (st.history) next.history = st.history.map((h) => ({ ...h, draft: m(h.draft), request: m(h.request) }));
  if (st.review) next.review = st.review.map((r) => ({ ...r, quote: m(r.quote), message: m(r.message) }));
  if (st.polishMeta) {
    const pm = st.polishMeta;
    next.polishMeta = {
      ...pm,
      changes: pm.changes.map((c) => ({ ...c, before: m(c.before), after: m(c.after), reason: m(c.reason) })),
      factSuspects: pm.factSuspects.map((f) => ({ ...f, quote: m(f.quote), reason: m(f.reason) })),
      remainingBlocks: pm.remainingBlocks.map(m),
      unresolved: pm.unresolved.map(m),
      ...(pm.fixLog ? { fixLog: pm.fixLog.map((x) => ({ ...x, before: m(x.before), after: m(x.after), ...(x.changes ? { changes: x.changes.map((c) => ({ ...c, before: m(c.before), after: m(c.after), reason: m(c.reason) })) } : {}), ...(x.reasons ? { reasons: x.reasons.map(m) } : {}) })) } : {}),
    };
  }
  return next;
}

function hasLeak(text: string | undefined, det: DetectedSurvey | undefined, opts: LeakOptions): boolean {
  if (!text || !text.trim() || !det) return false;
  return findNameLeaks(text, det, opts).length > 0;
}

/** 글에서 이름 누출이 있는 문장만 뺀다. 뺀 뒤에도 누출이 남으면 빈 문자열 */
export function stripLeakedSentences(text: string, det: DetectedSurvey | undefined, opts: LeakOptions): string {
  if (!text.trim() || !det) return text;
  const leaks = findNameLeaks(text, det, opts);
  if (!leaks.length) return text;
  const parts = text.split(SENT_SPLIT_RE).map((p) => p.trim()).filter(Boolean);
  const kept = parts.filter((p) => !leaks.some((l) => p.includes(l.text)) && !findNameLeaks(p, det, opts).length);
  const next = kept.join(' ').trim();
  if (!next || findNameLeaks(next, det, opts).length) return '';
  return next;
}

/** 단계 쓰기 결과(staged)에서 이름 누출이 든 처음 글·고친 내용·검수 인용을 뺀다 */
export function scrubStagedOutput<
  T extends { first: string; changes: { before: string; after: string; reason: string }[]; review: { quote: string; message: string }[] },
>(w: Work, row: number, staged: T): T {
  const det = w.survey?.detected;
  if (!det) return staged;
  const opts = leakOpts(det, row);
  const first = stripLeakedSentences(staged.first, det, opts);
  const changes = staged.changes.filter(
    (c) => !hasLeak(c.before, det, opts) && !hasLeak(c.after, det, opts) && !hasLeak(c.reason, det, opts),
  );
  const review = staged.review.filter((r) => !hasLeak(r.quote, det, opts) && !hasLeak(r.message, det, opts));
  return { ...staged, first, changes, review };
}

function scrubFixStep(step: FixStep, det: DetectedSurvey, opts: LeakOptions): FixStep | null {
  const before = stripLeakedSentences(step.before, det, opts);
  const after = stripLeakedSentences(step.after, det, opts);
  const changes = (step.changes ?? []).filter(
    (c) => !hasLeak(c.before, det, opts) && !hasLeak(c.after, det, opts) && !hasLeak(c.reason, det, opts),
  );
  const reasons = (step.reasons ?? []).filter((r) => !hasLeak(r, det, opts));
  if (!before && !after && !changes.length && !reasons.length) return null;
  return { ...step, before, after, changes, reasons };
}

function scrubPolishMeta(meta: PolishMeta, det: DetectedSurvey, opts: LeakOptions): PolishMeta {
  const changes = meta.changes.filter(
    (c) => !hasLeak(c.before, det, opts) && !hasLeak(c.after, det, opts) && !hasLeak(c.reason, det, opts),
  );
  const factSuspects = meta.factSuspects.filter(
    (f) => !hasLeak(f.quote, det, opts) && !hasLeak(f.reason, det, opts),
  );
  const remainingBlocks = meta.remainingBlocks.filter((b) => !hasLeak(b, det, opts));
  const unresolved = meta.unresolved.filter((u) => !hasLeak(u, det, opts));
  const fixLog = meta.fixLog
    ? meta.fixLog.map((s) => scrubFixStep(s, det, opts)).filter((s): s is FixStep => s !== null)
    : undefined;
  return {
    ...meta,
    changes,
    factSuspects,
    remainingBlocks,
    unresolved,
    ...(fixLog !== undefined ? { fixLog } : {}),
  };
}

function scrubHistory(entries: DraftHistoryEntry[], det: DetectedSurvey, opts: LeakOptions): DraftHistoryEntry[] {
  const out: DraftHistoryEntry[] = [];
  for (const h of entries) {
    const draft = stripLeakedSentences(h.draft, det, opts);
    if (!draft) continue;
    const request = hasLeak(h.request, det, opts) ? '' : h.request;
    out.push(draft === h.draft && request === h.request ? h : { ...h, draft, request });
  }
  return out;
}

function scrubReview(review: StudentWork['review'], det: DetectedSurvey, opts: LeakOptions): StudentWork['review'] {
  if (!review) return review;
  return review.filter((r) => !hasLeak(r.quote, det, opts) && !hasLeak(r.message, det, opts));
}

/** 학생 한 명의 AI 파생 기록(검수·교정·이력·이전 초안)에서 이름 누출을 뺀 사본 */
export function sanitizeStudentLeaks(w: Work, row: number, st: StudentWork): StudentWork {
  const det = w.survey?.detected;
  if (!det) return st;
  const opts = leakOpts(det, row, w.plainWords);
  st = maskStudentDoubts(st, det, opts);
  const review = scrubReview(st.review, det, opts);
  const polishMeta = st.polishMeta ? scrubPolishMeta(st.polishMeta, det, opts) : undefined;
  const history = st.history ? scrubHistory(st.history, det, opts) : undefined;
  const prevDraft = st.prevDraft && hasLeak(st.prevDraft, det, opts) ? stripLeakedSentences(st.prevDraft, det, opts) || undefined : st.prevDraft;
  const reviewedDraft = st.reviewedDraft && hasLeak(st.reviewedDraft, det, opts) ? stripLeakedSentences(st.reviewedDraft, det, opts) : st.reviewedDraft;
  const next: StudentWork = {
    ...st,
    review,
    reviewedDraft,
    ...(polishMeta !== undefined ? { polishMeta } : {}),
    ...(history !== undefined ? { history } : {}),
  };
  if (prevDraft !== undefined) next.prevDraft = prevDraft;
  else delete next.prevDraft;
  return next;
}

/** 작업 전체의 AI 파생 기록에서 이름 누출을 뺀 사본(파일 저장·드라이브 기록 시트 직전용) */
export function sanitizeWorkForSave(w: Work): Work {
  if (!w.survey?.detected) return w;
  const students: Record<string, StudentWork> = {};
  for (const [key, st] of Object.entries(w.students)) {
    const row = Number(key);
    students[key] = Number.isInteger(row) ? sanitizeStudentLeaks(w, row, st) : st;
  }
  return { ...w, students };
}

/** 앱 상태 전체에서 이름 누출을 뺀 사본(원본 상태는 건드리지 않음) */
export function sanitizeStateForSave(state: AppState): AppState {
  return {
    ...state,
    works: {
      subj: sanitizeWorkForSave(state.works.subj),
      club: sanitizeWorkForSave(state.works.club),
    },
  };
}
