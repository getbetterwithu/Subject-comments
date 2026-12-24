/**
 * 화면이 AI를 부르는 하나뿐인 창구. 화면은 src/ai를 직접 부르지 않고 ai()만 씁니다.
 * - 주소 끝이 #demo 또는 #mock이면 가짜 응답(mockAi)으로 돕니다.
 * - 진짜 연결은 src/app/realAi.ts가 setRealAi()로 꽂습니다.
 */
import type { Competency, VirtualStudent, CompEvidence, ReviewIssue, Tab } from '../types';
import type { DetectedSurvey, SheetTable } from '../survey/types';
import type { ToneDecision, TonePair, TonePick } from '../ai/tasks/tone';
import type { SchoolInfo } from '../ai/tasks/common';
import { mockAi } from './mockAi';
import type { KeyEntry } from './keyStore';

export interface AiQuestion {
  no: number;
  title: string;
  /** 보기에서 고르는 문항 */
  choice?: boolean;
}
/** 이름을 가린 학생 한 명 */
export interface AiStudent {
  /** 「학생 A」 */
  label: string;
  answers: Record<number, string>;
}

/** 단계를 나누어 초안을 쓸 때 현재 진행 중인 단계 */
export type DraftStage = 'material' | 'write' | 'read' | 'verify';

export interface DraftInput {
  kind: Tab;
  /** 과목명 또는 동아리명 */
  title: string;
  questions: AiQuestion[];
  student: AiStudent;
  /** 역량 이름을 1위부터 */
  order: string[];
  styleGuide: string;
  /** 목표 분량(바이트) */
  targetBytes: number;
  /** 넘으면 안 되는 한도(바이트) */
  limitBytes: number;
  /** 표현 월드컵에서 고른 문장 원문 전부(말투 본보기) */
  samples: string[];
  /** 표현 월드컵에서 받은 요청 전부(오래된 것 → 최신) */
  requests: string[];
  /** 이 학생 「다시 만들기」 지시 전부(오래된 것 → 최신) */
  instructions: string[];
  /** 이번 초안 요청이 AI를 부를 수 있는 최대 횟수(남은 호출 예산). 없으면 작업 기본값 */
  maxCalls?: number;
  /** 이 학생이 참여했다고 선생님이 체크한 수업 활동(글자 그대로). 없으면 활동 이름을 쓰지 않음 */
  classActivities?: string[];
  /** 4회차: 수단 순위 계획 */
  meansPlan?: import('../rules/activityUse').MeansPlan;
  /** 접수44: 단원의 역량과 살펴볼 점(장면을 알아보는 단서. 역량 순서는 바꾸지 않음) */
  unitHints?: import('../ai/tasks/unitHints').UnitHint[];
  /** 문장 고르기로 정한 말투(가린 글). 있으면 styleGuide·samples 대신 이것을 따름 */
  tone?: ToneDecision;
  /** 이 학생이 든 작업의 학교급·학년. 없으면 그 탭의 지금 작업에서 읽음 */
  school?: SchoolInfo;
  /** 단계를 나누어 쓸 때 단계가 바뀔 때마다 알림 */
  onPhase?: (stage: DraftStage) => void;
}

/** 한 문장에서 고른 표현 이력 한 칸 */
export interface ChoiceStep {
  chosen: string;
  /** 같이 나왔으나 고르지 않은 표현 */
  notChosen: string[];
  /** 이 두 표현을 낳은 요청(처음 표현이면 없음) */
  request?: string;
}
export interface DraftOutput {
  /** 응답이 부족해 쓰지 않았으면 false */
  enough: boolean;
  comps: CompEvidence[];
  picked: string[];
  draft: string;
  /** 다시 써도 남은 품질 사유·경고(근거 인용·말투·문장 품질·순위). 없으면 빈 목록 또는 없음 */
  warnings?: string[];
  /** 다시 쓰는 호출이 실패해 먼저 받은 글을 냈을 때, 그 실패의 이유 */
  rescued?: string;
  /** 단계를 나누어 쓴 글이면 검수까지 끝난 결과. 있으면 검수와 자동 수정을 다시 부르지 않음 */
  staged?: { first: string; changes: { before: string; after: string; reason: string }[]; review: ReviewIssue[] };
}

