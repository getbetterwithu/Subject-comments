// 5. 학생 초안: 근거 있는 역량 찾기 → 역량 순서로 1~2개 → 말투 지침·분량에 맞춘 초안, 문장별 근거 문항.

import {
  type Question, type StudentResponses, type TaskDef, type WritingMode,
  intArr, modeName, obj, renderQuestions, renderStudent, str, strArr,
} from './common';

export interface DraftInput {
  mode: WritingMode;
  subjectName: string;
  questions: Question[];
  student: StudentResponses;
  competencyOrder: string[];
  /** styleGuide 작업의 text. 없으면 빈 문자열. */
  styleGuide: string;
  /** 목표 바이트(한글 1자 3바이트). 예: 750. */
  targetBytes: number;
  /** 넘지 말아야 할 바이트(1학기 사용량을 뺀 남은 양 등). */
  maxBytes: number;
  /** 「더 길게」, 「협업 장면을 넣어」 같은 다시 만들기 지시. */
  instruction?: string;
}

export interface DraftOutput {
  status: 'ok' | 'insufficient';
  /** reason: 이 역량으로 본 까닭 한 줄(응답 속 장면). */
  evidencedCompetencies: { name: string; reason: string; questionNos: number[] }[];
  selected: string[];
  sentences: { text: string; questionNos: number[] }[];
  /** status가 insufficient일 때 이유. ok이면 빈 문자열. */
  insufficientReason: string;
}

export const draftSchema = obj({
  status: { type: 'string', enum: ['ok', 'insufficient'] },
  evidencedCompetencies: { type: 'array', items: obj({ name: str, reason: str, questionNos: { ...intArr, minItems: 1 } }) },
  selected: { ...strArr, maxItems: 2 },
  sentences: { type: 'array', items: obj({ text: str, questionNos: { ...intArr, minItems: 1 } }) },
  insufficientReason: str,
});

/** 초안 문장들을 이어 붙인 본문. */
export const draftText = (out: DraftOutput): string => out.sentences.map((s) => s.text.trim()).join(' ');

export const draftTask: TaskDef<DraftInput, DraftOutput> = {
  name: 'draft',
  build: (input) => {
    const chars = Math.round(input.targetBytes / 3);
    const maxChars = Math.floor(input.maxBytes / 3);
    return {
      effort: 'medium',
      maxTokens: 8000,
      schema: draftSchema,
      system: `# 작업: 한 학생의 ${modeName(input.mode, input.subjectName)} 초안

순서대로 한다.
1. 이 학생 응답에서 근거가 있는 역량을 역량 순서 목록에서 모두 찾는다(evidencedCompetencies). 역량마다 reason에 그렇게 본 까닭을 응답 속 장면으로 한 줄(40자 안팎, 명사형 어미) 쓰고, questionNos에 근거 문항 번호를 적는다. 목록에 없는 역량은 쓰지 않는다.
2. 그중 역량 순서가 앞선 것부터 1~2개를 고른다(selected).
3. 고른 역량이 응답 속 실제 장면으로 드러나게 초안을 쓴다(sentences). 문장마다 근거 문항 번호를 적는다.

- 분량: 목표 약 ${input.targetBytes}바이트(한글 약 ${chars}자), 절대 ${input.maxBytes}바이트(한글 ${maxChars}자)를 넘지 않는다. 한글 1자는 3바이트, 영문·숫자·공백은 1바이트.
- 말투 지침이 있으면 문장 끝, 길이, 짜임을 그대로 따른다.
- 응답에 없는 사실은 한 글자도 더하지 않는다. 응답이 짧으면 짧게 쓴다.
- 응답이 비었거나, 「없음」, 「모르겠다」 뿐이거나, 근거 있는 역량이 하나도 없으면 쓰지 않는다: status를 insufficient로, sentences를 빈 목록으로, insufficientReason에 이유를 한 문장으로 쓴다. ok일 때 insufficientReason은 빈 문자열.`,
      user: [
        `## 역량 순서(1위부터)\n${input.competencyOrder.map((c, i) => `${i + 1}. ${c}`).join('\n')}`,
        `## 말투 지침\n${input.styleGuide.trim() || '(없음: 명사형 어미로 담백하게)'}`,
        `## 문항\n${renderQuestions(input.questions)}`,
        `## 학생 응답\n${renderStudent(input.student)}`,
        input.instruction?.trim() ? `## 선생님 지시\n${input.instruction.trim()}` : '',
      ].filter(Boolean).join('\n\n'),
    };
  },
  check: (out, input) => {
    const problems: string[] = [];
    if (out.status === 'ok' && out.sentences.length === 0) problems.push('ok인데 문장이 없음');
    if (out.status === 'insufficient' && out.sentences.length > 0) problems.push('insufficient인데 문장이 있음');
    const nos = new Set(input.student.answers.map((a) => a.no));
    for (const s of out.sentences) for (const n of s.questionNos) if (!nos.has(n)) problems.push(`없는 문항 번호 ${n}`);
    const order = new Set(input.competencyOrder);
    for (const c of out.evidencedCompetencies) {
      if (!c.reason.trim()) problems.push(`${c.name}: 이유가 비어 있음`);
      if (!order.has(c.name)) problems.push(`순서 목록에 없는 역량 ${c.name}`);
      for (const n of c.questionNos) if (!nos.has(n)) problems.push(`${c.name}: 없는 문항 번호 ${n}`);
    }
    return problems;
  },
};
