/** 작업 표가 쓰는 계산과 AI 실행(화면과 떨어져 있어 시험하기 쉬움) */
import type { Work, Tab, StudentWork, PolishMeta } from '../types';
import type { Question, StudentResponse } from '../survey/types';
import { maskSurvey, unmaskText, type MaskEntry } from '../survey/mask';
import { assessFidelity, shouldSkipDraft, type FidelityResult } from '../survey/fidelity';
import { checkText, byteLimit, type CheckResult, type RecordKind } from '../rules/check';
import { checkQuality, type QualityIssue } from '../rules/qualityRules';
import { fixResponseTypos } from '../rules/typo';
import { polishTask, type PolishChange, type PolishFactSuspect, type PolishOutput } from '../ai/tasks/polish';
import { draftTask, maxAttempts, reconcileReviewIssues, reviewTask } from '../ai/tasks';
import { ai, AiUnavailable, callsOf, isMock, type AiQuestion, type AiStudent } from './ai';
import { settings } from './settings';
import { cleanNames, student, update } from './store';
import { safeError } from './keyStore';
import { rankedNames, validOrder } from './screens/cup.logic';

/** 초안 근거로 쓰는 문항(고른 것만. 고른 것이 없으면 전부) */
export function usedQuestions(w: Work): Question[] {
  const all = w.survey?.detected.questions ?? [];
  const use = w.survey?.useQuestions ?? [];
  return use.length ? all.filter((q) => use.includes(q.no)) : all;
}

export function recordKind(kind: Tab, w: Work): RecordKind {
  if (kind === 'club') return 'club';
  return w.survey?.common ? 'commonSubject' : 'subject';
}

/** 넘으면 안 되는 한도(바이트) */
export function limitBytes(kind: Tab, w: Work): number {
  return byteLimit(recordKind(kind, w), w.survey?.firstSemester ?? '');
}

/** 공통과목인데 1학기 세특을 넣지 않았을 때의 기본 목표(1·2학기 합산 1,500의 절반) */
export const COMMON_HALF_BYTES = 750;

/**
 * 목표 분량(바이트)
 * - 일반 과목 1,500 / 동아리 1,500
 * - 공통과목: 1학기 세특이 있으면 1,500에서 1학기 바이트를 뺀 남은 양, 없으면 750
 * 학생별로 늘리고 줄이는 것은 「다시 만들기」 지시로 함
 */
export function targetBytes(kind: Tab, w: Work): number {
  const limit = limitBytes(kind, w);
  if (recordKind(kind, w) === 'commonSubject' && !(w.survey?.firstSemester ?? '').trim()) return Math.min(COMMON_HALF_BYTES, limit);
  return limit;
}

export function ruleCheck(kind: Tab, w: Work, text: string): CheckResult {
  const s = settings();
  return checkText(text, {
    kind: recordKind(kind, w),
    firstSemesterText: w.survey?.firstSemester ?? '',
    custom: [
      { words: s.schoolNames, category: '학교명' },
      { words: s.festivalNames, category: '학교 축제명' },
    ],
  });
}

export function fidelityOf(w: Work, s: StudentResponse): FidelityResult {
  return assessFidelity(s.answers, usedQuestions(w));
}

/** 역량 이름을 1위부터(월드컵을 마치지 않았으면 빈 목록) */
export function compOrder(w: Work): string[] {
  const c = w.cup;
  if (!c) return [];
  const order = validOrder(c.candidates, c.order, c.play);
  if (!order) return [];
  return rankedNames(c.candidates, order);
}

export function aiQuestions(w: Work): AiQuestion[] {
  return usedQuestions(w).map((q) => ({ no: q.no, title: q.title }));
}

/** AI에 보낼 학생들(줄 번호 → 이름표와 답). 스위치가 켜져 있으면 학번·이름과 본문 속 이름을 가림 */
export function aiStudents(w: Work): Map<number, AiStudent> {
  const out = new Map<number, AiStudent>();
  const det = w.survey?.detected;
  if (!det) return out;
  const nos = new Set(usedQuestions(w).map((q) => q.no));
  const masked = maskSurvey(det, { identity: w.mask, bodyNames: w.mask });
  for (const m of masked.students) {
    const src = det.students[m.index];
    if (!src) continue;
    const answers: Record<number, string> = {};
    for (const [no, a] of Object.entries(m.answers)) if (nos.has(Number(no))) answers[Number(no)] = a;
    out.set(src.row, { label: m.label, answers });
  }
  return out;
}

