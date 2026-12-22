// 실제 AI 연결 시험. 가짜 fetch·가짜 Gemini 클라이언트만 씀(네트워크로 나가지 않음). 키는 모두 가짜.
import { describe, it, expect, beforeEach, vi } from 'vitest';

// 이 시험 환경의 저장소가 비어 있을 수 있어(Node 내장 localStorage) 메모리 저장소로 바꿔 씀
class MemoryStorage {
  private m = new Map<string, string>();
  get length(): number { return this.m.size; }
  key(i: number): string | null { return [...this.m.keys()][i] ?? null; }
  getItem(k: string): string | null { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string): void { this.m.set(k, String(v)); }
  removeItem(k: string): void { this.m.delete(k); }
  clear(): void { this.m.clear(); }
}
vi.stubGlobal('localStorage', new MemoryStorage());
vi.stubGlobal('sessionStorage', new MemoryStorage());
import { makeRealAi, installRealAi, testKey, forgetGeminiChoices } from '../../src/app/realAi';
import { addKey, listKeys, clearKeys } from '../../src/app/keyStore';
import { saveSettings, resetSettingsCache } from '../../src/app/settings';
import { ai, setMock, AiUnavailable, testKey as appTestKey } from '../../src/app/ai';
import { mockFetch, anthropicMessage, anthropicError, FAKE_ANT_KEY, FAKE_ANT_KEY2 } from '../ai/helpers';

/** 보낸 인증 머리글에 그 키가 들었는지 */
const sentKey = (h: Record<string, string>): string => h['x-api-key'] ?? h['authorization'] ?? '';
const FAKE_GEM_KEY = 'AIzaTESTONLYzzzzzzzzzzzzzzzzzzzzzzz9999';
const noSleep = async () => {};
const ok = (data: unknown) => ({ status: 200, body: anthropicMessage(JSON.stringify(data)) });

const Q = [{ no: 2, title: '느낀 점' }, { no: 3, title: '2번의 이유' }];
const STU = { label: '학생 A', answers: { 2: '산화 환원 반응을 배우며 녹을 관찰함', 3: '집에서 직접 해 보아서' } };
const DRAFT_OUT = {
  status: 'ok',
  evidencedCompetencies: [{ name: '탐구심', reason: '녹을 직접 관찰함', questionNos: [2] }, { name: '일상과 잇는 힘', reason: '집에서 해 봄', questionNos: [3] }],
  selected: ['탐구심'],
  sentences: [{ text: '녹이 스는 과정을 관찰함.', questionNos: [2], evidence: '녹을 관찰함' }, { text: '집에서 직접 확인함.', questionNos: [3], evidence: '직접 해 보아서' }],
  insufficientReason: '',
  compliance: [],
};
const draftArgs = {
  kind: 'subj' as const, title: '통합과학', questions: Q, student: STU, order: ['탐구심', '일상과 잇는 힘'], styleGuide: '',
  targetBytes: 750, limitBytes: 1500, samples: [] as string[], requests: [] as string[], instructions: [] as string[],
};