/** 문장 고르기와 말투 확인이 부르는 일 */
export interface ToneTasks {
  /** 문장 고르기 10문제(한 가지만 다른 두 문장씩) */
  tonePairs(a: { kind: Tab; questions: AiQuestion[]; materials: string[]; seed: number }): Promise<TonePair[]>;
  /** 고른 것·버린 것·예전 세특·고친 말 → 말투 결정 */
  toneDecide(a: { kind: Tab; pairs: TonePair[]; picks: TonePick[]; pastWritings: string[]; requests: string[] }): Promise<ToneDecision>;
  /** 정한 말투로 쓴 짧은 글. material은 담을 사실(없으면 지어냄) */
  tonePreview(a: { kind: Tab; tone: ToneDecision; material: string[]; /** 담을 사실이 없을 때 고를 수업 활동(가린 글) */ activities?: string[] }): Promise<string>;
}

export interface AiTasks extends Partial<ToneTasks> {
  /** 역량 후보 16개 */
  keywords(a: { kind: Tab; questions: AiQuestion[]; students: AiStudent[] }): Promise<Competency[]>;
  /** 서로 다른 역량 조합의 가상 학생 3명 */
  virtualStudents(a: { questions: AiQuestion[]; students: AiStudent[]; order: string[] }): Promise<VirtualStudent[]>;
  /** 이번 역량 문장의 두 표현 */
  sentencePair(a: {
    questions: AiQuestion[];
    student: VirtualStudent;
    comp: string;
    /** 이 가상 학생에서 앞서 고른 문장 */
    chosen: string[];
    /** 앞 가상 학생들에게서 고른 문장 */
    carried: string[];
    /** 떨어진 표현(다시 내지 않음) */
    rejected: string[];
    /** 다듬을 때: 고른 문장 */
    base?: string;
    /** 이 문장에 한 요청 전부(오래된 것 → 최신) */
    requests: string[];
    /** 앞 문장·앞 학생에서 이어지는 요청(오래된 것 → 최신) */
    globalRequests: string[];
    /** 이 문장에서 고른 표현 이력 */
    trail: ChoiceStep[];
    toneSamples: string[];
  }): Promise<[string, string]>;
  /** 고른 문장·예전 세특·요청 → 말투 지침 */
  styleGuide(a: { chosen: string[]; toneSamples: string[]; requests: string[] }): Promise<string>;
  /** 학생 한 명 초안 */
  draft(a: DraftInput): Promise<DraftOutput>;
  /** 2·3단계 검수 */
  review(a: { kind: Tab; /** 이 학생이 든 작업의 과목 이름(가린 것) */ title?: string; questions: AiQuestion[]; student: AiStudent; draft: string; classActivities?: string[] }): Promise<ReviewIssue[]>;
  /**
   * 코드가 확신하지 못한 칸(「확인 필요」)만 AI에 칸 제목과 가린 값 몇 개를 보내 역할을 받음.
   * 확신 높은 답만 반영한 판별 결과를 돌려줌. 물을 칸이 없거나 AI를 못 쓰면 받은 그대로.
   */
  columnRoles(a: { table: SheetTable; detected: DetectedSurvey; extraNames?: string[] }): Promise<DetectedSurvey>;
}

/** AI를 쓸 수 없을 때(키 없음, 모든 키 막힘 등). message는 화면에 그대로 보임 */
export class AiUnavailable extends Error {}

