// 세특 문장의 뼈대: 장면마다 학생이 한 일(근거) → 그 일에서 드러난 역량 → 그 역량에 대한 교사의 판단.
// 종합의견(Homeroom-comments)의 「판단 + 근거 행동」 검사(src/verify/plan.ts checkLinks L01·L02·L04)를 과목 세특에 맞게 옮김.
// 역량 이름은 선생님이 정한 목록에서 오고 고정 표가 없으므로, 판단이 그 역량을 말하는지는 AI가 고르고 코드는 꼴만 본다.

/** 낱말의 앞 두 글자(조사와 어미가 달라도 같은 말로 봄). 숫자와 영문은 통째로 */
const stemsOf = (t: string): string[] => (t.match(/[가-힣]{2,}|[A-Za-z]+|\d+/g) ?? []).map((w) => (/[가-힣]/.test(w) ? w.slice(0, 2) : w.toLowerCase()));
const flat = (s: string): string => s.replace(/\s+/g, '');

/** 판단에서 뜻을 나르지 않는 말(이것만 남으면 빈말) */
const LIGHT_STEMS = new Set(['하는', '하며', '하여', '하고', '모습', '학생', '보임', '돋보', '드러', '있는', '있음', '태도', '능력', '역량', '바탕', '발휘']);

/** 판단의 알맹이 낱말(앞 두 글자). 「모습」, 「학생」처럼 어디에나 붙는 말은 뺌 */
export const judgmentStems = (judgment: string): string[] => [...new Set(stemsOf(judgment).filter((w) => !LIGHT_STEMS.has(w)))];

/**
 * 판단이 이 문장에 남아 있는가. 글자 그대로 있거나, 알맹이 낱말이 거의 다(셋 중 둘, 넷 이상이면 넷 중 셋) 있으면 남은 것으로 봄.
 * 다시 읽고 고치는 단계가 조사나 어순을 조금 바꾸어도 판단이 살아 있으면 지키게 함.
 * 다만 판단의 끝말(「~하는 모습」의 「모습」, 「~하는 탐구력」의 「탐구력」)은 꼭 있어야 함.
 * 끝말이 빠지면 판단의 낱말이 남아 있어도 「~을 바로잡음」처럼 한 일로 맺어 교사의 평가로 읽히지 않음.
 */
export function judgmentKept(text: string, judgment: string): boolean {
  const j = judgment.trim();
  if (!j) return false;
  if (flat(text).includes(flat(j))) return true;
  const want = judgmentStems(j);
  if (!want.length) return false;
  const have = new Set(stemsOf(text));
  const head = stemsOf(j).at(-1);
  if (head && !have.has(head)) return false;
  const hit = want.filter((w) => have.has(w)).length;
  return hit >= Math.max(1, Math.ceil(want.length * (want.length >= 4 ? 0.75 : 0.66)));
}

/** 한 장면에서 한 번 본 것에는 쓰지 않는 늘 그렇다는 말(종합의견 L04와 같은 뜻) */
const LASTING_RE = /(?<![가-힣])(?:늘|항상|언제나|매번|꾸준히|한결같이|일관되게|평소)(?![가-힣])/;
/** 근거 없이 크게 올린 말 */
const SUPERLATIVE_RE = /탁월|최고|최상|완벽|남다른|독보적|천재|비범|매우\s*뛰어|가장\s*뛰어|누구보다/;
/** 누구에게나 붙일 수 있는 빈 판단(「뛰어난 탐구력」, 「적극적인 태도」) */
const GENERIC_RE = /^(?:(?:뛰어난|우수한|훌륭한|적극적인|성실한|높은|좋은|깊은|풍부한|남다른|돋보이는|두드러진)\s*)+[가-힣]+(?:력|성|감|심|태도|자세|능력|역량)(?:을|를|이|가)?$/;
/** 판단은 이만큼은 되어야 이 학생만의 모습을 말할 수 있음(공백 뺀 글자) */
const MIN_JUDGMENT_CHARS = 8;

