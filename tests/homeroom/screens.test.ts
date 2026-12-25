/** 합친 앱 화면: 대문(AI 확인 → 두 작성기) · 종합의견 1단계(학년·반 · 설문 만들기 · 응답 올리기) · 연습 반 · 단계 막대 */
import 'fake-indexeddb/auto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../src/app/screens/start';
import '../../src/app/screens/settings';
import { resetHomeForTest } from '../../src/app/screens/home';
import { resetHrClassForTest } from '../../src/homeroom/screens/klass';
import { hr, openHrClass as openForWriteScreens } from '../../src/homeroom/screens/hrState';
import { resetHrQuestionsForTest, SAVE_AFTER_MS } from '../../src/homeroom/screens/questions';
import { resetHrSurveyForTest, setHrCopyForTest } from '../../src/homeroom/screens/survey';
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
import { hrApi } from '../../src/homeroom/api';
import * as hrGoogle from '../../src/homeroom/google';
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
let store: Store;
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
  store = new Store(dir);
  const { server, queue } = createApp({ store, ai: fakeLink, webDir: join(dir, 'web'), google: { env: {} } });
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
  resetHrClassForTest();
  resetHrQuestionsForTest();
  resetHrSurveyForTest();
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
    // AI가 있을 때는 잠긴 이유 한 줄이 나오지 않음
    expect($$('[data-home-try-why]')).toHaveLength(0);
    // 단계 막대는 대문에서 숨김
    expect($('#stage')!.classList.contains('hide')).toBe(true);
    $('.home-ai.install [data-ai-guide]')!.click();
    expect(state().screen).toBe('settings');
  });

  it('쓸 수 있는 AI가 없으면 안내하되, AI가 필요 없는 1단계로 가는 「시작하기」는 열어 둠(작업군48)', async () => {
    const keep = ai;
    ai = { local: true, chosen: null, list: keep.list.map((x) => ({ ...x, state: x.state === 'ready' ? 'login' : x.state })) };
    try {
      mountShell($('#app')!);
      show('home');
      await until(() => $$('.home-ai').length === 3);
      expect($('.ai-notice-dlg')!.textContent).toContain('로그인해 주세요');
      expect($('.ai-notice-dlg')!.textContent).toContain('로그인 창 열기');
      expect($$('[data-home-start]').every((b) => !(b as HTMLButtonElement).disabled)).toBe(true);
      // AI가 있어야 하는 「응답 없이 2단계 해 보기」는 그대로 잠김
      expect($$('[data-home-try]').every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
      // 잠긴 단추 곁에 이유 한 줄(카드마다)
      const why = $$('[data-home-try-why]');
      expect(why).toHaveLength(2);
      for (const p of why) expect(p.textContent).toBe('2단계 초안을 쓰려면 AI가 필요합니다. 설문 만들기와 응답 올리기는 「시작하기」로 지금 하실 수 있습니다.');
      expect($('.ai-notice-dlg')!.textContent).toContain('1단계(설문 만들기)와 응답 올리기는');
      expect($('.ai-notice-dlg [data-ai-keys]')).not.toBeNull();
    } finally {
      ai = keep;
    }
  });
});

