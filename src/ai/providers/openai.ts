// GPT 어댑터 자리(다음 판). 지금은 호출하면 미구현 오류.

import { AiError } from '../errors';
import type { GenerateJSONResult, Provider } from '../types';

export function createOpenAIProvider(opts: { apiKey: string; model: string }): Provider {
  return {
    id: 'openai',
    model: opts.model,
    async generateJSON<T>(): Promise<GenerateJSONResult<T>> {
      throw new AiError('not_implemented', 'GPT 연결은 다음 판에서 지원합니다.');
    },
  };
}
