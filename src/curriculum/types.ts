/** 단원 자료의 모양(교육과정 성취기준). 자료는 src/curriculum/ 아래 과목별 파일 */
export type Revision = '2022' | '2015';
export interface Standard {
  /** 대괄호 뺀 부호. 예: 9수01-01, 9사(지리)01-01 */
  code: string;
  /** 고시 원문 그대로(줄바꿈만 이음) */
  text: string;
  /** 선생님이 고를 때 보는 짧은 이름, 20자 이내 */
  short: string;
  /** 그 성취기준의 해설 원문(있을 때만) */
  note?: string;
}
export interface Unit {
  /** 바뀌지 않는 이름. 예: 2022-수학-01-1 */
  id: string;
  area: string;
  name: string;
  /** 보통 배우는 학년. 근거가 있을 때만 */
  grade?: 1 | 2 | 3;
  standards: Standard[];
}
export interface SubjectUnits { subject: string; revision: Revision; source: string; units: Unit[] }
