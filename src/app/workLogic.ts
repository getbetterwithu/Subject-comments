/** 작업 표가 쓰는 계산과 AI 실행(화면과 떨어져 있어 시험하기 쉬움) */
import type { Work, Tab, StudentWork, PolishMeta, FixStep } from '../types';
import type { Question, StudentResponse } from '../survey/types';
import { maskSurvey, unmaskText, type MaskEntry } from '../survey/mask';
import { doubtMasks, doubtWordOf, findNameDoubts, findNameLeaks, heldDoubtMasks, maskDoubtWords, unmaskDoubtWord, type LeakOptions, type NameLeak } from '../survey/nameGuard';
import { scrubStagedOutput } from './leakSanitize';
import { leakKinds, noteDecision } from './decisionLog';
import { assessFidelity, shouldSkipDraft, type FidelityResult } from '../survey/fidelity';
import { checkText, byteLimit, niceBytes, toleratedMax, type CheckResult, type RecordKind } from '../rules/check';
import { SHORT_RUN_CHARS } from '../rules/naturalFlow';
import { checkQuality, shortSentenceIssues, splitSentences as qualitySplit, type QualityIssue } from '../rules/qualityRules';
import { activityMissingReason, chosenActivities, groundedActivities, isPick, isTopRich, meansProblems, optionalOpenActivities, planMeans, requiredActivities, richnessScore, rotateActivities, sizeFixable, sizeRange, sizeReason, type AnsweredQuestion, type MeansPlan } from '../rules/activityUse';
import { fixResponseTypos } from '../rules/typo';
import { polishTask, type PolishOutput } from '../ai/tasks/polish';
import type { ToneDecision } from '../ai/tasks/tone';
import { draftTask, maxAttempts, UNPOLISHED_NOTE, reconcileReviewIssues, reviewTask, materialTier, type MaterialTier } from '../ai/tasks';
import { ai, AiUnavailable, callsOf, isMock, type AiQuestion, type AiStudent, type DraftStage } from './ai';
import { settings } from './settings';
import { cleanNames, state, student, update } from './store';
import { DEMO_LIMIT_MESSAGE, demoCanDraft, demoRoom } from './demoLimit';
import { ACTIVITY_PRESET_DATA, CLUB_ACTIVITY_PRESET_DATA, LEGACY_SUBJ_COMMON } from './activityPresets';
import { safeError } from './keyStore';
import { validOrder } from './screens/cup.logic';
import { restoreRank, rankedNamesOf } from './screens/rank.logic';
import { unitHintsFor } from './unitHints.logic';
import type { UnitHint } from '../ai/tasks/unitHints';

/** 초안 근거로 쓰는 문항(고른 것만. 고른 것이 없으면 전부) */
export function usedQuestions(w: Work): Question[] {
  const all = w.survey?.detected.questions ?? [];
  const use = w.survey?.useQuestions ?? [];
  return use.length ? all.filter((q) => use.includes(q.no)) : all;
}

export function recordKind(kind: Tab, w: Work): RecordKind {
  if (kind === 'club') return 'club';
  // 280 소유자 규칙: 학교급(중학교·고등학교)은 분량에 영향을 주지 않음. 「1·2학기 합산」만 봄
  return w.survey?.common ? 'commonSubject' : 'subject';
}

/** 기준 분량(바이트): 한 학기 과목 750 / 1·2학기 합산 과목 1,500(1학기 세특을 넣으면 1,500 − 1학기) / 동아리 1,500 */
export function baseBytes(kind: Tab, w: Work): number {
  return byteLimit(recordKind(kind, w), w.survey?.firstSemester ?? '');
}

/**
 * 넘으면 줄이는 한도(바이트). 280b 소유자 결정: 과목 세특은 기준의 +10%까지 맞음(한 학기 825, 1·2학기 합산 1,650).
 * 동아리는 지금처럼 기준 그대로.
 */
export function limitBytes(kind: Tab, w: Work): number {
  const base = baseBytes(kind, w);
  return recordKind(kind, w) === 'club' ? base : toleratedMax(base);
}

/**
 * 목표 분량(바이트). 기준 분량과 같음(하한은 sizeRange로 -10%)
 * - 한 학기 과목 750 / 1·2학기 합산 과목 1,500 / 동아리 1,500. 학교급과 상관없음
 * 학생별로 늘리고 줄이는 것은 「다시 만들기」 지시로 함
 */
export function targetBytes(kind: Tab, w: Work): number {
  return baseBytes(kind, w);
}

/** 설정의 「쓰지 않을 말」 목록이 검사·교정에 들어갈 때의 분류 이름 */
export const AVOID_CATEGORY = '쓰지 않을 말';

export function ruleCheck(kind: Tab, w: Work, text: string): CheckResult {
  const s = settings();
  return checkText(text, {
    kind: recordKind(kind, w),
    firstSemesterText: w.survey?.firstSemester ?? '',
    // 280b: 규칙 검사의 바이트 한도도 ±10% 기준(넘으면 줄일 곳으로 잡음)
    limit: limitBytes(kind, w),
    // 쓰지 않을 말이 초안에 있으면 1단계 규칙에서 「쓰면 안 되는 말」로 잡음(확인할 곳)
    custom: [{ words: s.avoidWords, category: AVOID_CATEGORY }],
  });
}

export function fidelityOf(w: Work, s: StudentResponse): FidelityResult {
  return assessFidelity(s.answers, usedQuestions(w));
}

/** 역량 이름을 1위부터(순서가 없으면 빈 목록, 「쓰지 않음」은 뺌) */
export function compOrder(w: Work): string[] {
  const c = w.cup;
  if (!c) return [];
  const order = validOrder(c.candidates, c.order, c.play);
  const r = order && restoreRank(c.candidates.length, order, c.used);
  return r ? rankedNamesOf(c.candidates, r) : [];
}

/** AI에 보낼 문항(가림이 켜져 있으면 문항 제목도 이 반 이름을 가림). 화면·코드 검사에는 usedQuestions의 원래 제목을 씀 */
export function aiQuestions(w: Work): AiQuestion[] {
  return maskQuestions(w, usedQuestions(w).map((q) => ({ no: q.no, title: q.title, ...(q.choice ? { choice: true } : {}) })));
}

/** 문항 목록의 제목만 가림(스위치가 꺼져 있으면 그대로) */
export function maskQuestions(w: Work, qs: AiQuestion[]): AiQuestion[] {
  const t = maskTexts(w, qs.map((q) => q.title)).texts;
  return qs.map((q, i) => ({ ...q, title: t[i] ?? q.title }));
}

/**
 * 접수44: 올린 문항이 온 단원(또는 과목 기본 문항)의 역량과 살펴볼 점. 과목 탭만, 찾지 못하면 빈 목록.
 * AI가 응답 속 장면을 알아보는 단서일 뿐이고 역량 순서(compOrder)는 바꾸지 않음
 */
export function unitHintsOf(w: Work, kind: Tab = 'subj'): UnitHint[] {
  if (kind !== 'subj' || !w.survey) return [];
  const s = state();
  return unitHintsFor(usedQuestions(w), s.forms ?? [], s.formId);
}

/** AI에 보낼 설문 제목(과목·동아리 이름). 가림이 켜져 있으면 이 반 이름을 가림 */
export function aiTitle(w: Work): string {
  const t = w.survey?.title ?? '';
  return t ? (maskTexts(w, [t]).texts[0] ?? t) : t;
}

/**
 * 학생 한 명을 AI에 보낼 꼴로: 보내기 바로 앞에 그때의 가림 상태로 새로 만듦
 * (여러 명을 쓰는 도중에 가림을 켜도, 차례가 아직 오지 않은 학생은 가려서 나감). 확실한 오타는 고쳐 보냄.
 */
