import type { Outgoing } from '../privacy/prepare';
import { isItemId, isMemoId } from '../privacy/prepare';
import { COMPETENCIES, isCompetency } from '../rules/competencies';
import { isBareAnswer, quoteIsGoal, type Draft } from '../rules/draft';
import { charCount, flat, splitSentences, words } from '../rules/text';
import type { Finding } from '../rules/types';
import { readJson } from './judges';

// 쓰기 앞의 세 단계: 근거 정리와 역량 판정(AI가 하고 프로그램이 확인) → 뼈대(프로그램이 정함).
// 쓰는 AI는 뼈대에 든 근거만 받으므로 다른 칸의 일을 섞거나 말없이 빠뜨릴 수 없음.

/** repeated: 오래·여러 번 → 「~한 학생」. once: 그 밖 → 「~하는 모습을 보임」 */
export type Strength = 'repeated' | 'once';

/** 역량판정표.json 한 줄 */
export interface CompetencyGuide {
  name: string;
  behaviors: string[];
  not_this: string;
  wording_repeated: string[];
  wording_once: string[];
}

export interface Fact {
  source: string;
  quote: string;
  /** 인용만으로 알 수 없는 때나 상대가 같은 근거의 다른 곳에 있으면 그 말. 글자 그대로 */
  context?: string;
  competency: string;
  strength: Strength;
}

export const SKIP_REASONS = ['행동 없음', '목표만 있음', '자기평가만 있음', '학교 밖', '단점만 있음', '메모와 어긋남', '쓸 수 없는 내용'] as const;
/** 글에 들지 않은 근거와 이유. 담임에게 보임 */
export interface Unused {
  source: string;
  reason: string;
}

export interface Plan {
  facts: Fact[];
  skipped: Unused[];
  conflicts: Draft['conflicts'];
}

/** 뼈대 한 줄이 글 한 문장이 됨 */
export interface SkeletonRow {
  competency: string;
  strength: Strength;
  facts: Fact[];
}

/** 근거 인용은 뼈대에서 이미 확인했으므로 AI가 옮겨 적은 것을 쓰지 않고 그대로 채움 */
export function fillEvidence<T extends Draft['sentences'][number]>(s: T, rows: readonly SkeletonRow[]): T {
  const row = rows.find((r) => r.competency === (s as Partial<JudgedSentence>).competency);
  const evidence = row?.facts.filter((f) => s.sources.includes(f.source)).map(({ source, quote }) => ({ source, quote })) ?? [];
  return evidence.length ? { ...s, evidence } : s;
}

export interface JudgedSentence {
  competency: string;
  judgment: string;
  strength: Strength;
}

/** 역량판정표.json을 읽음. 6묶음이 모두 있어야 함 */
export function parseGuides(json: string): CompetencyGuide[] {
  const list: unknown = JSON.parse(json.replace(/^\uFEFF/, ''));
  if (!Array.isArray(list)) throw new Error('역량판정표: 배열이 아님');
  const texts = (v: unknown): v is string[] => Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'string' && !!x.trim());
  const seen = new Set<string>();
  const out = list.map((x: unknown, i): CompetencyGuide => {
    const g = x as CompetencyGuide;
    if (typeof x !== 'object' || x === null || !isCompetency(g.name) || typeof g.not_this !== 'string' || ![g.behaviors, g.wording_repeated, g.wording_once].every(texts)) {
      throw new Error(`역량판정표 ${i + 1}번째: 모양이 다름`);
    }
    if (seen.has(g.name)) throw new Error(`역량판정표: 이름이 겹침: ${g.name}`);
    seen.add(g.name);
    return { name: g.name, behaviors: g.behaviors, not_this: g.not_this, wording_repeated: g.wording_repeated, wording_once: g.wording_once };
  });
  const missing = COMPETENCIES.filter((c) => !seen.has(c));
  if (missing.length) throw new Error(`역량판정표: 빠진 이름: ${missing.join(', ')}`);
  return out;
}

