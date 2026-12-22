/** 합친 앱 화면: 대문(AI 확인 → 두 작성기) · 종합의견 1단계(학년·반 · 설문 만들기 · 응답 올리기) · 연습 반 · 단계 막대 */
import 'fake-indexeddb/auto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import '../../src/app/screens/start';
import '../../src/app/screens/settings';
import { resetHomeForTest } from '../../src/app/screens/home';
import '../../src/homeroom/screens/klass';
import '../../src/homeroom/screens/survey';
import '../../src/homeroom/screens/upload';
import { registerHrRank } from '../../src/homeroom/screens/rank';
import { registerHrTone } from '../../src/homeroom/screens/tone';
import { registerHrItems } from '../../src/homeroom/screens/items';
import { registerHrDrafts } from '../../src/homeroom/screens/drafts';
import type { AiStatus } from '../../src/app/aiChoice';
import { setMock } from '../../src/app/ai';
import { mountShell, show } from '../../src/app/router';
import { resetAiPickerForTest } from '../../src/app/screens/aiPicker';
import { state } from '../../src/app/store';
import type { AiLink } from '../../src/homeroom/ai/link';
import { createApp } from '../../src/homeroom/server/app';
import { Store } from '../../src/homeroom/server/store';
import { hrView, resetHrForTest } from '../../src/homeroom/session';

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[];
const flush = async (n = 20) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 5));
};
async function until(ok: () => boolean, ms = 4000): Promise<void> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('기다린 화면이 나오지 않음');
    await new Promise((r) => setTimeout(r, 10));
  }
}

/* 종합의견 서버(시험용 자료 폴더)와 AI 상태를 흉내 내는 바깥 */
const origFetch = globalThis.fetch;
let dir = '';
let base = '';
let closeServer = (): void => {};
const calls: string[] = [];
let ai: AiStatus = { local: true, chosen: 'claude', list: [
  { id: 'claude', label: '클로드', state: 'ready', hint: '' },
  { id: 'codex', label: 'GPT', state: 'login', hint: '' },
  { id: 'antigravity', label: '구글', state: 'install', hint: '' },
] };

const fakeLink: AiLink = {
  status: async () => ({ chosen: null, chosenLabel: null, list: [] }),
  choose: async () => ({ chosen: null, chosenLabel: null, list: [] }),
  login: async () => ({ chosen: null, chosenLabel: null, list: [] }),
  current: () => null,
  close: async () => ({ leftover: false }),
};

