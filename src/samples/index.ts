/** 과목마다 하나씩 있는 체험용 응답(모두 지어낸 것). 문항 글은 단원 3칸 문항과 같음(scripts/make-samples.mjs로 맞춤) */
import type { SurveyItem } from '../forms/types';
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
  /** 설문을 만들 때 고른 단원의 문항 묶음(고르기 + 쓰기). activities는 그 단원에서 고른 활동(src/curriculum/activities의 2022 활동 이름, 고르기 보기와 같음) */
  items: (SurveyItem & { unitId: string; activities: string[] })[];
  /** 학생마다 응답 칸 순서대로 낸 답(묶음마다 고른 활동, 쓴 글) */
  students: string[][];
}

export const SAMPLES: readonly Sample[] = [
  korean, english, math, social, history, science, techHome, informatics, hanmun, music, art, pe, moral, career,
];
