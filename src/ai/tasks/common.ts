import { GISAEYORYEONG_KNOWLEDGE, GISAEYORYEONG_MIDDLE_KNOWLEDGE } from '../knowledge';
import { BANNED_NOTE } from '../../rules/bannedWords';
import type { Effort, JsonSchema } from '../types';

export type WritingMode = 'subject' | 'club';

export interface Question {
  no: number;
  text: string;
  /** 보기에서 고르는 문항. 반 학생들의 답이 글자까지 같음 */
  choice?: boolean;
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

/** 소유자 결정(2026-12-21): 제목과 이름에는 작은따옴표를 씀 */
export const NAME_QUOTES = '책, 작품, 글, 노래의 제목과 활동, 프로젝트, 토론 주제에 붙은 이름은 작은따옴표(‘ ’)로 묶는다(‘교실에 화분이 꼭 필요한가’를 주제로). 강조하려고 묶지 않고, 발표나 모둠 실험 같은 평범한 활동 이름도 묶지 않는다. 큰따옴표와 「」는 쓰지 않는다.';

/** 모든 문장 생성 작업에 공통으로 붙는 작성 규칙. 지식 문서와 함께 캐시됨. */
export const COMMON_WRITING_RULES = `# 이 도구에서 문장을 쓸 때 지킬 규칙

- 모든 문장은 명사형 어미(~함, ~임, ~음, ~보임, ~드러남 등)로 끝낸다.
- 가운뎃점(·, ･), 글머리 기호, 번호, 괄호 강조 같은 특수문자를 쓰지 않는다. 나열은 「와」, 「과」, 쉼표로 한다.
- ${NAME_QUOTES}
- ${BANNED_NOTE}
- 학생 응답에 없는 사실(활동, 결과물, 수치, 횟수, 역할, 감정)을 새로 만들지 않는다.
- 응답 내용을 「정리함」, 「해석함」, 「설명함」, 「제안함」처럼 교사가 관찰한 행동 동사로 옮기는 것은 허용한다.
- 응답보다 정도를 부풀리지 않는다(「조금 이해함」을 「깊이 이해함」으로 쓰지 않음). 「탁월함」, 「매우 뛰어남」 같은 근거 없는 최상급 평가를 붙이지 않는다.
- 학교명, 학생 이름, 대학명, 기관명, 상호명, 강사명, 대회와 수상, 공인어학시험, 자격증, 논문, 도서출간, 부모의 직업과 지위, 장학금을 쓰지 않는다(기재요령 1-3, 1-4).
- 「학생 A」 같은 가린 이름도 본문에 쓰지 않는다. 주어 없이 쓴다.
- 「AI」, 「인공지능이」 같은 작성 과정 언급, 교사의 감상, 과장된 수식어를 넣지 않는다.
- 응답은 한국어로 쓴다.`;

/** 모든 호출의 맨 앞(캐시 대상). 실행 중 바뀌지 않는 고정 문자열. 고등학교이거나 학교급을 모를 때 */
export const CACHEABLE_PREFIX = `${GISAEYORYEONG_KNOWLEDGE}\n\n${COMMON_WRITING_RULES}`;
/** 중학교 작업의 맨 앞(캐시 대상). 중학교 기재요령 발췌 + 공통 규칙. 고정 문자열 */
export const CACHEABLE_PREFIX_MIDDLE = `${GISAEYORYEONG_MIDDLE_KNOWLEDGE}\n\n${COMMON_WRITING_RULES}`;

export type SchoolLevel = 'middle' | 'high';

/** 학교급과 학년. 선생님이 고른 학교급(설문 올리기의 「중학교」), 학번에서 읽은 학년. 모르면 비움 */
export interface SchoolInfo {
  level?: SchoolLevel;
  grade?: number;
}

/** 「중학교 1학년」, 「고등학교」. 학교급을 모르면 빈 문자열(학년만으로는 쓰지 않음) */
export function schoolLabel(school: SchoolInfo | undefined): string {
  if (!school?.level) return '';
  const g = school.grade && Number.isInteger(school.grade) && school.grade >= 1 && school.grade <= 3 ? ` ${school.grade}학년` : '';
  return `${school.level === 'middle' ? '중학교' : '고등학교'}${g}`;
}

/** 학교급에 맞는 맨 앞 고정 문서(캐시를 위해 학교급마다 고정 문자열 하나). 모르면 예전 그대로 */
export const cacheablePrefix = (level: SchoolLevel | undefined): string => (level === 'middle' ? CACHEABLE_PREFIX_MIDDLE : CACHEABLE_PREFIX);

/** 작업 입력에 든 학교급·학년(input.school, 단계별 쓰기는 input.base.school) */
export function schoolOfInput(input: unknown): SchoolInfo | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const x = input as { school?: SchoolInfo; base?: { school?: SchoolInfo } };
  return x.school ?? x.base?.school;
}

