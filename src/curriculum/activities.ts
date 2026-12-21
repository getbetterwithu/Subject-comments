// 단원마다 선생님이 고를 「주요 활동」과, 고른 활동을 묻는 문항 하나씩. 필요한 과목만 읽음
import type { BankItem } from './bank';
import type { Revision } from './types';

/** 활동 하나 = 학생에게 물을 문항 하나 */
export interface ActivityItem extends BankItem {
  /** 선생님 화면에 보이는 활동 이름. 「두 요금제를 일차함수 그래프로 비교하기」처럼 수업 장면이 떠오르는 말 */
  activity: string;
}
export interface ActivityBank { subject: string; revision: Revision; items: ActivityItem[] }

const files = import.meta.glob<ActivityBank>('./activities/*.json', { import: 'default' });

/** 그 과목의 활동 목록. 아직 만들지 않았으면 null */
export const loadActivityBank = async (subject: string, revision: Revision): Promise<ActivityBank | null> =>
  (await files[`./activities/${revision}-${subject}.json`]?.()) ?? null;

export const activityId = (unitId: string, no: number): string => `${unitId}-a${no}`;
