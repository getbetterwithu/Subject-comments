// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  AiError, createAnthropicProvider, createGatewayProvider, createGeminiProvider, createOpenAIProvider,
  detectProvider, maskKey, parseProviderConfig, classifyGeminiError,
} from '../../src/ai';
import { FAKE_ANT_KEY, anthropicError, anthropicMessage, mockFetch } from './helpers';

const schema = {
  type: 'object',
  properties: { items: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 2 } },
  required: ['items'],
  additionalProperties: false,
};
const params = { system: '작업', cacheable: '지식', user: '자료', schema, effort: 'low' as const, maxTokens: 1000 };

describe('키 판별', () => {
  it('앞부분으로 프로바이더를 고름', () => {
    expect(detectProvider('sk-ant-api03-abc')).toEqual({ provider: 'anthropic', ready: true });
    expect(detectProvider('  AIzaSyabc ')).toEqual({ provider: 'gemini', ready: true });
    expect(detectProvider('sk-proj-abc')).toEqual({ provider: 'openai', ready: false });
    expect(detectProvider('sk-abc')).toEqual({ provider: 'openai', ready: false });
    expect(detectProvider('baze_abc')).toEqual({ provider: null, ready: false });
  });
  it('가림은 끝 4자리만', () => {
    expect(maskKey(FAKE_ANT_KEY)).toBe('…1234');
  });
});

describe('설정 JSON 읽기', () => {
  const sample =
    '{"providers":{"baze-claude":{"name":"BAZE Claude","baseUrl":"https://api.baze.co/v1/gateway/claude","api":"anthropic-messages","compat":{"forceAdaptiveThinking":true},"authHeader":true,"models":[{"id":"claude-sonnet-5-5"},{"id":"claude-haiku-5-5"}]}}}';
  it('예시 설정을 읽음', () => {
    const { providers, warnings } = parseProviderConfig(sample);
    expect(warnings).toEqual([]);
    expect(providers).toEqual([
      {
        key: 'baze-claude',
        name: 'BAZE Claude',
        baseUrl: 'https://api.baze.co/v1/gateway/claude',
        api: 'anthropic-messages',
        authHeader: 'bearer',
        compat: { forceAdaptiveThinking: true },
        models: ['claude-sonnet-5-5', 'claude-haiku-5-5'],
      },
    ]);
  });
  it('authHeader가 없으면 x-api-key, 키 항목은 버리고 알림', () => {
    const { providers, warnings } = parseProviderConfig({
      providers: { g: { baseUrl: 'https://gw.example.com/', models: ['claude-opus-5-5'], apiKey: 'secret' } },
    });
    expect(providers[0].authHeader).toBe('x-api-key');
    expect(providers[0].baseUrl).toBe('https://gw.example.com');
    expect(JSON.stringify(providers)).not.toContain('secret');
    expect(warnings[0]).toContain('apiKey');
  });
  it('잘못된 설정은 한국어 오류', () => {
    expect(() => parseProviderConfig('{')).toThrow('JSON');
    expect(() => parseProviderConfig({ providers: { a: { baseUrl: 'http://x.com', models: ['m'] } } })).toThrow('https');
    expect(() => parseProviderConfig({ providers: { a: { baseUrl: 'https://x.com', models: [] } } })).toThrow('모델');
  });
});