/**
 * 예시나 본보기를 지어낼 때 지킬 교육과정 범위(한 줄). 학교급을 알면 그 학교급·학년 안에서만,
 * 모르면 고등학교 과목에서 처음 배우는 내용을 쓰지 않게 함(280: 중1 수학 미리보기에 이차함수·판별식이 나오던 것)
 */
export function curriculumScope(school: SchoolInfo | undefined): string {
  const label = schoolLabel(school);
  if (school?.level === 'middle') return `교과 내용은 ${label} 학생이 배우는 중학교 교육과정 안에서만 고른다. 고등학교 과목(공통수학, 통합과학 등)에서 처음 배우는 개념은 쓰지 않고, 학년이 정해져 있으면 그 학년까지 배운 내용으로 쓴다.`;
  if (school?.level === 'high') return `교과 내용은 ${label} 학생이 배우는 고등학교 교육과정 안에서만 고른다.`;
  return '학교급을 모르므로 교과 내용은 중학교에서도 배우는 기초 개념으로 고르고, 고등학교 과목에서 처음 배우는 개념은 쓰지 않는다.';
}

export interface TaskRequest {
  system: string;
  user: string;
  schema: JsonSchema;
  effort: Effort;
  maxTokens: number;
}

export interface TaskDef<In, Out> {
  name: string;
  /** 고정 지식 대신 맨 앞에 둘 글. 기재요령이 필요 없는 작업은 빈 문자열(지시가 짧을수록 글이 나음) */
  prefix?: string;
  build(input: In): TaskRequest;
  /** 검사하기 전에 받은 글의 말을 바로잡음(소유자가 쓰지 않는 말). 답이나 초안을 그대로 옮긴 인용은 건드리지 않음 */
  clean?(output: Out): Out;
  /** 스키마로 잡지 못하는 규칙 검사. 문제 목록을 돌려주면 형식 오류로 처리. */
  check?(output: Out, input: In): string[];
  /**
   * check에 걸렸을 때 받지 않고 다시 요청하는 횟수(기본 0).
   * 다시 요청할 때는 걸린 이유를 user 끝에 붙여 보냄.
   */
  retryOnCheck?: number;
  /**
   * 형식 오류가 아니라 품질 사유(근거 인용·말투 거리 등)를 검사. check와 달리 끝내 남아도 결과를 받는다.
   * fix: 다시 요청할 때 이유로 붙임(retryOnCheck 한도 안). note: 다시 요청하지 않고 기록만.
   * 한도를 다 써도 남은 fix와 note는 runTask 결과의 warnings에 담김. check에 걸리면 이 검사와 상관없이 현행대로 거부.
   */
  softCheck?(output: Out, input: In): SoftProblems;
  /** 다시 요청할 때 user 끝에 덧붙일 안내(앞 응답에서 걸린 것만 고치게 하는 용도). */
  retryNote?(previous: Out, problems: string[]): string;
  /** 276a #2: 쓸 것이 하나도 없는 응답인가(글감의 빈 장면). 다시 받은 응답이 비었으면 앞에서 받은 비지 않은 응답을 씀 */
  isEmpty?(output: Out): boolean;
  /** 다시 요청해도 check에 걸렸을 때 선생님에게 보일 문장. 없으면 공통 문장. */
  failMessage?(problems: string[]): string;
}

/** softCheck 결과. */
export interface SoftProblems {
  fix: string[];
  note: string[];
  /** 첫 응답에서만 다시 요청하는 사유(말투). 다시 받은 뒤에도 남으면 기록만 해서 부르는 횟수가 한 번 넘게 늘지 않음 */
  once?: string[];
}

/** check에 끝내 걸렸을 때의 공통 문장. */
export const CHECK_FAILED_MESSAGE = 'AI가 낸 글이 맞지 않아 받지 않았습니다. 다시 시도해 주세요.';

/** 요청을 지키지 못한 문제가 있을 때의 문장. */
export const REQUESTS_FAILED_MESSAGE = '요청을 모두 지킨 문장을 만들지 못했습니다. 요청을 줄이거나 바꿔 주세요.';

