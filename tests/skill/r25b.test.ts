// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { findAppBrowser } from '../../skills/seteuk-studio/scripts/app';
import { buildFocusScript, buildTrayScript, resolveTrayIcon } from '../../skills/seteuk-studio/scripts/tray';
import { handleOAuthRedirect, OAUTH_POPUP_NAME, type OAuthEnv } from '../../src/drive/oauth';
import { mountBootSplash } from '../../src/app/screens/bootSplash';
import { pickAiNotice, renderAiNoticeCard } from '../../src/app/screens/aiNotice';

const ROOT = join(__dirname, '../..');

describe('246-B 앱 창 실행(findAppBrowser)', () => {
  const url = 'http://127.0.0.1:4780/';

  it('Windows에서 크롬이 있으면 크롬 앱 창(--app=)을 고르고, --incognito·임시 프로필을 붙이지 않는다', () => {
    const chrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
    const spec = findAppBrowser(url, 'win32', (p) => p === chrome, { PROGRAMFILES: 'C:\\Program Files' });
    expect(spec.kind).toBe('chrome');
    expect(spec.command).toBe(chrome);
    expect(spec.args).toEqual([`--app=${url}`]);
    expect(spec.args.join(' ')).not.toMatch(/incognito|user-data-dir/i);
  });

  it('크롬이 없고 Edge가 있으면 Edge 앱 창(--app=)을 고른다', () => {
    const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
    const spec = findAppBrowser(url, 'win32', (p) => p === edge, { 'PROGRAMFILES(X86)': 'C:\\Program Files (x86)' });
    expect(spec.kind).toBe('edge');
    expect(spec.command).toBe(edge);
    expect(spec.args).toEqual([`--app=${url}`]);
    expect(spec.args.join(' ')).not.toMatch(/incognito|user-data-dir/i);
  });

  it('크롬과 Edge가 모두 없으면 기본 브라우저(rundll32)로 연다', () => {
    const spec = findAppBrowser(url, 'win32', () => false, { SystemRoot: 'C:\\Windows' });
    expect(spec.kind).toBe('default');
    expect(spec.command).toBe('C:\\Windows\\System32\\rundll32.exe');
    expect(spec.args).toEqual(['url.dll,FileProtocolHandler', url]);
  });

  it('macOS도 Chrome → Edge → open 순서로 고른다', () => {
    const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    const edge = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';
    expect(findAppBrowser(url, 'darwin', (p) => p === chrome).kind).toBe('chrome');
    expect(findAppBrowser(url, 'darwin', (p) => p === edge).kind).toBe('edge');
    expect(findAppBrowser(url, 'darwin', () => false)).toMatchObject({ kind: 'default', command: 'open', args: [url] });
  });
});

describe('246-B launch.vbs · 알림 영역(tray)', () => {
  it('launch.vbs는 검은 창 없이(window style 0) server.mjs를 실행하고 ASCII만 사용한다', () => {
    const vbs = readFileSync(join(ROOT, 'setup/launch.vbs'), 'utf8');
    expect(/^[\x00-\x7F]*$/.test(vbs)).toBe(true);
    expect(vbs).toContain('server.mjs');
    expect(vbs).toContain('shell.Run cmd, 0, False');
    expect(vbs).toContain('NODE_USE_SYSTEM_CA');
  });

  it('resolveTrayIcon은 tray.ico가 있으면 우선 쓰고, 없으면 studio.ico로 대신한다', () => {
    expect(resolveTrayIcon('C:\\app', (p) => p.endsWith('tray.ico'))).toBe('C:\\app\\tray.ico');
    expect(resolveTrayIcon('C:\\app', () => false)).toBe('C:\\app\\studio.ico');
  });

  it('트레이 스크립트에 「열기」, 구분선, 「끄기」가 들어 있고 기존 창 찾기 스크립트가 두 앱 제목을 모두 확인한다', () => {
    const s = buildTrayScript('C:\\app\\tray.ico');
    expect(s).toContain("'열기'");
    expect(s).toContain('ToolStripSeparator');
    expect(s).toContain("'끄기'");
    const f = buildFocusScript();
    expect(f).toContain('학생부 작업실');
    expect(f).toContain('세특 작업실');
  });
});