/** 판단 구절 하나의 꼴. 문제 없으면 빈 목록 */
export function judgmentShapeProblems(judgment: string): string[] {
  const j = judgment.trim();
  if (!j) return ['교사의 판단이 비어 있음'];
  const p: string[] = [];
  if ([...flat(j)].length < MIN_JUDGMENT_CHARS || GENERIC_RE.test(j)) p.push(`판단 「${j}」이 누구에게나 붙일 수 있는 말임. 이 장면에서 이 학생이 보인 모습을 담을 것`);
  const lasting = LASTING_RE.exec(j);
  if (lasting) p.push(`판단 「${j}」에 「${lasting[0]}」이 있음. 한 장면에서 한 번 본 것이므로 늘 그렇다는 말을 쓰지 않을 것`);
  const sup = SUPERLATIVE_RE.exec(j);
  if (sup) p.push(`판단 「${j}」의 「${sup[0]}」은 근거보다 큼. 이 장면에서 본 만큼만 쓸 것`);
  return p;
}

/** 판단을 뺀 나머지에 근거(한 일)가 남는가. 판단만 있는 문장은 빈 평가임(종합의견 L02) */
const MIN_EVIDENCE_CHARS = 15;
export function evidenceBeyond(text: string, judgment: string): boolean {
  const t = flat(text);
  const j = flat(judgment);
  const rest = t.includes(j) ? t.replace(j, '') : t;
  return [...rest].length >= MIN_EVIDENCE_CHARS + (t.includes(j) ? 0 : [...j].length);
}

export interface JudgedUnit {
  /** 글감의 장면 번호(1부터). 장면 순서는 역량 순서를 따름 */
  scene: number;
  text: string;
  judgment: string;
}

/**
 * 장면마다 쓴 글이 「근거 → 역량 → 판단」인가(종합의견 checkLinks의 L01·L02와 같은 뜻).
 * - 장면마다 판단이 하나는 있고 그 판단이 그 장면의 문장에 들어 있음
 * - 판단 말고도 한 일이 남음
 * - 장면 차례(역량 순서)를 지킴
 */
export function linkProblems(units: readonly JudgedUnit[], sceneCount: number): string[] {
  const p: string[] = [];
  const last = Math.max(0, ...units.map((u) => u.scene));
  for (let n = 1; n <= sceneCount; n++) {
    const mine = units.filter((u) => u.scene === n);
    if (!mine.length) {
      // 뒤 장면은 분량이 남을 때만 쓰므로, 빠뜨려도 되는 것은 맨 뒤쪽뿐
      if (n === 1 || n < last) p.push(`장면 ${n}을 쓰지 않음. 분량이 모자라면 뒤 장면부터 빼고 앞 장면은 남길 것`);
      continue;
    }
    const judged = mine.filter((u) => u.judgment.trim());
    if (!judged.length) {
      p.push(`장면 ${n}: 교사의 판단이 없음. 한 일에서 드러난 역량을 판단으로 쓸 것`);
      continue;
    }
    for (const u of judged) {
      p.push(...judgmentShapeProblems(u.judgment).map((m) => `장면 ${n}: ${m}`));
      if (!judgmentKept(u.text, u.judgment)) p.push(`장면 ${n}: 판단 「${u.judgment.trim()}」이 문장에 없음. judgment에는 문장 속 판단 구절을 그대로 옮길 것`);
      else if (!evidenceBeyond(u.text, u.judgment)) p.push(`장면 ${n}: 판단만 있고 무엇을 했는지가 없음. 그 판단의 근거가 된 한 일을 함께 쓸 것`);
    }
  }
  const seq = units.map((u) => u.scene);
  if (seq.some((s, i) => i > 0 && s < seq[i - 1]!)) p.push('장면 차례가 바뀜. 역량 순서대로 장면 1부터 차례로 쓸 것');
  const extra = [...new Set(seq.filter((s) => s < 1 || s > sceneCount))];
  if (extra.length) p.push(`없는 장면 번호 ${extra.join(', ')}`);
  return p;
}

/** 판단의 알맹이 낱말 가운데 이만큼 넘게 한 일에서 그대로 왔으면 판단이 아니라 한 일을 되풀이한 것 */
const REPEAT_SHARE = 0.6;
const REPEAT_MIN = 3;
/**
 * 판단이 한 일을 다시 말하는가(「15를 보고 홀수 줄 선택을 바로잡는 모습」). 판단은 한 일을 한 단계 위에서 묶어
 * 그 일이 보여 주는 역량의 성질을 말해야 함(「반례 하나로 자기 규칙을 되짚어 고치는 모습」). 종합의견 작성지침 1-8과 같은 뜻
 */