describe('Anthropic 어댑터', () => {
  it('공식 API: 요청 모양(모델, adaptive, effort, json_schema, 캐시, 거절 대체)과 사용량', async () => {
    const m = mockFetch([{ status: 200, body: anthropicMessage('{"items":["가","나"]}') }]);
    const p = createAnthropicProvider({ apiKey: FAKE_ANT_KEY, model: 'claude-sonnet-5-5', fetch: m.fetch });
    const res = await p.generateJSON<{ items: string[] }>(params);
    expect(res.data.items).toEqual(['가', '나']);
    expect(res.usage).toEqual({ inputTokens: 100, outputTokens: 50, cacheReadTokens: 80, cacheWriteTokens: 0 });
    const req = m.calls[0];
    expect(req.url).toMatch(/^https:\/\/api\.anthropic\.com\/v1\/messages/);
    expect(req.body.model).toBe('claude-sonnet-5-5');
    expect(req.body.thinking).toEqual({ type: 'adaptive' });
    const oc = req.body.output_config as { effort: string; format: { type: string; schema: Record<string, unknown> } };
    expect(oc.effort).toBe('low');
    expect(oc.format.type).toBe('json_schema');
    // Anthropic이 받지 않는 개수 제약은 빼고 보냄
    expect(JSON.stringify(oc.format.schema)).not.toContain('minItems');
    expect('output_format' in req.body).toBe(false);
    const system = req.body.system as { text: string; cache_control?: unknown }[];
    expect(system[0]).toEqual({ type: 'text', text: '지식', cache_control: { type: 'ephemeral' } });
    expect(system[1].text).toBe('작업');
    expect(req.body.fallbacks).toBe('default');
    expect(req.headers['anthropic-beta']).toContain('server-side-fallback-2026-07-01');
    expect(req.headers['anthropic-dangerous-direct-browser-access']).toBe('true');
    // 공식 주소: 일반 API 키는 x-api-key 헤더로만
    expect(req.headers['x-api-key']).toBe(FAKE_ANT_KEY);
    expect(req.headers.authorization).toBeUndefined();
  });

  it('빈 고정 지식·빈 지시는 system 블록으로 보내지 않음(API가 빈 글 블록을 400으로 거절)', async () => {
    const m = mockFetch([
      { status: 200, body: anthropicMessage('{"items":["가","나"]}') },
      { status: 200, body: anthropicMessage('{"items":["가","나"]}') },
    ]);
    const p = createAnthropicProvider({ apiKey: FAKE_ANT_KEY, model: 'claude-sonnet-5-5', fetch: m.fetch });
    await p.generateJSON({ ...params, cacheable: '' });
    const system = m.calls[0].body.system as { text: string; cache_control?: unknown }[];
    expect(system).toEqual([{ type: 'text', text: '작업' }]);
    await p.generateJSON({ ...params, cacheable: '  ', system: '' });
    expect('system' in m.calls[1].body).toBe(false);
  });

  it('Haiku는 대체 모델 설정 없이 일반 경로', async () => {
    const m = mockFetch([{ status: 200, body: anthropicMessage('{"items":["가","나"]}') }]);
    const p = createAnthropicProvider({ apiKey: FAKE_ANT_KEY, model: 'claude-haiku-5-5', fetch: m.fetch });
    await p.generateJSON(params);
    expect(m.calls[0].body.fallbacks).toBeUndefined();
  });

  it('거절(stop_reason refusal)은 AiError refusal과 분류', async () => {
    const m = mockFetch([
      { status: 200, body: anthropicMessage('', { stop_reason: 'refusal', content: [], stop_details: { type: 'refusal', category: 'cyber', explanation: null } }) },
    ]);
    const p = createAnthropicProvider({ apiKey: FAKE_ANT_KEY, model: 'claude-opus-5-5', fetch: m.fetch });
    const err = await p.generateJSON(params).catch((e) => e);
    expect(err).toBeInstanceOf(AiError);
    expect(err.kind).toBe('refusal');
    expect(err.refusalCategory).toBe('cyber');
  });

  it('max_tokens로 잘리면 max_tokens 오류', async () => {
    const m = mockFetch([{ status: 200, body: anthropicMessage('{"items":["가"', { stop_reason: 'max_tokens' }) }]);
    const p = createAnthropicProvider({ apiKey: FAKE_ANT_KEY, model: 'claude-opus-5-5', fetch: m.fetch });
    expect((await p.generateJSON(params).catch((e) => e)).kind).toBe('max_tokens');
  });

  it('스키마와 다른 응답은 schema 오류(로컬에서 개수까지 검사)', async () => {
    const m = mockFetch([{ status: 200, body: anthropicMessage('{"items":["가"]}') }]);
    const p = createAnthropicProvider({ apiKey: FAKE_ANT_KEY, model: 'claude-opus-5-5', fetch: m.fetch });
    const err = await p.generateJSON(params).catch((e) => e);
    expect(err.kind).toBe('schema');
    expect(err.details[0]).toContain('최소 2개');
  });

  it.each([
    [anthropicError(402, 'billing_error', 'Your credit balance is too low'), 'credit'],
    [anthropicError(400, 'invalid_request_error', 'Your credit balance is too low to access the API'), 'credit'],
    [anthropicError(429, 'rate_limit_error', 'enforced_spend_limit_reached'), 'spend_limit'],
    [anthropicError(429, 'rate_limit_error', 'Too many requests', { 'retry-after': '3' }), 'rate_limit'],
    [anthropicError(401, 'authentication_error', 'invalid x-api-key'), 'invalid_key'],
    [anthropicError(403, 'permission_error', 'no access'), 'invalid_key'],
    [anthropicError(529, 'overloaded_error', 'Overloaded'), 'overloaded'],
    [anthropicError(500, 'api_error', 'Internal'), 'overloaded'],
    [anthropicError(400, 'invalid_request_error', 'bad field'), 'bad_request'],
  ])('HTTP 오류 분류 %#', async (reply, kind) => {
    const m = mockFetch([reply]);
    const p = createAnthropicProvider({ apiKey: FAKE_ANT_KEY, model: 'claude-opus-5-5', fetch: m.fetch });
    const err = await p.generateJSON(params).catch((e) => e);
    expect(err.kind).toBe(kind);
    if (kind === 'rate_limit') expect(err.retryAfterMs).toBe(3000);
    expect(m.calls.length).toBe(1); // SDK 자체 재시도 없음(순환 모듈이 맡음)
  });
});

