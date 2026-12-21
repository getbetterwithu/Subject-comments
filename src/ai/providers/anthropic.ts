// Anthropic Messages API(공식 + 호환 게이트웨이) 어댑터.
// 공식 @anthropic-ai/sdk의 문서화된 사용법만 씀: messages.create, output_config.format(json_schema),
// output_config.effort, thinking adaptive, cache_control, 오류 클래스, beta fallbacks.

import Anthropic from '@anthropic-ai/sdk';
import { AiError, parseRetryAfter, redactAiError } from '../errors';
import { toAnthropicSchema } from '../schema';
import type { GenerateJSONParams, GenerateJSONResult, Provider, Usage } from '../types';
import { decodeStructured } from './common';

export const ANTHROPIC_MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] as const;
export type AnthropicModel = (typeof ANTHROPIC_MODELS)[number];

export const OFFICIAL_ANTHROPIC_BASE_URL = 'https://api.anthropic.com';

/** 안전 분류기 거절 시 서버가 다른 모델로 이어 쓰게 하는 베타(Haiku 5.5는 대상 아님). */
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const MODELS_WITH_FALLBACK = new Set<string>(['claude-opus-5-5', 'claude-sonnet-5-5']);

export interface AnthropicCompat {
  /** 게이트웨이가 thinking 기본값을 바꿔도 adaptive를 항상 명시해 보냄. */
  forceAdaptiveThinking?: boolean;
}

export interface AnthropicProviderOptions {
  apiKey: string;
  model: string;
  /** 비우면 공식 API. 게이트웨이는 SDK 규칙대로 이 주소 뒤에 /v1/messages가 붙음. */
  baseUrl?: string;
  /** 'x-api-key' 헤더 또는 'Authorization: Bearer'. 기본 x-api-key(공식 API 키의 공식 방식). */
  authHeader?: 'x-api-key' | 'bearer';
  compat?: AnthropicCompat;
  /** 거절 시 서버 측 대체 모델 사용. 기본: 공식 API에서 켬, 게이트웨이에서 끔. */
  refusalFallback?: boolean;
  /** 시험용 fetch 주입. */
  fetch?: typeof fetch;
  /** 요청 시간 한도(밀리초). 기본 SDK 값. */
  timeoutMs?: number;
}

function isOfficial(baseUrl: string | undefined): boolean {
  if (!baseUrl) return true;
  try {
    return new URL(baseUrl).host === 'api.anthropic.com';
  } catch {
    return false;
  }
}

export function createAnthropicClient(opts: AnthropicProviderOptions): Anthropic {
  const authHeader = opts.authHeader ?? 'x-api-key';
  return new Anthropic({
    apiKey: opts.apiKey,
    // 환경변수(ANTHROPIC_BASE_URL)를 읽지 않도록 항상 명시
    baseURL: opts.baseUrl || OFFICIAL_ANTHROPIC_BASE_URL,
    dangerouslyAllowBrowser: true,
    // 재시도는 keys.ts가 오류 표에 따라 직접 함
    maxRetries: 0,
    ...(opts.timeoutMs ? { timeout: opts.timeoutMs } : {}),
    ...(opts.fetch ? { fetch: opts.fetch } : {}),
    // 설치된 SDK(1.21)는 apiKey를 Authorization: Bearer로 보냄(client.js apiKeyAuth). x-api-key 방식이면 헤더를 바꿔 끼움
    // (defaultHeaders가 인증 헤더보다 나중에 합쳐지고, null은 그 헤더를 지움).
    ...(authHeader === 'x-api-key'
      ? { defaultHeaders: { 'x-api-key': opts.apiKey, Authorization: null } }
      : {}),
  });
}

function toUsage(u: {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
}): Usage {
  return {
    inputTokens: u.input_tokens ?? 0,
    outputTokens: u.output_tokens ?? 0,
    cacheReadTokens: u.cache_read_input_tokens ?? 0,
    cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
  };
}

const textOf = (e: Anthropic.APIError): string =>
  [e.type, e.errorCode, e.apiMessage, e.message].filter(Boolean).join(' ').toLowerCase();

