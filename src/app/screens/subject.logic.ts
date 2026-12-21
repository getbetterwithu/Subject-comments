/** 과목 고르기 화면의 순수 로직(설문 만들기·이어 하기 판단). 화면은 subject.ts */
import type { FormJob, FormUnits } from '../../types';
import type { SurveyTemplate } from '../../forms/types';
import { copyTemplate, templateOf } from '../../forms/templates';
import { newItem } from './questions.logic';
import { hasUnits } from './units.logic';

export const INTRO_TAIL = '잘 모르면 빈칸으로 두어도 되고, 기억나지 않는 내용을 지어내지 않아도 됩니다.';

export function newFormId(): string {
  return `form-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** 기본 설문틀을 복사한 설문 작업 하나 */
export function jobFrom(template: SurveyTemplate, units?: FormUnits): FormJob {
  return { id: newFormId(), template: copyTemplate(template), createdAt: new Date().toISOString(), ...(units ? { units: JSON.parse(JSON.stringify(units)) as FormUnits } : {}) };
}

/** 과목을 골라 새로 시작하는 설문. 단원 자료가 있는 과목은 단원 고르기부터 */
export const startJob = (template: SurveyTemplate): FormJob => jobFrom(template, hasUnits(template.subject) ? { picked: [] } : undefined);

/** 목록에 없는 과목: 문항 하나로 시작하는 설문틀 */
export function blankTemplate(subject: string): SurveyTemplate {
  const name = subject.trim();
  return {
    subject: name,
    title: `${name} 수업에서 내가 한 활동 돌아보기`,
    intro: `${name} 시간에 한 활동을 떠올리며 답해 주세요. ${INTRO_TAIL}`,
    items: [{ ...newItem([]), id: 'custom-1' }],
  };
}

/** 목록에 없는 과목: 비슷한 과목의 설문틀을 복사하고 과목 이름만 바꿈 */
export function similarTemplate(subject: string, like: SurveyTemplate): SurveyTemplate {
  const name = subject.trim();
  const t = copyTemplate(like);
  const swap = (s: string): string => s.split(like.subject).join(name);
  return { ...t, subject: name, title: swap(t.title), intro: swap(t.intro) };
}

/** 아직 고치지 않은 설문인지(기본판과 똑같은지) */
export function untouched(job: FormJob): boolean {
  const base = templateOf(job.template.subject);
  return !!base && !job.made && JSON.stringify(base) === JSON.stringify(job.template);
}

/** 아직 구글에 만들지 않은 설문(고치던 것) */
export const drafts = (forms: FormJob[] | undefined): FormJob[] => (forms ?? []).filter((f) => !f.made);
/** 구글에 만들어 응답을 기다리는 설문 */
export const waiting = (forms: FormJob[] | undefined): FormJob[] => (forms ?? []).filter((f) => !!f.made);
