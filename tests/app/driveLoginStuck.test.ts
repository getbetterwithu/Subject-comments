// 드라이브 저장·이어 하기 중 구글 로그인 창이 닫히거나, 오류로 돌아오거나, 막히거나, 시간이 지나면
// 「저장하는 중」 표시가 풀리고 단추를 다시 누를 수 있어야 함. 가짜 로그인 창만 씀(구글에 접속하지 않음).
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import '../../src/app/screens/export';
import '../../src/app/screens/start';
import { mountShell, show } from '../../src/app/router';
import { clearAll, emptyState, replaceState, update } from '../../src/app/store';
import { resetSettingsCache } from '../../src/app/settings';
import { DRIVE_CONFIG, forgetToken, OAUTH_CHANNEL, OAUTH_TIMEOUT_MS, POPUP_POLL_MS, POPUP_CLOSED_TICKS, LOGIN_FAILED } from '../../src/drive';

const SHIPPED_ID = DRIVE_CONFIG.clientId;
const SHEET_URL = `https://docs.google.com/spreadsheets/d/${'a'.repeat(30)}/edit`;
const $ = (s: string) => document.querySelector(s) as HTMLElement | null;

let popup: { closed: boolean } | null;
let opened: string[];
let focused: boolean;

beforeEach(async () => {
  localStorage.clear();
  resetSettingsCache();
  forgetToken();
  DRIVE_CONFIG.clientId = '123456789012-abcdefghijk.apps.googleusercontent.com';
  await clearAll();
  replaceState(emptyState());
  document.body.innerHTML = '<div id="app"></div>';
  mountShell(document.getElementById('app')!);
  update((w) => {
    w.cup = { candidates: [{ name: '가', core: '', example: '' }], play: null, order: [0] };
    w.survey = {
      fileName: 'a.xlsx', table: { sheetName: 's', sheetNames: ['s'], headers: [], rows: [] },
      detected: { columns: [], questions: [{ no: 1, col: 2, title: '활동', short: false }], students: [{ row: 0, studentId: '10101', name: '학생가', answers: { 1: '산화 반응을 관찰함' } }], missingIdentity: false },
      useQuestions: [1], title: '과학', common: false, firstSemester: '',
    } as never;
  });
  popup = { closed: false };
  opened = [];
  focused = true;
  vi.spyOn(window, 'open').mockImplementation(((url: string) => {
    opened.push(url);
    return popup;
  }) as never);
  vi.spyOn(document, 'hasFocus').mockImplementation(() => focused);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  DRIVE_CONFIG.clientId = SHIPPED_ID;
});

type Mode = 'save' | 'load';
/** 단추를 누르고, 「…하는 중」이 보이는 것까지 확인 */
async function press(mode: Mode): Promise<HTMLButtonElement> {
  if (mode === 'save') {
    show('export');
  } else {
    show('start');
    ($('#screen .sc-drive input') as HTMLInputElement).value = SHEET_URL;
  }
  const b = $(`#screen [data-act="${mode === 'save' ? 'drive' : 'driveLoad'}"]`) as HTMLButtonElement;
  b.click();
  await vi.waitFor(() => expect(opened.length + (popup ? 0 : 1)).toBeGreaterThan(0));
  return b;
}
const status = () => $('#screen .sc-message')!.textContent ?? '';
const busyText = (mode: Mode) => (mode === 'save' ? '드라이브에 저장하는 중입니다.' : '작업을 불러오는 중입니다.');

async function expectReleased(b: HTMLButtonElement) {
  await vi.waitFor(() => expect(b.hasAttribute('disabled')).toBe(false));
  expect(status()).toBe(LOGIN_FAILED);
}

describe.each(['save', 'load'] as const)('%s: 로그인을 마치지 못하면 풀림', (mode) => {
  it('로그인 창을 닫음(구글 오류 화면에서 닫은 경우 포함)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const b = await press(mode);
    expect(b.hasAttribute('disabled')).toBe(true);
    expect(status()).toBe(busyText(mode));
    vi.advanceTimersByTime(POPUP_POLL_MS * 10);
    await Promise.resolve();
    expect(b.hasAttribute('disabled')).toBe(true); // 열려 있는 동안은 기다림
    popup!.closed = true;
    vi.advanceTimersByTime(POPUP_POLL_MS * POPUP_CLOSED_TICKS);
    vi.useRealTimers();
    await expectReleased(b);
  });

  it('구글이 오류로 돌려보냄', async () => {
    const b = await press(mode);
    const state = new URL(opened[0]).searchParams.get('state');
    const ch = new BroadcastChannel(OAUTH_CHANNEL);
    ch.postMessage({ state, error: 'access_denied' });
    ch.close();
    await expectReleased(b);
  });

  it('시간 초과', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    focused = false; // 로그인 창을 연 채 다른 곳에 있음
    const b = await press(mode);
    vi.advanceTimersByTime(OAUTH_TIMEOUT_MS);
    vi.useRealTimers();
    await expectReleased(b);
  });

  it('로그인 창이 막힘', async () => {
    popup = null;
    const b = await press(mode);
    await vi.waitFor(() => expect(b.hasAttribute('disabled')).toBe(false));
    expect(status()).toBe('로그인 창이 막혔습니다. 이 사이트의 팝업을 허용해 주세요.');
  });
});
