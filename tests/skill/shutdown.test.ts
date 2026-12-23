// @vitest-environment node
// 화면 서버 끄기 시험: 진짜 신호(Ctrl+C, Ctrl+Break 또는 창 닫기)를 보내 하위 프로그램·임시 폴더·대화가 남지 않는지 본다.
// 도구는 모두 가짜 프로그램(fixtures/fakeCli.mjs)이다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';

const ROOT = resolve(__dirname, '../..');
const FAKE = join(__dirname, 'fixtures', 'fakeCli.mjs');
const ID = '0e54fa24-63ed-4715-83df-91c4a92df565';
const win = process.platform === 'win32';

const CON = `$k = Add-Type -PassThru -Namespace Seteuk -Name Con -MemberDefinition '
[DllImport("kernel32.dll")] public static extern bool FreeConsole();
[DllImport("kernel32.dll")] public static extern bool AttachConsole(uint p);
[DllImport("kernel32.dll")] public static extern bool SetConsoleCtrlHandler(IntPtr h, bool add);
[DllImport("kernel32.dll")] public static extern bool GenerateConsoleCtrlEvent(uint e, uint g);
'
`;
const psArgs = (script: string): string[] => ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(CON + script, 'utf16le').toString('base64')];

/**
 * 시험을 돌리는 도구가 Ctrl+C를 무시하게 해 두면 그 설정이 하위 프로그램으로 이어진다(윈도우).
 * 선생님의 터미널과 같도록 그 설정을 풀고 node를 띄우는 겉싸개. 겉싸개 자신은 신호를 무시하고 끝난 번호만 전한다.
 */
const wrapped = (args: string[]): string[] => psArgs(`[void]$k::SetConsoleCtrlHandler([IntPtr]::Zero, $false)
$i = New-Object Diagnostics.ProcessStartInfo
$i.FileName = '${process.execPath.replace(/'/g, "''")}'
$i.Arguments = '${args.map((a) => `"${a}"`).join(' ').replace(/'/g, "''")}'
$i.UseShellExecute = $false
$p = [Diagnostics.Process]::Start($i)
[IO.File]::WriteAllText((Join-Path $env:FAKE_DIR 'server'), [string]$p.Id)
[void]$k::SetConsoleCtrlHandler([IntPtr]::Zero, $true)
$p.WaitForExit()
exit $p.ExitCode`);

/** 윈도우에서는 Node의 kill이 신호를 보내지 않고 바로 끝내므로, 그 프로그램의 콘솔에 붙어 진짜 키 신호를 만든다. */
function sendSignal(pid: number, signal: 'SIGINT' | 'SIGBREAK' | 'SIGHUP'): void {
  if (!win) {
    process.kill(pid, signal);
    return;
  }
  const event = signal === 'SIGINT' ? 0 : 1;
  const r = spawnSync('powershell.exe', psArgs(`[void]$k::FreeConsole()
if (-not $k::AttachConsole(${pid})) { exit 3 }
[void]$k::SetConsoleCtrlHandler([IntPtr]::Zero, $true)
if (-not $k::GenerateConsoleCtrlEvent(${event}, 0)) { exit 4 }
Start-Sleep -Milliseconds 300
exit 0`), { windowsHide: true });
  // Ctrl+Break는 보내는 쪽도 함께 끝낼 수 있어 끝난 번호를 보지 않는다.
  if (signal === 'SIGINT') expect(r.status).toBe(0);
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const lines = (f: string): string[] => (existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean) : []);

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((f) => f()));

