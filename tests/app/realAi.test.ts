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
import { makeRealAi, installRealAi, testKey } from '../../src/app/realAi';
import { addKey, listKeys, clearKeys } from '../../src/app/keyStore';
import { saveSettings, resetSettingsCache, settings } from '../../src/app/settings';
import { ai, setMock, AiUnavailable, testKey as appTestKey } from '../../src/app/ai';
import { mockFetch, anthropicMessage, anthropicError, FAKE_ANT_KEY, FAKE_ANT_KEY2 } from '../ai/helpers';

/** 보낸 인증 머리글에 그 키가 들었는지 */
const sentKey = (h: Record<string, string>): string => h['x-api-key'] ?? h['authorization'] ?? '';
const FAKE_GEM_KEY = 'AIzaTESTONLYzzzzzzzzzzzzzzzzzzzzzzz9999';
const noSleep = async () => {};
const ok = (data: unknown) => ({ status: 200, body: anthropicMessage(JSON.stringify(data)) });

const Q = [{ no: 2, title: '느낀 점' }, { no: 3, title: '2번의 까닭' }];
const STU = { label: '학생 A', answers: { 2: '산화 환원 반응을 배우며 녹을 관찰함', 3: '집에서 직접 해 보아서' } };
const DRAFT_OUT = {
  status: 'ok',
  evidencedCompetencies: [{ name: '탐구심', reason: '녹을 직접 관찰함', questionNos: [2] }, { name: '일상과 잇는 힘', reason: '집에서 해 봄', questionNos: [3] }],
  selected: ['탐구심'],
  sentences: [{ text: '녹이 스는 과정을 관찰함.', questionNos: [2] }, { text: '집에서 직접 확인함.', questionNos: [3] }],
  insufficientReason: '',
};
const draftArgs = { kind: 'subj' as const, title: '통합과학', questions: Q, student: STU, order: ['탐구심', '일상과 잇는 힘'], styleGuide: '', targetBytes: 750, limitBytes: 1500, instruction: '' };

describe('실제 AI 연결', () => {
  beforeEach(() => {
    clearKeys();
    localStorage.clear();
    sessionStorage.clear();
    resetSettingsCache();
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
    });
    expect(f.calls[0]!.url).toContain('api.anthropic.com');
    expect(f.calls[0]!.body.model).toBe(settings().modelWrite);
    // 공식 주소는 x-api-key 머리글로 인증(Authorization 없음)
    expect(f.calls[0]!.headers['x-api-key']).toBe(FAKE_ANT_KEY);
    expect(f.calls[0]!.headers['authorization']).toBeUndefined();
    expect(JSON.stringify(f.calls[0]!.body)).toContain('학생 A');
  });

  it('근거 부족이면 enough false', async () => {
    addKey({ name: '학교', value: FAKE_ANT_KEY, kind: 'anthropic' });
    const f = mockFetch([ok({ status: 'insufficient', evidencedCompetencies: [], selected: [], sentences: [], insufficientReason: '응답이 비었음' })]);
    const out = await makeRealAi({ fetch: f.fetch, sleep: noSleep }).draft(draftArgs);
    expect(out.enough).toBe(false);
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

  it('Gemini: 모델이 비면 안내, 넣으면 가벼운 모델로 키워드', async () => {
    addKey({ name: '제미나이', value: FAKE_GEM_KEY, kind: 'gemini' });
    await expect(makeRealAi().keywords({ kind: 'subj', questions: Q, students: [STU] })).rejects.toThrow('설정에서 Gemini 모델을 넣어 주세요');
    saveSettings({ geminiWrite: 'gemini-write-test', geminiLight: 'gemini-light-test' });
    const seen: Record<string, unknown>[] = [];
    const cands = Array.from({ length: 16 }, (_, i) => ({
      name: `역량${i}`, description: '설명', coreCompetency: '지식정보처리 역량',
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
    const out = await makeRealAi({ geminiClient: client }).keywords({ kind: 'subj', questions: Q, students: [STU] });
    expect(seen[0]!.model).toBe('gemini-light-test');
    expect(out.length).toBe(16);
    expect(out[0]).toEqual({ name: '역량0', core: '지식정보처리', example: '녹을 관찰함' });
  });

  it('직접 설정(게이트웨이): 설정 안 모델, 주소, bearer', async () => {
    saveSettings({ modelLight: 'claude-haiku-5-5' });
    addKey({
      name: '게이트웨이', value: 'gw-TESTONLY-0000', kind: 'gateway',
      gateway: { key: 'gw', name: '시험 게이트웨이', baseUrl: 'https://gw.example.test', api: 'anthropic-messages', authHeader: 'bearer', compat: {}, models: ['gw-model-a', 'claude-haiku-5-5'] },
    });
    const f = mockFetch([ok({ violations: [{ quote: '녹이 스는', clause: '1-3', reason: '사유', suggestion: '고칠 말' }], evidenceIssues: [{ quote: '직접 확인함', type: 'exaggerated', reason: '정도', suggestion: '' }] })]);
    const out = await makeRealAi({ fetch: f.fetch, sleep: noSleep }).review({ kind: 'subj', questions: Q, student: STU, draft: '녹이 스는 과정을 관찰함. 집에서 직접 확인함.' });
    expect(f.calls[0]!.url).toContain('gw.example.test');
    expect(f.calls[0]!.body.model).toBe('claude-haiku-5-5'); // 가벼운 모델이 목록에 있으면 그것
    // 목록에 없으면 첫 모델
    saveSettings({ modelLight: 'claude-opus-5-5' });
    const f2 = mockFetch([ok({ violations: [], evidenceIssues: [] })]);
    await makeRealAi({ fetch: f2.fetch, sleep: noSleep }).review({ kind: 'subj', questions: Q, student: STU, draft: '녹이 스는 과정을 관찰함.' });
    expect(f2.calls[0]!.body.model).toBe('gw-model-a');
    expect(f.calls[0]!.headers['authorization']).toMatch(/^Bearer /);
    expect(out).toEqual([
      { stage: 2, quote: '녹이 스는', message: '사유 → 고칠 말', basis: '1-3' },
      { stage: 3, quote: '직접 확인함', message: '부풀림: 정도' },
    ]);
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
      ok({ options: [{ text: '하나임.', evidenceQuestionNos: [2] }, { text: '둘임.', evidenceQuestionNos: [2] }] }),
      ok({ guide: { endings: ['~함'], sentenceLength: '짧게', structure: '상황→행동', avoid: [], requestRules: [] }, text: '말투 지침 글' }),
    ]);
    const real = makeRealAi({ fetch: f.fetch, sleep: noSleep });
    const order = ['역량1', '역량2', '역량3', '역량4', '역량5'];
    const v = await real.virtualStudents({ questions: Q, students: [STU], order });
    expect(v[0]).toEqual({ name: '가상 학생 1', comps: ['역량1', '역량2', '역량3'], answers: { 2: '답1' } });
    expect(await real.sentencePair({ questions: Q, student: v[0]!, comp: '역량1', chosen: [], rejected: [], toneSamples: [] })).toEqual(['하나임.', '둘임.']);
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
});
