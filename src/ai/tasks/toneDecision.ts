// 말투 결정(접수19): 고른 것과 버린 것, 예전에 쓴 글, 선생님이 말로 고친 것 → 근거가 붙은 말투 규칙.
// 코드가 센 결과가 판정이고, AI는 두 문장의 차이를 읽고 규칙을 풀어 쓰는 일을 맡음.
// AI 답은 finalizeToneDecision을 거쳐야 쓸 수 있음: 근거 없는 규칙, 엇갈린 축의 규칙, 지어낸 인용은 여기서 버림.

import { plainWords } from '../../rules/bannedWords';
import {
  type SchoolInfo, type TaskDef, type WritingMode, cleanList, int, modeName, modeTerms, normalize, obj, renderRequests, str, strArr,
} from './common';
import {
  type AxisTally, type ToneDecision, type TonePair, type TonePick, type ToneReading, type ToneRule, type ToneUndecided,
  TONE_AXES, answeredPairs, axisName, codeReadings, isToneAxisId, measurePicks, ownToneSamples, pastTargets, sideHow, sideName, tallyReadings, toneSummary,
} from './tone';

export interface ToneDecisionInput {
  mode: WritingMode;
  subjectName: string;
  /** 학교급·학년(모르면 없음). 중학교면 맨 앞 고정 문서가 중학교 기재요령이 됨 */
  school?: SchoolInfo;
  pairs: TonePair[];
  picks: TonePick[];
  /** 선생님이 예전에 쓴 글(선택, 이름을 가린 글) */
  pastWritings?: string[];
  /** 선생님이 말로 고친 것 전부(오래된 것 → 최신) */
  requests?: string[];
}

export interface ToneDecisionRaw {
  readings: { no: number; axis: string; picked: string; other: string }[];
  rules: { axis: string; side: string; rule: string; evidence: { no: number; quote: string }[] }[];
  past: { axis: string; side: string; quotes: string[] }[];
  requestRules: { requestNo: number; rule: string; axis: string; side: string }[];
}

export const toneDecisionSchema = obj({
  readings: { type: 'array', items: obj({ no: int, axis: str, picked: str, other: str }) },
  rules: { type: 'array', items: obj({ axis: str, side: str, rule: str, evidence: { type: 'array', items: obj({ no: int, quote: str }) } }) },
  past: { type: 'array', items: obj({ axis: str, side: str, quotes: strArr }) },
  requestRules: { type: 'array', items: obj({ requestNo: int, rule: str, axis: str, side: str }) },
});

/** 축과 관계없이 여러 문제에서 찾은 공통점은 이만큼의 문제에서 보여야 받음 */
export const MIN_COMMON_EVIDENCE = 3;
export const MAX_COMMON_RULES = 2;
/** 예전 글이 어느 쪽인지 말하려면 원문 인용이 이만큼 맞아야 함 */
const MIN_PAST_QUOTES = 2;

const requestsOf = (input: ToneDecisionInput): string[] => cleanList(input.requests);

/** 앱이 만든 문제가 아니라 AI가 읽어야 하는 문제 번호 */
function unreadNos(input: ToneDecisionInput): number[] {
  const known = new Set(codeReadings(input.pairs, input.picks).map((r) => r.no));
  return answeredPairs(input.pairs, input.picks).filter((p) => !known.has(p.no)).map((p) => p.no);
}

/** 코드가 읽은 것 + 나머지 문제는 AI가 읽은 것(축 이름표는 문제에 적힌 그대로 되돌림) */
function allReadings(input: ToneDecisionInput, raw: ToneDecisionRaw): ToneReading[] {
  const label = new Map(answeredPairs(input.pairs, input.picks).map((p) => [p.no, p.axis] as const));
  const need = new Set(unreadNos(input));
  const fromAi = raw.readings.flatMap((r): ToneReading[] => {
    if (!need.delete(r.no)) return [];
    const picked = normalize(r.picked);
    const other = normalize(r.other);
    return picked && picked !== other ? [{ no: r.no, axis: label.get(r.no)!, picked, other }] : [];
  });
  return [...codeReadings(input.pairs, input.picks), ...fromAi].sort((a, b) => a.no - b.no);
}