export function aiStudentFor(w: Work, row: number): { me: AiStudent; fixes: ReturnType<typeof fixResponseTypos>['fixes'] } | null {
  const raw = aiStudents(w).get(row);
  if (!raw) return null;
  const typo = fixResponseTypos(raw.answers);
  return { me: typo.fixes.length ? { label: raw.label, answers: typo.answers } : raw, fixes: typo.fixes };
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

/** 초안에 쓸 말투: 「이대로 쓰기」로 확정한 것만 씀. 없으면 null(옛 저장 자료의 styleGuide·고른 문장을 씀) */
export const toneOf = (w: Work): ToneDecision | null => w.pairs?.applied ?? null;

/** 초안을 만들 때의 앞 단계 기준(쓴 문항·역량 순서·말투)을 짧은 지문으로 만듦 */
export function draftBasisKey(w: Work): string {
  const t = toneOf(w);
  const tonePart = t
    ? { r: t.requests, rules: t.rules.map((x) => [x.axis, x.side, x.rule]), s: t.samples.map((x) => x.text) }
    : { g: w.styleGuide, c: w.expr?.chosen ?? [], r: w.expr?.requests ?? [] };
  const src = JSON.stringify([usedQuestions(w).map((q) => [q.no, q.title]), compOrder(w), tonePart]);
  let h = 5381;
  for (let i = 0; i < src.length; i++) h = ((h * 33) ^ src.charCodeAt(i)) >>> 0;
  return `${src.length}-${h.toString(36)}`;
}

/** 초안 기준 지문이 있고 지금 앞 단계 기준과 다르면 true(지문이 없는 옛 초안은 표시하지 않음) */
export function isDraftStale(w: Work, st: StudentWork | undefined): boolean {
  return !!st?.draft?.trim() && !!st.basisKey && st.basisKey !== draftBasisKey(w);
}

/** 말투의 본보기 문장: 정한 말투가 있으면 거기서 고른 문장, 없으면 예전 표현 월드컵에서 고른 문장 */
export const styleSamples = (w: Work): string[] => toneOf(w)?.samples.map((s) => s.text) ?? [...(w.expr?.chosen ?? [])];

/** 정한 말투를 AI에 보낼 꼴로: 고친 말이나 문장에 이 반 이름이 있으면 가림. 같은 반이면 모든 학생에게 같은 글이 됨 */
export function toneForAi(w: Work): ToneDecision | undefined {
  const d = toneOf(w);
  if (!d) return undefined;
  const all = [...d.requests, ...d.rules.map((r) => r.rule), ...d.samples.map((s) => s.text), ...d.rejected.map((s) => s.text)];
  const t = maskTexts(w, all).texts;
  let i = 0;
  const next = (): string => t[i++]!;
  return {
    ...d,
    requests: d.requests.map(next),
    rules: d.rules.map((r) => ({ ...r, rule: next() })),
    samples: d.samples.map((s) => ({ ...s, text: next() })),
    rejected: d.rejected.map((s) => ({ ...s, text: next() })),
  };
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
/** 학생별로 AI가 무엇을 언제부터 하는지(진행 표시의 문구·지난 시간) */
export type LoadWhat = Exclude<DraftStage, 'write'> | 'queue' | 'draft' | 'redo' | 'review' | 'polish';

/**
 * 동시에 초안을 쓰는 학생 수. 내 컴퓨터 연결(serve.ts LocalBridge)은 AI를 한 번에 3개까지 부르고 먼저 온 요청부터 보냄.
 * 학생마다 「초안 만들기」를 10명 눌러 10명이 함께 돌면, 학생마다 네댓 번 부르는 단계가 서로 번갈아 줄을 서서
 * 모든 학생이 끝 무렵에 한꺼번에 끝남(첫 초안이 3~4분 뒤). 학생 단위로 줄을 세우면 먼저 누른 학생부터 1분 남짓에 나옴
 */
export const DRAFT_SEATS = 3;

/** 학생 단위 자리. 자리가 없으면 먼저 기다린 학생부터 들어감 */
export class Seats {
  private used = 0;
  private waiting: (() => void)[] = [];
  constructor(private readonly size: number) {}
  /** 자리를 얻을 때까지 기다림. 기다려야 하면 onWait를 한 번 부름 */
  async take(onWait?: () => void): Promise<void> {
    if (this.used < this.size) {
      this.used++;
      return;
    }
    onWait?.();
    await new Promise<void>((r) => this.waiting.push(r));
  }
  /** 자리를 비움. 기다리는 학생이 있으면 그 자리를 바로 넘김 */
  leave(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.used = Math.max(0, this.used - 1);
  }
  get busy(): number {
    return this.used;
  }
  get queued(): number {
    return this.waiting.length;
  }
}
export const draftSeats = new Seats(DRAFT_SEATS);
/** 이 작업이 아직 열려 있는가(닫거나 다른 작업을 열거나 휴지통에 넣으면 상태가 통째로 바뀜) */
export const workAlive = (w: Work): boolean => Object.values(state().works).includes(w);
export interface LoadInfo {
  what: LoadWhat;
  since: number;
}
const loadingInfo = new WeakMap<Work, Map<number, LoadInfo>>();
export interface Batch {
  running: boolean;
  /** 차례가 끝난 학생 수(초안을 받았든 오류가 났든) */
  done: number;
  total: number;
  /** 그 가운데 오류로 초안을 받지 못한 학생 수. 한 학생이 오류여도 나머지는 계속 씀 */
  failed?: number;
  /** AI를 더 부를 수 없어(키 없음·사용량 다 씀) 남은 학생을 쓰지 않고 멈췄는지 */
  stopped?: boolean;
  /** 시작 시각(ms) */
  since?: number;
}
const batches = new WeakMap<Work, Batch>();

export const isLoading = (w: Work, row: number): boolean => loadingRows.get(w)?.has(row) ?? false;
export const batchOf = (w: Work): Batch => batches.get(w) ?? { running: false, done: 0, total: 0 };
export const loadInfo = (w: Work, row: number): LoadInfo | undefined => loadingInfo.get(w)?.get(row);
/** 같은 일 안에서 단계가 바뀜(쓰기 → 검수 → 다듬기). 지난 시간은 0으로 되돌리지 않고 이어 셈 */
function setPhase(w: Work, row: number, what: LoadWhat): void {
  const info = loadingInfo.get(w)?.get(row);
  if (info && info.what !== what) {
    info.what = what;
    listener(w, row);
  }
}

function setLoading(w: Work, row: number, v: boolean, what: LoadWhat = 'draft'): void {
  let set = loadingRows.get(w);
  if (!set) loadingRows.set(w, (set = new Set()));
  let info = loadingInfo.get(w);
  if (!info) loadingInfo.set(w, (info = new Map()));
  if (v) {
    set.add(row);
    info.set(row, { what, since: Date.now() });
  } else {
    set.delete(row);
    info.delete(row);
  }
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

export { ACTIVITY_PRESET_DATA, CLUB_ACTIVITY_PRESET_DATA };

/** 탭별 기본 활동 목록 데이터 */
export const activityPresetData = (kind: Tab = 'subj'): readonly { name: string; common: boolean }[] =>
  kind === 'club' ? CLUB_ACTIVITY_PRESET_DATA : ACTIVITY_PRESET_DATA;

/**
 * 「모든 학생 공통」으로 켠 활동(지금 목록에 있는 것만, 목록 순서).
 * 한 번도 정하지 않은 작업(264 이전 저장본)은 그때 기본값(LEGACY_SUBJ_COMMON)에서 공통인 활동마다, 그 활동을 따로 체크한 학생이
 * 한 명도 없거나 전원이면 공통으로 보고, 일부만 체크했으면 공통이 아닌 것으로 봄(개별 체크를 그대로 둠)
 */
export function commonActivities(w: Work, kind: Tab = 'subj'): string[] {
  const list = w.activities ?? [];
  if (Array.isArray(w.commonActivities)) {
    const set = new Set(w.commonActivities);
    return list.filter((a) => set.has(a));
  }
  // 264 이전 저장본: 그때 기본값(과목은 발표·보고서 제출 공통)으로 봄. 새 작업은 올릴 때 빈 목록이 적혀 여기에 오지 않음
  const legacy = new Set(kind === 'club' ? [] : LEGACY_SUBJ_COMMON);
  const rows = (w.survey?.detected.students ?? []).map((s) => String(s.row));
  const checks = rows.map((r) => w.students[r]?.activityChecks ?? []);
  return list.filter((a) => {
    if (!legacy.has(a)) return false;
    const n = checks.filter((c) => c.includes(a)).length;
    return n === 0 || n === rows.length;
  });
}

/** 공통 표시를 한 번도 정하지 않은 작업이면 지금 보이는 공통 여부를 그대로 적어 둠(학생 체크가 바뀌어도 공통 여부가 저절로 바뀌지 않게) */
function fixCommon(w: Work): void {
  if (!Array.isArray(w.commonActivities)) w.commonActivities = commonActivities(w);
}

/** 수업 활동 목록을 바꿈(빈 것·겹치는 것 뺌). 목록에서 빠진 활동은 학생 체크·공통 표시에서도 뺌 */
export function setActivities(w: Work, names: string[]): void {
  update(() => {
    const list = cleanNames(names);
    fixCommon(w);
    if (list.length) w.activities = list;
    else delete w.activities;
    w.commonActivities = (w.commonActivities ?? []).filter((a) => list.includes(a));
    for (const st of Object.values(w.students)) {
      for (const key of ['activityChecks', 'activityOff'] as const) {
        const cur = st[key];
        if (!cur) continue;
        const kept = cur.filter((a) => list.includes(a));
        if (kept.length) st[key] = kept;
        else delete st[key];
      }
    }
  });
}

/**
 * 활동 하나의 「모든 학생 공통」을 켜고 끔. 켜면 학생별로 끈 학생을 뺀 모두가 체크되고,
 * 끄면 학생별로 따로 체크한 것만 남음. 선생님이 끈 학생(결석 등)은 켜고 끄는 사이에 저절로 참여로 돌아오지 않음
 */
export function setActivityCommon(w: Work, name: string, on: boolean): void {
  if (!(w.activities ?? []).includes(name)) return;
  update(() => {
    const cur = commonActivities(w).filter((a) => a !== name);
    const next = on ? [...cur, name] : cur;
    w.commonActivities = (w.activities ?? []).filter((a) => next.includes(a));
  });
}

/** 한 학생의 실제 참여 활동(목록 순서): 공통 활동은 끈 것만 빼고, 나머지는 체크한 것만 */
export function studentActivities(w: Work, st: StudentWork | undefined): string[] {
  const common = new Set(commonActivities(w));
  const on = st?.activityChecks ?? [];
  const off = st?.activityOff ?? [];
  return (w.activities ?? []).filter((a) => (common.has(a) ? !off.includes(a) : on.includes(a)));
}

/**
 * 한 학생의 활동 참여 체크를 켜고 끔(목록에 있는 활동만). 공통 활동은 이 학생만 빼거나 되돌림.
 * 공통 활동에서 끌 때는 따로 체크한 기록도 지워, 공통을 꺼도 이 학생이 다시 참여로 돌아오지 않게 함.
 * 공통이 아닌 활동을 켤 때는 끈 기록을 지워, 나중에 공통을 켜도 빠지지 않게 함
 */
export function toggleActivityCheck(w: Work, row: number, name: string): void {
  if (!(w.activities ?? []).includes(name)) return;
  update(() => {
    fixCommon(w);
    const common = commonActivities(w).includes(name);
    const st = student(w, row);
    const set = (key: 'activityChecks' | 'activityOff', next: string[]): void => {
      if (next.length) st[key] = (w.activities ?? []).filter((a) => next.includes(a));
      else delete st[key];
    };
    const on = st.activityChecks ?? [];
    const off = st.activityOff ?? [];
    if (common) {
      if (off.includes(name)) set('activityOff', off.filter((a) => a !== name));
      else {
        set('activityOff', [...off, name]);
        set('activityChecks', on.filter((a) => a !== name));
      }
    } else if (on.includes(name)) {
      set('activityChecks', on.filter((a) => a !== name));
    } else {
      set('activityChecks', [...on, name]);
      set('activityOff', off.filter((a) => a !== name));
    }
  });
}

/** 초안에 넘길 이 학생의 체크된 활동(지금 목록에 있는 것만, 목록 순서) */
export function checkedActivities(w: Work, row: number): string[] {
  return studentActivities(w, w.students[String(row)]);
}

/** 체크된 활동 가운데 이 학생 답에 붙일 수 있는 것(답에 드러났거나, 주제가 정해지지 않은 발표·보고서 제출). 과목 세특 글에는 이것만 씀(소유자 결정 2026-12-21). 동아리 탭은 체크한 그대로 */
/** 이 학생의 문항·답(활동 근거를 찾을 때 씀). 학생이 없으면 null */
function answeredOf(w: Work, row: number): AnsweredQuestion[] | null {
  const me = w.survey?.detected.students.find((s) => s.row === row);
  if (!me) return null;
  return usedQuestions(w).map((q) => ({ no: q.no, title: q.title, answer: me.answers[q.no] ?? '', ...(q.choice ? { choice: true } : {}) }));
}

export function answeredActivities(w: Work, row: number, kind: Tab = 'subj'): string[] {
  if (kind === 'club') return checkedActivities(w, row);
  const answered = answeredOf(w, row);
  if (!answered) return [];
  // 접수39·44: 단원 3칸 설문에서 이 학생이 고른 활동(최대 2개, 기타에 쓴 글 포함)은 체크하지 않아도 이 학생의 수업 활동
  const checked = checkedActivities(w, row);
  const known = w.activities ?? [];
  return groundedActivities([...checked, ...chosenActivities(answered, known).filter((a) => !checked.includes(a))], answered, known);
}

/**
 * 접수42·43 남은 위험 1: answeredActivities 가운데 학생 답에 근거가 없어 「쓸 수 있음」만인 활동(발표·보고서 제출).
 * 한 번에 쓰기 길의 「활동이 하나도 없음」 검사와 수단 계획 1순위는 이것을 「꼭 하나」로 세지 않음. 동아리는 해당 없음
 */
export function optionalActivities(w: Work, row: number, kind: Tab = 'subj'): string[] {
  if (kind === 'club') return [];
  const answered = answeredOf(w, row);
  return answered ? optionalOpenActivities(answeredActivities(w, row, kind), answered) : [];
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

/** 273a2: 다시 만들기 결과가 「답이 모자람」이라 앞 초안을 남긴 학생에게 보이는 한 줄 */
export const KEPT_DRAFT_NOTE = '다시 만들어 보았지만 답이 모자라 앞 초안을 그대로 두었습니다. 학생 응답과 비교하여 읽어 보고, 필요하면 직접 고쳐 주세요.';

/** 다시 만들기가 「답이 모자람」으로 끝났는데 앞 초안이 남아 있음(runDraft의 enough:false는 초안을 지우지 않음) */
export const keptAfterThin = (st: StudentWork | undefined): boolean => st?.status === '근거 부족' && !!st.draft?.trim();
export const POLISH_CALL_BUDGET = maxAttempts(polishTask);
/** 검수에 걸리면 자동 수정 → 재검수를 되풀이하는 최대 횟수(7-6). 넘으면 남은 것은 선생님 확인으로 남김 */
export const MAX_FIX_ROUNDS = 2;
/**
 * 학생당 AI 호출 수 상한(초안·재시도·검수·자동 수정·재검수 합산, 실제 프로바이더 호출 수).
 * = 초안 + 첫 검수 + 자동 수정 횟수 × (교정 + 재검수). 상한에 닿으면 추가 호출 없이 남은 것을 선생님 확인으로 남김
 */
export const MAX_AI_CALLS_PER_STUDENT = DRAFT_CALL_BUDGET + REVIEW_CALL_BUDGET + MAX_FIX_ROUNDS * (POLISH_CALL_BUDGET + REVIEW_CALL_BUDGET);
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
  reviewIssues: ReviewNote[];
  samples: string[];
  customBanned: { words: string[]; category: string }[];
  /** 이 학생에게 체크된 수업 활동(가림을 거친 것). 활동 반영 지적을 고칠 때와 교정 검사에 씀 */
  classActivities?: string[];
  /** 4회차: 목표 분량(허용 -10%~나이스 한도)과 수단 계획 */
  targetBytes?: number;
  meansPlan?: MeansPlan;
}

/** 교정에 넘기는 검수 지적 한 줄 */
type ReviewNote = { stage: 2 | 3; quote: string; message: string; basis?: string };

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

/** 전화번호, 전자우편, 가림에 쓰는 이름표 */
const PERSONAL_RE = /01\d[-\s]?\d{3,4}[-\s]?\d{4}|[\w.+-]+@[\w-]+\.\w+|(?<![가-힣])학생 [A-Z]{1,2}(?![A-Za-z])/;

/** 다듬지 못한 글을 그대로 남기면 안 되는가: 쓰면 안 되는 말이나 이 반 이름, 개인정보가 들어 있음 */
export function unsafeToKeep(kind: Tab, w: Work, text: string): boolean {
  if (ruleCheck(kind, w, text).issues.some((i) => i.kind === 'banned' || i.kind === 'custom')) return true;
  if (PERSONAL_RE.test(text) || w.survey?.detected.students.some((s) => s.studentId.trim() && text.includes(s.studentId.trim()))) return true;
  // 가림을 꺼 둔 반이어도 이름은 봄
  return maskTexts({ ...w, mask: true }, [text]).texts[0] !== text;
}

/**
 * AI가 쓴 글에 이 학생이 아닌 사람의 이름이 남았는지(명단 대조 + 명단 밖 이름 꼴).
 * 가림을 되돌린 뒤 다른 학생 이름이 들어가거나, 응답 속 명단 밖 친구 이름을 옮겨 쓴 글을 받지 않으려고 씀.
 */
/** 이름 검사에 넘길 이 학생의 기준(주인, 원래 응답, 선생님이 「보통 낱말」로 확인한 말) */
export function leakOptsOf(w: Work, row: number): LeakOptions {
  const me = w.survey?.detected.students.find((s) => s.row === row);
  return { selfRow: row, sourceTexts: me ? Object.values(me.answers) : [], plainWords: w.plainWords ?? [] };
}

export function nameLeaksOf(w: Work, row: number, text: string): NameLeak[] {
  return findNameLeaks(text, w.survey?.detected, leakOptsOf(w, row));
}

/** 48-10: 사람 이름인지 애매한 말(「표준어하고」의 「표준어」 등). 문장은 빼지 않고 가림표로 가린 뒤 선생님 확인으로 올림 */
export function nameDoubtsOf(w: Work, row: number, text: string): NameLeak[] {
  return findNameDoubts(text, w.survey?.detected, leakOptsOf(w, row));
}

/** 48-10(코덱스 검토): 선생님이 확인하기 전까지 애매한 이름 후보를 가림표(「표○○」)로 바꾼 글 */
export function maskDoubtsOf(w: Work, row: number, text: string): string {
  return maskDoubtWords(text, w.survey?.detected, leakOptsOf(w, row));
}

/** 48-10: 이 글에 남은 애매한 이름 후보의 가림표와 몇째 문장인지(원래 말은 보이지 않음) */
export function heldDoubtsOf(w: Work, row: number, text: string): { mask: string; sentenceNos: number[] }[] {
  const det = w.survey?.detected;
  const opts = leakOptsOf(w, row);
  const masked = maskDoubtWords(text, det, opts);
  const parts = masked.split(/(?<=[.!?。])\s+/).map((p) => p.trim()).filter(Boolean);
  return heldDoubtMasks(text, det, opts).map((mask) => ({
    mask,
    sentenceNos: parts.flatMap((p, i) => (p.split(mask).some((seg, k) => k > 0 && !/^[0-9]/.test(seg)) ? [i + 1] : [])),
  }));
}

/** 48-10: 애매한 이름 후보를 선생님에게 물을 말(원래 말 대신 가림표와 자리만) */
export const nameDoubtReason = (mask: string, sentenceNos: readonly number[] = []): string =>
  `사람 이름인지 확인: 「${mask}」${sentenceNos.length ? `(${sentenceNos.join(', ')}번째 문장)` : ''} — 사람 이름이면 그 자리를 지워 주세요. 흔한 낱말이면 「보통 낱말」을 누르면 원래 말로 돌아옵니다.`;

/**
 * 48-10: 선생님이 가림표의 말을 「보통 낱말」로 확인함. 이 반 모든 학생의 초안에서 그 말의 가림표를 원래 말로 되돌리고,
 * 앞으로는 이름 후보로 보지 않음. 되돌린 말을 돌려줌(가림표를 응답에서 찾지 못하면 '')
 */
export function confirmPlainWord(w: Work, row: number, mask: string): string {
  const det = w.survey?.detected;
  const word = doubtWordOf(mask, det, leakOptsOf(w, row));
  if (!word) return '';
  for (const [key, st] of Object.entries(w.students)) {
    const r = Number(key);
    if (!Number.isInteger(r)) continue;
    const mine = doubtMasks(det, leakOptsOf(w, r)).find((x) => x.word === word);
    if (mine && st.draft.includes(mine.mask)) st.draft = unmaskDoubtWord(st.draft, mine.mask, word);
  }
  w.plainWords = [...new Set([...(w.plainWords ?? []), word])];
  return word;
}

/**
 * 264: 이름으로 보이는 말이 든 문장만 빼고 남은 글. 뺀 뒤에도 이름 검사에 걸리지 않을 때만 돌려줌(아니면 null).
 * 잡힌 말은 화면·저장본에 남기지 않고 이 컴퓨터의 개발자 도구 콘솔(로컬 진단)에만 남김
 */
export function dropLeakSentences(w: Work, row: number, text: string): { text: string; dropped: number } | null {
  const leaks = nameLeaksOf(w, row, text);
  if (!leaks.length) return { text, dropped: 0 };
  // 문장 끝 부호를 살려 나눔(뺀 뒤 남은 문장을 그대로 이어 붙임)
  const parts = text.split(/(?<=[.!?。])\s+/).map((p) => p.trim()).filter(Boolean);
  const kept = parts.filter((p) => !leaks.some((l) => p.includes(l.text)));
  const next = kept.join(' ').trim();
  const dropped = parts.length - kept.length;
  // 로컬 진단: 어떤 말이 어떤 판정으로 잡혔는지(학생 줄 번호와 함께). 저장·내보내기에는 들어가지 않음
  try {
    console.info('[이름 검사] 줄', row, leaks.map((l) => `${l.kind}:${l.text}`).join(', '), `문장 ${dropped}개 뺌`);
  } catch {
    // 콘솔이 없는 환경
  }
  if (!next || !kept.length || nameLeaksOf(w, row, next).length) return null;
  return { text: next, dropped };
}

/** 268a: 이름 문장을 빼고 남은 글이 이 비율(목표 대비) 밑이면 뺀 자리만 다시 쓰게 한 번 더 받음 */
export const LEAK_REWRITE_FLOOR = 0.9;

/** 268a: 이름으로 보이는 말이 든 문장 번호(1부터, dropLeakSentences와 같은 나눔) */
export function leakSentenceNos(w: Work, row: number, text: string): number[] {
  const leaks = nameLeaksOf(w, row, text);
  const parts = text.split(/(?<=[.!?。])\s+/).map((p) => p.trim()).filter(Boolean);
  return parts.flatMap((p, i) => (leaks.some((l) => p.includes(l.text)) ? [i + 1] : []));
}

/** 268a: 다시 받은 글이 이름 문장 자리만 바꾸고 나머지 문장은 글자 그대로 두었는가 */
export function onlyLeakSlotsChanged(before: string, after: string, leakNos: readonly number[]): boolean {
  const parts = before.split(/(?<=[.!?。])\s+/).map((p) => p.trim()).filter(Boolean);
  return parts.every((p, i) => leakNos.includes(i + 1) || after.includes(p));
}

/**
 * 268e: 다시 받기 전에 이름 검사로 잡힌 말(명단 밖 이름·짐작 후보 포함)을 이름표로 바꿈.
 * maskTexts는 명단과 호칭 꼴만 가리므로 그 밖의 잡힌 말이 AI로 나가지 않게 함. 가림 설정과 상관없이 늘 바꿈.
 * 이름표(「인물N」)는 가림표와 겹치지 않는 번호를 쓰고 되돌리지 않음 — 다시 받은 글에 남으면 이름 검사(label)가 잡음
 */
export function hideLeakWords(texts: readonly string[], words: readonly string[], taken: ReadonlySet<string> = new Set()): string[] {
  const uniq = [...new Set(words.map((x) => x.trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!uniq.length) return [...texts];
  const labels: string[] = [];
  for (let n = 1; labels.length < uniq.length; n++) if (!taken.has(`인물${n}`)) labels.push(`인물${n}`);
  return texts.map((t) => uniq.reduce((acc, word, i) => acc.split(word).join(labels[i]!), t));
}

/** 268a: 뺀 자리만 다시 쓰게 할 때 AI에 보낼 말. 이름 자체는 보내지 않음 */
export const leakRewriteNote = (nos: readonly number[]): string =>
  `개인정보: ${nos.join(', ')}번 문장에 다른 사람 이름으로 보이는 말이 있음 — 그 문장만 사람 이름 없이(주어 없이) 같은 내용으로 다시 쓰고, 나머지 문장은 글자 그대로 둘 것. 응답에 없는 말을 보태지 않음`;

/** 이름이 남은 글을 받지 않았을 때 선생님에게 보일 말(이름은 적지 않음) */
export const NAME_LEAK_MESSAGE = '초안에 다른 사람 이름으로 보이는 말이 있어 받지 않았습니다. 「다시 만들기」를 눌러 주세요.';
/** 이름으로 보이는 말이 든 문장을 빼고 받았을 때 선생님에게 보일 말(그 말은 적지 않음) */
const LEAK_DROPPED_HEAD = '다른 사람 이름으로 보이는 말이 든 문장';
export const leakDroppedNote = (n: number): string => `${LEAK_DROPPED_HEAD} ${n}개를 빼고 저장했습니다. 빠진 내용이 필요하면 직접 넣어 주세요.`;
/** AI에 고쳐 달라고 보낼 말. 이름 자체는 보내지 않음 */
const NAME_LEAK_FIX = '개인정보: 다른 사람의 이름이나 「학생 B」 같은 이름표가 들어 있음 — 사람 이름을 모두 빼고 주어 없이 쓸 것';

function formatCodeBlocks(
  kind: Tab,
  w: Work,
  text: string,
  samples: string[],
  activities?: string[],
  questionTexts?: string[],
  /** 4회차: 분량(-10%~나이스 한도)·수단 순위 막음까지 볼 때 */
  owner?: { top: boolean; target: number; material: number; limit?: number },
  /** 이 학생 줄 번호. 주면 다른 사람 이름이 남았는지도 봄 */
  row?: number,
): { blocks: string[]; warns: QualityIssue[]; ruleBlocks: number; leaks: number } {
  const res = ruleCheck(kind, w, text);
  const leaks = row === undefined ? 0 : nameLeaksOf(w, row, text).length;
  const q = checkQuality(text, { samples, activities, questionTexts });
  const blocks = [
    ...res.issues.map((i) => `코드 검사(${i.kind}): 「${i.text}」 ${i.rule}`),
    ...q.filter((x) => x.level === 'block').map((x) => `${x.sentenceNo}번 문장(${x.id}): ${x.reason}`),
    // 7-9(라): 짧은 문장도 자동 수정 대상
    ...shortSentenceIssues(text).map((x) => `${x.sentenceNo}번 문장(${x.id}): ${x.reason}`),
    ...(owner ? ownerBlocks(kind, text, activities ?? [], owner) : []),
    ...(leaks ? [NAME_LEAK_FIX] : []),
  ];
  const warns = q.filter((x) => x.level === 'warn');
  return { blocks, warns, ruleBlocks: res.issues.length + (leaks ? 1 : 0), leaks };
}

/** 4회차 소유자 결정의 막음: 분량(-10%~나이스 한도), 과목 탭의 같은 순위 수단 중복, 상위권 밖 문제 만들기(동아리 탭은 수단 순위 미적용) */
function ownerBlocks(kind: Tab, text: string, acts: string[], o: { top: boolean; target: number; material: number; limit?: number }): string[] {
  const size = sizeFixable(niceBytes(text), o.target, o.material, o.limit) ? sizeReason(niceBytes(text), o.target, o.limit) : null;
  const means = kind === 'club' || !acts.length ? [] : meansProblems(text, acts, o.top).block.map((b) => `수단 순위: ${b}`);
  return [...(size ? [`분량: ${size}`] : []), ...means];
}

/** 4회차: 응답이 아주 알찬 학생(반 상위권)인가. 짧은 답 문항을 뺀 쓰는 문항 응답으로 셈 */
export function isTopStudent(w: Work, row: number): boolean {
  const det = w.survey?.detected;
  if (!det) return false;
  const nos = usedQuestions(w).filter((q) => !q.short).map((q) => q.no);
  const score = (s: StudentResponse): number => richnessScore(nos.map((n) => s.answers[n] ?? ''));
  const me = det.students.find((s) => s.row === row);
  return !!me && isTopRich(score(me), det.students.map(score));
}

/** 4회차: 이 학생의 수단 계획(체크된 활동 기준, 과목 탭 전용. 동아리 탭에서는 쓰지 않음) */
export function meansPlanOf(w: Work, row: number): MeansPlan;
export function meansPlanOf(w: Work, row: number, kind: 'subj'): MeansPlan;
export function meansPlanOf(w: Work, row: number, kind: 'club'): undefined;
export function meansPlanOf(w: Work, row: number, kind: Tab): MeansPlan | undefined;
export function meansPlanOf(w: Work, row: number, kind: Tab = 'subj'): MeansPlan | undefined {
  if (kind === 'club') return undefined;
  return planMeans(answeredActivities(w, row), row, isTopStudent(w, row), optionalActivities(w, row));
}

/**
 * 학생 한 명 초안(재시도) → 1차 코드 검사 → 2·3단계 검수 → 걸린 것이 있으면 자동 수정 → 코드 검사·재검수를
 * 통과할 때까지 되풀이(MAX_FIX_ROUNDS·호출 상한 안). 못 고친 것은 reviewSummary가 선생님 확인으로 보임.
 * 돌려주는 값: AI를 더 부를 수 없으면(키 없음·모두 막힘) false
 */
/** 다시 다듬지 못한 채 남긴 초안인가 */
export const isUnpolished = (st: StudentWork | undefined): boolean => !!st?.draft.trim() && !!st.draftWarnings?.includes(UNPOLISHED_NOTE);
/** 자동 수정이나 선생님 손으로 고친 뒤에는 표시를 뗌 */
export function clearUnpolished(st: StudentWork): void {
  if (!st.draftWarnings?.includes(UNPOLISHED_NOTE)) return;
  const rest = st.draftWarnings.filter((x) => x !== UNPOLISHED_NOTE);
  if (rest.length) st.draftWarnings = rest;
  else delete st.draftWarnings;
}

export interface RunDraftOptions {
  /**
   * 전체 초안처럼 빈 학생만 채울 때: 기다리는 동안이나 AI가 쓰는 동안 선생님이 글을 넣었으면
   * 그 글을 덮지 않고 이 학생은 건너뜀
   */
  keepExisting?: boolean;
}

export async function runDraft(kind: Tab, w: Work, row: number, opts: RunDraftOptions = {}): Promise<boolean> {
  const src = w.survey?.detected.students.find((s) => s.row === row);
  if (!src || isLoading(w, row) || noRoom(kind, w) || clubNameMissing(kind, w)) return true;
  /** 빈 학생만 채우는데 이미 글이 있음(선생님이 쓰거나 고친 글) */
  const filled = (): boolean => !!opts.keepExisting && !!w.students[String(row)]?.draft?.trim();
  if (filled()) return true;
  if (shouldSkipDraft(fidelityOf(w, src))) {
    update(() => void (student(w, row).status = '근거 부족'));
    listener(w, row);
    return true;
  }
  if (demoBlocked(w, row)) {
    update(() => void (student(w, row).error = DEMO_LIMIT_MESSAGE));
    listener(w, row);
    return true;
  }
  // 4-38: 학번·이름 가림(maskSurvey) 뒤에 확실한 오타만 교정해 가림과 충돌·개인정보 유출 없이 AI에 보냄
  const first = aiStudentFor(w, row);
  if (!first) return true;
  const typoRes = { fixes: first.fixes };
  /** 보낼 때마다 그때의 가림 상태로 다시 만듦(쓰는 도중에 가림을 켜도 다음 요청부터 가려서 나감) */
  const meNow = (): AiStudent => aiStudentFor(w, row)?.me ?? first.me;
  update(() => {
    const st = student(w, row);
    if (typoRes.fixes.length) st.typoFixes = typoRes.fixes;
    else delete st.typoFixes;
  });
  const hadDraft = !!student(w, row).draft;
  setLoading(w, row, true, hadDraft ? 'redo' : 'draft');
  listener(w, row);
  let ok = true;
  let seated = false;
  try {
    // 입력칸의 지시를 이 학생 지시 목록 끝에 쌓음(같은 지시를 잇달아 다시 쌓지는 않음).
    // 누른 그 자리에서 끝내야 묶음 다시 만들기가 입력칸을 비울 수 있어 기다리기 전에 함
    update(() => commitInstruction(student(w, row)));
    // 한꺼번에 여러 학생을 누르면 먼저 누른 학생부터 차례로 씀(draftSeats 참고)
    const openAtClick = workAlive(w);
    await draftSeats.take(() => setPhase(w, row, 'queue'));
    seated = true;
    // 기다리는 동안 작업을 닫거나 휴지통에 넣었으면(누를 때 열려 있던 작업이 이제 없으면) AI를 부르지 않고 자리를 돌려줌
    if (openAtClick && !workAlive(w)) return false;
    // 자리를 기다리는 동안 선생님이 글을 넣었으면 부르지 않음
    if (filled()) return true;
    setPhase(w, row, hadDraft ? 'redo' : 'draft');
    // 아래 재료(활동 체크, 지시, 말투, 고른 문장)는 자리를 받은 뒤 한 번에 읽음. 기다리는 동안 바꾼 것까지 함께 씀
    // 코드 검사(문항 문구를 베꼈는지)는 원래 제목으로, AI에 보내는 문항은 보낼 때 가림
    const questionTexts = usedQuestions(w).map((q) => q.title);
    const checkedActs = checkedActivities(w, row);
    const shownActs = answeredActivities(w, row, kind);
    const plan = meansPlanOf(w, row, kind);
    // 분량 부족은 학생 응답(바이트)이 목표 이상일 때만 다시 씀(모자라면 선생님 확인으로 남김)
    // 새 말투로 쓸 때는 보기에서 고른 답을 빼고 직접 쓴 답만 셈(고른 문구로 분량을 채우지 않게)
    const chosenNos = new Set(toneOf(w) ? usedQuestions(w).filter((q) => isPick(q)).map((q) => q.no) : []);
    const material = niceBytes(Object.entries(first.me.answers).filter(([no]) => !chosenNos.has(Number(no))).map(([, a]) => a).join(' '));
    const owner = { top: plan?.top ?? false, target: targetBytes(kind, w), material, limit: limitBytes(kind, w) };
    const st0 = student(w, row);
    const samples = styleSamples(w);
    const hasTone = !!toneOf(w);
    const basisKey = draftBasisKey(w);
    const instructions0 = [...st0.instructions];
    /** AI에 보낼 꼴. 부를 때마다 그때의 가림 상태로 다시 만듦 */
    const reqArgs = () => ({
      kind,
      title: aiTitle(w),
      questions: aiQuestions(w),
      student: meNow(),
      order: compOrder(w),
      // 말투 지침에도 선생님 요청에서 온 이름이 들어 있을 수 있어 같은 가림을 거침
      styleGuide: hasTone ? '' : (maskTexts(w, [w.styleGuide]).texts[0] ?? ''),
      targetBytes: targetBytes(kind, w),
      limitBytes: limitBytes(kind, w),
      // 고른 표현에도 이 반 이름이 들어 있을 수 있어 같은 가림을 거침(코드 검사에는 원래 글)
      samples: maskTexts(w, samples).texts,
      // 새로 정한 말투가 있으면 고친 말은 그 안에 있음(예전 표현 월드컵의 요청은 함께 물러남)
      requests: hasTone ? [] : maskTexts(w, [...(w.expr?.requests ?? [])]).texts,
      tone: toneForAi(w),
      instructions: maskTexts(w, instructions0).texts,
      // 활동 이름도 요청 글과 같이 가림을 거침(이름에 학생 이름이 들어 있어도 나가지 않게)
      // 7-9(다): 학생마다 수단이 섞이도록 목록 순서를 줄 번호만큼 돌려 보냄
      classActivities: maskTexts(w, rotateActivities(shownActs, row)).texts,
      meansPlan: plan,
      unitHints: unitHintsOf(w, kind),
      onPhase: (stage: DraftStage) => setPhase(w, row, stage === 'write' ? (hadDraft ? 'redo' : 'draft') : stage),
    });

    let callsUsed = 0;
    let out = await ai().draft({ ...reqArgs(), maxCalls: DRAFT_CALL_BUDGET });
    callsUsed += callsOf(out);

    // 다듬는 중에 끊겨 먼저 받은 글이면, 남겨도 되는 글일 때만 씀. 아니면 지금까지처럼 오류
    if (out.rescued !== undefined && unsafeToKeep(kind, w, out.draft)) throw new Error(out.rescued || '실패');

    if (!out.enough) {
      update(() => {
        const st = student(w, row);
        st.status = '근거 부족';
        st.error = '';
        // 254: 막힌 이유(AI가 왜 쓰지 못했는지)가 오면 화면에 보이게 남기고, 없으면 앞 초안의 경고를 지움
        if (out.warnings?.length) st.draftWarnings = [...out.warnings];
        else delete st.draftWarnings;
      });
    } else {
      let check1 = formatCodeBlocks(kind, w, out.draft, samples, checkedActs, questionTexts, owner, row);
      for (
        let retry = 0;
        // 바깥 재시도는 초안 예산이 남았을 때만(안쪽 재시도로 예산을 다 썼으면 중복해서 다시 부르지 않음)
        !isMock() && !out.staged && out.rescued === undefined && retry < MAX_DRAFT_CODE_RETRIES && check1.ruleBlocks > 0 && callsUsed < DRAFT_CALL_BUDGET;
        retry++
      ) {
        const fixNote = `다음 문장 품질 위반을 고쳐 다시 작성할 것: ${check1.blocks.join(' / ')}`;
        const args = reqArgs();
        const nextOut = await ai().draft({ ...args, instructions: [...args.instructions, maskTexts(w, [fixNote]).texts[0] ?? fixNote], maxCalls: DRAFT_CALL_BUDGET - callsUsed });
        callsUsed += callsOf(nextOut);
        if (nextOut.rescued !== undefined && unsafeToKeep(kind, w, nextOut.draft)) throw new Error(nextOut.rescued || '실패');
        if (nextOut.enough && nextOut.draft.trim()) {
          out = nextOut;
          check1 = formatCodeBlocks(kind, w, out.draft, samples, checkedActs, questionTexts, owner, row);
        } else {
          break;
        }
      }

      // 다른 사람 이름이 남은 글(고쳐 쓰게 한 뒤에도 남아 있으면): 그 말이 든 문장만 빼서 이름이 하나도 남지 않으면 그 글을 받고,
      // 빼도 남거나 남는 글이 없으면 받지 않음(전에 있던 글은 그대로 둠). 264
      let leakDropped = 0;
      if (check1.leaks > 0) {
        const kinds = leakKinds(nameLeaksOf(w, row, out.draft));
        let cut = dropLeakSentences(w, row, out.draft);
        let regenerated = false;
        // 268a: 빼고 남은 글이 하한(목표의 90%) 밑이거나 남는 글이 없으면, 뺀 문장 자리만 이름 없이 다시 쓰게 한 번 더 받음.
        // 다시 받은 글도 같은 검사를 거치고, 그래도 걸리면 지금처럼 그 문장을 뺌
        const floor = Math.ceil(targetBytes(kind, w) * LEAK_REWRITE_FLOOR);
        if ((!cut || niceBytes(cut.text) < floor) && polishRunner && callsUsed + POLISH_CALL_BUDGET <= MAX_AI_CALLS_PER_STUDENT) {
          regenerated = true;
          const nos = leakSentenceNos(w, row, out.draft);
          const masked = maskTexts(w, [out.draft]);
          // 268e: 잡힌 말은 초안과 학생 답 양쪽에서 이름표로 바꾼 뒤 보냄(명단 밖 이름·짐작 후보는 maskTexts가 가리지 않음)
          const caught = nameLeaksOf(w, row, out.draft).filter((l) => l.kind !== 'label').map((l) => l.text);
          const taken = new Set(masked.table.map((e) => e.masked));
          const hide = (xs: readonly string[]): string[] => hideLeakWords(xs, caught, taken);
          const me0 = meNow();
          const meHidden: AiStudent = { ...me0, answers: Object.fromEntries(Object.entries(me0.answers).map(([k, v]) => [k, hide([v])[0]!])) };
          const s = settings();
          callsUsed += POLISH_CALL_BUDGET;
          try {
            const pOut = await polishRunner({
              kind,
              recordKind: recordKind(kind, w),
              title: aiTitle(w),
              questions: aiQuestions(w),
              student: meHidden,
              draft: hide([masked.texts[0] ?? out.draft])[0]!,
              limitBytes: limitBytes(kind, w),
              targetBytes: targetBytes(kind, w),
              meansPlan: plan,
              codeIssues: [leakRewriteNote(nos)],
              reviewIssues: [],
              samples: hide(maskTexts(w, samples).texts),
              customBanned: [{ words: s.avoidWords, category: AVOID_CATEGORY }],
              classActivities: hide(maskTexts(w, shownActs).texts),
            });
            callsUsed += callsOf(pOut) - POLISH_CALL_BUDGET;
            const again = unmaskText(pOut.polished, masked.table).trim();
            if (again && onlyLeakSlotsChanged(out.draft, again, nos) && !unsafeToKeep(kind, w, again)) {
              const reCut = dropLeakSentences(w, row, again);
              if (reCut && (!cut || niceBytes(reCut.text) > niceBytes(cut.text))) cut = reCut;
            }
          } catch (err) {
            if (err instanceof AiUnavailable) throw err;
            // 다시 받기에 실패하면 앞에서 뺀 글을 그대로 씀
          }
        }
        noteDecision('이름 검사', { nameGuard: { dropped: cut?.dropped ?? 0, kinds, regenerated, outcome: !cut ? 'rejected' : cut.dropped ? 'dropped' : 'rewritten' } });
        if (!cut) throw new Error(NAME_LEAK_MESSAGE);
        leakDropped = cut.dropped;
        out = {
          ...out,
          draft: cut.text,
          ...(out.staged ? { staged: scrubStagedOutput(w, row, out.staged) } : {}),
        };
      }
      // 48-10(코덱스 검토): 애매한 이름 후보는 문장을 빼지 않고 선생님이 확인할 때까지 가림표로 가림
      out = { ...out, draft: maskDoubtsOf(w, row, out.draft) };
      // AI가 쓰는 동안 선생님이 글을 넣었으면 덮지 않음
      if (filled()) return true;
      update(() => {
        const st = student(w, row);
        // 고쳐 둔 초안이 있었으면 하나 보관(「되돌리기」)
        if (st.draft.trim() && st.draft !== out.draft) st.prevDraft = st.draft;
        st.draft = out.draft;
        st.basisKey = basisKey;
        const warns = [...(out.warnings ?? []), ...(leakDropped ? [leakDroppedNote(leakDropped)] : [])];
        if (warns.length) st.draftWarnings = warns;
        else delete st.draftWarnings;
        st.comps = out.comps;
        st.picked = out.picked;
        st.status = '초안';
        // 단계를 나누어 쓴 글은 응답·기재요령과 맞대어 보기까지 끝나 있음
        st.review = out.staged ? reconcileReviewIssues(out.staged.review, out.draft) : null;
        st.reviewedDraft = out.staged ? out.draft : '';
        st.error = '';
      });
      listener(w, row);

      // 7-6: 검수 → 자동 수정 → 재검수를 통과할 때까지(MAX_FIX_ROUNDS 안에서) 되풀이. 못 고친 것만 선생님 확인으로 남김
      const openOf = (): ReviewNote[] =>
        (student(w, row).review ?? []).filter((r) => r.status !== 'dismissed' && r.status !== 'applied');
      // 단계를 나누어 쓴 글은 검수까지 끝나 있으므로 그 지적을 그대로 고칠 거리로 씀
      let reviewIssues: ReviewNote[] = out.staged ? openOf() : [];
      if (!out.staged && callsUsed + REVIEW_CALL_BUDGET <= MAX_AI_CALLS_PER_STUDENT) {
        setPhase(w, row, 'review');
        callsUsed += await runReviewInner(kind, w, row, meNow());
        reviewIssues = openOf();
      }

      let current = student(w, row).draft;
      let check = check1;
      const firstWarns = check1.warns;
      const changesAll: PolishMeta['changes'] = [];
      const factSuspects: PolishMeta['factSuspects'] = [];
      const unresolved: string[] = [];
      const fixLog: FixStep[] = [];
      let rejectedBlocks: string[] = [];
      let rounds = 0;
      let capped = false;
      /** 자동 수정으로 없앤 경고(규칙 이름 + 짚은 말). 다음 회차에 되살아나면 그 수정본을 받지 않음 */
      const clearedWarns = new Set<string>();
      // 구분자로 NUL 같은 제어문자를 쓰지 않음(묶은 스크립트에 그대로 들어가면 브라우저가 실행하지 않음)
      const warnKey = (x: QualityIssue): string => JSON.stringify([x.id, x.reason]);
      // 접수42·43 남은 위험 1: 답에 근거 없는 발표·보고서 제출만 있으면 「활동 반영」으로 다시 쓰지 않음
      const actMissing = (t: string): string | null => activityMissingReason(t, requiredActivities(shownActs, optionalActivities(w, row, kind)));

      // 단계를 나누어 쓴 글도 검수에서 걸린 문장이 있으면 지적을 넣어 한 번 고쳐 씀(접수53). 고친 뒤에도 남는 것만 선생님 확인에 보임
      const maxRounds = out.staged ? 1 : MAX_FIX_ROUNDS;
      if (out.staged && out.staged.first !== out.draft) {
        changesAll.push(...out.staged.changes);
        fixLog.push({ before: out.staged.first, after: out.draft, changes: out.staged.changes, reasons: out.staged.changes.map((c) => c.reason) });
      }

      while (polishRunner) {
        const act = actMissing(current);
        const blocking = check.blocks.length > 0 || reviewIssues.length > 0 || !!act;
        // 문장 품질 경고는 첫 교정에서만 함께 다듬게 함(통과를 막지는 않음)
        const warnsNow = rounds === 0 ? check.warns : [];
        if (!blocking && !warnsNow.length) break;
        if (rounds >= maxRounds) break;
        if (callsUsed + POLISH_CALL_BUDGET > MAX_AI_CALLS_PER_STUDENT) {
          capped = true;
          break;
        }
        rounds++;
        setPhase(w, row, 'polish');
        const codeIssues = [
          ...check.blocks,
          ...(act ? [`활동 반영: ${act} — 응답과 이어지는 문장 하나를 체크된 활동에서 한 일로 바꿔 쓸 것(활동 이름만 더하고 새 사실은 넣지 않음)`] : []),
          ...warnsNow.map((x) => `${x.sentenceNo}번 문장 경고(${x.id}): ${x.reason}`),
          ...rejectedBlocks.map((b) => `앞 교정을 받지 않은 이유(이번에는 생기지 않게): ${b}`),
        ];
        const maskedDraft = maskTexts(w, [current]);
        const s = settings();
        // 교정이 실패해 몇 번 불렀는지 모르면 예산 전부를 쓴 것으로 셈
        callsUsed += POLISH_CALL_BUDGET;
        let pOut: PolishOutput;
        try {
          pOut = await polishRunner({
            kind,
            recordKind: recordKind(kind, w),
            title: aiTitle(w),
            questions: aiQuestions(w),
            student: meNow(),
            draft: maskedDraft.texts[0] ?? current,
            limitBytes: limitBytes(kind, w),
            targetBytes: targetBytes(kind, w),
            meansPlan: plan,
            codeIssues,
            reviewIssues,
            samples: maskTexts(w, samples).texts,
            customBanned: [{ words: s.avoidWords, category: AVOID_CATEGORY }],
            classActivities: maskTexts(w, shownActs).texts,
          });
        } catch (err) {
          if (err instanceof AiUnavailable) throw err;
          unresolved.push(safeError((err as Error).message || '교정 실패'));
          break;
        }
        callsUsed += callsOf(pOut) - POLISH_CALL_BUDGET;
        const candidate = unmaskText(pOut.polished, maskedDraft.table).trim();
        const changes = pOut.changes.map((c) => ({
          before: unmaskText(c.before, maskedDraft.table),
          after: unmaskText(c.after, maskedDraft.table),
          reason: c.reason,
        }));
        for (const f of pOut.factSuspects) {
          const quote = unmaskText(f.quote, maskedDraft.table);
          if (!factSuspects.some((x) => x.quote === quote)) factSuspects.push({ quote, reason: f.reason });
        }
        for (const u of pOut.unresolved) if (!unresolved.includes(u)) unresolved.push(u);
        const check2 = candidate
          ? formatCodeBlocks(kind, w, candidate, samples, checkedActs, questionTexts, owner, row)
          : { blocks: ['교정 결과가 비어 있음'], warns: [] as QualityIssue[], ruleBlocks: 1, leaks: 0 };
        // 받는 조건: 바뀌었고, 코드 검사 위반이 늘지 않았고(처음에 없던 위반을 만들면 안 받음), 쓰던 활동이 빠지지 않음
        const lostActivity = !!candidate && !act && !!actMissing(candidate);
        // 교정하는 동안 선생님이 글을 고쳤으면 그 글을 덮지 않고 멈춤
        if (student(w, row).draft !== current) break;
        // 다른 사람 이름이 들어간 교정본은 받지 않음(가림을 되돌린 뒤 생긴 이름 포함)
        const leaky = check2.leaks > 0;
        const worse = check.blocks.length === 0 ? check2.blocks.length > 0 : check2.blocks.length > check.blocks.length;
        // 7-9(결함 2): 앞 회차에서 없앤 경고가 되살아나면 받지 않음
        const revived = check2.warns.filter((x) => clearedWarns.has(warnKey(x)));
        if (!candidate || candidate === current || worse || lostActivity || leaky || revived.length) {
          rejectedBlocks = leaky
            ? [NAME_LEAK_FIX]
            : lostActivity
            ? ['체크된 활동이 문장에서 빠짐']
            : revived.length && !worse
              ? revived.map((x) => `앞에서 고친 경고가 되살아남(${x.id}): ${x.reason}`)
              : check2.blocks;
          if (candidate === current) rejectedBlocks = [];
          continue;
        }
        rejectedBlocks = [];
        const before = current;
        for (const x of check.warns) if (!check2.warns.some((y) => warnKey(y) === warnKey(x))) clearedWarns.add(warnKey(x));
        current = candidate;
        check = check2;
        changesAll.push(...changes);
        fixLog.push({
          before,
          after: candidate,
          changes,
          reasons: [...codeIssues.filter((c) => !c.startsWith('앞 교정을')), ...reviewIssues.map((r) => `「${r.quote}」 ${r.message}`)],
        });
        update(() => {
          const st = student(w, row);
          st.prevDraft = before;
          // 48-10: 고쳐 쓴 글에 애매한 이름 후보가 다시 들어오면 가림
          st.draft = maskDoubtsOf(w, row, candidate);
          st.reviewedDraft = st.draft;
          clearUnpolished(st);
          // 4-37: 교정으로 바뀐 초안 기준으로 기존 검수 항목의 quoteFound·status를 갱신
          if (st.review) {
            const flat = (x: string) => x.replace(/\s+/g, '');
            const changedBefore = changes.map((c) => flat(c.before)).filter(Boolean);
            st.review = reconcileReviewIssues(st.review, candidate).map((r) =>
              r.quoteFound === false && r.status === 'open' && changedBefore.some((b) => b.includes(flat(r.quote)) || flat(r.quote).includes(b))
                ? { ...r, status: 'applied' as const }
                : r,
            );
          }
        });
        listener(w, row);
        // 재검수: 예산이 있으면 고친 초안을 다시 검수(예산이 없으면 위에서 갱신한 지적 상태를 그대로 씀)
        if (callsUsed + REVIEW_CALL_BUDGET <= MAX_AI_CALLS_PER_STUDENT) {
          setPhase(w, row, 'review');
          const done = (student(w, row).review ?? []).filter((r) => r.status === 'applied');
          callsUsed += await runReviewInner(kind, w, row, meNow());
          update(() => {
            const st = student(w, row);
            // 재검수 결과 가운데 지금 초안에 없는 구절을 짚은 것은 버리고(검수 형식 검사와 같은 기준), 앞서 반영된 지적은 「이미 반영됨」으로 남김
            const fresh = (st.review ?? []).filter((r) => r.quoteFound !== false);
            const key = (r: { quote: string; message: string }): string => JSON.stringify([r.quote, r.message]);
            const freshKeys = new Set(fresh.map(key));
            st.review = [...done.filter((r) => !freshKeys.has(key(r))), ...fresh];
          });
        }
        reviewIssues = openOf();
      }

      const meta: PolishMeta = {
        applied: fixLog.length > 0,
        changes: changesAll,
        factSuspects,
        qualityWarnings: fixLog.length ? check.warns : firstWarns,
        remainingBlocks: [...check.blocks, ...rejectedBlocks.filter((b) => !check.blocks.includes(b))],
        unresolved: [...unresolved, ...rejectedBlocks.filter((b) => !unresolved.includes(b))],
        callsUsed,
        capped,
        rounds,
        fixLog,
        // 7-9(결함 3): 처음 초안과 마지막 초안을 문장 단위로 비교해 바뀐 문장 수로 셈(되돌린 수정은 세지 않음)
        autoFixed: fixLog.length ? changedSentenceCount(fixLog[0]!.before, current) : 0,
      };
      setPolishMeta(w, row, meta);
    }
  } catch (e) {
    ok = !(e instanceof AiUnavailable) && !/^(?:(?:구글|클로드|GPT) (?:사용량을 다 썼습니다|계정 확인이 필요합니다)|이 AI는 .*쓸 수 없습니다)/.test((e as Error).message ?? '');
    update(() => {
      const st = student(w, row);
      // 작업군48: AI를 쓸 수 없어 부르지도 못한 것(키 없음·고르지 않음·키가 모두 막힘)은 학생 탓이 아니므로 상태를 그대로 둠.
      // 「답이 모자람」 학생이 「오류」로 바뀌거나 그 이유 글이 덮이지 않게 하고, 안내는 화면(일괄 멈춤 글·AI 연결 안내)이 함
      if (e instanceof AiUnavailable) {
        if (st.status !== '근거 부족') st.error = safeError((e as Error).message || '실패');
        return;
      }
      if (!st.draft) st.status = '오류';
      st.error = safeError((e as Error).message || '실패');
    });
  } finally {
    if (seated) draftSeats.leave();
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
  // 7-9(다): 체크된 활동은 선생님이 확인한 참여 사실로 넘김(활동 이름만으로 「응답에 없음」을 내지 않게)
  const classActivities = maskTexts(w, checkedActivities(w, row)).texts;
  const issues = await ai().review({ kind, title: aiTitle(w), questions: aiQuestions(w), student: aiStudentFor(w, row)?.me ?? me, draft: sent.texts[0] ?? draft, classActivities });
  update(() => {
    const st = student(w, row);
    // 지적한 문구 속 가린 말은 화면에서 원래 말로 + 현재 초안 기준 quoteFound·status(4-37·4-40)
    const unmasked = issues.map((i) => ({ ...i, quote: unmaskText(i.quote, sent.table) }));
    st.review = reconcileReviewIssues(unmasked, draft);
    st.reviewedDraft = draft;
  });
  return callsOf(issues);
}

/**
 * 지적의 무게(접수53). 꼭 고칠 것: 지어낸 사실·과장·사실과 다름 / 보면 좋은 것: 어색한 문장·어법·되풀이 /
 * 안내: 분량·짧은 답처럼 품질 문제가 아닌 것(「확인할 곳」 숫자에 넣지 않음)
 */
export type CheckWeight = 'must' | 'should' | 'info';
export const WEIGHT_ORDER: Record<CheckWeight, number> = { must: 0, should: 1, info: 2 };
export const WEIGHT_LABEL: Record<CheckWeight, string> = { must: '꼭 고칠 것', should: '보면 좋은 것', info: '안내' };

/** 검수 한 줄 요약에 보일 「선생님 확인」 한 건(어느 문장의 무엇인지) */
export interface TeacherCheck {
  /** 걸린 문장 또는 구절(전체에 걸린 것이면 빈 문자열) */
  quote: string;
  reason: string;
  /** 지적의 무게(없으면 보면 좋은 것) */
  weight?: CheckWeight;
}

/** 무게 순(꼭 고칠 것 → 보면 좋은 것 → 안내), 같은 무게는 들어온 순서 */
export function byWeight<T extends { weight?: CheckWeight }>(xs: readonly T[]): T[] {
  return xs.map((x, i) => ({ x, i })).sort((a, b) => WEIGHT_ORDER[a.x.weight ?? 'should'] - WEIGHT_ORDER[b.x.weight ?? 'should'] || a.i - b.i).map((v) => v.x);
}

/** 품질 규칙 가운데 지어낸 사실·사실과 다름을 짚는 것(꼭 고칠 것) */
const MUST_QUALITY = new Set(['fact-suspect-cue', 'activity-outside-list']);

/** 경고 단계지만 선생님 확인으로 올리는 규칙(7-9 결정) */
const TEACHER_CHECK_WARNS = new Set(['fact-suspect-cue', 'activity-outside-list']);

/** 두 글을 문장 단위로 비교해 바뀌거나 빠지거나 새로 생긴 문장 수 */
export function changedSentenceCount(before: string, after: string): number {
  const norm = (x: string): string => x.replace(/\s+/g, '');
  const a = qualitySplit(before).map(norm);
  const b = qualitySplit(after).map(norm);
  const left = [...a];
  let same = 0;
  for (const x of b) {
    const i = left.indexOf(x);
    if (i >= 0) {
      left.splice(i, 1);
      same++;
    }
  }
  return Math.max(a.length, b.length) - same;
}

/** 검수 칸 맨 위 한 줄(7-6): 기다림 / 통과 / 선생님 확인 N건, 그리고 자동 수정 건수 */
export interface ReviewSummary {
  state: 'wait' | 'pass' | 'check';
  /** 자동으로 고친 곳 수 */
  autoFixed: number;
  /** 선생님이 볼 지적(꼭 고칠 것·보면 좋은 것, 무게 순). 「확인할 곳」 숫자는 이것만 셈 */
  items: TeacherCheck[];
  /** 안내(분량 등). 숫자에 넣지 않고 회색 한 줄로만 보임 */
  notes: TeacherCheck[];
  /** 학생 응답 자체가 적어 글이 짧은 경우의 안내(경고로 세지 않음) */
  shortNote?: string;
  /** 48-13: 분량 허용 범위 하한에 못 미침. 「확인할 곳」에 세지 않고 「분량 부족」으로 따로 보임(지어내서 채우지 않음) */
  short?: { bytes: number; min: number };
}

/** 48-13: 작업 표·결과에 따로 보이는 이름 */
export const SHORT_NAME = '분량 부족';

/** 48-13: 글이 분량 허용 범위 하한에 못 미치면 바이트와 하한 */
export function shortOf(kind: Tab, w: Work, text: string): { bytes: number; min: number } | undefined {
  const target = targetBytes(kind, w);
  if (!target || !text.trim()) return undefined;
  const bytes = niceBytes(text);
  const { min } = sizeRange(target, limitBytes(kind, w));
  return bytes < min ? { bytes, min } : undefined;
}

/** 학생 응답 원문 분량(바이트). 새 말투면 보기 문항 제외 */
export function studentMaterialBytes(w: Work, row: number): number {
  const src = w.survey?.detected.students.find((s) => s.row === row);
  if (!src) return 0;
  const chosenNos = new Set(toneOf(w) ? usedQuestions(w).filter((q) => isPick(q)).map((q) => q.no) : []);
  return niceBytes(
    usedQuestions(w)
      .filter((q) => !chosenNos.has(q.no))
      .map((q) => src.answers[q.no] ?? '')
      .join(' '),
  );
}

/**
 * 265b: 「답이 짧아」 안내를 붙일지 정하는 답 분량 단계. 쓰기 단계(staged.ts materialTier)와 같은 기준 하나를 씀
 * (직접 쓴 내용 있는 답 바이트가 목표의 25% 미만이면 veryThin)
 */
export function answerTier(w: Work, row: number, target: number): MaterialTier {
  const src = w.survey?.detected.students.find((s) => s.row === row);
  const qs = usedQuestions(w);
  return materialTier({
    questions: qs.map((q) => ({ no: q.no, text: q.title, ...(q.choice ? { choice: true } : {}) })),
    student: { label: '', answers: qs.map((q) => ({ no: q.no, text: src?.answers[q.no] ?? '' })) },
    targetBytes: target,
  });
}

/**
 * 지금 초안 기준으로 남은 것: 1단계 규칙(분량 초과 등)·문장 품질 막음·활동 미반영·남은 2·3단계 지적.
 * 자동 수정이 끝난 뒤에도 남은 것만 「선생님 확인」이 됨. 선생님이 고쳐 쓰면 바로 다시 셈(AI 검수는 「다시 검수」 뒤에)
 */
export function reviewSummary(kind: Tab, w: Work, row: number, busy = isLoading(w, row)): ReviewSummary {
  const st = w.students[String(row)];
  const draft = st?.draft ?? '';
  const meta0 = st?.polishMeta;
  const autoFixed = meta0?.autoFixed ?? (meta0?.changes.length || meta0?.fixLog?.length || 0);
  if (!st || !draft.trim()) return { state: 'wait', autoFixed, items: [], notes: [] };
  const stale = st.review === null || st.reviewedDraft !== draft;
  if (busy || stale) return { state: 'wait', autoFixed, items: [], notes: [] };
  const sentences = qualitySplit(draft);
  const head = (n: number): string => sentences[n - 1]?.trim() ?? '';
  const items: TeacherCheck[] = [];
  const notes: TeacherCheck[] = [];
  // 분량 초과는 품질 문제가 아니므로 안내로만(소유자 기준)
  for (const i of ruleCheck(kind, w, draft).issues) {
    if (i.kind === 'bytes') notes.push({ quote: '', reason: i.rule, weight: 'info' });
    // 기재요령 금지어(대회명·수상·부모 직업 등)와 선생님이 정한 금지어는 학생부에 적으면 안 되므로 꼭 고칠 것
    else items.push({ quote: i.text, reason: i.rule, weight: i.kind === 'banned' || i.kind === 'custom' ? 'must' : 'should' });
  }
  const acts = checkedActivities(w, row);
  const questionTexts = usedQuestions(w).map((q) => q.title);
  const src = w.survey?.detected.students.find((s) => s.row === row);
  const studentAnswers = src ? usedQuestions(w).map((q) => src.answers[q.no] ?? '') : [];
  const answers = Object.values(src?.answers ?? {});
  for (const q of [
    ...checkQuality(draft, { samples: styleSamples(w), activities: acts, questionTexts, studentAnswers, answers }),
    ...shortSentenceIssues(draft).filter((x) => !toneOf(w) || head(x.sentenceNo).length < SHORT_RUN_CHARS),
  ]) {
    // 말투를 고른 선생님에게는 토막 문장만 알림(짧게 끊는 말투일 수 있음)
    // 7-9 결정: 교과 사실 의심·목록 밖 활동(경고)도 선생님 확인으로 올림
    if (q.level === 'block' || TEACHER_CHECK_WARNS.has(q.id)) items.push({ quote: head(q.sentenceNo), reason: q.reason, weight: MUST_QUALITY.has(q.id) ? 'must' : 'should' });
  }
  for (const f of meta0?.factSuspects ?? []) {
    if (f.quote && draft.replace(/\s+/g, '').includes(f.quote.replace(/\s+/g, ''))) items.push({ quote: f.quote, reason: `교과 사실 확인: ${f.reason}`, weight: 'must' });
  }
  // 254: 범위를 벗어난 글은 응답이 적어 짧아도 「통과」로 두지 않고 선생님 확인(분량)으로 올림.
  // 응답 자체가 적어 짧은 경우는 그 안내를 함께 보임(늘릴 재료가 적다는 것을 알리되 통과로 세지 않음)
  const draftBytes = niceBytes(draft);
  const target = targetBytes(kind, w);
  const matBytes = studentMaterialBytes(w, row);
  const limit = limitBytes(kind, w);
  const size = sizeReason(draftBytes, target, limit);
  let shortNote: string | undefined;
  if (size) {
    // 접수52: 분량은 품질 기준이 아니므로 「확인할 곳」에 세지 않고 안내로만
    notes.push({ quote: '', reason: `분량: ${size}`, weight: 'info' });
    // 264·265b: 초안이 짧은 것만으로는 붙이지 않고, 직접 쓴 답이 쓰기 단계 기준으로 「매우 짧음」(materialTier veryThin)일 때만 알림
    if (!sizeFixable(draftBytes, target, matBytes, limit) && [...draft].length < 500 && answerTier(w, row, target) === 'veryThin') shortNote = sentences.filter((x) => x.trim()).length <= 2 ? '답이 짧아 글도 짧습니다' : '응답이 적어 글이 짧습니다';
  }
  // 264: 이름으로 보이는 말 때문에 문장을 빼고 받은 글은 선생님이 확인
  // 문장이 통째로 빠진 것이므로 「확인할 곳」에 셈(보면 좋은 것)
  for (const x of st.draftWarnings ?? []) if (x.startsWith(LEAK_DROPPED_HEAD)) items.push({ quote: '', reason: x, weight: 'should' });
  // 48-10: 이름인지 애매한 말은 빼지 않고 선생님이 봄
  for (const d of heldDoubtsOf(w, row, draft)) items.push({ quote: '', reason: nameDoubtReason(d.mask, d.sentenceNos), weight: 'should' });
  if (kind !== 'club' && acts.length) {
    const top = isTopStudent(w, row);
    // 막음 수준(block)은 보면 좋은 것으로 셈, 알림 수준(warn)만 안내
    for (const x of meansProblems(draft, acts, top).block) items.push({ quote: '', reason: `수단 순위: ${x}`, weight: 'should' });
    for (const x of toneOf(w) ? [] : meansProblems(draft, answeredActivities(w, row), top, optionalActivities(w, row)).warn) {
      notes.push({ quote: '', reason: `수단 순위: ${x}`, weight: 'info' });
    }
  }
  // 말투를 고른 글은 어울리는 내용이 있을 때만 활동을 붙이므로, 붙이지 않은 것을 묻지 않음
  const act = toneOf(w) ? null : activityMissingReason(draft, requiredActivities(answeredActivities(w, row, kind), optionalActivities(w, row, kind)));
  if (act) notes.push({ quote: '', reason: act, weight: 'info' });
  for (const r of st.review ?? []) {
    if (r.status === 'dismissed' || r.status === 'applied') continue;
    // 3단계(응답에 없음·부풀림)는 꼭 고칠 것, 2단계(기재요령·작성 기준)는 보면 좋은 것
    items.push({ quote: r.quote, reason: r.message, weight: r.stage === 3 ? 'must' : 'should' });
  }
  const short = shortOf(kind, w, draft);
  return { state: items.length ? 'check' : 'pass', autoFixed, items: byWeight(items), notes, ...(shortNote ? { shortNote } : {}), ...(short ? { short } : {}) };
}

/** 고친 초안을 다시 2·3단계 검수 */
export async function runReview(kind: Tab, w: Work, row: number): Promise<void> {
  const me = aiStudents(w).get(row);
  if (!me || isLoading(w, row) || !student(w, row).draft || clubNameMissing(kind, w)) return;
  setLoading(w, row, true, 'review');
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

const restoreCursor = new WeakMap<StudentWork, number>();

/** 직접 수정·새 초안 생성 뒤에는 되돌리기 위치를 초기화함 */
export function clearRestoreCursor(st: StudentWork): void {
  restoreCursor.delete(st);
}

function previousHistoryIndex(st: StudentWork): number {
  const hist = st.history ?? [];
  if (!hist.length) return -1;
  const cur = st.draft;
  const rawCursor = restoreCursor.get(st);
  const start = rawCursor !== undefined ? rawCursor : hist.length - 1;
  for (let i = start - 1; i >= 0; i--) {
    if (hist[i]!.draft.trim() && hist[i]!.draft !== cur) return i;
  }
  return -1;
}

/** 지금 「되돌리기」로 한 단계 앞 초안으로 갈 수 있는지 */
export function canRestoreDraft(st: StudentWork | undefined): boolean {
  if (!st) return false;
  const hist = st.history ?? [];
  if (hist.length > 0) {
    const last = hist[hist.length - 1]!;
    if (st.draft.trim() && st.draft !== last.draft) return true;
    return previousHistoryIndex(st) >= 0;
  }
  return st.prevDraft !== undefined;
}

/** 한 단계 앞 초안으로 되돌림(직접 수정 직전 → 그 앞 이력 순으로 하나씩) */
export function restoreDraft(w: Work, row: number): void {
  const st = student(w, row);
  if (isLoading(w, row)) return;
  const hist = st.history ?? [];
  if (hist.length > 0) {
    const before = st.draft;
    const now = new Date().toISOString();
    const last = hist[hist.length - 1]!;
    const hasUnsavedManual = !!before.trim() && before !== last.draft;
    const targetIdx = hasUnsavedManual ? hist.length - 1 : previousHistoryIndex(st);
    if (targetIdx < 0) return;
    const targetDraft = hist[targetIdx]!.draft;
    update(() => {
      if (!Array.isArray(st.history)) st.history = [];
      if (hasUnsavedManual) {
        st.history.push({ kind: 'manual', request: '', draft: before, at: now });
      }
      st.prevDraft = before;
      st.draft = targetDraft;
      const end = st.history[st.history.length - 1];
      if (!end || end.kind !== 'restore' || end.draft !== targetDraft) {
        st.history.push({ kind: 'restore', request: '', draft: targetDraft, at: now });
      }
      restoreCursor.set(st, targetIdx);
    });
    listener(w, row);
    return;
  }
  if (st.prevDraft === undefined) return;
  update(() => {
    const before = st.draft;
    const target = st.prevDraft ?? '';
    const now = new Date().toISOString();
    st.history = [];
    if (before.trim()) st.history.push({ kind: 'initial', request: '', draft: before, at: now });
    st.prevDraft = before;
    st.draft = target;
    if (target.trim()) st.history.push({ kind: 'restore', request: '', draft: target, at: now });
    restoreCursor.set(st, st.history.length - 1);
  });
  listener(w, row);
}

/** 체험의 세 명 제한 때문에 이 학생의 초안을 쓸 수 없는지 */
export const demoBlocked = (w: Work, row: number): boolean => !demoCanDraft(w, row, loadingRows.get(w) ?? new Set());

/** 전체 초안에 들어갈 학생: 아직 초안이 없고 근거 부족이 아닌 학생 */
export function batchTargets(w: Work, kind?: Tab): number[] {
  const det = w.survey?.detected;
  if (!det || (kind && (noRoom(kind, w) || clubNameMissing(kind, w)))) return [];
  return det.students
    .filter((s) => {
      const st: StudentWork | undefined = w.students[String(s.row)];
      if (st?.draft) return false;
      // 작업 표가 「답이 모자람」으로 보이는 학생(AI가 근거 부족이라고 한 학생 포함)은 빼서 화면 숫자와 같은 기준을 씀
      if (st?.status === '근거 부족') return false;
      return !shouldSkipDraft(fidelityOf(w, s));
    })
    .map((s) => s.row)
    .slice(0, demoRoom(w, loadingRows.get(w) ?? new Set()));
}

export const BATCH_PARALLEL = DRAFT_SEATS;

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
  const b: Batch = { running: true, done: 0, total: targets.length, failed: 0, since: Date.now() };
  batches.set(w, b);
  listener(w, null);
  if (targets.length) {
    // 학생 자료는 runDraft가 보내기 바로 앞에 그때의 가림 상태로 만듦(미리 한 번 만들어 두면 도중에 켠 가림이 안 먹음)
    let next = 0;
    let stop = false;
    const worker = async (): Promise<void> => {
      while (!stop && next < targets.length) {
        const row = targets[next++]!;
        const ok = await runDraft(kind, w, row, { keepExisting: true });
        // 한 학생의 오류(형식이 틀린 답, 이름이 남은 글 등)는 그 학생만 「오류」로 두고 다음 학생으로 넘어감.
        // AI를 더 부를 수 없을 때만(false) 남은 학생을 부르지 않음(불러도 모두 같은 오류가 남)
        if (!ok) stop = b.stopped = true;
        const st = w.students[String(row)];
        if (!ok || (!!st?.error && !st.draft.trim())) b.failed = (b.failed ?? 0) + 1;
        b.done++;
        listener(w, null);
      }
    };
    await Promise.all(Array.from({ length: Math.min(BATCH_PARALLEL, targets.length) }, worker));
  }
  b.running = false;
  listener(w, null);
}
