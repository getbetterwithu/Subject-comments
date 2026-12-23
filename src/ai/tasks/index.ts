import { AiError, type AiErrorKind } from '../errors';
import { emptyUsage, type Provider, type Usage } from '../types';
import { CHECK_FAILED_MESSAGE, cacheablePrefix, schoolOfInput, type SoftProblems, type TaskDef } from './common';

export * from './common';
export * from './keywords';
export * from './virtualStudents';
export * from './sentencePair';
export * from './styleGuide';
export * from './draft';
export * from './review';
export * from './columnRoles';
export * from './tone';
export * from './tonePairs';
export * from './toneDecision';
export * from './tonePreview';
export * from './staged';
export * from './twoCall';
export * from './unitQuestions';

/**
 * 작업 하나를 프로바이더로 실행. 스키마 검사와 작업별 규칙 검사(check)를 통과해야 돌려줌.
 * softCheck가 있는 작업은 품질 사유로도 다시 요청하되, 한도를 다 써도 남으면 받고 warnings에 담음.
 */
/** 이 작업 하나가 프로바이더를 부를 수 있는 최대 횟수(첫 요청 + 다시 요청). 형식 오류 때 최소 한 번은 다시 받음 */
export function maxAttempts(task: Pick<TaskDef<unknown, unknown>, 'retryOnCheck'>): number {
  return Math.max(Math.max(0, task.retryOnCheck ?? 0), 1) + 1;
}

/** 다시 쓰는 호출이 실패해 먼저 받은 글을 그대로 낼 때 warnings 맨 앞에 붙는 말(작업 표가 이 말로 알아봄) */
export const UNPOLISHED_NOTE = '다시 다듬지 못한 초안';

/** 한도·통신·형식 문제면 먼저 받은 글을 살림. 거절, 잘못된 키나 요청, 멈춤(abort)은 살리지 않음 */
const RESCUE_KINDS: ReadonlySet<AiErrorKind> = new Set(['credit', 'spend_limit', 'rate_limit', 'overloaded', 'network', 'max_tokens', 'schema']);
export const canRescue = (err: unknown): err is AiError =>
  err instanceof AiError && RESCUE_KINDS.has(err.kind) && !/abort/i.test(`${err.message} ${String(err.cause ?? '')}`);

export async function runTask<In, Out>(
  provider: Provider,
  task: TaskDef<In, Out>,
  input: In,
  opts: { maxAttempts?: number } = {},
): Promise<{ data: Out; usage: Usage; model: string; warnings: string[]; rescued?: AiError }> {
  const req = task.build(input);
  // 맨 앞 고정 문서: 작업이 정한 것이 없으면 학교급에 맞는 기재요령(중학교면 중학교 발췌, 고등학교·모름이면 예전 그대로)
  const cacheable = task.prefix ?? cacheablePrefix(schoolOfInput(input)?.level);
  // 호출한 쪽이 남은 예산으로 줄일 수 있음(최소 1번)
  const attempts = Math.max(1, Math.min(maxAttempts(task), opts.maxAttempts ?? Infinity));
  // 규칙 검사(check·softCheck)로 다시 요청하는 횟수. 형식 오류(schema)는 attempts 안에서 따로 다시 받음
  const retries = Math.min(Math.max(0, task.retryOnCheck ?? 0), attempts - 1);
  const usage = emptyUsage();
  let problems: string[] = [];
  let previous: { data: Out } | undefined;
  // check는 통과했지만 품질 사유가 남은 가장 최근 응답(뒤 시도가 형식 오류로 끝나도 이것은 받을 수 있음)
  let fallback: { res: { data: Out; model: string }; warnings: string[]; clean: boolean } | undefined;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const note = previous && task.retryNote ? `\n\n${task.retryNote(previous.data, problems)}` : '';
    const user = attempt === 0
      ? req.user
      : `${req.user}\n\n## 앞 응답을 받지 않은 이유(이번에는 모두 고쳐서 낼 것)\n${problems.map((p) => `- ${p}`).join('\n')}${note}`;
    let res: Awaited<ReturnType<typeof provider.generateJSON<Out>>>;
    try {
      res = await provider.generateJSON<Out>({ ...req, user, cacheable });
    } catch (err) {
      if (err instanceof AiError && err.kind === 'schema' && attempt < attempts - 1) {
        problems = err.details?.length ? err.details : [err.message];
        previous = undefined;
        continue;
      }
      // 먼저 받은 쓸 만한 글이 있으면(형식·필수 검사는 통과한 것) 버리지 않음. 쓸 수 없는 말이 든 글인지는 부른 쪽이 rescued를 보고 한 번 더 거름
      if (fallback && canRescue(err)) return { ...fallback.res, usage, warnings: [UNPOLISHED_NOTE, ...fallback.warnings], rescued: err };
      throw err;
    }
    addUsage(usage, res.usage);
    if (task.clean) res = { ...res, data: task.clean(res.data) };
    const hard = task.check?.(res.data, input) ?? [];
    const soft: SoftProblems = task.softCheck?.(res.data, input) ?? { fix: [], note: [] };
    const once = soft.once ?? [];
    previous = { data: res.data };
    problems = [...hard, ...soft.fix];
    // 276a #2: 다시 받은 응답이 비었는데 앞 응답은 check를 통과하고 비지 않았으면 앞 응답을 씀(10108·10117: 다시 받은 빈 장면이 앞 장면을 덮음)
    if (!hard.length && fallback && task.isEmpty?.(res.data) && !task.isEmpty(fallback.res.data)) break;
    if (!problems.length && (!once.length || attempt > 0)) return { ...res, usage, warnings: [...once, ...soft.note] };
    // 말투만 어긋났던 앞 응답이 있는데 다시 받은 것이 더 나쁘면, 또 부르지 않고 앞 응답을 받음
    if (fallback?.clean) break;
    if (!hard.length) fallback = { res, warnings: [...problems, ...once, ...soft.note], clean: !problems.length };
    problems = [...problems, ...once];
    if (attempt >= retries) break;
  }
  if (fallback) return { ...fallback.res, usage, warnings: fallback.warnings };
  // 선생님에게 보이는 문장. 무엇이 걸렸는지는 details에 남김
  const message = task.failMessage?.(problems) ?? CHECK_FAILED_MESSAGE;
  throw new AiError('schema', message, { details: problems });
}

function addUsage(sum: Usage, u: Usage): void {
  sum.inputTokens += u.inputTokens;
  sum.outputTokens += u.outputTokens;
  sum.cacheReadTokens += u.cacheReadTokens;
  sum.cacheWriteTokens += u.cacheWriteTokens;
}