beforeAll(async () => {
  registerHrRank();
  registerHrTone();
  registerHrItems();
  registerHrDrafts();
  dir = mkdtempSync(join(tmpdir(), 'hr-screens-'));
  const { server, queue } = createApp({ store: new Store(dir), ai: fakeLink, webDir: join(dir, 'web'), google: { env: {} } });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  closeServer = () => {
    queue.close();
    server.close();
    server.closeAllConnections();
  };
  // 설치한 앱 주소(127.0.0.1)처럼 보이게 함
  Object.defineProperty(window, 'location', {
    value: { ...window.location, hostname: '127.0.0.1', protocol: 'http:', origin: 'http://127.0.0.1:4780', pathname: '/', hash: '' },
    configurable: true,
  });
  const meta = document.createElement('meta');
  meta.httpEquiv = 'Content-Security-Policy';
  meta.content = "connect-src https://127.0.0.1 'self'";
  document.head.append(meta);
  globalThis.fetch = (async (u: RequestInfo | URL, o?: RequestInit) => {
    const url = String(u);
    const path = url.split('?')[0]!;
    calls.push(`${o?.method ?? 'GET'} ${path}`);
    if (path === '/api/status') return new Response(JSON.stringify(ai), { headers: { 'content-type': 'application/json' } });
    if (path.startsWith('/api/hr/')) {
      let body = o?.body as unknown;
      if (body && typeof body === 'object' && 'arrayBuffer' in (body as Blob)) body = Buffer.from(await (body as Blob).arrayBuffer());
      const r = await origFetch(base + url.replace('/api/hr/', '/api/'), { method: o?.method, headers: o?.headers as Record<string, string>, body: body as BodyInit });
      return new Response(await r.text(), { status: r.status, headers: { 'content-type': r.headers.get('content-type') ?? '' } });
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;
});

afterAll(() => {
  globalThis.fetch = origFetch;
  closeServer();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  setMock(false);
  resetAiPickerForTest();
  resetHrForTest();
  resetHomeForTest();
  document.body.innerHTML = '<div id="app"></div>';
});

describe('대문', () => {
  it('대문 CSS: 2안만 남고, 폭을 넓게 쓰며 버튼·짧은 글은 줄바뀜되지 않음', () => {
    const css = readFileSync(join(__dirname, '../../src/app/screens/home.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = (sel: string): string => {
      const i = css.indexOf(sel + ' {');
      expect(i, sel).toBeGreaterThanOrEqual(0);
      return css.slice(i, css.indexOf('}', i));
    };
    expect(css).not.toMatch(/plan-a/);
    // 모든 규칙이 대문 안에서만 걸림
    for (const sel of css.split('}').map((b) => b.split('{')[0].trim()).filter((x) => x && !x.startsWith('@')))
      for (const one of sel.split(',')) expect(one.trim(), one).toMatch(/^\.home/);
    expect(rule('.home')).toMatch(/width: 100%/);
    expect(rule('.home')).toMatch(/word-break: keep-all/);
    expect(rule('.home')).toMatch(/overflow-wrap: normal/);
    expect(rule('.home .btn')).toMatch(/white-space: nowrap/);
    expect(rule('.home .btn')).toMatch(/flex: none/);
    expect(rule('.home-app .recent')).toMatch(/white-space: nowrap/);
    expect(rule('.home-app .flow .stage .w')).toMatch(/white-space: nowrap/);
    expect(rule('.home-apps')).toMatch(/repeat\(2, minmax\(0, 1fr\)\)/);
  });

  it('AI 확인(문구 통일) 뒤에 두 작성기 카드를 같은 자리로 보이고, 설치 안내는 설정으로 감', async () => {
    mountShell($('#app')!);
    show('home');
    await until(() => $$('.home-ai').length === 3);
    const text = $('.home')!.textContent!;
    for (const w of ['AI 프로그램 확인', '클로드 코드', '코덱스', '안티그래비티', '사용 가능', '로그인 필요', '설치 필요', '로그인 창 열기', '설치 안내 보기', '다시 확인']) expect(text).toContain(w);
    expect(text).toContain('클로드 코드로 글을 씁니다.');
    // 2안(남색 머리띠) 하나만: 1안 class는 없음
    expect([...$('.home')!.classList].sort()).toEqual(['home', 'plan-b']);
    expect($$('[class*="plan-a"]').length).toBe(0);
    // 단계 칸은 「·」 마디마다 한 덩어리
    expect([...$$('[data-home-app="hr"] .stage .w')].map((w) => w.textContent)).toEqual(['설문 만들기', '응답 받기', '생활역량 순서', '표현 정하기', '초안']);
    const apps = $$('[data-home-app]');
    expect(apps.map((a) => a.querySelector('h3')!.textContent)).toEqual(['세부능력 및 특기사항 작성기', '행동특성 및 종합의견 작성기']);
    for (const a of apps) {
      expect(a.querySelector('[data-home-try]')!.textContent).toBe('응답 없이 2단계 해 보기');
      expect(a.querySelector('[data-home-start]')!.textContent).toBe('시작하기');
    }
    // 단계 막대는 대문에서 숨김
    expect($('#stage')!.classList.contains('hide')).toBe(true);
    $('.home-ai.install [data-ai-guide]')!.click();
    expect(state().screen).toBe('settings');
  });

  it('쓸 수 있는 AI가 없으면 막고 안내함', async () => {
    const keep = ai;
    ai = { local: true, chosen: null, list: keep.list.map((x) => ({ ...x, state: x.state === 'ready' ? 'login' : x.state })) };
    try {
      mountShell($('#app')!);
      show('home');
      await until(() => $$('.home-ai').length === 3);
      expect($('.home-notice')!.textContent).toContain('AI 프로그램을 먼저 연결해 주세요.');
      expect($$('[data-home-start]').every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
    } finally {
      ai = keep;
    }
  });
});

describe('종합의견 1단계', () => {
  it('학년·반 → 설문 만들기: 학교급 칸이 없고 300자 고정, 단계 막대는 종합의견 단계', async () => {
    mountShell($('#app')!);
    show('home');
    await until(() => !!$('[data-home-start="hr"]'));
    $('[data-home-start="hr"]')!.click();
    await until(() => state().screen === 'hrClass' && !!$('[data-hr-act="start"]'));
    const screen = $('#screen')!.textContent!;
    expect(screen).not.toMatch(/학교급|중학교|고등학교/);
    expect(screen).toContain('학년 300자(900바이트)');
    expect($$('#steps .step-label').map((x) => x.textContent)).toEqual(['학년·반', '설문 만들기', '응답 올리기']);
    expect($$('#tabs button').map((x) => x.textContent)).toEqual(['설문 만들기', '종합의견 쓰기']);
    // 반이 없으면 설문 만들기는 잠김
    expect(($('#steps [data-go="hrSurvey"]') as HTMLButtonElement).disabled).toBe(true);

    $('[data-hr-set="grade"][data-val="2"]')!.click();
    ($('#hrClassNo') as HTMLInputElement).value = '4';
    $('[data-hr-act="start"]')!.click();
    await until(() => state().screen === 'hrSurvey' && !!$('#hrTitle'));
    expect(hrView()!.settings).toMatchObject({ grade: 2, classNo: '4', charLimit: 300 });
    expect(calls).toContain('POST /api/hr/classes');
    // 1~3번 고정 문항과 구글 설문 만들기 자리
    expect($$('.hr-q.fixed').length).toBe(3);
    expect($('#screen')!.textContent).toContain('구글 설문 만들기');
  });

  it('응답 파일을 올리면 학생이 들어오고, 이미 올린 반은 바꾸기 전에 물음', async () => {
    mountShell($('#app')!);
    show('hrClass');
    await until(() => !!$('[data-hr-act="start"]'));
    $('[data-hr-act="start"]')!.click();
    await until(() => state().screen === 'hrSurvey');
    show('hrUpload');
    await until(() => !!$('#hrFile'));
    const csv = '학번,이름,"올해 맡은 1인 1역은 무엇이었고, 그 일을 어떻게 해 왔나요?"\n90001,가나다,"1년 동안 우유 당번을 맡음."\n';
    const file = new File([csv], '응답.csv', { type: 'text/csv' });
    const input = $('#hrFile') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
    await until(() => (hrView()?.summary.students.length ?? 0) === 1);
    await until(() => $('#screen')!.textContent!.includes('1명 불러옴'));
    // 같은 반에 다시 올리면 먼저 물음
    const input2 = $('#hrFile') as HTMLInputElement;
    Object.defineProperty(input2, 'files', { value: [file], configurable: true });
    input2.dispatchEvent(new Event('change'));
    await until(() => !!$('[data-hr-act="replace"]'));
    expect($('.up-confirm')!.textContent).toContain('모두 지워집니다');
  });

  it('연습 반: 지어낸 응답 20명을 넣은 반을 열고 2단계로 감(다시 눌러도 하나만)', async () => {
    mountShell($('#app')!);
    show('hrClass');
    await until(() => !!$('[data-hr-act="practice"]'));
    $('[data-hr-act="practice"]')!.click();
    await until(() => state().screen === 'hrRank');
    expect(hrView()!.summary.students.length).toBe(20);
    expect(hrView()!.settings.classNo).toBe('연습');
    expect($$('#steps .step-label').map((x) => x.textContent)).toEqual(['생활역량 순서', '표현 정하기', '항목·메모', '초안·내보내기']);
    show('hrClass');
    await until(() => !!$('[data-hr-act="practice"]'));
    $('[data-hr-act="practice"]')!.click();
    await until(() => state().screen === 'hrRank');
    await flush(2);
    const list = (await (await fetch('/api/hr/classes')).json()) as { classes: { settings: { classNo: string } }[] };
    expect(list.classes.filter((c) => c.settings.classNo === '연습')).toHaveLength(1);
  });
});
