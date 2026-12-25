// 작업군52: 앱 안에서 「학생부 작업실 지우기」. 진짜 %LOCALAPPDATA%는 건드리지 않고 임시 폴더의 가짜 설치본만 씀.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanupScript, handleUninstall, planUninstall, q, type UninstallEnv } from '../../skills/seteuk-studio/scripts/uninstall';
import { SCREEN_WAIT_MS, SCRIPT_WAIT_SEC } from '../../src/app/uninstallWait';

const onWin = process.platform === 'win32';

let base = '';
let local = '';
let root = '';
let desk = '';

function fakeInstall(): void {
  root = join(local, 'SeteukStudio');
  for (const d of ['app', 'node', 'settings', 'logs', 'new-0123abcd', 'my-own-folder']) mkdirSync(join(root, d), { recursive: true });
  for (const f of ['server.mjs', 'index.html', 'version.json']) writeFileSync(join(root, 'app', f), 'x');
  writeFileSync(join(desk, '학생부 작업실.lnk'), 'x');
}

const env = (more: Partial<UninstallEnv> = {}): UninstallEnv => ({
  platform: 'win32', localAppData: local, appDir: join(local, 'SeteukStudio', 'app'), desktop: desk, dataDir: join(local, 'haengteuk'), ...more,
});

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'seteuk-un52-'));
  local = join(base, 'Local');
  desk = join(base, 'Desktop');
  mkdirSync(local, { recursive: true });
  mkdirSync(desk, { recursive: true });
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

describe.skipIf(!onWin)('planUninstall: 이상하면 아무것도 만들지 않음', () => {
  it('윈도우가 아니면 거절', () => {
    fakeInstall();
    expect(planUninstall(env({ platform: 'darwin' }))).toEqual({ ok: false, reason: 'not-windows' });
  });
  it('LOCALAPPDATA가 비었거나 전체 경로가 아니면 거절', () => {
    fakeInstall();
    expect(planUninstall(env({ localAppData: '' })).ok).toBe(false);
    expect(planUninstall(env({ localAppData: '   ' })).ok).toBe(false);
    expect(planUninstall(env({ localAppData: 'Local' })).ok).toBe(false);
  });
  it('설치 폴더가 없거나 표시 파일이 빠지면 거절', () => {
    expect(planUninstall(env())).toEqual({ ok: false, reason: 'not-installed' });
    fakeInstall();
    rmSync(join(root, 'app', 'server.mjs'));
    expect(planUninstall(env())).toEqual({ ok: false, reason: 'not-installed' });
  });
  it('저장소에서 띄운 서버(개발)면 설치본이 있어도 거절', () => {
    fakeInstall();
    expect(planUninstall(env({ appDir: join(base, 'repo', 'skills') }))).toEqual({ ok: false, reason: 'not-installed-run' });
  });
  it('setup.ps1이 만든 것만 목록에 넣고 목록 밖 폴더는 남김', () => {
    fakeInstall();
    const r = planUninstall(env());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.plan.root).toBe(root);
    expect(r.plan.dirs).toEqual(['app', 'app.old', 'node', 'settings', 'logs', 'new-0123abcd'].map((d) => join(root, d)));
    expect(r.plan.dirs.some((d) => d.includes('my-own-folder'))).toBe(false);
    expect(r.plan.links).toEqual([join(desk, '학생부 작업실.lnk'), join(desk, '세특 작업실.lnk')]);
  });
  it('반 자료 폴더가 지울 자리와 겹치면 거절(대소문자·끝 \\ 무시)', () => {
    fakeInstall();
    expect(planUninstall(env({ dataDir: join(root, 'settings', 'haengteuk') }))).toEqual({ ok: false, reason: 'data-inside' });
    expect(planUninstall(env({ dataDir: join(root, 'LOGS') + '\\' }))).toEqual({ ok: false, reason: 'data-inside' });
    expect(planUninstall(env({ dataDir: join(root, 'new-0123abcd', 'x') }))).toEqual({ ok: false, reason: 'data-inside' });
    expect(planUninstall(env({ dataDir: join(root, 'node') }))).toEqual({ ok: false, reason: 'data-inside' });
    expect(planUninstall(env({ dataDir: root.toUpperCase() }))).toEqual({ ok: false, reason: 'data-inside' });
    expect(planUninstall(env({ dataDir: local }))).toEqual({ ok: false, reason: 'data-inside' });
    expect(planUninstall(env({ dataDir: undefined }))).toEqual({ ok: false, reason: 'data-unknown' });
    expect(planUninstall(env({ dataDir: 'haengteuk' }))).toEqual({ ok: false, reason: 'data-unknown' });
    // SeteukStudio 안이면 목록 밖 폴더라도 거절(빈 폴더면 SeteukStudio도 지우므로 넉넉히 막음)
    expect(planUninstall(env({ dataDir: join(root, 'my-own-folder') }))).toEqual({ ok: false, reason: 'data-inside' });
    // 설치 폴더와 나란한 이름(SeteukStudio2)은 겹치지 않음
    expect(planUninstall(env({ dataDir: root + '2' })).ok).toBe(true);
  });
  it('바탕화면을 모르면 바로가기는 건너뜀', () => {
    fakeInstall();
    const r = planUninstall(env({ desktop: undefined }));
    expect(r.ok && r.plan.links).toEqual([]);
  });
});