const nosText = (nos: readonly number[]): string => nos.map((n) => `${n}번`).join(', ');

function tallyLine(t: AxisTally): string {
  const sides = t.sides.map((s) => `「${sideName(t.axis, s.side)}」 ${s.nos.length}번(${nosText(s.nos)})`).join(', ');
  const ratio = t.sides.length ? `${t.sides[0]!.nos.length}:${t.sides[1]?.nos.length ?? 0}` : '0:0';
  const verdict = t.winner === undefined
    ? `약함·엇갈림(${ratio}) → 정하지 않음`
    : `${sideName(t.axis, t.winner)} 쪽(${t.result === 'once' ? '한 번만 물음' : `확정 ${ratio}`}) [axis: ${t.axis}, side: ${t.winner}]`;
  return `- ${axisName(t.axis)}: ${sides} → ${verdict}`;
}

export const toneDecisionTask: TaskDef<ToneDecisionInput, ToneDecisionRaw> = {
  name: 'toneDecision',
  clean: (o) => ({ ...o, rules: o.rules.map((r) => ({ ...r, rule: plainWords(r.rule, true) })), requestRules: o.requestRules.map((r) => ({ ...r, rule: plainWords(r.rule, true) })) }),
  retryOnCheck: 1,
  build: (input) => {
    const answered = answeredPairs(input.pairs, input.picks);
    const known = codeReadings(input.pairs, input.picks);
    const tallies = tallyReadings(known);
    const nameOf = new Map(known.map((r) => [r.no, axisName(r.axis)] as const));
    const unread = unreadNos(input);
    const past = cleanList(input.pastWritings);
    const mt = modeTerms(input.mode);
    return {
      // 학급마다 한 번(고칠 때마다 한 번)뿐이고 모든 학생의 초안이 이 답을 따르므로 가장 깊이 생각하게 함
      effort: 'high',
      maxTokens: 16000,
      schema: toneDecisionSchema,
      system: `# 작업: 선생님의 말투 결정

선생님이 거의 같은 두 문장 가운데 하나씩 골랐다. 고른 문장과 버린 문장을 비교하여, 이 선생님이 바라는 ${modeName(input.mode, input.subjectName, input.school)}의 말투를 규칙으로 적는다. 이 규칙은 모든 학생의 초안에서 글의 경향으로 쓰이므로, 없는 규칙을 하나 지어내면 초안 전체가 어긋난다. 확실하지 않으면 적지 않는 것이 옳다.

## readings: 두 문장의 차이 읽기
- 「읽을 문제」에 적힌 번호마다 하나씩 쓴다. 그 밖의 문제는 코드가 이미 읽었으므로 쓰지 않는다. 읽을 문제가 없으면 빈 목록.
- 두 문장을 어절 단위로 맞대어 실제로 달라진 곳을 찾고, 고른 쪽의 특징을 picked에, 버린 쪽의 특징을 other에 짧은 이름(2~12자)으로 쓴다. axis에는 문제에 적힌 축 이름표를 그대로 옮긴다.
- 축 이름표가 같은 문제끼리는 반드시 같은 두 이름만 쓴다. 이름표에 두 쪽의 이름이 이미 들어 있으면 그 이름을 쓴다. 이름표는 무엇을 비교하는지만 알려 주므로, 어느 쪽을 골랐는지는 문장을 보고 판단한다.
- 같은 축의 문제에서 선생님이 서로 다른 쪽을 골랐으면 다른 대로 쓴다. 맞추려고 고치지 않는다.

## rules: 말투 규칙
- 한쪽으로 정해진 축마다 규칙을 하나씩 쓴다. 코드가 센 축은 센 결과에 적힌 axis와 side를, 읽을 문제의 축은 축 이름표와 picked에 쓴 이름을 그대로 쓴다.
- 고른 것이 엇갈린 축은 규칙을 쓰지 않는다. 코드가 센 결과와 다른 쪽으로 쓰지도 않는다.
- rule은 초안을 쓰는 사람에게 주는 지시 한두 문장이다. 고른 문장과 버린 문장의 차이에서 눈으로 확인되는 것만, 바로 따라 할 수 있게 구체적으로 쓴다. 본보기 문장의 소재나 내용은 옮기지 않는다.
- 무엇을 앞에 두는지 정한 규칙이면 차례만 적는다. 두 부분을 잇는 말이나 문장 틀까지 정해 주면 모든 학생의 문장이 같은 꼴이 된다.
- 문장 틀을 정해 주지 말고 어느 쪽을 좋아하는지를 적는다. 「『~한 근거로 ~을 제시함』 꼴로 쓴다」가 아니라 「판단을 먼저 말하고 근거를 뒤에 둔다」처럼 쓴다. 서술어를 고른 차이이면 「그 행위를 했을 때 「풀이함」이라는 말을 고른다」처럼 그 행위가 있을 때로 한정한다.
- 두 문장에서 똑같은 부분은 고른 이유가 아니므로 규칙에 넣지 않는다. 한 규칙에는 그 축 하나만 적는다(순서 규칙에 끝맺음을, 역량 규칙에 문장 길이를 섞지 않는다). 얼마나 자주 쓸지는 두 문장으로 알 수 없으므로 「모든 문장에서」, 「반드시」 같은 빈도를 붙이지 않는다.
- rule은 「~한다」, 「~하지 않는다」 꼴의 평서문으로 쓴다.
- 문장에 나타나지 않은 버릇(예: 어려움을 따로 한 문장으로 쓰기, 변화를 반드시 넣기, 첫 문장의 모양)은 적지 않는다.
- evidence에는 근거가 된 문제 번호(no)와, 그 문제에서 고른 문장에만 있고 버린 문장에는 없는 부분을 글자 그대로(quote, 2~20자) 옮긴다. 순서나 문장 나누기처럼 따올 글자가 없으면 quote를 빈 문자열로 둔다.
- 축과 관계없이 문제 ${MIN_COMMON_EVIDENCE}개 이상에서 똑같이 되풀이되는 공통점이 있으면 axis와 side를 빈 문자열로 두고 규칙으로 적을 수 있다(많아야 ${MAX_COMMON_RULES}개). 이때는 quote가 꼭 있어야 한다. 이미 적은 축의 규칙과 같은 말이면 적지 않는다. 대개는 없다.

## past: 예전에 쓴 글
- 예전에 쓴 글이 이번에 물은 축의 어느 쪽인지 뚜렷하면, axis와 side(규칙에 쓰는 값과 같게)와 그 증거가 되는 구절을 글자 그대로 두 개 이상(quotes) 적는다. 뚜렷하지 않거나 글이 없으면 빈 목록.
- 예전 글에 있는 학교 이름, 학생 이름, 대회 이름은 옮기지 않는다.

## requestRules: 선생님이 말로 고친 것
- 요청마다 하나씩 쓴다. rule에는 앞으로 모든 ${mt.record} 문장에서 지킬 지시로 옮긴다. 요청에 없는 뜻을 보태지 않는다.
- 요청이 이번에 물은 축에서 어느 쪽인지 분명히 말하면(예: 「드러남으로 끝내지 마세요」는 끝맺음에서 한 일로 맺기) 그 axis와 side를 적는다. 이때는 고른 결과보다 요청이 앞선다. 그 축을 한쪽으로 정하지 말고 섞어 달라는 뜻이면 side에 none을 적는다. 어느 축인지 분명하지 않으면 둘 다 빈 문자열.
- 요청이 없으면 빈 목록.`,
      user: [
        `## 고른 결과(${answered.length}문제)\n${answered
          .map((p) => `${p.no}번 [축: ${nameOf.get(p.no) ?? p.axis}]\n  고른 문장: ${p.chosen}\n  버린 문장: ${p.rejected}`).join('\n')}`,
        tallies.length ? `## 코드가 센 결과(이 판정을 그대로 따를 것)\n${tallies.map(tallyLine).join('\n')}` : '',
        tallies.length
          ? `## axis와 side에 쓸 수 있는 값\n${tallies.map((t) => (isToneAxisId(t.axis) ? `- ${t.axis}(${axisName(t.axis)}): ${TONE_AXES[t.axis].sides.map((s) => `${s.id}(${s.name})`).join(', ')}` : '')).join('\n')}`
          : '',
        `## 읽을 문제\n${unread.length ? nosText(unread) : '(없음)'}`,
        `## 코드가 잰 값(참고)\n${measurePicks(answered).map((l) => `- ${l}`).join('\n') || '(없음)'}`,
        `## 예전에 쓴 글\n${past.length ? past.map((w, i) => `<글 ${i + 1}>\n${w}`).join('\n\n') : '(없음)'}`,
        `## 선생님이 말로 고친 것(1번이 가장 오래됨)\n${renderRequests(requestsOf(input))}`,
        ownToneSamples(input.picks).length
          ? `## 선생님이 직접 쓴 문장(말투 예시, 축 집계에서 제외됨)\n${ownToneSamples(input.picks).map((o) => `- ${o.no}번: ${o.text}`).join('\n')}`
          : '',
      ].filter(Boolean).join('\n\n'),
    };
  },
  softCheck: (out, input) => {
    const fix: string[] = [];
    const readings = allReadings(input, out);
    const got = new Set(readings.map((r) => r.no));
    for (const no of unreadNos(input)) if (!got.has(no)) fix.push(`${no}번의 readings가 없거나 picked와 other가 같음`);
    const names = new Map<string, Set<string>>();
    for (const r of readings) names.set(r.axis, (names.get(r.axis) ?? new Set<string>()).add(r.picked).add(r.other));
    for (const [axis, set] of names) if (set.size > 2) fix.push(`축 「${axis}」의 이름이 ${set.size}가지(${[...set].join(', ')}) — 두 이름만 쓸 것`);
    return { fix, note: [] };
  },
};

