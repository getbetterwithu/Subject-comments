// 3. 문장 두 표현: 이번 역량에 대한 문장 하나를 서로 다른 두 표현으로.
// 누적 맥락: 다듬을 때마다 그 문장의 요청 전부(순서대로), 고른 표현 이력, 떨어진 표현,
// 앞 학생들에게서 이어지는 요청·고른 문장, 응답 원문을 함께 보냄.
// 받은 뒤: 요청별 반영 확인표에 하나라도 어긴 것이 있거나, 다듬기인데 고른 글과 너무 달라졌으면 받지 않고 한 번 더 요청.

import { wordSimilarity } from '../../rules/overlap';
import {
  type ComplianceItem, type Question, type TaskDef, type WritingMode,
  CUMULATIVE_REQUEST_RULES, checkCompliance, cleanList, clubBodyProblems, complianceSchema, intArr, modeFocus, modeName, normalize, obj,
  renderRequests, requestFailMessage, str,
} from './common';
import type { VirtualStudent } from './virtualStudents';

/** 고른 표현 이력 한 칸: 이 요청으로 나온 두 표현 중 무엇을 골랐나. 첫 칸은 request 없음. */
export interface ChoiceStep {
  chosen: string;
  /** 같이 나왔으나 고르지 않은 표현. */
  notChosen: string[];
  request?: string;
}

export interface SentencePairInput {
  mode: WritingMode;
  subjectName: string;
  student: VirtualStudent;
  /** 문항 원문. 있으면 응답과 함께 문항 내용을 보냄. */
  questions?: Question[];
  /** 이번에 쓸 역량. */
  competency: string;
  /** 이 학생에서 이미 고른 문장. 흐름을 이어 씀. */
  chosenSentences: string[];
  /** 앞 학생들에게서 고른 문장(말투를 이어 받음). */
  carriedSentences?: string[];
  /** 떨어진 표현. 다시 쓰지 않음. */
  rejectedSentences: string[];
  /** 이 문장에 한 요청 전부(오래된 것 → 최신). */
  requests?: string[];
  /** 예전 한 개짜리 요청 칸. 있으면 requests 끝에 붙음. */
  request?: string;
  /** 앞 학생·앞 문장에서 받은, 모든 문장에 이어지는 요청(오래된 것 → 최신). */
  globalRequests?: string[];
  /** 이 문장에서 고른 표현 이력(처음 → 지금). */
  choiceTrail?: ChoiceStep[];
  /** 다듬기 대상(고른 카드의 문장). */
  refineFrom?: string;
}

export interface SentencePairOutput {
  options: { text: string; evidenceQuestionNos: number[]; compliance: ComplianceItem[] }[];
}

/** 다듬기 결과가 고른 글과 어절 기준 이만큼은 비슷해야 받음(0~1). */
export const MIN_REFINE_WORD_SIMILARITY = 0.4;

/** 최신 요청에 이런 말이 있으면 최소 변경 검사를 하지 않음. */
const REWRITE_WORDS = /새로\s*써|다시\s*써|새로\s*작성|처음부터|전부\s*바꿔|완전히\s*(바꿔|다르게|새로)|통째로|싹\s*바꿔/;

export const wantsRewrite = (request: string | undefined): boolean => !!request && REWRITE_WORDS.test(request);

/** 순서를 지키며 겹친 요청은 마지막 자리 하나만 남김. */
function dedupeKeepLast(xs: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (let i = xs.length - 1; i >= 0; i--) {
    const k = normalize(xs[i]!);
    if (seen.has(k)) continue;
    seen.add(k);
    out.unshift(xs[i]!);
  }
  return out;
}

/** 이 문장에 한 요청(예전 request 칸 포함). */
export const sentenceRequests = (input: SentencePairInput): string[] =>
  dedupeKeepLast(cleanList([...(input.requests ?? []), input.request]));

/** 지켜야 할 요청 전부: 이어진 요청 → 이 문장 요청. */
export const allRequests = (input: SentencePairInput): string[] =>
  dedupeKeepLast([...cleanList(input.globalRequests), ...sentenceRequests(input)]);

export const sentencePairSchema = obj({
  options: {
    type: 'array',
    minItems: 2,
    maxItems: 2,
    items: obj({ text: str, evidenceQuestionNos: { ...intArr, minItems: 1 }, compliance: complianceSchema }),
  },
});