const NUM = '(?:[2-9]|\\d{2,}|두|세|석|넉|네|다섯|여섯|일곱|여덟|아홉|열|몇)';
const REPEATED = new RegExp(
  [
    '매(?:일|주|달|월|번|시간|\\s?학기)', '[가-힣]마다', '꾸준히', '항상', '(?<![가-힣])늘(?=\\s)', '내내', '빠짐없이', '빠지지\\s*않', '거르지\\s*않', '한\\s?번도',
    '날마다', '자주', '여러\\s?(?:번|차례|날)', '(?:하루|일주일|한\\s?주|한\\s?달|주|월)에\\s*(?:한|[1-9]|두|세|네)\\s?(?:번|회)', '(?:1|일|한)\\s?년', `${NUM}\\s?년`,
    '(?:한|1)\\s?학기\\s?(?:동안|간|내)', '학기\\s?동안', `(?:한|1|${NUM})\\s?(?:달|개월)\\s?(?:동안|간|넘게|내)?`, `${NUM}\\s?주\\s?(?:동안|간|넘게)`,
    '(?:[1-9]|1[0-2]|[가-힣])\\s?(?:월|학기)\\s?부터',
  ].join('|'),
);
/** 세 번 넘게 했다는 횟수 */
const COUNTED = /(?:[3-9]|\d{2,}|세|네|다섯|여섯|일곱|여덟|아홉|열)\s?(?:번|차례|회)(?!째)/;
/** 「세 번 풀고 다시」는 한 가지 일을 하는 동안 다시 한 횟수라 되풀이한 생활이 아님 */
const ONE_TASK = /다시|고쳐|고치|풀고|풀었|끝내|완성/;
/** 한 달이 안 되는 기간. 그동안 매일 했어도 그 사람의 성향으로 보지 않음 */
const BRIEF = /(?:일주일|한\s?주|두\s?주|세\s?주|이\s주|삼\s주|[1-3]\s?주일?|보름|며칠|하루|이틀|사흘|나흘|닷새|엿새|열흘|(?<!\d)(?:[1-9]|[12]\d)일)\s?(?:동안|간|내내|넘게|정도|연속)/;
const LONG = new RegExp(`학기|(?:1|일|한|${NUM})\\s?년|(?:한|1|${NUM})\\s?(?:달|개월)|월\\s?부터`);

/**
 * 오래(한 달 넘게) 이어 왔거나, 매일·매주·여러 번처럼 때를 달리해 되풀이했다는 말이 근거에 글자로 있는지.
 * 기간이 한 달이 안 된다고 적혀 있으면 매일 했어도 한 번 한 일과 같게 봄.
 */
export function hasRepetition(text: string): boolean {
  const t = flat(text);
  if (BRIEF.test(t) && !LONG.test(t)) return false;
  return REPEATED.test(t) || (COUNTED.test(t) && !ONE_TASK.test(t));
}

/** 「급식 당번 한 번」처럼 맡은 일이나 활동의 이름만 있는 답. 오래 맡았으면 이어 온 것 자체가 한 일임 */
export function isNameOnly(text: string): boolean {
  const t = flat(text).replace(/[.?!~]+$/, '');
  const m = /^((?:[가-힣]+\s){0,3}?[가-힣]*)(?:당번|도우미|부장|반장|회장|위원|모둠장|조장|봉사(?:\s?활동)?|체험(?:\s?학습)?|행사|캠프)[을를에]?(?:\s?(?:한|두|1|2)\s?번|\s?하루)?(?:\s?(?:함|했음|맡음|맡았음|맡아\s?봄|해\s?봄|해봤음|참여함|참여했음|참가함|다녀옴|갔음|감))?$/.exec(t);
  return !!m && !/[는은]\s/.test(m[1]!) && !hasRepetition(t);
}

/** 인용이 든 문장까지 넓혀 봄. 「1년 동안 했음」이 인용 바로 앞에 있을 수 있음 */
function around(source: string, quote: string): string {
  const q = flat(quote).replace(/[.?!]+$/, '');
  return `${q} ${splitSentences(source).map(flat).filter((s) => s.includes(q)).join(' ')}`;
}

