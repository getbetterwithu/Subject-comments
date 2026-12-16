// 5. 학생 초안: 근거 있는 역량 찾기 → 역량 순서로 1~2개 → 말투 지침·분량에 맞춘 초안, 문장별 근거 문항.

import {
  type ComplianceItem, type Question, type StudentResponses, type TaskDef, type WritingMode,
  CUMULATIVE_REQUEST_RULES, checkCompliance, cleanList, clubBodyProblems, complianceSchema, intArr, modeFocus, modeName,
  obj, renderQuestions, renderRequests, renderStudent, requestFailMessage, str, strArr,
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
  /** 표현 월드컵에서 고른 샘플 문장 원문 전부(말투 지침 요약과 함께 보냄). */
  sampleSentences?: string[];
  /** 표현 월드컵에서 받은 요청 전부(오래된 것 → 최신). */
  requests?: string[];
  /** 이 학생의 「다시 만들기」 지시 전부(오래된 것 → 최신, 누적). */
  instructions?: string[];
  /** 예전 한 개짜리 지시 칸. 있으면 instructions 끝에 붙음. */
  instruction?: string;
}

/** 이 학생 초안이 지킬 요청 전부: 월드컵 요청 → 이 학생 지시. 겹치면 뒤 자리 하나만. */
export function draftRequests(input: DraftInput): string[] {
  const xs = [...cleanList(input.requests), ...cleanList([...(input.instructions ?? []), input.instruction])];
  const seen = new Set<string>();
  const out: string[] = [];
  for (let i = xs.length - 1; i >= 0; i--) {
    const k = xs[i]!.replace(/\s+/g, ' ');
    if (!seen.has(k)) {
      seen.add(k);
      out.unshift(xs[i]!);
    }
  }
  return out;
}

export interface DraftOutput {
  status: 'ok' | 'insufficient';
  /** reason: 이 역량으로 본 까닭 한 줄(응답 속 장면). */
  evidencedCompetencies: { name: string; reason: string; questionNos: number[] }[];
  selected: string[];
  sentences: { text: string; questionNos: number[] }[];
  /** status가 insufficient일 때 이유. ok이면 빈 문자열. */
  insufficientReason: string;
  /** 요청·지시별 반영 확인표. */
  compliance: ComplianceItem[];
}

export const draftSchema = obj({
  status: { type: 'string', enum: ['ok', 'insufficient'] },
  evidencedCompetencies: { type: 'array', items: obj({ name: str, reason: str, questionNos: { ...intArr, minItems: 1 } }) },
  selected: { ...strArr, maxItems: 2 },
  sentences: { type: 'array', items: obj({ text: str, questionNos: { ...intArr, minItems: 1 } }) },
  insufficientReason: str,
  compliance: complianceSchema,
});

/** 초안 문장들을 이어 붙인 본문. */
export const draftText = (out: DraftOutput): string => out.sentences.map((s) => s.text.trim()).join(' ');

export const draftTask: TaskDef<DraftInput, DraftOutput> = {
  name: 'draft',
  retryOnCheck: 1,
  failMessage: requestFailMessage,
  build: (input) => {
    const reqs = draftRequests(input);
    const own = cleanList([...(input.instructions ?? []), input.instruction]);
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
- 말투 지침이 있으면 문장 끝, 길이, 짜임을 그대로 따른다. 고른 샘플 문장 원문은 말투의 본보기다. 샘플의 내용(다른 학생의 장면)은 가져오지 않는다.
- 응답에 없는 사실은 한 글자도 더하지 않는다. 응답이 짧으면 짧게 쓴다.
- 응답이 비었거나, 「없음」, 「모르겠다」 뿐이거나, 근거 있는 역량이 하나도 없으면 쓰지 않는다: status를 insufficient로, sentences를 빈 목록으로, insufficientReason에 이유를 한 문장으로 쓴다. ok일 때 insufficientReason은 빈 문자열.${modeFocus(input.mode, 'draft', input.questions)}

## 요청 목록
${CUMULATIVE_REQUEST_RULES}
- 표현 고르기에서 받은 요청이 이 학생 응답에 해당하는 장면이 없어 적용할 곳이 없으면 kept를 true로 쓰고 how에 그 까닭을 쓴다.
- 요청이 없으면 compliance는 빈 목록. insufficient일 때도 compliance는 빈 목록.`,
      user: [
        `## 역량 순서(1위부터)\n${input.competencyOrder.map((c, i) => `${i + 1}. ${c}`).join('\n')}`,
        `## 말투 지침\n${input.styleGuide.trim() || '(없음: 명사형 어미로 담백하게)'}`,
        `## 고른 샘플 문장 원문(말투 본보기)\n${cleanList(input.sampleSentences).join('\n') || '(없음)'}`,
        `## 문항\n${renderQuestions(input.questions)}`,
        `## 학생 응답\n${renderStudent(input.student)}`,
        `## 요청 목록(모두 지킬 것, 1번이 가장 오래됨)\n${renderRequests(reqs)}` +
          (own.length ? `\n(뒤의 ${own.length}개는 이 학생 「다시 만들기」에서 선생님이 한 지시)` : ''),
      ].filter(Boolean).join('\n\n'),
    };
  },
  check: (out, input) => {
    const problems: string[] = [];
    if (out.status === 'ok' && out.sentences.length === 0) problems.push('ok인데 문장이 없음');
    if (out.status === 'insufficient' && out.sentences.length > 0) problems.push('insufficient인데 문장이 있음');
    const nos = new Set(input.student.answers.map((a) => a.no));
    for (const s of out.sentences) for (const n of s.questionNos) if (!nos.has(n)) problems.push(`없는 문항 번호 ${n}`);
    if (out.status === 'ok') {
      problems.push(...checkCompliance(out.compliance, draftRequests(input)));
      if (input.mode === 'club') problems.push(...clubBodyProblems(draftText(out), input.subjectName));
    }
    const order = new Set(input.competencyOrder);
    for (const c of out.evidencedCompetencies) {
      if (!c.reason.trim()) problems.push(`${c.name}: 이유가 비어 있음`);
      if (!order.has(c.name)) problems.push(`순서 목록에 없는 역량 ${c.name}`);
      for (const n of c.questionNos) if (!nos.has(n)) problems.push(`${c.name}: 없는 문항 번호 ${n}`);
    }
    return problems;
  },
};