export const sentencePairTask: TaskDef<SentencePairInput, SentencePairOutput> = {
  name: 'sentencePair',
  retryOnCheck: 1,
  failMessage: requestFailMessage,
  build: (input) => {
    const qText = new Map((input.questions ?? []).map((q) => [q.no, q.text] as const));
    const answers = input.student.answers
      .map((a) => `  문항 ${a.questionNo}${qText.has(a.questionNo) ? `(${qText.get(a.questionNo)})` : ''}: ${a.text}`)
      .join('\n');
    const global = cleanList(input.globalRequests);
    const own = sentenceRequests(input);
    const reqs = allRequests(input);
    const trail = (input.choiceTrail ?? []).map((c, i) => {
      const why = c.request?.trim() ? ` 요청 「${c.request.trim()}」 뒤` : ' 처음';
      const others = cleanList(c.notChosen);
      return `${i + 1}.${why} 고름: ${c.chosen}${others.length ? `\n   고르지 않음: ${others.join(' / ')}` : ''}`;
    });
    const parts = [
      `## 가상 학생 응답 원문(근거는 여기서만)\n<${input.student.label}> 역량: ${input.student.competencies.join(', ')}\n${answers}`,
      `## 이번 역량\n${input.competency}`,
      `## 앞 학생들에게서 고른 문장(말투를 이어 받음)\n${cleanList(input.carriedSentences).join('\n') || '(없음)'}`,
      `## 이 학생에서 앞서 고른 문장\n${input.chosenSentences.length ? input.chosenSentences.join('\n') : '(없음)'}`,
      `## 떨어진 표현(다시 쓰지 말 것)\n${input.rejectedSentences.length ? input.rejectedSentences.join('\n') : '(없음)'}`,
    ];
    if (trail.length) parts.push(`## 이 문장에서 고른 표현 이력(처음 → 지금)\n${trail.join('\n')}`);
    if (input.refineFrom) parts.push(`## 다듬을 문장\n${input.refineFrom}`);
    parts.push(
      `## 요청 목록(모두 지킬 것, 1번이 가장 오래됨)\n${renderRequests(reqs)}` +
        (global.length && own.length ? `\n(1~${global.length}번은 앞에서 이어진 요청, 그 뒤는 이 문장에 한 요청)` : ''),
    );
    return {
      effort: 'medium',
      maxTokens: 4000,
      schema: sentencePairSchema,
      system: `# 작업: 한 문장, 두 표현

${modeName(input.mode, input.subjectName)}에 들어갈 문장 하나를, 이번 역량이 가상 학생의 응답 속 장면으로 드러나도록 쓴다. 같은 내용을 서로 다른 두 표현으로 내놓아 선생님이 고르게 한다.
${modeFocus(input.mode, 'sentence', input.questions)}
- 두 표현은 문장 짜임, 길이, 동사 선택이 눈에 띄게 달라야 한다. 내용(근거 장면)은 같은 응답에서 가져온다.
- 앞서 고른 문장과 이어 읽어도 자연스럽게 쓰고, 앞 문장을 되풀이하지 않는다.
- 앞 학생들과 이 학생에서 고른 문장들의 말투(문장 끝, 길이, 짜임)를 따른다.
- 떨어진 표현과 같거나 거의 같은 문장은 쓰지 않는다.
- 한 문장은 한글 40~90자 안팎. 문장 하나만 쓴다.
- evidenceQuestionNos에는 근거가 된 문항 번호를 적는다.

## 다듬을 문장이 있을 때
- 다듬을 문장을 요청대로 고친 두 가지를 낸다. 고른 표현 이력은 선생님이 어떤 쪽을 골라 왔는지 보여 준다. 그 방향을 이어 간다.
- 최소 변경: 요청과 관계없는 낱말과 짜임은 그대로 둔다. 요청이 고치라고 한 부분만 고친다. 최신 요청이 새로 쓰라고 하지 않았으면 문장을 통째로 바꾸지 않는다.

## 요청 목록
${CUMULATIVE_REQUEST_RULES}
- 두 표현 각각에 compliance를 쓴다. 요청이 없으면 compliance는 빈 목록.`,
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
    if (input.mode === 'club') {
      out.options.forEach((o, i) => problems.push(...clubBodyProblems(o.text, input.subjectName).map((p) => `표현 ${i + 1}: ${p}`)));
    }
    const reqs = allRequests(input);
    out.options.forEach((o, i) => problems.push(...checkCompliance(o.compliance, reqs, `표현 ${i + 1}`)));
    const own = sentenceRequests(input);
    if (input.refineFrom?.trim() && !wantsRewrite(own[own.length - 1])) {
      out.options.forEach((o, i) => {
        const sim = wordSimilarity(input.refineFrom!, o.text);
        if (sim < MIN_REFINE_WORD_SIMILARITY) {
          problems.push(`표현 ${i + 1}: 다듬을 문장에서 너무 많이 바뀜(어절 비슷함 ${sim.toFixed(2)}, 기준 ${MIN_REFINE_WORD_SIMILARITY}). 요청과 관계없는 부분은 그대로 둘 것`);
        }
      });
    }
    return problems;
  },
};