/**
 * 예전 세특(말투 샘플)을 AI에 보낼 꼴로: 「AI 전송 시 학번·이름 제외」가 켜져 있으면
 * 설문 응답과 같은 규칙(이 반 학생 이름·학번, 「○○이가」「○○쌤」 꼴)으로 가림
 */
export function toneSamplesForAi(w: Work): string[] {
  return maskTexts(w, w.tone.samples.filter((x) => x.trim())).texts;
}

/**
 * 설문 응답이 아닌 글(예전 세특, 선생님이 고친 초안)을 AI에 보낼 꼴로 가림.
 * 스위치가 꺼져 있으면 그대로. table은 AI 답 속 가린 말을 되돌릴 때 씀.
 */
export function maskTexts(w: Work, texts: string[]): { texts: string[]; table: MaskEntry[] } {
  const det = w.survey?.detected;
  if (!w.mask || !det || !texts.length) return { texts, table: [] };
  const fake = { row: -1, studentId: '', name: '', answers: Object.fromEntries(texts.map((t, i) => [i, t])) };
  const masked = maskSurvey({ ...det, students: [...det.students, fake] }, { identity: true, bodyNames: true });
  const a = masked.students[masked.students.length - 1]?.answers ?? {};
  return { texts: texts.map((t, i) => a[i] ?? t), table: masked.table };
}

/** 목표 분량이 이보다 적으면 쓸 자리가 없는 것으로 보고 AI를 부르지 않음 */
export const MIN_TARGET_BYTES = 100;
/** 공통과목에서 1학기 세특이 한도를 다 써 남은 양이 없음 */
export function noRoom(kind: Tab, w: Work): boolean {
  return !!w.survey && targetBytes(kind, w) < MIN_TARGET_BYTES;
}

/**
 * 동아리 탭인데 동아리명이 비었는지. 비었으면 초안·검수를 부르지 않음
 * (동아리명이 본문에 들어갔는지 검사하려면 이름이 있어야 함).
 */
export function clubNameMissing(kind: Tab, w: Work): boolean {
  return kind === 'club' && !!w.survey && !w.survey.title.trim();
}

/* ───── 실행 상태(저장하지 않음) ───── */
const loading = new Set<Work>();
const loadingRows = new WeakMap<Work, Set<number>>();
export interface Batch {
  running: boolean;
  done: number;
  total: number;
}
const batches = new WeakMap<Work, Batch>();

export const isLoading = (w: Work, row: number): boolean => loadingRows.get(w)?.has(row) ?? false;
export const batchOf = (w: Work): Batch => batches.get(w) ?? { running: false, done: 0, total: 0 };

function setLoading(w: Work, row: number, v: boolean): void {
  let set = loadingRows.get(w);
  if (!set) loadingRows.set(w, (set = new Set()));
  if (v) set.add(row);
  else set.delete(row);
  if (set.size) loading.add(w);
  else loading.delete(w);
}

/** 화면이 바뀐 줄을 다시 그리도록 알림 */
type Listener = (w: Work, row: number | null) => void;
let listener: Listener = () => {};
export function onWorkChange(fn: Listener): void {
  listener = fn;
}

/** 「다시 만들기」 입력칸의 지시를 지시 목록에 쌓음. 비었거나 바로 앞 지시와 같으면 그대로 */
export function commitInstruction(st: StudentWork): void {
  const t = st.instruction.trim();
  if (!Array.isArray(st.instructions)) st.instructions = [];
  if (t && st.instructions[st.instructions.length - 1] !== t) st.instructions.push(t);
}

/* ───── 수업 활동(목록 한 번 입력, 학생별 참여 체크) ───── */

/** 수업 활동 목록을 바꿈(빈 것·겹치는 것 뺌). 목록에서 빠진 활동은 학생 체크에서도 뺌 */
export function setActivities(w: Work, names: string[]): void {
  update(() => {
    const list = cleanNames(names);
    if (list.length) w.activities = list;
    else delete w.activities;
    for (const st of Object.values(w.students)) {
      if (!st.activityChecks) continue;
      const kept = st.activityChecks.filter((a) => list.includes(a));
      if (kept.length) st.activityChecks = kept;
      else delete st.activityChecks;
    }
  });
}

