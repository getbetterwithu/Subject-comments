import type { Outgoing } from '../privacy/prepare';
import type { Draft } from '../rules/draft';
import { flat } from '../rules/text';
import type { CompetencyGuide, JudgedSentence, SkeletonRow } from './plan';
import { voiceHint } from './voice';

// AI에 보내는 글을 만듦. 학생 글은 prepareForAi의 send에서만 옴.

export interface WriterInfo {
  grade: number;
  /** 담임이 정한 역량 순서. 없으면 빈 배열 */
  competencyOrder?: readonly string[];
  /** 설문 문항과 이어진 역량. 예: { q1: ['성실·책임'] } */
  itemCompetencies?: Readonly<Record<string, readonly string[]>>;
  /** 담임이 확정한 예시 글 */
  styleSample?: string;
  judgmentSide?: import('../ai/tone').JudgmentSide;
  /** 학생이 적은 1인 1역(이름을 가린 뒤). 설문 문항으로 물었으면 고른 항목에 있으므로 없음 */
  role?: string;
  /** 반 안에서 이 학생의 차례. 한 번 한 일의 판단 자리를 학생마다 엇갈리게 해 첫 문장 틀이 반 전체에 몰리지 않게 함 */
  variant?: number;
}

/** 1인 1역 줄. 장면을 알아보는 데만 쓰고 이 줄만으로 문장을 만들지 않게 함 */
const roleLine = (info: WriterInfo): string[] =>
  info.role ? [`[1인 1역]\n${flat(info.role)}\n(학생이 적은 학급 역할. 고른 항목에 이 역할로 한 일이 있을 때 그 장면을 알아보는 데만 쓴다. 이 줄만으로 문장을 만들지 않는다.)`] : [];

export interface Limits {
  targetMin: number;
  targetMax: number;
  remainingBytes: number;
}

/** 작성지침의 {{목표_최소}} 같은 자리를 채움. 모르는 자리가 남으면 오류 */
export function fillLimits(system: string, limits: Limits): string {
  const out = system
    .replaceAll('{{목표_최소}}', String(limits.targetMin))
    .replaceAll('{{목표_최대}}', String(limits.targetMax))
    .replaceAll('{{상한_바이트}}', String(limits.remainingBytes));
  const left = /\{\{[^{}]*\}\}/.exec(out);
  if (left) throw new Error(`작성지침에 채우지 못한 자리가 있음: ${left[0]}`);
  return out;
}

const sourceLines = (sources: Outgoing['sources'], info: WriterInfo, memo: boolean): string =>
  sources
    .filter((s) => s.id.startsWith('M') === memo)
    .map((s) => `${s.id}${memo ? '' : ` (${(info.itemCompetencies?.[s.id] ?? []).join(', ') || '정해진 역량 없음'})`} ${flat(s.text)}`)
    .join('\n') || '없음';

/** 근거 판정 AI가 받는 글. 고른 근거 전부와 역량 6묶음의 기준 */
export function planMessage(send: Outgoing, info: WriterInfo, guides: readonly CompetencyGuide[]): string {
  return [
    `[역량 판정 기준]\n${guides.map((g) => `- ${g.name}: ${g.behaviors.join(' / ')} (구별: ${g.not_this})`).join('\n')}`,
    `[고른 항목]\n${sourceLines(send.sources, info, false)}`,
    `[담임 메모]\n${sourceLines(send.sources, info, true)}`,
    ...roleLine(info),
  ].join('\n\n');
}

const TERM = (month: number): string => (month <= 2 ? '학년 말' : month <= 7 ? '1학기' : month === 8 ? '' : '2학기');
/** 근거에 적힌 달을 학기로 어떻게 바꿀지 */
function termHint(text: string): string {
  const xs = [...text.matchAll(/(?<!\d)(1[0-2]|[1-9])월(?![가-힣]*요일)/g)].map((m) => `${m[0]}은 ${TERM(Number(m[1])) ? `「${TERM(Number(m[1]))}」로 씀` : '쓰지 않음'}`);
  return xs.length ? `\n   때: ${[...new Set(xs)].join(', ')}` : '';
}

/** 판단 문구의 꼴. front: 「~학생으로,」, manner: 「~태도로」(둘 다 앞에 두고 행동으로 맺음), tail: 「~모습을 (꾸준히) 보임」(행동 뒤에 맺음) */
type Form = 'front' | 'manner' | 'tail';
export const formOf = (wording: string): Form => (/(?:모습|태도)[을를]\s(?:꾸준히\s)?보임$/.test(flat(wording)) ? 'tail' : /태도로$/.test(flat(wording)) ? 'manner' : 'front');

