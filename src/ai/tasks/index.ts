import { AiError } from '../errors';
import { emptyUsage, type Provider, type Usage } from '../types';
import { CACHEABLE_PREFIX, CHECK_FAILED_MESSAGE, type TaskDef } from './common';

export * from './common';
export * from './keywords';
export * from './virtualStudents';
export * from './sentencePair';
export * from './styleGuide';
export * from './draft';
export * from './review';
export * from './columnRoles';

/**
 * 작업 하나를 프로바이더로 실행. 스키마 검사와 작업별 규칙 검사(check)를 통과해야 돌려줌.
 * softCheck가 있는 작업은 품질 사유로도 다시 요청하되, 한도를 다 써도 남으면 받고 warnings에 담음.
 */
/** 이 작업 하나가 프로바이더를 부를 수 있는 최대 횟수(첫 요청 + 다시 요청). 형식 오류 때 최소 한 번은 다시 받음 */
export function maxAttempts(task: Pick<TaskDef<unknown, unknown>, 'retryOnCheck'>): number {
  return Math.max(Math.max(0, task.retryOnCheck ?? 0), 1) + 1;
}

export async function runTask<In, Out>(
  provider: Provider,
  task: TaskDef<In, Out>,
  input: In,
  opts: { maxAttempts?: number } = {},
): Promise<{ data: Out; usage: Usage; model: string; warnings: string[] }> {
  const req = task.build(input);
  // 호출한 쪽이 남은 예산으로 줄일 수 있음(최소 1번)
  const attempts = Math.max(1, Math.min(maxAttempts(task), opts.maxAttempts ?? Infinity));
  // 규칙 검사(check·softCheck)로 다시 요청하는 횟수. 형식 오류(schema)는 attempts 안에서 따로 다시 받음
  const retries = Math.min(Math.max(0, task.retryOnCheck ?? 0), attempts - 1);
  const usage = emptyUsage();
  let problems: string[] = [];
  let previous: { data: Out } | undefined;
  // check는 통과했지만 품질 사유가 남은 가장 최근 응답(뒤 시도가 형식 오류로 끝나도 이것은 받을 수 있음)
  let fallback: { res: { data: Out; model: string }; warnings: string[] } | undefined;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const note = previous && task.retryNote ? `\n\n${task.retryNote(previous.data, problems)}` : '';
    const user = attempt === 0
      ? req.user
      : `${req.user}\n\n## 앞 응답을 받지 않은 까닭(이번에는 모두 고쳐서 낼 것)\n${problems.map((p) => `- ${p}`).join('\n')}${note}`;
    let res: Awaited<ReturnType<typeof provider.generateJSON<Out>>>;
    try {
      res = await provider.generateJSON<Out>({ ...req, user, cacheable: CACHEABLE_PREFIX });
    } catch (err) {
      if (err instanceof AiError && err.kind === 'schema' && attempt < attempts - 1) {
        problems = err.details?.length ? err.details : [err.message];
        previous = undefined;
        continue;
      }
      throw err;
    }
    addUsage(usage, res.usage);
    const hard = task.check?.(res.data, input) ?? [];
    const soft = task.softCheck?.(res.data, input) ?? { fix: [], note: [] };
    previous = { data: res.data };
    problems = [...hard, ...soft.fix];
    if (!problems.length) return { ...res, usage, warnings: soft.note };
    if (!hard.length) fallback = { res, warnings: [...soft.fix, ...soft.note] };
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
