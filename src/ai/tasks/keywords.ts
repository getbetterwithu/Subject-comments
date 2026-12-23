// 1. 키워드 전수조사: 전체 응답에서 근거 있는 역량 후보 + 응답 속 예 + 6대 핵심역량 분류.

import { plainWords } from '../../rules/bannedWords';
import { wordSimilarity } from '../../rules/overlap';
import { checkQuality } from '../../rules/qualityRules';
import {
  type SchoolInfo, CORE_COMPETENCIES, type Question, type StudentResponses, type TaskDef, type WritingMode,
  int, modeFocus, modeName, modeTerms, normalize, obj, renderQuestions, renderStudents, str,
} from './common';

export interface KeywordsInput {
  mode: WritingMode;
  subjectName: string;
  /** 학교급·학년(모르면 없음). 중학교면 맨 앞 고정 문서가 중학교 기재요령이 됨 */
  school?: SchoolInfo;
  questions: Question[];
  students: StudentResponses[];
}

export interface KeywordCandidate {
  id: number;
  name: string;
  description: string;
  action: string;
  criterion: string;
  coreCompetency: (typeof CORE_COMPETENCIES)[number];
  examples: { student: string; questionNo: number; quote: string }[];
}

export interface KeywordsOutput {
  candidates: KeywordCandidate[];
}

export const keywordsSchema = obj({
  candidates: {
    type: 'array',
    items: obj({
      id: int,
      name: str,
      description: str,
      action: str,
      criterion: str,
      coreCompetency: { type: 'string', enum: [...CORE_COMPETENCIES] },
      examples: {
        type: 'array',
        minItems: 1,
        maxItems: 3,
        items: obj({ student: str, questionNo: int, quote: str }),
      },
    }),
  },
});

export const keywordsTask: TaskDef<KeywordsInput, KeywordsOutput> = {
  name: 'keywords',
  retryOnCheck: 0,
  build: (input) => {
    const mt = modeTerms(input.mode);
    return {
    effort: 'low',
    maxTokens: 16000,
    schema: keywordsSchema,
    system: `# 작업: 역량 키워드 전수조사

${modeName(input.mode, input.subjectName, input.school)}를 쓰기 위해, 아래 설문의 모든 학생 응답을 빠짐없이 읽고 실제 근거가 있는 서로 다른 역량만 고른다. 후보 수를 채우려고 만들지 않는다.

- id: 첫 응답은 1부터 후보 수까지 빠짐없이 차례로 쓴다. 보충할 때는 지정된 빈 번호만 쓴다.
- name: ${mt.record} 문장에 쓸 수 있는 짧은 역량 이름(예: ${mt.exampleComp}).
- description: 이 역량이 이 ${mt.unit}에서 어떤 행동으로 드러났는지 한 문장.
- action: 소재를 뺀 대표 행동. 예: 여러 자료의 변화 비교.
- criterion: 그 행동을 구분하는 판단 기준. 예: 수치의 증감과 관계를 근거로 해석.
- coreCompetency: 2022 개정 교육과정 6가지 핵심역량 중 가장 가까운 하나.
- examples: 이 역량이 드러난 응답 1~3개. student는 응답자 표시(예: 「학생 A」) 그대로, questionNo는 문항 번호, quote는 응답 원문에서 그대로 옮긴 짧은 구절(40자 이내). 응답에 없는 말을 quote에 쓰지 않는다.
- 여러 학생에게 두루 드러난 역량을 먼저 고르고, 한 학생에게만 드러났더라도 뚜렷하면 포함할 수 있다.
- 대표 행동과 판단 기준이 같으면 소재가 달라도 같은 역량이다. 소재는 examples에만 남긴다. 6대 핵심역량 분류가 같다는 이유만으로 서로 다른 행동을 합치지 않는다.
- 응답에 근거가 없는 역량은 만들지 않는다.${modeFocus(input.mode, 'keywords', input.questions)}`,
    user: `## 문항\n${renderQuestions(input.questions)}\n\n## 응답(${input.students.length}명)\n${renderStudents(input.students)}`,
    };
  },
  check: (out, input) => {
    const problems: string[] = [];
    const accepted: KeywordCandidate[] = [];
    for (const c of out.candidates) {
      const issues = candidateProblems(c, input, accepted, out.candidates.length);
      problems.push(...issues.map((p) => `${c.name}: ${p}`));
      if (!issues.length) accepted.push(c);
    }
    return problems;
  },
};

export const KEYWORD_NAME_MAX_CHARS = 20;

const actionKey = (text: string): string => text.normalize('NFC').replace(/[\s\p{P}]/gu, '').replace(/(?:하였다|한다|하다|함)$/, '');

/** 4-4 중복 검사용 핵심 역량 이름(「자료 해석」「자료 해석력」「자료 해석 능력」을 같은 뿌리로 봄). */
export function keywordNameCore(name: string): string {
  const compact = normalize(name).normalize('NFC').replace(/[\s\p{P}]/gu, '');
  const stripped = compact.replace(/(?:역량|능력|태도|자세|힘|력|성)$/, '');
  return stripped.length >= 3 ? stripped : compact;
}

