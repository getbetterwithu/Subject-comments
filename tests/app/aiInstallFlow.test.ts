// AI 설치 안내는 설정 한 곳에만: 설정에서는 「설치하기」, 다른 화면에서는 「설치 안내 보기」로 설정에 감. 합성 자료만 씀.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({
  status: {
    local: true,
    chosen: null,
    list: [
      { id: 'codex', label: 'GPT', state: 'ready', hint: '바로 쓸 수 있습니다.' },
      { id: 'claude', label: '클로드', state: 'install', hint: '이 컴퓨터에 아직 없습니다.' },
      { id: 'antigravity', label: '구글', state: 'login', hint: '로그인이 필요합니다.' },
    ],
  },
  installAi: vi.fn(async (_id: string) => {}),
}));
vi.mock('../../src/app/aiChoice', () => ({
  isLocalApp: () => true,
  getAiStatus: async () => structuredClone(fake.status),
  chooseAi: async () => structuredClone(fake.status),
  openAiLogin: async () => {},
  installAi: fake.installAi,
}));

import '../../src/app/screens/upload';
import { openAiInstall, SETUP_FILE_URL } from '../../src/app/screens/settings';
import { mountShell, settingsPane, show } from '../../src/app/router';
import { clearAll, emptyState, replaceState, state } from '../../src/app/store';
import { AI_INSTALL_EVENT, bindAiPicker, refreshAiStatus, renderAiCards } from '../../src/app/screens/aiPicker';

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const flush = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
};

const origLoc = window.location;
beforeEach(async () => {
  // 이 컴퓨터에 설치한 작업실 화면처럼
  Object.defineProperty(window, 'location', { value: { ...origLoc, hostname: '127.0.0.1', protocol: 'http:', origin: 'http://127.0.0.1:4780', pathname: '/' }, configurable: true });
  await clearAll();
  replaceState(emptyState());
  document.body.innerHTML = '<div id="app"></div>';
  mountShell(document.getElementById('app')!);
  await refreshAiStatus(true);
  fake.installAi.mockClear();
});
afterEach(() => {
  Object.defineProperty(window, 'location', { value: origLoc, configurable: true });
});

describe('설정에서 AI 더하기', () => {
  it('설치가 필요한 AI에 「설치하기」, 누르면 창 없이 설치를 시작하고 도는 동안 카드에 「설치하는 중」', async () => {
    show('settings');
    const btn = $('[data-ai-install="claude"]') as HTMLButtonElement;
    expect(btn.textContent).toBe('설치하기');
    expect($('#aiInstall')!.textContent).toContain('검은 창 없이');
    expect($('#aiInstall')!.textContent).toContain('「허용」만');
    expect($('#aiInstall')!.textContent).toContain('Claude는 유료 요금제');
    const before = structuredClone(fake.status);
    fake.installAi.mockImplementationOnce(async () => {
      fake.status.list[1] = { ...fake.status.list[1]!, installing: true, hint: '설치하고 있습니다. 창 없이 설치하므로 몇 분 걸릴 수 있습니다.' } as never;
    });
    try {
      btn.click();
      await flush();
      expect(fake.installAi).toHaveBeenCalledWith('claude');
      expect($('.ai-note')?.textContent).toContain('저절로 바뀝니다');
      expect($('[data-ai-install="claude"]')).toBeNull();
      const card = $('.ai-card[data-ai-id="claude"]')!;
      expect(card.querySelector('button')!.textContent).toBe('설치하는 중');
      expect((card.querySelector('button') as HTMLButtonElement).disabled).toBe(true);
      expect(card.textContent).toContain('창 없이 설치하므로');
    } finally {
      fake.status = before;
    }
  });

  it('openAiInstall은 설정의 AI 연결 칸으로 바로 감', () => {
    show('upload');
    openAiInstall();
    expect(state().screen).toBe('settings');
    expect(settingsPane()).toBe('ai');
    expect($('.set-row[data-p="ai"]')!.hidden).toBe(false);
    expect($('#aiInstall')).not.toBeNull();
  });
});

describe('다른 화면의 설치 안내는 설정으로 모음', () => {
  it('설정 밖 카드에는 설치 단추·바깥 주소 대신 「설치 안내 보기」만 있고, 누르면 설정으로 감', () => {
    const box = document.createElement('div');
    box.innerHTML = renderAiCards(fake.status as never).s;
    document.body.append(box);
    bindAiPicker(box, () => {});
    expect(box.querySelector('[data-ai-install]')).toBeNull();
    expect(box.querySelector('a[href^="https://"]')).toBeNull();
    const seen = vi.fn();
    document.addEventListener(AI_INSTALL_EVENT, seen);
    (box.querySelector('[data-ai-guide]') as HTMLElement).click();
    expect(seen).toHaveBeenCalled();
    expect(state().screen).toBe('settings');
    expect(settingsPane()).toBe('ai');
  });

  it('세특 화면 코드에 AI 회사 설치 주소가 남지 않음', () => {
    for (const f of ['screens/aiPicker.ts', 'screens/startAiHelper.ts', 'screens/start.ts', 'aiGate.ts']) {
      const src = readFileSync(resolve('src/app', f), 'utf8');
      expect(src, f).not.toMatch(/claude\.ai\/download|chatgpt\.com\/codex|antigravity\.google\/download/);
    }
    expect(SETUP_FILE_URL).toMatch(/\/download\/SeteukStudio-Setup\.cmd$/);
  });
});

describe('설치 파일', () => {
  it('두 번 누르는 파일 하나: 글자는 영문만, setup.ps1을 받아 실행', () => {
    const cmd = readFileSync(resolve('setup/SeteukStudio-Setup.cmd'));
    expect([...cmd].every((b) => b < 128)).toBe(true);
    const t = cmd.toString();
    expect(t).toContain('/download/setup.ps1');
    expect(t).toContain('-ExecutionPolicy Bypass -File "%SETEUK_SETUP%"');
    expect(readFileSync(resolve('scripts/pack.mjs'), 'utf8')).toContain("'SeteukStudio-Setup.cmd'");
  });

  it('setup.ps1: 번호 입력 대신 단추 창, 입력이 막히면 건너뜀, 고른 AI만 설치하고 로그인 창', () => {
    const ps = readFileSync(resolve('setup/setup.ps1'), 'utf8');
    expect(ps).not.toContain('Read-Host');
    expect(ps).toContain("'구독 중인 AI를 선택해 주세요'");
    for (const label of ["'ChatGPT'", "'Claude'", "'Gemini(구글)'"]) expect(ps).toContain(label);
    expect(ps).toContain('Claude는 유료 요금제');
    expect(ps).toMatch(/if \(-not \[Console\]::IsInputRedirected -and \[Environment\]::UserInteractive\) \{ \$Ai = Select-Ai \}/);
    expect(ps).toContain('[switch]$AiOnly');
    expect(ps).toContain('Open-Login $got $tool.Login');
    expect(ps).toContain("Claude\\claude-code\\*\\claude.exe");
    expect(ps).toContain('Programs\\Antigravity\\bin');
  });
});
