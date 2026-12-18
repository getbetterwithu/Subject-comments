import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

// 이 Node는 내장 localStorage가 jsdom 것을 가려 메서드가 없음 → 메모리 저장소로 바꿔 끼움(가져오기보다 먼저)
vi.hoisted(() => {
  class MemStorage {
    private m = new Map<string, string>();
    get length() { return this.m.size; }
    key(i: number) { return [...this.m.keys()][i] ?? null; }
    getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
    setItem(k: string, v: string) { this.m.set(k, String(v)); }
    removeItem(k: string) { this.m.delete(k); }
    clear() { this.m.clear(); }
  }
  for (const name of ['localStorage', 'sessionStorage']) {
    Object.defineProperty(globalThis, name, { value: new MemStorage(), configurable: true, writable: true });
  }
});

// 「시험」 단추가 실제 API로 나가지 않게 가짜 시험기를 꽂음
const testKeyMock = vi.fn(async () => ({ ok: true, message: '정상 · claude-haiku-5-5' }));

import '../../src/app/screens/start';
import '../../src/app/screens/settings';
import { mountShell, show } from '../../src/app/router';
import { replaceState, emptyState, exportJson, update, state } from '../../src/app/store';
import { settings, resetSettingsCache } from '../../src/app/settings';
import { listKeys, clearKeys } from '../../src/app/keyStore';
import { setKeyTester, setMock } from '../../src/app/ai';
import { buildGateway, guessKey, words } from '../../src/app/screens/settings.logic';

// 가짜 키(실제 키 아님)
const ANT = 'sk-ant-api03-TESTONLYzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzAB12';
const GEM = 'AIzaTESTONLYqqqqqqqqqqqqqqqqqqqqqqqCD34';
const GWK = 'baze_TESTONLYwwwwwwwwwwwwwwwwwwwwEF56';
const SAMPLE =
  '{"providers":{"baze-claude":{"name":"BAZE Claude","baseUrl":"https://api.baze.co/v1/gateway/claude","api":"anthropic-messages","compat":{"forceAdaptiveThinking":true},"authHeader":true,"models":[{"id":"claude-sonnet-5-5"},{"id":"claude-haiku-5-5"}]}}}';

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[];
const type = (sel: string, v: string) => {
  const el = $(sel) as HTMLInputElement | HTMLTextAreaElement;
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
const flush = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
};

describe('설정 계산', () => {
  it('키 판별 표시', () => {
    expect(guessKey(ANT)).toEqual({ kind: 'anthropic', label: 'Claude' });
    expect(guessKey(GEM)).toEqual({ kind: 'gemini', label: 'Gemini' });
    expect(guessKey('sk-proj-x').kind).toBe('openai');
    expect(guessKey(GWK)).toEqual({ kind: 'unknown', label: '공유받은 키' });
    expect(guessKey('  ').kind).toBe('empty');
  });
  it('게이트웨이: JSON 또는 칸 입력', () => {
    expect(buildGateway({ json: SAMPLE, name: '', url: '', auth: 'x-api-key', models: '' })).toMatchObject({
      name: 'BAZE Claude', authHeader: 'bearer', models: ['claude-sonnet-5-5', 'claude-haiku-5-5'],
    });
    expect(buildGateway({ json: '', name: '우리 게이트웨이', url: 'https://gw.example.com/', auth: 'x-api-key', models: 'claude-haiku-5-5, claude-sonnet-5-5' })).toMatchObject({
      name: '우리 게이트웨이', baseUrl: 'https://gw.example.com', authHeader: 'x-api-key', models: ['claude-haiku-5-5', 'claude-sonnet-5-5'],
    });
    expect(() => buildGateway({ json: '', name: '', url: 'http://gw.example.com', auth: 'bearer', models: 'm' })).toThrow('https');
  });
  it('분량·목록 다듬기', () => {
    expect(words('한빛고, 한빛고등학교\n한빛제')).toEqual(['한빛고', '한빛고등학교', '한빛제']);
  });
});

