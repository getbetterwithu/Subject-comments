/**
 * 종합의견 단계 막대의 판단(완료·잠금·지금 할 일). 그리기는 세특 router.ts가 함.
 * 2단계는 응답을 올리거나 「연습 반」을 열면 열림(응답 전에도 해 볼 수 있게).
 */
import type { HrScreenId } from '../types';
import type { ClassView } from './api';
import { HR_FORM_STEPS, HR_STEPS, HR_WRITE_STEPS, hrGroupOf, type HrGroup } from './steps';

export type HrStepState = 'done' | 'todo' | 'skip';

const studentsOf = (v: ClassView | null): number => v?.summary.students.length ?? 0;

export function hrStepState(id: HrScreenId, v: ClassView | null): HrStepState {
  if (!v) return 'todo';
  const n = studentsOf(v);
  switch (id) {
    case 'hrClass':
      return 'done';
    case 'hrSurvey':
      return n > 0 ? 'done' : 'todo';
    case 'hrUpload':
      return n > 0 ? 'done' : 'todo';
    case 'hrTone':
      return v.tone.confirmed ? 'done' : 'todo';
    case 'hrDrafts':
      return n > 0 && v.summary.counts7.checked === n ? 'done' : 'todo';
    default:
      return 'todo';
  }
}

export function hrLockReason(id: HrScreenId, v: ClassView | null): string | null {
  if (id === 'hrClass') return null;
  if (!v) return '학년·반을 먼저 정해 주세요';
  if (hrGroupOf(id) === 'write' && studentsOf(v) === 0) return '응답을 올리거나 「연습 반」으로 해 보세요';
  return null;
}

export const hrHeadline = (id: HrScreenId): string => HR_STEPS.find((s) => s.id === id)?.headline ?? '';

export const hrGroupSteps = (g: HrGroup) => (g === 'form' ? HR_FORM_STEPS : HR_WRITE_STEPS);

/** 단계 막대 위 묶음 이름(세특 STEP_GROUPS와 같은 자리) */
export const HR_GROUP_LABEL: Record<HrGroup, string> = { form: '설문 만들기', write: '종합의견 쓰기' };