/** 요청(반영 확인표·최소 변경)에 걸린 문제가 있으면 요청 문장, 아니면 공통 문장. */
export const requestFailMessage = (problems: string[]): string =>
  problems.some((p) => /요청을 지키지 않음|반영 확인표|너무 많이 바뀜/.test(p)) ? REQUESTS_FAILED_MESSAGE : CHECK_FAILED_MESSAGE;

/**
 * 「과목별 세부능력 및 특기사항(과목: 수학, 중학교 1학년)」. 학교급을 모르면 예전처럼 과목만.
 * 학교급은 과목 이름 뒤에 둠(스킬 생성물의 지시문 틀 「(과목: {{subjectName}})」과 계속 맞게)
 */
export const modeName = (mode: WritingMode, subjectName: string, school?: SchoolInfo): string => {
  const label = schoolLabel(school);
  const tail = label ? `, ${label}` : '';
  return mode === 'club' ? `동아리활동 특기사항(동아리: ${subjectName}${tail})` : `과목별 세부능력 및 특기사항(과목: ${subjectName}${tail})`;
};

export interface ModeTerms {
  record: string;
  scene: string;
  activity: string;
  outside: string;
  checkedActivity: string;
  unit: string;
  exampleComp: string;
  exampleQuestion: string;
  exampleAnswer: string;
}

export const MODE_TERMS: Record<WritingMode, ModeTerms> = {
  subject: {
    record: '세특',
    scene: '수업 장면',
    activity: '교실 활동',
    outside: '교실 밖',
    checkedActivity: '체크된 수업 활동',
    unit: '수업(활동)',
    exampleComp: '「자료 해석력」, 「협업 조율」',
    exampleQuestion: '기억에 남는 단원',
    exampleAnswer: '단원·개념명',
  },
  club: {
    record: '동아리 특기사항',
    scene: '동아리 활동 장면',
    activity: '동아리 활동',
    outside: '동아리 밖',
    checkedActivity: '체크된 동아리 활동',
    unit: '동아리 활동',
    exampleComp: '「역할 수행」, 「협업 조율」',
    exampleQuestion: '기억에 남는 활동',
    exampleAnswer: '활동·역할명',
  },
};

export const modeTerms = (mode: WritingMode): ModeTerms => MODE_TERMS[mode];

/** 동아리 모드 역량 후보(이 순서로 먼저 살핌). */
export const CLUB_COMPETENCIES = ['역할 수행', '책임감', '협력', '리더십', '문제 해결', '성장', '진로 탐색'] as const;

/** 역할을 묻는 문항으로 보이는 문항 번호(문항 글로 판단). */
export function roleQuestionNos(questions: readonly Question[] | undefined): number[] {
  return (questions ?? []).filter((q) => /역할|맡은|맡았|맡아|담당|직책/.test(q.text)).map((q) => q.no);
}

export type FocusKind = 'keywords' | 'virtual' | 'sentence' | 'draft' | 'review';

/**
 * 모드별 추가 지시(시스템 프롬프트에 끼움). 과목 모드는 빈 문자열.
 * 동아리 모드: 역할 → 한 일 → 달라진 점, 참여도·협력도·열성도·특별한 활동실적, 동아리명·이수시간 금지, 역할 문항 우선.
 */
export function modeFocus(mode: WritingMode, kind: FocusKind, questions?: readonly Question[]): string {
  if (mode !== 'club') return '';
  const roles = roleQuestionNos(questions);
  const roleLine = roles.length
    ? `- 역할을 묻는 문항(${roles.map((n) => `문항 ${n}`).join(', ')})의 응답을 가장 먼저 근거로 삼는다.`
    : '- 학생이 맡은 역할이 드러난 응답을 가장 먼저 근거로 삼는다.';
  const lines: string[] = ['', '## 동아리활동 기준'];
  if (kind === 'keywords') {
    lines.push(
      `- 역량 후보는 ${CLUB_COMPETENCIES.join(', ')} 같은 동아리 활동에서 드러나는 역량을 먼저 살핀다. 이 이름을 그대로 쓰지 않아도 되지만 응답 속 행동에 맞게 짧게 붙인다.`,
      '- 교과 지식 이해보다 맡은 역할, 협력, 참여 태도, 활동으로 달라진 점이 드러난 응답을 먼저 본다.',
      roleLine,
    );
  } else if (kind === 'review') {
    lines.push(
      '- 동아리명과 이수시간(몇 시간, 몇 차시, 몇 회)이 본문에 있으면 violations에 넣는다. clause는 「동아리명·이수시간 본문 기재 금지」, suggestion은 빼라는 말.',
      '- 맡은 역할이나 한 일이 응답보다 크게 쓰였으면(부원을 부장으로, 도운 일을 이끈 일로) evidenceIssues의 exaggerated로 표시한다.',
    );
  } else {
    lines.push(
      '- 짜임: 맡은 실제 역할 → 그 역할로 한 일 → 그 뒤 달라진 점. 응답에 없는 단계는 건너뛴다.',
      '- 참여도, 협력도, 열성도, 특별한 활동실적이 응답에 드러난 만큼만 담는다. 부풀리지 않는다.',
      '- 동아리명과 이수시간(몇 시간, 몇 차시)은 본문에 쓰지 않는다.',
      roleLine,
    );
    if (kind === 'virtual') lines.push('- 가상 학생마다 맡은 역할이 서로 다르게 드러나게 섞는다.');
  }
  return lines.join('\n');
}