const PLACE: Record<'repeated' | 'once', Record<Form, string>> = {
  repeated: {
    front: '판단 문구의 「~학생으로」 꼴을 앞에 두고 쉼표 뒤에 행동으로 맺음',
    manner: '판단 문구의 「~태도로」 꼴을 앞에 두고 바로 이어 행동으로 맺음',
    tail: '행동을 앞에 두고 판단 문구의 「~모습을 꾸준히 보임」 꼴로 맺음',
  },
  once: {
    front: '판단을 앞에 「~하는 태도로」로 짧게 두고 바로 이어 행동으로 맺음. 「~하려는 마음이 있어」처럼 속마음을 행동의 원인으로 세우지 않음',
    manner: '판단을 앞에 「~하는 태도로」로 짧게 두고 바로 이어 행동으로 맺음. 「~하려는 마음이 있어」처럼 속마음을 행동의 원인으로 세우지 않음',
    tail: '행동을 앞에 두고 「~하는 모습을 보임」으로 맺음',
  },
};

/**
 * 줄마다 판단을 둘 자리와 보여 줄 판단 문구. 반복한 일은 받은 문구의 첫 꼴을 따르므로 학생마다 첫 문장 틀이 달라짐.
 * 한 학생 안에서도 반복한 일의 꼴을 되도록 겹치지 않게 하고(「~학생으로」 세 번 같은 글), 「보임」으로 맺는 줄이 셋 이어지지 않게 함(L05).
 * 「~모습을 보임」으로 맺는 줄은 한 학생에 한 줄을 목표로 함(작업군51 B2). 나머지 줄은 판단을 앞에 짧게 두고 한 일로 맺음.
 * 한 번 한 일은 반 안의 차례에 따라 「~모습을 보임」으로 맺거나 「~태도로」를 앞에 둠. 첫 문장이 「~모습을 보임」에 몰리지 않게(속마음을 원인으로 세우는 꼴은 쓰지 않음)
 */
function placesOf(rows: readonly SkeletonRow[], givens: readonly string[][], variant = 0, side?: WriterInfo['judgmentSide']): { place: string; given: string[] }[] {
  const tails: boolean[] = [];
  const used = new Set<Form>();
  let once = Math.abs(Math.trunc(variant)) % 2;
  return rows.map((r, i) => {
    const given = givens[i] ?? [];
    const noTail = i >= 2 && tails[i - 1]! && tails[i - 2]!;
    const hadTail = tails.some(Boolean);
    let form: Form;
    if (r.strength === 'repeated') {
      const allowed = given.map(formOf).filter((f) => !noTail || f !== 'tail');
      // 이미 「~보임」으로 맺은 줄이 있으면 다른 꼴을 먼저 고름. 다른 꼴이 없을 때만 다시 씀
      const ranked = hadTail ? [...allowed.filter((f) => f !== 'tail'), ...allowed.filter((f) => f === 'tail')] : allowed;
      const preferred = side ? ranked.filter((f) => side === 'back' ? f === 'tail' : f !== 'tail') : [];
      form = preferred.find((f) => !used.has(f)) ?? preferred[0] ?? ranked.find((f) => !used.has(f)) ?? ranked[0] ?? 'front';
      used.add(form);
    } else {
      form = noTail || hadTail || once++ % 2 ? 'manner' : 'tail';
    }
    tails.push(form === 'tail');
    const fit = [...given.filter((w) => formOf(w) === form), ...given.filter((w) => formOf(w) !== form)];
    return { place: PLACE[r.strength][form], given: fit };
  });
}

const NAMES = { repeated: '반복', once: '한 번' } as const;

