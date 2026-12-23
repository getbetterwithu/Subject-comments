// 3. 문장 두 표현: 이번 역량에 대한 문장 하나를 서로 다른 두 표현으로.
// 누적 맥락: 다듬을 때마다 그 문장의 요청 전부(순서대로), 고른 표현 이력, 떨어진 표현,
// 앞 학생들에게서 이어지는 요청·고른 문장, 응답 원문을 함께 보냄.
// 받은 뒤: 요청별 반영 확인표에 하나라도 어긴 것이 있거나, 다듬기인데 고른 글과 너무 달라졌으면 받지 않고 최대 두 번 더 요청.

import { plainWords } from '../../rules/bannedWords';
import { wordSimilarity, words } from '../../rules/overlap';
import { checkQuality } from '../../rules/qualityRules';
import {
  type SchoolInfo, type ComplianceItem, type Question, type TaskDef, type WritingMode,
  CUMULATIVE_REQUEST_RULES, checkCompliance, cleanList, clubBodyProblems, complianceSchema, intArr, modeFocus, modeName, modeTerms, normalize, obj,
  renderRequests, requestFailMessage, str, strArr,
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
  /** 학교급·학년(모르면 없음). 중학교면 맨 앞 고정 문서가 중학교 기재요령이 됨 */
  school?: SchoolInfo;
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
  /** 경량 모델 되읽기 검토에서 지적된 부자연스러움 사유(재생성 시 전달). */
  reviewFeedback?: string[];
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

/** 두 표현 길이 기준(소유자 합의안·그록 기준): 비가 이 값을 넘고 그리고 글자 차이가 아래 값을 넘을 때만 막음 */
export const PAIR_LENGTH_MAX_RATIO = 1.15;
/** 두 표현 길이 차이 허용 글자 수(짧은 문장이 몇 글자 차이로 막히지 않게) */
export const PAIR_LENGTH_MAX_DIFF_CHARS = 6;

/** 두 표현의 글자 수가 너무 다른가: 비 > 1.15 그리고 차이 > 6자 */
export function pairLengthTooDifferent(a: number, b: number): boolean {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  return hi / lo > PAIR_LENGTH_MAX_RATIO && hi - lo > PAIR_LENGTH_MAX_DIFF_CHARS;
}

/** 문장 수. 숫자 속 마침표(3.5)와 영문 한 글자 약어(U.S.)는 자르지 않음. */
export function countSentences(s: string): number {
  return s
    .replace(/(\d)\.(?=\d)/g, '$1')
    .replace(/\b(?:[A-Za-z]\.){2,}/g, (m) => m.replace(/\./g, ''))
    .split(/[.!?。！？]+/).map((p) => p.trim()).filter(Boolean).length;
}

/** 문장 끝 서술이 부정인지(「~하지 않음」, 「~하지 못함」, 「~없음」, 「~아님」, 「안/못 ~함」). 「빠짐없이」·「그치지 않고」처럼 문장 속 부정은 보지 않음. */
export function endsNegated(s: string): boolean {
  const t = s.trim().replace(/[.!?。！？\s]+$/, '');
  return /(지\s*(않|못)[가-힣]{0,3}|없[었었음다]{0,3}|없음|아님|아니[다었음]{0,3}|(^|\s)(안|못)\s+[가-힣]+)$/.test(t);
}

/** 부정 낱말 수(경고용). 「빠짐없이」처럼 부사로 굳은 말은 세지 않음. */
export function negationCount(s: string): number {
  return (s.replace(/[가-힣]*없이/g, '').match(/않|없|아니|아님|지\s*못(?:하|함|했|한|해)|(?:^|\s)(?:안\s|못(?=\s|하|함|했|한|해))/g) ?? []).length;
}

// ───────── 기형 문장·어순 바꿈 방지 검사(4-33, 4-1) ─────────

export const SENTENCE_PAIR_MAX_CHARS = 90;
export const MAX_CONNECTOR_CHAIN = 2;
export const MAX_CORE_TOPICS = 2;
export const MAX_MODIFIER_CLAUSE_CHARS = 38;

const LENGTHEN_REQUEST_RE = /더\s*길게|길게\s*써|늘려|자세히\s*늘/;
const NON_CONNECTOR_NOUNS = new Set([
  '참고', '보고', '사고', '재고', '최고', '비고', '광고', '원고', '창고', '학교', '고려',
  '결과', '과정', '자료', '기초', '이유', '주요', '요소', '개요', '내용', '모습',
]);
const CONNECTOR_TOKEN_RE =
  /^[가-힣]{2,}(?:하고|하며|하여|해서|이고|이며|면서|으며|으므로|지만|으나|는데|므로|고서|다가|기에|도록|면서도)$/;
/** 사슬 횟수 셈에만 더 넓게 보는 연결 어절(「접하며」「연결해」「떠올려」 등 짧은 어간·「-해」「-려」형). */
const CHAIN_EXTRA_TOKEN_RE =
  /^(?:[가-힣](?:하며|하고|하여)|(?!(?:위|통|대|의|인|관|향|말|비)해$)[가-힣]{1,3}해|[가-힣]*올려)$/;

/** 한 문장 안의 연결어미 절 사슬 횟수(「~하고 ~하며 ~하여」 등). */
export function countConnectorChain(s: string): number {
  const ws = words(s);
  if (ws.length <= 1) return 0;
  let count = 0;
  // 마지막 어절(종결어)은 제외하고 절을 잇는 중간 어절만 셈
  for (let i = 0; i < ws.length - 1; i++) {
    const w = ws[i]!;
    if (NON_CONNECTOR_NOUNS.has(w)) continue;
    if (CONNECTOR_TOKEN_RE.test(w) || CHAIN_EXTRA_TOKEN_RE.test(w)) count++;
  }
  return count;
}

const PAIR_PARTICLE_RE =
  /(?:에서는|으로는|에게는|까지는|부터는|에서|으로|에게|까지|부터|처럼|보다|에는|에도|과는|와는|이나|라는|이라고|라고|하고|은|는|이|가|을|를|의|에|와|과|로|도|만)$/;
const PAIR_GENERIC_STEMS = new Set([
  '단원', '내용', '개념', '원리', '과정', '학습', '수업', '과학', '생활', '일상', '현상',
  '문제', '관심', '분야', '진로', '생각', '이해', '느낌', '파악', '탐색', '해석', '연결',
  '관련', '처음', '이후', '경험', '사례', '활동', '통해', '대한', '함께', '여러', '다양',
  '위해', '대해', '직접', '실제', '서로', '다른', '바탕', '중심', '부분', '방식', '방법',
  '이용', '활용', '설명', '정리', '확인', '관찰', '발표', '분석', '비교', '작성', '수행',
]);

function topicStems(chunk: string): string[] {
  const toks = chunk.match(/[가-힣A-Za-z0-9]{2,}/g) ?? [];
  const out: string[] = [];
  for (const t of toks) {
    if (CONNECTOR_TOKEN_RE.test(t) && !NON_CONNECTOR_NOUNS.has(t)) continue;
    const stem = t.replace(PAIR_PARTICLE_RE, '');
    if (stem.length >= 2 && !PAIR_GENERIC_STEMS.has(stem)) out.push(stem);
  }
  return [...new Set(out)];
}

/** 한 문장 안에 서로 다른 핵심 소재 덩어리가 몇 개 들어 있는지 셈. */
export function countCoreTopics(s: string): number {
  // 연결어미·쉼표·「및」 경계로 절 덩어리를 나누고, 기존 절과 겹치지 않는 새 핵심 소재 덩어리 수를 셈
  const chunks: string[] = [];
  const ws = s.trim().split(/\s+/);
  let buf: string[] = [];
  for (const raw of ws) {
    const clean = raw.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    const endsComma = /[,·]$/.test(raw);
    if (clean === '및' && buf.length) {
      chunks.push(buf.join(' '));
      buf = [];
      continue;
    }
    buf.push(raw);
    if (endsComma || (!NON_CONNECTOR_NOUNS.has(clean) && CONNECTOR_TOKEN_RE.test(clean))) {
      chunks.push(buf.join(' '));
      buf = [];
    }
  }
  if (buf.length) chunks.push(buf.join(' '));
  if (chunks.length <= 1) return chunks.length;

  const seen = new Set<string>();
  let topics = 0;
  for (const ch of chunks) {
    const stems = topicStems(ch);
    if (!stems.length) continue;
    const isNew = stems.every((st) => !seen.has(st));
    if (isNew) topics++;
    for (const st of stems) seen.add(st);
  }
  return topics;
}

const ADNOMINAL_WORD_RE =
  /[가-힣]{2,}(?:하는|되는|있는|없는|적인|했던|았던|었던|받은|배운|다룬|보인|나타난|만든|찾은|전환되는|변하는|생기는|이루는|드러나는|연결되는)$/;
const HEAVY_HEAD_NOUN_RE = /(?:점을|것을|사실을|내용을|과정을|현상을|원리를|사례를|이유를|방안을|모습을|태도를)/g;

/** 문장 안에서 관형절(수식절)이 지나치게 길게 늘어진 최대 글자 수와 중첩 수식 여부 계산. */
export function maxModifierClauseLength(s: string): { maxChars: number; stackedModifiers: number } {
  let maxChars = 0;
  // 1) 「~하는/~배운/~전환된다는 … 점/것/내용/사실」 직전 수식절 길이
  for (const m of s.matchAll(HEAVY_HEAD_NOUN_RE)) {
    const before = s.slice(0, m.index!).trim();
    const parts = before.split(/,|하고\s|하며\s|하여\s|해서\s|면서\s|으며\s|지만\s|으나\s/);
    const tail = (parts[parts.length - 1] ?? '').trim();
    const hasAdnominal = /(?:다는|라는|하는|되는|배운|다룬|만든|찾은|보인|나타난|있다는|없다는)\s+/.test(tail) ||
      /(?:다는|라는|하는|되는|배운|다룬|만든|찾은|보인|나타난|있다는|없다는)$/.test(tail);
    if (hasAdnominal) {
      const len = [...tail].length;
      if (len > maxChars) maxChars = len;
    }
  }
  // 2) 한 절 안에 관형사형 수식어가 3회 이상 겹친 꼬임(「~하는 ~되는 ~나타난」)
  let stackedModifiers = 0;
  for (const seg of s.split(/[,;]|(?:하고|하며|하여|해서|면서|으며|지만|으나)\s+/)) {
    const ws = words(seg);
    let cnt = 0;
    for (const w of ws) if (ADNOMINAL_WORD_RE.test(w)) cnt++;
    if (cnt > stackedModifiers) stackedModifiers = cnt;
  }
  return { maxChars, stackedModifiers };
}

export function lastWord(s: string): string {
  const ws = words(s);
  return ws[ws.length - 1] ?? '';
}

export function stemWords(s: string): string[] {
  return words(s).map((w) => w.replace(PAIR_PARTICLE_RE, '') || w);
}

export function multisetSimilarity(a: string[], b: string[]): number {
  if (!a.length && !b.length) return 1;
  if (!a.length || !b.length) return 0;
  const counts = new Map<string, number>();
  for (const w of a) counts.set(w, (counts.get(w) ?? 0) + 1);
  let common = 0;
  for (const w of b) {
    const c = counts.get(w) ?? 0;
    if (c > 0) {
      common++;
      counts.set(w, c - 1);
    }
  }
  return (2 * common) / (a.length + b.length);
}

export function orderInversions(a: string[], b: string[]): number {
  const posB = new Map<string, number[]>();
  b.forEach((w, i) => {
    const arr = posB.get(w) ?? [];
    arr.push(i);
    posB.set(w, arr);
  });
  const mapped: number[] = [];
  for (const w of a) {
    const arr = posB.get(w);
    if (arr && arr.length) mapped.push(arr.shift()!);
  }
  let inv = 0;
  for (let i = 0; i < mapped.length; i++) {
    for (let j = i + 1; j < mapped.length; j++) {
      if (mapped[i]! > mapped[j]!) inv++;
    }
  }
  return inv;
}

/**
 * 두 표현이 같은 어절을 어순만 바꾼 쌍인지 판별(4-33).
 * 말투·어휘·끝맺음이 실제로 달라야 하며, 어절 구성을 거의 그대로 두고 순서만 뒤바꾼 쌍은 막는다.
 */
export function isWordOrderSwapOnly(a: string, b: string): boolean {
  const wa = words(a);
  const wb = words(b);
  const sa = stemWords(a);
  const sb = stemWords(b);
  const wSim = wordSimilarity(a, b);
  const sSim = multisetSimilarity(sa, sb);
  const sameEnd = lastWord(a) === lastWord(b);
  const wInv = orderInversions(wa, wb);
  const sInv = orderInversions(sa, sb);
  if (wSim >= 0.8 && wInv >= 1) return true;
  if (sSim >= 0.8 && sameEnd && sInv >= 1) return true;
  return false;
}

/** 단일 후보 문장의 기형 구조·품질 위반 목록(4-33). */
export function sentenceStructureProblems(
  text: string,
  evidenceQuestionNos: readonly number[],
  opts: { allowLong?: boolean; competency?: string; checkCompetencyLiteral?: boolean } = {},
): string[] {
  const problems: string[] = [];
  const charLen = [...text].length;
  if (!opts.allowLong && charLen > SENTENCE_PAIR_MAX_CHARS) {
    problems.push(`한 문장 길이 초과(${charLen}자 > ${SENTENCE_PAIR_MAX_CHARS}자)`);
  }
  const connectors = countConnectorChain(text);
  if (connectors > MAX_CONNECTOR_CHAIN) {
    problems.push(`연결어미 사슬 과다(${connectors}회 > ${MAX_CONNECTOR_CHAIN}회) — 한 장면에 집중해 간결하게 쓸 것`);
  }
  const topics = countCoreTopics(text);
  if (topics > MAX_CORE_TOPICS) {
    problems.push(`한 문장에 핵심 소재 과다(${topics}개 > ${MAX_CORE_TOPICS}개) — 응답 속 장면 하나만 쓸 것`);
  }
  if (evidenceQuestionNos.length > MAX_CORE_TOPICS) {
    problems.push(`근거 문항 과다(${evidenceQuestionNos.length}개 > ${MAX_CORE_TOPICS}개) — 장면 하나에 집중할 것`);
  }
  const mod = maxModifierClauseLength(text);
  if (mod.maxChars > MAX_MODIFIER_CLAUSE_CHARS) {
    problems.push(`수식절 길이 초과(${mod.maxChars}자 > ${MAX_MODIFIER_CLAUSE_CHARS}자) — 꾸미는 절을 줄여 자연스럽게 쓸 것`);
  }
  if (mod.stackedModifiers >= 3) {
    problems.push(`관형절 수식 중첩(${mod.stackedModifiers}회) — 수식 꼬임을 풀 것`);
  }
  if (opts.checkCompetencyLiteral && opts.competency && opts.competency.trim().length >= 3) {
    const comp = opts.competency.trim();
    if (text.includes(comp)) {
      problems.push(`역량 이름(「${comp}」)을 문장에 그대로 넣지 말고 응답 속 장면으로 드러낼 것`);
    }
  }
  for (const q of checkQuality(text)) {
    if (q.level === 'block') problems.push(`품질 위반(${q.id}): ${q.reason}`);
  }
  return problems;
}

// ───────── 경량 모델 되읽기 검토 작업(4-33 라) ─────────

export interface SentencePairReviewInput {
  mode?: WritingMode;
  /** 학교급·학년(모르면 없음). 중학교면 맨 앞 고정 문서가 중학교 기재요령이 됨 */
  school?: SchoolInfo;
  competency: string;
  studentAnswers: string;
  options: [string, string];
}

export interface SentencePairReviewOutput {
  natural: boolean;
  issues: string[];
}

export const sentencePairReviewSchema = obj({
  natural: { type: 'boolean' },
  issues: strArr,
});

/** 표현 월드컵 후보 두 문장을 경량 모델이 되읽어 기형·꼬임·어순 바꿈만 있는지 점검. */
export const sentencePairReviewTask: TaskDef<SentencePairReviewInput, SentencePairReviewOutput> = {
  name: 'sentencePairReview',
  retryOnCheck: 0,
  build: (input) => ({
    effort: 'low',
    maxTokens: 1500,
    schema: sentencePairReviewSchema,
    system: `# 작업: 표현 월드컵 후보 문장 되읽기 검토

두 후보 문장이 실제 교사가 쓴 자연스러운 ${modeTerms(input.mode ?? 'subject').record} 문장인지 빠르게 검토한다.
다음 중 하나라도 해당하면 natural을 false로 두고 issues에 구체 사유를 한 줄씩 적는다. 문제가 없으면 natural을 true, issues를 빈 목록으로 둔다.
1. 문법 호응이 어긋나거나 수식절이 길게 꼬여 읽기 부자연스러움.
2. 서로 다른 소재를 한 문장에 억지로 이어 붙여 연결어미가 늘어진 기형 문장임.
3. 두 표현이 사실상 같은 어절의 어순만 바꾼 쌍이라 말투·어휘·끝맺음 차이가 뚜렷하지 않음.
4. 역량 이름 자체를 문장에 어색하게 박아 넣었거나, 뉴스·영상에서 단순히 접했다는 수동 노출만 적음.`,
    user: [
      `## 이번 역량\n${input.competency}`,
      `## 학생 응답 원문\n${input.studentAnswers}`,
      `## 후보 두 표현\n1. ${input.options[0]}\n2. ${input.options[1]}`,
    ].join('\n\n'),
  }),
};

export const sentencePairTask: TaskDef<SentencePairInput, SentencePairOutput> = {
  name: 'sentencePair',
  clean: (o) => ({ ...o, options: o.options.map((x) => ({ ...x, text: plainWords(x.text) })) }),
  retryOnCheck: 2,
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
      `## 이번 역량(문장에 이 이름을 그대로 넣지 말고 응답 속 장면으로 드러낼 것)\n${input.competency}`,
      `## 앞 학생들에게서 고른 문장(말투를 이어 받음)\n${cleanList(input.carriedSentences).join('\n') || '(없음)'}`,
      `## 이 학생에서 앞서 고른 문장\n${input.chosenSentences.length ? input.chosenSentences.join('\n') : '(없음)'}`,
      `## 떨어진 표현(다시 쓰지 말 것)\n${input.rejectedSentences.length ? input.rejectedSentences.join('\n') : '(없음)'}`,
    ];
    if (trail.length) parts.push(`## 이 문장에서 고른 표현 이력(처음 → 지금)\n${trail.join('\n')}`);
    if (input.refineFrom) parts.push(`## 다듬을 문장\n${input.refineFrom}`);
    if (input.reviewFeedback?.length) {
      parts.push(`## 앞선 검토에서 지적된 부자연스러움(반드시 해소할 것)\n${input.reviewFeedback.map((f) => `- ${f}`).join('\n')}`);
    }
    parts.push(
      `## 요청 목록(모두 지킬 것, 1번이 가장 오래됨)\n${renderRequests(reqs)}` +
        (global.length && own.length ? `\n(1~${global.length}번은 앞에서 이어진 요청, 그 뒤는 이 문장에 한 요청)` : ''),
    );
    return {
      effort: 'medium',
      maxTokens: 4000,
      schema: sentencePairSchema,
      system: `# 작업: 한 문장, 두 표현

${modeName(input.mode, input.subjectName, input.school)}에 들어갈 문장 하나를, 가상 학생의 응답 속 **장면 하나**로 쓴다. 같은 내용을 서로 다른 두 표현으로 내놓아 선생님이 말투를 고르게 한다.
${modeFocus(input.mode, 'sentence', input.questions)}
- 응답 속 구체적인 장면 하나에서 학생이 한 일을 쓰고, 그 일에서 역량이 어떤 모습으로 드러났는지 교사의 판단을 함께 쓴다. 역량 이름만 그대로 붙이지 말고 어떤 모습이었는지로 쓴다.
- 한 문장에 핵심 소재는 1~2개 이하, 연결어미(「~하고」「~하며」「~하여」 등)는 2회 이하, 길이는 한글 40~${SENTENCE_PAIR_MAX_CHARS}자 이내(절대 ${SENTENCE_PAIR_MAX_CHARS}자 초과 금지)로 간결하게 쓴다. 수식절을 길게 꼬지 않는다.
- 두 표현은 같은 근거 장면과 같은 사실을 유지하되, **어순만 바꾸지 말고 끝맺음·어휘·문장 짜임(서술 방식)을 뚜렷이 다르게** 쓴다.
- 문장 수는 같게(각 1문장), 긴 쪽은 짧은 쪽의 ${PAIR_LENGTH_MAX_RATIO}배 이내(또는 차이 ${PAIR_LENGTH_MAX_DIFF_CHARS}자 이내)로 맞춘다. 근거 문항 집합, 수치와 부정 여부를 바꾸지 않는다.
- 뉴스·영상에서 단순히 접했다는 수동 노출만 쓰지 않고 관찰 가능한 학습 행동으로 서술한다. 상대 시간어(올해·요즘·최근·1~12월. 사건 이름에 든 달은 괜찮음), 강한 구어체, 동어반복, 빈 연결 표현을 쓰지 않는다.
- 앞서 고른 문장과 이어 읽어도 자연스럽게 쓰고, 앞 문장을 되풀이하지 않는다.
- 앞 학생들과 이 학생에서 고른 문장들의 말투(문장 끝, 길이, 짜임)를 따른다.
- 떨어진 표현과 같거나 거의 같은 문장은 쓰지 않는다.
- evidenceQuestionNos에는 근거가 된 문항 번호(1~2개)를 적는다.

## 다듬을 문장이 있을 때
- 다듬을 문장을 요청대로 고친 두 가지를 낸다. 고른 표현 이력은 선생님이 어떤 쪽을 골라 왔는지 보여 준다. 그 방향을 이어 간다.
- 최소 변경: 요청과 관계없는 낱말과 짜임은 그대로 둔다. 요청이 고치라고 한 부분만 고친다. 최신 요청이 새로 쓰라고 하지 않았으면 문장을 통째로 바꾸지 않는다.

## 요청 목록
${CUMULATIVE_REQUEST_RULES}
- 두 표현 각각에 compliance를 쓴다. 요청이 없으면 compliance는 빈 목록.`,
      user: parts.join('\n\n'),
    };
  },
  softCheck: (out) => {
    const [a, b] = out.options.map((o) => normalize(o.text).normalize('NFC'));
    const note: string[] = [];
    if (a !== undefined && b !== undefined && negationCount(a) !== negationCount(b)) note.push('두 표현의 부정 낱말 수가 다름(뜻이 같은지 확인)');
    return { fix: [], note };
  },
  check: (out, input) => {
    const problems: string[] = [];
    const [a, b] = out.options.map((o) => normalize(o.text).normalize('NFC'));
    if (a.replace(/[\p{P}\s]/gu, '') === b.replace(/[\p{P}\s]/gu, '')) problems.push('두 표현이 같음');
    else if (isWordOrderSwapOnly(a, b)) {
      problems.push('두 표현이 어순만 바뀐 비슷한 문장임(끝맺음·어휘·문장 짜임을 뚜렷이 다르게 쓸 것)');
    }
    const counts = [a, b].map((s) => [...s].length);
    if (counts.some((n) => n === 0)) problems.push('빈 표현');
    else if (pairLengthTooDifferent(counts[0]!, counts[1]!)) problems.push('두 표현의 길이 차이가 큼');
    const sentences = [a, b].map(countSentences);
    if (sentences.includes(0)) problems.push('빈 문장');
    else if (sentences.some((n) => n > 1)) problems.push('한 문장이 아님(두 표현 모두 문장 하나로)');
    const evidence = out.options.map((o) => [...new Set(o.evidenceQuestionNos)].sort((x, y) => x - y).join(','));
    if (evidence[0] !== evidence[1]) problems.push('두 표현의 근거 문항이 다름');
    const numbers = [a, b].map((s) => [...s.matchAll(/[+−-]?\d+(?:,\d{3})*(?:\.\d+)?%?/g)]
      .map((m) => m[0].replace(/,/g, '').replace('−', '-')).sort().join('|'));
    if (numbers[0] !== numbers[1]) problems.push('두 표현의 수치가 다름');
    // 막음은 문장의 끝 서술이 부정인지(「이해함」 대 「이해하지 못함」)가 다를 때만. 문장 속 부정 낱말 차이는 softCheck 경고
    if (endsNegated(a) !== endsNegated(b)) problems.push('두 표현의 끝 서술 부정 여부가 다름');
    const rejected = new Set(input.rejectedSentences.map((text) => normalize(text).normalize('NFC')));
    for (const o of out.options) if (rejected.has(normalize(o.text).normalize('NFC'))) problems.push('떨어진 표현을 다시 씀');
    const nos = new Set(input.student.answers.map((x) => x.questionNo));
    for (const o of out.options) for (const n of o.evidenceQuestionNos) if (!nos.has(n)) problems.push(`없는 문항 번호 ${n}`);
    const reqs = allRequests(input);
    const allowLong = reqs.some((r) => LENGTHEN_REQUEST_RE.test(r));
    out.options.forEach((o, i) => {
      const sProblems = sentenceStructureProblems(normalize(o.text).normalize('NFC'), o.evidenceQuestionNos, {
        allowLong,
        competency: input.competency,
        checkCompetencyLiteral: !input.refineFrom,
      });
      problems.push(...sProblems.map((p) => `표현 ${i + 1}: ${p}`));
    });
    if (input.mode === 'club') {
      out.options.forEach((o, i) => problems.push(...clubBodyProblems(o.text, input.subjectName).map((p) => `표현 ${i + 1}: ${p}`)));
    }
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
