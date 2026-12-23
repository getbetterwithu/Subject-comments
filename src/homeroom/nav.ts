/**
 * 종합의견 단계 막대의 판단(완료·잠금·지금 할 일). 그리기는 세특 router.ts가 함.
 * 2단계 첫 화면(응답 올리기)은 반을 정하면 열리고, 나머지는 응답을 올리거나 「연습 반」을 열면 열림(응답 전에도 해 볼 수 있게).
 */
import type { HrScreenId } from '../types';
import type { ClassView } from './api';
import { HR_FORM_STEPS, HR_STEPS, HR_WRITE_STEPS, hrGroupOf, type HrGroup } from './steps';

export type HrStepState = 'done' | 'todo' | 'skip';

const studentsOf = (v: ClassView | null): number => v?.summary.students.length ?? 0;

/**
 * 초안 단계 완료: 초안이 있는 학생을 모두 읽고 확인함(쓰는 중·아직 안 만든 학생 없음).
 * 초안이 없는 학생(근거 부족으로 쓰지 않음·작성 오류)은 세지 않아, 그런 학생 때문에 영영 미완료가 되지 않음
 */
export function hrDraftsDone(c7: ClassView['summary']['counts7']): boolean {
  return c7.ok > 0 && c7.unchecked === 0 && c7.writing === 0 && c7.pending === 0;
}

const done = (yes: boolean): HrStepState => (yes ? 'done' : 'todo');

/** 단계마다 자기 자료로 완료를 셈. 반 파일 사실(설문 만듦·순서 저장·답 고르기 저장)은 서버 summary.steps에서 옴 */
export function hrStepState(id: HrScreenId, v: ClassView | null): HrStepState {
  if (!v) return 'todo';
  const n = studentsOf(v);
  const f: Partial<NonNullable<ClassView['summary']['steps']>> = v.summary.steps ?? {};
  switch (id) {
    case 'hrClass':
      return 'done';
    case 'hrQuestions':
      // 문항 고치기: 설문을 만들었으면(또는 옛 반처럼 응답이 있으면) 문항은 정한 것으로 봄
    case 'hrSurvey':
      // 옛 반 파일엔 설문 만든 기록(form)이 없으니 응답이 있으면 만든 것으로 봄
      return done(f.surveyMade === true || n > 0);
    case 'hrUpload':
      return done(n > 0);
    case 'hrRank':
      return done(n > 0 && f.ranksSaved === true);
    case 'hrTone':
      return done(v.tone.confirmed);
    case 'hrItems':
      return done(n > 0 && f.itemsSaved === true);
    case 'hrDrafts':
      return done(n > 0 && hrDraftsDone(v.summary.counts7));
    default:
      return 'todo';
  }
}

export function hrLockReason(id: HrScreenId, v: ClassView | null): string | null {
  if (id === 'hrClass') return null;
  if (!v) return '학년·반을 먼저 정해 주세요';
  if (id !== 'hrUpload' && hrGroupOf(id) === 'write' && studentsOf(v) === 0) return '응답을 올리거나 「연습 반」으로 해 보세요';
  return null;
}

export const hrHeadline = (id: HrScreenId): string => HR_STEPS.find((s) => s.id === id)?.headline ?? '';

export const hrGroupSteps = (g: HrGroup) => (g === 'form' ? HR_FORM_STEPS : HR_WRITE_STEPS);

/** 단계 막대 위 묶음 이름(세특 STEP_GROUPS와 같은 자리) */
export const HR_GROUP_LABEL: Record<HrGroup, string> = { form: '설문 만들기', write: '종합의견 쓰기' };