describe('실제 AI 연결', () => {
  beforeEach(() => {
    clearKeys();
    localStorage.clear();
    sessionStorage.clear();
    resetSettingsCache();
    forgetGeminiChoices();
    setMock(false);
  });

  it('키가 없으면 AiUnavailable', async () => {
    installRealAi();
    await expect(ai().draft(draftArgs)).rejects.toThrow(new AiUnavailable('API 키가 없습니다'));
  });

  it('Claude 초안: 쓰기 모델, 응답을 화면 모양으로', async () => {
    addKey({ name: '학교', value: FAKE_ANT_KEY, kind: 'anthropic' });
    const f = mockFetch([ok(DRAFT_OUT)]);
    const out = await makeRealAi({ fetch: f.fetch, sleep: noSleep }).draft(draftArgs);
    expect(out).toEqual({
      enough: true,
      comps: [{ name: '탐구심', reason: '녹을 직접 관찰함', questions: [2] }, { name: '일상과 잇는 힘', reason: '집에서 해 봄', questions: [3] }],
      picked: ['탐구심'],
      draft: '녹이 스는 과정을 관찰함. 집에서 직접 확인함.',
      warnings: expect.any(Array),
    });
    expect(f.calls[0]!.url).toContain('api.anthropic.com');
    expect(f.calls[0]!.body.model).toBe('claude-opus-5-5');
    // 공식 주소는 x-api-key 머리글로 인증(Authorization 없음)
    expect(f.calls[0]!.headers['x-api-key']).toBe(FAKE_ANT_KEY);
    expect(f.calls[0]!.headers['authorization']).toBeUndefined();
    expect(JSON.stringify(f.calls[0]!.body)).toContain('학생 A');
  });

  it('근거 부족이면 enough false와 막힌 이유(warnings)를 남김(단발·단계 쓰기 모두)', async () => {
    addKey({ name: '학교', value: FAKE_ANT_KEY, kind: 'anthropic' });
    const f = mockFetch([ok({ status: 'insufficient', evidencedCompetencies: [], selected: [], sentences: [], insufficientReason: '응답이 비었음', compliance: [] })]);
    const out = await makeRealAi({ fetch: f.fetch, sleep: noSleep }).draft(draftArgs);
    expect(out.enough).toBe(false);
    expect(out.warnings).toContain('응답이 비었음');

    const tone = { version: 1 as const, rules: [], undecided: [], summary: '', requests: [], samples: [], rejected: [] };
    const fStaged = mockFetch([ok({ status: 'insufficient', insufficientReason: '직접 쓴 답이 한 낱말뿐임', scenes: [], competencies: [] })]);
    // 254-A: 단계 쓰기는 내용 있는 답이 하나라도 있으면 답으로 씀. 근거 부족은 답이 모두 비었거나 「없음」뿐일 때만
    const stagedOut = await makeRealAi({ fetch: fStaged.fetch, sleep: noSleep }).draft({ ...draftArgs, tone, student: { label: '학생 A', answers: { 2: '없음', 3: '' } } });
    expect(stagedOut.enough).toBe(false);
    expect(stagedOut.warnings).toContain('직접 쓴 답이 한 낱말뿐임');
  });

  it('254-A: 단계 쓰기에서 글감 고르기가 근거 부족이라 해도 짧은 답 한 개로 초안을 냄', async () => {
    addKey({ name: '학교', value: FAKE_ANT_KEY, kind: 'anthropic' });
    const tone = { version: 1 as const, rules: [], undecided: [], summary: '', requests: [], samples: [], rejected: [] };
    const line = '산화 환원 반응 수업에서 녹이 스는 모습을 관찰함.';
    const f = mockFetch((req) => {
      const body = JSON.stringify(req.body);
      if (body.includes('작업: 글감 고르기')) return ok({ status: 'insufficient', insufficientReason: '직접 쓴 답이 짧음', scenes: [], competencies: [] });
      if (body.includes('사실 확인')) return ok({ issues: [] });
      if (body.includes('parts') && body.includes('verdict')) return ok({ whole: '', parts: [{ nos: [1], snag: '없음', verdict: 'keep', rewrite: '' }] });
      return ok({ parts: [{ scene: 1, text: line, judgment: '' }] });
    });
    const out = await makeRealAi({ fetch: f.fetch, sleep: noSleep }).draft({ ...draftArgs, tone, student: { label: '학생 A', answers: { 2: '녹을 관찰함', 3: '' } } });
    expect(out.enough).toBe(true);
    expect(out.draft).toBe(line);
    // 쓰는 단계에 간 글감은 학생이 쓴 답뿐
    const write = f.calls.map((c) => JSON.stringify(c.body)).find((b) => b.includes('## 글감(역량 순서대로)'))!;
    expect(write).toContain('1) 한 일: 녹을 관찰함');
    expect(write).toContain('녹을 관찰함');
  });

  it('첫 키 크레딧 부족 → 다음 키, 상태 저장(값 없음)', async () => {
    addKey({ name: '첫째', value: FAKE_ANT_KEY, kind: 'anthropic' });
    addKey({ name: '둘째', value: FAKE_ANT_KEY2, kind: 'anthropic' });
    const f = mockFetch((req) =>
      sentKey(req.headers).includes(FAKE_ANT_KEY) ? anthropicError(402, 'billing_error', 'credit balance is too low') : ok(DRAFT_OUT),
    );
    const out = await makeRealAi({ fetch: f.fetch, sleep: noSleep }).draft(draftArgs);
    expect(out.enough).toBe(true);
    const keys = listKeys();
    expect(keys[0]!.status).toBe('credit');
    expect(keys[1]!.status).toBe('ok');
    // 막힌 키는 다음 호출에서 건너뜀
    const f2 = mockFetch([ok(DRAFT_OUT)]);
    await makeRealAi({ fetch: f2.fetch, sleep: noSleep }).draft(draftArgs);
    expect(f2.calls.length).toBe(1);
    expect(sentKey(f2.calls[0]!.headers)).toContain(FAKE_ANT_KEY2);
  });

  it('모두 막히면 다른 프로바이더로 넘어가지 않고 AiUnavailable(이름·끝 4자리만)', async () => {
    addKey({ name: '첫째', value: FAKE_ANT_KEY, kind: 'anthropic' });
    addKey({ name: '제미나이', value: FAKE_GEM_KEY, kind: 'gemini' });
    const f = mockFetch([anthropicError(401, 'authentication_error', 'invalid x-api-key')]);
    let gemCalled = 0;
    const real = makeRealAi({ fetch: f.fetch, sleep: noSleep, geminiClient: () => ({ interactions: { create: async () => { gemCalled++; return {}; } } }) });
    const err = (await real.draft(draftArgs).catch((e: unknown) => e)) as Error;
    expect(err).toBeInstanceOf(AiUnavailable);
    expect(err.message).toContain('Claude 키가 모두 막혔습니다');
    expect(err.message).toContain('첫째 …1234 무효');
    expect(err.message).not.toContain(FAKE_ANT_KEY);
    expect(gemCalled).toBe(0);
    // 다음 호출은 보내지도 않고 같은 안내
    const err2 = (await real.draft(draftArgs).catch((e: unknown) => e)) as Error;
    expect(err2.message).toContain('키가 모두 막혔습니다');
    expect(f.calls.length).toBe(1);
  });

  it('요청 오류(400)는 키를 바꾸지 않고 오류', async () => {
    addKey({ name: '첫째', value: FAKE_ANT_KEY, kind: 'anthropic' });
    addKey({ name: '둘째', value: FAKE_ANT_KEY2, kind: 'anthropic' });
    const f = mockFetch([anthropicError(400, 'invalid_request_error', 'bad request')]);
    await expect(makeRealAi({ fetch: f.fetch, sleep: noSleep }).draft(draftArgs)).rejects.toThrow();
    expect(f.calls.length).toBe(1);
    expect(listKeys().map((k) => k.status)).toEqual(['ok', 'ok']);
  });

  it('Gemini: 키로 받은 목록에서 고른 가벼운 모델로 키워드, 설정값은 쓰지 않음, 목록은 키별로 한 번만', async () => {
    addKey({ name: '제미나이', value: FAKE_GEM_KEY, kind: 'gemini' });
    // 쓸 만한 모델이 없으면 안내(모델 이름 없음)
    const none = makeRealAi({ geminiModels: async () => [{ name: 'models/text-embedding-004' }] });
    const e0 = (await none.keywords({ kind: 'subj', questions: Q, students: [STU] }).catch((e: unknown) => e)) as Error;
    expect(e0.message).toContain('글을 쓸 수 있는 AI를 찾지 못했습니다');
    // 예전 설정값이 있어도 쓰지 않음
    saveSettings({ geminiWrite: 'gemini-write-test', geminiLight: 'gemini-light-test' });
    let listed = 0;
    const geminiModels = async (key: string) => {
      listed++;
      expect(key).toBe(FAKE_GEM_KEY);
      return [
        { name: 'models/gemini-9.0-pro', supportedActions: ['generateContent'] },
        { name: 'models/gemini-9.0-flash', supportedActions: ['generateContent'] },
      ];
    };
    const seen: Record<string, unknown>[] = [];
    const cands = Array.from({ length: 16 }, (_, i) => ({
      id: i + 1, name: `역량${i}`, description: '설명', action: `행동${i}`, criterion: `기준${i}`, coreCompetency: '지식정보처리 역량',
      examples: [{ student: '학생 A', questionNo: 2, quote: '녹을 관찰함' }],
    }));
    const client = () => ({
      interactions: {
        create: async (p: Record<string, unknown>) => {
          seen.push(p);
          return { status: 'completed', output_text: JSON.stringify({ candidates: cands }), model: String(p.model), usage: {} };
        },
      },
    });
    const real = makeRealAi({ geminiClient: client, geminiModels });
    const out = await real.keywords({ kind: 'subj', questions: Q, students: [STU] });
    expect(seen[0]!.model).toBe('gemini-9.0-flash');
    await real.keywords({ kind: 'subj', questions: Q, students: [STU] });
    expect(listed).toBe(1);
    expect(out.length).toBe(16);
    expect(out[0]).toEqual({ id: 1, name: '역량0', core: '지식정보처리', example: '녹을 관찰함' });
  });

  it('Gemini 쓰기: pro가 429면 같은 키로 flash로 내려가 재시도하고 키는 막지 않음', async () => {
    addKey({ name: '제미나이', value: FAKE_GEM_KEY, kind: 'gemini' });
    const models = async () => [
      { name: 'models/gemini-9.0-pro', supportedActions: ['generateContent'] },
      { name: 'models/gemini-9.0-flash', supportedActions: ['generateContent'] },
    ];
    const seen: string[] = [];
    const cands = Array.from({ length: 16 }, (_, i) => ({
      id: i + 1, name: `역량${i}`, description: '설명', action: `행동${i}`, criterion: `기준${i}`, coreCompetency: '지식정보처리 역량',
      examples: [{ student: '학생 A', questionNo: 2, quote: '녹을 관찰함' }],
    }));
    const clientFor = (proErr: { status: number; message: string }) => () => ({
      interactions: {
        create: async (p: Record<string, unknown>) => {
          const m = String(p.model);
          seen.push(m);
          if (m === 'gemini-9.0-pro') throw proErr;
          const body = JSON.stringify(p.response_format).includes('candidates') ? { candidates: cands } : DRAFT_OUT;
          return { status: 'completed', output_text: JSON.stringify(body), model: m, usage: {} };
        },
      },
    });
    // 일 한도(429 spend_limit)
    const out1 = await makeRealAi({
      geminiModels: models,
      geminiClient: clientFor({ status: 429, message: 'Quota exceeded for metric generate_requests_per_day' }),
      sleep: noSleep,
    }).draft(draftArgs);
    expect(out1.enough).toBe(true);
    expect(seen).toEqual(['gemini-9.0-pro', 'gemini-9.0-flash']);
    expect(listKeys()[0]!.status).toBe('ok');
    expect(listKeys()[0]!.lastError).toBeUndefined();

    // 키가 막히지 않아 이후 가벼운 작업(keywords)도 같은 키로 성공
    const kw = await makeRealAi({
      geminiModels: models,
      geminiClient: clientFor({ status: 429, message: 'Quota exceeded for metric generate_requests_per_day' }),
      sleep: noSleep,
    }).keywords({ kind: 'subj', questions: Q, students: [STU] });
    expect(kw.length).toBe(16);
    expect(seen[2]).toBe('gemini-9.0-flash');

    // 일반 429(rate_limit)도 flash로 내려가 재시도하고 키를 막지 않음
    seen.length = 0;
    const out2 = await makeRealAi({
      geminiModels: models,
      geminiClient: clientFor({ status: 429, message: '429 You exceeded your current quota, please check your plan and billing details.' }),
      sleep: noSleep,
    }).draft(draftArgs);
    expect(out2.enough).toBe(true);
    expect(seen).toEqual(['gemini-9.0-pro', 'gemini-9.0-flash']);
    expect(listKeys()[0]!.status).toBe('ok');
  });

  it('Gemini 쓰기: flash도 429면 기존 처리(키 표시·다음 키 순환 또는 AiUnavailable)', async () => {
    const models = async () => [
      { name: 'models/gemini-9.0-pro', supportedActions: ['generateContent'] },
      { name: 'models/gemini-9.0-flash', supportedActions: ['generateContent'] },
    ];
    const FAKE_GEM_KEY2 = 'AIzaTESTONLYzzzzzzzzzzzzzzzzzzzzzzz8888';

    // 한 키만 있고 pro·flash 둘 다 일 한도(429) → 월 한도 표시 + AiUnavailable
    addKey({ name: '제미나이1', value: FAKE_GEM_KEY, kind: 'gemini' });
    const seen1: string[] = [];
    const bothSpend = makeRealAi({
      geminiModels: models,
      geminiClient: () => ({
        interactions: {
          create: async (p: Record<string, unknown>) => {
            seen1.push(String(p.model));
            throw { status: 429, message: 'Quota exceeded for metric generate_requests_per_day' };
          },
        },
      }),
      sleep: noSleep,
    });
    const err1 = (await bothSpend.draft(draftArgs).catch((e: unknown) => e)) as Error;
    expect(err1).toBeInstanceOf(AiUnavailable);
    expect(seen1).toEqual(['gemini-9.0-pro', 'gemini-9.0-flash']);
    expect(listKeys()[0]!.status).toBe('spend_limit');

    // 두 키 중 첫 키는 pro·flash 둘 다 429 → 첫 키 막고 다음 키로 성공
    clearKeys();
    forgetGeminiChoices();
    addKey({ name: '제미나이1', value: FAKE_GEM_KEY, kind: 'gemini' });
    addKey({ name: '제미나이2', value: FAKE_GEM_KEY2, kind: 'gemini' });
    const calls: string[] = [];
    const twoKeys = makeRealAi({
      geminiModels: models,
      geminiClient: (key) => ({
        interactions: {
          create: async (p: Record<string, unknown>) => {
            const m = String(p.model);
            calls.push(`${key.slice(-4)}:${m}`);
            if (key === FAKE_GEM_KEY) throw { status: 429, message: 'Quota exceeded for metric generate_requests_per_day' };
            return { status: 'completed', output_text: JSON.stringify(DRAFT_OUT), model: m, usage: {} };
          },
        },
      }),
      sleep: noSleep,
    });
    const ok2 = await twoKeys.draft(draftArgs);
    expect(ok2.enough).toBe(true);
    expect(calls).toEqual(['9999:gemini-9.0-pro', '9999:gemini-9.0-flash', '8888:gemini-9.0-pro']);
    expect(listKeys().map((k) => k.status)).toEqual(['spend_limit', 'ok']);

    // pro·flash 둘 다 rate_limit(429)면 일시 오류 표시
    clearKeys();
    forgetGeminiChoices();
    addKey({ name: '제미나이1', value: FAKE_GEM_KEY, kind: 'gemini' });
    const rateLimited = makeRealAi({
      geminiModels: models,
      geminiClient: () => ({
        interactions: {
          create: async () => {
            throw { status: 429, message: 'RESOURCE_EXHAUSTED' };
          },
        },
      }),
      sleep: noSleep,
    });
    await expect(rateLimited.draft(draftArgs)).rejects.toBeInstanceOf(AiUnavailable);
    expect(listKeys()[0]!.status).toBe('temporary');
  });

  it('Gemini 쓰기: 크레딧 부족·무효 키·요청 오류는 flash로 내려가지 않고 기존 동작 그대로', async () => {
    const models = async () => [
      { name: 'models/gemini-9.0-pro', supportedActions: ['generateContent'] },
      { name: 'models/gemini-9.0-flash', supportedActions: ['generateContent'] },
    ];
    for (const [errObj, expectedStatus] of [
      [{ status: 400, message: 'FAILED_PRECONDITION Please enable billing' }, 'credit'],
      [{ status: 403, message: 'PERMISSION_DENIED' }, 'invalid'],
    ] as const) {
      clearKeys();
      forgetGeminiChoices();
      addKey({ name: '제미나이', value: FAKE_GEM_KEY, kind: 'gemini' });
      const seen: string[] = [];
      const real = makeRealAi({
        geminiModels: models,
        geminiClient: () => ({
          interactions: {
            create: async (p: Record<string, unknown>) => {
              seen.push(String(p.model));
              throw errObj;
            },
          },
        }),
        sleep: noSleep,
      });
      await expect(real.draft(draftArgs)).rejects.toBeInstanceOf(AiUnavailable);
      expect(seen).toEqual(['gemini-9.0-pro']);
      expect(listKeys()[0]!.status).toBe(expectedStatus);
    }

    // 요청 오류(400)는 flash 재시도 없이 오류, 키는 ok 유지
    clearKeys();
    forgetGeminiChoices();
    addKey({ name: '제미나이', value: FAKE_GEM_KEY, kind: 'gemini' });
    const seenBad: string[] = [];
    const bad = makeRealAi({
      geminiModels: models,
      geminiClient: () => ({
        interactions: {
          create: async (p: Record<string, unknown>) => {
            seenBad.push(String(p.model));
            throw { status: 400, message: 'INVALID_ARGUMENT schema' };
          },
        },
      }),
      sleep: noSleep,
    });
    await expect(bad.draft(draftArgs)).rejects.toThrow();
    expect(seenBad).toEqual(['gemini-9.0-pro']);
    expect(listKeys()[0]!.status).toBe('ok');

    // pro만 있는 목록에서는 같은 모델로 재시도하지 않고 기존 처리
    clearKeys();
    forgetGeminiChoices();
    addKey({ name: '제미나이', value: FAKE_GEM_KEY, kind: 'gemini' });
    const seenOnlyPro: string[] = [];
    const onlyPro = makeRealAi({
      geminiModels: async () => [{ name: 'models/gemini-9.0-pro', supportedActions: ['generateContent'] }],
      geminiClient: () => ({
        interactions: {
          create: async (p: Record<string, unknown>) => {
            seenOnlyPro.push(String(p.model));
            throw { status: 429, message: 'Quota exceeded for metric generate_requests_per_day' };
          },
        },
      }),
      sleep: noSleep,
    });
    await expect(onlyPro.draft(draftArgs)).rejects.toBeInstanceOf(AiUnavailable);
    expect(seenOnlyPro).toEqual(['gemini-9.0-pro']);
    expect(listKeys()[0]!.status).toBe('spend_limit');
  });

  it('직접 설정(게이트웨이): 고정 모델이 목록에 있으면 그것, 주소, bearer', async () => {
    saveSettings({ modelLight: 'claude-haiku-5-5' }); // 예전 설정값은 쓰지 않음
    const gw = addKey({
      name: '게이트웨이', value: 'gw-TESTONLY-0000', kind: 'gateway',
      gateway: { key: 'gw', name: '시험 게이트웨이', baseUrl: 'https://gw.example.test', api: 'anthropic-messages', authHeader: 'bearer', compat: {}, models: ['gw-model-a', 'claude-sonnet-5-5'] },
    });
    const f = mockFetch([ok({ violations: [{ quote: '녹이 스는', clause: '1-3', reason: '사유', suggestion: '고칠 말' }], evidenceIssues: [{ quote: '직접 확인함', type: 'exaggerated', reason: '정도', suggestion: '' }] })]);
    const out = await makeRealAi({ fetch: f.fetch, sleep: noSleep }).review({ kind: 'subj', questions: Q, student: STU, draft: '녹이 스는 과정을 관찰함. 집에서 직접 확인함.' });
    expect(f.calls[0]!.url).toContain('gw.example.test');
    expect(f.calls[0]!.body.model).toBe('claude-sonnet-5-5'); // 가벼운 고정 모델이 목록에 있으면 그것
    // 목록에 없으면 첫 모델
    clearKeys();
    addKey({ ...gw, gateway: { ...gw.gateway!, models: ['gw-model-a', 'claude-haiku-5-5'] } });
    const f2 = mockFetch([ok({ violations: [], evidenceIssues: [] })]);
    await makeRealAi({ fetch: f2.fetch, sleep: noSleep }).review({ kind: 'subj', questions: Q, student: STU, draft: '녹이 스는 과정을 관찰함.' });
    expect(f2.calls[0]!.body.model).toBe('gw-model-a');
    expect(f.calls[0]!.headers['authorization']).toMatch(/^Bearer /);
    expect(out).toEqual([
      { stage: 2, quote: '녹이 스는', message: '사유 → 고칠 말', basis: '1-3', status: 'open', quoteFound: true },
      { stage: 3, quote: '직접 확인함', message: '부풀림: 정도', status: 'open', quoteFound: true },
    ]);
  });

  it.each([0, 1])('후보 번호를 보존하고 빈 번호만 보충함 (실패 %i회)', async (failures) => {
    addKey({ name: '시험', value: FAKE_ANT_KEY, kind: 'anthropic' });
    const candidate = (id: number) => ({
      id, name: '역량' + id, description: '설명', action: '행동' + id, criterion: '기준' + id,
      coreCompetency: '지식정보처리 역량', examples: [{ student: '학생 A', questionNo: 2, quote: '녹을 관찰함' }],
    });
    const initial = ok({ candidates: [candidate(1), candidate(failures ? 1 : 2)] });
    const replies = [initial, ok({ candidates: [candidate(2)] })];
    const f = mockFetch(replies);
    const result = await makeRealAi({ fetch: f.fetch, sleep: noSleep }).keywords({ kind: 'subj', questions: Q, students: [STU] });
    expect(result).toMatchObject([{ id: 1, name: '역량1' }, { id: 2, name: '역량2' }]);
    expect(f.calls).toHaveLength(failures + 1);
    for (const call of f.calls.slice(1)) expect(JSON.stringify(call.body)).toContain('빈 번호 2');
  });

  it('보충이 두 번 모두 실패하면 대진에 부분 결과를 보내지 않음', async () => {
    addKey({ name: '시험', value: FAKE_ANT_KEY, kind: 'anthropic' });
    const bad = { id: 1, name: '관찰', action: '관찰', criterion: '정확성', description: '설명',
      coreCompetency: '지식정보처리 역량', examples: [{ student: '학생 A', questionNo: 2, quote: '없는 인용' }] };
    const f = mockFetch([ok({ candidates: [bad] }), ok({ candidates: [] }), ok({ candidates: [] })]);
    await expect(makeRealAi({ fetch: f.fetch, sleep: noSleep }).keywords({ kind: 'subj', questions: Q, students: [STU] })).rejects.toThrow();
    expect(f.calls).toHaveLength(3);
  });

  it('가상 학생·두 표현·말투 지침 모양 맞춤', async () => {
    addKey({ name: '학교', value: FAKE_ANT_KEY, kind: 'anthropic' });
    const vs = {
      students: [1, 2, 3].map((n) => ({
        label: `가상 학생 ${n}`, competencies: [`역량${n}`, `역량${n + 1}`, `역량${n + 2}`],
        answers: [{ questionNo: 2, text: `답${n}`, sourceStudents: ['학생 A', '학생 B'] }],
      })),
    };
    const f = mockFetch([
      ok(vs),
      ok({ options: [{ text: '자료의 변화를 설명함.', evidenceQuestionNos: [2], compliance: [] }, { text: '자료의 변화를 풀어냄.', evidenceQuestionNos: [2], compliance: [] }] }),
      ok({ natural: true, issues: [] }),
      ok({ guide: { endings: ['~함'], sentenceLength: '짧게', structure: '상황→행동', avoid: [], requestRules: [] }, text: '말투 지침 글' }),
    ]);
    const real = makeRealAi({ fetch: f.fetch, sleep: noSleep });
    const order = ['역량1', '역량2', '역량3', '역량4', '역량5'];
    const v = await real.virtualStudents({ questions: Q, students: [STU], order });
    expect(v[0]).toEqual({ name: '가상 학생 1', comps: ['역량1', '역량2', '역량3'], answers: { 2: '답1' } });
    expect(await real.sentencePair({
      questions: Q, student: v[0]!, comp: '역량1', chosen: [], carried: [], rejected: [], requests: [], globalRequests: [], trail: [], toneSamples: [],
    })).toEqual(['자료의 변화를 설명함.', '자료의 변화를 풀어냄.']);
    expect(await real.styleGuide({ chosen: ['하나임.'], toneSamples: [''], requests: [] })).toBe('말투 지침 글');
  });

  it('키 시험: 성공이면 정상, 401이면 무효로 표시', async () => {
    const k = addKey({ name: '학교', value: FAKE_ANT_KEY, kind: 'anthropic' });
    const good = await testKey(k, { fetch: mockFetch([ok({ ok: true })]).fetch });
    expect(good.ok).toBe(true);
    expect(good.message).not.toContain(FAKE_ANT_KEY);
    const bad = await testKey(k, { fetch: mockFetch([anthropicError(401, 'authentication_error', 'invalid x-api-key')]).fetch });
    expect(bad.ok).toBe(false);
    expect(bad.message.startsWith('무효')).toBe(true);
    expect(listKeys()[0]!.status).toBe('invalid');
    await testKey(listKeys()[0]!, { fetch: mockFetch([ok({ ok: true })]).fetch });
    expect(listKeys()[0]!.status).toBe('ok');
    // installRealAi가 설정 화면용 testKey에도 꽂힘
    installRealAi({ fetch: mockFetch([ok({ ok: true })]).fetch });
    expect((await appTestKey(listKeys()[0]!)).ok).toBe(true);
  });

  it('키 시험 요청: 빈 system 블록이 없고 생각할 여유(max_tokens)가 있음', async () => {
    const k = addKey({ name: '학교', value: FAKE_ANT_KEY, kind: 'anthropic' });
    const m = mockFetch([ok({ ok: true })]);
    expect((await testKey(k, { fetch: m.fetch })).ok).toBe(true);
    const body = m.calls[0]!.body;
    const system = (body.system ?? []) as { text: string }[];
    expect(system.length).toBeGreaterThan(0);
    for (const b of system) expect(b.text.trim()).not.toBe('');
    expect(body.max_tokens as number).toBeGreaterThanOrEqual(1024);
  });

  it('오류 글에 섞인 키 값(게이트웨이처럼 모양이 다른 키)을 가림: 키 시험, 키 상태, 던진 오류', async () => {
    const GW = 'gw-TESTONLY-odd-shape-secret-7777';
    const k = addKey({
      name: '게이트웨이', value: GW, kind: 'gateway',
      gateway: { key: 'gw', name: '시험', baseUrl: 'https://gw.example.test', api: 'anthropic-messages', authHeader: 'bearer', compat: {}, models: ['gw-model-a'] },
    });
    const leak = (code: number, type: string) => mockFetch([anthropicError(code, type, `bad key ${GW} rejected`)]).fetch;
    const r = await testKey(k, { fetch: leak(401, 'authentication_error') });
    expect(r.ok).toBe(false);
    expect(r.message).not.toContain(GW);
    expect(listKeys()[0]!.lastError ?? '').not.toContain(GW);
    // 작업 호출: 400 오류 글
    await testKey(listKeys()[0]!, { fetch: mockFetch([ok({ ok: true })]).fetch });
    const e = (await makeRealAi({ fetch: leak(400, 'invalid_request_error'), sleep: noSleep }).draft(draftArgs).catch((x: unknown) => x)) as Error;
    expect(e.message).not.toContain(GW);
    // 작업 호출: 401 → 키 상태의 마지막 오류
    await makeRealAi({ fetch: leak(401, 'authentication_error'), sleep: noSleep }).draft(draftArgs).catch(() => {});
    expect(listKeys()[0]!.status).toBe('invalid');
    expect(listKeys()[0]!.lastError ?? '').not.toContain(GW);
  });

  it('누적 맥락: 두 표현에 요청 전부·이어진 요청·고른 이력·앞 학생 문장, 초안에 샘플 원문·요청·학생 지시가 감', async () => {
    addKey({ name: '학교', value: FAKE_ANT_KEY, kind: 'anthropic' });
    const kept = (rs: string[]) => rs.map((r) => ({ request: r, kept: true, how: '반영함' }));
    const all = ['앞 요청', '더 짧게', '끝을 바꿔'];
    const f = mockFetch([
      ok({ options: [
        { text: '녹이 스는 과정을 집에서 관찰하고 이유을 밝힘.', evidenceQuestionNos: [2], compliance: kept(all) },
        { text: '녹이 스는 과정을 집에서 관찰하고 이유을 짚음.', evidenceQuestionNos: [2], compliance: kept(all) },
      ] }),
      ok({ natural: true, issues: [] }),
      ok({ ...DRAFT_OUT, compliance: kept(['샘플 요청', '첫 지시', '둘째 지시']) }),
    ]);
    const real = makeRealAi({ fetch: f.fetch, sleep: noSleep });
    const v = { name: '가상 학생 2', comps: ['역량1'], answers: { 2: '녹이 스는 과정을 집에서 관찰함' } };
    await real.sentencePair({
      questions: Q, student: v, comp: '역량1', chosen: ['이 학생 앞 문장임.'], carried: ['앞 학생 문장임.'], rejected: ['떨어진 표현임.'],
      base: '녹이 스는 과정을 집에서 관찰하고 이유을 설명함.', requests: ['더 짧게', '끝을 바꿔'], globalRequests: ['앞 요청'],
      trail: [{ chosen: '처음 고른 표현임.', notChosen: ['처음 안 고른 표현임.'] }], toneSamples: [],
    });
    const sent1 = JSON.stringify(f.calls[0]!.body);
    for (const x of ['1. 앞 요청', '2. 더 짧게', '3. 끝을 바꿔', '이 학생 앞 문장임.', '앞 학생 문장임.', '떨어진 표현임.', '처음 고른 표현임.', '처음 안 고른 표현임.', Q[0]!.title]) {
      expect(sent1).toContain(x);
    }
    await real.draft({ ...draftArgs, samples: ['고른 샘플임.'], requests: ['샘플 요청'], instructions: ['첫 지시', '둘째 지시'] });
    const sent2 = JSON.stringify(f.calls[2]!.body);
    for (const x of ['고른 샘플임.', '1. 샘플 요청', '2. 첫 지시', '3. 둘째 지시']) expect(sent2).toContain(x);
  });

  it('키 시험 문구에 모델 이름이 없음, Gemini는 시험할 때 목록을 다시 받음', async () => {
    const k = addKey({ name: '학교', value: FAKE_ANT_KEY, kind: 'anthropic' });
    const r = await testKey(k, { fetch: mockFetch([ok({ ok: true })]).fetch });
    expect(r.message).toBe('정상');
    expect(r.message).not.toMatch(/claude|gemini/i);
    const g = addKey({ name: '제미나이', value: FAKE_GEM_KEY, kind: 'gemini' });
    let listed = 0;
    const deps = {
      geminiModels: async () => (listed++, [{ name: 'models/gemini-9.0-flash' }]),
      geminiClient: () => ({ interactions: { create: async () => ({ status: 'completed', output_text: '{"ok":true}', usage: {} }) } }),
    };
    expect((await testKey(g, deps)).message).toBe('정상');
    await testKey(g, deps);
    expect(listed).toBe(2);
  });

  it('칸 역할: 확인 필요 칸만 묻고 확신 높은 답만 반영, AI를 못 쓰면 코드 판별 그대로', async () => {
    const table = {
      sheetName: 's', sheetNames: ['s'],
      headers: ['학번', '이름', '구분', '느낀 점을 자유롭게 써 주세요'],
      rows: Array.from({ length: 6 }, (_, i) => [`1010${i + 1}`, `가나${'다라마바사아'[i]}`, String((i % 3) + 1), '실험을 하며 그래프를 해석하는 법을 배웠고 다음에는 더 정확하게 재고 싶다']),
    };
    const { detectSurvey } = await import('../../src/survey/detect');
    const base = detectSurvey(table);
    // 「구분」 칸을 코드가 확신하지 못한 칸으로 둠
    const detected = { ...base, columns: base.columns.map((c) => (c.col === 2 ? { ...c, role: 'unsure' as const, confidence: 'low' as const, source: undefined } : c)) };
    const low = detected.columns.filter((c) => c.confidence === 'low' && c.source !== 'teacher');
    expect(low.map((c) => c.col)).toContain(2);
    // 키가 없으면 그대로
    expect(await makeRealAi().columnRoles({ table, detected })).toBe(detected);
    addKey({ name: '학교', value: FAKE_ANT_KEY, kind: 'anthropic' });
    const answer = { columns: low.map((c) => ({ col: c.col, role: c.col === 2 ? 'class' : 'question', confidence: c.col === 2 ? 'high' : 'low', reason: '시험' })) };
    const f = mockFetch([ok(answer)]);
    const out = await makeRealAi({ fetch: f.fetch, sleep: noSleep }).columnRoles({ table, detected });
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]!.body.model).toBe('claude-sonnet-5-5');
    const sent = JSON.stringify(f.calls[0]!.body);
    for (let i = 0; i < 6; i++) expect(sent).not.toContain(`가나${'다라마바사아'[i]}`);
    expect(out.columns.find((x) => x.col === 2)!.role).toBe('class');
    // 확신 낮은 답은 반영하지 않음
    for (const c of low.filter((x) => x.col !== 2)) expect(out.columns.find((x) => x.col === c.col)!.role).toBe(c.role);
    // 응답이 틀리면(빠진 칸) 다시 요청 뒤에도 틀리면 코드 판별 그대로
    const bad = mockFetch([ok({ columns: [] })]);
    expect(await makeRealAi({ fetch: bad.fetch, sleep: noSleep }).columnRoles({ table, detected })).toBe(detected);
  });
});
