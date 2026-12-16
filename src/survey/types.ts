/** 설문 모듈 공통 타입. 메인이 src/types.ts로 합칠 수 있게 여기 둔다. */

/** 엑셀·CSV 한 시트를 문자열 표로 읽은 결과 */
export interface SheetTable {
  /** 읽은 시트 이름 */
  sheetName: string;
  /** 파일 안 모든 시트 이름(여러 시트일 때 고르기용) */
  sheetNames: string[];
  /** 첫 줄(제목 줄) */
  headers: string[];
  /** 제목 줄을 뺀 나머지 줄. 칸 수는 headers와 같게 맞춤, 빈 칸은 '' */
  rows: string[][];
}

/**
 * 칸 역할
 * - meta: 설문 도구가 넣은 칸(응답일시, 참여자 등). 문항 번호를 매기지 않음
 * - idName: 학번과 이름이 한 칸에 섞인 문항
 * - id / name: 학번, 이름이 따로 있는 문항
 * - unsure: 제목이나 값이 학번·이름 칸 같지만 확실하지 않은 칸. AI로 보내지 않고 선생님이 확인
 * - question: 나머지 문항
 */
export type ColumnRole = 'meta' | 'idName' | 'id' | 'name' | 'unsure' | 'question';

export interface ColumnInfo {
  /** 시트에서의 칸 위치(0부터) */
  col: number;
  /** 원래 제목 */
  header: string;
  /** 끝의 「(*)」를 뗀 제목 */
  title: string;
  role: ColumnRole;
  /** 설문 원래 번호(학번·이름 문항부터 1). meta는 없음 */
  no?: number;
}

export interface Question {
  /** 설문 원래 번호. 문항 속 「3번에서」와 맞음 */
  no: number;
  col: number;
  title: string;
  /** 예·아니오처럼 짧은 답 문항 */
  short: boolean;
}

export interface StudentResponse {
  /** 시트 rows 안 위치(0부터) */
  row: number;
  /** 학번(없으면 '') */
  studentId: string;
  /** 이름(없으면 '') */
  name: string;
  /** 문항 번호 → 답 */
  answers: Record<number, string>;
}

export interface DetectedSurvey {
  columns: ColumnInfo[];
  /** 학번·이름 문항을 뺀 문항 */
  questions: Question[];
  students: StudentResponse[];
  /** 학번·이름 칸을 못 찾았을 때 true */
  missingIdentity: boolean;
  /** 「확인 필요」 칸 위치(AI로 보내지 않음). 예전 저장 파일에는 없을 수 있음 */
  unsureCols?: number[];
}
