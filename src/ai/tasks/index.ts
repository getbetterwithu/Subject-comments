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

/** 작업 하나를 프로바이더로 실행. 스키마 검사와 작업별 규칙 검사를 통과해야 돌려줌. */
export async function runTask<In, Out>(
  provider: Provider,
  task: TaskDef<In, Out>,
  input: In,
): Promise<{ data: Out; usage: Usage; model: string }> {
  const req = task.build(input);
  const retries = Math.max(0, task.retryOnCheck ?? 0);
  // 응답 모양(개수 등)이 안 맞으면 규칙 검사 재시도와 별도로 최소 한 번은 까닭을 알려 다시 받음
  const attempts = Math.max(retries, 1) + 1;
  const usage = emptyUsage();
  let problems: string[] = [];
  for (let attempt = 0; attempt < attempts; attempt++) {
    const user = attempt === 0
      ? req.user
      : `${req.user}\n\n## 앞 응답을 받지 않은 까닭(이번에는 모두 고쳐서 낼 것)\n${problems.map((p) => `- ${p}`).join('\n')}`;
    let res: Awaited<ReturnType<typeof provider.generateJSON<Out>>>;
    try {
      res = await provider.generateJSON<Out>({ ...req, user, cacheable: CACHEABLE_PREFIX });
    } catch (err) {
      if (err instanceof AiError && err.kind === 'schema' && attempt < attempts - 1) {
        problems = err.details?.length ? err.details : [err.message];
        continue;
      }
      throw err;
    }
    addUsage(usage, res.usage);
    problems = task.check?.(res.data, input) ?? [];
    if (!problems.length) return { ...res, usage };
    if (attempt >= retries) break;
  }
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
