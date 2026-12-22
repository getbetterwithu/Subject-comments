import { maskNames } from '../privacy/maskNames';
import type { Outgoing, PrepareResult } from '../privacy/prepare';
import { checkWords } from '../rules/checkWords';
import { checkDraft, draftShapeErrors, draftText, isBareAnswer, type Draft, type DraftContext } from '../rules/draft';
import { charCount, flat } from '../rules/text';
import { hasBlock, type Finding } from '../rules/types';
import { PRIVATE_RULES } from '../rules/wordRules';
import { checkBanned, type BannedRule } from './banned';
import { readGrounding, readJson, readQuality, type GroundingVerdict, type QualityVerdict } from './judges';
import { flawLine, flawOfFinding, flawOfReason, knowledgeSection, prescribe, type Flaw, type FlawRecord, type FlawType, type Remedy } from './flaws';
import { fillLimits, judgeMessage, planMessage, rewriteMessage, writerMessage, type WriterInfo } from './messages';
import { buildSkeleton, checkLinks, fillEvidence, fixJudgment, judgmentShapeErrors, readPlan, type CompetencyGuide, type JudgedSentence, type SkeletonRow, type Unused } from './plan';
import { checkVoice } from './voice';
import type { JudgmentBook } from './judgments';

// 근거 정리·역량 판정 → 뼈대 → 쓰기 → 프로그램 검사, 근거 대조, 품질 심사를 동시에 → 셋 다 통과한 글만 돌려줌.
// 떨어지면 이유를 넣어 다시 쓰고, 그래도 안 되면 글 대신 선생님께 여쭐 질문을 돌려줌.

export interface AiRequest {
  role: 'plan' | 'write' | 'grounding' | 'quality';
  system: string;
  user: string;
  /** 시간이 다 되면 끊김 */
  signal: AbortSignal;
}
/** 사용자의 AI를 한 번 부르고 받은 글을 그대로 돌려줌. 어떤 AI든 이 모양이면 됨 */
export type AiCall = (req: AiRequest) => Promise<string>;

export interface VerifyInput {
  /** prepareForAi의 결과. 담임이 읽고 확인해 send가 있어야 함 */
  prepared: PrepareResult;
  info: WriterInfo;
  /** sources는 prepared.send에서 가져옴 */
  context: Omit<DraftContext, 'sources'> & { targetMin: number };
  /** 근거판정.md, 작성지침.md, 심사_근거대조.md, 심사_품질.md의 글 */
  prompts: { plan: string; write: string; grounding: string; quality: string };
  banned: readonly BannedRule[];
  /** 역량판정표.json */
  guides: readonly CompetencyGuide[];
  /** 같은 반 글들의 판단 문구 장부. 주면 다른 학생과 겹치는 판단을 고쳐 쓰게 함 */
  judgments?: JudgmentBook;
  /** 처방표.json. 첫 쓰기와 다시 쓰기에 모두 쓰임 */
  remedies?: readonly Remedy[];
  ai: AiCall;
  /** AI를 한 번 부를 때 기다리는 시간 */
  timeoutMs?: number;
}

/** 떨어질 때마다 쌓은 유형. 학생 글이 없어 기록해도 됨 */
export type VerifyResult = { flaws: FlawRecord[] } & (
  /** 셋 다 통과(또는 근거 약함 표시와 함께 제공). findings에는 주의(warn)만 있음. unused는 글에 들지 않은 근거와 이유 */
  | { status: 'passed'; text: string; draft: Draft; findings: Finding[]; writes: number; rows: SkeletonRow[]; unused: Unused[]; weak?: boolean; weakReasons?: string[] }
  /** 「근거 부족」. 떨어진 글은 돌려주지 않음 */
  | { status: 'insufficient'; reasons: string[]; questions: string[]; writes: number }
  /** 근거에 쓰면 안 되는 말이나 이름이 남아 있음. 담임이 그 칸을 고쳐야 함 */
  | { status: 'fix-source'; sources: { id: string; reason: string }[]; writes: number }
  /** AI가 답하지 않거나 답이 거듭 깨짐. 근거 탓이 아니므로 따로 알림 */
  | { status: 'failed'; stage: AiRequest['role']; writes: number }
);

/** 교사에게 묻는 선택 질문 한 줄(학생 말을 인용하지 않음) */
export const SINGLE_TEACHER_QUESTION = '이 학생에 대해 기억나는 장면이 있으면 한 줄로 적어 주세요.';