export function repeatsAction(judgment: string, facts: readonly string[]): boolean {
  const own = judgmentStems(judgment);
  const seen = new Set(facts.flatMap(stemsOf));
  const same = own.filter((w) => seen.has(w)).length;
  return same >= REPEAT_MIN && same / Math.max(1, own.length) > REPEAT_SHARE;
}

/** 한 글에 「모습」 허용 상한(268b #4: 3~6번 반복되던 공통 틀 방지) */
export const MAX_MOSEUP_COUNT = 2;
/** 「~모습을 보임/돋보임/드러남/드러냄/나타남/엿보임/보여 줌」 공통 틀 */
export const MOSEUP_FRAME_RE = /모습(?:을|이)\s*(?:보임|돋보임|드러남|드러냄|나타남|엿보임|보여\s*줌|보여줌)\.?$/;
/**
 * 작업군51 B2: 「~하는 모습을 보임」 같은 틀이 한 글에 MAX_MOSEUP_COUNT(2)번을 넘으면 다시 쓰게 할 사유.
 * 쓰는 지시의 목표는 0~1번이고, 검사는 2번까지 받아 재시도를 덜 부름. 금지어로 만들지는 않음
 */
export function moseupFrameOverflow(texts: readonly string[]): string | null {
  const framed = moseupFramedNos(texts);
  if (framed.length <= MAX_MOSEUP_COUNT) return null;
  return `${framed.join(', ')}번 문장이 모두 「~하는 모습(을/이) 보임」 꼴로 끝남(한 글에 ${MAX_MOSEUP_COUNT}번까지). 한 번만 남기고 나머지는 한 일 자체로 끝낼 것(~함, ~찾음, ~고침). 「돋보임」, 「꼼꼼함이 드러남」처럼 더 큰 평가 말로 바꾸지 않음`;
}
/** 「~모습(을/이) 보임」 틀로 끝나는 문장 번호(1부터). 모든 경로가 MOSEUP_FRAME_RE 하나로 셈 */
export function moseupFramedNos(texts: readonly string[]): number[] {
  return texts.flatMap((t, i) => (MOSEUP_FRAME_RE.test(t.trim()) ? [i + 1] : []));
}
/** 한 글에 「~점/강점 + 판단어」 맺음 틀 허용 상한(271b #1, 265g: 271a 검토대로 1번을 쓰기·글감·품질 검사·말투 지시의 단일 기준으로) */
export const MAX_JEOM_COUNT = 1;

/** 평가만 하는 서술어(한 글 어디서든 두 번 쓰면 돌려 쓰기; 「지님」「보임」처럼 한 일과 잇는 말은 제외) */
const EVAL_ONLY_VERBS = ['뚜렷함', '돋보임', '엿보임', '분명함', '두드러짐', '눈에\\s?띔', '인상적임'] as const;
/** 「~점/강점 + 판단어」 틀에서 쓰는 서술어(평가만 하는 서술어 + 드러남·드러냄·보임·나타남·지님·있음) */
const JEOM_FRAME_VERBS = [...EVAL_ONLY_VERBS.filter((v) => v !== '인상적임'), '드러남', '드러냄', '보임', '나타남', '지님', '있음'] as const;
/** 「판단 명사 + 판단 서술어」 짝 전체 판단 서술어 */
const JUDGMENT_PAIR_VERBS = [...new Set([...JEOM_FRAME_VERBS, '인상적임', '보여\\s*줌', '갖춤', '택함', '익힘', '기름', '키움', '이어\\s*감'])] as const;

/** judgmentEnding이 끝말을 뽑을 때 쓰는 기본 판단 명사 */
const JUDGMENT_CORE_NOUNS = ['모습', '태도', '자세', '면모', '역량', '[가-힣]{1,6}력'] as const;
/** 「판단 명사 + 판단 서술어」 짝·글감 끝 명사 검사 전체 판단 명사 */
const JUDGMENT_PAIR_NOUNS = ['눈', '감각', '힘', '방식', '끈기', '강점', '점', ...JUDGMENT_CORE_NOUNS, '꼼꼼함', '유연함', '세심함', '신중함', '성실함'] as const;