function start(script: string, args: string[], env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'stop-test-'));
  const temp = join(dir, 'temp');
  mkdirSync(temp);
  const child: ChildProcess = spawn(win ? 'powershell.exe' : process.execPath, win ? wrapped([script, ...args]) : [script, ...args], {
    cwd: ROOT, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, FAKE_DIR: dir, TEMP: temp, TMP: temp, TMPDIR: temp, ...env },
  });
  let out = '';
  let err = '';
  child.stdout!.on('data', (d: Buffer) => (out += d.toString('utf8')));
  child.stderr!.on('data', (d: Buffer) => (err += d.toString('utf8')));
  const exited = new Promise<number | null>((r) => child.once('close', (code) => r(code)));
  cleanups.push(() => {
    for (const p of [child.pid!, ...['server', 'pids'].flatMap((f) => lines(join(dir, f)).map(Number))]) if (alive(p)) process.kill(p, 'SIGKILL');
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });
  return {
    dir, exited,
    /** Ctrl+Break는 겉싸개(PowerShell)도 끝내므로, 끝난 번호 대신 서버가 스스로 사라졌는지 본다 */
    signal: (sig: 'SIGINT' | 'SIGBREAK' | 'SIGHUP') => sendSignal(child.pid!, sig),
    gone: async () => {
      const pid = win ? Number(lines(join(dir, 'server'))[0]) : child.pid!;
      await vi.waitFor(() => expect(alive(pid)).toBe(false), { timeout: 25_000, interval: 100 });
    },
    err: () => err,
    url: () => vi.waitFor(() => {
      const m = /http:\/\/127\.0\.0\.1:\d+\//.exec(out);
      if (!m) throw new Error(`아직 안 뜸: ${err}`);
      return m[0];
    }, { timeout: 180_000, interval: 100 }),
    pids: () => vi.waitFor(() => {
      const p = lines(join(dir, 'pids')).map(Number);
      if (p.length < 2) throw new Error('아직 요청 전');
      return p;
    }, { timeout: 180_000, interval: 50 }),
    temps: () => readdirSync(temp).filter((n) => n.startsWith('seteuk-')),
  };
}

/** 지어낸 명부를 보내고 AI 요청을 하나 걸어 둔다. */
async function ask(url: string): Promise<Promise<{ status: number; text: string }>[]> {
  const headers = { 'content-type': 'application/json', origin: url.slice(0, -1) };
  const roster = JSON.stringify({ surveys: [{ detected: { students: [{ name: '최별빛', studentId: '10201' }] } }] });
  expect((await fetch(`${url}api/roster`, { method: 'POST', headers, body: roster })).status).toBe(200);
  const body = JSON.stringify({ model: 'claude-sonnet-5-5', messages: [{ role: 'user', content: '구름을 관찰함' }], output_config: { format: { schema: { type: 'object' } } } });
  return [fetch(`${url}api/ai/v1/messages`, { method: 'POST', headers, body }).then(async (r) => ({ status: r.status, text: await r.text() }), () => ({ status: 0, text: '' }))];
}