const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * 근거 판정 AI의 답을 읽고 프로그램이 확인함. 모양이 다르거나, 빠뜨린 근거가 있거나, 인용이 근거에 없으면 null.
 * 빠뜨린 근거는 onMissing이 받아들이면 「판정에서 빠짐」으로 적어 담임에게 보임.
 * 세기는 AI가 반복이라 해도 근거에 되풀이를 나타내는 말이 없으면 한 번으로 낮춤.
 */
export function readPlan(reply: unknown, sources: Outgoing['sources'], onMissing?: (ids: string[]) => boolean): Plan | null {
  const v = readJson(reply);
  if (!obj(v) || !Array.isArray(v.facts) || !Array.isArray(v.skipped) || !Array.isArray(v.conflicts)) return null;
  const text = new Map(sources.map((s) => [s.id, s.text]));
  const plan: Plan = { facts: [], skipped: [], conflicts: [] };
  for (const f of v.facts as unknown[]) {
    if (!obj(f) || typeof f.source !== 'string' || typeof f.quote !== 'string' || typeof f.competency !== 'string') return null;
    const { source, quote, competency } = f;
    const src = text.get(source);
    if (src === undefined || !isCompetency(competency) || !['repeated', 'once'].includes(f.strength as string)) return null;
    if (!flat(src).includes(flat(quote)) || charCount(flat(quote)) < 3) return null;
    // AI가 골랐어도 한 일이 없거나 목표뿐이면 쓰지 않음
    if (isBareAnswer(src) || isNameOnly(src)) plan.skipped.push({ source, reason: '행동 없음' });
    else if (source === 'q12' || quoteIsGoal(src, quote)) plan.skipped.push({ source, reason: '목표만 있음' });
    else {
      // 근거에 없는 앞말은 버림
      const near = typeof f.context === 'string' ? flat(f.context) : '';
      const context = near && flat(src).includes(near) && !flat(quote).includes(near) ? { context: near } : {};
      plan.facts.push({ source, quote: flat(quote), ...context, competency, strength: f.strength === 'repeated' && hasRepetition(around(src, quote)) ? 'repeated' : 'once' });
    }
  }
  for (const s of v.skipped as unknown[]) {
    if (!obj(s) || typeof s.source !== 'string' || !text.has(s.source) || !SKIP_REASONS.includes(s.reason as never)) return null;
    plan.skipped.push({ source: s.source, reason: s.reason as string });
  }
  for (const c of v.conflicts as unknown[]) {
    if (!obj(c) || typeof c.memo !== 'string' || typeof c.item !== 'string' || typeof c.dropped !== 'string') return null;
    const item = text.get(c.item);
    if (!isMemoId(c.memo) || !text.has(c.memo) || !isItemId(c.item) || item === undefined || !flat(c.dropped) || !flat(item).includes(flat(c.dropped))) return null;
    plan.conflicts.push({ memo: c.memo, item: c.item, dropped: flat(c.dropped) });
  }
  // 버렸다고 한 말을 다시 쓰겠다고 하면 믿지 않음
  if (plan.conflicts.some((c) => plan.facts.some((f) => f.source === c.item && (f.quote.includes(c.dropped) || c.dropped.includes(f.quote) || !!f.context?.includes(c.dropped))))) return null;
  // 쓴 근거의 나머지 부분을 뺐다는 말은 남기지 않음
  const used = new Set(plan.facts.map((f) => f.source));
  plan.skipped = plan.skipped.filter((s, i, all) => !used.has(s.source) && all.findIndex((x) => x.source === s.source) === i);
  const seen = new Set([...used, ...plan.skipped.map((s) => s.source)]);
  const missing = sources.map((s) => s.id).filter((id) => !seen.has(id));
  if (missing.length && !onMissing?.(missing)) return null;
  plan.skipped.push(...missing.map((source) => ({ source, reason: '판정에서 빠짐' })));
  return plan;
}

export const MAX_ROWS = 3;
const MAX_FACTS = 2;

