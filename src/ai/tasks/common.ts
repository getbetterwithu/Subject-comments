import { GISAEYORYEONG_KNOWLEDGE } from '../knowledge';
import type { Effort, JsonSchema } from '../types';

export type WritingMode = 'subject' | 'club';

export interface Question {
  no: number;
  text: string;
}

/** AI로 보내는 한 학생의 응답. label은 「학생 A」처럼 가린 이름. */
export interface StudentResponses {
  label: string;
  answers: { no: number; text: string }[];
}

export const CORE_COMPETENCIES = [
  '자기관리 역량',
  '지식정보처리 역량',
  '창의적 사고 역량',
  '심미적 감성 역량',
  '협력적 소통 역량',
  '공동체 역량',
] as const;

/** 모든 문장 생성 작업에 공통으로 붙는 작성 규칙. 지식 문서와 함께 캐시됨. */
export const COMMON_WRITING_RULES = `# 이 도구에서 문장을 쓸 때 지킬 규칙

- 모든 문장은 명사형 어미(~함, ~임, ~음, ~보임, ~드러남 등)로 끝낸다.
- 가운뎃점(·, ･), 글머리 기호, 번호, 괄호 강조, 따옴표 강조 같은 특수문자를 쓰지 않는다. 나열은 「와」, 「과」, 쉼표로 한다.
- 학생 응답에 없는 사실(활동, 결과물, 수치, 횟수, 역할, 감정)을 새로 만들지 않는다.
- 응답 내용을 「정리함」, 「해석함」, 「설명함」, 「제안함」처럼 교사가 관찰한 행동 동사로 옮기는 것은 허용한다.
- 응답보다 정도를 부풀리지 않는다(「조금 이해함」을 「깊이 이해함」으로 쓰지 않음). 「탁월함」, 「매우 뛰어남」 같은 근거 없는 최상급 평가를 붙이지 않는다.
- 학교명, 학생 이름, 대학명, 기관명, 상호명, 강사명, 대회와 수상, 공인어학시험, 자격증, 논문, 도서출간, 부모의 직업과 지위, 장학금을 쓰지 않는다(기재요령 1-3, 1-4).
- 「학생 A」 같은 가린 이름도 본문에 쓰지 않는다. 주어 없이 쓴다.
- 「AI」, 「인공지능이」 같은 작성 과정 언급, 교사의 감상, 과장된 수식어를 넣지 않는다.
- 응답은 한국어로 쓴다.`;

/** 모든 호출의 맨 앞(캐시 대상). 실행 중 바뀌지 않는 고정 문자열. */
export const CACHEABLE_PREFIX = `${GISAEYORYEONG_KNOWLEDGE}\n\n${COMMON_WRITING_RULES}`;

export interface TaskRequest {
  system: string;
  user: string;
  schema: JsonSchema;
  effort: Effort;
  maxTokens: number;
}

export interface TaskDef<In, Out> {
  name: string;
  build(input: In): TaskRequest;
  /** 스키마로 잡지 못하는 규칙 검사. 문제 목록을 돌려주면 형식 오류로 처리. */
  check?(output: Out, input: In): string[];
}

export const modeName = (mode: WritingMode, subjectName: string): string =>
  mode === 'club' ? `동아리활동 특기사항(동아리: ${subjectName})` : `과목별 세부능력 및 특기사항(과목: ${subjectName})`;

export function renderQuestions(questions: Question[]): string {
  return questions.map((q) => `[문항 ${q.no}] ${q.text}`).join('\n');
}

export function renderStudent(s: StudentResponses): string {
  const lines = s.answers.map((a) => `  문항 ${a.no}: ${a.text.trim() || '(응답 없음)'}`);
  return `<${s.label}>\n${lines.join('\n')}`;
}

export function renderStudents(students: StudentResponses[]): string {
  return students.map(renderStudent).join('\n\n');
}

export const normalize = (s: string): string => s.replace(/\s+/g, ' ').trim();

// 스키마 조각
export const str = { type: 'string' } as const;
export const int = { type: 'integer' } as const;
export const strArr = { type: 'array', items: str } as const;
export const intArr = { type: 'array', items: int } as const;
export const obj = (properties: Record<string, unknown>, required = Object.keys(properties)): JsonSchema => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
