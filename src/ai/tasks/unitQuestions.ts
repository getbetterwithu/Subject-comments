// 단원 서술형 문항과 그 둘레의 꼴. 접수35부터 단원 문항은 코드가 만듦(unitItem). AI로 단원 문항을 쓰던 길은 지움.

import type { Standard, Unit } from '../../curriculum/types';
import type { SurveyItem } from '../../forms/types';

/** 과목 틀의 문항에서 가져온 역량 */
export type CompetencyItem = SurveyItem & { common?: string[] };

export interface PickedUnit {
  unit: Unit;
  /** 고른 성취기준 부호. 비면 그 단원의 것 전부 */
  codes?: string[];
  /** 수업에서 실제로 한 활동 한 줄. 없을 수 있음 */
  activity?: string;
}

/** 활동 문항 하나의 짝(활동 자료를 만드는 스크립트가 씀). no는 1부터 */
export interface UnitSlot {
  no: number;
  competency: CompetencyItem;
  unit: Unit;
  standards: Standard[];
  activity: string;
  focus: Focus;
}

/** 활동이 묻던 일(활동 자료에 남아 있는 표시) */
export type Focus = 'stuck' | 'choice' | 'change';

export const NONE_OPTION = '해당 없음';

/**
 * 단원 문항(서술형). 소유자 결정(접수35): 고르기 질문과 보기 없이, 단원마다 쓰기 문항 하나만 둔다.
 * 고른 수업 활동은 학생이 떠올릴 거리로 문항 아래에 작게 보인다(activities). 문항 수는 늘리지 않는다.
 */
export const unitWriteQuestion = (unitName: string): string => `${unitName.trim()} 단원을 통해 배운 것 중 가장 기억에 남는 것을 써 주세요.`;

/** 답의 예: 한 가지를 구체적으로 쓴 예 하나. 선생님만 봄 */
export const UNIT_WRITE_EXAMPLE = '친구와 서로 다른 결과가 나와서 과정을 하나씩 다시 짚어 보니, 내가 한 단계를 건너뛰었다는 것을 알게 된 일이 가장 기억에 남아요.';

/** 단원 하나의 서술형 문항 */
export function unitItem(unit: Pick<Unit, 'id' | 'name' | 'standards'>, competency: string, activities: readonly string[]): SurveyItem & { unitId: string; codes: string[] } {
  const names = activities.map((a) => a.trim()).filter(Boolean);
  return {
    id: `${unit.id}-q`,
    competency,
    unitId: unit.id,
    codes: unit.standards.map((x) => x.code),
    write: { question: unitWriteQuestion(unit.name) },
    example: UNIT_WRITE_EXAMPLE,
    ...(names.length ? { activities: names } : {}),
  };
}