/** 뼈대: 쓸 역량 줄은 근거 세기(오래·반복 먼저), 같은 세기면 담임이 정한 역량 순서, 그다음 자세히 적힌 일의 차례로 2~3개 고르고, 고른 줄의 문장 차례는 담임이 정한 역량 순서대로 둠(작업군49). 같은 역량의 일은 한 줄에 둘까지 */
export function buildSkeleton(plan: Plan, order: readonly string[] = []): { rows: SkeletonRow[]; spare: Unused[] } {
  const groups = new Map<string, Fact[]>();
  for (const f of plan.facts) groups.set(f.competency, [...(groups.get(f.competency) ?? []), f]);
  const rank = (c: string): number => (order.includes(c) ? order.indexOf(c) : order.length);
  const weight = (f: Fact): number => (f.strength === 'repeated' ? 1000 : 0) + charCount(f.quote);
  const tier = (r: SkeletonRow): number => (r.strength === 'repeated' ? 0 : 1);
  const rows = [...groups].map(([competency, facts]): SkeletonRow => {
    const best = [...facts].sort((a, b) => weight(b) - weight(a)).slice(0, MAX_FACTS);
    return { competency, strength: best[0]!.strength, facts: best };
  });
  rows.sort((a, b) => tier(a) - tier(b) || rank(a.competency) - rank(b.competency) || weight(b.facts[0]!) - weight(a.facts[0]!));
  const kept = rows.slice(0, MAX_ROWS);
  // 고른 줄은 그대로 두고 문장 차례만 담임이 정한 순서대로. 같은 순위(선 아래 역량 등)는 고른 차례를 지킴
  kept.sort((a, b) => rank(a.competency) - rank(b.competency));
  const used = new Set(kept.flatMap((r) => r.facts.map((f) => f.source)));
  const spare = [...new Set(plan.facts.map((f) => f.source))].filter((s) => !used.has(s)).map((source) => ({ source, reason: '고른 역량에 들지 않음' }));
  return { rows: kept, spare };
}

const FRONT = /^.{2,60}?(?:학생으로|태도로|마음이\s있어|(?:태도|모습)를?을?\s보이며)(?=[\s,])/;
const TAIL = /(?:\S*[^\s며고서등,]\s){1,3}(?:모습|태도)[을를]\s(?:꾸준히\s)?보임(?=\.?$)/;
/** 문장에는 판단이 있는데 judgment 칸에만 다르게 옮겨 적었으면 문장에 있는 말로 바로잡음. 역량과 맞는지는 checkLinks가 그대로 봄 */
export function fixJudgment<T extends { text: string; judgment: string }>(s: T): T {
  const text = flat(s.text);
  if (flat(s.judgment) && text.includes(flat(s.judgment).replace(/[.,]+$/, ''))) return s;
  const found = (FRONT.exec(text) ?? TAIL.exec(text))?.[0];
  return found ? { ...s, judgment: found.trim() } : s;
}

/** 초안 문장마다 더해진 세 칸(competency, judgment, strength)이 있는지 */
export function judgmentShapeErrors(draft: Draft): string[] {
  return draft.sentences.flatMap((s, i) => {
    const j = s as Partial<JudgedSentence>;
    return [
      ...(isCompetency(j.competency ?? '') ? [] : [`sentences[${i}].competency: 정해진 역량 이름이 아님`]),
      ...(typeof j.judgment === 'string' ? [] : [`sentences[${i}].judgment: 글이 아님`]),
      ...(j.strength === 'repeated' || j.strength === 'once' ? [] : [`sentences[${i}].strength: repeated나 once가 아님`]),
    ];
  });
}

/** 한 번 한 일에 쓰면 부풀린 말이 됨 */
const LASTING = /학생(?:으로|임|이며|이고)|(?:태도|습관|능력|정신|마음)[을를]?\s*(?:지닌|지님|갖춘)|습관이\s*있|꾸준|한결같|(?<![가-힣])늘(?=\s)|항상|언제나|매번|거르지\s*않|묵묵히|날마다|빠짐없이/;
const COMMON = /^(?:태도|모습|학생|있는|있어|있음|보임|보이|지닌|하는|하며|스스|직접|함께|이어|행동|활동|마음|능력|정신|일을|위해|대해|통해|친구|자신)/;
const stems = (text: string): string[] => words(text).filter((w) => w.length >= 2).map((w) => w.slice(0, 2));

