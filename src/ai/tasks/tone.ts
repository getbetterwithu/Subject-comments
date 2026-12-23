// 말투(접수19): 10문제의 축, 고른 것 세기, 결정한 말투의 모양과 초안에 넣을 글. 순수 함수만 있음(AI 호출 없음).
// 원칙
// - 세는 일은 코드가 함: 축마다 어느 쪽을 몇 번 골랐나, 엇갈렸나, 확신이 어느 정도인가.
// - 근거(문제 번호나 선생님 요청 번호)가 없는 규칙은 버림. 엇갈린 축은 「정하지 않음」으로 두고 규칙을 만들지 않음.
// - 선생님이 말로 고친 것은 원문 그대로 남기고, 고른 것보다 앞섬.

import {
  type ToneTargets, countModifiers, endingClass, median, namesTrait, sentenceLength, splitSentences,
} from '../../rules/toneMatch';
import { cleanList, normalize } from './common';

/**
 * 한 문제. axis는 선생님에게 보이지 않음.
 * - 단일 축 문제: 「축|a쪽|b쪽」 꼴
 * - 3축 묶음 문제(접수51): aSides에 그 판에서 다른 3축과 a 문장의 쪽 id를 담음
 */
export interface TonePair { no: number; axis: string; a: string; b: string; aSides?: Partial<Record<ToneAxisId, string>> }
export interface TonePick { no: number; picked: 'a' | 'b' | 'own'; text?: string }

export type ToneAxisId = 'opening' | 'join' | 'ending' | 'focus' | 'wording' | 'modifier';

export interface ToneSide {
  id: string;
  /** 선생님에게 보이는 짧은 이름 */
  name: string;
  /** 요약 문장에 이어 붙이는 꼴 */
  clause: string;
  /** 초안에 주는 기본 지시 */
  how: string;
}

export interface ToneAxis { id: ToneAxisId; name: string; sides: readonly [ToneSide, ToneSide] }

