export interface SurveyItem {
  id: string;            // 문항을 고쳐도 바뀌지 않는 이름
  competency: string;    // 이 문항이 드러내는 역량
  /** 고르기 질문. 예전 설문과 과목 기본 문항에만 있음. 단원 문항(서술형)에는 없음 */
  choice?: { question: string; multiple: boolean; options: string[] };
  write: { question: string };
  example?: string;      // 답의 예. 선생님만 봄
  teacherHint?: string;  // 선생님이 바꿀 곳. 선생님만 봄
  unitId?: string;       // 단원과 엮어 만든 문항이면 그 단원(src/curriculum의 id)
  codes?: string[];      // 그 단원에서 고른 성취기준 부호
  activity?: string;     // 이 문항이 묻는 수업 활동의 이름. 선생님 화면에만 보이고 구글 설문에는 보내지 않음
  activities?: string[]; // 단원 문항(서술형)에서 학생이 떠올릴 수업 활동 이름들. 문항 아래에 작게 보임
}
export interface SurveyTemplate { subject: string; title: string; intro: string; items: SurveyItem[] }
