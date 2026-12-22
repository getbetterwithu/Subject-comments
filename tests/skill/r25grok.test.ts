/** 247 그록 검토 반영: 앱 창 브라우저 고르기(저장이 갈리지 않게), 끄기 전 저장, 앱 창만 앞으로, launch.vbs 실패 기록 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browserOfProgId, chooseAppBrowser } from '../../skills/seteuk-studio/scripts/app';
import { createFarewell } from '../../skills/seteuk-studio/scripts/farewell';
import { buildFocusScript, buildTrayScript, encodePs, isAppWindowTitle, isBrowserWindowClass, powershellExe } from '../../skills/seteuk-studio/scripts/tray';
import { listenForQuit } from '../../src/app/quitSave';

const win = process.platform === 'win32';
const url = 'http://127.0.0.1:4780/';
const env = { PROGRAMFILES: 'C:\\Program Files', 'PROGRAMFILES(X86)': 'C:\\Program Files (x86)', SystemRoot: 'C:\\Windows' };
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const has = (...files: string[]) => (p: string) => files.includes(p);

describe('앱 창 브라우저 고르기(예전 저장이 있는 브라우저를 씀)', () => {
  it('기본 브라우저 표시(ProgId)를 크롬·Edge·그 밖으로 나눔', () => {
    expect(browserOfProgId('ChromeHTML')).toBe('chrome');
    expect(browserOfProgId('ChromeHTML.ABCDEF')).toBe('chrome');
    expect(browserOfProgId('MSEdgeHTM')).toBe('edge');
    expect(browserOfProgId('FirefoxURL-308046B0AF4A39CB')).toBe('other');
    expect(browserOfProgId('WhaleHTML')).toBe('other');
    expect(browserOfProgId(null)).toBeNull();
  });

  it('처음 켤 때 기본 브라우저가 Edge이면 크롬이 있어도 Edge 앱 창', () => {
    const r = chooseAppBrowser(url, undefined, 'MSEdgeHTM', 'win32', has(CHROME, EDGE), env);
    expect(r).toMatchObject({ fresh: true, spec: { kind: 'edge', command: EDGE, args: [`--app=${url}`] } });
  });

  it('처음 켤 때 기본 브라우저가 크롬이면 크롬 앱 창', () => {
    expect(chooseAppBrowser(url, undefined, 'ChromeHTML', 'win32', has(CHROME, EDGE), env).spec.kind).toBe('chrome');
  });

  it('기본 브라우저가 크롬·Edge가 아니거나 읽지 못하면 크롬 → Edge → 기본 브라우저', () => {
    expect(chooseAppBrowser(url, undefined, 'FirefoxURL-1', 'win32', has(CHROME, EDGE), env).spec.kind).toBe('chrome');
    expect(chooseAppBrowser(url, undefined, 'FirefoxURL-1', 'win32', has(EDGE), env).spec.kind).toBe('edge');
    expect(chooseAppBrowser(url, undefined, null, 'win32', has(), env).spec).toMatchObject({ kind: 'default', args: ['url.dll,FileProtocolHandler', url] });
    // 기본 브라우저가 Edge라는데 Edge 파일이 없으면 순서대로
    expect(chooseAppBrowser(url, undefined, 'MSEdgeHTM', 'win32', has(CHROME), env).spec.kind).toBe('chrome');
  });

  it('한 번 고른 것은 기본 브라우저가 바뀌어도 그대로 씀(다시 적지 않음)', () => {
    expect(chooseAppBrowser(url, 'edge', 'ChromeHTML', 'win32', has(CHROME, EDGE), env)).toMatchObject({ fresh: false, spec: { kind: 'edge' } });
    expect(chooseAppBrowser(url, 'chrome', 'MSEdgeHTM', 'win32', has(CHROME, EDGE), env)).toMatchObject({ fresh: false, spec: { kind: 'chrome' } });
    expect(chooseAppBrowser(url, 'default', 'ChromeHTML', 'win32', has(CHROME, EDGE), env)).toMatchObject({ fresh: false, spec: { kind: 'default' } });
  });

  it('고른 브라우저가 지워졌거나 적힌 값이 이상하면 처음처럼 다시 고르고 새로 적음', () => {
    expect(chooseAppBrowser(url, 'chrome', 'MSEdgeHTM', 'win32', has(EDGE), env)).toMatchObject({ fresh: true, spec: { kind: 'edge' } });
    expect(chooseAppBrowser(url, 'firefox', 'ChromeHTML', 'win32', has(CHROME, EDGE), env)).toMatchObject({ fresh: true, spec: { kind: 'chrome' } });
  });

  it('어느 쪽이든 --incognito·임시 프로필을 붙이지 않음', () => {
    for (const saved of [undefined, 'chrome', 'edge', 'default']) {
      expect(chooseAppBrowser(url, saved, 'MSEdgeHTM', 'win32', has(CHROME, EDGE), env).spec.args.join(' ')).not.toMatch(/incognito|user-data-dir/i);
    }
  });

  it('맥도 한 번 고른 것을 그대로 씀', () => {
    const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    const edge = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';
    expect(chooseAppBrowser(url, 'edge', null, 'darwin', has(chrome, edge), {}).spec.kind).toBe('edge');
    expect(chooseAppBrowser(url, undefined, null, 'darwin', has(chrome, edge), {}).spec.kind).toBe('chrome');
  });

  it('고른 것은 settings.json의 appBrowser에 다른 칸을 지우지 않고 적음(코드 확인)', () => {
    const src = readFileSync(resolve('skills/seteuk-studio/scripts/app.ts'), 'utf8');
    expect(src).toContain("store.set('appBrowser', spec.kind)");
    expect(src).toContain('JSON.stringify({ ...read(), [key]: value }');
    expect(src).toContain('UrlAssociations\\\\http\\\\UserChoice');
  });
});

describe('끄기 전 저장(/api/bye)', () => {
  const servers: Server[] = [];
  afterEach(() => {
    for (const s of servers.splice(0)) {
      s.closeAllConnections();
      s.close();
    }
  });
  async function up(holdMs?: number) {
    const fw = createFarewell(holdMs);
    const server = createServer((req, res) => {
      if (!fw.handle(req, res, (req.url ?? '/').split('?')[0]!)) { res.statusCode = 404; res.end(); }
    });
    servers.push(server);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const addr = server.address() as { port: number };
    return { fw, base: `http://127.0.0.1:${addr.port}`, origin: `http://127.0.0.1:${addr.port}` };
  }

  it('걸어 둔 화면에 저장을 시키고, 답이 오면 바로 끝남', async () => {
    const { fw, base, origin } = await up();
    const waiting = fetch(`${base}/api/bye`).then((r) => r.json());
    await new Promise((r) => setTimeout(r, 50));
    const asked = fw.askSave(5000);
    expect(await waiting).toEqual({ save: true });
    const ack = await fetch(`${base}/api/bye`, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: '{}' });
    expect(ack.status).toBe(200);
    expect(await asked).toEqual({ asked: 1, saved: 1 });
  });

  it('기다리는 화면이 없으면 바로, 답이 없으면 상한에서 끝남(끄기는 이어 감)', async () => {
    const { fw, base } = await up();
    expect(await fw.askSave(5000)).toEqual({ asked: 0, saved: 0 });
    const waiting = fetch(`${base}/api/bye`).then((r) => r.json());
    await new Promise((r) => setTimeout(r, 50));
    const t = Date.now();
    expect(await fw.askSave(300)).toEqual({ asked: 1, saved: 0 });
    expect(Date.now() - t).toBeGreaterThanOrEqual(250);
    expect(await waiting).toEqual({ save: true });
  });

  it('다른 사이트에서 온 요청은 받지 않음, 오래 걸어 두면 빈 답으로 풀어 줌', async () => {
    const { base } = await up(100);
    expect((await fetch(`${base}/api/bye`, { headers: { origin: 'https://evil.example' } })).status).toBe(403);
    expect((await fetch(`${base}/api/bye`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: '{}' })).status).toBe(403);
    expect((await fetch(`${base}/api/bye`, { headers: { 'sec-fetch-site': 'cross-site' } })).status).toBe(403);
    expect(await (await fetch(`${base}/api/bye`)).json()).toEqual({ save: false });
  });

  it('화면: 저장하라는 답이 오면 고친 것이 있을 때만 저장하고 알림, 빈 답이면 다시 걺', async () => {
    const answers = [{ save: false }, { save: true }];
    const calls: string[] = [];
    const fake = vi.fn(async (u: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${u}`);
      return new Response(JSON.stringify(init?.method === 'POST' ? { ok: true } : answers.shift()), { status: 200 });
    });
    const saveNow = vi.fn(async () => {});
    expect(await listenForQuit({ fetch: fake, isDirty: () => true, saveNow, sleep: async () => {} })).toBe('saved');
    expect(saveNow).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(['GET /api/bye', 'GET /api/bye', 'POST /api/bye']);
    const clean = vi.fn(async () => {});
    answers.push({ save: true });
    await listenForQuit({ fetch: fake, isDirty: () => false, saveNow: clean, sleep: async () => {} });
    expect(clean).not.toHaveBeenCalled();
  });

  it('화면: 저장이 실패해도 알리고, 서버가 이 길을 모르면(앞 판) 멈춤, 계속 닿지 않으면 쉬다가 멈춤', async () => {
    const posted = vi.fn();
    const ok = await listenForQuit({
      fetch: async (_u, init) => (init?.method === 'POST' ? (posted(), new Response('{}')) : new Response('{"save":true}')),
      isDirty: () => true,
      saveNow: async () => { throw new Error('disk'); },
      sleep: async () => {},
    });
    expect(ok).toBe('saved');
    expect(posted).toHaveBeenCalledTimes(1);
    expect(await listenForQuit({ fetch: async () => new Response('', { status: 404 }), isDirty: () => false, saveNow: async () => {}, sleep: async () => {} })).toBe('stopped');
    const sleep = vi.fn(async () => {});
    expect(await listenForQuit({ fetch: async () => { throw new Error('off'); }, isDirty: () => false, saveNow: async () => {}, sleep })).toBe('stopped');
    expect(sleep).toHaveBeenCalledTimes(30);
  });

  it('app.ts의 「끄기」는 저장을 시킨 뒤에 끄고, main.ts는 설치한 화면에서만 기다림', () => {
    const app = readFileSync(resolve('skills/seteuk-studio/scripts/app.ts'), 'utf8');
    expect(app).toMatch(/farewell\.askSave\(SAVE_WAIT_MS\)[\s\S]{0,300}\.finally\(\(\) => void stopper\.requestStop\('SIGTERM'\)\)/);
    const main = readFileSync(resolve('src/app/main.ts'), 'utf8');
    expect(main).toContain('if (!demo && isLocalApp())');
  });
});

describe('두 번째 실행 때 앱 창만 앞으로', () => {
  it('제목: 앱 화면과 브라우저 창 제목은 맞고, 로그인 창·설치 창은 아님', () => {
    for (const t of ['학생부 작업실', '학생부 작업실 · 설정', '학생부 작업실 - Chrome', '세특 작업실', '세특 작업실 - Microsoft Edge']) expect(isAppWindowTitle(t), t).toBe(true);
    for (const t of ['학생부 작업실 로그인', '학생부 작업실 설치', '학생부 작업실 AI 설치', '관리자: 학생부 작업실', '세특 작업실 로그인', '']) expect(isAppWindowTitle(t), t).toBe(false);
  });

  it('창 종류: 크로미엄 계열·파이어폭스 창만, 명령 창·설치 창(WinForms)은 아님', () => {
    expect(isBrowserWindowClass('Chrome_WidgetWin_1')).toBe(true);
    expect(isBrowserWindowClass('MozillaWindowClass')).toBe(true);
    for (const c of ['ConsoleWindowClass', 'CASCADIA_HOSTING_WINDOW_CLASS', 'WindowsForms10.Window.8.app.0.141b42a_r6_ad1']) expect(isBrowserWindowClass(c), c).toBe(false);
  });

  it('창 찾기·알림 영역 스크립트는 -EncodedCommand로 넘김(표준 입력으로는 여러 줄 Add-Type과 한글이 돌지 않음)', () => {
    const src = readFileSync(resolve('skills/seteuk-studio/scripts/tray.ts'), 'utf8');
    expect(src).toContain("'-EncodedCommand', encodePs(buildFocusScript())");
    expect(src).toContain("'-EncodedCommand', encodePs(buildTrayScript(opts.iconPath, opts.tooltip))");
    expect(src).not.toContain("'-Command', '-'");
    // 명령 줄 길이 상한(32767자)보다 넉넉히 짧음
    expect(encodePs(buildFocusScript()).length).toBeLessThan(20_000);
    expect(encodePs(buildTrayScript('C:\\Users\\선생님\\AppData\\Local\\SeteukStudio\\app\\tray.ico')).length).toBeLessThan(20_000);
  });

  it('창 찾기 스크립트가 제목 전체 규칙과 창 종류를 함께 봄(일부 일치 없음)', () => {
    const f = buildFocusScript();
    expect(f).not.toContain('t.Contains(');
    expect(f).toContain('IsAppTitle(t)');
    expect(f).toContain('GetClassName');
    expect(f).toContain('IsBrowserClass(cls.ToString())');
  });

  it.skipIf(!win)('윈도우: 스크립트 안의 C# 규칙이 위 규칙과 같게 돈다(창은 건드리지 않음)', () => {
    const titles = ['학생부 작업실', '학생부 작업실 · 설정', '학생부 작업실 로그인', '학생부 작업실 설치', '세특 작업실 - Chrome'];
    const classes = ['Chrome_WidgetWin_1', 'ConsoleWindowClass', 'WindowsForms10.Window.8.app.0.1'];
    // 마지막 줄(창 찾아 앞으로)을 빼고 규칙만 불러 봄
    const body = buildFocusScript().split('\n').filter((l) => !l.startsWith('if ([WinFocus]::FocusByTitle())')).join('\n');
    const probe = [
      body,
      ...titles.map((t) => `Write-Output ("T:" + [WinFocus]::IsAppTitle('${t}'))`),
      ...classes.map((c) => `Write-Output ("C:" + [WinFocus]::IsBrowserClass('${c}'))`),
      '',
    ].join('\n');
    // focusAppWindow와 같은 방식(-EncodedCommand)으로 넘김
    const r = spawnSync(powershellExe(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodePs(probe)], { encoding: 'utf8', windowsHide: true, timeout: 60_000 });
    const lines = r.stdout.split(/\r?\n/).filter((l) => /^[TC]:/.test(l));
    expect(lines, r.stderr).toEqual([
      ...titles.map((t) => `T:${isAppWindowTitle(t) ? 'True' : 'False'}`),
      ...classes.map((c) => `C:${isBrowserWindowClass(c) ? 'True' : 'False'}`),
    ]);
  }, 90_000);
});

describe('launch.vbs가 켜지 못하면 기록 한 줄(창 없음)', () => {
  it('ASCII만, 실패 때 logs\\studio.log에 적고 창은 띄우지 않음', () => {
    const vbs = readFileSync(resolve('setup/launch.vbs'), 'latin1');
    expect(/[^\x00-\x7f]/.test(vbs)).toBe(false);
    expect(vbs).toContain('shell.Run cmd, 0, False');
    expect(vbs).toContain('On Error Resume Next');
    expect(vbs).toContain('"studio.log"');
    expect(vbs).not.toMatch(/MsgBox|Popup/i);
  });

  it.skipIf(!win)('윈도우: server.mjs가 없을 때와 node를 찾지 못할 때 기록이 남고, 잘 켜지면 남지 않음', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'seteuk-launch-'));
    try {
      const app = join(tmp, 'app');
      mkdirSync(app);
      copyFileSync(resolve('setup/launch.vbs'), join(app, 'launch.vbs'));
      const log = join(tmp, 'logs', 'studio.log');
      const cscript = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cscript.exe');
      const run = (path: string) => spawnSync(cscript, ['//nologo', join(app, 'launch.vbs')], { env: { ...process.env, PATH: path, Path: path }, encoding: 'utf8', windowsHide: true, timeout: 60_000 });
      const sys32 = join(process.env.SystemRoot || 'C:\\Windows', 'System32');

      let r = run(sys32);
      expect(r.status).toBe(1);
      expect(readFileSync(log, 'utf8')).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d launch\.vbs: server\.mjs is missing/m);

      writeFileSync(join(app, 'server.mjs'), 'process.exit(0)\n');
      r = run(sys32);
      expect(r.status).toBe(1);
      expect(readFileSync(log, 'utf8')).toMatch(/launch\.vbs: could not start node \(error -?\d+\)/);

      rmSync(log);
      const nodeDir = join(tmp, 'node');
      mkdirSync(nodeDir);
      copyFileSync(process.execPath, join(nodeDir, 'node.exe'));
      r = run(sys32);
      expect(r.status).toBe(0);
      expect(existsSync(log)).toBe(false);
    } finally {
      rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
    }
  }, 120_000);
});