describe('게이트웨이 헤더', () => {
  const ok = () => mockFetch([{ status: 200, body: anthropicMessage('{"items":["가","나"]}') }]);
  it('authHeader:true → Authorization Bearer, x-api-key 없음, 대체 모델 끔', async () => {
    const m = ok();
    const p = createAnthropicProvider({
      apiKey: 'gw-key-0000aaaa', model: 'claude-sonnet-5-5', baseUrl: 'https://api.baze.co/v1/gateway/claude',
      authHeader: 'bearer', refusalFallback: false, fetch: m.fetch,
    });
    await p.generateJSON(params);
    expect(m.calls[0].url).toBe('https://api.baze.co/v1/gateway/claude/v1/messages');
    expect(m.calls[0].headers.authorization).toBe('Bearer gw-key-0000aaaa');
    expect(m.calls[0].headers['x-api-key']).toBeUndefined();
    expect(m.calls[0].body.fallbacks).toBeUndefined();
  });
  it('x-api-key 방식 → x-api-key만, Authorization 없음', async () => {
    const m = ok();
    const p = createAnthropicProvider({
      apiKey: 'gw-key-0000bbbb', model: 'claude-sonnet-5-5', baseUrl: 'https://gw.example.com', authHeader: 'x-api-key', fetch: m.fetch,
    });
    await p.generateJSON(params);
    expect(m.calls[0].headers['x-api-key']).toBe('gw-key-0000bbbb');
    expect(m.calls[0].headers.authorization).toBeUndefined();
  });
  it('설정 JSON → 게이트웨이 프로바이더, 없는 모델은 거부', () => {
    const { providers } = parseProviderConfig({
      providers: { b: { baseUrl: 'https://gw.example.com', authHeader: true, models: [{ id: 'claude-haiku-5-5' }] } },
    });
    expect(createGatewayProvider(providers[0], 'k').model).toBe('claude-haiku-5-5');
    expect(() => createGatewayProvider(providers[0], 'k', 'claude-opus-5-5')).toThrow('없는 모델');
  });
});