describe('설정 화면', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    setMock(false);
    setKeyTester(testKeyMock);
    resetSettingsCache();
    clearKeys();
    testKeyMock.mockClear();
    replaceState(emptyState());
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.getElementById('app')!);
    show('settings');
  });

  it('키를 붙여 넣으면 종류 표시, 추가하면 끝 4자리만 보이고 값은 화면·JSON·로그 어디에도 없음', async () => {
    const log = vi.spyOn(console, 'log');
    const warn = vi.spyOn(console, 'warn');
    const err = vi.spyOn(console, 'error');
    type('#kvalue', ANT);
    expect($('[data-role="kind"]')?.textContent).toBe('Claude');
    $('[data-act="add"]')!.click();
    type('#kvalue', GEM);
    expect($('[data-role="kind"]')?.textContent).toBe('Gemini');
    $('[data-act="add"]')!.click();

    expect(listKeys().map((k) => k.kind)).toEqual(['anthropic', 'gemini']);
    const rows = $$('.keyrow');
    expect(rows.length).toBe(2);
    expect(rows[0]!.textContent).toContain('Claude 키');
    expect(rows[0]!.textContent).toContain('끝자리 AB12');
    expect(rows[0]!.textContent).toContain('연결됨');
    expect(rows[0]!.textContent).toContain('먼저 씀');
    expect(rows[1]!.textContent).toContain('Gemini 키');
    expect(rows[1]!.textContent).toContain('끝자리 CD34');
    expect(rows[1]!.textContent).not.toContain('먼저 씀');
    // 모델 이름·모델 칸은 화면 어디에도 없음
    expect(document.body.textContent).not.toMatch(/claude-|gemini-|모델/i);
    expect($('#mwrite') ?? $('#mlight') ?? $('#gwrite') ?? $('#glight') ?? $('#kname')).toBeNull();

    // 화면(입력칸 값 포함), 작업 JSON, 설정, 콘솔에 키 값이 없음
    const inputs = $$('input, textarea').map((x) => (x as HTMLInputElement).value).join('|');
    for (const key of [ANT, GEM]) {
      expect(document.body.innerHTML).not.toContain(key);
      expect(inputs).not.toContain(key);
      expect(exportJson()).not.toContain(key);
      expect(localStorage.getItem('seteuk.settings') ?? '').not.toContain(key);
    }
    const logged = [...log.mock.calls, ...warn.mock.calls, ...err.mock.calls].flat().map(String).join('\n');
    expect(logged).not.toContain(ANT);
    // 기억 끔(기본): 키는 sessionStorage에만
    expect(settings().remember).toBe(false);
    expect(localStorage.getItem('seteuk.keys')).toBeNull();
    expect(sessionStorage.getItem('seteuk.keys')).toContain('AB12');
  });

  it('판별 안 되는 키는 공유받은 키 묶음을 열고, 받은 설정으로 추가하면 새로 고침 단추', () => {
    expect($('#gw summary')?.textContent).toBe('공유받은 키가 있으면 입력해주세요. 재공유는 금지');
    expect(($('#gw') as HTMLDetailsElement).open).toBe(false);
    type('#kvalue', GWK);
    expect($('[data-role="kind"]')?.textContent).toBe('공유받은 키');
    expect(($('#gw') as HTMLDetailsElement).open).toBe(true);
    $('[data-act="add"]')!.click();
    expect($('.err')?.textContent).toContain('공유받은 키');
    expect(listKeys()).toEqual([]);

    type('#gjson', SAMPLE);
    type('#gkey', GWK);
    $('[data-act="addGw"]')!.click();
    const k = listKeys()[0]!;
    expect(k.kind).toBe('gateway');
    expect(k.gateway?.baseUrl).toBe('https://api.baze.co/v1/gateway/claude');
    expect($('.keyrow')?.textContent).toContain('BAZE Claude');
    expect($('[data-act="reload"]')?.textContent).toBe('새로 고침');
    expect(document.body.innerHTML).not.toContain(GWK);
  });

  it('공유받은 키: 받은 설정이나 키가 없으면 한국어로 알리고 추가하지 않음', () => {
    ($('#gw') as HTMLDetailsElement).open = true;
    $('[data-act="addGw"]')!.click();
    expect($('.err')?.textContent).toBe('받은 설정을 붙여 넣어 주세요');
    type('#gjson', SAMPLE);
    $('[data-act="addGw"]')!.click();
    expect($('.err')?.textContent).toBe('키를 넣어 주세요');
    expect(listKeys()).toEqual([]);
    type('#gjson', '{"providers":');
    type('#gkey', GWK);
    $('[data-act="addGw"]')!.click();
    expect($('.err')?.textContent).toBe('받은 설정을 읽지 못했습니다. 받은 글을 처음부터 끝까지 그대로 붙여 넣어 주세요');
    type('#gjson', SAMPLE);
    type('#gkey', GWK);
    $('[data-act="addGw"]')!.click();
    expect(listKeys()[0]?.gateway).toMatchObject({ name: 'BAZE Claude', authHeader: 'bearer' });
  });

  it('먼저 쓰기·지우기·연결 확인', async () => {
    for (const v of [ANT, GEM]) {
      type('#kvalue', v);
      $('[data-act="add"]')!.click();
    }
    const [a, b] = listKeys();
    expect($(`[data-act="first"][data-id="${a!.id}"]`)).toBeNull();
    $(`[data-act="first"][data-id="${b!.id}"]`)!.click();
    expect(listKeys().map((k) => k.id)).toEqual([b!.id, a!.id]);
    expect($(`[data-key="${b!.id}"]`)?.textContent).toContain('먼저 씀');

    $(`[data-act="test"][data-id="${a!.id}"]`)!.click();
    expect($(`[data-act="test"][data-id="${a!.id}"]`)?.textContent).toBe('확인 중');
    await flush();
    expect(testKeyMock).toHaveBeenCalledTimes(1);
    expect($(`[data-key="${a!.id}"]`)?.textContent).toContain('정상 · claude-haiku-5-5');

    $(`[data-act="del"][data-id="${b!.id}"]`)!.click();
    expect(listKeys().map((k) => k.id)).toEqual([a!.id]);
  });

  it('이 컴퓨터에 기억: 켜면 localStorage로 옮기고, 키 모두 지우기는 두 번 눌러야', () => {
    type('#kvalue', ANT);
    $('[data-act="add"]')!.click();
    $('[data-act="remember"]')!.click();
    expect(settings().remember).toBe(true);
    expect(localStorage.getItem('seteuk.keys')).toContain('AB12');
    expect(sessionStorage.getItem('seteuk.keys')).toBeNull();
    expect($('[data-act="remember"]')?.getAttribute('aria-pressed')).toBe('true');
    expect($('.state')?.textContent).toBe('다음에 열어도 남음');

    $('[data-act="clearKeys"]')!.click();
    expect(listKeys().length).toBe(1);
    $('[data-act="clearKeys"]')!.click();
    expect(listKeys().length).toBe(0);
  });

  it('가리기 기본값·쓰면 안 되는 말 저장, 작업 모두 지우기는 두 번', async () => {
    expect($('#target')).toBeNull();
    expect($('.state')?.textContent).toBe('창을 닫으면 지워짐');
    type('#wvalue', '한빛고, 한빛고등학교');
    $('[data-act="addWord"]')!.click();
    type('#wvalue', '한빛제, 한빛고');
    $('[data-act="addWord"]')!.click();
    expect(settings().avoidWords).toEqual(['한빛고', '한빛고등학교', '한빛제']);
    expect($$('.word').map((x) => x.textContent)).toEqual(['한빛고', '한빛고등학교', '한빛제']);
    $('[data-word="한빛고등학교"]')!.click();
    expect(settings().avoidWords).toEqual(['한빛고', '한빛제']);
    const before = settings().maskDefault;
    expect($('.well')?.textContent).toContain(before ? '학생 A' : '홍길동');
    $('[data-act="maskDefault"]')!.click();
    expect(settings().maskDefault).toBe(!before);

    update((w) => {
      w.styleGuide = '지울 것';
    });
    $('[data-act="clearWork"]')!.click();
    await flush();
    expect(state().works.subj.styleGuide).toBe('지울 것');
    $('[data-act="clearWork"]')!.click();
    // 브라우저 저장소에서 먼저 지운 뒤에 화면의 작업을 비우므로 저장소 일이 끝나기를 기다림
    for (let i = 0; i < 200 && state().works.subj.styleGuide; i++) await flush();
    expect(state().works.subj.styleGuide).toBe('');
  });
});
