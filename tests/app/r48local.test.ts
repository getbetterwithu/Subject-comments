/** 작업군48 2번(설치한 앱): AI가 하나도 없어도 1단계와 응답 올리기는 열어 두고, 「직접 API 키 넣기」를 찾기 쉽게. 지어낸 상태만 씀 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({
  status: {
    local: true,
    chosen: null,
    list: [
      { id: 'codex', label: 'GPT', state: 'install', hint: '이 컴퓨터에 아직 없습니다.' },
      { id: 'claude', label: '클로드', state: 'install', hint: '이 컴퓨터에 아직 없습니다.' },
      { id: 'antigravity', label: '구글', state: 'install', hint: '이 컴퓨터에 아직 없습니다.' },
    ],
  },
}));
vi.mock('../../src/app/aiChoice', () => ({
  isLocalApp: () => true,
  getAiStatus: async () => structuredClone(fake.status),
  chooseAi: async () => structuredClone(fake.status),
  chooseModelMode: async () => structuredClone(fake.status),
  openAiLogin: async () => {},
  installAi: async () => {},
}));

import '../../src/app/screens/home';
import '../../src/app/screens/subject';
import '../../src/app/screens/upload';
import '../../src/app/screens/settings';
import { mountShell, show } from '../../src/app/router';
import { setMock } from '../../src/app/ai';
import { aiGap } from '../../src/app/aiNeed';
import { clearKeys } from '../../src/app/keyStore';
import { clearAll, emptyState, replaceState, state } from '../../src/app/store';
import { refreshAiStatus } from '../../src/app/screens/aiPicker';
import { resetHomeForTest } from '../../src/app/screens/home';

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const flush = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
};

const origLoc = window.location;
beforeEach(async () => {
  Object.defineProperty(window, 'location', { value: { ...origLoc, hostname: '127.0.0.1', protocol: 'http:', origin: 'http://127.0.0.1:4780', pathname: '/', hash: '' }, configurable: true });
  localStorage.clear();
  sessionStorage.clear();
  clearKeys();
  setMock(false);
  resetHomeForTest();
  await clearAll();
  replaceState(emptyState());
  document.body.innerHTML = '<div id="app"></div>';
  mountShell(document.getElementById('app')!);
  await refreshAiStatus(true);
});
afterEach(() => {
  Object.defineProperty(window, 'location', { value: origLoc, configurable: true });
});

describe('2. 설치한 앱에서 AI가 하나도 없을 때', () => {
  it('무엇이 비었는지 프로그램마다 알림', () => {
    const gap = aiGap();
    expect(gap?.local).toBe(true);
    expect(gap?.items).toEqual(['코덱스: 설치 필요', '클로드 코드: 설치 필요', '안티그래비티: 설치 필요', '직접 넣은 API 키: 없음']);
  });

  it('대문 「시작하기」는 열려 있어 1단계(과목 고르기)로 감. 「응답 없이 2단계 해 보기」는 잠김', async () => {
    show('home');
    await flush();
    const start = $('[data-home-start="seteuk"]') as HTMLButtonElement;
    expect(start.disabled).toBe(false);
    expect(($('[data-home-try="seteuk"]') as HTMLButtonElement).disabled).toBe(true);
    // 잠긴 「응답 없이 2단계 해 보기」 버튼 곁에 이유 한 줄(작업군49)
    const why = [...document.querySelectorAll('[data-home-try-why]')];
    expect(why).toHaveLength(2);
    for (const p of why) expect(p.textContent).toBe('2단계 초안을 쓰려면 AI가 필요합니다. 설문 만들기와 응답 올리기는 「시작하기」로 지금 하실 수 있습니다.');
    expect($('.ai-notice-dlg')!.textContent).toContain('1단계(설문 만들기)와 응답 올리기는');
    start.click();
    expect(state().screen).toBe('subject');
    // 1단계 첫 화면에서도 미리 알리고, 응답 올리기 단추가 그대로 있음
    expect($('[data-ai-gap]')!.textContent).toContain('클로드 코드: 설치 필요');
    expect($('[data-ai-gap-install]')).not.toBeNull();
    ($('[data-act="upload"]') as HTMLButtonElement).click();
    expect(state().screen).toBe('upload');
  });

  it('「직접 API 키 넣기」는 펼쳐진 채 보이고, 대문 안내의 단추로 키 입력칸까지 바로 감', async () => {
    show('home');
    await flush();
    $('.ai-notice-dlg [data-ai-keys]')!.click();
    await flush();
    expect(state().screen).toBe('settings');
    const box = $('#apiKeys') as HTMLDetailsElement;
    expect(box.open).toBe(true);
    expect(box.querySelector('#kvalue')).not.toBeNull();
  });
});