export const TONE_AXES: Record<ToneAxisId, ToneAxis> = {
  opening: {
    id: 'opening',
    name: '문장을 여는 순서',
    sides: [
      { id: 'activity', name: '한 일 먼저', clause: '무엇을 했는지를 앞에 쓰고', how: '한 일(실험, 비교, 조사, 읽기 등)을 문장 앞에 두고, 그 일로 다룬 내용이나 알아낸 점을 뒤에 쓴다.' },
      { id: 'learned', name: '알아낸 내용 먼저', clause: '알아낸 내용을 앞에 쓰고', how: '다룬 내용이나 알아낸 점을 문장 앞에 두고, 그것을 어떻게 했는지(실험, 비교, 조사, 읽기 등)를 뒤에 쓴다.' },
    ],
  },
  join: {
    id: 'join',
    name: '잇기와 나누기',
    sides: [
      { id: 'joined', name: '한 문장으로 잇기', clause: '이어지는 일을 한 문장으로 잇고', how: '이어지는 두 가지 일을 「~하고」, 「~하여」로 이어 한 문장에 담는다. 한 문장은 65~95자 안팎으로 하고 문장 수를 줄인다.' },
      { id: 'split', name: '나누어 쓰기', clause: '한 가지씩 문장을 나누어 쓰고', how: '한 문장에는 한 가지 일만 쓰고, 이어지는 일은 다음 문장으로 나눈다. 한 문장은 48~70자 안팎으로 한다.' },
    ],
  },
  ending: {
    id: 'ending',
    name: '문장 끝맺음',
    sides: [
      { id: 'act', name: '판단 먼저, 한 일로 맺기', clause: '교사의 판단을 앞에 두고 한 일로 문장을 맺고', how: '장면마다 그 일에서 드러난 역량에 대한 판단을 빼지 않되, 판단을 문장 앞에 끼우지 않고(「~하는 학생으로,」, 「~을 바탕으로」 꼴은 한 일과 판단이 따로 놀아 쓰지 않음) 한 일 바로 뒤에 이어 맺는다. 「~이 드러남」, 「~을 보임」, 「~이 돋보임」으로 맺지 않는다.' },
      { id: 'shown', name: '한 일 뒤에 판단으로 맺기', clause: '한 일을 쓴 뒤 교사의 판단으로 문장을 맺고', how: '장면마다 학생이 한 일과 알아낸 것을 먼저 쓰고, 그 일에서 드러난 역량이나 태도에 대한 교사의 판단으로 맺는다(「~하며 ~하는 판단력을 보임」, 「~하여 ~하는 기준을 세움」, 「~하며 ~에 힘씀」, 「~하며 ~하는 태도가 엿보임」처럼 문장 짜임과 서술어를 다양하게 쓴다). 한 글에 「모습」은 2번까지, 「~점/강점 + 판단어」 틀은 1번까지만 쓰고, 「~모습을 보임/돋보임/드러남/나타남」이나 「~점이 뚜렷함/돋보임/엿보임/분명함」처럼 끝말만 바꿔 돌려 쓰지 않는다. 발표나 보고서로 맺는 문장은 그대로 둔다.' },
    ],
  },
  focus: {
    id: 'focus',
    name: '역량을 쓰는 말',
    sides: [
      { id: 'act', name: '모습으로 풀어 쓰기', clause: '드러난 역량을 이름 대신 모습으로 풀어 쓰고', how: '장면마다 그 일에서 드러난 역량을 판단으로 쓰되, 역량이나 태도의 이름(「분석력」, 「조정 능력」) 대신 행동에서 읽히는 특성과 판단으로 풀어 쓴다(「자료의 차이를 끝까지 따져 원인을 좁혀 감」, 「서로 다른 의견을 대조해 합의점을 이끌어 냄」, 「근거의 빈틈을 놓치지 않고 짚어 냄」). 「모습」이나 「~점/강점 + 판단어」 틀에 기대지 않고 「모습」은 한 글에 2번까지, 「~점/강점 + 판단어」 틀은 1번까지만 쓰며, 끝말만 바꿔 돌려 쓰지 않는다.' },
      { id: 'named', name: '역량 이름으로 밝히기', clause: '드러난 역량을 이름으로 밝히고', how: '장면마다 그 일에서 드러난 역량을 판단으로 쓰되 역량의 이름을 밝히고, 어떤 모습이었는지를 함께 쓴다(「자료의 차이를 끝까지 따지는 분석력을 발휘함」). 응답이 뒷받침하는 만큼만 쓴다.' },
    ],
  },
  wording: {
    id: 'wording',
    name: '낱말',
    sides: [
      { id: 'easy', name: '쉬운 우리말', clause: '쉬운 우리말로 풀어 쓰고', how: '교과 개념 이름은 그대로 두고, 나머지는 쉬운 우리말로 풀어 쓴다(「따져 봄」, 「살펴서 적음」).' },
      { id: 'formal', name: '간결한 한자어', clause: '간결한 한자어를 쓰고', how: '「비교함」, 「기록함」, 「도출함」처럼 간결한 한자어 서술을 쓰고, 풀어 쓰는 말로 길게 늘이지 않는다.' },
    ],
  },
  modifier: {
    id: 'modifier',
    name: '꾸미는 말',
    sides: [
      { id: 'plain', name: '담백하게', clause: '꾸미는 말 없이 담백하게 쓰고', how: '「꼼꼼히」, 「차근차근」, 「적극적으로」처럼 꾸미는 말을 쓰지 않는다.' },
      { id: 'rich', name: '꾸미는 말을 넣어', clause: '어떻게 했는지 꾸미는 말을 넣고', how: '어떻게 했는지 보여 주는 꾸미는 말(「차근차근」, 「하나씩」)을 한 초안에 한두 번 넣는다. 응답이 뒷받침하지 않으면 넣지 않는다.' },
    ],
  },
};

export const isToneAxisId = (s: string): s is ToneAxisId => Object.hasOwn(TONE_AXES, s);

const sideOf = (axis: string, side: string): ToneSide | undefined =>
  isToneAxisId(axis) ? TONE_AXES[axis].sides.find((s) => s.id === side) : undefined;

