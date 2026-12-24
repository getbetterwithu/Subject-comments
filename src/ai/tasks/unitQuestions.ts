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
 * 단원 문항(접수39·44 소유자 승인): 단원마다 한 묶음. 묶음 제목은 단원 이름, 고르기(체크박스, 최대 2개)는 그 단원에서 가장 기억에 남는 활동,
 * 보기는 선생님이 고른 활동 이름과 맨 끝의 기타(직접 쓰기), 쓰기는 고른 활동${count <= 2 ? "" : "(1~2개)"}을 선택한 이유·알게 되거나 생각이 바뀐 점·더 해 본 것.
 * 쓰기 질문에 단원 이름을 넣어 단원마다 글이 달라야 응답 칸이 섞이지 않는다.
 */
export const unitPickQuestion = (unitName: string, count = 3): string => `‘${unitName.trim()}’ 단원에서 가장 기억에 남는 활동을 ${count <= 2 ? "한 개" : "2개까지"} 골라 주세요.`;
export const unitReasonQuestion = (unitName: string, count = 3): string =>
  `‘${unitName.trim()}’ 단원에서 고른 활동${count <= 2 ? "" : "(1~2개)"}을 선택한 이유, 하면서 알게 되거나 생각이 바뀐 점, 그 뒤에 더 찾아보거나 해 본 것이 있으면 함께 써 주세요.`;
/** 단원 고르기 질문인지(예전 하나 고르기와 접수44의 2개까지 고르기 모두 인정) */
export const UNIT_PICK_RE = /단원에서 가장 기억에 남는 활동(?:은 무엇인가요|을\s*(?:2개까지|한\s*개)\s*골라\s*주세요)/;

/** 고른 활동이 없을 때(또는 ec1f340 서술형 설문)의 쓰기 질문. 활동 자료의 문항 글도 이것 */
export const unitWriteQuestion = (unitName: string): string => `${unitName.trim()} 단원을 통해 배운 것 중 가장 기억에 남는 것을 써 주세요.`;

