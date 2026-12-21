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
  /** 시트에서 제목 줄이 있던 줄(0부터, 빈 줄 포함). 맨 위 설문 제목 줄 등을 건너뛴 경우 0보다 큼 */
  headerRow?: number;
}

/**
 * 칸 역할
 * - meta: 설문 도구가 넣은 칸(응답일시, 참여자, 이메일 등). 문항 번호를 매기지 않음
 * - idName: 학번과 이름이 한 칸에 섞인 문항
 * - id / name: 학번, 이름이 따로 있는 문항
 * - grade / class / number: 학년, 반, 번호가 따로 있는 문항. 합쳐서 학번을 만듦(1학년 2반 3번 → 10203)
 * - unsure: 제목이나 값이 학번·이름 칸 같지만 확실하지 않은 칸. 선생님이 확인
 * - question: 나머지 문항(객관식이면 ColumnInfo.choice)
 * - exclude: 선생님이 뺀 문항. 번호는 남기고 쓰지 않음
 */
export type ColumnRole =
  | 'meta'
  | 'idName'
  | 'id'
  | 'name'
  | 'grade'
  | 'class'
  | 'number'
  | 'unsure'
  | 'question'
  | 'exclude';

/** 학번·이름을 꺼내는 칸 역할 */
export const IDENTITY_ROLES: readonly ColumnRole[] = ['idName', 'id', 'name', 'grade', 'class', 'number'];

/** 판별 확신: high는 그대로 써도 됨, low는 AI나 선생님 확인 대상 */
export type Confidence = 'high' | 'low';

/** 메타 칸의 종류(값 모양이나 제목으로 안 것) */
export type MetaKind = 'timestamp' | 'email' | 'participant' | 'score' | 'rowNo' | 'empty' | 'other';

/** 칸 역할을 정한 곳 */
export type RoleSource = 'code' | 'ai' | 'teacher';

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
  /** 판별 확신. 예전 저장 파일에는 없을 수 있음(없으면 high로 봄) */
  confidence?: Confidence;
  /** 객관식(고르기) 문항 */
  choice?: boolean;
  /** meta일 때 그 종류 */
  metaKind?: MetaKind;
  /** 역할을 정한 곳(없으면 code) */
  source?: RoleSource;
  /** AI가 판단한 이유 한 줄(있으면 화면에 함께 보임) */
  reason?: string;
}

export interface Question {
  /** 설문 원래 번호. 문항 속 「3번에서」와 맞음 */
  no: number;
  col: number;
  title: string;
  /** 예·아니오처럼 짧은 답 문항 */
  short: boolean;
  /** 객관식(고르기) 문항 */
  choice?: boolean;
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

/** 같은 학번으로 여러 번 낸 응답 묶음 */
export interface DuplicateGroup {
  studentId: string;
  /** 같은 학번으로 낸 모든 응답(표 순서) */
  candidates: StudentResponse[];
  /** 지금 고른 응답의 줄 번호(StudentResponse.row) */
  pickedRow: number;
  /** 기본값(마지막에 낸 응답)의 줄 번호 */
  latestRow: number;
}

export interface DetectedSurvey {
  columns: ColumnInfo[];
  /** 학번·이름 문항을 뺀 문항 */
  questions: Question[];
  students: StudentResponse[];
  /** 같은 학번으로 두 번 이상 낸 학생 목록(없으면 생략) */
  duplicates?: DuplicateGroup[];
  /** 학번·이름 칸을 못 찾았을 때 true */
  missingIdentity: boolean;
  /** 「확인 필요」 칸 위치. 예전 저장 파일에는 없을 수 있음 */
  unsureCols?: number[];
  /** 확신이 낮은 칸 위치(AI 보조·선생님 확인 대상). 예전 저장 파일에는 없을 수 있음 */
  lowConfidenceCols?: number[];
  /** 학번을 못 꺼낸 학생 수(이름만 있는 경우 등) */
  studentsWithoutId?: number;
}
