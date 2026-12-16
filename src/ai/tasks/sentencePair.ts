// 3. 문장 두 표현: 이번 역량에 대한 문장 하나를 서로 다른 두 표현으로.

import { type TaskDef, type WritingMode, intArr, modeName, normalize, obj, str } from './common';
import type { VirtualStudent } from './virtualStudents';

export interface SentencePairInput {
  mode: WritingMode;
  subjectName: string;
  student: VirtualStudent;
  /** 이번에 쓸 역량. */
  competency: string;
  /** 이 학생(그리고 앞 학생들)에서 이미 고른 문장. 흐름을 이어 씀. */
  chosenSentences: string[];
  /** 떨어진 표현. 다시 쓰지 않음. */
  rejectedSentences: string[];
  /** 「더 다듬어볼게요」에서 선생님이 쓴 요청. */
  request?: string;
  /** 다듬기 대상(고른 카드의 문장). */
  refineFrom?: string;
}

export interface SentencePairOutput {
  options: { text: string; evidenceQuestionNos: number[] }[];
}

export const sentencePairSchema = obj({
  options: {
    type: 'array',
    minItems: 2,
    maxItems: 2,
    items: obj({ text: str, evidenceQuestionNos: { ...intArr, minItems: 1 } }),
  },
});

export const sentencePairTask: TaskDef<SentencePairInput, SentencePairOutput> = {
  name: 'sentencePair',
  build: (input) => {
    const answers = input.student.answers.map((a) => `  문항 ${a.questionNo}: ${a.text}`).join('\n');
    const parts = [
      `## 가상 학생\n<${input.student.label}> 역량: ${input.student.competencies.join(', ')}\n${answers}`,
      `## 이번 역량\n${input.competency}`,
      `## 앞서 고른 문장\n${input.chosenSentences.length ? input.chosenSentences.join('\n') : '(없음)'}`,
      `## 떨어진 표현(다시 쓰지 말 것)\n${input.rejectedSentences.length ? input.rejectedSentences.join('\n') : '(없음)'}`,
    ];
    if (input.refineFrom) parts.push(`## 다듬을 문장\n${input.refineFrom}`);
    if (input.request?.trim()) parts.push(`## 선생님 요청\n${input.request.trim()}`);
    return {
      effort: 'medium',
      maxTokens: 4000,
      schema: sentencePairSchema,
      system: `# 작업: 한 문장, 두 표현

${modeName(input.mode, input.subjectName)}에 들어갈 문장 하나를, 이번 역량이 가상 학생의 응답 속 장면으로 드러나도록 쓴다. 같은 내용을 서로 다른 두 표현으로 내놓아 선생님이 고르게 한다.

- 두 표현은 문장 짜임, 길이, 동사 선택이 눈에 띄게 달라야 한다. 내용(근거 장면)은 같은 응답에서 가져온다.
- 앞서 고른 문장과 이어 읽어도 자연스럽게 쓰고, 앞 문장을 되풀이하지 않는다.
- 앞서 고른 문장들의 말투(문장 끝, 길이, 짜임)를 따른다.
- 떨어진 표현과 같거나 거의 같은 문장은 쓰지 않는다.
- 다듬을 문장과 선생님 요청이 있으면 그 문장을 요청대로 고친 두 가지를 낸다.
- 한 문장은 한글 40~90자 안팎. 문장 하나만 쓴다.
- evidenceQuestionNos에는 근거가 된 문항 번호를 적는다.`,
      user: parts.join('\n\n'),
    };
  },
  check: (out, input) => {
    const problems: string[] = [];
    const [a, b] = out.options.map((o) => normalize(o.text));
    if (a === b) problems.push('두 표현이 같음');
    const rejected = new Set(input.rejectedSentences.map(normalize));
    for (const o of out.options) if (rejected.has(normalize(o.text))) problems.push('떨어진 표현을 다시 씀');
    const nos = new Set(input.student.answers.map((x) => x.questionNo));
    for (const o of out.options) for (const n of o.evidenceQuestionNos) if (!nos.has(n)) problems.push(`없는 문항 번호 ${n}`);
    return problems;
  },
};
