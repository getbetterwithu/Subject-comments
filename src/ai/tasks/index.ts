import { AiError } from '../errors';
import type { Provider, Usage } from '../types';
import { CACHEABLE_PREFIX, type TaskDef } from './common';

export * from './common';
export * from './keywords';
export * from './virtualStudents';
export * from './sentencePair';
export * from './styleGuide';
export * from './draft';
export * from './review';

/** 작업 하나를 프로바이더로 실행. 스키마 검사와 작업별 규칙 검사를 통과해야 돌려줌. */
export async function runTask<In, Out>(
  provider: Provider,
  task: TaskDef<In, Out>,
  input: In,
): Promise<{ data: Out; usage: Usage; model: string }> {
  const req = task.build(input);
  const res = await provider.generateJSON<Out>({ ...req, cacheable: CACHEABLE_PREFIX });
  const problems = task.check?.(res.data, input) ?? [];
  if (problems.length) {
    throw new AiError('schema', `${task.name}: 응답이 규칙과 다릅니다(${problems.length}곳).`, { details: problems });
  }
  return res;
}