/** 동아리 본문에 들어가면 안 되는 것(동아리명, 이수시간). */
export function clubBodyProblems(text: string, clubName: string): string[] {
  const problems: string[] = [];
  const name = clubName.trim();
  const flat = (x: string) => x.replace(/\s+/g, '');
  if (name.length >= 2 && name !== '동아리' && flat(text).includes(flat(name))) problems.push(`동아리명(${name})을 본문에 씀`);
  if (/\d+\s*(시간|차시)/.test(text)) problems.push('이수시간을 본문에 씀');
  return problems;
}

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

/**
 * 역량 이름 비교용: 앞의 후보 번호(「1: 자료 해석력」)를 떼고 공백 정리.
 * 역량 순서에는 「번호: 이름」으로, 모델 응답에는 「이름」만 올 수 있어 둘을 같게 봄.
 */
export const compName = (s: string): string => normalize(s).replace(/^\d+\s*:\s*/, '');

/** 비지 않은 줄만, 앞뒤 공백 없이. */
export const cleanList = (xs: readonly (string | undefined | null)[] | undefined): string[] =>
  (xs ?? []).map((x) => (x ?? '').trim()).filter(Boolean);

/** 요청 목록을 번호 붙여(오래된 것 → 최신) 보여 줌. */
export function renderRequests(reqs: string[]): string {
  return reqs.length ? reqs.map((r, i) => `${i + 1}. ${r}`).join('\n') : '(없음)';
}

/** 누적 요청을 다룰 때 모든 작업에 같은 규칙. */
export const CUMULATIVE_REQUEST_RULES = `- 요청 목록의 모든 요청을 동시에 지킨다. 앞선 요청을 잊지 않는다.
- 두 요청이 서로 부딪칠 때만 더 뒤(최신) 요청을 따르고, 부딪치지 않는 나머지 요청은 그대로 지킨다.
- compliance에 요청 목록의 요청마다 하나씩, 요청 문장을 그대로 request에 옮기고, 지켰으면 kept를 true, how에 어떻게 지켰는지(최신 요청에 밀려 따르지 않았으면 그 이유) 한 줄로 쓴다. 최신 요청에 밀린 요청도 kept는 true로 쓰고 how에 밀린 이유를 적는다. 지키지 못했으면 kept를 false로 쓴다.
- 근거는 늘 학생 응답 원문이다. 요청을 지키려고 응답에 없는 사실을 더하지 않는다.`;

export interface ComplianceItem {
  request: string;
  kept: boolean;
  how: string;
}

export const complianceSchema = { type: 'array', items: { type: 'object', properties: { request: { type: 'string' }, kept: { type: 'boolean' }, how: { type: 'string' } }, required: ['request', 'kept', 'how'], additionalProperties: false } } as const;

/** 반영 확인표 검사: 요청마다 한 줄이 있고 모두 kept여야 함. */
export function checkCompliance(table: ComplianceItem[], requests: string[], where = ''): string[] {
  const problems: string[] = [];
  const pre = where ? `${where}: ` : '';
  const rows = new Map(table.map((c) => [normalize(c.request), c] as const));
  for (const r of requests) {
    const row = rows.get(normalize(r));
    if (!row) problems.push(`${pre}반영 확인표에 요청이 빠짐: ${r}`);
    else if (!row.kept) problems.push(`${pre}요청을 지키지 않음: ${r}${row.how.trim() ? ` (${row.how.trim()})` : ''}`);
  }
  return problems;
}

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