describe('246-B 구글 로그인 팝업 닫힘 보호', () => {
  const makeEnv = (isPopup: boolean): { env: OAuthEnv; closeWindow: ReturnType<typeof vi.fn>; replaceUrl: ReturnType<typeof vi.fn>; postMessage: ReturnType<typeof vi.fn> } => {
    const closeWindow = vi.fn();
    const replaceUrl = vi.fn();
    const postMessage = vi.fn();
    const env: OAuthEnv = {
      open: () => null,
      channel: () => ({ postMessage, close: () => {}, onmessage: null }),
      random: () => 'r1',
      now: () => 0,
      setTimeout: () => 1,
      clearTimeout: () => {},
      setInterval: () => 1,
      clearInterval: () => {},
      hasFocus: () => true,
      isPopup: () => isPopup,
      location: { protocol: 'http:', hostname: '127.0.0.1', origin: 'http://127.0.0.1:4780', pathname: '/', hash: '#access_token=tok123&expires_in=3600&state=s1' },
      replaceUrl,
      closeWindow,
      showNotice: () => {},
    };
    return { env, closeWindow, replaceUrl, postMessage };
  };

  it('앱 본 창(isPopup=false)으로 토큰이 돌아오면 주소의 토큰만 지우고 닫지 않으며 false를 반환한다', () => {
    const { env, closeWindow, replaceUrl, postMessage } = makeEnv(false);
    expect(OAUTH_POPUP_NAME).toBe('seteuk-drive-login');
    expect(handleOAuthRedirect(env)).toBe(false);
    expect(replaceUrl).toHaveBeenCalledWith('http://127.0.0.1:4780/');
    expect(closeWindow).not.toHaveBeenCalled();
    expect(postMessage).not.toHaveBeenCalled();
  });

  it('구글 로그인 작은 창(isPopup=true)으로 돌아오면 기존처럼 BroadcastChannel로 넘기고 true를 반환한다', () => {
    const { env, replaceUrl, postMessage } = makeEnv(true);
    expect(handleOAuthRedirect(env)).toBe(true);
    expect(replaceUrl).toHaveBeenCalledWith('http://127.0.0.1:4780/');
    expect(postMessage).toHaveBeenCalledTimes(1);
  });
});

describe('246-B 켜지는 화면·앱 창 안 AI 안내(1안)', () => {
  it('mountBootSplash가 로고와 「준비 중」을 그린다', () => {
    const el = document.createElement('div');
    mountBootSplash(el);
    expect(el.textContent).toContain('학생부 작업실');
    expect(el.textContent).toContain('준비 중');
    expect(el.querySelector('svg')).not.toBeNull();
  });

  it('pickAiNotice와 renderAiNoticeCard가 로그인 필요·설치 필요 안내를 1안 문구로 그린다', () => {
    const loginProps = pickAiNotice([
      { id: 'claude', label: 'Claude', state: 'login', hint: '' },
      { id: 'codex', label: 'ChatGPT', state: 'install', hint: '' },
    ]);
    expect(loginProps).toEqual({ kind: 'login', target: { id: 'claude', label: 'Claude' } });
    const wrap = document.createElement('div');
    wrap.innerHTML = renderAiNoticeCard(loginProps!).s;
    expect(wrap.textContent).toContain('Claude에 로그인해 주세요');
    expect(wrap.textContent).toContain('로그인 창 열기');
    expect(wrap.textContent).toContain('다시 확인');
    expect(wrap.textContent).toContain('다른 AI 고르기');

    const instProps = pickAiNotice([{ id: 'codex', label: 'ChatGPT', state: 'install', hint: '' }]);
    expect(instProps).toEqual({ kind: 'install' });
    wrap.innerHTML = renderAiNoticeCard(instProps!).s;
    expect(wrap.textContent).toContain('AI 프로그램을 찾지 못했습니다');
    expect(wrap.textContent).toContain('설치 안내 보기');
  });
});