describe.skipIf(!onWin)('cleanupScript: 목록의 경로만 담김', () => {
  it('경로·pid·휴지통을 담고, 지우기 전에 검사부터 함', () => {
    fakeInstall();
    const r = planUninstall(env());
    if (!r.ok) throw new Error('plan');
    const s = cleanupScript(r.plan, 4242);
    const quoted = [...s.matchAll(/'([A-Za-z]:\\[^']*)'/g)].map((m) => m[1]);
    expect(new Set(quoted)).toEqual(new Set([r.plan.root, ...r.plan.dirs, ...r.plan.links]));
    expect(s).toContain('$ServerPid = 4242');
    expect(s).toContain('SendToRecycleBin');
    expect(s.indexOf('exit 2')).toBeLessThan(s.indexOf('foreach ($d in $Dirs) { Remove-One'));
    expect(s.indexOf('Wait-Process')).toBeLessThan(s.indexOf('foreach ($d in $Dirs) { Remove-One'));
    expect(s).not.toContain('my-own-folder');
    expect(() => cleanupScript(r.plan, 0)).toThrow();
  });
  it('영구 삭제 없이 휴지통으로만 보내고 연결 지점은 건너뜀', () => {
    const s = cleanupScript({ root: 'C:\\L\\SeteukStudio', dirs: ['C:\\L\\SeteukStudio\\app'], links: ['C:\\D\\학생부 작업실.lnk'] }, 7);
    expect(s).not.toMatch(/Remove-Item[^\n]*-Recurse/);
    expect(s).toContain('if (-not $Bin) { exit 4 }');
    expect(s.match(/ReparsePoint/g)?.length).toBeGreaterThanOrEqual(3);
    expect(s.indexOf('exit 4')).toBeLessThan(s.indexOf('foreach ($d in $Dirs) { Remove-One'));
  });
  it('스크립트는 화면보다 먼저 기다리기를 그만둠(화면의 「지우지 못했습니다」가 참)', () => {
    expect(SCRIPT_WAIT_SEC).toBe(15);
    expect(SCREEN_WAIT_MS).toBe(20_000);
    expect(SCRIPT_WAIT_SEC * 1000).toBeLessThan(SCREEN_WAIT_MS);
    const s = cleanupScript({ root: 'C:\\L\\SeteukStudio', dirs: [], links: [] }, 7);
    expect(s).toContain(`Wait-Process -Id $ServerPid -Timeout ${SCRIPT_WAIT_SEC} `);
    expect(s).not.toContain('-Timeout 60');
  });
  it('q(): 파워셸이 작은따옴표로 읽는 ‘ ’ ‚ ‛도 두 번 씀', () => {
    expect(q("a'b")).toBe("'a''b'");
    expect(q('a\u2018b\u2019c\u201Ad\u201Be')).toBe("'a\u2018\u2018b\u2019\u2019c\u201A\u201Ad\u201B\u201Be'");
    expect(q('C:\\x\u2019; Remove-Item C:\\ ;\u2018')).toBe("'C:\\x\u2019\u2019; Remove-Item C:\\ ;\u2018\u2018'");
  });
  it('작은따옴표가 든 경로도 파워셸 글로 막힘 없이 들어감', () => {
    const s = cleanupScript({ root: "C:\\Users\\o'k\\AppData\\Local\\SeteukStudio", dirs: ["C:\\Users\\o'k\\AppData\\Local\\SeteukStudio\\app"], links: [] }, 7);
    expect(s).toContain("'C:\\Users\\o''k\\AppData\\Local\\SeteukStudio'");
  });
  it('파워셸 문법 검사(실행하지 않음)', () => {
    fakeInstall();
    const r = planUninstall(env());
    if (!r.ok) throw new Error('plan');
    const file = join(base, 'check.ps1');
    writeFileSync(file, `\uFEFF${cleanupScript(r.plan, 4242)}`, 'utf8');
    const ps = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const cmd = `$e = $null; [void][System.Management.Automation.Language.Parser]::ParseFile($env:UN52_FILE, [ref]$null, [ref]$e); $e.Count`;
    const out = spawnSync(ps, ['-NoProfile', '-NonInteractive', '-Command', cmd], { encoding: 'utf8', windowsHide: true, timeout: 30000, env: { ...process.env, UN52_FILE: file } });
    if (out.error) return; // 파워셸이 없는 곳에서는 건너뜀
    expect(out.stdout.trim()).toBe('0');
  });
});

