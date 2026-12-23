/** AI를 고르지 않은 채 체험을 시작해도 막히지 않고, 필요한 자리에서 고른 뒤 이어지는지 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import '../../src/app/screens/start';
import '../../src/app/screens/subject';
import '../../src/app/screens/units';
import '../../src/app/screens/questions';
import '../../src/app/screens/upload';
import '../../src/app/screens/cup';
import '../../src/app/screens/pairs';
import '../../src/app/screens/toneCheck';
import '../../src/app/screens/work';
import { mountShell, refresh, show } from '../../src/app/router';
import { clearAll, saveNow, setMemoryOnly, state, work } from '../../src/app/store';
import { createJob, currentJob, isDemo, listJobs, openJob, startDemo } from '../../src/app/jobs';
import { AiNotChosen, ai, setMock } from '../../src/app/ai';
import { installRealAi } from '../../src/app/realAi';
import { addKey, clearKeys } from '../../src/app/keyStore';
import { refreshAiStatus, resetAiPickerForTest } from '../../src/app/screens/aiPicker';
import { aiInputs } from '../../src/app/screens/cup.logic';
import type { AiStatus } from '../../src/app/aiChoice';
import { FAKE_ANT_KEY, anthropicError, anthropicMessage, mockFetch } from '../ai/helpers';

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[];
const until = async (ok: () => unknown): Promise<void> => {
  for (let i = 0; i < 300; i++) {
    if (ok()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`기다리던 화면이 나오지 않음: ${document.body.textContent?.slice(0, 400)}`);
};

const origLoc = window.location;
const origFetch = globalThis.fetch;
const setHost = (hostname: string): void => {
  Object.defineProperty(window, 'location', {
    value: { ...origLoc, hostname, protocol: 'http:', origin: 'http://127.0.0.1:4780', pathname: '/' }, configurable: true,
  });
};

let now: AiStatus;
let sent: ReturnType<typeof mockFetch>;

/** 체험 응답에서 실제로 인용한 역량 후보 세 개 */
function candidates() {
  const s = aiInputs(work()).students[0]!;
  const [no, text] = Object.entries(s.answers).find(([, v]) => v.trim().length > 12)!;
  return [1, 2, 3].map((id) => ({
    id, name: `역량${id}`, description: '설명', action: `행동${id}`, criterion: `기준${id}`, coreCompetency: '지식정보처리 역량',
    examples: [{ student: s.label, questionNo: Number(no), quote: text.trim().slice(0, 12) }],
  }));
}

beforeEach(async () => {
  setMock(false);
  setMemoryOnly(false);
  await clearAll();
  clearKeys();
  resetAiPickerForTest();
  setHost('127.0.0.1');
  const meta = document.createElement('meta');
  meta.httpEquiv = 'Content-Security-Policy';
  meta.content = "connect-src https://127.0.0.1 'self'";
  meta.dataset.testLocal = '';
  document.head.append(meta);
  now = {
    local: true, chosen: null, list: [
      { id: 'codex', label: 'GPT', state: 'ready', hint: '' },
      { id: 'claude', label: '클로드', state: 'login', hint: '로그인이 필요합니다.' },
    ],
  };
  globalThis.fetch = (async (u: RequestInfo | URL, o?: RequestInit) => {
    if (String(u).startsWith('/api/choose')) now = { ...now, chosen: (JSON.parse(String(o!.body)) as { id: 'codex' }).id };
    return new Response(JSON.stringify(now));
  }) as typeof fetch;
  // 작업실의 실제 답: 고르기 전에는 400과 이 말(serve.ts의 NO_AI_MESSAGE)
  sent = mockFetch(() => (now.chosen
    ? { status: 200, body: anthropicMessage(JSON.stringify({ candidates: candidates() })) }
    : anthropicError(400, 'invalid_request_error', '어떤 AI로 쓸지 먼저 골라 주세요.')));
  addKey({ name: '작업실', value: FAKE_ANT_KEY, kind: 'anthropic' });
  installRealAi({ fetch: sent.fetch, sleep: async () => {} });
  document.body.innerHTML = '<div id="app"></div>';
  mountShell($('#app')!);
  await refreshAiStatus(true);
});

afterEach(() => {
  $('#aiGate')?.remove();
  document.querySelectorAll('meta[data-test-local]').forEach((m) => m.remove());
  globalThis.fetch = origFetch;
  resetAiPickerForTest();
  installRealAi();
  setHost(origLoc.hostname || 'localhost');
});