const COUNTED_AXES = new Set(['ending', 'join', 'focus', 'modifier']);

/**
 * AI 답(raw)을 코드가 센 결과와 맞추어 결정으로 만듦. raw가 null이면(AI를 못 부르면) 코드가 센 것만으로 결정함.
 * dropped: 받지 않은 규칙과 이유(기록용)
 */
export function finalizeToneDecision(input: ToneDecisionInput, raw: ToneDecisionRaw | null): { decision: ToneDecision; dropped: string[] } {
  const r0: ToneDecisionRaw = raw ?? { readings: [], rules: [], past: [], requestRules: [] };
  const answered = answeredPairs(input.pairs, input.picks);
  const byNo = new Map(answered.map((p) => [p.no, p] as const));
  const requests = requestsOf(input);
  const readings = allReadings(input, r0);
  const tallies = tallyReadings(readings);
  const rules: ToneRule[] = [];
  const undecided: ToneUndecided[] = [];
  const dropped: string[] = [];

  // 예전 글: 셀 수 있는 축은 코드가 센 것만, 나머지는 원문 인용이 두 개 이상 맞는 것만
  const pastText = cleanList(input.pastWritings).map(normalize);
  const pastSide = new Map<string, string>(Object.entries(pastTargets(input.pastWritings ?? [])));
  for (const p of r0.past) {
    const axis = p.axis.trim();
    const real = new Set(p.quotes.map(normalize).filter((q) => q.length >= 4 && pastText.some((t) => t.includes(q))));
    if (!COUNTED_AXES.has(axis) && real.size >= MIN_PAST_QUOTES) pastSide.set(axis, normalize(p.side));
  }

  // 말로 고친 것이 어느 축을 가리키면 고른 결과를 덮음(뒤 요청이 앞섬)
  const sidesOf = new Map<string, Set<string>>();
  for (const r of readings) sidesOf.set(r.axis, (sidesOf.get(r.axis) ?? new Set<string>()).add(r.picked).add(r.other));
  const validSide = (axis: string, side: string): boolean =>
    side === 'none' || (isToneAxisId(axis) ? TONE_AXES[axis].sides.some((s) => s.id === side) : !!sidesOf.get(axis)?.has(side));
  const asks = r0.requestRules
    .map((q) => ({ no: q.requestNo, rule: normalize(q.rule), axis: q.axis.trim(), side: normalize(q.side) }))
    .filter((q) => q.no >= 1 && q.no <= requests.length)
    .sort((a, b) => a.no - b.no);
  const override = new Map<string, (typeof asks)[number]>();
  for (const q of asks) if (q.axis && validSide(q.axis, q.side)) override.set(q.axis, q);
  const seenAsk = new Set<number>();
  for (const q of asks) {
    const o = q.axis ? override.get(q.axis) : undefined;
    // 뒤 요청에 밀린 것은 규칙으로 되살리지 않음(원문은 requests에 남음)
    if (seenAsk.has(q.no) || (o && o !== q)) continue;
    seenAsk.add(q.no);
    const on = o && o.side !== 'none';
    if (!on && !q.rule) continue;
    rules.push({
      axis: on ? q.axis : '', axisName: on ? axisName(q.axis) : '', side: on ? q.side : '', sideName: on ? sideName(q.axis, q.side) : '',
      rule: q.rule || sideHow(q.axis, q.side),
      evidenceNos: on ? tallies.find((t) => t.axis === q.axis)?.sides.find((s) => s.side === q.side)?.nos ?? [] : [],
      requestNos: [q.no], confidence: 'high',
    });
  }

  for (const t of tallies) {
    const o = override.get(t.axis);
    if (o && o.side !== 'none') continue;
    const past = pastSide.get(t.axis);
    if (o || t.winner === undefined) {
      undecided.push({
        axis: t.axis, axisName: axisName(t.axis), nos: t.nos,
        reason: o ? '한쪽으로 정하지 말라고 하심' : t.sides.map((s) => `${nosText(s.nos)}은 「${sideName(t.axis, s.side)}」`).join(', '),
        ...(past && !o ? { pastSide: past } : {}),
      });
      continue;
    }
    const side = t.winner;
    const mine = r0.rules.find((r) => r.axis.trim() === t.axis && normalize(r.side) === side && r.rule.trim() && r.evidence.some((e) => t.winnerNos.includes(e.no)));
    rules.push({
      axis: t.axis, axisName: axisName(t.axis), side, sideName: sideName(t.axis, side),
      rule: mine ? normalize(mine.rule) : sideHow(t.axis, side),
      evidenceNos: t.winnerNos, requestNos: [],
      confidence: t.result === 'agree' ? 'high' : t.result === 'lean' || past === side ? 'medium' : 'low',
    });
  }
  for (const p of answered) {
    if (!readings.some((r) => r.no === p.no)) undecided.push({ axis: p.axis, axisName: p.axis, nos: [p.no], reason: '두 문장의 차이를 읽지 못함' });
  }

  let common = 0;
  for (const r of r0.rules) {
    const axis = r.axis.trim();
    const what = normalize(r.rule);
    if (axis) {
      const t = tallies.find((x) => x.axis === axis);
      if (!t) dropped.push(`묻지 않은 축 「${axis}」의 규칙: ${what}`);
      else if (t.winner === undefined) dropped.push(`엇갈린 축 「${axisName(axis)}」의 규칙: ${what}`);
      else if (t.winner !== normalize(r.side)) dropped.push(`센 결과와 다른 쪽의 규칙(${axisName(axis)}): ${what}`);
      else if (!r.evidence.some((e) => t.winnerNos.includes(e.no))) dropped.push(`근거 번호가 없는 규칙(${axisName(axis)}): ${what}`);
      continue;
    }
    // 여러 문제의 공통점: 인용이 고른 문장에만 있는지 하나씩 확인
    const nos = [...new Set(r.evidence.filter((e) => {
      const p = byNo.get(e.no);
      const q = normalize(e.quote);
      return !!p && q.length >= 2 && p.chosen.includes(q) && !p.rejected.includes(q);
    }).map((e) => e.no))].sort((a, b) => a - b);
    if (!what || nos.length < MIN_COMMON_EVIDENCE || common >= MAX_COMMON_RULES) {
      dropped.push(`근거가 모자란 공통점: ${what}`);
      continue;
    }
    common++;
    rules.push({ axis: '', axisName: '', side: '', sideName: '', rule: what, evidenceNos: nos, requestNos: [], confidence: 'medium' });
  }

  return {
    decision: {
      version: 1, rules, undecided, summary: toneSummary(rules, undecided, requests), requests,
      samples: [...answered.map((p) => ({ no: p.no, text: p.chosen })), ...ownToneSamples(input.picks)].sort((a, b) => a.no - b.no),
      rejected: answered.map((p) => ({ no: p.no, text: p.rejected })),
    },
    dropped,
  };
}
