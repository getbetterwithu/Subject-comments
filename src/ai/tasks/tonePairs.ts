// 말투 10문제 만들기(접수19): 한 문제에 한 가지만 다른 두 문장을 한 번의 호출로 10쌍.
// - 어느 축을 몇 번 묻고 A·B 어느 자리에 놓을지는 코드가 정함(AI는 자리를 모름).
// - 받은 쌍은 축마다 「정말 그 한 가지만 다른가」를 코드로 검사하고, 끝내 안 맞는 문제만 미리 써 둔 쌍으로 바꿈.
//   그래서 선생님은 늘 10문제를 다 받고, 다시 부르는 횟수는 한 번을 넘지 않음.

import { plainWords } from '../../rules/bannedWords';
import { countModifiers, endingClass, namesTrait, sentenceLength } from '../../rules/toneMatch';
import { checkQuality } from '../../rules/qualityRules';
import {
  type Question, type SchoolInfo, type SoftProblems, type TaskDef, type WritingMode, cleanList, clubBodyProblems, curriculumScope, int, modeName, modeTerms, normalize, obj, str,
} from './common';
import {
  countConnectorChain, countSentences, endsNegated, lastWord, multisetSimilarity, orderInversions, sentenceStructureProblems, stemWords,
} from './sentencePair';
import { TONE_AXES, type ToneAxisId, type TonePair, encodeAxis } from './tone';

export const TONE_PAIR_COUNT = 10;

/**
 * 축마다 묻는 횟수. 초안 모양을 크게 바꾸는 넷(순서·잇기·끝맺음·역량)은 다른 소재로 두 번 물어 우연히 고른 것을 가려내고,
 * 낱말과 꾸미는 말은 한 번만 물어 가볍게 따름.
 */
export const AXIS_COUNTS: Record<ToneAxisId, number> = { opening: 2, join: 2, ending: 2, focus: 2, wording: 1, modifier: 1 };

const AXIS_IDS = Object.keys(AXIS_COUNTS) as ToneAxisId[];

/** 한 자리: 축, 그리고 a 자리에 놓을 쪽(0: 첫째 쪽, 1: 둘째 쪽) */
export interface ToneSlot { no: number; axis: ToneAxisId; aSide: 0 | 1 }