export const encodeAxis = (axis: ToneAxisId, aSide: string, bSide: string): string => `${axis}|${aSide}|${bSide}`;

/** 앱이 만든 문제면 a·b가 어느 쪽인지 돌려줌. 다른 꼴이면 null(이때는 AI가 두 문장을 비교하여 읽음) */
export function parseAxis(axis: string): { axis: ToneAxisId; a: string; b: string } | null {
  const [id = '', a = '', b = '', rest] = axis.split('|');
  if (rest !== undefined || !isToneAxisId(id) || a === b || !sideOf(id, a) || !sideOf(id, b)) return null;
  return { axis: id, a, b };
}

// ───────── 고른 것 세기 ─────────

export interface ToneReading {
  no: number;
  axis: string;
  /** 고른 쪽·버린 쪽 이름(앱 문제는 쪽 id) */
  picked: string;
  other: string;
}

export interface AnsweredPair { no: number; axis: string; chosen: string; rejected: string }

export const oppositeSide = (axis: ToneAxisId, side: string): string | null => {
  const pair = TONE_AXES[axis].sides;
  if (pair[0].id === side) return pair[1].id;
  if (pair[1].id === side) return pair[0].id;
  return null;
};

/** 3축 묶음 문제(접수51)의 a 문장 쪽 목록. 없거나 잘못된 모양이면 null */
export function parseComboSides(p: Pick<TonePair, 'aSides'>): [ToneAxisId, string][] | null {
  if (!p.aSides || typeof p.aSides !== 'object') return null;
  const entries = Object.entries(p.aSides).flatMap(([k, v]): [ToneAxisId, string][] =>
    isToneAxisId(k) && typeof v === 'string' && oppositeSide(k, v) !== null ? [[k, v]] : []);
  return entries.length ? entries : null;
}

/** 선생님이 「둘 다 어색해요 · 직접 쓰기」로 쓴 문장(집계 제외, 말투 예시로 전달) */
export function ownToneSamples(picks: readonly TonePick[]): { no: number; text: string }[] {
  return picks
    .filter((p) => p.picked === 'own' && !!p.text?.trim())
    .map((p) => ({ no: p.no, text: normalize(p.text!) }))
    .sort((a, b) => a.no - b.no);
}

/** 답한 문제만, 번호순으로. 같은 번호를 두 번 골랐으면 나중 것. 직접 쓰기('own') 판은 집계에서 뺌 */
export function answeredPairs(pairs: readonly TonePair[], picks: readonly TonePick[]): AnsweredPair[] {
  const byNo = new Map(picks.map((p) => [p.no, p] as const));
  return pairs
    .filter((p) => {
      const pk = byNo.get(p.no)?.picked;
      return pk === 'a' || pk === 'b';
    })
    .map((p) => {
      const a = byNo.get(p.no)!.picked === 'a';
      return { no: p.no, axis: p.axis.trim(), chosen: normalize(a ? p.a : p.b), rejected: normalize(a ? p.b : p.a) };
    })
    .sort((x, y) => x.no - y.no);
}

/** 앱이 만든 문제는 코드가 바로 읽음(단일 축 1표, 3축 묶음 3표). 직접 쓰기('own') 판은 뺌 */
export function codeReadings(pairs: readonly TonePair[], picks: readonly TonePick[]): ToneReading[] {
  const byNo = new Map(picks.map((p) => [p.no, p] as const));
  return pairs.flatMap((p): ToneReading[] => {
    const pick = byNo.get(p.no)?.picked;
    if (pick !== 'a' && pick !== 'b') return [];
    const combo = parseComboSides(p);
    if (combo) {
      return combo.map(([axis, aSide]) => {
        const bSide = oppositeSide(axis, aSide)!;
        return { no: p.no, axis, picked: pick === 'a' ? aSide : bSide, other: pick === 'a' ? bSide : aSide };
      });
    }
    const ax = parseAxis(p.axis.trim());
    if (!ax) return [];
    return [{ no: p.no, axis: ax.axis, picked: pick === 'a' ? ax.a : ax.b, other: pick === 'a' ? ax.b : ax.a }];
  }).sort((x, y) => x.no - y.no || x.axis.localeCompare(y.axis));
}