/** 「~점이 뚜렷함/돋보임/엿보임/분명함」「~강점을 지님」 공통 판단 틀 */
export const JEOM_FRAME_RE = new RegExp(`(?:점|강점)(?:이|을|에|도)?\\s*(?:${JEOM_FRAME_VERBS.join('|')})\\.?$`);

/** 265g(271a #6): 평가만 하는 맺음말. 한 글 어디서든 두 번 쓰면 돌려 쓰기(「지님」, 「보임」처럼 한 일과 잇는 말은 넣지 않음) */
const EVAL_WORD_RE = new RegExp(`(${EVAL_ONLY_VERBS.join('|')})\\.?$`);

/**
 * 273b: 한 글·반 전체에서 특정 「판단 명사 + 판단 서술어」 짝이나 같은 판단 명사가 되풀이되며
 * 공통 틀이 옮겨 가는 현상(269 「점이 뚜렷함」 → 272 「눈을 지님」)을 잡는 단일 패턴.
 * 「점·강점」은 JEOM_FRAME_RE, 「모습」은 MAX_MOSEUP_COUNT(2)가 따로 다루고 허용 상한은 MAX_JEOM_COUNT(1)를 공유함.
 */
const JUDGMENT_PAIR_RE = new RegExp(`(?:^|[^가-힣])(${JUDGMENT_PAIR_NOUNS.join('|')})(?:이|가|을|를|에|의|로|으로|도|만)?\\s*(${JUDGMENT_PAIR_VERBS.join('|')})\\.?$`);
/** 글감 단계 판단 구절의 끝 명사(「~하는 감각」, 「~하는 눈」, 「~하는 점」 등) */
const JUDGMENT_END_NOUN_RE = new RegExp(`(?:^|[^가-힣])(${JUDGMENT_PAIR_NOUNS.join('|')})$`);

/** 280e: 한 학생의 판단 가운데 「~하는 + 명사」로 맺는 것의 상한(나머지는 동사로 맺어 「~을 보임」 끝맺음이 문장마다 되풀이되지 않게) */
export const MAX_NOUN_JUDGMENTS = 1;

const jong = (ch: string): number => {
  const c = ch.codePointAt(0) ?? 0;
  return c >= 0xac00 && c <= 0xd7a3 ? (c - 0xac00) % 28 : -1;
};
/** 꾸미는 꼴로 끝난 어절(「~하는」, 「~한」, 「~할」, 「~던」). 「을」, 「를」, 「은」 같은 조사 하나로 된 끝은 뺌 */
const adnominal = (w: string): boolean => {
  const last = w.at(-1) ?? '';
  if (/[는던]$/.test(w)) return true;
  if (w.length < 2 || /[을를은]$/.test(w)) return false;
  return jong(last) === 4 || jong(last) === 8;
};

/**
 * 280e: 판단 구절이 「~하는 + 명사」(성질 이름)로 끝나는가. 「되짚어 고침」처럼 끝 어절이 ㅁ 받침 명사형이고
 * 바로 앞 어절이 꾸미는 꼴이 아니면 동사로 맺은 판단으로 봄(「~하는 유연함」은 앞 어절이 꾸미는 꼴이라 명사)
 */
export function nounJudgment(judgment: string): boolean {
  const words = judgment.trim().replace(/[.,]+$/, '').split(/\s+/).filter(Boolean);
  if (!words.length) return false;
  const last = words.at(-1)!;
  if (jong(last.at(-1) ?? '') !== 16) return true;
  return words.length >= 2 && adnominal(words.at(-2)!);
}

/** 273b3: 글감 단계 장면 판단들의 끝 명사(모습 제외)가 MAX_JEOM_COUNT를 넘어 겹치는지 검사함 */
export function repeatedJudgmentEndNouns(judgments: readonly string[]): { noun: string; nos: number[] }[] {
  const byNoun = new Map<string, number[]>();
  judgments.forEach((raw, i) => {
    const j = raw.trim();
    if (!j) return;
    const noun = JUDGMENT_END_NOUN_RE.exec(j)?.[1];
    if (!noun || noun === '모습') return;
    byNoun.set(noun, [...(byNoun.get(noun) ?? []), i + 1]);
  });
  return [...byNoun.entries()]
    .filter(([, nos]) => nos.length > MAX_JEOM_COUNT)
    .map(([noun, nos]) => ({ noun, nos }));
}