describe.skipIf(!onWin)('POST /api/uninstall', () => {
  let server: Server;
  let url = '';
  let launched: string[] = [];
  let launchFails = false;
  let stopped = 0;
  let active = 0;
  let tmp = '';
  let appDir = '';

  beforeEach(async () => {
    launched = [];
    launchFails = false;
    stopped = 0;
    active = 0;
    tmp = join(base, 'Temp');
    mkdirSync(tmp);
    appDir = join(local, 'SeteukStudio', 'app');
    server = createServer((req, res) => {
      const path = new URL(req.url ?? '/', 'http://x').pathname;
      if (!handleUninstall(req, res, path, {
        env: () => env({ appDir }), active: () => active, stop: () => void stopped++, pid: 999, tmp, launch: async (f) => {
          if (launchFails) throw new Error('spawn ENOENT');
          launched.push(f);
        },
      })) { res.statusCode = 404; res.end(); }
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/uninstall`;
  });
  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
  });

  const post = (body: unknown, headers: Record<string, string> = { 'x-seteuk-control': '1', 'content-type': 'application/json' }) =>
    fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });

  it('설치본이면 스크립트를 임시 폴더에 쓰고 띄운 뒤 서버를 끔', async () => {
    fakeInstall();
    expect(await (await fetch(url)).json()).toEqual({ available: true });
    const r = await post({ confirm: 'uninstall' });
    expect(r.status).toBe(200);
    await new Promise((ok) => setTimeout(ok, 120));
    expect(launched).toHaveLength(1);
    expect(launched[0]!.startsWith(tmp)).toBe(true);
    const text = readFileSync(launched[0]!, 'utf8');
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text).toContain('$ServerPid = 999');
    expect(stopped).toBe(1);
    // 서버는 아무것도 지우지 않음(지우기는 서버가 꺼진 뒤 스크립트가 함)
    expect(readdirSync(root).sort()).toEqual(['app', 'logs', 'my-own-folder', 'new-0123abcd', 'node', 'settings']);
  });
  it('확인 글·전용 머리글·JSON이 없으면 거절', async () => {
    fakeInstall();
    expect((await post({})).status).toBe(400);
    expect((await post({ confirm: 'uninstall' }, { 'content-type': 'application/json' })).status).toBe(403);
    expect((await post({ confirm: 'uninstall' }, { 'x-seteuk-control': '1', 'content-type': 'text/plain' })).status).toBe(415);
    expect((await post({ confirm: 'uninstall' }, { 'x-seteuk-control': '1', 'content-type': 'application/json', origin: 'https://evil.example' })).status).toBe(403);
    expect(launched).toEqual([]);
    expect(stopped).toBe(0);
  });
  it('스크립트를 띄우지 못하면 실패로 답하고 서버를 끄지 않음', async () => {
    fakeInstall();
    launchFails = true;
    const r = await post({ confirm: 'uninstall' });
    expect(r.status).toBe(500);
    expect(await r.json()).toEqual({ ok: false, reason: 'launch' });
    await new Promise((ok) => setTimeout(ok, 120));
    expect(stopped).toBe(0);
    expect(readdirSync(tmp)).toEqual([]);
  });
  it('AI 요청이 진행 중이면 거절', async () => {
    fakeInstall();
    active = 1;
    const r = await post({ confirm: 'uninstall' });
    expect(r.status).toBe(409);
    expect(launched).toEqual([]);
  });
  it('개발 실행이면 거절하고 아무것도 쓰지 않음', async () => {
    fakeInstall();
    appDir = join(base, 'repo');
    expect(await (await fetch(url)).json()).toEqual({ available: false });
    const r = await post({ confirm: 'uninstall' });
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ ok: false, reason: 'not-installed-run' });
    expect(readdirSync(tmp)).toEqual([]);
    expect(stopped).toBe(0);
  });
});