/** 한 학생의 활동 참여 체크를 켜고 끔(목록에 있는 활동만) */
export function toggleActivityCheck(w: Work, row: number, name: string): void {
  if (!(w.activities ?? []).includes(name)) return;
  update(() => {
    const st = student(w, row);
    const cur = st.activityChecks ?? [];
    const next = cur.includes(name) ? cur.filter((a) => a !== name) : [...cur, name];
    if (next.length) st.activityChecks = (w.activities ?? []).filter((a) => next.includes(a));
    else delete st.activityChecks;
  });
}

/** 초안에 넘길 이 학생의 체크된 활동(지금 목록에 있는 것만, 목록 순서) */
export function checkedActivities(w: Work, row: number): string[] {
  const mine = w.students[String(row)]?.activityChecks ?? [];
  return (w.activities ?? []).filter((a) => mine.includes(a));
}

/* ───── 교정 단계 연결 및 호출 상한 ───── */

/*
 * 학생당 AI(프로바이더) 호출 예산 = 단계별 최대 호출 수의 합. 숫자를 새로 박지 않고 각 작업의 재시도 설정에서 계산한다.
 * - 초안: draftTask의 첫 요청 + 다시 요청(앱 단계의 코드 검사 재시도도 이 예산 안에서만)
 * - 검수: reviewTask의 첫 요청 + 형식 오류 때 다시 받기
 * - 교정: polishTask의 첫 요청 + 다시 요청
 * 실제 키 시험에서 평균 호출 수를 본 뒤 단계 예산을 줄이려면 아래 세 값을 바꾼다.
 */
export const DRAFT_CALL_BUDGET = maxAttempts(draftTask);
export const REVIEW_CALL_BUDGET = maxAttempts(reviewTask);
export const POLISH_CALL_BUDGET = maxAttempts(polishTask);
/** 학생당 AI 호출 수 상한(초안·재시도·검수·교정 합산, 실제 프로바이더 호출 수). 상한에 닿으면 추가 호출 없이 경고만 기록 */
export const MAX_AI_CALLS_PER_STUDENT = DRAFT_CALL_BUDGET + REVIEW_CALL_BUDGET + POLISH_CALL_BUDGET;
const MAX_DRAFT_CODE_RETRIES = 2;

export interface PolishRunArgs {
  kind: Tab;
  recordKind: RecordKind;
  title: string;
  questions: AiQuestion[];
  student: AiStudent;
  draft: string;
  limitBytes: number;
  codeIssues: string[];
  reviewIssues: { stage: 2 | 3; quote: string; message: string; basis?: string }[];
  samples: string[];
  customBanned: { words: string[]; category: string }[];
}

export type PolishRunner = (args: PolishRunArgs) => Promise<PolishOutput>;

export type { PolishMeta } from '../types';

let polishRunner: PolishRunner | null = null;

export function setPolishRunner(fn: PolishRunner | null): void {
  polishRunner = fn;
}

// 교정 메타는 학생 작업(StudentWork.polishMeta)에 저장해 새로고침·작업 파일 내보내기 뒤에도 남김
export const polishMetaOf = (w: Work, row: number): PolishMeta | undefined => w.students[String(row)]?.polishMeta;

function setPolishMeta(w: Work, row: number, meta: PolishMeta): void {
  update(() => void (student(w, row).polishMeta = meta));
}

function formatCodeBlocks(
  kind: Tab,
  w: Work,
  text: string,
  samples: string[],
  activities?: string[],
  questionTexts?: string[],
): { blocks: string[]; warns: QualityIssue[]; ruleBlocks: number } {
  const res = ruleCheck(kind, w, text);
  const q = checkQuality(text, { samples, activities, questionTexts });
  const blocks = [
    ...res.issues.map((i) => `코드 검사(${i.kind}): 「${i.text}」 ${i.rule}`),
    ...q.filter((x) => x.level === 'block').map((x) => `${x.sentenceNo}번 문장(${x.id}): ${x.reason}`),
  ];
  const warns = q.filter((x) => x.level === 'warn');
  return { blocks, warns, ruleBlocks: res.issues.length };
}

/**
 * 학생 한 명 초안(재시도) → 1차 코드 검사 → 2·3단계 검수 → 조건부 교정(1회) → 2차 코드 검사.
 * 돌려주는 값: AI를 더 부를 수 없으면(키 없음·모두 막힘) false
 */