/** 판단이 그 역량을 말하는지: 판정표에서 그 역량에 쓰는 낱말과 하나라도 겹쳐야 함 */
function speaksOf(judgment: string, guide: CompetencyGuide): boolean {
  const own = new Set(stems([guide.name, ...guide.wording_repeated, ...guide.wording_once, ...guide.behaviors].join(' ')).filter((w) => !COMMON.test(w)));
  const flatJudgment = judgment.replace(/\s+/g, '');
  return flatJudgment.includes(guide.name.replace(/\s+/g, '').slice(0, 2)) || stems(judgment).some((w) => own.has(w));
}

/**
 * 판정표 문구에 든 행동 말과, 그 말이 근거에 있는지 볼 말(작업군51).
 * 판정표 문구는 붙일 문장이 아니라 고를 후보임. 판단에 학생이 하지 않은 행동(해결책을 찾음, 점검함)이 들면 없는 일을 보탠 것임
 */
const JUDGED_ACTS: [RegExp, RegExp][] = [
  [/해결책|해결(?:하|해|함)/, /해결|대안|방법|합의|결정|정함|정했|정하|고침|고쳤|고치|고쳐|바로잡|수정|풀었|풀어|풂/],
  [/예의/, /예의|인사|존댓말|높임말|감사|고맙|죄송|사과|양보|공손|정중|바른\s?말|고운\s?말/],
  [/점검/, /점검|확인|체크|살펴|살폈|살핌|검사|돌아보|돌아봄|표시|검토|되짚|다시\s?(?:보|봄|봤|읽|셈|세어|세었)/],
  [/(?<![가-힣])(?:듣|들어\s?주|들으|들은|경청|귀\s?기울)/, /듣|들어|들었|들은|들으|들음|경청|귀/],
];
/** 「~하는 모습을 보임」 꼴. 한 글에 둘까지(작업군51 B2) */
const SHOWN_TAIL = /(?:모습|태도)[을를]\s(?:꾸준히\s)?보(?:임|이며|이고|여)/g;
const MAX_SHOWN = 2;

/**
 * 문장마다 역량·근거·세기가 뼈대와 이어지는지. 뜻이 맞는지는 심사 AI가 봄.
 * last: 마지막 쓰기라 끝맺음 되풀이와 판단 속 행동 말(L07)은 담임에게 알리기만 함.
 * sources: 보낸 근거 답 원문. 판단 속 행동 말이 인용 밖 원문에 있어도 근거에 있는 것으로 봄
 */