/** agree: 두 번 넘게 물어 모두 같음 / lean: 네 번 가운데 세 번 넘게 같음 / once: 한 번만 물음 / split: 엇갈림 */
export type TallyResult = 'agree' | 'lean' | 'once' | 'split';

export interface AxisTally {
  axis: string;
  nos: number[];
  result: TallyResult;
  /** split이면 없음 */
  winner?: string;
  /** 이긴 쪽을 고른 문제 */
  winnerNos: number[];
  sides: { side: string; nos: number[] }[];
}

export function tallyReadings(readings: readonly ToneReading[]): AxisTally[] {
  const groups = new Map<string, ToneReading[]>();
  for (const r of readings) groups.set(r.axis, [...(groups.get(r.axis) ?? []), r]);
  return [...groups.entries()].map(([axis, rs]) => {
    const sides = new Map<string, number[]>();
    for (const r of rs) sides.set(r.picked, [...(sides.get(r.picked) ?? []), r.no]);
    const list = [...sides.entries()].map(([side, nos]) => ({ side, nos })).sort((a, b) => b.nos.length - a.nos.length);
    const top = list[0]!;
    const nos = rs.map((r) => r.no);
    const result: TallyResult = rs.length === 1 ? 'once' : list.length === 1 ? 'agree' : top.nos.length * 4 >= rs.length * 3 ? 'lean' : 'split';
    return result === 'split' ? { axis, nos, result, winnerNos: [], sides: list } : { axis, nos, result, winner: top.side, winnerNos: top.nos, sides: list };
  });
}

/** 예전에 쓴 글에서 코드로 셀 수 있는 버릇. 문장이 5개보다 적거나 뚜렷하지 않으면 그 축은 비움 */
export function pastTargets(pastWritings: readonly string[]): ToneTargets {
  const ss = cleanList(pastWritings).flatMap(splitSentences);
  if (ss.length < 5) return {};
  const share = (f: (s: string) => boolean): number => ss.filter(f).length / ss.length;
  const out: ToneTargets = {};
  const shown = share((s) => endingClass(s) === 'shown');
  if (shown >= 0.4) out.ending = 'shown';
  else if (shown <= 0.15) out.ending = 'act';
  const len = median(ss.map(sentenceLength));
  if (len >= 70) out.join = 'joined';
  else if (len <= 50) out.join = 'split';
  const named = share(namesTrait);
  if (named >= 0.3) out.focus = 'named';
  else if (named <= 0.05) out.focus = 'act';
  const mods = ss.reduce((a, s) => a + countModifiers(s), 0) / ss.length;
  if (mods >= 0.4) out.modifier = 'rich';
  else if (mods <= 0.05) out.modifier = 'plain';
  return out;
}

/** 고른 문장과 버린 문장을 코드가 잰 값(AI에 참고로 줌) */
export function measurePicks(answered: readonly AnsweredPair[]): string[] {
  if (!answered.length) return [];
  const avg = (xs: string[]): number => Math.round(xs.reduce((a, s) => a + sentenceLength(s), 0) / xs.length);
  const shown = (xs: string[]): number => xs.flatMap(splitSentences).filter((s) => endingClass(s) === 'shown').length;
  const c = answered.map((x) => x.chosen);
  const r = answered.map((x) => x.rejected);
  const longer = answered.filter((x) => sentenceLength(x.chosen) > sentenceLength(x.rejected)).length;
  return [
    `글자 수 평균: 고른 쪽 ${avg(c)}자, 버린 쪽 ${avg(r)}자(더 긴 쪽을 고른 문제 ${longer}개 / ${answered.length}개)`,
    `「드러남·보임·돋보임」류로 맺은 문장: 고른 쪽 ${shown(c)}개, 버린 쪽 ${shown(r)}개`,
    `꾸미는 말: 고른 쪽 ${c.reduce((a, s) => a + countModifiers(s), 0)}개, 버린 쪽 ${r.reduce((a, s) => a + countModifiers(s), 0)}개`,
  ];
}