export interface JudgmentEndingPair {
  noun: string;
  verb: string;
  label: string;
  /** 화면에 그대로 보여 줄 자연스러운 맺음 구절(예: 「눈을 지님」) */
  display: string;
}

/** 문장 끝의 「판단 명사 + 판단 서술어」 짝을 뽑음. 해당 없으면 null */
export function judgmentEndingPair(text: string): JudgmentEndingPair | null {
  const m = JUDGMENT_PAIR_RE.exec(text.trim());
  if (!m) return null;
  const noun = m[1]!;
  const verb = m[2]!.replace(/\s+/g, '');
  const display = m[0].replace(/^[^가-힣]+/, '').replace(/\.$/, '').trim();
  return { noun, verb, label: `${noun} + ${verb}`, display };
}

export interface JudgmentPairRepeatMatch {
  sentenceNo: number;
  kind: 'pair' | 'noun';
  key: string;
  nos: number[];
  reason: string;
}

/**
 * 273b: 한 글 안에서 같은 「판단 명사 + 판단 서술어」 짝 또는 같은 판단 명사가 MAX_JEOM_COUNT(1)를 넘어
 * 되풀이되는지 검사함(「점·강점」은 JEOM_FRAME_RE, 「모습」은 MAX_MOSEUP_COUNT에 맡겨 중복 지적을 피함).
 */
export function repeatedJudgmentNounMatches(sentences: readonly string[]): JudgmentPairRepeatMatch[] {
  const byPair = new Map<string, number[]>();
  const byNoun = new Map<string, number[]>();
  sentences.forEach((t, i) => {
    const s = t.trim();
    if (JEOM_FRAME_RE.test(s) || MOSEUP_FRAME_RE.test(s)) return;
    const pair = judgmentEndingPair(s);
    if (!pair || pair.noun === '모습' || pair.noun === '점' || pair.noun === '강점') return;
    byPair.set(pair.label, [...(byPair.get(pair.label) ?? []), i + 1]);
    byNoun.set(pair.noun, [...(byNoun.get(pair.noun) ?? []), i + 1]);
  });
  const out: JudgmentPairRepeatMatch[] = [];
  const reportedNouns = new Set<string>();
  for (const [label, nos] of byPair) {
    if (nos.length <= MAX_JEOM_COUNT) continue;
    const noun = label.split(' + ')[0]!;
    reportedNouns.add(noun);
    out.push({
      sentenceNo: nos[nos.length - 1]!,
      kind: 'pair',
      key: label,
      nos,
      reason: `${nos.join(', ')}번 문장이 모두 「${label}」 맺음 틀을 반복함(${MAX_JEOM_COUNT}번까지). 한 일에서 나온 다른 말로 맺거나 문장 짜임을 바꿀 것`,
    });
  }
  for (const [noun, nos] of byNoun) {
    if (nos.length <= MAX_JEOM_COUNT || reportedNouns.has(noun)) continue;
    out.push({
      sentenceNo: nos[nos.length - 1]!,
      kind: 'noun',
      key: noun,
      nos,
      reason: `${nos.join(', ')}번 문장이 모두 판단 명사 「${noun}」으로 맺음(${MAX_JEOM_COUNT}번까지). 서술어만 바꾸지 말고 그 문장의 한 일에 맞는 말로 맺을 것`,
    });
  }
  return out;
}

/** 반 전체(같은 과목 여러 학생)에서 같은 「명사+서술어」 맺음이 이 비율 이상이면 경고 */
export const CLASS_PAIR_SHARE = 0.3;
/** 반 전체 맺음 쏠림 경고를 시작하는 최소 초안 수(소규모 반의 경고 남발 방지) */
export const CLASS_PAIR_MIN_DOCS = 6;
/** 소규모 반과 일반 반을 나누는 초안 수 경계 */
export const CLASS_PAIR_SMALL_MAX_DOCS = 10;
/** 소규모 반(CLASS_PAIR_MIN_DOCS~CLASS_PAIR_SMALL_MAX_DOCS명) 최소 쏠림 학생 수 */
export const CLASS_PAIR_SMALL_MIN_HITS = 4;
/** 일반 반(CLASS_PAIR_SMALL_MAX_DOCS명 초과) 최소 쏠림 학생 수 */
export const CLASS_PAIR_LARGE_MIN_HITS = 5;

