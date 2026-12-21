/** 고시에서 뽑은 단원. 과목과 개정으로 찾는다. */
import type { Revision, SubjectUnits } from './types';
import science2022 from './data/2022-과학.json';
import korean2022 from './data/2022-국어.json';
import tech2022 from './data/2022-기술가정.json';
import moral2022 from './data/2022-도덕.json';
import art2022 from './data/2022-미술.json';
import social2022 from './data/2022-사회.json';
import math2022 from './data/2022-수학.json';
import history2022 from './data/2022-역사.json';
import english2022 from './data/2022-영어.json';
import music2022 from './data/2022-음악.json';
import info2022 from './data/2022-정보.json';
import career2022 from './data/2022-진로.json';
import pe2022 from './data/2022-체육.json';
import hanmun2022 from './data/2022-한문.json';
import science2015 from './data/2015-과학.json';
import korean2015 from './data/2015-국어.json';
import tech2015 from './data/2015-기술가정.json';
import moral2015 from './data/2015-도덕.json';
import art2015 from './data/2015-미술.json';
import social2015 from './data/2015-사회.json';
import math2015 from './data/2015-수학.json';
import history2015 from './data/2015-역사.json';
import english2015 from './data/2015-영어.json';
import music2015 from './data/2015-음악.json';
import info2015 from './data/2015-정보.json';
import career2015 from './data/2015-진로.json';
import pe2015 from './data/2015-체육.json';
import hanmun2015 from './data/2015-한문.json';

const ALL = [
  science2022, korean2022, tech2022, moral2022, art2022, social2022, math2022, history2022,
  english2022, music2022, info2022, career2022, pe2022, hanmun2022,
  science2015, korean2015, tech2015, moral2015, art2015, social2015, math2015,
  history2015, english2015, music2015, info2015, career2015, pe2015, hanmun2015,
] as unknown as SubjectUnits[];

export function unitsOf(subject: string, revision: Revision): SubjectUnits | null {
  return ALL.find((row) => row.subject === subject && row.revision === revision) ?? null;
}

/** 단원 id로 찾은 짧은 이름(없으면 빈 글자) */
export const unitName = (id: string | undefined): string => (id && ALL.flatMap((x) => x.units).find((u) => u.id === id)?.name) || '';

/** 2022 개정은 중1 2025학년도, 중2 2026학년도, 중3 2027학년도부터 */
const FIRST_YEAR: Record<1 | 2 | 3, number> = { 1: 2025, 2: 2026, 3: 2027 };

export function revisionFor(grade: 1 | 2 | 3, schoolYear: number): Revision {
  return schoolYear >= FIRST_YEAR[grade] ? '2022' : '2015';
}