export async function runDraft(kind: Tab, w: Work, row: number, sent?: Map<number, AiStudent>): Promise<boolean> {
  const src = w.survey?.detected.students.find((s) => s.row === row);
  if (!src || isLoading(w, row) || noRoom(kind, w) || clubNameMissing(kind, w)) return true;
  if (shouldSkipDraft(fidelityOf(w, src))) {
    update(() => void (student(w, row).status = '근거 부족'));
    listener(w, row);
    return true;
  }
  const meRaw = (sent ?? aiStudents(w)).get(row);
  if (!meRaw) return true;
  // 4-38: 학번·이름 가림(maskSurvey) 뒤에 확실한 오타만 교정해 가림과 충돌·개인정보 유출 없이 AI에 보냄
  const typoRes = fixResponseTypos(meRaw.answers);
  const me: AiStudent = typoRes.fixes.length ? { label: meRaw.label, answers: typoRes.answers } : meRaw;
  update(() => {
    const st = student(w, row);
    if (typoRes.fixes.length) st.typoFixes = typoRes.fixes;
    else delete st.typoFixes;
  });
  setLoading(w, row, true);
  listener(w, row);
  let ok = true;
  try {
    const questions = aiQuestions(w);
    const questionTexts = questions.map((q) => q.title);
    const checkedActs = checkedActivities(w, row);
    // 입력칸의 지시를 이 학생 지시 목록 끝에 쌓음(같은 지시를 잇달아 다시 쌓지는 않음)
    update(() => commitInstruction(student(w, row)));
    const st0 = student(w, row);
    const samples = [...(w.expr?.chosen ?? [])];
    const baseRequests = maskTexts(w, [...(w.expr?.requests ?? [])]).texts;
    const baseInstructions = maskTexts(w, [...st0.instructions]).texts;
    const reqArgs = {
      kind,
      title: w.survey?.title ?? '',
      questions,
      student: me,
      order: compOrder(w),
      styleGuide: w.styleGuide,
      targetBytes: targetBytes(kind, w),
      limitBytes: limitBytes(kind, w),
      samples,
      requests: baseRequests,
      instructions: baseInstructions,
      // 활동 이름도 요청 글과 같이 가림을 거침(이름에 학생 이름이 들어 있어도 나가지 않게)
      classActivities: maskTexts(w, checkedActs).texts,
    };

    let callsUsed = 0;
    let out = await ai().draft({ ...reqArgs, maxCalls: DRAFT_CALL_BUDGET });
    callsUsed += callsOf(out);

    if (!out.enough) {
      update(() => {
        const st = student(w, row);
        st.status = '근거 부족';
        st.error = '';
      });
    } else {
      let check1 = formatCodeBlocks(kind, w, out.draft, samples, checkedActs, questionTexts);
      for (
        let retry = 0;
        // 바깥 재시도는 초안 예산이 남았을 때만(안쪽 재시도로 예산을 다 썼으면 중복해서 다시 부르지 않음)
        !isMock() && retry < MAX_DRAFT_CODE_RETRIES && check1.ruleBlocks > 0 && callsUsed < DRAFT_CALL_BUDGET;
        retry++
      ) {
        const fixNote = `다음 문장 품질 위반을 고쳐 다시 작성할 것: ${check1.blocks.join(' / ')}`;
        const nextOut = await ai().draft({ ...reqArgs, instructions: [...baseInstructions, fixNote], maxCalls: DRAFT_CALL_BUDGET - callsUsed });
        callsUsed += callsOf(nextOut);
        if (nextOut.enough && nextOut.draft.trim()) {
          out = nextOut;
          check1 = formatCodeBlocks(kind, w, out.draft, samples, checkedActs, questionTexts);
        } else {
          break;
        }
      }

      update(() => {
        const st = student(w, row);
        // 고쳐 둔 초안이 있었으면 하나 보관(「되돌리기」)
        if (st.draft.trim() && st.draft !== out.draft) st.prevDraft = st.draft;
        st.draft = out.draft;
        if (out.warnings?.length) st.draftWarnings = [...out.warnings];
        else delete st.draftWarnings;
        st.comps = out.comps;
        st.picked = out.picked;
        st.status = '초안';
        st.review = null;
        st.reviewedDraft = '';
        st.error = '';
      });
      listener(w, row);

      let reviewIssues: { stage: 2 | 3; quote: string; message: string; basis?: string }[] = [];
      if (callsUsed + REVIEW_CALL_BUDGET <= MAX_AI_CALLS_PER_STUDENT) {
        callsUsed += await runReviewInner(kind, w, row, me);
        reviewIssues = (student(w, row).review ?? []).filter((r) => r.status !== 'dismissed' && r.status !== 'applied');
      }

      const beforePolish = student(w, row).draft;
      const allCodeIssues = [
        ...check1.blocks,
        ...check1.warns.map((x) => `${x.sentenceNo}번 문장 경고(${x.id}): ${x.reason}`),
      ];
      const needsPolish = allCodeIssues.length > 0 || reviewIssues.length > 0;
      let meta: PolishMeta = {
        applied: false,
        changes: [],
        factSuspects: [],
        qualityWarnings: check1.warns,
        remainingBlocks: check1.blocks,
        unresolved: [],
        callsUsed,
        capped: false,
      };

      if (needsPolish && polishRunner) {
        if (callsUsed + POLISH_CALL_BUDGET > MAX_AI_CALLS_PER_STUDENT) {
          meta = { ...meta, capped: true };
        } else {
          const maskedDraft = maskTexts(w, [beforePolish]);
          const maskedSamples = maskTexts(w, samples).texts;
          const s = settings();
          try {
            // 교정이 실패해 몇 번 불렀는지 모르면 예산 전부를 쓴 것으로 셈
            callsUsed += POLISH_CALL_BUDGET;
            const pOut = await polishRunner({
              kind,
              recordKind: recordKind(kind, w),
              title: w.survey?.title ?? '',
              questions,
              student: me,
              draft: maskedDraft.texts[0] ?? beforePolish,
              limitBytes: limitBytes(kind, w),
              codeIssues: allCodeIssues,
              reviewIssues,
              samples: maskedSamples,
              customBanned: [
                { words: s.schoolNames, category: '학교명' },
                { words: s.festivalNames, category: '학교 축제명' },
              ],
            });
            callsUsed += callsOf(pOut) - POLISH_CALL_BUDGET;
            const candidate = unmaskText(pOut.polished, maskedDraft.table).trim();
            const changes = pOut.changes.map((c) => ({
              before: unmaskText(c.before, maskedDraft.table),
              after: unmaskText(c.after, maskedDraft.table),
              reason: c.reason,
            }));
            const factSuspects = pOut.factSuspects.map((f) => ({
              quote: unmaskText(f.quote, maskedDraft.table),
              reason: f.reason,
            }));
            const check2 = candidate
              ? formatCodeBlocks(kind, w, candidate, samples, checkedActs, questionTexts)
              : { blocks: ['교정 결과가 비어 있음'], warns: [] };
            if (check2.blocks.length === 0) {
              const changed = candidate !== beforePolish;
              if (changed) {
                update(() => {
                  const st = student(w, row);
                  st.prevDraft = beforePolish;
                  st.draft = candidate;
                  st.reviewedDraft = candidate;
                  // 4-37: 교정으로 바뀐 초안 기준으로 기존 검수 항목의 quoteFound·status('applied'|'open'|'dismissed')를 갱신
                  if (st.review) {
                    // 인용을 못 찾는 지적 가운데 교정이 실제로 그 구절을 바꾼 기록(changes.before)이 있는 것만 「반영됨」, 나머지는 open 유지
                    const flat = (x: string) => x.replace(/\s+/g, '');
                    const changedBefore = changes.map((c) => flat(c.before)).filter(Boolean);
                    st.review = reconcileReviewIssues(st.review, candidate).map((r) =>
                      r.quoteFound === false && r.status === 'open' && changedBefore.some((b) => b.includes(flat(r.quote)) || flat(r.quote).includes(b))
                        ? { ...r, status: 'applied' as const }
                        : r,
                    );
                  }
                });
              }
              meta = {
                applied: changed,
                changes,
                factSuspects,
                qualityWarnings: check2.warns,
                remainingBlocks: [],
                unresolved: pOut.unresolved,
                callsUsed,
                capped: false,
              };
            } else {
              // 2차 코드 검사에 위반이 남으면 원문 유지 + 교사 표시용 데이터 기록
              meta = {
                applied: false,
                changes: [],
                factSuspects,
                qualityWarnings: check1.warns,
                remainingBlocks: check2.blocks,
                unresolved: [...pOut.unresolved, ...check2.blocks],
                callsUsed,
                capped: false,
              };
            }
          } catch (err) {
            if (err instanceof AiUnavailable) throw err;
            meta = {
              ...meta,
              callsUsed,
              unresolved: [safeError((err as Error).message || '교정 실패')],
            };
          }
        }
      }
      setPolishMeta(w, row, meta);
    }
  } catch (e) {
    ok = !(e instanceof AiUnavailable);
    update(() => {
      const st = student(w, row);
      if (!st.draft) st.status = '오류';
      st.error = safeError((e as Error).message || '실패');
    });
  } finally {
    setLoading(w, row, false);
    listener(w, row);
  }
  return ok;
}