// ───────── 결정한 말투 ─────────

export type ToneConfidence = 'high' | 'medium' | 'low';
export const CONFIDENCE_NAME: Record<ToneConfidence, string> = { high: '높음', medium: '보통', low: '낮음' };

export interface ToneRule {
  /** 축 이름표(앱 축 id, 다른 시험지의 축 글자 그대로, 축과 관계없는 요청·공통점은 빈 문자열) */
  axis: string;
  axisName: string;
  side: string;
  sideName: string;
  /** 초안에 주는 지시 */
  rule: string;
  /** 근거가 된 문제 번호 */
  evidenceNos: number[];
  /** 근거가 된 선생님 요청 번호(requests의 1부터 센 자리) */
  requestNos: number[];
  confidence: ToneConfidence;
}

export interface ToneUndecided {
  axis: string;
  axisName: string;
  nos: number[];
  reason: string;
  /** 예전에 쓴 글에서는 이쪽이 뚜렷함(초안에 참고로만 줌) */
  pastSide?: string;
}

export interface ToneDecision {
  version: 1;
  rules: ToneRule[];
  undecided: ToneUndecided[];
  /** 선생님에게 보이는 두세 문장. 정한 것만으로 코드가 씀 */
  summary: string;
  /** 선생님이 말로 고친 것 전부(원문, 오래된 것 → 최신). 다시 결정할 때 그대로 넣음 */
  requests: string[];
  /** 고른 문장·버린 문장 원문 */
  samples: { no: number; text: string }[];
  rejected: { no: number; text: string }[];
}

export const axisName = (axis: string): string => (isToneAxisId(axis) ? TONE_AXES[axis].name : axis);
export const sideName = (axis: string, side: string): string => sideOf(axis, side)?.name ?? side;
export const sideHow = (axis: string, side: string): string => sideOf(axis, side)?.how ?? `「${side}」 쪽으로 쓴다.`;

/** 선생님에게 보이는 요약. 정한 규칙에서만 만들어 없는 말이 끼어들지 않음 */
export function toneSummary(rules: readonly ToneRule[], undecided: readonly ToneUndecided[], requests: readonly string[]): string {
  const clear = rules.filter((r) => r.axis && r.confidence !== 'low');
  const weak = rules.filter((r) => r.axis && r.confidence === 'low');
  const out: string[] = [];
  const join = (rs: ToneRule[]): string => {
    const cs = rs.map((r) => sideOf(r.axis, r.side)?.clause ?? `「${r.sideName}」 쪽으로 쓰고`);
    return cs.join(', ').replace(/고$/, '는');
  };
  if (clear.length) out.push(`${join(clear)} 말투입니다.`);
  if (weak.length) out.push(`${join(weak)} 쪽에 가깝지만, 한 번만 여쭤본 것이라 가볍게만 따릅니다.`);
  if (undecided.length) out.push(`${undecided.map((u) => u.axisName).join(', ')}에서는 고르신 것이 한쪽으로 모이지 않아 정하지 않았습니다.`);
  if (requests.length) out.push(`직접 말씀하신 ${requests.length}가지는 가장 먼저 지킵니다.`);
  return out.join(' ') || '아직 정한 말투가 없습니다.';
}

/** 코드로 잴 수 있는 목표만 뽑음. min보다 확신이 낮은 규칙은 뺌 */
export function toneTargets(d: ToneDecision, min: ToneConfidence = 'medium'): ToneTargets {
  const order: ToneConfidence[] = ['low', 'medium', 'high'];
  const out: ToneTargets = {};
  for (const r of d.rules) {
    if (order.indexOf(r.confidence) < order.indexOf(min) || !sideOf(r.axis, r.side)) continue;
    if (r.axis === 'ending') out.ending = r.side as ToneTargets['ending'];
    else if (r.axis === 'join') out.join = r.side as ToneTargets['join'];
    else if (r.axis === 'focus') out.focus = r.side as ToneTargets['focus'];
    else if (r.axis === 'modifier') out.modifier = r.side as ToneTargets['modifier'];
  }
  return out;
}

