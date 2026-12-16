// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { AiError, KeyRing, createAnthropicProvider } from '../../src/ai';
import { FAKE_ANT_KEY, FAKE_ANT_KEY2, anthropicError, anthropicMessage, mockFetch, type Reply } from './helpers';

const noSleep = { sleep: async () => {}, now: () => 1_000 };
const keys = () => [
  { id: 'k1', label: '첫째', value: FAKE_ANT_KEY },
  { id: 'k2', label: '둘째', value: FAKE_ANT_KEY2 },
];
const schema = { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false };
const params = { system: 's', cacheable: 'c', user: 'u', schema, effort: 'low' as const, maxTokens: 100 };
const okReply: Reply = { status: 200, body: anthropicMessage('{"ok":true}') };

/** 키마다 다른 응답을 주는 fetch로 실제 어댑터를 거쳐 순환 시험. */
function ringRun(byKey: Record<string, Reply[]>, opts = {}) {
  const seen: string[] = [];
  const counters: Record<string, number> = {};
  const log: string[] = [];
  const ring = new KeyRing('anthropic', keys());
  const run = ring.run(
    (key) => {
      const m = mockFetch((req) => {
        const k = (req.headers.authorization ?? '').replace('Bearer ', '');
        seen.push(k.slice(-4));
        const list = byKey[k.slice(-4)];
        const i = (counters[k] = (counters[k] ?? 0) + 1) - 1;
        return list[Math.min(i, list.length - 1)];
      });
      return createAnthropicProvider({ apiKey: key, model: 'claude-opus-5-5', fetch: m.fetch }).generateJSON(params);
    },
    { ...noSleep, log: (l) => log.push(l), ...opts },
  );
  return { ring, run, seen, log };
}

describe('키 순환(오류별)', () => {
  it('402 크레딧 부족 → 표시하고 다음 키', async () => {
    const t = ringRun({ '1234': [anthropicError(402, 'billing_error', 'low')], '5678': [okReply] });
    const r = await t.run;
    expect(r.status).toBe('ok');
    expect(t.seen).toEqual(['1234', '5678']);
    expect(r.keys.find((k) => k.id === 'k1')).toMatchObject({ status: 'credit', lastErrorAt: 1_000 });
    expect(r.keys.find((k) => k.id === 'k2')?.status).toBe('ok');
  });
  it('429 월 한도 → 월 한도, 다음 키', async () => {
    const r = await ringRun({ '1234': [anthropicError(429, 'rate_limit_error', 'enforced_spend_limit_reached')], '5678': [okReply] }).run;
    expect(r.keys[0].status).toBe('spend_limit');
  });
  it('429 retry-after 짧음 → 같은 키로 다시', async () => {
    const t = ringRun({ '1234': [anthropicError(429, 'rate_limit_error', 'busy', { 'retry-after': '2' }), okReply], '5678': [okReply] });
    const r = await t.run;
    expect(r.status === 'ok' && r.keyId).toBe('k1');
    expect(t.seen).toEqual(['1234', '1234']);
  });
  it('429 retry-after 김 → 일시 오류, 다음 키', async () => {
    const t = ringRun({ '1234': [anthropicError(429, 'rate_limit_error', 'busy', { 'retry-after': '120' })], '5678': [okReply] });
    const r = await t.run;
    expect(t.seen).toEqual(['1234', '5678']);
    expect(r.keys[0].status).toBe('temporary');
  });
  it('401 → 무효, 다음 키', async () => {
    const r = await ringRun({ '1234': [anthropicError(401, 'authentication_error', 'bad')], '5678': [okReply] }).run;
    expect(r.keys[0].status).toBe('invalid');
  });
  it('529 → 키 그대로 다시', async () => {
    const t = ringRun({ '1234': [anthropicError(529, 'overloaded_error', 'o'), anthropicError(500, 'api_error', 'e'), okReply], '5678': [okReply] });
    const r = await t.run;
    expect(r.status === 'ok' && r.keyId).toBe('k1');
    expect(t.seen).toEqual(['1234', '1234', '1234']);
  });
  it('529 재시도를 다 쓰면 다음 키로 넘기지 않고 오류', async () => {
    const t = ringRun({ '1234': [anthropicError(529, 'overloaded_error', 'o')], '5678': [okReply] }, { maxOverloadRetries: 2 });
    const r = await t.run;
    expect(r.status).toBe('error');
    expect(t.seen).toEqual(['1234', '1234', '1234']);
  });
  it('400 → 키 바꾸지 않고 오류 표시', async () => {
    const t = ringRun({ '1234': [anthropicError(400, 'invalid_request_error', 'bad')], '5678': [okReply] });
    const r = await t.run;
    expect(r.status).toBe('error');
    expect(r.status === 'error' && r.error.kind).toBe('bad_request');
    expect(t.seen).toEqual(['1234']);
    expect(r.keys[0].status).toBe('ok');
  });
  it('모든 키가 막히면 다른 프로바이더로 넘어가지 않고 묻기', async () => {
    const t = ringRun({ '1234': [anthropicError(402, 'billing_error', 'x')], '5678': [anthropicError(401, 'authentication_error', 'x')] });
    const r = await t.run;
    expect(r.status).toBe('ask');
    expect(r.status === 'ask' && r.provider).toBe('anthropic');
    expect(r.keys.map((k) => k.status)).toEqual(['credit', 'invalid']);
  });
  it('막힌 키는 다음 호출에서 건너뛰고, reset하면 다시 씀', async () => {
    const ring = new KeyRing('anthropic', keys());
    const used: string[] = [];
    const call = async (k: string) => {
      used.push(k.slice(-4));
      if (k === FAKE_ANT_KEY) throw new AiError('invalid_key', 'bad');
      return 1;
    };
    await ring.run(call, noSleep);
    await ring.run(call, noSleep);
    expect(used).toEqual(['1234', '5678', '5678']);
    ring.reset('k1');
    expect(ring.states()[0].status).toBe('ok');
  });
  it('로그와 상태에 키 전체 값이 나오지 않음', async () => {
    const t = ringRun({ '1234': [anthropicError(402, 'billing_error', 'x')], '5678': [anthropicError(401, 'authentication_error', 'x')] });
    const r = await t.run;
    const dump = JSON.stringify(r) + t.log.join('\n');
    expect(dump).not.toContain(FAKE_ANT_KEY);
    expect(dump).not.toContain(FAKE_ANT_KEY2);
    expect(t.log.join('\n')).toContain('…1234');
  });
});