/** 검수 한 번. 돌려주는 값: 실제 AI 호출 수 */
async function runReviewInner(kind: Tab, w: Work, row: number, me: AiStudent): Promise<number> {
  const draft = student(w, row).draft;
  // 선생님이 고친 초안에 이름이 들어 있을 수 있으므로 응답과 같은 규칙으로 가려 보냄
  const sent = maskTexts(w, [draft]);
  const issues = await ai().review({ kind, questions: aiQuestions(w), student: me, draft: sent.texts[0] ?? draft });
  update(() => {
    const st = student(w, row);
    // 지적한 문구 속 가린 말은 화면에서 원래 말로 + 현재 초안 기준 quoteFound·status(4-37·4-40)
    const unmasked = issues.map((i) => ({ ...i, quote: unmaskText(i.quote, sent.table) }));
    st.review = reconcileReviewIssues(unmasked, draft);
    st.reviewedDraft = draft;
  });
  return callsOf(issues);
}

/** 고친 초안을 다시 2·3단계 검수 */
export async function runReview(kind: Tab, w: Work, row: number): Promise<void> {
  const me = aiStudents(w).get(row);
  if (!me || isLoading(w, row) || !student(w, row).draft || clubNameMissing(kind, w)) return;
  setLoading(w, row, true);
  listener(w, row);
  try {
    await runReviewInner(kind, w, row, me);
    update(() => void (student(w, row).error = ''));
  } catch (e) {
    update(() => void (student(w, row).error = safeError((e as Error).message || '실패')));
  } finally {
    setLoading(w, row, false);
    listener(w, row);
  }
}