describe('화면 서버 끄기(진짜 신호)', () => {
  it('Ctrl+C: 실제 run.mjs에서 코덱스 연결의 하위 프로그램과 임시 폴더를 거둔 뒤 끝난다', async () => {
    const bin = mkdtempSync(join(tmpdir(), 'stop-bin-'));
    cleanups.push(() => rmSync(bin, { recursive: true, force: true }));
    if (win) {
      const pkg = join(bin, 'node_modules', '@openai', 'codex');
      mkdirSync(pkg, { recursive: true });
      writeFileSync(join(bin, 'codex.cmd'), '');
      writeFileSync(join(pkg, 'package.json'), JSON.stringify({ type: 'module', bin: { codex: 'cli.js' } }));
      writeFileSync(join(pkg, 'cli.js'), readFileSync(FAKE));
    } else {
      writeFileSync(join(bin, 'codex'), `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" "$@"\n`);
      chmodSync(join(bin, 'codex'), 0o755);
    }
    const key = Object.keys(process.env).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
    const s = start(join(ROOT, 'skills/seteuk-studio/run.mjs'), ['serve', '--backend', 'codex', '--port', '0'], { [key]: `${bin}${delimiter}${process.env[key]}` });
    const [answer] = await ask(await s.url());
    const pids = await s.pids();
    expect(pids.every(alive)).toBe(true);
    expect(s.temps().length).toBeGreaterThan(0);
    s.signal('SIGINT');
    expect(await s.exited).toBe(0);
    expect(await answer!).toMatchObject({ status: 400, text: expect.stringContaining('끄는 중') });
    await vi.waitFor(() => expect(pids.some(alive)).toBe(false), { timeout: 5000 });
    expect(s.temps()).toEqual([]);
  }, 300_000);

  it.each(['SIGINT', win ? 'SIGBREAK' : 'SIGHUP'] as const)('%s: 안티그래비티 요청 도중이면 대화까지 지운 뒤 끝난다', async (signal) => {
    const s = start(join(__dirname, 'fixtures', 'agyServe.mjs'), []);
    const url = await s.url();
    expect(lines(join(s.dir, 'cleaned'))).toEqual([ID]);
    const [answer] = await ask(url);
    const pids = await s.pids();
    mkdirSync(join(s.dir, 'brain', ID), { recursive: true });
    s.signal(signal);
    await s.gone();
    if (signal !== 'SIGBREAK') expect(await s.exited).toBe(0);
    expect((await answer!).status).toBe(400);
    await vi.waitFor(() => expect(pids.some(alive)).toBe(false), { timeout: 5000 });
    expect(lines(join(s.dir, 'cleaned'))).toEqual([ID, ID]);
    expect(existsSync(join(s.dir, 'brain', ID))).toBe(false);
    expect(s.temps()).toEqual([]);
    expect(s.err()).toContain('끄는 중');
    expect(s.err()).not.toContain('남았을 수');
  }, 300_000);

  it('Ctrl+C: 켜는 중(도구 막기 확인)에도 거두고 끝난다', async () => {
    const s = start(join(__dirname, 'fixtures', 'agyServe.mjs'), [], { FAKE_HANG_PROBE: '1' });
    const pids = await s.pids();
    s.signal('SIGINT');
    expect(await s.exited).toBe(0);
    await vi.waitFor(() => expect(pids.some(alive)).toBe(false), { timeout: 5000 });
    expect(lines(join(s.dir, 'cleaned'))).toEqual([ID]);
    expect(s.temps()).toEqual([]);
  }, 300_000);
});

