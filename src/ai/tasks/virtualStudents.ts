// 2. 가상 학생 만들기: 서로 다른 역량 조합의 가상 학생 3명. 여러 학생 응답을 섞되 한 학생 응답을 통째로 쓰지 않음.

import { plainWords } from '../../rules/bannedWords';
import {
  type SchoolInfo, type Question, type StudentResponses, type TaskDef, type WritingMode,
  compName, int, modeFocus, modeName, normalize, obj, renderQuestions, renderStudents, str, strArr,
} from './common';

export interface VirtualStudentsInput {
  mode: WritingMode;
  subjectName: string;
  /** 학교급·학년(모르면 없음). 중학교면 맨 앞 고정 문서가 중학교 기재요령이 됨 */
  school?: SchoolInfo;
  questions: Question[];
  students: StudentResponses[];
  /** 역량 월드컵 결과(1위부터). */
  competencyOrder: string[];
}

export interface VirtualStudent {
  label: string;
  /** 이 가상 학생에게 드러나는 역량(competencyOrder 순서대로, 1개 이상 perStudentMax개 이하). */
  competencies: string[];
  answers: { questionNo: number; text: string; sourceStudents: string[] }[];
}

export interface VirtualStudentsOutput {
  students: VirtualStudent[];
}

/** 가상 학생 한 명에게 붙이는 역량 수의 상한(예전과 같은 값). 역량 후보가 이보다 적으면 후보 수까지만. */
export const MAX_COMPETENCIES_PER_VIRTUAL = 3;

/** 이번 후보 수로 가상 학생 한 명에게 붙일 수 있는 역량 수의 상한. */
export const perStudentMax = (order: readonly string[]): number =>
  Math.max(1, Math.min(MAX_COMPETENCIES_PER_VIRTUAL, new Set(order.map(compName)).size));

/** 후보 n개로 만들 수 있는, 1~k개짜리 서로 다른 역량 조합의 수. */
function comboCount(n: number, k: number): number {
  let total = 0;
  let c = 1;
  for (let i = 1; i <= k; i++) {
    c = (c * (n - i + 1)) / i;
    total += c;
  }
  return total;
}

export const virtualStudentsSchema = obj({
  students: {
    type: 'array',
    minItems: 3,
    maxItems: 3,
    items: obj({
      label: str,
      // 개수는 후보 수에 따라 달라지므로 스키마는 1~상한만 잡고, 이번 상한은 check가 봄
      competencies: { type: 'array', items: str, minItems: 1, maxItems: MAX_COMPETENCIES_PER_VIRTUAL },
      answers: {
        type: 'array',
        minItems: 1,
        items: obj({ questionNo: int, text: str, sourceStudents: strArr }),
      },
    }),
  },
});

export const virtualStudentsTask: TaskDef<VirtualStudentsInput, VirtualStudentsOutput> = {
  name: 'virtualStudents',
  clean: (o) => ({ students: o.students.map((s) => ({ ...s, answers: s.answers.map((a) => ({ ...a, text: plainWords(a.text) })) })) }),
  build: (input) => {
    const k = perStudentMax(input.competencyOrder);
    return {
    effort: 'medium',
    maxTokens: 16000,
    schema: virtualStudentsSchema,
    system: `# 작업: 표현 연습용 가상 학생 3명 만들기

${modeName(input.mode, input.subjectName, input.school)}의 문장 표현을 고르기 위한 가상 학생 3명을 만든다. 실제 학생 기록에 쓰이지 않는 연습용이다.

- competencies에는 아래 역량 순서 목록에 있는 이름만, 목록 순서대로 1~${k}개 쓴다(목록이 짧으면 있는 만큼만 쓰고 채우려고 지어내지 않는다).
- 세 학생은 역량 조합이 서로 달라야 한다. 목록의 역량이 하나뿐이면 세 학생 모두 그 역량을 쓰고, 장면과 표현으로 차이를 둔다.
- 세 학생을 합쳐 순위가 높은 역량이 빠지지 않게 고르게 나눈다.
- answers는 각 문항에 대한 가상 학생의 응답이다. 실제 응답 여러 개에서 장면과 표현을 가져와 섞는다.
- 한 실제 학생의 응답을 통째로 옮기지 않는다. 각 가상 학생은 2명 이상의 실제 학생 응답을 섞어 만든다. sourceStudents에 섞은 실제 응답자 표시(예: 「학생 C」)를 적는다.
- 실제 응답에 없는 활동이나 결과를 지어내지 않는다. 고른 역량이 응답 속 장면으로 드러나게 한다.
- label은 「가상 학생 1」, 「가상 학생 2」, 「가상 학생 3」.${modeFocus(input.mode, 'virtual', input.questions)}`,
    user: `## 역량 순서(1위부터)\n${input.competencyOrder.map((c, i) => `${i + 1}. ${compName(c)}`).join('\n')}\n\n## 문항\n${renderQuestions(input.questions)}\n\n## 실제 응답(${input.students.length}명)\n${renderStudents(input.students)}`,
    };
  },
  check: (out, input) => {
    const problems: string[] = [];
    const allowed = new Set(input.competencyOrder.map(compName));
    const k = perStudentMax(input.competencyOrder);
    const combos = out.students.map((s) => [...new Set(s.competencies.map(compName))].sort().join('|'));
    // 서로 다른 조합을 만들 수 있는 만큼만 다르기를 요구(후보 1개면 같은 조합 허용)
    const need = Math.min(combos.length, comboCount(allowed.size, k));
    if (new Set(combos).size < need) problems.push('역량 조합이 같은 가상 학생이 있음');
    for (const s of out.students) {
      if (s.competencies.length > k) problems.push(`${s.label}: 역량 ${s.competencies.length}개(이번 후보로는 ${k}개까지)`);
      for (const c of s.competencies) if (!allowed.has(compName(c))) problems.push(`${s.label}: 순서 목록에 없는 역량 ${c}`);
      const sources = new Set(s.answers.flatMap((a) => a.sourceStudents));
      if (sources.size < 2) problems.push(`${s.label}: 한 학생 응답만 씀`);
      // 한 실제 학생의 응답과 문항별로 모두 같으면 통째로 옮긴 것
      for (const real of input.students) {
        const same = s.answers.every((a) => {
          const r = real.answers.find((x) => x.no === a.questionNo);
          return r !== undefined && normalize(r.text) === normalize(a.text);
        });
        if (same && s.answers.length > 0) problems.push(`${s.label}: ${real.label}의 응답을 그대로 씀`);
      }
    }
    return problems;
  },
};