/** 씨앗이 같으면 늘 같은 차례(mulberry32) */
function rng(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(xs: readonly T[], rand: () => number): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * 10문제의 차례. 앞 다섯과 뒤 다섯에 같은 차례로 놓아 같은 축 사이가 늘 다섯 문제 떨어짐.
 * 두 번 묻는 축은 A·B 자리를 한 번씩 바꿔 「늘 왼쪽을 고르는」 버릇이 취향으로 잡히지 않게 함.
 */
export function planTonePairs(seed = 1): ToneSlot[] {
  const rand = rng(seed);
  const head = shuffle(AXIS_IDS.filter((a) => AXIS_COUNTS[a] === 2), rand);
  const [once1, once2] = shuffle(AXIS_IDS.filter((a) => AXIS_COUNTS[a] === 1), rand) as [ToneAxisId, ToneAxisId];
  const flip = new Map<ToneAxisId, 0 | 1>(head.map((a) => [a, rand() < 0.5 ? 0 : 1]));
  flip.set(once1, rand() < 0.5 ? 0 : 1);
  flip.set(once2, flip.get(once1) ? 0 : 1);
  return [...head, once1, ...head, once2].map((axis, i) => {
    const f = flip.get(axis)!;
    return { no: i + 1, axis, aSide: i >= 5 && AXIS_COUNTS[axis] === 2 ? (f ? 0 : 1) : f };
  });
}

export interface TonePairsInput {
  mode: WritingMode;
  subjectName: string;
  /** 학교급·학년(모르면 없음). 소재를 지어낼 때 이 학교급·학년 교육과정 안에서만 고르게 함 */
  school?: SchoolInfo;
  questions?: Question[];
  /** 학생 응답에서 뽑은 소재(이름을 가린 글). 없거나 모자라면 과목의 일반 소재로 씀 */
  materials?: string[];
  /** 문제 차례를 섞는 씨앗. 같은 씨앗이면 같은 차례 */
  seed?: number;
}

/** first·second는 축의 첫째·둘째 쪽. 선생님에게 보일 A·B 자리는 코드가 나중에 정함 */
export interface TonePairDraft { no: number; topic: string; first: string; second: string }
export interface TonePairsOutput { pairs: TonePairDraft[] }

export const tonePairsSchema = obj({
  pairs: { type: 'array', minItems: TONE_PAIR_COUNT, maxItems: TONE_PAIR_COUNT, items: obj({ no: int, topic: str, first: str, second: str }) },
});

const MAX_MATERIALS = 16;
const MAX_MATERIAL_CHARS = 120;

const materialsOf = (input: TonePairsInput): string[] =>
  cleanList(input.materials)
    .map((m) => Array.from(normalize(m)).slice(0, MAX_MATERIAL_CHARS).join(''))
    .filter((m) => Array.from(m).length >= 8)
    .slice(0, MAX_MATERIALS);

/** 축마다 무엇만 다르게 쓸지 */
const AXIS_GUIDE: Record<ToneAxisId, string> = {
  opening: `「한 일」 덩어리와 「알아낸 내용」 덩어리의 자리만 바꾼다. 낱말, 조사, 마지막 서술어는 같게 둔다. 문장 하나씩.
  first(한 일 먼저): 두 지역의 기온 그래프를 나란히 놓고 비교하여 바다에 가까울수록 일교차가 작다는 점을 설명함.
  second(알아낸 내용 먼저): 바다에 가까울수록 일교차가 작다는 점을 두 지역의 기온 그래프를 나란히 놓고 비교하여 설명함.`,
  join: `이어지는 두 가지 일을 한 문장으로 잇느냐, 마침표로 나누어 두 문장으로 쓰느냐만 다르다. 낱말은 같게 두고 이음 자리의 어미만 바꾼다. 나눈 두 문장은 각각 홀로 읽어도 말이 되어야 한다.
  first(한 문장): 설문 결과를 연령대별로 나누어 막대그래프로 그리고, 연령대가 높을수록 한쪽 응답이 늘어나는 경향을 찾아 설명함.
  second(두 문장): 설문 결과를 연령대별로 나누어 막대그래프로 그림. 연령대가 높을수록 한쪽 응답이 늘어나는 경향을 찾아 설명함.`,
  ending: `교사의 판단(그 일에서 드러난 모습)을 어디에 두느냐만 다르다. first는 판단을 문장 앞에 두고 한 일로 맺고, second는 한 일을 먼저 쓰고 판단으로 맺는다. 한 일과 판단의 낱말은 같게 둔다. 문장 하나씩.
  first(판단 먼저, 한 일로 맺기): 근거를 끝까지 따지는 학생으로, 실험 조건을 하나씩 바꾸어 결과를 비교하고 차이가 생긴 이유를 설명함.
  second(한 일 뒤에 판단으로 맺기): 실험 조건을 하나씩 바꾸어 결과를 비교하고 차이가 생긴 이유를 설명하며 근거를 끝까지 따지는 모습이 돋보임.
  first의 판단은 「~하는 학생으로,」로 쓰고, second의 맺는 말은 「~하는 모습이 돋보임」, 「~하는 점이 드러남」, 「~하는 모습이 두드러짐」 가운데 어울리는 것으로 하고, 이 축의 두 문제에서 서로 다르게 쓴다. 「~하는 모습을 보임」은 쓰지 않는다.`,
  focus: `두 문장 모두 한 일 뒤에 그 일에서 드러난 역량을 판단으로 쓴다. 그 역량을 어떤 모습이었는지로 풀어 쓰느냐, 역량의 이름으로 밝히느냐만 다르다. 앞부분은 같게 두고 두 문장 모두 같은 서술어(「보임」, 「발휘함」)로 끝낸다. 문장 하나씩.
  first(모습으로 풀어 쓰기): 통계 자료의 출처와 조사 시기를 확인하여 믿을 만한 자료를 가려내며 근거를 따져 고르는 모습을 보임.
  second(역량 이름으로): 통계 자료의 출처와 조사 시기를 확인하여 믿을 만한 자료를 가려내며 근거를 따져 고르는 판단력을 보임.`,
  wording: `낱말의 결만 다르다. 순서, 짜임, 뜻은 같게 둔다. 교과 개념 이름은 두 문장에서 같게 쓴다. 문장 하나씩.
  first(쉬운 우리말): 잎을 빛이 드는 곳과 그늘진 곳에 나누어 두고 색이 달라지는 모습을 날마다 살펴서 적음.
  second(간결한 한자어): 잎을 광량이 다른 두 조건에 배치하고 색이 변화하는 과정을 매일 관찰하여 기록함.`,
  modifier: `어떻게 했는지 꾸미는 말(차근차근, 꼼꼼히, 구체적으로 등)이 있느냐 없느냐만 다르다. second는 first에 꾸미는 말 두 개만 더한 문장이다. 문장 하나씩.
  first(담백하게): 긴 글을 문단별로 나누어 핵심 문장을 찾고 전체 내용을 한 장의 표로 정리함.
  second(꾸미는 말을 넣어): 긴 글을 문단별로 차근차근 나누어 핵심 문장을 꼼꼼히 찾고 전체 내용을 한 장의 표로 정리함.`,
};

/**
 * 월드컵 문장용 어림 검사 가운데 여기서는 맞지 않는 것.
 * - 소재 수: 「두 조건」「과정」까지 소재로 셈. 두 문장의 소재가 같은지는 낱말 비율이 따로 봄
 * - 수식절 길이: 순서를 바꾸는 문제는 「~다는 점을」 앞이 길어질 수밖에 없음(겹친 수식은 그대로 봄)
 * - 1인칭: 「불 때 나는 소리」의 「나는」
 */
const falseAlarm = (axis: ToneAxisId, sentence: string, problem: string): boolean =>
  problem.includes('핵심 소재 과다') || (axis === 'opening' && problem.includes('수식절 길이 초과')) ||
  (problem.includes('first-person-self') && !/(?:^|\s)(?:저는|제가|내가|나는(?!\s+(?:소리|냄새|열|빛|차이)))(?=\s)/.test(sentence));

/** 명사형 어미(함·됨·임·음…)로 끝나는가: 마지막 글자의 받침이 ㅁ */
function nominalEnd(s: string): boolean {
  const last = Array.from(s.trim().replace(/[\s.]+$/, '')).pop() ?? '';
  return /[가-힣]/.test(last) && (last.charCodeAt(0) - 0xac00) % 28 === 16;
}

const numbersOf = (s: string): string => (s.match(/\d+(?:\.\d+)?/g) ?? []).sort().join('|');

/** 두 문장에서 같아야 하는 낱말의 비율(어순은 따로 봄) */
const MIN_SHARED: Record<ToneAxisId, number> = { opening: 0.8, join: 0.8, ending: 0.75, focus: 0.6, wording: 0.15, modifier: 0.75 };
/** 두 문장의 길이 차이 한도(글자). 맺는 말이나 꾸미는 말이 붙는 축은 조금 더 */
const MAX_GAP: Record<ToneAxisId, number> = { opening: 10, join: 10, ending: 16, focus: 16, wording: 12, modifier: 16 };
const MAX_JOIN_CHARS = 125;

/** 이 쌍이 정한 축 하나만 다른, 말이 되는 두 문장인가. 문제 없으면 빈 목록 */
export function tonePairProblems(
  axis: ToneAxisId, first: string, second: string, opts: { mode?: WritingMode; subjectName?: string } = {},
): string[] {
  const xs = [normalize(first).normalize('NFC'), normalize(second).normalize('NFC')] as const;
  const [f, s] = xs;
  if (!f || !s) return ['빈 문장'];
  if (f === s) return ['두 문장이 같음'];
  const problems: string[] = [];
  const names = TONE_AXES[axis].sides.map((x) => x.name);
  const want = axis === 'join' ? [1, 2] : [1, 1];
  xs.forEach((x, i) => {
    const n = countSentences(x);
    if (n !== want[i]) problems.push(`${names[i]}: 문장 ${n}개(이 문제는 ${want[i]}개여야 함)`);
    if (x.split(/(?<=[.!?])\s+/).some((part) => !nominalEnd(part))) problems.push(`${names[i]}: 명사형 어미로 끝나지 않는 문장이 있음`);
    if (axis === 'join') {
      // 잇기 문제는 길어질 수밖에 없어 90자 한도 대신 전체 길이와 이음의 수, 품질 규칙만 봄
      if (sentenceLength(x) > MAX_JOIN_CHARS) problems.push(`${names[i]}: 전체가 ${MAX_JOIN_CHARS}자를 넘음`);
      if (countConnectorChain(x) > 4) problems.push(`${names[i]}: 이어 붙인 말이 너무 많음`);
      for (const q of checkQuality(x)) if (q.level === 'block') problems.push(`${names[i]}: ${q.reason}`);
    } else {
      problems.push(...sentenceStructureProblems(x, []).filter((p) => !falseAlarm(axis, x, p)).map((p) => `${names[i]}: ${p}`));
    }
    if (opts.mode === 'club') problems.push(...clubBodyProblems(x, opts.subjectName ?? '').map((p) => `${names[i]}: ${p}`));
  });
  if (numbersOf(f) !== numbersOf(s)) problems.push('두 문장의 숫자가 다름');
  if (endsNegated(f) !== endsNegated(s)) problems.push('한쪽만 부정으로 끝남');
  const gap = Math.abs(sentenceLength(f) - sentenceLength(s));
  if (gap > MAX_GAP[axis]) problems.push(`두 문장의 길이가 ${gap}자 다름(${MAX_GAP[axis]}자 안이어야 함)`);

  const [sf, ss] = [stemWords(f), stemWords(s)];
  const shared = multisetSimilarity(sf, ss);
  if (shared < MIN_SHARED[axis]) {
    problems.push(`바꿔야 할 것 말고도 다른 낱말이 많음(같은 낱말 ${Math.round(shared * 100)}%, ${Math.round(MIN_SHARED[axis] * 100)}% 이상이어야 함)`);
  }
  // 끝맺음 문제는 판단 덩어리가 앞에서 뒤로 옮겨 가므로 순서를 보지 않음
  const moved = orderInversions(sf, ss);
  if (axis === 'opening' ? moved < 3 : axis !== 'ending' && moved > 2) {
    problems.push(axis === 'opening' ? '두 덩어리의 순서가 바뀌지 않음' : '이 문제는 말의 순서를 바꾸지 않아야 함');
  }

  // 이 축이 아닌 끝맺음·역량 이름·꾸미는 말은 두 문장에서 같아야 함
  const [e1, e2] = [endingClass(f), endingClass(s)];
  if (axis === 'ending') {
    if (e1 !== 'act' || e2 !== 'shown') problems.push('첫째는 판단을 앞에 두고 한 일로, 둘째는 한 일 뒤에 판단으로 맺어야 함');
  } else if (e1 !== e2) problems.push('끝맺음 갈래까지 달라짐');
  const [t1, t2] = [namesTrait(f), namesTrait(s)];
  if (axis === 'focus') {
    if (t1 || !t2) problems.push('둘째에만 드러난 역량의 이름이 있어야 함');
  } else if (t1 !== t2) problems.push('역량이나 태도의 이름까지 달라짐');
  const [m1, m2] = [countModifiers(f), countModifiers(s)];
  if (axis === 'modifier') {
    if (m1 > 0 || m2 < 1) problems.push('둘째에만 꾸미는 말이 있어야 함');
  } else if (m1 !== m2) problems.push('꾸미는 말의 수까지 달라짐');
  if ((axis === 'opening' || axis === 'modifier' || axis === 'join' || axis === 'focus') && lastWord(f) !== lastWord(s)) problems.push('마지막 서술어까지 달라짐');
  return [...new Set(problems)];
}

/** 미리 써 둔 쌍(어느 과목·동아리에나 있을 법한 지어낸 소재). 받은 쌍이 맞지 않을 때와 AI 없이 볼 때 씀 */
export const TONE_PAIR_BANK: Record<ToneAxisId, readonly (readonly [string, string])[]> = {
  opening: [
    ['두 지역의 기온 그래프를 나란히 놓고 비교하여 바다에 가까울수록 일교차가 작다는 점을 설명함.', '바다에 가까울수록 일교차가 작다는 점을 두 지역의 기온 그래프를 나란히 놓고 비교하여 설명함.'],
    ['같은 사건을 다룬 두 기사의 제목을 한 줄씩 비교하며 낱말 하나로 인상이 달라진다는 점을 발표함.', '낱말 하나로 인상이 달라진다는 점을 같은 사건을 다룬 두 기사의 제목을 한 줄씩 비교하며 발표함.'],
  ],
  join: [
    ['설문 결과를 연령대별로 나누어 막대그래프로 그리고, 연령대가 높을수록 한쪽 응답이 늘어나는 경향을 찾아 설명함.', '설문 결과를 연령대별로 나누어 막대그래프로 그림. 연령대가 높을수록 한쪽 응답이 늘어나는 경향을 찾아 설명함.'],
    ['모둠에서 나온 의견을 찬성과 반대로 나누어 칠판에 적고, 양쪽이 함께 받아들일 수 있는 방안을 만들어 제안함.', '모둠에서 나온 의견을 찬성과 반대로 나누어 칠판에 적음. 양쪽이 함께 받아들일 수 있는 방안을 만들어 제안함.'],
  ],
  ending: [
    ['근거를 끝까지 따지는 학생으로, 실험 조건을 하나씩 바꾸어 결과를 비교하고 차이가 생긴 이유를 설명함.', '실험 조건을 하나씩 바꾸어 결과를 비교하고 차이가 생긴 이유를 설명하며 근거를 끝까지 따지는 모습이 돋보임.'],
    ['빠진 곳을 먼저 찾아 채우는 학생으로, 친구의 발표를 듣고 빠진 내용을 찾아 모둠 자료에 덧붙임.', '친구의 발표를 듣고 빠진 내용을 찾아 모둠 자료에 덧붙이며 빠진 곳을 먼저 찾아 채우는 점이 드러남.'],
  ],
  focus: [
    ['통계 자료의 출처와 조사 시기를 확인하여 믿을 만한 자료를 가려내며 근거를 따져 고르는 모습을 보임.', '통계 자료의 출처와 조사 시기를 확인하여 믿을 만한 자료를 가려내며 근거를 따져 고르는 판단력을 보임.'],
    ['의견이 갈린 두 친구의 주장을 표에 나누어 적고 공통점을 찾아 하나로 묶으며 양쪽을 잇는 모습을 보임.', '의견이 갈린 두 친구의 주장을 표에 나누어 적고 공통점을 찾아 하나로 묶으며 양쪽을 잇는 조정력을 보임.'],
  ],
  wording: [
    ['잎을 빛이 드는 곳과 그늘진 곳에 나누어 두고 색이 달라지는 모습을 날마다 살펴서 적음.', '잎을 광량이 다른 두 조건에 배치하고 색이 변화하는 과정을 매일 관찰하여 기록함.'],
  ],
  modifier: [
    ['긴 글을 문단별로 나누어 핵심 문장을 찾고 전체 내용을 한 장의 표로 정리함.', '긴 글을 문단별로 차근차근 나누어 핵심 문장을 꼼꼼히 찾고 전체 내용을 한 장의 표로 정리함.'],
  ],
};

/** 받은 쌍에서 자리마다 문제를 찾음(자리 번호 → 이유) */
function slotProblems(out: TonePairsOutput, input: TonePairsInput): Map<number, string[]> {
  const plan = planTonePairs(input.seed);
  const byNo = new Map(out.pairs.map((p) => [p.no, p] as const));
  const bad = new Map<number, string[]>();
  for (const slot of plan) {
    const p = byNo.get(slot.no);
    if (!p) {
      bad.set(slot.no, ['빠짐']);
      continue;
    }
    const problems = tonePairProblems(slot.axis, p.first, p.second, { mode: input.mode, subjectName: input.subjectName });
    // 같은 축의 두 문제가 같은 소재면 우연히 고른 것을 가려낼 수 없음
    const twin = plan.find((x) => x.axis === slot.axis && x.no < slot.no);
    const t = twin && byNo.get(twin.no);
    if (t && multisetSimilarity(stemWords(t.first), stemWords(p.first)) > 0.5) problems.push(`${twin.no}번과 소재가 같음`);
    if (problems.length) bad.set(slot.no, problems);
  }
  return bad;
}

/** 이만큼까지는 다시 부르지 않고 미리 써 둔 쌍으로 채움(구독 사용량 아낌) */
export const MAX_BANK_WITHOUT_RETRY = 2;

export const tonePairsTask: TaskDef<TonePairsInput, TonePairsOutput> = {
  name: 'tonePairs',
  clean: (o) => ({ ...o, pairs: o.pairs.map((p) => ({ ...p, first: plainWords(p.first), second: plainWords(p.second) })) }),
  retryOnCheck: 1,
  build: (input) => {
    const plan = planTonePairs(input.seed);
    const mt = modeTerms(input.mode);
    const mats = materialsOf(input);
    return {
      effort: 'high',
      maxTokens: 16000,
      schema: tonePairsSchema,
      system: `# 작업: 말투를 고르는 10문제

선생님이 두 문장 가운데 마음에 드는 것을 고르면, 그 고른 것으로 ${modeName(input.mode, input.subjectName, input.school)}의 말투를 정한다. 문제마다 비슷하지만 딱 한 가지만 다른 두 문장(first, second)을 쓴다.

## 두 문장 모두에 해당하는 규칙
- 한 문제에서 다른 것은 그 문제에 정해 준 축 하나뿐이다. 사실, 숫자, 뜻은 같고 나머지 낱말과 순서도 그대로 둔다. 두 가지가 함께 달라지면 무엇 때문에 골랐는지 알 수 없다.
- 둘 다 경험 많은 교사가 실제로 쓸 만한 자연스러운 ${mt.record} 문장이어야 한다. 한쪽이 어색하거나 허술하거나 더 훌륭해 보이면 안 된다. 다 쓴 뒤 둘을 비교하여 읽고, 한쪽만 좋아 보이면 소재를 바꾸어 다시 쓴다.
- 순서를 바꾸는 문제에서는 바꾼 뒤에도 조사와 호응이 맞고, 무엇이 무엇을 꾸미는지 헷갈리지 않는 소재만 쓴다. 한 일 덩어리는 「~하여」, 「~하며」로 끝낸다.
- 길이는 한 문장에 45~85자(잇기 문제는 전체 75~110자)로 하고, 두 문장의 길이 차이는 10자 안으로 한다. 끝맺음, 역량, 꾸미는 말 문제는 16자 안.
- 이어 주는 말(「~하고」, 「~하며」, 「~하여」)은 한 문장에 두 번까지만 쓴다.
- 학생이 한 행동(비교, 측정, 조사, 발표, 설명, 작성)이 보이게 쓴다. 속마음(「이해함」, 「느낌」)만으로 맺지 않는다. 성적과 점수, 가족, 뉴스와 유튜브, 「올해」처럼 때를 가리키는 말, 구어체는 쓰지 않는다.
- 발표나 보고서 같은 수단은 문장 가운데 끼우지 않는다(「발표로 설명함」은 쓰지 않음).
- 꾸미는 말 문제가 아니면 「꼼꼼히」, 「스스로」, 「구체적으로」 같은 꾸미는 말을 쓰지 않는다. 역량 문제가 아니면 「분석력」, 「능력」, 「태도」 같은 역량이나 태도의 이름을 쓰지 않는다.

## 소재
- 열 문제의 소재는 모두 다르게 한다. 특히 같은 축의 두 문제는 전혀 다른 소재로 쓴다.
- 아래 자료에 있는 소재를 먼저 쓰되, 한 학생의 글을 그대로 옮기지 말고 누구에게나 있을 법한 ${mt.scene}으로 바꾼다. 모자라면 흔히 하는 활동으로 지어낸다. 이 문장들은 말투를 고르는 본보기일 뿐 어느 학생의 기록에도 들어가지 않는다.
- 교과 내용은 사실에 맞아야 한다. ${curriculumScope(input.school)}
- topic에는 소재를 10자 안팎으로 적는다.

## 축마다 쓰는 법(보기의 소재는 다시 쓰지 말 것)
${AXIS_IDS.map((a) => `### ${TONE_AXES[a].name}\n${AXIS_GUIDE[a]}`).join('\n')}`,
      user: [
        `## 열 문제의 축(이 번호와 순서 그대로)\n${plan
          .map((s) => `${s.no}. ${TONE_AXES[s.axis].name}: first는 ${TONE_AXES[s.axis].sides[0].name}, second는 ${TONE_AXES[s.axis].sides[1].name}`).join('\n')}`,
        input.questions?.length ? `## 설문 문항\n${input.questions.map((q) => `- ${q.text}`).join('\n')}` : '',
        `## 학생 응답에서 뽑은 소재\n${mats.map((m) => `- ${m}`).join('\n') || '(없음: 흔히 하는 활동으로 지어낼 것)'}`,
      ].filter(Boolean).join('\n\n'),
    };
  },
  softCheck: (out, input): SoftProblems => {
    const bad = slotProblems(out, input);
    const lines = [...bad.entries()].map(([no, ps]) => `${no}번: ${ps.join(' / ')}`);
    return bad.size > MAX_BANK_WITHOUT_RETRY ? { fix: lines, note: [] } : { fix: [], note: lines };
  },
  retryNote: (prev, problems) => {
    const nos = problems.map((p) => /^(\d+)번/.exec(p)?.[1]).filter(Boolean);
    return `## 앞 응답\n${prev.pairs.map((p) => `${p.no}. first: ${p.first}\n   second: ${p.second}`).join('\n')}\n- ${nos.join(', ')}번만 새로 쓰고, 나머지는 글자 그대로 다시 낸다.`;
  },
};

/** 받은 답을 선생님에게 보일 10문제로. 맞지 않는 자리는 미리 써 둔 쌍으로 채우고 그 번호를 알려 줌. out이 null이면 전부 미리 써 둔 쌍 */
export function finalizeTonePairs(input: TonePairsInput, out: TonePairsOutput | null): { pairs: TonePair[]; replaced: number[] } {
  const bad = out ? slotProblems(out, input) : null;
  const byNo = new Map((out?.pairs ?? []).map((p) => [p.no, p] as const));
  const used = new Map<ToneAxisId, number>();
  const replaced: number[] = [];
  const pairs = planTonePairs(input.seed).map((slot): TonePair => {
    const p = byNo.get(slot.no);
    let xs: readonly [string, string];
    if (bad && p && !bad.has(slot.no)) xs = [normalize(p.first), normalize(p.second)];
    else {
      const bank = TONE_PAIR_BANK[slot.axis];
      const i = used.get(slot.axis) ?? 0;
      used.set(slot.axis, i + 1);
      xs = bank[i % bank.length]!;
      replaced.push(slot.no);
    }
    const sides = TONE_AXES[slot.axis].sides;
    const a = slot.aSide;
    const b = a ? 0 : 1;
    return { no: slot.no, axis: encodeAxis(slot.axis, sides[a].id, sides[b].id), a: xs[a], b: xs[b] };
  });
  return { pairs, replaced };
}
