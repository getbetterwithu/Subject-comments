// tone-cli.mjs의 본체. 이 컴퓨터에 로그인된 claude 명령으로 실제 모델을 부름(앱과 같은 작업 정의를 그대로 씀).
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { claudeBackend } from '../../../skills/seteuk-studio/scripts/backends/claude';
import { AiError } from '../../../src/ai/errors';
import { parseJsonText, trimToMaxItems, validateSchema } from '../../../src/ai/schema';
import {
  type DraftInput, type TaskDef, type ToneDecision, type ToneDecisionInput, type ToneDecisionRaw, type TonePair, type TonePairsInput, type TonePreviewInput,
  addToneRequest, draftTask, draftText, finalizeToneDecision, finalizeTonePairs, int, obj, renderToneDecision, runTask, str,
  toneDecisionTask, tonePairsTask, tonePreviewTask, tonePreviewText,
} from '../../../src/ai/tasks';
import { type Provider, emptyUsage } from '../../../src/ai/types';

const MODEL = process.env.TONE_MODEL || 'claude-opus-5-5';
const LOG = process.env.TONE_CALL_LOG;
/** 한 작업이 부를 수 있는 횟수를 줄일 때(시험용) */
const ATTEMPTS = Number(process.env.TONE_MAX_ATTEMPTS || 0) || undefined;
const MAX = Number(process.env.TONE_MAX_CALLS || 30);

const callCount = (): number => (LOG && existsSync(LOG) ? readFileSync(LOG, 'utf8').split('\n').filter(Boolean).length : 0);

function provider(task: string): Provider {
  return {
    id: 'anthropic',
    model: MODEL,
    async generateJSON<T>(p: Parameters<Provider['generateJSON']>[0]) {
      if (callCount() >= MAX) throw new Error(`부르는 횟수가 ${MAX}번에 닿아 멈춤`);
      if (LOG) appendFileSync(LOG, `${JSON.stringify({ at: new Date().toISOString(), task, effort: p.effort, again: /## 앞 응답을 받지 않은 까닭[^\n]*\n([\s\S]*?)(?:\n\n##|$)/.exec(p.user)?.[1] })}\n`);
      const text = await claudeBackend.run({
        model: MODEL, system: `${p.cacheable}\n\n${p.system}`, user: p.user, schema: p.schema, effort: p.effort, timeoutMs: 10 * 60_000,
      });
      const parsed = parseJsonText(text);
      if (!parsed.ok) throw new AiError('schema', parsed.error);
      const data = trimToMaxItems(p.schema, parsed.value);
      const errors = validateSchema(p.schema, data);
      if (errors.length) throw new AiError('schema', '형식이 맞지 않음', { details: errors });
      return { data: data as T, usage: emptyUsage(), model: MODEL };
    },
  };
}

async function call<I, O>(task: TaskDef<I, O>, input: I): Promise<{ data: O; warnings: string[] }> {
  try {
    return await runTask(provider(task.name), task, input, { maxAttempts: ATTEMPTS });
  } catch (e) {
    if (e instanceof AiError) throw new Error(`${e.message} ${(e.details ?? []).join(' / ')}`);
    throw e;
  }
}

/** 처음 보는 쌍에서 이 선생님이 고를 쪽 맞히기(판단이 맞는지 재는 시험용. 앱에는 없음) */
interface ChooseInput { decision: ToneDecision; pairs: TonePair[] }
interface ChooseOutput { answers: { no: number; why: string; picked: 'a' | 'b' }[] }
const chooseTask: TaskDef<ChooseInput, ChooseOutput> = {
  name: 'toneChoose',
  retryOnCheck: 1,
  build: (input) => ({
    effort: 'high',
    maxTokens: 6000,
    schema: obj({ answers: { type: 'array', items: obj({ no: int, why: str, picked: { type: 'string', enum: ['a', 'b'] } }) } }),
    system: `# 작업: 이 선생님이라면 어느 문장을 고를지 맞히기

- 쌍마다 두 문장을 맞대어 실제로 달라진 곳을 모두 찾고, 그 차이를 다루는 규칙을 적용해 이 선생님이 고를 쪽을 정한다.
- 규칙 둘이 서로 다른 쪽을 가리키면 확신이 높은 규칙을 따른다. 정하지 않은 것만 다르면 고른 문장들과 더 닮은 쪽을 고른다.
- 네 자신의 취향으로 더 좋은 문장을 고르지 않는다.
- why에 어떤 차이를 어떤 규칙으로 판단했는지 한 줄로 쓴 뒤 picked를 정한다.`,
    user: `## 이 선생님의 말투\n${renderToneDecision(input.decision)}\n\n## 고른 문장 원문\n${input.decision.samples.map((s) => s.text).join('\n')}\n\n## 버린 문장 원문\n${input.decision.rejected.map((s) => s.text).join('\n')}\n\n## 맞힐 쌍\n${input.pairs
      .map((p) => `${p.no}번\n  a: ${p.a}\n  b: ${p.b}`).join('\n')}`,
  }),
  check: (out, input) => input.pairs.filter((p) => !out.answers.some((a) => a.no === p.no)).map((p) => `${p.no}번 답이 없음`),
};

async function decide(input: ToneDecisionInput): Promise<unknown> {
  const { data, warnings } = await call<ToneDecisionInput, ToneDecisionRaw>(toneDecisionTask, input);
  const { decision, dropped } = finalizeToneDecision(input, data);
  return { decision, dropped, warnings, raw: data, rendered: renderToneDecision(decision) };
}

async function preview(input: TonePreviewInput): Promise<unknown> {
  const { data, warnings } = await call(tonePreviewTask, input);
  return { text: tonePreviewText(data), sentences: data.sentences, warnings };
}

export async function runTone(cmd: string, input: unknown): Promise<unknown> {
  switch (cmd) {
    case 'prompt': {
      const { task, input: x } = input as { task: string; input: never };
      const def = [tonePairsTask, toneDecisionTask, tonePreviewTask, draftTask].find((t) => t.name === task) as TaskDef<never, unknown> | undefined;
      if (!def) throw new Error(`모르는 작업: ${task}`);
      return def.build(x);
    }
    case 'pairs': {
      const x = input as TonePairsInput;
      const { data, warnings } = await call(tonePairsTask, x);
      return { ...finalizeTonePairs(x, data), warnings, raw: data };
    }
    case 'finalize': {
      // 받아 둔 답(raw)을 부르지 않고 다시 맞추어 봄
      const { input: x, raw } = input as { input: TonePairsInput; raw: never };
      return finalizeTonePairs(x, raw);
    }
    case 'decide':
      return decide(input as ToneDecisionInput);
    case 'choose':
      return (await call(chooseTask, input as ChooseInput)).data;
    case 'preview':
      return preview(input as TonePreviewInput);
    case 'correct': {
      // 말로 고침 → 요청에 쌓음 → 다시 결정 → 미리보기
      const { decide: d, correction, preview: p } = input as { decide: ToneDecisionInput; correction: string; preview: Omit<TonePreviewInput, 'tone'> };
      const next = { ...d, requests: addToneRequest(d.requests, correction) };
      const r = (await decide(next)) as { decision: ToneDecision };
      return { decided: r, preview: await preview({ ...p, tone: r.decision }) };
    }
    case 'draft': {
      const { data, warnings } = await call(draftTask, input as DraftInput);
      return { text: draftText(data), data, warnings };
    }
    default:
      throw new Error(`모르는 명령: ${cmd}`);
  }
}
