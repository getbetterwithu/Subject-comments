/** 작업 표가 쓰는 계산과 AI 실행(화면과 떨어져 있어 시험하기 쉬움) */
import type { Work, Tab, StudentWork, PolishMeta, FixStep } from '../types';
import type { Question, StudentResponse } from '../survey/types';
import { maskSurvey, unmaskText, type MaskEntry } from '../survey/mask';
import { assessFidelity, shouldSkipDraft, type FidelityResult } from '../survey/fidelity';
import { checkText, byteLimit, niceBytes, type CheckResult, type RecordKind } from '../rules/check';
import { checkQuality, shortSentenceIssues, splitSentences as qualitySplit, type QualityIssue } from '../rules/qualityRules';
import { activityMissingReason, isTopRich, meansProblems, planMeans, richnessScore, rotateActivities, sizeFixable, sizeReason, type MeansPlan } from '../rules/activityUse';
import { fixResponseTypos } from '../rules/typo';
import { polishTask, type PolishOutput } from '../ai/tasks/polish';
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

/** 설정의 「쓰지 않을 말」 목록이 검사·교정에 들어갈 때의 분류 이름 */
export const AVOID_CATEGORY = '쓰지 않을 말';

export function ruleCheck(kind: Tab, w: Work, text: string): CheckResult {
  const s = settings();
  return checkText(text, {
    kind: recordKind(kind, w),
    firstSemesterText: w.survey?.firstSemester ?? '',
    // 쓰지 않을 말이 초안에 있으면 1단계 규칙에서 「쓰면 안 되는 말」로 잡음(확인할 곳)
    custom: [{ words: s.avoidWords, category: AVOID_CATEGORY }],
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

/** AI에 보낼 문항(가림이 켜져 있으면 문항 제목도 이 반 이름을 가림). 화면·코드 검사에는 usedQuestions의 원래 제목을 씀 */
export function aiQuestions(w: Work): AiQuestion[] {
  return maskQuestions(w, usedQuestions(w).map((q) => ({ no: q.no, title: q.title })));
}

/** 문항 목록의 제목만 가림(스위치가 꺼져 있으면 그대로) */
export function maskQuestions(w: Work, qs: AiQuestion[]): AiQuestion[] {
  const t = maskTexts(w, qs.map((q) => q.title)).texts;
  return qs.map((q, i) => ({ ...q, title: t[i] ?? q.title }));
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
export type LoadWhat = 'draft' | 'redo' | 'review' | 'polish';
export interface LoadInfo {
  what: LoadWhat;
  since: number;
}
const loadingInfo = new WeakMap<Work, Map<number, LoadInfo>>();
export interface Batch {
  running: boolean;
  done: number;
  total: number;
  /** 시작 시각(ms) */
  since?: number;
}
const batches = new WeakMap<Work, Batch>();

export const isLoading = (w: Work, row: number): boolean => loadingRows.get(w)?.has(row) ?? false;
export const batchOf = (w: Work): Batch => batches.get(w) ?? { running: false, done: 0, total: 0 };
export const loadInfo = (w: Work, row: number): LoadInfo | undefined => loadingInfo.get(w)?.get(row);
/** 같은 일 안에서 단계가 바뀜(쓰기 → 검수 → 다듬기). 지난 시간은 처음부터 셈 */
function setPhase(w: Work, row: number, what: LoadWhat): void {
  const info = loadingInfo.get(w)?.get(row);
  if (info) info.what = what;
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

/**
 * 수업 활동 기본 목록(소유자 지정)과 「모든 학생 공통」 기본값. 활동 이름·공통 여부는 이 데이터로만 정함.
 * 학생별로 체크한 활동(공통 활동은 끈 학생을 뺀 모두)만 초안에 쓰임
 */
export const ACTIVITY_PRESET_DATA: readonly { name: string; common: boolean }[] = [
  { name: '발표', common: true },
  { name: '보고서 제출', common: true },
  { name: '구술 수행평가', common: false },
  { name: '인터뷰', common: false },
  { name: '동료평가', common: false },
  { name: '친구에게 설명하기', common: false },
  { name: '교사에게 설명하기', common: false },
  { name: '문제 만들기', common: false },
];

/**
 * 동아리 활동 기본 목록(동아리 탭 전용). 동아리는 부원별 역할이 달라 기본 공통을 켜지 않고,
 * 교사가 해당 동아리 공통 활동만 「모든 학생 공통」으로 켠다.
 */
export const CLUB_ACTIVITY_PRESET_DATA: readonly { name: string; common: boolean }[] = [
  { name: '기획', common: false },
  { name: '자료 조사', common: false },
  { name: '토론', common: false },
  { name: '제작', common: false },
  { name: '행사 운영', common: false },
  { name: '부스 운영', common: false },
  { name: '발표회', common: false },
  { name: '협업', common: false },
];

/** 탭별 기본 활동 목록 데이터 */
export const activityPresetData = (kind: Tab = 'subj'): readonly { name: string; common: boolean }[] =>
  kind === 'club' ? CLUB_ACTIVITY_PRESET_DATA : ACTIVITY_PRESET_DATA;

/**
 * 「모든 학생 공통」으로 켠 활동(지금 목록에 있는 것만, 목록 순서).
 * 한 번도 정하지 않은 작업(예전 저장본 포함)은 기본 목록 데이터에서 공통인 활동마다, 그 활동을 따로 체크한 학생이
 * 한 명도 없거나 전원이면 공통으로 보고, 일부만 체크했으면 공통이 아닌 것으로 봄(개별 체크를 그대로 둠)
 */
export function commonActivities(w: Work, kind: Tab = 'subj'): string[] {
  const list = w.activities ?? [];
  if (Array.isArray(w.commonActivities)) {
    const set = new Set(w.commonActivities);
    return list.filter((a) => set.has(a));
  }
  const presets = activityPresetData(kind);
  const rows = (w.survey?.detected.students ?? []).map((s) => String(s.row));
  const checks = rows.map((r) => w.students[r]?.activityChecks ?? []);
  return list.filter((a) => {
    if (!presets.some((p) => p.common && p.name === a)) return false;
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
  /** 4회차: 목표 분량(허용 ±10%)과 수단 계획 */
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

function formatCodeBlocks(
  kind: Tab,
  w: Work,
  text: string,
  samples: string[],
  activities?: string[],
  questionTexts?: string[],
  /** 4회차: 분량 ±10%·수단 순위 막음까지 볼 때 */
  owner?: { top: boolean; target: number; material: number },
): { blocks: string[]; warns: QualityIssue[]; ruleBlocks: number } {
  const res = ruleCheck(kind, w, text);
  const q = checkQuality(text, { samples, activities, questionTexts });
  const blocks = [
    ...res.issues.map((i) => `코드 검사(${i.kind}): 「${i.text}」 ${i.rule}`),
    ...q.filter((x) => x.level === 'block').map((x) => `${x.sentenceNo}번 문장(${x.id}): ${x.reason}`),
    // 7-9(라): 짧은 문장도 자동 수정 대상
    ...shortSentenceIssues(text).map((x) => `${x.sentenceNo}번 문장(${x.id}): ${x.reason}`),
    ...(owner ? ownerBlocks(kind, text, activities ?? [], owner) : []),
  ];
  const warns = q.filter((x) => x.level === 'warn');
  return { blocks, warns, ruleBlocks: res.issues.length };
}

/** 4회차 소유자 결정의 막음: 분량 ±10%, 과목 탭의 같은 순위 수단 중복, 상위권 밖 문제 만들기(동아리 탭은 수단 순위 미적용) */
function ownerBlocks(kind: Tab, text: string, acts: string[], o: { top: boolean; target: number; material: number }): string[] {
  const size = sizeFixable(niceBytes(text), o.target, o.material) ? sizeReason(niceBytes(text), o.target) : null;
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
  return planMeans(checkedActivities(w, row), row, isTopStudent(w, row));
}

/**
 * 학생 한 명 초안(재시도) → 1차 코드 검사 → 2·3단계 검수 → 걸린 것이 있으면 자동 수정 → 코드 검사·재검수를
 * 통과할 때까지 되풀이(MAX_FIX_ROUNDS·호출 상한 안). 못 고친 것은 reviewSummary가 선생님 확인으로 보임.
 * 돌려주는 값: AI를 더 부를 수 없으면(키 없음·모두 막힘) false
 */
export async function runDraft(kind: Tab, w: Work, row: number): Promise<boolean> {
  const src = w.survey?.detected.students.find((s) => s.row === row);
  if (!src || isLoading(w, row) || noRoom(kind, w) || clubNameMissing(kind, w)) return true;
  if (shouldSkipDraft(fidelityOf(w, src))) {
    update(() => void (student(w, row).status = '근거 부족'));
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
  setLoading(w, row, true, student(w, row).draft ? 'redo' : 'draft');
  listener(w, row);
  let ok = true;
  try {
    // 코드 검사(문항 문구를 베꼈는지)는 원래 제목으로, AI에 보내는 문항은 보낼 때 가림
    const questionTexts = usedQuestions(w).map((q) => q.title);
    const checkedActs = checkedActivities(w, row);
    const plan = meansPlanOf(w, row, kind);
    // 분량 부족은 학생 응답(바이트)이 목표 이상일 때만 다시 씀(모자라면 선생님 확인으로 남김)
    const material = niceBytes(Object.values(first.me.answers).join(' '));
    const owner = { top: plan?.top ?? false, target: targetBytes(kind, w), material };
    // 입력칸의 지시를 이 학생 지시 목록 끝에 쌓음(같은 지시를 잇달아 다시 쌓지는 않음)
    update(() => commitInstruction(student(w, row)));
    const st0 = student(w, row);
    const samples = [...(w.expr?.chosen ?? [])];
    const instructions0 = [...st0.instructions];
    /** AI에 보낼 꼴. 부를 때마다 그때의 가림 상태로 다시 만듦 */
    const reqArgs = () => ({
      kind,
      title: aiTitle(w),
      questions: aiQuestions(w),
      student: meNow(),
      order: compOrder(w),
      // 말투 지침에도 선생님 요청에서 온 이름이 들어 있을 수 있어 같은 가림을 거침
      styleGuide: maskTexts(w, [w.styleGuide]).texts[0] ?? '',
      targetBytes: targetBytes(kind, w),
      limitBytes: limitBytes(kind, w),
      // 고른 표현에도 이 반 이름이 들어 있을 수 있어 같은 가림을 거침(코드 검사에는 원래 글)
      samples: maskTexts(w, samples).texts,
      requests: maskTexts(w, [...(w.expr?.requests ?? [])]).texts,
      instructions: maskTexts(w, instructions0).texts,
      // 활동 이름도 요청 글과 같이 가림을 거침(이름에 학생 이름이 들어 있어도 나가지 않게)
      // 7-9(다): 학생마다 수단이 섞이도록 목록 순서를 줄 번호만큼 돌려 보냄
      classActivities: maskTexts(w, rotateActivities(checkedActs, row)).texts,
      meansPlan: plan,
    });

    let callsUsed = 0;
    let out = await ai().draft({ ...reqArgs(), maxCalls: DRAFT_CALL_BUDGET });
    callsUsed += callsOf(out);

    if (!out.enough) {
      update(() => {
        const st = student(w, row);
        st.status = '근거 부족';
        st.error = '';
      });
    } else {
      let check1 = formatCodeBlocks(kind, w, out.draft, samples, checkedActs, questionTexts, owner);
      for (
        let retry = 0;
        // 바깥 재시도는 초안 예산이 남았을 때만(안쪽 재시도로 예산을 다 썼으면 중복해서 다시 부르지 않음)
        !isMock() && retry < MAX_DRAFT_CODE_RETRIES && check1.ruleBlocks > 0 && callsUsed < DRAFT_CALL_BUDGET;
        retry++
      ) {
        const fixNote = `다음 문장 품질 위반을 고쳐 다시 작성할 것: ${check1.blocks.join(' / ')}`;
        const args = reqArgs();
        const nextOut = await ai().draft({ ...args, instructions: [...args.instructions, maskTexts(w, [fixNote]).texts[0] ?? fixNote], maxCalls: DRAFT_CALL_BUDGET - callsUsed });
        callsUsed += callsOf(nextOut);
        if (nextOut.enough && nextOut.draft.trim()) {
          out = nextOut;
          check1 = formatCodeBlocks(kind, w, out.draft, samples, checkedActs, questionTexts, owner);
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

      // 7-6: 검수 → 자동 수정 → 재검수를 통과할 때까지(MAX_FIX_ROUNDS 안에서) 되풀이. 못 고친 것만 선생님 확인으로 남김
      const openOf = (): ReviewNote[] =>
        (student(w, row).review ?? []).filter((r) => r.status !== 'dismissed' && r.status !== 'applied');
      let reviewIssues: ReviewNote[] = [];
      if (callsUsed + REVIEW_CALL_BUDGET <= MAX_AI_CALLS_PER_STUDENT) {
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
      const actMissing = (t: string): string | null => activityMissingReason(t, checkedActs);

      while (polishRunner) {
        const act = actMissing(current);
        const blocking = check.blocks.length > 0 || reviewIssues.length > 0 || !!act;
        // 문장 품질 경고는 첫 교정에서만 함께 다듬게 함(통과를 막지는 않음)
        const warnsNow = rounds === 0 ? check.warns : [];
        if (!blocking && !warnsNow.length) break;
        if (rounds >= MAX_FIX_ROUNDS) break;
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
          ...rejectedBlocks.map((b) => `앞 교정을 받지 않은 까닭(이번에는 생기지 않게): ${b}`),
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
            classActivities: maskTexts(w, checkedActs).texts,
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
          ? formatCodeBlocks(kind, w, candidate, samples, checkedActs, questionTexts, owner)
          : { blocks: ['교정 결과가 비어 있음'], warns: [] as QualityIssue[], ruleBlocks: 1 };
        // 받는 조건: 바뀌었고, 코드 검사 위반이 늘지 않았고(처음에 없던 위반을 만들면 안 받음), 쓰던 활동이 빠지지 않음
        const lostActivity = !!candidate && !act && !!actMissing(candidate);
        const worse = check.blocks.length === 0 ? check2.blocks.length > 0 : check2.blocks.length > check.blocks.length;
        // 7-9(결함 2): 앞 회차에서 없앤 경고가 되살아나면 받지 않음
        const revived = check2.warns.filter((x) => clearedWarns.has(warnKey(x)));
        if (!candidate || candidate === current || worse || lostActivity || revived.length) {
          rejectedBlocks = lostActivity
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
          st.draft = candidate;
          st.reviewedDraft = candidate;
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
  // 7-9(다): 체크된 활동은 선생님이 확인한 참여 사실로 넘김(활동 이름만으로 「응답에 없음」을 내지 않게)
  const classActivities = maskTexts(w, checkedActivities(w, row)).texts;
  const issues = await ai().review({ kind, questions: aiQuestions(w), student: aiStudentFor(w, row)?.me ?? me, draft: sent.texts[0] ?? draft, classActivities });
  update(() => {
    const st = student(w, row);
    // 지적한 문구 속 가린 말은 화면에서 원래 말로 + 현재 초안 기준 quoteFound·status(4-37·4-40)
    const unmasked = issues.map((i) => ({ ...i, quote: unmaskText(i.quote, sent.table) }));
    st.review = reconcileReviewIssues(unmasked, draft);
    st.reviewedDraft = draft;
  });
  return callsOf(issues);
}

/** 검수 한 줄 요약에 보일 「선생님 확인」 한 건(어느 문장의 무엇인지) */
export interface TeacherCheck {
  /** 걸린 문장 또는 구절(전체에 걸린 것이면 빈 문자열) */
  quote: string;
  reason: string;
}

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
  items: TeacherCheck[];
}

/**
 * 지금 초안 기준으로 남은 것: 1단계 규칙(분량 포함)·문장 품질 막음·활동 미반영·남은 2·3단계 지적.
 * 자동 수정이 끝난 뒤에도 남은 것만 「선생님 확인」이 됨. 선생님이 고쳐 쓰면 바로 다시 셈(AI 검수는 「다시 검수」 뒤에)
 */
export function reviewSummary(kind: Tab, w: Work, row: number, busy = isLoading(w, row)): ReviewSummary {
  const st = w.students[String(row)];
  const draft = st?.draft ?? '';
  const meta0 = st?.polishMeta;
  const autoFixed = meta0?.autoFixed ?? (meta0?.changes.length || meta0?.fixLog?.length || 0);
  if (!st || !draft.trim()) return { state: 'wait', autoFixed, items: [] };
  const stale = st.review === null || st.reviewedDraft !== draft;
  if (busy || stale) return { state: 'wait', autoFixed, items: [] };
  const sentences = qualitySplit(draft);
  const head = (n: number): string => sentences[n - 1]?.trim() ?? '';
  const items: TeacherCheck[] = [];
  for (const i of ruleCheck(kind, w, draft).issues) items.push({ quote: i.kind === 'bytes' ? '' : i.text, reason: i.rule });
  const acts = checkedActivities(w, row);
  const questionTexts = usedQuestions(w).map((q) => q.title);
  for (const q of [...checkQuality(draft, { samples: [...(w.expr?.chosen ?? [])], activities: acts, questionTexts }), ...shortSentenceIssues(draft)]) {
    // 7-9 결정: 교과 사실 의심·목록 밖 활동(경고)도 선생님 확인으로 올림
    if (q.level === 'block' || TEACHER_CHECK_WARNS.has(q.id)) items.push({ quote: head(q.sentenceNo), reason: q.reason });
  }
  for (const f of meta0?.factSuspects ?? []) {
    if (f.quote && draft.replace(/\s+/g, '').includes(f.quote.replace(/\s+/g, ''))) items.push({ quote: f.quote, reason: `교과 사실 확인: ${f.reason}` });
  }
  // 4회차: 분량 ±10%(선생님 확인(분량))와 수단 순위(막음·경고)
  const size = sizeReason(niceBytes(draft), targetBytes(kind, w));
  if (size) items.push({ quote: '', reason: `분량: ${size}` });
  if (kind !== 'club' && acts.length) {
    const mp = meansProblems(draft, acts, isTopStudent(w, row));
    for (const x of [...mp.block, ...mp.warn]) items.push({ quote: '', reason: `수단 순위: ${x}` });
  }
  const act = activityMissingReason(draft, acts);
  if (act) items.push({ quote: '', reason: act });
  for (const r of st.review ?? []) {
    if (r.status === 'dismissed' || r.status === 'applied') continue;
    items.push({ quote: r.quote, reason: r.message });
  }
  return { state: items.length ? 'check' : 'pass', autoFixed, items };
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
  const b: Batch = { running: true, done: 0, total: targets.length, since: Date.now() };
  batches.set(w, b);
  listener(w, null);
  if (targets.length) {
    // 학생 자료는 runDraft가 보내기 바로 앞에 그때의 가림 상태로 만듦(미리 한 번 만들어 두면 도중에 켠 가림이 안 먹음)
    let next = 0;
    let stop = false;
    const worker = async (): Promise<void> => {
      while (!stop && next < targets.length) {
        const row = targets[next++]!;
        const ok = await runDraft(kind, w, row);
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
