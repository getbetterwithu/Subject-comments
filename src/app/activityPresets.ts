/* 활동 기본 목록 데이터(workLogic·store가 함께 씀. store가 workLogic을 불러오지 않게 따로 둠) */

/**
 * 수업 활동 기본 목록(소유자 지정)과 「모든 학생 공통」 기본값. 활동 이름·공통 여부는 이 데이터로만 정함.
 * 학생별로 체크한 활동(공통 활동은 끈 학생을 뺀 모두)만 초안에 쓰임.
 * 접수43: 선생님이 목록에 남긴 활동은 모든 학생에게 켜진 채 시작함(평가 방법은 반 전체가 같음). 하지 않은 활동은 목록에서 ×로 빼고,
 * 빠진 학생만 작업 표에서 칩을 끔. 초안에는 이 가운데 학생 답에 붙일 수 있는 것만 감(workLogic.answeredActivities, rules/activityUse.activityGround)
 */
export const ACTIVITY_PRESET_DATA: readonly { name: string; common: boolean }[] = [
  { name: '발표', common: true },
  { name: '보고서 제출', common: true },
  { name: '구술 수행평가', common: true },
  { name: '인터뷰', common: true },
  { name: '동료평가', common: true },
  { name: '친구에게 설명하기', common: true },
  { name: '교사에게 설명하기', common: true },
  { name: '문제 만들기', common: true },
];

/**
 * 264 이전 저장본 전용: 「모든 학생 공통」을 한 번도 정하지 않은 옛 과목 작업은 그때 기본값(발표·보고서 제출 공통)으로 열림.
 * 이미 쓰던 작업의 학생 체크가 저절로 바뀌지 않게 그 값만 남김. 새 작업에는 쓰지 않음
 */
export const LEGACY_SUBJ_COMMON: readonly string[] = ['발표', '보고서 제출'];

/**
 * 동아리 활동 기본 목록(동아리 탭 전용). 동아리는 부원별 역할이 달라 기본 공통을 켜지 않고,
 * 교사가 해당 동아리 공통 활동만 「모든 학생 공통」으로 켠다.
 */
export const CLUB_ACTIVITY_PRESET_DATA: readonly { name: string; common: boolean }[] = [
  { name: '기획', common: false },
  { name: '자료 조사', common: false },
  { name: '토론', common: false },
  { name: '제작', common: false },
  { name: '행사 운영', common: false },
  { name: '부스 운영', common: false },
  { name: '발표회', common: false },
  { name: '협업', common: false },
];