describe('종합의견 1단계', () => {
  it('학년·반 → 문항 고치기 → 설문 만들기: 학교급·작성 시기·다른 학기 글 칸이 없고, 단계 막대는 종합의견 네 칸', async () => {
    mountShell($('#app')!);
    show('home');
    await until(() => !!$('[data-home-start="hr"]'));
    $('[data-home-start="hr"]')!.click();
    await until(() => state().screen === 'hrClass' && !!$('[data-hr-act="start"]'));
    const screen = $('#screen')!.textContent!;
    expect(screen).not.toMatch(/학교급|중학교|고등학교|작성 시기|학기|300자|900바이트/);
    expect(screen).toContain('샘플 응답 20명을 넣은 「연습 반」으로 생활역량 순서와 표현을 정해 볼 수 있습니다. 표현을 AI로 다듬거나 초안을 만들 때는 AI가 필요합니다. 실제 반 자료와 섞이지 않습니다.');
    expect($$('#steps .step-label').map((x) => x.textContent)).toEqual(['학년·반', '문항 고치기', '설문 만들기']);
    expect($$('#tabs button .phase-label').map((x) => x.textContent)).toEqual(['1단계 설문 만들기', '2단계 종합의견 쓰기']);
    // 반이 없으면 문항 고치기·설문 만들기는 잠김
    expect(($('#steps [data-go="hrQuestions"]') as HTMLButtonElement).disabled).toBe(true);
    expect(($('#steps [data-go="hrSurvey"]') as HTMLButtonElement).disabled).toBe(true);
    // 세특과 같은 본문 틀과 부품
    expect($('#screen .screen')!.classList.contains('body')).toBe(true);
    expect($('#screen .sj-page .sj-grid .sj-panel')).not.toBeNull();

    $('[data-hr-set="grade"][data-val="2"]')!.click();
    ($('#hrClassNo') as HTMLInputElement).value = '4';
    $('[data-hr-act="start"]')!.click();
    await until(() => state().screen === 'hrQuestions' && !!$('#hrTitle'));
    expect(hrView()!.settings).toMatchObject({ grade: 2, classNo: '4', charLimit: 300 });
    expect(calls).toContain('POST /api/hr/classes');
    expect($('#screen .screen')!.classList.contains('body')).toBe(true);
    // 1~3번 고정 문항(세특 문항 카드 모양)과 학생에게 보일 모습
    expect($$('.qe-card[data-fixed]').length).toBe(3);
    expect($$('.qe-card[data-fixed]')[2]!.textContent).toContain('고정 · 선택');
    expect($('#hrReqCount')!.textContent).toContain('필수 2문항');
    expect($('.qe-preview #hrPv')!.textContent).toContain('학번');
    // 다음 단계: 설문 만들기
    $('#todo [data-nav="next"]')!.click();
    await until(() => state().screen === 'hrSurvey' && !!$('.fm-grid'));
    expect($('#screen .screen')!.classList.contains('body')).toBe(true);
    expect($('#screen')!.textContent).toContain('내 구글 계정에 설문 만들기');
    expect($('#screen')!.textContent).toContain('문항 다시 고치기');
  });

  it('문항 고치기: 고친 글은 잠시 뒤 저절로 저장되고 미리보기가 바로 바뀜', async () => {
    mountShell($('#app')!);
    show('hrClass');
    await until(() => !!$('[data-hr-act="start"]'));
    $('[data-hr-act="start"]')!.click();
    await until(() => state().screen === 'hrQuestions' && !!$('#hrTitle'));
    const title = $('#hrTitle') as HTMLInputElement;
    title.value = '우리 반 한 해 돌아보기';
    title.dispatchEvent(new Event('input', { bubbles: true }));
    expect($('#hrPv')!.textContent).toContain('우리 반 한 해 돌아보기');
    await until(() => hrView()!.survey.title === '우리 반 한 해 돌아보기', SAVE_AFTER_MS + 3000);
    expect($('#hrSaveNote')!.textContent).toBe('저장했습니다.');
    // 쓰던 칸은 다시 그려지지 않음(같은 칸이 그대로 있음)
    expect($('#hrTitle')).toBe(title);
  });

  it('설문 만들기: 반 파일의 form 칸이 있으면 주소·QR·바로가기 단추를 바로 보이고, 복사 알림은 누른 단추 옆에 뜸', async () => {
    mountShell($('#app')!);
    show('hrClass');
    await until(() => !!$('[data-hr-act="start"]'));
    $('[data-hr-act="start"]')!.click();
    await until(() => state().screen === 'hrQuestions');
    const id = hrView()!.id;
    // 구글에서 만든 것처럼 반 파일에 기록(서버 시험에서 실제 기록 경로를 따로 봄)
    const rec = store.classes.get(id)!;
    rec.form = { formId: 'F1', shareUrl: 'https://docs.google.com/forms/d/e/F1/viewform', editUrl: 'https://docs.google.com/forms/d/F1/edit', madeAt: '2026-12-22T00:00:00.000Z' };
    store.save(rec);
    resetHrForTest();
    mountShell($('#app')!);
    // 새로 고친 것처럼 처음부터 불러와도(서버의 반 파일에서 읽음) 주소가 남음
    show('hrClass');
    await until(() => !!$(`[data-hr-open="${id}"]`) && hrView()?.id === id);
    show('hrSurvey');
    await until(() => state().screen === 'hrSurvey' && !!$('#fm-qr-box'));
    expect(($('#fm-url') as HTMLInputElement).value).toBe('https://docs.google.com/forms/d/e/F1/viewform');
    expect($('#fm-qr-box svg.qr-svg')).not.toBeNull();
    expect(($('#fm-responses') as HTMLAnchorElement).href).toBe('https://docs.google.com/forms/d/F1/edit#responses');
    expect(($('#fm-edit') as HTMLAnchorElement).href).toBe('https://docs.google.com/forms/d/F1/edit');
    expect($$('.fm-qr-side button').map((b) => b.textContent)).toEqual(['크게 보기', '그림으로 저장']);
    expect($('#screen')!.textContent).toContain('내 구글 계정에 설문 다시 만들기');
    const copied: string[] = [];
    setHrCopyForTest(async (t) => void copied.push(t));
    $('#fm-copy-note')!.click();
    await until(() => ($('#fm-copy-note')!.nextElementSibling?.textContent ?? '') === '안내 문구와 함께 복사했습니다.');
    expect(copied[0]).toContain('https://docs.google.com/forms/d/e/F1/viewform');
    expect(copied[0]).toContain('생활 설문입니다');
    // 화면 맨 위 알림 줄은 쓰지 않음
    expect($('#screen .up-note')).toBeNull();
    $('#fm-qr-big')!.click();
    expect($('#qrModal svg.qr-svg')).not.toBeNull();
    $('#qrModalClose')!.click();
  });

  it('설문 만들기: 구글 로그인 실패 시 실패 문구 바로 아래에 Apps Script 글 복사 대안과 사전 알림이 보임(C5)', async () => {
    const readySpy = vi.spyOn(hrGoogle, 'hrGoogleReady').mockReturnValue(true);
    const tokenSpy = vi.spyOn(hrGoogle, 'formToken').mockRejectedValue(new Error('팝업이 막혀 구글 로그인 창을 열지 못했습니다.'));
    try {
      mountShell($('#app')!);
      show('hrClass');
      await until(() => !!$('[data-hr-act="start"]') && !!$('#hrClassNo'));
      ($('#hrClassNo') as HTMLInputElement).value = '7';
      $('#hrClassNo')!.dispatchEvent(new Event('input', { bubbles: true }));
      $('[data-hr-act="start"]')!.click();
      await until(() => state().screen === 'hrQuestions');
      show('hrSurvey');
      await until(() => state().screen === 'hrSurvey' && !!$('#hrScript'));
      const makeBtn = $('[data-hr-act="make"]') as HTMLButtonElement;
      expect(makeBtn.disabled).toBe(false);
      makeBtn.click();
      await until(() => !!$('#hrMakeErr'));
      const warn = $('#hrMakeErr')!;
      expect(warn.textContent).toContain('팝업');
      const box = warn.nextElementSibling as HTMLElement | null;
      expect(box?.id).toBe('hr-fallback');
      expect(box?.textContent).toContain('게시');
      expect(box?.textContent).toContain('응답 받기가 켜집니다');
      const copied: string[] = [];
      setHrCopyForTest(async (t) => void copied.push(t));
      box!.querySelector<HTMLButtonElement>('[data-hr-act="copyscript-near"]')!.click();
      await until(() => copied.length === 1);
      expect(copied[0]).toBe(($('#hrScript') as HTMLTextAreaElement).value);
    } finally {
      readySpy.mockRestore();
      tokenSpy.mockRestore();
    }
  });

  it('응답 파일을 올리면 학생이 들어오고, 이미 올린 반은 바꾸기 전에 물음', async () => {
    mountShell($('#app')!);
    show('hrClass');
    await until(() => !!$('[data-hr-act="start"]'));
    $('[data-hr-act="start"]')!.click();
    await until(() => state().screen === 'hrQuestions');
    show('hrUpload');
    await until(() => !!$('#hrFile'));
    expect($('#screen .screen')!.classList.contains('body')).toBe(true);
    const csv = '학번,이름,"올해 맡은 1인 1역은 무엇이었나요? 그 일을 하던 장면 하나를 골라 언제, 무엇을 했는지 적어 주세요."\n90001,가나다,"1년 동안 우유 당번을 맡음."\n';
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
    expect($('.up-confirm')!.textContent).not.toContain('다른 학기');
  });

  it('연습 반: 샘플 응답 20명을 넣은 반을 열고 2단계로 감(다시 눌러도 하나만)', async () => {
    mountShell($('#app')!);
    show('hrClass');
    await until(() => !!$('[data-hr-act="practice"]'));
    $('[data-hr-act="practice"]')!.click();
    await until(() => state().screen === 'hrRank');
    expect(hrView()!.summary.students.length).toBe(20);
    expect(hrView()!.settings.classNo).toBe('연습');
    expect($$('#steps .step-label').map((x) => x.textContent)).toEqual(['응답 올리기', '생활역량 순서', '표현 정하기', '항목·메모', '초안·내보내기']);
    show('hrClass');
    await until(() => !!$('[data-hr-act="practice"]'));
    $('[data-hr-act="practice"]')!.click();
    await until(() => state().screen === 'hrRank');
    await flush(2);
    const list = (await (await fetch('/api/hr/classes')).json()) as { classes: { settings: { classNo: string } }[] };
    expect(list.classes.filter((c) => c.settings.classNo === '연습')).toHaveLength(1);
  });
});

