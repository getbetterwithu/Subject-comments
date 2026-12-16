// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  AiError, ERROR_TEXT_MAX, KeyRing, classifyGeminiError, createAnthropicProvider, createGeminiProvider, redactAiError, redactSecrets,
} from '../../src/ai';
import { FAKE_ANT_KEY, anthropicError, mockFetch } from './helpers';

// 가짜 값(실제 키 아님)
const GEM = 'AIzaTESTONLYqqqqqqqqqqqqqqqqqqqqqqqCD34';
const OAI = 'sk-proj-TESTONLYoooooooooooooooooGH78';
const GW = 'baze_TESTONLYwwwwwwwwwwwwwwwwwwwwEF56';
const params = { system: 's', cacheable: 'c', user: 'u', schema: { type: 'object' }, effort: 'low' as const, maxTokens: 10 };

describe('오류 문구의 키 가리기', () => {
  it('키 모양과 Bearer·x-api-key 값은 끝 4자리로', () => {
    const out = redactSecrets(`a ${FAKE_ANT_KEY} b ${GEM} c ${OAI} Authorization: Bearer ${GW} x-api-key: ${GW}`);
    for (const k of [FAKE_ANT_KEY, GEM, OAI, GW]) expect(out).not.toContain(k);
    expect(out).toContain('…1234');
    expect(out).toContain('…CD34');
    expect(out).toContain('…GH78');
    expect(out).toContain('Bearer …EF56');
    expect(out).toContain('x-api-key: …EF56');
  });
  it('그 호출에 쓴 키 원문은 모양이 달라도 가림', () => {
    expect(redactSecrets(`bad key ${GW}!`, [GW])).toBe('bad key …EF56!');
    expect(redactSecrets('짧은 값 abc', ['abc'])).toBe('짧은 값 abc'); // 8자 미만은 건드리지 않음
  });
  it('300자 안팎으로 자름', () => {
    const out = redactSecrets('가'.repeat(1000));
    expect([...out].length).toBe(ERROR_TEXT_MAX);
    expect(out.endsWith('…')).toBe(true);
  });
  it('AiError는 만들 때 문구와 세부 내용을 가림', () => {
    const e = new AiError('bad_request', `x ${FAKE_ANT_KEY}`, { details: [`y ${GW}`], secrets: [GW] });
    expect(e.message).toBe('x …1234');
    expect(e.details).toEqual(['y …EF56']);
  });
});

describe('cause에는 원래 오류 객체를 남기지 않음', () => {
  it('SDK 오류(요청 머리글 포함)를 받아도 cause는 키를 가린 짧은 문자열', async () => {
    const m = mockFetch([anthropicError(400, 'invalid_request_error', `echo ${GW}`)]);
    const p = createAnthropicProvider({ apiKey: GW, model: 'claude-haiku-5-5', baseUrl: 'https://gw.example.com', authHeader: 'bearer', fetch: m.fetch });
    const err = (await p.generateJSON(params).catch((e) => e)) as AiError;
    expect(typeof err.cause).toBe('string');
    expect(String(err.cause)).not.toContain(GW);
    expect([...String(err.cause)].length).toBeLessThanOrEqual(200);
    const again = redactAiError(err, [GW]);
    expect(typeof again.cause).toBe('string');
    // 오류를 통째로 내보내도(속성 전부) 키가 없음
    const dump = JSON.stringify(again, Object.getOwnPropertyNames(again)) + JSON.stringify(err, Object.getOwnPropertyNames(err));
    expect(dump).not.toContain(GW);
    const raw = new Error(`boom ${FAKE_ANT_KEY}`);
    const wrapped = new AiError('unknown', 'x', { cause: Object.assign(raw, { headers: { authorization: `Bearer ${FAKE_ANT_KEY}` } }) });
    expect(wrapped.cause).toBe('Error: boom …1234');
  });
});

describe('프로바이더 오류에 키가 섞여 돌아와도 가림', () => {
  it('Anthropic(게이트웨이) 400·500 본문에 키 원문', async () => {
    for (const status of [400, 418]) {
      const m = mockFetch([anthropicError(status, 'invalid_request_error', `echo: ${GW} / Bearer ${GW} / ${'z'.repeat(800)}`)]);
      const p = createAnthropicProvider({ apiKey: GW, model: 'claude-haiku-5-5', baseUrl: 'https://gw.example.com', authHeader: 'bearer', fetch: m.fetch });
      const err = (await p.generateJSON(params).catch((e) => e)) as AiError;
      expect(err.kind).toBe('bad_request');
      expect(err.message).not.toContain(GW);
      expect(err.message).toContain('…EF56');
      expect([...err.message].length).toBeLessThanOrEqual(ERROR_TEXT_MAX);
    }
  });
  it('Gemini 400·알 수 없는 오류에 키 원문', async () => {
    expect(classifyGeminiError({ status: 400, message: `INVALID_ARGUMENT key=${GEM}` }, [GEM]).message).not.toContain(GEM);
    expect(classifyGeminiError({ message: `weird ${GEM}` }).message).not.toContain(GEM);
    const client = { interactions: { create: async () => { throw Object.assign(new Error(`bad request with ${GW}`), { status: 400 }); } } };
    const err = await createGeminiProvider({ apiKey: GW, model: 'm', client }).generateJSON(params).catch((e) => e);
    expect(err.message).not.toContain(GW);
  });
  it('키 순환: 상태(lastError)와 결과 오류에 키 원문이 남지 않음', async () => {
    const ring = new KeyRing('anthropic', [{ id: 'k', value: GW }]);
    const r1 = await ring.run(async () => { throw new Error(`raw ${GW}`); });
    expect(JSON.stringify(r1)).not.toContain(GW);
    const r2 = await ring.run(async () => { throw new AiError('invalid_key', `nope ${GW}`); });
    expect(JSON.stringify(r2)).not.toContain(GW);
    expect(r2.keys[0]!.lastError).toBe('nope …EF56');
  });
});
