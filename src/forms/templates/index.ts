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
import past from './past.json';
import past966770f from './past-966770f.json';
import lookFor from './lookFor.json';

export const TEMPLATES: readonly SurveyTemplate[] = [
  korean, english, math, social, history, science, techHome, informatics, hanmun, music, art, pe, moral, career,
] as SurveyTemplate[];

/**
 * 예전 기본 문항: 고르기 질문이 있던 것(past.json, 접수35 앞)과 공식 근거로 다시 쓰기 전의 서술형(past-966770f.json, 접수40 앞).
 * 이미 나눠 준 설문의 응답을 올렸을 때 과목과 문항 종류를 알아보는 데만 씀.
 * 새 설문에는 쓰지 않음
 */
export const PAST_TEMPLATES: readonly SurveyTemplate[] = [...(past as SurveyTemplate[]), ...(past966770f as SurveyTemplate[])];

/**
 * 기본 문항마다 그 질문이 노리는 장면 한 줄(살펴볼 점, 접수44). 선생님 화면과 AI만 씀(설문에는 보내지 않음).
 * 설문틀 JSON은 만드는 스크립트가 통째로 다시 쓰므로 문항 id를 열쇠로 따로 둠
 */
export const LOOK_FOR = lookFor as Record<string, string>;
export const lookForOf = (itemId: string): string => LOOK_FOR[itemId] ?? '';

/**
 * 화면과 설문에 보이는 과목 이름(작업군48). 교육과정 정식 이름은 「기술·가정」이고,
 * 설문틀·단원 자료에서 과목을 찾을 열쇠로는 「기술가정」을 씀
 */
export const subjectName = (subject: string): string => (subject === '기술가정' ? '기술·가정' : subject);

/** 과목 이름으로 기본 설문틀 찾기(목록에 없으면 null) */
export const templateOf = (subject: string): SurveyTemplate | null => TEMPLATES.find((t) => t.subject === subject) ?? null;

/** 기본 설문틀을 복사해 돌려줌(고쳐도 기본판은 그대로) */
export const copyTemplate = (t: SurveyTemplate): SurveyTemplate => JSON.parse(JSON.stringify(t)) as SurveyTemplate;
