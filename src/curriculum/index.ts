/** 고시에서 뽑은 단원. 과목과 개정으로 찾는다. */
import type { Revision, SubjectUnits } from './types';
import math2022 from './data/2022-수학.json';
import science2022 from './data/2022-과학.json';
import hanmun2022 from './data/2022-한문.json';

const ALL = [math2022, science2022, hanmun2022] as unknown as SubjectUnits[];

export function unitsOf(subject: string, revision: Revision): SubjectUnits | null {
  return ALL.find((row) => row.subject === subject && row.revision === revision) ?? null;
}

/** 2022 개정은 중1 2025학년도, 중2 2026학년도, 중3 2027학년도부터 */
const FIRST_YEAR: Record<1 | 2 | 3, number> = { 1: 2025, 2: 2026, 3: 2027 };

export function revisionFor(grade: 1 | 2 | 3, schoolYear: number): Revision {
  return schoolYear >= FIRST_YEAR[grade] ? '2022' : '2015';
}