/** 「다시 만들기」 직전 초안으로 되돌림(지금 초안과 맞바꿈) */
export function restoreDraft(w: Work, row: number): void {
  const st = student(w, row);
  if (st.prevDraft === undefined || isLoading(w, row)) return;
  update(() => {
    const now = st.draft;
    st.draft = st.prevDraft ?? '';
    st.prevDraft = now;
  });
  listener(w, row);
}

/** 전체 초안에 들어갈 학생: 아직 초안이 없고 근거 부족이 아닌 학생 */
export function batchTargets(w: Work, kind?: Tab): number[] {
  const det = w.survey?.detected;
  if (!det || (kind && (noRoom(kind, w) || clubNameMissing(kind, w)))) return [];
  return det.students
    .filter((s) => {
      const st: StudentWork | undefined = w.students[String(s.row)];
      if (st?.draft) return false;
      return !shouldSkipDraft(fidelityOf(w, s));
    })
    .map((s) => s.row);
}

export const BATCH_PARALLEL = 3;

/** 전체 초안: 동시에 3명씩, 끝난 학생부터 채움 */
export async function runBatch(kind: Tab, w: Work): Promise<void> {
  if (batchOf(w).running || noRoom(kind, w) || clubNameMissing(kind, w)) return;
  const det = w.survey?.detected;
  if (!det) return;
  // 근거 부족 학생은 표시만 해 둠
  update(() => {
    for (const s of det.students) {
      if (!w.students[String(s.row)]?.draft && shouldSkipDraft(fidelityOf(w, s))) student(w, s.row).status = '근거 부족';
    }
  });
  const targets = batchTargets(w);
  const b: Batch = { running: true, done: 0, total: targets.length };
  batches.set(w, b);
  listener(w, null);
  if (targets.length) {
    const sent = aiStudents(w);
    let next = 0;
    let stop = false;
    const worker = async (): Promise<void> => {
      while (!stop && next < targets.length) {
        const row = targets[next++]!;
        const ok = await runDraft(kind, w, row, sent);
        if (!ok) stop = true;
        b.done++;
        listener(w, null);
      }
    };
    await Promise.all(Array.from({ length: Math.min(BATCH_PARALLEL, targets.length) }, worker));
  }
  b.running = false;
  listener(w, null);
}