/** 반 인원에 맞춘 「명사+서술어」 맺음 최소 학생 수(단일 기준) */
export function classPairMinDocs(total: number, share = CLASS_PAIR_SHARE): number {
  if (total < CLASS_PAIR_MIN_DOCS) return Infinity;
  const base = total <= CLASS_PAIR_SMALL_MAX_DOCS ? CLASS_PAIR_SMALL_MIN_HITS : CLASS_PAIR_LARGE_MIN_HITS;
  return Math.max(base, Math.ceil(total * share));
}

export interface ClassJudgmentPairRepeat {
  level: 'warn';
  pair: string;
  noun: string;
  verb: string;
  display: string;
  count: number;
  total: number;
  ratio: number;
  ids: string[];
  reason: string;
}

/**
 * 273b·273b2: 반 전체(같은 과목 여러 학생 초안)에서 같은 「판단 명사 + 판단 서술어」 맺음이
 * 반 인원 기준(classPairMinDocs) 이상 쓰이면 공통 틀 쏠림으로 경고함.
 */
export function findClassJudgmentPairRepeats(
  docs: readonly { id: string; text: string }[],
  opts?: { /** 시험 전용: 지정하면 classPairMinDocs 대신 이 최소 인원 기준을 씀 */ minDocs?: number; share?: number },
): ClassJudgmentPairRepeat[] {
  const share = opts?.share ?? CLASS_PAIR_SHARE;
  const nonEmpty = docs.filter((d) => d.text.trim());
  const total = nonEmpty.length;
  const need = opts?.minDocs !== undefined ? Math.max(opts.minDocs, Math.ceil(total * share)) : classPairMinDocs(total, share);
  if (!Number.isFinite(need) || total < need) return [];
  const where = new Map<string, { noun: string; verb: string; display: string; ids: Set<string> }>();
  for (const doc of nonEmpty) {
    const sents = doc.text.split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter(Boolean);
    for (const s of sents) {
      const pair = judgmentEndingPair(s);
      if (!pair) continue;
      const hit = where.get(pair.label) ?? { noun: pair.noun, verb: pair.verb, display: pair.display, ids: new Set<string>() };
      hit.ids.add(doc.id);
      where.set(pair.label, hit);
    }
  }
  return [...where.entries()]
    .filter(([, hit]) => hit.ids.size >= need)
    .map(([pair, hit]) => {
      const count = hit.ids.size;
      const ratio = count / total;
      return {
        level: 'warn' as const,
        pair,
        noun: hit.noun,
        verb: hit.verb,
        display: hit.display,
        count,
        total,
        ratio,
        ids: [...hit.ids],
        reason: `반에서 여러 학생 글이 같은 맺음(「${hit.display}」)으로 끝납니다(${total}명 중 ${count}명). 이 학생 글에 맞게 바꿔 보세요.`,
      };
    })
    .sort((a, b) => b.count - a.count || a.pair.localeCompare(b.pair));
}

/** 판단을 맺는 끝말(「~하는 모습을 보임」의 「보임」). 판단이 없는 문장은 빈 문자열 */
const JUDGMENT_END_RE = new RegExp(`(?:${JUDGMENT_CORE_NOUNS.join('|')})(?:을|를|이|가)?\\s*([가-힣]+(?:\\s[가-힣]+)?)\\.?$`);
export function judgmentEnding(text: string): string {
  const m = JUDGMENT_END_RE.exec(text.trim());
  return m ? m[1]!.replace(/\s+/g, ' ') : '';
}

export interface RepeatedEndingOptions {
  /** 273b3: true를 돌려주는 판단 명사/짝 반복은 fix 대신 deferred(note)로 내림(글감 판단 그대로 쓴 경우) */
  deferNounRepeat?: (nos: readonly number[], match: JudgmentPairRepeatMatch) => boolean;
}

/**
 * 판단을 맺은 문장이 잇달아 같은 끝말로 끝나거나, 한 글에 「모습」이 3번 이상 나오거나,
 * 「~모습(을/이) 보임·돋보임·드러남·나타남」 틀이 세 문장 이상 되풀이되거나(작업군51: 2번까지 받음),
 * 「~점/강점 + 판단어」 틀이 2번 이상 되풀이되거나,
 * 같은 「판단 명사 + 서술어」 짝이나 판단 명사가 2번 이상 나오거나(「눈」, 「감각」 등),
 * 그 밖의 문장이 같은 평가 맺음말(뚜렷함·돋보임 등)을 두 번 씀. 문제 없으면 빈 목록
 */
