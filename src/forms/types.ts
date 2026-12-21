export interface SurveyItem {
  id: string;            // 문항을 고쳐도 바뀌지 않는 이름
  competency: string;    // 이 문항이 드러내는 역량
  choice: { question: string; multiple: boolean; options: string[] };
  write: { question: string };
  example?: string;      // 답의 예. 선생님만 봄
  teacherHint?: string;  // 선생님이 바꿀 곳. 선생님만 봄
}
export interface SurveyTemplate { subject: string; title: string; intro: string; items: SurveyItem[] }
