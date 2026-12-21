// Gemini 어댑터. 공식 @google/genai의 Interactions API(README가 새 코드에 권하는 방식)를 씀:
// ai.interactions.create({ model, system_instruction, input, response_format, generation_config, store }).

import { GoogleGenAI } from '@google/genai';
import { AiError, parseRetryAfter, redactAiError, requestErrorText } from '../errors';
import type { Effort, GenerateJSONParams, GenerateJSONResult, Provider } from '../types';
import { decodeStructured } from './common';

/** 시험·주입용으로 필요한 만큼만 본뜬 클라이언트 모양. */
export interface GeminiLikeClient {
  interactions: {
    create(params: Record<string, unknown>): Promise<{
      status?: string;
      output_text?: string;
      model?: string;
      usage?: {
        total_input_tokens?: number;
        total_output_tokens?: number;
        total_cached_tokens?: number;
        total_thought_tokens?: number;
      };
    }>;
  };
}

export interface GeminiProviderOptions {
  apiKey: string;
  /** 모델 id. 설정 화면에서 고름(첫 판 기본값은 메인이 정함). */
  model: string;
  /** 시험용 클라이언트 주입. */
  client?: GeminiLikeClient;
}

const THINKING: Record<Effort, string> = { low: 'low', medium: 'medium', high: 'high' };

const msgOf = (err: unknown): string => {
  const e = err as { message?: unknown; error?: unknown };
  const parts = [typeof e?.message === 'string' ? e.message : ''];
  if (e?.error) parts.push(JSON.stringify(e.error));
  return parts.join(' ');
};

/** Gemini 오류 → AiError. Anthropic 표와 같은 규칙이 되도록 맞춤. */
export function classifyGeminiError(err: unknown, secrets: readonly (string | undefined | null)[] = []): AiError {
  if (err instanceof AiError) return secrets.length ? redactAiError(err, secrets) : err;
  const e = err as { status?: unknown; headers?: { get?: (k: string) => string | null } };
  const status = typeof e?.status === 'number' ? e.status : undefined;
  const text = msgOf(err);
  const lower = text.toLowerCase();
  const base = { status, cause: err, secrets };
  if (status === undefined) {
    if (/fetch|network|connection|timeout|timed out|econn|abort/i.test(text)) return new AiError('network', '연결하지 못했습니다.', base);
    return new AiError('unknown', text || '알 수 없는 오류', base);
  }
  if (status === 401 || status === 403 || (status === 400 && /api_key_invalid|api key not valid|api key expired/i.test(text))) {
    return new AiError('invalid_key', '키가 틀렸거나 권한이 없습니다.', base);
  }
  // 429를 먼저 봄: Gemini의 할당량 초과 문구는 늘 「check your plan and billing details」를 담고 있어
  // 결제 낱말로 먼저 거르면 잠깐의 요청 제한도 「크레딧 부족」으로 찍혀 키가 막힘
  if (status === 429) {
    // RetryInfo.retryDelay("12s") 또는 retry-after 헤더
    const delay = /retry ?delay"?\s*[:=]\s*"?(\d+(?:\.\d+)?)s/i.exec(text) ?? /retry in (\d+(?:\.\d+)?)s/i.exec(text);
    const retryAfterMs = delay ? Math.round(Number(delay[1]) * 1000) : parseRetryAfter(e.headers?.get?.('retry-after'));
    if (/per[ _-]?day|daily|spend|budget/i.test(text)) {
      return new AiError('spend_limit', '할당량(일·월 한도)에 도달했습니다.', base);
    }
    return new AiError('rate_limit', '요청이 많아 잠시 막혔습니다.', { ...base, retryAfterMs });
  }
  if (status === 402 || /billing|prepay|credit/.test(lower)) {
    return new AiError('credit', '크레딧이 부족하거나 결제에 문제가 있습니다.', base);
  }
  if (status >= 500 || status === 408) return new AiError('overloaded', 'AI 서버가 일시적으로 바쁩니다.', base);
  return new AiError('bad_request', requestErrorText(text), base);
}

export function createGeminiProvider(opts: GeminiProviderOptions): Provider {
  const client: GeminiLikeClient = opts.client ?? (new GoogleGenAI({ apiKey: opts.apiKey }) as unknown as GeminiLikeClient);
  return {
    id: 'gemini',
    model: opts.model,
    async generateJSON<T>(p: GenerateJSONParams): Promise<GenerateJSONResult<T>> {
      let res: Awaited<ReturnType<GeminiLikeClient['interactions']['create']>>;
      try {
        res = await client.interactions.create({
          model: opts.model,
          // 고정 지식을 맨 앞에 둬 Gemini 암묵 캐시가 같은 앞부분을 재사용하게 함
          system_instruction: [p.cacheable, p.system].filter((t) => t.trim()).join('\n\n'),
          input: p.user,
          response_format: { type: 'text', mime_type: 'application/json', schema: p.schema },
          generation_config: { max_output_tokens: p.maxTokens, thinking_level: THINKING[p.effort] },
          // 학생 자료를 Google 쪽에 보관하지 않음
          store: false,
        });
      } catch (err) {
        throw classifyGeminiError(err, [opts.apiKey]);
      }
      if (res.status === 'incomplete') throw new AiError('max_tokens', '응답이 출력 한도에서 잘렸습니다.');
      if (res.status && res.status !== 'completed') {
        throw new AiError(res.status === 'failed' && !res.output_text ? 'refusal' : 'unknown', `응답 상태: ${res.status}`);
      }
      const data = decodeStructured<T>(res.output_text, p.schema);
      const u = res.usage ?? {};
      return {
        data,
        model: res.model ?? opts.model,
        usage: {
          inputTokens: u.total_input_tokens ?? 0,
          outputTokens: (u.total_output_tokens ?? 0) + (u.total_thought_tokens ?? 0),
          cacheReadTokens: u.total_cached_tokens ?? 0,
          cacheWriteTokens: 0,
        },
      };
    },
  };
}
