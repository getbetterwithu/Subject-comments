/** 과목마다 하나씩 있는 체험용 응답(모두 지어낸 것). scripts/make-samples.mjs가 만든 파일을 모아 둔 곳 */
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

export interface Sample {
  subject: string;
  /** 문항 id와, 이 표본에서 고른 보기 */
  items: { id: string; options: string[] }[];
  /** 학생마다 문항 순서대로 [고른 보기 번호들, 쓴 글] 되풀이 */
  students: (number[] | string)[][];
}

export const SAMPLES: readonly Sample[] = [
  korean, english, math, social, history, science, techHome, informatics, hanmun, music, art, pe, moral, career,
];