/** 초안과 미리보기가 함께 지키는 것. 정한 규칙보다 앞섬 */
export const NATURAL_FIRST = `## 자연스러운 우리말이 말투보다 먼저
- 정한 규칙은 문장마다 씌우는 틀이 아니라 글 전체의 경향이다. 다만 고른 것이 글에서 사라지면 안 되므로, 쓰기 전에 규칙마다 가장 잘 맞는 자리를 하나씩 정해 두고 글 전체에서 적어도 한 번은 알아볼 수 있게 드러낸다. 그 밖의 자리에서는 내용에 맞게 쓴다. 그 자리에서 호응이 깨지거나 말이 되풀이되면 다른 자리를 고른다.
- 규칙이 말하는 것은 차례와 말씨이지 쓸 낱말이 아니다. 무엇을 앞에 두라는 규칙이면 차례만 지키면 되고, 규칙에 적힌 이음말이나 「근거」 같은 낱말을 꼭 쓸 필요는 없다. 규칙을 드러내려고 자료에 없는 배움, 방법, 이해, 판단을 새로 만들지 않는다.
- 규칙에 붙은 두 문장은 어느 쪽을 좋아하는지 보여 줄 뿐이다. 거기 나온 구절, 문장 틀, 서술어의 짝을 글에 옮기지 않는다. 이 지시에 나온 말도 문장 틀로 가져다 쓰지 않는다.
- 문장마다 짜임과 끝말을 다르게 한다. 비슷한 활동이 이어져도 같은 틀에 내용만 바꾸어 끼우지 않고, 활동마다 문장 수와 말하는 순서도 달리한다.
- 앞에서 한 말을 다시 하지 않는다. 같은 일을 낱말만 바꾸어 두 번 쓰지 않고, 결론을 먼저 썼으면 뒤에서 또 쓰지 않는다.
- 한 활동과 거기서 알게 된 것은 한 문장에 담는다. 알게 된 것이나 대상을 앞에 두는 짜임은 뒤에 붙는 활동이 짧은 자리에서만 쓴다. 활동 설명이 길거나 그 안에 다른 목적어가 또 있으면 그 자리에서는 쓰지 않고 활동이 짧은 다른 자리를 고른다. 앞말과 서술어 사이에는 짧은 구절 하나만 둔다. 결론만 먼저 맺어 놓고 다음 문장에 동작만 남기지 않는다. 뒤 문장을 따로 쓰려면 새로운 내용이 있어야 한다. 앞 문장의 활동을 「이것」, 「이 활동」 따위로 받아 알게 된 것만 적는 문장도 만들지 않는다.
- 알게 된 것은 그것을 알게 한 행동(비교하기, 재기, 읽기 따위)에 잇는다. 재어 놓은 값이나 때, 자료 이름에 바로 잇지 않는다.
- 목적어와 서술어의 짝을 맞춘다. 알아내거나 판단하는 것은 사실이고, 모습이나 장면은 살피거나 그리거나 찾는 것이다. 제목이나 토론 주제는 작은따옴표로 묶어 그대로 옮기고, 글의 주장을 풀어 옮길 때는 「~라는」을 덧붙이지 않고 앞말과 바로 이어지게 고친다.
- 주어는 처음부터 끝까지 학생이다. 사실이나 결과를 주어로 삼아 저절로 밝혀진 것처럼 맺지 않는다.
- 판단과 근거는 한 문장에 담되, 둘을 잇는 말은 그 내용에 맞게 그때그때 고른다.
- 짧게 나누어 쓰는 말투여도 동작 하나마다 끊지 않는다. 한 문장으로 잇는 말투여도 「~고」는 한 문장에 한 번만 쓰고 다른 이음말을 섞는다.
- 셋이 넘는 이름은 「와·과」로 잇지 않고 쉼표로 늘어놓는다.
- 다 쓴 뒤 처음부터 소리 내어 읽듯 확인하고, 국어 선생님이 고칠 것 같은 문장은 다시 쓴다. 규칙마다 정해 둔 자리가 남아 있는지도 본다.

## 한 일은 자료에 있는 그대로
- 서술어는 자료에 적힌 행위에서 고른다. 배운 점이나 알게 된 것을 설명하거나 발표하거나 제시한 것으로 바꾸지 않는다. 하지 않은 일을 했다고 적는 것이 된다. 알아내거나 확인하거나 이해한 것으로 쓴다.
- 말투 규칙이 어떤 서술어를 고르라고 해도 그 행위가 자료에 있을 때만 따른다. 자료에 없으면 이 규칙만은 드러내지 않고 넘어간다.
- 자료에 없는 목적, 마음, 결과, 하지 않은 일(무엇을 하지 않고 어떻게 했다)도 지어내지 않는다.`;

