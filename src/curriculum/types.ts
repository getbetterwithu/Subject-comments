/** 교육과정 개정. 2022 개정 또는 2015 개정 */
export type Revision = '2022' | '2015';

/** 성취기준 하나 */
export interface Standard {
  /** 대괄호를 뺀 부호. 예: 9수01-01, 9사(지리)01-01 */
  code: string;
  /** 고시 원문. 줄바꿈만 잇고, 띄어쓰기가 빠진 곳만 고친다 */
  text: string;
  /** 선생님이 고를 때 보는 짧은 이름. 20자 이내. 원문 낱말로만 짓는다 */
  short: string;
  /** 그 성취기준의 해설 원문. 해설이 있을 때만 */
  note?: string;
}

/** 선생님이 가르치는 단원 */
export interface Unit {
  /** 바뀌지 않는 이름. 예: 2022-수학-01-1 */
  id: string;
  /** 영역 이름(원문) */
  area: string;
  /** 단원 이름. 원문 소제목. 소제목이 없으면 영역 이름과 같다 */
  name: string;
  /** 보통 배우는 학년. 근거가 있을 때만 */
  grade?: 1 | 2 | 3;
  standards: Standard[];
}

/** 과목 하나의 단원 묶음 */
export interface SubjectUnits {
  subject: string;
  revision: Revision;
  /** 글을 가져온 고시 원문 파일 이름 */
  source: string;
  units: Unit[];
}