export function repeatedEndingProblems(
  texts: readonly string[],
  opts?: RepeatedEndingOptions,
  deferredOut?: string[],
): string[] {
  const p: string[] = [];
  const ends = texts.map(judgmentEnding);
  const consecutive = new Set<number>();
  // 작업군51 B2: 「~모습을 보임」 틀끼리 이어진 것은 아래 moseupFrameOverflow(2번까지)가 맡으므로 여기서 짚지 않음
  const framedSet = new Set(moseupFramedNos(texts).map((n) => n - 1));
  for (let i = 1; i < ends.length; i++) {
    if (framedSet.has(i) && framedSet.has(i - 1)) continue;
    if (ends[i] && ends[i] === ends[i - 1]) consecutive.add(i);
    if (ends[i] && ends[i] === ends[i - 1]) p.push(`${i}번과 ${i + 1}번 문장이 모두 「${ends[i]}」으로 끝남. 뒤 문장은 끝말만 바꾸지 말고 문장 짜임을 달리할 것(판단을 「~하는 학생으로,」나 「~을 바탕으로」처럼 문장 앞에 세우지 않음)`);
  }
  const moseupCount = texts.join(' ').match(/모습/g)?.length ?? 0;
  if (moseupCount > MAX_MOSEUP_COUNT) {
    p.push(`한 글에 「모습」이 ${moseupCount}번 나옴(${MAX_MOSEUP_COUNT}번까지). 판단 어휘를 돌려 쓰지 말고 한 일의 끝맺음과 문장 짜임을 다양하게 바꿀 것`);
  }
  // 작업군51 B2: 「~모습을 보임」 틀은 모든 경로가 같은 기준(2번까지 받고 3번째부터 짚음)
  const frameOverflow = moseupFrameOverflow(texts);
  if (frameOverflow) p.push(frameOverflow);
  const jeomFramed = texts.flatMap((t, i) => (JEOM_FRAME_RE.test(t.trim()) ? [i + 1] : []));
  if (jeomFramed.length > MAX_JEOM_COUNT) {
    p.push(`${jeomFramed.join(', ')}번 문장이 모두 「~점/강점 + 판단어」 틀을 씀(${MAX_JEOM_COUNT}번까지). 끝말만 바꾸지 말고 한 일로 맺거나 문장 짜임을 다르게 쓸 것`);
  }
  const nounRepeats = repeatedJudgmentNounMatches(texts);
  const nounCovered = new Set<number>();
  for (const r of nounRepeats) {
    for (const no of r.nos) nounCovered.add(no - 1);
    // 잇달아 같은 끝말로 이미 짚은 같은 짝은 두 번 짚지 않음
    if (r.kind === 'pair' && r.nos.length === 2 && r.nos[1] === r.nos[0]! + 1 && consecutive.has(r.nos[1]! - 1)) continue;
    if (opts?.deferNounRepeat?.(r.nos, r)) {
      deferredOut?.push(r.reason);
      continue;
    }
    p.push(r.reason);
  }
  // 위 틀로 이미 센 문장과, 잇달아 같은 끝말로 이미 짚은 짝은 다시 짚지 않음(한 문장을 두 번 짚지 않게)
  const byWord = new Map<string, number[]>();
  texts.forEach((t, i) => {
    const s = t.trim();
    if (JEOM_FRAME_RE.test(s) || MOSEUP_FRAME_RE.test(s) || nounCovered.has(i)) return;
    const w = EVAL_WORD_RE.exec(s)?.[1]?.replace(/\s/g, '');
    if (w) byWord.set(w, [...(byWord.get(w) ?? []), i]);
  });
  for (const [w, at] of byWord) {
    if (at.length < 2 || (at.length === 2 && at[1] === at[0]! + 1 && consecutive.has(at[1]!))) continue;
    p.push(`${at.map((i) => i + 1).join(', ')}번 문장이 모두 「${w}」으로 맺음. 한 글에서 같은 평가 맺음은 한 번만 쓰고, 그 문장의 한 일에 맞는 서술어로 바꿀 것`);
  }
  return p;
}