/** 다시 쓰기 횟수. 처음 쓰기까지 더하면 모두 세 번 */
export const MAX_REWRITES = 2;
const DEFAULT_TIMEOUT_MS = 300_000;

/** 답이 없거나 읽을 수 없으면 한 번만 더 물음. 그래도 안 되면 null */
async function ask<T>(ai: AiCall, req: Omit<AiRequest, 'signal'>, timeoutMs: number, read: (reply: string) => T | null): Promise<T | null> {
  for (let i = 0; i < 2; i++) {
    const stop = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          stop.abort();
          reject(new Error('시간 초과'));
        }, timeoutMs);
      });
      const got = read(await Promise.race([ai({ ...req, signal: stop.signal }), late]));
      if (got !== null) return got;
    } catch {
      // 부르기에 실패함. 오류 글에 학생 글이 들어 있을 수 있어 남기지 않음
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

/** 프로그램 검사: 이름, 민감정보, 금지어, 분량, 말끝, 인용 */
export function programCheck(draft: Draft, ctx: DraftContext, banned: readonly BannedRule[]): Finding[] {
  const blank = draft.sentences.flatMap((s, sentence): Finding[] =>
    s.text.trim() ? [] : [{ rule: 'C02', level: 'block', reason: '빈 문장이 있습니다.', basis: '운영 규칙', text: '', start: 0, end: 0, sentence }],
  );
  return [...checkDraft(draft, ctx), ...blank, ...checkBanned(draft.sentences.map((s) => s.text), banned)];
}

/**
 * 이름이나 개인 사정이 근거에도 있으면 다시 써도 나오므로 담임이 근거를 봐야 함.
 * 성적·대회와 상 같은 기재할 수 없는 사실(FACT_RULES)은 담임에게 넘기지 않음. AI가 그 사실만 빼고 다시 쓰고, 끝까지 남은 문장은 뺌.
 */
function dirtySources(findings: readonly Finding[], sources: Outgoing['sources']): { id: string; reason: string }[] {
  const out = new Map<string, { id: string; reason: string }>();
  for (const f of findings) {
    if (f.level !== 'block' || !(f.rule === 'C06' || PRIVATE_RULES.has(f.rule)) || !flat(f.text)) continue;
    for (const s of sources) if (flat(s.text).includes(flat(f.text))) out.set(`${s.id} ${f.rule}`, { id: s.id, reason: f.reason });
  }
  return [...out.values()];
}

/** 근거가 얇을 때 교사에게 묻는 질문(학생 말을 인용하지 않는 한 줄) */
function questionsFor(): string[] {
  return [SINGLE_TEACHER_QUESTION];
}

/** 글이 나오지 않으면 맡아 둔 판단 문구를 다른 학생이 쓰게 돌려놓음 */
export async function writeVerified(input: VerifyInput): Promise<VerifyResult> {
  const before = input.judgments?.entries().find((e) => e.id === input.context.selfId)?.judgments ?? [];
  let ok = false;
  try {
    const r = await writeAndCheck(input);
    ok = r.status === 'passed';
    return r;
  } finally {
    if (!ok) input.judgments?.set(input.context.selfId, before);
  }
}

async function writeAndCheck(input: VerifyInput): Promise<VerifyResult> {
  const { prepared, info, prompts, banned, guides, ai } = input;
  const send = prepared.send;
  if (!send) throw new Error('담임이 읽고 확인한 글이 없음');
  if (!banned.length) throw new Error('금지표현 목록이 비어 있음');
  if (!guides.length) throw new Error('역량판정표가 비어 있음');
  if (Object.values(prompts).some((p) => !p.trim())) throw new Error('지시문이 비어 있음');
  // 담임이 「이름 아님」으로 정한 말은 초안에서도 이름으로 보지 않음
  const kept = [...prepared.items, ...(prepared.request ? [prepared.request] : [])].flatMap((x) => x.kept.map((k) => ({ text: k.text, action: 'not-name' as const })));
  const ctx: DraftContext = { ...input.context, sources: send.sources, nameDecisions: [...(input.context.nameDecisions ?? []), ...kept], vocabulary: guides.flatMap((g) => [g.name, ...g.behaviors, g.not_this, ...g.wording_repeated, ...g.wording_once]).join('|') };
  if (info.styleSample) {
    // 본보기도 AI로 나가지만 담임이 확인한 글에는 없으므로 여기서 봄
    const names = maskNames(info.styleSample, { roster: ctx.roster, selfId: '', decisions: ctx.nameDecisions });
    if (names.masks.length || names.suspects.length || hasBlock(checkWords(info.styleSample, { stage: 'input', schoolWords: ctx.schoolWords }))) {
      throw new Error('표현 본보기에 이름이나 쓸 수 없는 말이 있음');
    }
  }
  const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const remedies = input.remedies ?? [];
  const system = fillLimits(prompts.write, input.context) + knowledgeSection(remedies);
  const flaws: FlawRecord[] = [];

  /** 근거가 얇을 때 쓰는 안전한 일반화 초안(지어내지 않고 관찰·성장 관점만 담음) */
  const weakDraft = (reasons: string[], writes: number, unused: Unused[] = []): VerifyResult => {
    const fallbackText = '학교생활에서 맡은 일과 일상을 차분히 이어 가려 노력하며, 앞으로 자신의 강점과 행동을 구체적인 장면으로 보여 줄 수 있는 발전 가능성을 지님.';
    const finalDraft: Draft = {
      status: 'ok',
      competencies: ['성실·책임'],
      sentences: [{
        role: 'strength1',
        text: fallbackText,
        sources: send.sources.slice(0, 1).map((s) => s.id),
        evidence: [],
        competency: '성실·책임',
        judgment: '',
        strength: 'once',
      } as Draft['sentences'][number] & JudgedSentence],
      missing: ['strength2', 'change', 'potential'],
      conflicts: [],
      blocked: [],
      notes: reasons,
    };
    const warn: Finding = {
      rule: 'W10',
      level: 'warn',
      reason: `근거 약함: ${reasons[0] ?? '구체적인 행동 장면이 적습니다.'} ${questionsFor()[0]}`,
      basis: '운영 규칙(근거 약함)',
      text: fallbackText,
      start: 0,
      end: fallbackText.length,
    };
    return { flaws, status: 'passed', text: fallbackText, draft: finalDraft, findings: [warn], writes, rows: [], unused, weak: true, weakReasons: reasons };
  };
  if (send.sources.every((s) => isBareAnswer(s.text))) return weakDraft(['장면이 적힌 근거가 부족합니다.'], 0, send.sources.map((s) => ({ source: s.id, reason: '행동 없음' })));
  const planReq = { role: 'plan' as const, system: prompts.plan, user: planMessage(send, info, guides) };
  let asked = false;
  const plan = await ask(ai, planReq, timeoutMs, (r) =>
    readPlan(r, send.sources, (ids) => {
      if (asked) return true;
      // 빠뜨린 번호를 알려 한 번 더 물음
      asked = true;
      planReq.user += `\n\n[앞 답에서 빠진 근거]\n${ids.join(', ')}. 이 번호까지 모두 facts나 skipped에 넣어 전체를 다시 냄.`;
      return false;
    }),
  );
  if (!plan) return { flaws: [], status: 'failed', stage: 'plan', writes: 0 };
  const { rows, spare } = buildSkeleton(plan, info.competencyOrder);
  if (!rows.length) return weakDraft(['구체적인 행동 근거가 부족합니다.', ...plan.skipped.map((s) => `${s.source}: ${s.reason}`)], 0, plan.skipped);
  const book = input.judgments;
  const me = input.context.selfId;
  const offer = (row: SkeletonRow, guide: CompetencyGuide): string[] => book!.offer(me, guide, row.strength);
  const first = writerMessage(send, info, rows, guides, book && offer);
  /** 같은 반의 다른 글과 겹치는 판단. 고쳐 쓸 차례가 남았을 때만 막고, 끝까지 겹치면 담임에게 알리기만 함 */
  const checkBook = (draft: Draft, last: boolean): Finding[] => {
    const js = (draft.sentences as (Draft['sentences'][number] & JudgedSentence)[]).map((s) => s.judgment);
    const clash = book?.claim(me, js) ?? [];
    if (last) book?.set(me, js);
    return clash.map((sentence) => {
      const { competency } = draft.sentences[sentence] as Draft['sentences'][number] & JudgedSentence;
      const row = rows.find((r) => r.competency === competency);
      const guide = guides.find((g) => g.name === competency);
      const other = !last && row && guide ? ` 이런 문구 가운데 어울리는 것으로 바꿉니다: ${offer(row, guide).join(' / ')}` : '';
      const text = js[sentence]!;
      return { rule: 'L09', level: last ? 'warn' : 'block', reason: `같은 반의 다른 글에 이미 있는 판단입니다.${other}`, basis: '운영 규칙(판단과 근거)', text, start: 0, end: text.length, sentence };
    });
  };

  let user = first;
  let feedback: string[] = [];
  const seen = new Set<FlawType>();
  /** 떨어진 이유를 적어 두고 다시 쓰기 요청을 만듦 */
  const retry = (found: readonly Flaw[], reply: string, write: number): void => {
    feedback = [...new Set(found.map(flawLine))];
    flaws.push(...found.map(({ type, by, rule }) => ({ write, type, by, ...(rule ? { rule } : {}) })));
    user = rewriteMessage(first, reply, feedback, prescribe(found, remedies, seen));
    for (const f of found) seen.add(f.type);
  };
  const shapeFlaw = (reason: string): Flaw => ({ type: '모양', by: 'program', reason });
  const passed = (draft: Draft, findings: Finding[], writes: number): VerifyResult => {
    const used = new Set(draft.sentences.flatMap((s) => s.sources));
    const dropped = new Set(rows.flatMap((r) => r.facts.map((f) => f.source)).filter((id) => !used.has(id)));
    const unused = [...plan.skipped, ...spare.filter((s) => !used.has(s.source)), ...[...dropped].map((source) => ({ source, reason: '검사에 걸려 뺌' }))];
    return { flaws, status: 'passed', text: draftText(draft), draft, findings, writes, rows, unused };
  };
  let weak = new Set<string>();
  /** 다른 글과 겹치는 것 말고는 흠이 없던 문장. 고쳐 쓰다 새 흠이 생기면 되살림 */
  const onlyClash = new Map<string, Draft['sentences'][number] & JudgedSentence>();
  /** 마지막 답을 읽을 수 없었는지. 근거가 부족한 것과 구별함 */
  let broken = false;
  for (let writes = 1; writes <= 1 + MAX_REWRITES; writes++) {
    const reply = await ask(ai, { role: 'write', system, user }, timeoutMs, (r) => (r.trim() ? r : null));
    if (reply === null) return { flaws, status: 'failed', stage: 'write', writes };

    const value = readJson(reply);
    let shape = value === undefined ? ['JSON 하나로만 내야 함'] : draftShapeErrors(value);
    if (!shape.length) shape = judgmentShapeErrors(value as Draft);
    broken = shape.length > 0;
    if (broken) {
      retry(shape.map(shapeFlaw), reply, writes);
      continue;
    }
    // 역량 목록은 문장에서, 메모와 어긋난 답은 근거 판정에서 가져옴
    const written = value as Omit<Draft, 'sentences'> & { sentences: (Draft['sentences'][number] & JudgedSentence)[] };
    const sentences = written.sentences.map((s) => fixJudgment(fillEvidence(s, rows)));
    const draft: Draft = { ...written, sentences, competencies: [...new Set(sentences.map((s) => s.competency))], conflicts: plan.conflicts };
    if (draft.status === 'blocked') {
      const known = draft.blocked.filter((b) => send.sources.some((s) => s.id === b.source));
      if (!known.length) {
        broken = true;
        retry([shapeFlaw('blocked에 받은 근거 번호와 이유를 적어야 함')], reply, writes);
        continue;
      }
      // 쓸 수 없는 사실이 섞인 근거도 그 사실만 빼면 쓸 수 있음. 다시 쓸 차례가 남았으면 담임에게 넘기지 않고 다시 쓰게 함
      if (writes <= MAX_REWRITES) {
        retry([{ type: '쓸 수 없는 내용', by: 'program', reason: `${known.map((b) => b.source).join(', ')}: 쓸 수 없는 사실(대회 결과·상·순위·성적·자격·학원 등)만 빼고, 남은 행동으로 status "ok" 글을 씀. 그 사실을 다른 말로 돌려 쓰지 않음` }], reply, writes);
        continue;
      }
      return { flaws, status: 'fix-source', sources: known.map((b) => ({ id: b.source, reason: '쓸 수 없는 내용이 남아 있는지 확인해 주세요.' })), writes };
    }
    if (draft.status === 'insufficient' || !draft.sentences.length) {
      return weakDraft(['구체적인 행동 장면이 부족해 간략한 초안으로 작성했습니다.'], writes, plan.skipped);
    }

    const material = judgeMessage(send, draft, guides);
    const [findings, grounding, quality] = await Promise.all([
      Promise.resolve().then(() => [...programCheck(draft, ctx, banned), ...checkLinks(draft, rows, guides), ...checkVoice(draft), ...checkBook(draft, writes > MAX_REWRITES)]),
      ask<GroundingVerdict>(ai, { role: 'grounding', system: prompts.grounding, user: material }, timeoutMs, (r) => readGrounding(r, draft.sentences.length)),
      ask<QualityVerdict>(ai, { role: 'quality', system: prompts.quality, user: material }, timeoutMs, readQuality),
    ]);

    const dirty = dirtySources(findings, send.sources);
    if (dirty.length) return { flaws, status: 'fix-source', sources: dirty, writes };

    const ungrounded = grounding?.sentences.filter((s) => !s.pass) ?? [];
    const shortChars = charCount(draftText(draft));
    const tooShort = writes <= MAX_REWRITES && input.context.targetMax >= 200 && shortChars < Math.floor(input.context.targetMax / 2);
    const shortFlaw: Flaw[] = tooShort
      ? [{ type: '분량' as FlawType, by: 'program', reason: `초안이 ${shortChars}자로 짧습니다. 근거 범위 안에서 ${input.context.targetMin}~${input.context.targetMax}자에 가깝게 구체적 행동과 교사의 관찰 판단을 충실히 담으세요(근거 없는 사실은 지어내지 않음).` }]
      : [];
    const hardFound = [
      ...findings.filter((f) => f.level === 'block').map(flawOfFinding),
      ...ungrounded.map((s) => flawOfReason('grounding', s.reason, s.n - 1)),
      ...(quality?.reasons ?? []).map((r) => flawOfReason('quality', r)),
    ];
    if (!hardFound.length) {
      // 심사 답이 깨졌으면 떨어진 이유가 없어도 통과시키지 않음
      if (!grounding) return { flaws, status: 'failed', stage: 'grounding', writes };
      if (!quality) return { flaws, status: 'failed', stage: 'quality', writes };
      if (!shortFlaw.length) return passed(draft, findings, writes);
    }
    const found = [...hardFound, ...shortFlaw];
    if (grounding && quality && hardFound.every((f) => f.sentence !== undefined)) {
      sentences.forEach((s, i) => {
        const mine = hardFound.filter((f) => f.sentence === i);
        if (mine.length && mine.every((f) => f.rule === 'L09')) onlyClash.set(s.competency, s);
      });
    }
    // 끝까지 걸린 문장만 빼고, 나머지가 세 검사를 모두 통과했으면 그 문장들로 글을 냄
    if (writes > MAX_REWRITES && grounding && quality && found.every((f) => f.sentence !== undefined)) {
      const bad = new Set(found.map((f) => f.sentence));
      const kept = sentences.filter((_, i) => !bad.has(i));
      const revived = sentences.flatMap((s, i) => (bad.has(i) ? (onlyClash.get(s.competency) ?? []) : s));
      flaws.push(...found.map(({ type, by, rule }) => ({ write: writes, type, by, ...(rule ? { rule } : {}) })));
      for (const some of revived.length > kept.length ? [revived, kept] : [kept]) {
        if (!some.length) continue;
        const rest: Draft = { ...draft, sentences: some, competencies: [...new Set(some.map((s) => s.competency))] };
        const again = [...programCheck(rest, ctx, banned), ...checkLinks(rest, rows, guides), ...checkVoice(rest), ...checkBook(rest, true)];
        if (!hasBlock(again)) return passed(rest, again, writes);
      }
      flaws.length -= found.length;
    }
    weak = new Set([
      ...ungrounded.flatMap((s) => draft.sentences[s.n - 1]!.sources),
      ...findings.filter((f) => f.level === 'block' && f.sentence !== undefined).flatMap((f) => draft.sentences[f.sentence!]!.sources),
    ]);
    retry(found, reply, writes);
  }
  if (broken) return { flaws, status: 'failed', stage: 'write', writes: 1 + MAX_REWRITES };
  const reasonList = feedback.length ? feedback : ['근거가 얇거나 검사 조건을 완전히 채우지 못했습니다.'];
  return weakDraft(reasonList, 1 + MAX_REWRITES, plan.skipped);
}