export function checkLinks(draft: Draft, rows: readonly SkeletonRow[], guides: readonly CompetencyGuide[], last = false, sources: readonly { id: string; text: string }[] = []): Finding[] {
  const out: Finding[] = [];
  const guide = new Map(guides.map((g) => [g.name, g]));
  draft.sentences.forEach((s, sentence) => {
    const { competency, judgment, strength } = s as typeof s & JudgedSentence;
    const put = (rule: string, reason: string, text = '', level: Finding['level'] = 'block'): void => {
      out.push({ rule, level, reason, basis: '운영 규칙(판단과 근거)', text, start: 0, end: text.length, sentence });
    };
    const text = flat(s.text);
    const said = flat(judgment).replace(/[.,]+$/, '');
    const row = rows.find((r) => r.competency === competency);
    if (!row) put('L03', '뼈대에 없는 역량입니다. 뼈대에 적힌 역량으로만 씁니다.', competency);
    else if (s.sources.some((id) => !row.facts.some((f) => f.source === id))) put('L03', `「${competency}」 줄에 적힌 근거 번호만 씁니다.`);

    // 맞는 판단이 없으면 판단 없이 한 일로 맺어도 됨(judgment 빈 글). 「행동만 있음」으로 막지 않음
    if (!said) {
      // 문장에는 판단이 있는데 칸만 비었으면 칸에 옮겨 적게 함(쓰기에서는 fixJudgment가 먼저 채움)
      if (flat(judgment) || FRONT.test(text) || TAIL.test(text)) put('L01', 'judgment에 적은 판단이 문장에 글자 그대로 있어야 합니다.', said);
    } else if (!text.includes(said)) put('L01', 'judgment에 적은 판단이 문장에 글자 그대로 있어야 합니다. 맞는 판단이 없으면 judgment를 빈 글로 두고 한 일로 맺습니다.', said);
    else {
      // 판단을 뺀 자리에 근거의 행동이 남아 있어야 함
      const evidence = new Set(s.evidence.flatMap((e) => stems(e.quote)));
      if (!stems(text.replace(said, ' ')).some((w) => evidence.has(w))) put('L02', '판단만 있고 근거의 행동이 없습니다.', said);
      const own = guide.get(competency);
      if (own && !speaksOf(said, own)) {
        const other = guides.find((g) => g.name !== competency && said.includes(g.name));
        put(other ? 'L03' : 'L01', other ? `판단은 「${other.name}」인데 역량은 「${competency}」입니다.` : `판단이 「${competency}」을 말하지 않습니다.`, said);
      }
      const ground = (row?.facts ?? []).filter((f) => s.sources.includes(f.source)).map((f) => `${f.context ?? ''} ${f.quote}`).join(' ') + s.evidence.map((e) => ` ${e.quote}`).join('') + sources.filter((x) => s.sources.includes(x.id)).map((x) => ` ${x.text}`).join('');
      for (const [act, inGround] of JUDGED_ACTS) {
        const m = act.exec(said);
        if (!m || inGround.test(flat(ground))) continue;
        // 마지막 쓰기에서는 막지 않고 담임에게 알림(L05와 같음). 담임이 읽는 글이라 쉬운 말로 씀
        if (last) put('L07', `「${m[0]}」은(는) 학생 답에 없는 행동일 수 있습니다. 답과 맞지 않으면 이 말을 빼 주세요.`, said, 'warn');
        else put('L07', `판단의 「${m[0]}」은(는) 근거에 없는 행동입니다. 이 말을 빼고, 맞는 판단이 없으면 judgment를 빈 글로 두고 한 일로 맺습니다.`, said);
      }
    }

    if (row?.strength === 'once') {
      if (strength === 'repeated') put('L04', '한 번 한 일입니다. strength를 once로 하고 그 장면에서 보인 만큼만 씁니다.');
      const lasting = LASTING.exec(text);
      if (lasting && !s.evidence.some((e) => flat(e.quote).includes(lasting[0]))) put('L04', '한 번 한 일을 늘 그런 사람처럼 말했습니다.', lasting[0]);
    }
  });
  // 세 문장이 이어서 같은 말로 끝나는지
  const ends = draft.sentences.map((s) => words(s.text).at(-1) ?? '');
  ends.forEach((w, i) => {
    if (i >= 2 && w && w === ends[i - 1] && w === ends[i - 2]) {
      out.push({ rule: 'L05', level: 'block', reason: `세 문장이 이어서 「${w}」으로 끝납니다. 이 문장은 판단을 앞에 두고 행동으로 맺습니다.`, basis: '운영 규칙(판단과 근거)', text: w, start: 0, end: w.length, sentence: i });
    }
  });
  // 「~하는 모습을 보임」이 한 글에 셋 넘게 나오는지. 금지어는 아니고 셋째부터 한 일로 맺게 함
  let shown = 0;
  draft.sentences.forEach((s, i) => {
    const found = flat(s.text).match(SHOWN_TAIL) ?? [];
    shown += found.length;
    if (found.length && shown > MAX_SHOWN && !out.some((f) => f.rule === 'L05' && f.sentence === i)) {
      const w = found[0]!;
      out.push({ rule: 'L05', level: last ? 'warn' : 'block', reason: `「~${w}」이(가) 한 글에 ${MAX_SHOWN}번을 넘습니다. 이 문장은 「~${w}」 없이 한 일로 맺습니다(~함, ~찾음, ~고침).`, basis: '운영 규칙(판단과 근거)', text: w, start: 0, end: w.length, sentence: i });
    }
  });
  return out;
}
