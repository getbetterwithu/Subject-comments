/**
 * 화면이 AI를 부르는 하나뿐인 창구. 화면은 src/ai를 직접 부르지 않고 ai()만 씁니다.
 * - 주소 끝이 #demo 또는 #mock이면 가짜 응답(mockAi)으로 돕니다.
 * - 진짜 연결은 src/app/realAi.ts가 setRealAi()로 꽂습니다.
 */
import type { Competency, VirtualStudent, CompEvidence, ReviewIssue, Tab } from '../types';
import { mockAi } from './mockAi';
import type { KeyEntry } from './keyStore';

export interface AiQuestion {
  no: number;
  title: string;
}
/** 이름을 가린 학생 한 명 */
export interface AiStudent {
  /** 「학생 A」 */
  label: string;
  answers: Record<number, string>;
}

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
  /** 「다시 만들기」에 적은 분량·말투 지시 */
  instruction: string;
}
export interface DraftOutput {
  /** 응답이 부족해 쓰지 않았으면 false */
  enough: boolean;
  comps: CompEvidence[];
  picked: string[];
  draft: string;
}

export interface AiTasks {
  /** 역량 후보 16개 */
  keywords(a: { kind: Tab; questions: AiQuestion[]; students: AiStudent[] }): Promise<Competency[]>;
  /** 서로 다른 역량 조합의 가상 학생 3명 */
  virtualStudents(a: { questions: AiQuestion[]; students: AiStudent[]; order: string[] }): Promise<VirtualStudent[]>;
  /** 이번 역량 문장의 두 표현 */
  sentencePair(a: {
    questions: AiQuestion[];
    student: VirtualStudent;
    comp: string;
    /** 앞서 고른 문장 */
    chosen: string[];
    /** 떨어진 표현(다시 내지 않음) */
    rejected: string[];
    /** 다듬을 때: 고른 문장과 요청 */
    base?: string;
    request?: string;
    toneSamples: string[];
  }): Promise<[string, string]>;
  /** 고른 문장·예전 세특·요청 → 말투 지침 */
  styleGuide(a: { chosen: string[]; toneSamples: string[]; requests: string[] }): Promise<string>;
  /** 학생 한 명 초안 */
  draft(a: DraftInput): Promise<DraftOutput>;
  /** 2·3단계 검수 */
  review(a: { kind: Tab; questions: AiQuestion[]; student: AiStudent; draft: string }): Promise<ReviewIssue[]>;
}

/** AI를 쓸 수 없을 때(키 없음, 모든 키 막힘 등). message는 화면에 그대로 보임 */
export class AiUnavailable extends Error {}

let real: AiTasks | null = null;
let forceMock = false;

export function setRealAi(impl: AiTasks | null): void {
  real = impl;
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