/** SDK 오류 → AiError(키 순환이 쓰는 종류). secrets: 이 호출에 쓴 키(문구에서 가림) */
export function classifyAnthropicError(err: unknown, secrets: readonly (string | undefined | null)[] = []): AiError {
  if (err instanceof AiError) return secrets.length ? redactAiError(err, secrets) : err;
  if (err instanceof Anthropic.APIConnectionError) {
    return new AiError('network', '연결하지 못했습니다.', { cause: err, secrets });
  }
  if (err instanceof Anthropic.APIError) {
    const status = err.status;
    const text = textOf(err);
    const retryAfterMs = parseRetryAfter(err.headers?.get?.('retry-after'));
    const base = { status, cause: err, secrets };
    if (status === 402 || err.type === 'billing_error' || text.includes('credit balance')) {
      return new AiError('credit', '크레딧이 부족하거나 결제에 문제가 있습니다.', base);
    }
    if (status === 429) {
      if (text.includes('enforced_spend_limit_reached') || text.includes('spend limit')) {
        return new AiError('spend_limit', '월 지출 한도에 도달했습니다.', base);
      }
      return new AiError('rate_limit', '요청이 많아 잠시 막혔습니다.', { ...base, retryAfterMs });
    }
    if (status === 401 || status === 403) {
      return new AiError('invalid_key', '키가 틀렸거나 권한이 없습니다.', base);
    }
    if (status === 529 || (typeof status === 'number' && status >= 500) || status === 408) {
      return new AiError('overloaded', 'AI 서버가 일시적으로 바쁩니다.', { ...base, retryAfterMs });
    }
    if (typeof status === 'number' && status >= 400) {
      const message = err.apiMessage ?? err.message;
      const teacher = /^(?:구글|클로드|GPT) (?:사용량을 다 썼습니다|계정 확인이 필요합니다)/.test(message);
      return new AiError('bad_request', teacher ? message : `요청 오류(${status}): ${message}`, base);
    }
    return new AiError('unknown', err.message, base);
  }
  return new AiError('unknown', err instanceof Error ? err.message : String(err), { cause: err, secrets });
}

type SystemBlock = { type: 'text'; text: string; cache_control?: { type: 'ephemeral' } };

/** system 블록: 고정 지식(캐시 지점) → 작업 지시. 내용이 없는 블록은 넣지 않음 */
export function systemBlocks(cacheable: string, system: string): SystemBlock[] {
  const out: SystemBlock[] = [];
  if (cacheable.trim()) out.push({ type: 'text', text: cacheable, cache_control: { type: 'ephemeral' } });
  if (system.trim()) out.push({ type: 'text', text: system });
  return out;
}

export function createAnthropicProvider(opts: AnthropicProviderOptions): Provider {
  const client = createAnthropicClient(opts);
  const official = isOfficial(opts.baseUrl);
  const useFallback = (opts.refusalFallback ?? official) && MODELS_WITH_FALLBACK.has(opts.model);
  // Claude 5.5 계열은 thinking을 끌 수 없고 adaptive가 기본. 문서대로 adaptive를 명시해 보냄.
  // compat.forceAdaptiveThinking은 게이트웨이 설정을 기록해 두는 값으로, 꺼져 있어도 adaptive를 보냄.
  const thinking = { type: 'adaptive' as const };

  return {
    id: 'anthropic',
    model: opts.model,
    async generateJSON<T>(p: GenerateJSONParams): Promise<GenerateJSONResult<T>> {
      const sys = systemBlocks(p.cacheable, p.system);
      const body = {
        model: opts.model,
        max_tokens: p.maxTokens,
        // 고정 지식을 맨 앞에 두고 캐시 지점을 찍음 → 호출 종류가 달라도 같은 앞부분을 재사용.
        // 빈 글 블록은 API가 400으로 거절하므로 빼고 보냄(「연결 확인」은 고정 지식 없이 부름)
        ...(sys.length ? { system: sys } : {}),
        messages: [{ role: 'user' as const, content: p.user }],
        thinking,
        output_config: {
          effort: p.effort,
          format: { type: 'json_schema' as const, schema: toAnthropicSchema(p.schema) },
        },
      };

      let message: {
        content: Array<{ type: string; text?: string }>;
        stop_reason: string | null;
        stop_details: { category?: string | null; explanation?: string | null } | null;
        usage: Parameters<typeof toUsage>[0];
        model: string;
      };
      try {
        message = useFallback
          ? await client.beta.messages.create({ ...body, betas: [FALLBACK_BETA], fallbacks: 'default' })
          : await client.messages.create(body);
      } catch (err) {
        throw classifyAnthropicError(err, [opts.apiKey]);
      }

      if (message.stop_reason === 'refusal') {
        throw new AiError('refusal', 'AI가 이 요청을 거절했습니다.', {
          refusalCategory: message.stop_details?.category ?? null,
        });
      }
      if (message.stop_reason === 'max_tokens') {
        throw new AiError('max_tokens', '응답이 출력 한도에서 잘렸습니다.');
      }
      const text = message.content
        .filter((b) => b.type === 'text')
        .map((b) => b.text ?? '')
        .join('');
      const data = decodeStructured<T>(text, p.schema);
      return { data, usage: toUsage(message.usage), model: message.model };
    },
  };
}