function candidateProblems(c: KeywordCandidate, input: KeywordsInput, accepted: KeywordCandidate[], count: number): string[] {
  const problems: string[] = [];
  if (!Number.isSafeInteger(c.id) || c.id < 1 || c.id > count || accepted.some((a) => a.id === c.id)) problems.push('중복 또는 미등록 후보 번호');
  const trimmedName = c.name.trim();
  if (!trimmedName || accepted.some((a) => normalize(a.name) === normalize(trimmedName))) problems.push('역량 이름 중복');
  else if (accepted.some((a) => keywordNameCore(a.name) === keywordNameCore(trimmedName))) {
    problems.push('유사한 역량 이름 중복(4-4)');
  }
  if ([...trimmedName].length > KEYWORD_NAME_MAX_CHARS) {
    problems.push(`역량 이름 길이 초과(${[...trimmedName].length}자 > ${KEYWORD_NAME_MAX_CHARS}자)`);
  }
  if (/[.!?。！？]|(?:하고|하며|하여|해서)\s/.test(trimmedName)) {
    problems.push('역량 이름에 문장형·연결 표현을 쓰지 말 것');
  }
  for (const q of checkQuality(trimmedName)) {
    if (q.level === 'block') problems.push(`역량 이름 품질 위반(${q.id}): ${q.reason}`);
  }
  for (const q of checkQuality(c.description)) {
    if (q.level === 'block') problems.push(`역량 설명 품질 위반(${q.id}): ${q.reason}`);
  }
  if (!c.action.trim() || !c.criterion.trim()) problems.push('대표 행동 또는 판단 기준 없음');
  if (
    accepted.some((a) => {
      if (actionKey(a.action) === actionKey(c.action) && actionKey(a.criterion) === actionKey(c.criterion)) return true;
      const lhs = `${a.action} ${a.criterion}`.trim();
      const rhs = `${c.action} ${c.criterion}`.trim();
      return lhs.split(/\s+/).length >= 3 && rhs.split(/\s+/).length >= 3 && wordSimilarity(lhs, rhs) >= 0.78;
    })
  ) {
    problems.push('소재만 다른 같은 행동과 기준');
  }
  if (!c.examples.length) problems.push('근거 예시 없음');
  for (const ex of c.examples) {
    const answer = input.students.find((s) => s.label === ex.student)?.answers.find((a) => a.no === ex.questionNo)?.text;
    if (answer === undefined || !input.questions.some((q) => q.no === ex.questionNo)) problems.push('미등록 응답자 또는 문항 번호');
    else if (!ex.quote.trim() || !answer.includes(ex.quote)) problems.push('인용 원문 불일치');
  }
  return problems;
}

/** 한 설문 요청 안에서만 통과한 후보를 유지한다. 형식 오류도 같은 재시도 예산을 쓴다. */
export function surveyKeywordsTask(): TaskDef<KeywordsInput, KeywordsOutput> {
  const accepted: KeywordCandidate[] = [];
  let count: number | undefined;
  let calls = 0;
  /** 확정 후보를 번호 1부터 빈틈없이 다시 매김(보충을 포기해 번호가 빈 경우 대진·순위 번호를 맞추기 위함) */
  const finalize = (out: KeywordsOutput): string[] => {
    out.candidates = accepted.slice().sort((a, b) => a.id - b.id).map((c, i) => ({ ...c, id: i + 1 }));
    return [];
  };
  return {
    ...keywordsTask,
    retryOnCheck: 2,
    check(out, input) {
      calls++;
      const supplement = count !== undefined;
      count ??= out.candidates.length;
      // 첫 응답이 빈 목록: 근거 있는 후보가 없다는 답으로 받음(억지로 채우게 하지 않음). 화면은 「후보 없음」 안내를 띄움
      if (count === 0) return finalize(out);
      // 보충 요청에 빈 목록: 「근거가 없으면 빈 목록」을 따른 것이므로 이미 통과한 후보로 확정
      if (supplement && out.candidates.length === 0 && accepted.length) return finalize(out);
      const issues: string[] = [];
      for (const candidate of out.candidates) {
        const errors = candidateProblems(candidate, input, accepted, count);
        if (errors.length) issues.push(...errors);
        else accepted.push(candidate);
      }
      const used = new Set(accepted.map((c) => c.id));
      const missing = Array.from({ length: count }, (_, i) => i + 1).filter((id) => !used.has(id));
      // 마지막 보충까지 빈 번호가 남으면 통과한 후보로 확정(통과한 후보까지 버리지 않음)
      if (missing.length && calls > 2 && accepted.length) return finalize(out);
      if (missing.length) {
        const kept = accepted.map((c) => `${c.id} ${c.name} / ${c.action} / ${c.criterion}`).join('; ');
        return [...new Set(issues), `확정 후보(다시 제출 금지): ${kept}. 빈 번호 ${missing.join(', ')}만 보충한다. 근거가 없으면 빈 목록으로 둔다.`];
      }
      return finalize(out);
    },
    failMessage: () => '근거 있는 서로 다른 후보를 충분히 확인하지 못했습니다. 다시 시도해 주세요.',
  };
}