/* ───── 아직 AI를 고르지 않았을 때 그 자리에서 고르게 함 ───── */
export const NOT_CHOSEN_MESSAGE = '함께 쓸 AI를 골라 주세요. 다시 누르면 고르는 창이 열립니다.';
/** 고르는 창을 닫았거나 고를 수 없을 때. 하던 일은 멈추고 다시 누를 수 있게 둠 */
export class AiNotChosen extends AiUnavailable {
  constructor() {
    super(NOT_CHOSEN_MESSAGE);
  }
}
let chooser: (() => Promise<void>) | null = null;
/** 고르는 창을 꽂음(화면이 있을 때만) */
export function setAiChooser(fn: (() => Promise<void>) | null): void {
  chooser = fn;
}
/** 고르는 창을 열고 고를 때까지 기다림. 고르지 않으면 AiNotChosen */
export async function chooseAiNow(): Promise<void> {
  if (!chooser) throw new AiNotChosen();
  await chooser();
}

/* ───── 실제 AI 호출 수 기록(학생당 호출 상한용) ───── */
const callCounts = new WeakMap<object, number>();

/** 이 결과를 만드는 데 실제로 AI(프로바이더)를 부른 횟수를 붙임 */
export function noteCalls<T extends object>(result: T, calls: number): T {
  callCounts.set(result, calls);
  return result;
}

const resultWarnings = new WeakMap<object, string[]>();
/** 결과에 화면에 보일 경고를 붙임(없으면 그대로) */
export function noteWarnings<T extends object>(result: T, warnings: string[]): T {
  if (warnings.length) resultWarnings.set(result, [...warnings]);
  return result;
}
/** 결과에 붙은 경고(없으면 빈 목록) */
export const warningsOf = (result: object | null | undefined): string[] => (result && resultWarnings.get(result)) || [];

/** 결과에 붙은 실제 호출 수. 기록이 없으면(가짜 AI 등) 1 */
export const callsOf = (result: object | null | undefined): number => (result && callCounts.get(result)) ?? 1;

let real: AiTasks | null = null;
/** 꽂힌 연결이 넣은 키(또는 작업실 연결)로 도는 기본 연결(realAi.ts)인지 */
let realUsesKeys = false;
let forceMock = false;

export function setRealAi(impl: AiTasks | null, opts: { usesKeys?: boolean } = {}): void {
  real = impl;
  realUsesKeys = !!impl && opts.usesKeys === true;
}
/** 키 없이도 바로 쓸 수 있는 연결이 꽂혀 있는지(시험용으로 꽂은 연결 등). 키로 도는 기본 연결이면 false(키를 따로 봐야 함) */
export function hasDirectAi(): boolean {
  return real !== null && !realUsesKeys;
}
/** 시험용: 가짜 응답으로 고정 */
export function setMock(v: boolean): void {
  forceMock = v;
}

export function isMock(): boolean {
  if (forceMock) return true;
  const h = typeof location === 'undefined' ? '' : location.hash;
  return /(^#|[#&])(demo|mock)\b/.test(h);
}

export function ai(): AiTasks {
  if (isMock()) return mockAi;
  if (!real) throw new AiUnavailable('API 키가 없습니다');
  return real;
}

/** 문장 고르기와 말투 확인용 창구. 이 일들을 못 하는 연결이면 오류 */
export function toneAi(): ToneTasks {
  const { tonePairs, toneDecide, tonePreview } = ai();
  if (!tonePairs || !toneDecide || !tonePreview) throw new AiUnavailable('지금 연결로는 표현을 정할 수 없습니다');
  return { tonePairs, toneDecide, tonePreview };
}

/* ───── 설정 화면의 「시험」 단추 ───── */
export type KeyTester = (k: KeyEntry) => Promise<{ ok: boolean; message: string }>;
let tester: KeyTester | null = null;
export function setKeyTester(fn: KeyTester | null): void {
  tester = fn;
}
/** 키 하나로 가장 싼 호출을 한 번 해 봄 */
export async function testKey(k: KeyEntry): Promise<{ ok: boolean; message: string }> {
  if (isMock()) return { ok: true, message: '정상' };
  if (!tester) throw new AiUnavailable('시험할 수 없습니다');
  return tester(k);
}
