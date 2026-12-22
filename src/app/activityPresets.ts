/* 활동 기본 목록 데이터(workLogic·store가 함께 씀. store가 workLogic을 불러오지 않게 따로 둠) */

/**
 * 수업 활동 기본 목록(소유자 지정)과 「모든 학생 공통」 기본값. 활동 이름·공통 여부는 이 데이터로만 정함.
 * 학생별로 체크한 활동(공통 활동은 끈 학생을 뺀 모두)만 초안에 쓰임.
 * 264: 처음부터 켜 둔 공통 활동이 응답에 근거 없는 학생에게도 붙어, 새 작업은 모두 꺼진 채 시작함(선생님이 실제로 한 활동만 켬)
 */
export const ACTIVITY_PRESET_DATA: readonly { name: string; common: boolean }[] = [
  { name: '발표', common: false },
  { name: '보고서 제출', common: false },
  { name: '구술 수행평가', common: false },
  { name: '인터뷰', common: false },
  { name: '동료평가', common: false },
  { name: '친구에게 설명하기', common: false },
  { name: '교사에게 설명하기', common: false },
  { name: '문제 만들기', common: false },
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
