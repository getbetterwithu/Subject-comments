/** 과목별 기본 설문틀 14개(과목 고르기 화면의 카드 순서) */
import type { SurveyTemplate } from '../types';
import korean from './국어.json';
import english from './영어.json';
import math from './수학.json';
import social from './사회.json';
import history from './역사.json';
import science from './과학.json';
import techHome from './기술가정.json';
import informatics from './정보.json';
import hanmun from './한문.json';
import music from './음악.json';
import art from './미술.json';
import pe from './체육.json';
import moral from './도덕.json';
import career from './진로.json';

export const TEMPLATES: readonly SurveyTemplate[] = [
  korean, english, math, social, history, science, techHome, informatics, hanmun, music, art, pe, moral, career,
] as SurveyTemplate[];

/** 과목 이름으로 기본 설문틀 찾기(목록에 없으면 null) */
export const templateOf = (subject: string): SurveyTemplate | null => TEMPLATES.find((t) => t.subject === subject) ?? null;

/** 기본 설문틀을 복사해 돌려줌(고쳐도 기본판은 그대로) */
export const copyTemplate = (t: SurveyTemplate): SurveyTemplate => JSON.parse(JSON.stringify(t)) as SurveyTemplate;