/** 무엇을 앞에 두는지 정한 규칙인가. 이런 규칙의 보기는 문장 틀이 통째로 옮겨지므로(「~라고 판단한 근거로 …」) 말로만 알림 */
const isOrderRule = (r: ToneRule): boolean =>
  isToneAxisId(r.axis) ? r.axis === 'opening' : /먼저|앞에|뒤에/.test(`${r.sideName} ${r.rule}`);

/** 초안·미리보기에 넣는 말투 글. 같은 결정이면 어느 학생에게나 글자 하나까지 같음 */
/** 170: 세특의 뼈대(한 일 → 역량 → 교사의 판단)에 맞춰 뜻을 바꾼 축 */
const REDEFINED_AXES: ReadonlySet<string> = new Set(['ending', 'focus']);

/**
 * 저장된 규칙을 지금 뜻으로. 뜻을 바꾼 두 축은 이름표를 지금 이름으로 바꾸고, 예전 풀이(「한 일만 쓴다」)는 지금 풀이로 바꿈.
 * 선생님이 말로 고친 규칙(requestNos)은 선생님 말이므로 글은 그대로 둠
 */
export function currentRule(r: ToneRule): ToneRule {
  const side = sideOf(r.axis, r.side);
  if (!side || !REDEFINED_AXES.has(r.axis)) return r;
  return { ...r, axisName: axisName(r.axis), sideName: side.name, rule: r.requestNos.length ? r.rule : side.how };
}

/** 화면에 보일 규칙 한 줄: 지금 이름과 지금 풀이, 그리고 선생님이 말로 고친 글(있으면 따로). 새 이름과 예전 글이 한 줄에 섞이지 않게 */
export function ruleView(given: ToneRule): { axisName: string; sideName: string; how: string; own: string } {
  const r = currentRule(given);
  const base = REDEFINED_AXES.has(given.axis) ? sideOf(given.axis, given.side)?.how : undefined;
  if (base && given.requestNos.length && normalize(base) !== normalize(given.rule)) return { axisName: r.axisName, sideName: r.sideName, how: base, own: given.rule };
  return { axisName: r.axisName, sideName: r.sideName, how: r.rule, own: '' };
}

/** 예전에 저장한 결정인가: 뜻을 바꾼 축(문장 끝맺음, 역량을 쓰는 말)의 이름이나 풀이가 지금과 다름 */
export function toneRulesChanged(d: ToneDecision): boolean {
  return d.rules.some((r) => {
    const side = REDEFINED_AXES.has(r.axis) ? sideOf(r.axis, r.side) : undefined;
    if (!side) return false;
    return r.axisName !== axisName(r.axis) || r.sideName !== side.name || (!r.requestNos.length && normalize(r.rule) !== normalize(side.how));
  });
}