describe('끄기 상한', () => {
  it('뒷정리가 끝나지 않으면 상한에서 남은 프로그램을 강제로 끝내고, 남았을 수 있다고 알린다', async () => {
    vi.resetModules();
    const t = await import('../../skills/seteuk-studio/scripts/backends/types');
    const dirs: string[] = [];
    /** 띄운 프로그램이 스스로 알려 준 번호. 컴퓨터가 바쁘면 뜨는 데 1초가 넘게 걸리기도 하므로 이것이 오기를 기다림 */
    const up: number[] = [];
    const run = (cleanup: boolean) => t.withTempWorkdir('seteuk-limit-', async (cwd) => {
      dirs.push(cwd);
      return t.defaultExecRunner({
        command: process.execPath, args: ['-e', 'console.log(process.pid);setInterval(()=>{},1000)'], cwd: tmpdir(), timeoutMs: 100_000, cleanup,
        onStdout: (s) => { up.push(Number(s.trim())); return false; },
      });
    });
    let cleaner: Promise<Awaited<ReturnType<typeof run>>> | undefined;
    const backend = t.trackBackend({
      name: 'antigravity', mapModel: () => undefined, detect: async () => { throw new Error('안 씀'); },
      run: async () => { await run(false); cleaner = run(true); await cleaner; return '{}'; },
    });
    const job = backend.run({ system: '', user: '' });
    await vi.waitFor(() => expect(up).toHaveLength(1), { timeout: 30_000, interval: 20 });
    // 뒷정리 프로그램은 앞의 것이 끝난 뒤에 뜨므로, 그것까지 뜰 만큼 상한을 넉넉히 둠
    const limit = 8000;
    const t0 = Date.now();
    expect(await t.shutdownBackends(limit)).toEqual({ done: false, leftover: false });
    expect(Date.now() - t0).toBeLessThan(limit + 8500);
    await job;
    await cleaner!;
    expect(up).toHaveLength(2);
    expect(up.every((p) => p > 0)).toBe(true);
    await vi.waitFor(() => expect(up.some(alive)).toBe(false), { timeout: 5000, interval: 50 });
    expect(dirs).toHaveLength(2);
    expect(dirs.some((d) => existsSync(d))).toBe(false);
    // 끈 뒤에는 아무것도 새로 띄우지 않는다.
    await expect(backend.run({ system: '', user: '' })).rejects.toMatchObject({ code: 'aborted', noRetry: true });
    expect(await t.defaultExecRunner({ command: process.execPath, args: ['-e', '1'], cwd: tmpdir(), timeoutMs: 1000, cleanup: true })).toMatchObject({ aborted: true, notStarted: true });
  }, 90_000);

  it('끄는 중에 대화가 남았을 수 있으면 그 사실을 돌려준다', async () => {
    vi.resetModules();
    const t = await import('../../skills/seteuk-studio/scripts/backends/types');
    let fail!: () => void;
    const backend = t.trackBackend({
      name: 'antigravity', mapModel: () => undefined, detect: async () => { throw new Error('안 씀'); },
      run: () => new Promise((_ok, no) => { fail = () => no(new t.BackendError('antigravity', 'cleanup_failed', 'x', { leftover: true })); }),
    });
    backend.run({ system: '', user: '' }).catch(() => {});
    const stop = t.shutdownBackends(5000);
    fail();
    expect(await stop).toEqual({ done: true, leftover: true });
  });

  it('끄기 때 어댑터의 cleanup을 한 번 더 불러 남은 대화를 비운다', async () => {
    vi.resetModules();
    const t = await import('../../skills/seteuk-studio/scripts/backends/types');
    let retried = 0;
    const backend = t.trackBackend({
      name: 'antigravity',
      mapModel: () => undefined,
      detect: async () => { throw new Error('안 씀'); },
      run: async () => { throw new t.BackendError('antigravity', 'cleanup_failed', 'x', { noRetry: true, leftover: true }); },
      cleanup: async () => { retried += 1; return true; },
    });
    await backend.run({ system: '', user: '' }).catch(() => {});
    expect(await t.shutdownBackends(5000)).toEqual({ done: true, leftover: false });
    expect(retried).toBe(1);
  });

  it('신호를 여러 번 받아도 한 번만 정리하고, 남았을 수 있으면 선생님에게 할 일을 시키지 않고 기록만 남긴다', async () => {
    const { installStop, STOP_LIMIT_MS, LEFTOVER_STOP_NOTE } = await import('../../skills/seteuk-studio/scripts/serve');
    expect(STOP_LIMIT_MS.SIGHUP).toBeLessThanOrEqual(5000);
    const names = Object.keys(STOP_LIMIT_MS);
    const before = names.map((n) => process.listeners(n as NodeJS.Signals));
    const said: string[] = [];
    const limits: number[] = [];
    let cleaned = 0;
    const code = await new Promise<number>((exit) => {
      const s = installStop({
        shutdown: async (ms) => (limits.push(ms), { done: true, leftover: true }),
        current: () => undefined, cleanup: () => void cleaned++, log: (l) => said.push(l), exit,
      });
      const added = names.map((n, i) => process.listeners(n as NodeJS.Signals).filter((f) => !before[i]!.includes(f)));
      expect(added.every((a) => a.length === 1)).toBe(true);
      names.forEach((n, i) => process.off(n as NodeJS.Signals, added[i]![0]!));
      const hup = added[names.indexOf('SIGHUP')]![0] as () => void;
      hup();
      hup();
      expect(s.stopping).toBe(true);
    });
    expect(code).toBe(0);
    expect(limits).toEqual([STOP_LIMIT_MS.SIGHUP]);
    expect(cleaned).toBe(1);
    expect(said.at(-1)).toBe(LEFTOVER_STOP_NOTE);
    expect(LEFTOVER_STOP_NOTE).not.toMatch(/열어|직접|다시 켜|지워 주세요/);
  }, 60_000);
});