/** 답의 예(선생님만 봄). 과목마다 다른 장면으로 씀. 고른 이유, 알게 되거나 생각이 바뀐 점, 더 해 본 것이 한 덩이로 들어 있음 */
const UNIT_EXAMPLES: Record<string, string> = {
  국어: '모둠마다 같은 글의 주장을 다르게 읽어서 이 활동을 골랐어요. 근거 문장을 하나씩 짚어 보니 제가 예시를 주장으로 잘못 읽었다는 걸 알았고, 그 뒤 신문 사설 한 편을 같은 방법으로 읽어 봤어요.',
  영어: '처음에는 듣기 내용을 하나도 못 알아들어서 이 활동이 기억에 남아요. 낱말보다 숫자와 시간을 먼저 잡으니 흐름이 들렸고, 집에서 짧은 영어 방송을 그렇게 다시 들어 봤어요.',
  수학: '식이 안 세워져서 오래 붙잡고 있던 활동이라 골랐어요. 표로 바꿔 보니 두 양이 일정하게 늘어난다는 걸 알게 되었고, 다른 요금 문제도 표부터 그려서 풀어 봤어요.',
  사회: '같은 지도를 보고도 친구와 해석이 달라서 이 활동을 골랐어요. 범례를 다시 읽고 나서 인구가 많은 곳과 넓은 곳이 다르다는 걸 알았고, 우리 시의 인구 자료도 찾아봤어요.',
  역사: '왕이 마음대로 다스렸다고 생각했는데 그게 아니어서 기억에 남아요. 신하가 왕에게 반대한 기록을 읽고 생각이 바뀌었고, 다른 시대에도 왕에게 반대 의견을 내는 관청이 있었는지 더 찾아봤어요.',
  과학: '예상과 반대 결과가 나와서 이 실험을 골랐어요. 조건을 하나만 바꿔 다시 재 보니 처음에 두 가지를 함께 바꿨던 게 문제였고, 집에서 물의 양만 달리해 한 번 더 해 봤어요.',
  기술가정: '처음 만든 것이 쓰기 불편해서 고쳐 본 활동이라 골랐어요. 손잡이 높이를 바꾸니 훨씬 편해져서 쓰는 사람을 먼저 생각해야 한다는 걸 알았고, 집 물건의 손잡이도 살펴봤어요.',
  정보: '프로그램이 자꾸 틀린 값을 내서 오래 고친 활동이라 골랐어요. 변수를 하나씩 출력해 보니 반복문 위치가 문제였다는 걸 알았고, 그 뒤 다른 과제에서도 값을 먼저 찍어 보며 짰어요.',
  한문: '글자 모양이 비슷해서 자꾸 헷갈렸던 활동이라 골랐어요. 부수의 뜻을 알고 나니 글자 뜻이 이어져 보였고, 같은 부수를 가진 글자를 더 모아 봤어요.',
  음악: '합주에서 우리 파트만 빨라져서 기억에 남는 활동이에요. 다른 파트 소리를 들으며 박자를 맞추니 소리가 하나로 모인다는 걸 알았고, 다음 시간에는 메트로놈을 켜고 따로 연습해 봤어요.',
  미술: '처음 써 본 재료라 망칠까 걱정했던 활동이라 골랐어요. 물을 많이 섞으니 번지는 느낌이 오히려 하늘 표현에 맞는다는 걸 알았고, 다음 작품에서 그 방법을 다시 써 봤어요.',
  체육: '처음에는 전혀 안 되던 동작이라 이 활동을 골랐어요. 발 순서를 나눠 연습하니 한 부분씩 익히면 전체 동작이 된다는 걸 알았고, 점심시간에 친구와 몇 번 더 맞춰 봤어요.',
  도덕: '친구들 생각이 둘로 갈려서 오래 이야기한 활동이라 골랐어요. 처음에는 규칙을 지키는 쪽만 옳다고 봤는데 상대의 사정을 들으니 규칙에도 예외를 따져 볼 수 있다고 생각이 바뀌었고, 비슷한 사례를 뉴스에서 찾아봤어요.',
  진로: '전혀 몰랐던 직업을 알게 된 활동이라 골랐어요. 하는 일을 조사해 보니 제가 좋아하는 정리하는 일과 이어진다는 걸 알았고, 그 직업을 가진 사람의 인터뷰를 더 찾아 읽었어요.',
};
/** 목록에 없는 과목(직접 적은 과목)의 답의 예 */
const UNIT_EXAMPLE_ANY = '친구와 결과가 달라서 이 활동을 골랐어요. 과정을 하나씩 다시 짚어 보니 제가 한 단계를 건너뛰었다는 걸 알았고, 다음 시간에 그 단계를 넣어 다시 해 봤어요.';
export const unitExample = (subject: string): string => UNIT_EXAMPLES[subject.trim()] ?? UNIT_EXAMPLE_ANY;

/** ec1f340 서술형 문항의 답의 예(고른 활동이 없을 때 씀) */
export const UNIT_WRITE_EXAMPLE = '친구와 서로 다른 결과가 나와서 과정을 하나씩 다시 짚어 보니, 내가 한 단계를 건너뛰었다는 것을 알게 된 일이 가장 기억에 남아요.';

/** 단원 하나의 문항 묶음. 고른 활동이 있으면 묶음 제목·고르기·쓰기, 없으면 서술형 하나 */
export function unitItem(unit: Pick<Unit, 'id' | 'name' | 'standards'>, _subject: string, competency: string, activities: readonly string[]): SurveyItem & { unitId: string; codes: string[] } {
  const names: string[] = [];
  for (const a of activities) {
    const t = a.trim();
    if (t && !names.includes(t)) names.push(t);
  }
  const base = { id: `${unit.id}-q`, competency, unitId: unit.id, codes: unit.standards.map((x) => x.code) };
  if (!names.length) return { ...base, write: { question: unitWriteQuestion(unit.name) } };
  return {
    ...base,
    group: unit.name.trim(),
    choice: { question: unitPickQuestion(unit.name, names.length), multiple: names.length > 2, maxSelect: names.length > 2 ? 2 : 1, options: names, other: true },
    write: { question: unitReasonQuestion(unit.name, names.length) },
    activities: names,
  };
}