describe('Gemini 어댑터', () => {
  it('Interactions 요청 모양과 결과', async () => {
    const seen: Record<string, unknown>[] = [];
    const client = {
      interactions: {
        create: async (p: Record<string, unknown>) => {
          seen.push(p);
          return { status: 'completed', output_text: '{"items":["가","나"]}', usage: { total_input_tokens: 10, total_output_tokens: 5, total_thought_tokens: 3, total_cached_tokens: 7 } };
        },
      },
    };
    const p = createGeminiProvider({ apiKey: 'AIzaTEST', model: 'gemini-test', client });
    const res = await p.generateJSON(params);
    expect(res.data).toEqual({ items: ['가', '나'] });
    expect(res.usage).toEqual({ inputTokens: 10, outputTokens: 8, cacheReadTokens: 7, cacheWriteTokens: 0 });
    expect(seen[0]).toMatchObject({
      model: 'gemini-test',
      system_instruction: '지식\n\n작업',
      input: '자료',
      response_format: { type: 'text', mime_type: 'application/json', schema },
      generation_config: { max_output_tokens: 1000, thinking_level: 'low' },
      store: false,
    });
  });
  it('오류 분류', () => {
    expect(classifyGeminiError({ status: 400, message: 'API key not valid. Please pass a valid API key.' }).kind).toBe('invalid_key');
    expect(classifyGeminiError({ status: 403, message: 'PERMISSION_DENIED' }).kind).toBe('invalid_key');
    expect(classifyGeminiError({ status: 429, message: 'Quota exceeded for metric generate_requests_per_day' }).kind).toBe('spend_limit');
    const rl = classifyGeminiError({ status: 429, message: 'RESOURCE_EXHAUSTED "retryDelay": "4s"' });
    expect(rl.kind).toBe('rate_limit');
    expect(rl.retryAfterMs).toBe(4000);
    expect(classifyGeminiError({ status: 503, message: 'UNAVAILABLE' }).kind).toBe('overloaded');
    expect(classifyGeminiError({ status: 400, message: 'INVALID_ARGUMENT schema' }).kind).toBe('bad_request');
  });
  it('429 할당량 문구에 「billing」이 있어도 크레딧 부족으로 찍지 않음', () => {
    const msg = '429 You exceeded your current quota, please check your plan and billing details.';
    expect(classifyGeminiError({ status: 429, message: msg }).kind).toBe('rate_limit');
    const perDay = { status: 429, message: msg, error: { details: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] } };
    expect(classifyGeminiError(perDay).kind).toBe('spend_limit');
    expect(classifyGeminiError({ status: 400, message: 'FAILED_PRECONDITION Please enable billing' }).kind).toBe('credit');
  });
  it('상태 없는 연결 오류(Connection error.)는 network', () => {
    expect(classifyGeminiError({ message: 'Connection error.' }).kind).toBe('network');
  });
  it('고정 지식이 비면 system_instruction 앞에 빈 줄을 붙이지 않음', async () => {
    let sent: Record<string, unknown> = {};
    const client = { interactions: { create: async (b: Record<string, unknown>) => ((sent = b), { status: 'completed', output_text: '{"items":["가","나"]}' }) } };
    await createGeminiProvider({ apiKey: 'x', model: 'm', client }).generateJSON({ ...params, cacheable: '' });
    expect(sent.system_instruction).toBe('작업');
  });
  it('incomplete는 max_tokens', async () => {
    const client = { interactions: { create: async () => ({ status: 'incomplete', output_text: '{' }) } };
    const err = await createGeminiProvider({ apiKey: 'x', model: 'm', client }).generateJSON(params).catch((e) => e);
    expect(err.kind).toBe('max_tokens');
  });
});

describe('OpenAI 자리', () => {
  it('미구현 오류', async () => {
    const err = await createOpenAIProvider({ apiKey: 'sk-x', model: 'gpt' }).generateJSON({ system: '', cacheable: '', user: '', schema: {}, effort: 'low', maxTokens: 1 }).catch((e) => e);
    expect(err.kind).toBe('not_implemented');
  });
});
