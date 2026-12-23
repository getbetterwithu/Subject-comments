export interface SurveyItem {
  id: string;            // 문항을 고쳐도 바뀌지 않는 이름
  competency: string;    // 이 문항이 드러내는 역량
  /**
   * 고르기 질문. 단원 문항(접수39·44)과 예전 설문에 있음. 과목 기본 문항과 ec1f340의 단원 서술형 문항에는 없음.
   * other면 보기 맨 끝에 학생이 직접 쓰는 「기타」 칸이 붙음(구글 설문의 기타 칸).
   * maxSelect가 있으면 체크박스에서 고를 수 있는 최대 개수(예: 2)
   */
  choice?: { question: string; multiple: boolean; options: string[]; other?: boolean; maxSelect?: number };
  write: { question: string };
  example?: string;      // 답의 예. 선생님만 봄
  teacherHint?: string;  // 선생님이 바꿀 곳. 선생님만 봄
  /** 이 문항의 공식 근거(교육과정 원문 구절). 선생님 화면에만 보이고 구글 설문에는 보내지 않음 */
  basis?: string;
  unitId?: string;       // 단원과 엮어 만든 문항이면 그 단원(src/curriculum의 id)
  codes?: string[];      // 그 단원에서 고른 성취기준 부호
  activity?: string;     // 이 문항이 묻는 수업 활동의 이름. 선생님 화면에만 보이고 구글 설문에는 보내지 않음
  activities?: string[]; // 단원 문항에서 고른 수업 활동 이름들(고르기 보기와 같음). 고르기가 없는 서술형이면 문항 아래에 작게 보임
  group?: string;        // 묶음 제목(단원 이름). 설문에서 이 문항 앞에 제목으로 보임
}

/** 고르기 질문이 있는 문항인지(설문 만들기·응답 맞추기·검사가 모두 이것으로 봄) */
export const hasChoice = (item: Pick<SurveyItem, 'choice'>): item is { choice: NonNullable<SurveyItem['choice']> } => !!item.choice?.question.trim();

/** 구글 설문의 「기타」 칸이 화면에 보이는 이름 */
export const OTHER_LABEL = '기타(직접 쓰기)';
export interface SurveyTemplate { subject: string; title: string; intro: string; items: SurveyItem[] }