describe('AI를 고르지 않은 채 AI가 필요한 자리에 닿았을 때', () => {
  it('체험 → 역량 순서 → 그 자리에서 고르기 → 다시 누르지 않아도 이어짐', async () => {
    await startDemo('과학');
    show('cup');
    await until(() => $('#aiGate'));
    expect($('#aiGate')!.textContent).toContain('함께 쓸 AI를 골라 주세요');
    expect($('#aiGate')!.contains(document.activeElement)).toBe(true);
    expect(document.body.textContent).not.toMatch(/요청 오류|400/);

    $('#aiGate [data-ai-choose="codex"]')!.click();
    await until(() => $$('.rk-row').length === 3);
    expect($('#aiGate')).toBeNull();
    expect(state().screen).toBe('cup');
    expect(isDemo()).toBe(true);
    expect($('#aiBadgeText')!.textContent).toBe('GPT');
    expect(sent.calls).toHaveLength(2);
  });

  it('창을 닫으면 쉬운 말과 「AI 고르기」가 남고, 누르면 다시 고를 수 있음', async () => {
    await startDemo('과학');
    show('cup');
    await until(() => $('#aiGate'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await until(() => $('[data-act="retry"]'));
    expect($('#aiGate')).toBeNull();
    expect($('.err')!.textContent).toContain('함께 쓸 AI를 골라 주세요');
    expect(document.body.textContent).not.toMatch(/요청 오류|400/);
    expect($('[data-act="retry"]')!.textContent).toBe('AI 고르기');
    $('[data-act="retry"]')!.click();
    await until(() => $('#aiGate'));
    $('#aiGate [data-ai-choose="codex"]')!.click();
    await until(() => $$('.rk-row').length === 3);
  });

  it('문장 고르기와 작업 표의 글쓰기도 같은 창으로 고름', async () => {
    await startDemo('과학');
    now.chosen = 'codex';
    show('cup');
    await until(() => $$('.rk-row').length === 3);
    // 작업실을 다시 켜 고른 것이 풀린 경우: 화면이 아는 것과 달라도 다시 물음
    now.chosen = null;
    $('[data-act="down"]')!.click();
    show('pairs');
    // 예전 AI 문제의 새 문제 받기 경로를 검증
    work().pairs!.seed = 1;
    work().pairs!.pairs.forEach(p => { delete p.aSides; });
    show('pairs');
    $('[data-act="fresh"]')!.click();
    await until(() => $('#aiGate'));
    $('#aiGate [data-gate-close]')!.click();
    await until(() => $('.err'));
    expect($('.err')!.textContent).toContain('함께 쓸 AI를 골라 주세요');

    show('work');
    await until(() => $('[data-act="draft"]'));
    ($('[data-act="draft"]') as HTMLButtonElement).click();
    await until(() => $('#aiGate'));
    $('#aiGate [data-gate-close]')!.click();
    await until(() => $('.work-detail-card .err'));
    expect($('.work-detail-card .err')!.textContent).toContain('함께 쓸 AI를 골라 주세요');
    expect(document.body.textContent).not.toMatch(/요청 오류|400/);
  });

  it('여러 일을 한꺼번에 해도 창은 하나이고 모두 같은 답을 받음', async () => {
    await startDemo('과학');
    const { questions, students } = aiInputs(work());
    const one = () => ai().keywords({ kind: 'subj', questions, students }).catch((e: unknown) => e);
    const all = Promise.all([one(), one(), one()]);
    await until(() => $('#aiGate'));
    expect($$('#aiGate')).toHaveLength(1);
    $('#aiGate [data-gate-close]')!.click();
    for (const e of await all) expect(e).toBeInstanceOf(AiNotChosen);
  });
});

describe('작업 목록과 체험 자료', () => {
  it('작업이 있으면 AI를 고르지 않았어도 목록이 먼저 보이고 고르기는 그 아래', async () => {
    await createJob({ subject: '과학' });
    await saveNow();
    show('start');
    const list = $('.job-list')!;
    const pick = $('.ai-picker')!;
    expect($$('.job-row').length).toBeGreaterThan(0);
    expect(list.compareDocumentPosition(pick) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('체험 중에 과목을 고르면 새 작업이 열리고 체험은 그대로 남음', async () => {
    const demo = await startDemo('과학');
    show('subject');
    $('[data-pick="국어"]')!.click();
    await until(() => currentJob()?.kind === 'real' && state().screen === 'units');
    expect($('.stage-note')!.textContent).toContain('체험은 「작업 목록」에 그대로');
    expect(work().survey).toBeNull();
    await saveNow();
    await openJob(demo.id);
    expect(isDemo()).toBe(true);
    expect(state().forms ?? []).toHaveLength(0);
    expect(listJobs().filter((j) => j.kind === 'demo')).toHaveLength(1);
  });

  it('체험 중에 진짜 응답을 올리면 새 작업에 들어가고 체험 자료는 바뀌지 않음', async () => {
    const demo = await startDemo('과학');
    const before = structuredClone(work().survey);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['학번', '이름', '기억에 남는 활동은?'],
      ['10101', '학생가', '철이 녹스는 산화 반응을 실험으로 관찰하고 원리를 정리함'],
      ['10102', '학생나', '자석 주위 철가루로 자기장 모양을 그려 보았음'],
    ]), '설문');
    const { takeFile } = await import('../../src/app/screens/upload');
    show('upload');
    refresh();
    await takeFile(new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer], '응답.xlsx'), 'subj');
    expect(currentJob()!.kind).toBe('real');
    expect(work().survey!.fileName).toBe('응답.xlsx');
    expect(state().screen).toBe('upload');
    expect($('.up-note')!.textContent).toContain('새 작업에 응답을 올렸습니다');
    await saveNow();
    await openJob(demo.id);
    expect(isDemo()).toBe(true);
    expect(work().survey).toEqual(before);
  });
});