/** 쓰는 AI가 받는 글. 뼈대에 든 근거만 보냄 */
export function writerMessage(send: Outgoing, info: WriterInfo, rows: readonly SkeletonRow[], guides: readonly CompetencyGuide[], offer?: (row: SkeletonRow, guide: CompetencyGuide) => string[]): string {
  const facts = rows.flatMap((r) => r.facts);
  const sources = send.sources
    .filter((s) => facts.some((f) => f.source === s.id))
    .map((s) => ({ id: s.id, text: facts.filter((f) => f.source === s.id).map((f) => (f.context ? `${f.context} … ${f.quote}` : f.quote)).join(' / ') }));
  const givens = rows.map((row) => {
    const g = guides.find((x) => x.name === row.competency);
    return g ? (offer?.(row, g) ?? (row.strength === 'repeated' ? g.wording_repeated : g.wording_once)) : [];
  });
  const places = placesOf(rows, givens, info.variant, info.judgmentSide);
  const chosen = guides.flatMap((g) => {
    const at = rows.findIndex((r) => r.competency === g.name);
    return at < 0 ? [] : [{ ...g, given: places[at]!.given }];
  });
  return [
    `[학년] ${info.grade}학년\n[역량 순서] ${info.competencyOrder?.join(', ') || '없음'}`,
    `[쓸 수 있는 역량 이름]\n${rows.map((r) => r.competency).join(', ')}`,
    `[역량 판정 기준]\n${chosen.map((g) => `- ${g.name}: ${g.behaviors.join(' / ')} (구별: ${g.not_this})\n  판단 문구: ${g.given.join(' / ')}`).join('\n')}`,
    `[고른 항목]\n${sourceLines(sources, info, false)}`,
    `[담임 메모]\n${sourceLines(sources, info, true)}`,
    ...roleLine(info),
    [
      '[뼈대]',
      '1~3단계는 끝났다. 아래 줄마다 한 문장씩, 적힌 역량과 세기와 근거로만 쓴다. 줄을 더하거나 합치지 않는다.',
      '판정 기준의 문구는 붙일 문장이 아니라 고를 후보다. 앞에 적힌 것부터 이 학생이 한 일에 어울리는지 보고, 어울리는 말로 짧게 다듬는다. 「배려하는 모습」처럼 역량 이름만 말하지 말고 어떤 배려였는지 드러낸다. 역량을 나타내는 낱말은 남기고, 근거에 없는 정도나 사실은 더하지 않는다.',
      '문구 속 행동 말(듣다, 점검하다, 예의, 해결책 같은 말)이 이 학생의 근거에 없으면 그 문구를 쓰지 않는다. 어울리는 문구가 없으면 판단 없이 한 일로 맺고 judgment는 빈 글("")로 둔다. 판단을 억지로 붙이지 않는다.',
      '「~하는 모습을 보임」은 한 글에 한 번까지만 쓴다. 나머지 문장은 한 일 자체로 맺는다(~함, ~찾음, ~고침). 「돋보임」처럼 부풀린 끝말은 쓰지 않는다.',
      '교사가 학생을 보고 쓴 글이다. 학생이 느끼거나 생각한 말을 그대로 옮기지 않고 겉으로 보인 모습과 행동으로 쓴다.',
      '누구에게, 어디서, 무엇을 했는지 문장만 읽고 알 수 있어야 한다. 괄호 안은 때와 상대를 알려 주는 앞말이니 문장에 살린다.',
      ...rows.map((r, i) => `${i + 1}. ${r.competency} · ${NAMES[r.strength]}(${r.strength}) · 근거 ${[...new Set(r.facts.map((f) => f.source))].join(', ')}\n${r.facts.map((f) => `   ${f.context ? `(${f.context}) ` : ''}「${f.quote}」${f.strength === r.strength ? '' : ` (${NAMES[f.strength]} 한 일)`}`).join('\n')}\n   자리: ${places[i]!.place}${termHint(r.facts.map((f) => f.quote).join(' '))}${voiceHint(r.facts.map((f) => f.quote).join(' '))}`),
    ].join('\n'),
    `[말투 본보기]\n${flat(info.styleSample ?? '') || '없음'}`,
    `[담임의 추가 요청]\n${flat(send.request) || '없음'}`,
  ].join('\n\n');
}

/** 떨어진 이유를 붙인 다시 쓰기 요청 */
export function rewriteMessage(first: string, previous: string, feedback: readonly string[], remedies: readonly string[] = []): string {
  return [
    first,
    `[앞서 낸 답]\n${previous}`,
    `[고칠 점]\n${feedback.map((f) => `- ${f}`).join('\n')}`,
    ...(remedies.length ? [`[고치는 법]\n보기의 낱말과 장면은 가져오지 않는다.\n${remedies.map((r) => `- ${r}`).join('\n')}`] : []),
    [
      '고칠 점에 적힌 문장만 고친다. 나머지 문장은 글자 그대로 둔다.',
      '근거에 없이 덧붙인 내용은 다른 말로 바꾸지 말고 뺀다. 뺀 뒤 문장이 남지 않으면 문장을 지우고 missing에 적는다.',
      '글을 늘리지 않는다. 남는 문장이 하나도 없으면 status를 insufficient로 한다.',
      '같은 JSON 모양으로 전체를 다시 낸다.',
    ].join('\n'),
  ].join('\n\n');
}

/** 두 심사가 받는 글. 문장 번호는 1부터 */
export function judgeMessage(send: Outgoing, draft: Draft, guides: readonly CompetencyGuide[]): string {
  const judged = draft.sentences as (Draft['sentences'][number] & JudgedSentence)[];
  return JSON.stringify(
    {
      sources: send.sources,
      competencies: guides.filter((g) => judged.some((s) => s.competency === g.name)).map(({ name, behaviors, not_this }) => ({ name, behaviors, not_this })),
      sentences: judged.map((s, i) => ({ n: i + 1, text: s.text, sources: s.sources, competency: s.competency, judgment: s.judgment, strength: s.strength })),
    },
    null,
    2,
  );
}