// ── 호환 게이트웨이 설정 JSON ───────────────────────────────────────────

export interface GatewayConfig {
  /** 설정 JSON의 providers 키(예: "baze-claude"). */
  key: string;
  name: string;
  baseUrl: string;
  api: 'anthropic-messages';
  authHeader: 'bearer' | 'x-api-key';
  compat: AnthropicCompat;
  models: string[];
}

export interface ParsedProviderConfig {
  providers: GatewayConfig[];
  /** 읽었지만 쓰지 않은 항목 등 사용자에게 알릴 말. */
  warnings: string[];
}

const fail = (msg: string): never => {
  throw new AiError('bad_request', msg);
};

/**
 * 붙여 넣은 프로바이더 설정 JSON을 읽음.
 * 형식: {"providers":{"<key>":{"name","baseUrl","api":"anthropic-messages","compat":{...},"authHeader":true,"models":[{"id"}]}}}
 * authHeader: true → Authorization: Bearer, false·없음 → x-api-key.
 * 설정 안의 키 값(apiKey 등)은 읽지 않고 버림.
 */
export function parseProviderConfig(input: string | unknown): ParsedProviderConfig {
  let raw: unknown = input;
  if (typeof input === 'string') {
    try {
      raw = JSON.parse(input);
    } catch {
      fail('설정이 올바른 JSON이 아닙니다.');
    }
  }
  if (!raw || typeof raw !== 'object') fail('설정이 비어 있습니다.');
  const root = raw as Record<string, unknown>;
  const providers = root.providers;
  if (!providers || typeof providers !== 'object' || Array.isArray(providers)) {
    fail('설정에 "providers" 항목이 없습니다.');
  }
  const warnings: string[] = [];
  const out: GatewayConfig[] = [];

  for (const [key, value] of Object.entries(providers as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') fail(`"${key}" 설정이 올바르지 않습니다.`);
    const v = value as Record<string, unknown>;
    const api = v.api ?? 'anthropic-messages';
    if (api !== 'anthropic-messages') {
      warnings.push(`"${key}": 지원하지 않는 방식(${String(api)})이라 건너뜀`);
      continue;
    }
    const baseUrl = typeof v.baseUrl === 'string' ? v.baseUrl.trim() : '';
    let url: URL | undefined;
    try {
      url = new URL(baseUrl);
    } catch {
      fail(`"${key}": baseUrl이 올바른 주소가 아닙니다.`);
    }
    if (url!.protocol !== 'https:') fail(`"${key}": baseUrl은 https 주소여야 합니다.`);

    const models = Array.isArray(v.models)
      ? v.models
          .map((m) => (typeof m === 'string' ? m : m && typeof m === 'object' ? (m as { id?: unknown }).id : undefined))
          .filter((id): id is string => typeof id === 'string' && id.length > 0)
      : [];
    if (models.length === 0) fail(`"${key}": models에 모델 id가 없습니다.`);

    for (const secretField of ['apiKey', 'api_key', 'key', 'token', 'headers']) {
      if (secretField in v) warnings.push(`"${key}": "${secretField}" 항목은 저장하지 않고 버림`);
    }
    const compatRaw = v.compat && typeof v.compat === 'object' ? (v.compat as Record<string, unknown>) : {};
    out.push({
      key,
      name: typeof v.name === 'string' && v.name.trim() ? v.name.trim() : key,
      baseUrl: baseUrl.replace(/\/+$/, ''),
      api: 'anthropic-messages',
      authHeader: v.authHeader === true ? 'bearer' : 'x-api-key',
      compat: { forceAdaptiveThinking: compatRaw.forceAdaptiveThinking === true },
      models,
    });
  }
  if (out.length === 0) fail('쓸 수 있는 프로바이더 설정이 없습니다.');
  return { providers: out, warnings };
}

/** 게이트웨이 설정 + 키 + 모델 → 프로바이더. */
export function createGatewayProvider(cfg: GatewayConfig, apiKey: string, model?: string): Provider {
  const chosen = model ?? cfg.models[0];
  if (!cfg.models.includes(chosen)) fail(`"${cfg.name}"에 없는 모델입니다: ${chosen}`);
  return createAnthropicProvider({
    apiKey,
    model: chosen,
    baseUrl: cfg.baseUrl,
    authHeader: cfg.authHeader,
    compat: cfg.compat,
    refusalFallback: false,
  });
}