describe('241 학년·반 바꾸기', () => {
  it('반 칸에 쓰기만 해서는 열린 반·위쪽 줄이 바뀌지 않고, 다른 번호로 저장하면 새 반이 생기며 앞 반은 그대로', async () => {
    mountShell($('#app')!);
    show('hrClass');
    await until(() => !!$('[data-hr-act="start"]'));
    $('[data-hr-set="grade"][data-val="3"]')!.click();
    await until(() => $('[data-hr-set="grade"][data-val="3"]')!.classList.contains('on'));
    ($('#hrClassNo') as HTMLInputElement).value = '9';
    $('#hrClassNo')!.dispatchEvent(new Event('input', { bubbles: true }));
    $('[data-hr-act="start"]')!.click();
    await until(() => state().screen === 'hrQuestions' && hrView()?.settings.classNo === '9');
    const nine = hrView()!.id;
    // 앞 반에 응답을 넣어 둠
    const csv = '학번,이름,"올해 맡은 1인 1역은 무엇이었나요? 그 일을 하던 장면 하나를 골라 언제, 무엇을 했는지 적어 주세요."\n90001,가나다,"1년 동안 우유 당번을 맡음."\n';
    await hrApi.uploadResponses(nine, new File([csv], '응답.csv', { type: 'text/csv' }), false);
    show('hrClass');
    await until(() => state().screen === 'hrClass' && !!$('#hrClassNo'));
    expect($('[data-hr-act="start"]')!.textContent).toContain('이 반 문항 고치기');
    const top = $('#app')!.textContent!;
    calls.length = 0;
    const input = $('#hrClassNo') as HTMLInputElement;
    input.value = '8';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    $('[data-hr-set="grade"][data-val="3"]')!.click();
    await flush(4);
    // 저장 전: 서버에 바꾸라고 보내지 않고, 열린 반·위쪽 줄·단계 막대는 그대로
    expect(calls.filter((c) => c.startsWith('PATCH'))).toEqual([]);
    expect(hrView()!.id).toBe(nine);
    expect(hrView()!.settings.classNo).toBe('9');
    expect($('#app')!.textContent).not.toContain('3학년 8반');
    expect(top).toContain('3학년 9반');
    expect($('[data-hr-act="start"]')!.textContent).toContain('이 반으로 설문 시작');
    // 저장: 새 반이 생기고 앞 반은 이름·학생이 그대로
    ($('#hrClassNo') as HTMLInputElement).value = '8';
    $('[data-hr-act="start"]')!.click();
    await until(() => state().screen === 'hrQuestions' && hrView()?.settings.classNo === '8');
    expect(hrView()!.id).not.toBe(nine);
    expect(hrView()!.summary.students.length).toBe(0);
    expect(store.classes.get(nine)!.settings).toMatchObject({ grade: 3, classNo: '9' });
    expect(store.classes.get(nine)!.students.length).toBe(1);
    expect(calls).toContain('POST /api/hr/classes');
    // 이미 있는 학년·반을 적으면 새로 만들지 않고 그 반을 엶
    show('hrClass');
    await until(() => state().screen === 'hrClass' && !!$('#hrClassNo'));
    const count = store.classes.size;
    ($('#hrClassNo') as HTMLInputElement).value = '9';
    $('#hrClassNo')!.dispatchEvent(new Event('input', { bubbles: true }));
    expect($('[data-hr-act="start"]')!.textContent).toContain('저장된 이 반 열기');
    $('[data-hr-act="start"]')!.click();
    await until(() => hrView()?.id === nine && state().screen === 'hrUpload');
    expect(store.classes.size).toBe(count);
  });

  it('반을 바꾸면 앞 반의 안내 줄(초안을 만들기 시작했습니다 등)을 비움', () => {
    openForWriteScreens('a');
    hr.notice = '1명의 초안을 만들기 시작했습니다. 한 번에 3명씩 씁니다.';
    openForWriteScreens('a');
    expect(hr.notice).not.toBe('');
    openForWriteScreens('b');
    expect(hr.notice).toBe('');
  });
});
