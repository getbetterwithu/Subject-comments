// 1. 키워드 전수조사: 전체 응답에서 역량 후보 16개 + 응답 속 예 + 6대 핵심역량 분류.

import {
  CORE_COMPETENCIES, type Question, type StudentResponses, type TaskDef, type WritingMode,
  int, modeFocus, modeName, normalize, obj, renderQuestions, renderStudents, str,
} from './common';

export interface KeywordsInput {
  mode: WritingMode;
  subjectName: string;
  questions: Question[];
  students: StudentResponses[];
}

export interface KeywordCandidate {
  name: string;
  description: string;
  coreCompetency: (typeof CORE_COMPETENCIES)[number];
  examples: { student: string; questionNo: number; quote: string }[];
}

export interface KeywordsOutput {
  candidates: KeywordCandidate[];
}

export const keywordsSchema = obj({
  candidates: {
    type: 'array',
    // 16개를 달라고 하되, 조금 모자라게 와도 받음(역량 월드컵은 2의 거듭제곱으로 맞춰 대진을 짬)
    minItems: 8,
    maxItems: 16,
    items: obj({
      name: str,
      description: str,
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
  build: (input) => ({
    effort: 'low',
    maxTokens: 16000,
    schema: keywordsSchema,
    system: `# 작업: 역량 키워드 전수조사

${modeName(input.mode, input.subjectName)}를 쓰기 위해, 아래 설문의 모든 학생 응답을 빠짐없이 읽고 이 반 학생들에게서 실제로 드러난 역량 후보를 정확히 16개 고른다.

- name: 세특 문장에 쓸 수 있는 짧은 역량 이름(예: 「자료 해석력」, 「협업 조율」). 16개가 서로 겹치지 않게 한다.
- description: 이 역량이 이 수업(활동)에서 어떤 행동으로 드러났는지 한 문장.
- coreCompetency: 2022 개정 교육과정 6가지 핵심역량 중 가장 가까운 하나.
- examples: 이 역량이 드러난 응답 1~3개. student는 응답자 표시(예: 「학생 A」) 그대로, questionNo는 문항 번호, quote는 응답 원문에서 그대로 옮긴 짧은 구절(40자 이내). 응답에 없는 말을 quote에 쓰지 않는다.
- 여러 학생에게 두루 드러난 역량을 먼저 고르고, 한 학생에게만 드러났더라도 뚜렷하면 포함할 수 있다.
- 응답에 근거가 없는 역량은 만들지 않는다.${modeFocus(input.mode, 'keywords', input.questions)}`,
    user: `## 문항\n${renderQuestions(input.questions)}\n\n## 응답(${input.students.length}명)\n${renderStudents(input.students)}`,
  }),
  check: (out, input) => {
    const problems: string[] = [];
    const names = out.candidates.map((c) => normalize(c.name));
    if (new Set(names).size !== names.length) problems.push('역량 이름이 겹침');
    const labels = new Set(input.students.map((s) => s.label));
    for (const c of out.candidates) {
      for (const ex of c.examples) {
        if (!labels.has(ex.student)) problems.push(`${c.name}: 없는 응답자 ${ex.student}`);
      }
    }
    return problems;
  },
};