export function renderToneDecision(d: ToneDecision): string {
  const chosen = new Map(d.samples.map((s) => [s.no, s.text] as const));
  const dropped = new Map(d.rejected.map((s) => [s.no, s.text] as const));
  const line = (given: ToneRule): string => {
    const r = currentRule(given);
    const head = r.axis ? `${r.axisName}: ${r.sideName}. ` : '';
    const base = sideOf(r.axis, r.side)?.how;
    const text = base && normalize(base) !== normalize(r.rule) ? `${base} ${r.rule}` : r.rule;
    // 보기가 많을수록 그 틀을 베끼므로 하나만, 차례를 정한 규칙은 보기 없이 보임
    const ex = (isOrderRule(r) ? [] : r.evidenceNos.slice(0, 1)).flatMap((n) =>
      chosen.has(n) && dropped.has(n) ? [`  - 고른 문장: ${chosen.get(n)}`, `    버린 문장: ${dropped.get(n)}`] : []);
    return [`- ${head}${text}`, ...ex].join('\n');
  };
  const parts: string[] = [];
  const asked = d.rules.filter((r) => r.requestNos.length);
  const firm = d.rules.filter((r) => !r.requestNos.length && r.confidence !== 'low');
  const weak = d.rules.filter((r) => !r.requestNos.length && r.confidence === 'low');
  if (d.requests.length) {
    parts.push(`### 선생님이 말로 고친 것(가장 먼저 지킴. 부딪치면 뒤의 것을 따름)\n${d.requests.map((r, i) => `${i + 1}. ${r}`).join('\n')}${asked.length ? `\n풀어 쓴 규칙\n${asked.map(line).join('\n')}` : ''}`);
  }
  if (firm.length) parts.push(`### 정한 규칙(글 전체의 경향. 자연스럽게 맞는 자리에서만 따름)\n${firm.map(line).join('\n')}`);
  if (weak.length) parts.push(`### 가볍게 따를 것(한 번만 물어 확실하지 않음. 내용에 맞을 때만)\n${weak.map(line).join('\n')}`);
  if (d.undecided.length) {
    parts.push(`### 정하지 않은 것(고른 것이 엇갈림. 한쪽으로 몰지 말고 내용에 맞게 씀)\n${d.undecided
      .map((u) => `- ${u.axisName}${u.pastSide ? `(예전에 쓴 글은 「${sideName(u.axis, u.pastSide)}」 쪽)` : ''}`).join('\n')}`);
  }
  return parts.join('\n\n');
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const nums = (v: unknown): number[] => (Array.isArray(v) ? v.filter((x): x is number => Number.isInteger(x)) : []);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** 저장본에서 읽을 때. 모양이 다르면 null(옛 저장본은 예전 방식 그대로 씀) */
export function readToneDecision(v: unknown): ToneDecision | null {
  if (!isObj(v) || v.version !== 1 || !Array.isArray(v.rules)) return null;
  const list = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter(isObj) : []);
  const lines = (x: unknown): { no: number; text: string }[] =>
    list(x).flatMap((s) => (Number.isInteger(s.no) && text(s.text) ? [{ no: s.no as number, text: text(s.text) }] : []));
  const requests = cleanList(Array.isArray(v.requests) ? v.requests.map(text) : []);
  const samples = lines(v.samples);
  const known = new Set(samples.map((s) => s.no));
  const rules = list(v.rules).flatMap((r): ToneRule[] => {
    const evidenceNos = nums(r.evidenceNos).filter((n) => known.has(n));
    const requestNos = nums(r.requestNos).filter((n) => n >= 1 && n <= requests.length);
    const confidence = r.confidence === 'high' || r.confidence === 'medium' ? r.confidence : 'low';
    if (!text(r.rule) || (!evidenceNos.length && !requestNos.length)) return [];
    return [{ axis: text(r.axis), axisName: text(r.axisName), side: text(r.side), sideName: text(r.sideName), rule: text(r.rule), evidenceNos, requestNos, confidence }];
  });
  const undecided = list(v.undecided).map((u): ToneUndecided => ({
    axis: text(u.axis), axisName: text(u.axisName), nos: nums(u.nos), reason: text(u.reason), ...(text(u.pastSide) ? { pastSide: text(u.pastSide) } : {}),
  }));
  return { version: 1, rules, undecided, summary: toneSummary(rules, undecided, requests), requests, samples, rejected: lines(v.rejected) };
}
