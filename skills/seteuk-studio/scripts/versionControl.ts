/**
 * 실행 중인 「학생부 작업실」 서버의 판 번호 확인과 안전한 교체(끄기).
 * - 같은 판이면 기존 창을 그대로 다시 쓰고, 다른 판이면 진행 중인 AI 요청이 없을 때 안전하게 끈 뒤 새 판을 켠다.
 * - /api/stop이 없는 앞 판 서버는 이 컴퓨터의 해당 포트에서 우리 앱의 node + server.mjs로 확인된 프로세스만 끈다.
 *   다른 프로그램은 절대 건드리지 않는다.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';

export const CONTROL_HEADER = 'x-seteuk-control';
export const CONTROL_APP = 'seteuk-studio';

export interface StudioProbe {
  running: boolean;
  version: string | null;
  active: number;
  hasApi: boolean;
}

export interface ControlDeps {
  version: string | null;
  active: () => number;
  stop: () => void;
}

const HEADERS = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'content-type': 'application/json',
};

export function reply(res: ServerResponse, status: number, body: Record<string, unknown>): void {
  if (res.writableEnded) return;
  const text = JSON.stringify(body);
  res.writeHead(status, { ...HEADERS, 'content-length': Buffer.byteLength(text) });
  res.end(text);
}

/** 로컬 설치본(CLI/설치 프로그램)과 같은 화면 요청만 허용하고, 다른 사이트 요청은 막는다. */
export function isLocalOrSameOrigin(req: IncomingMessage): boolean {
  const own = `http://${req.headers.host ?? ''}`;
  const { origin } = req.headers;
  const site = req.headers['sec-fetch-site'];
  if (origin !== undefined) return origin === own;
  return site === undefined || site === 'same-origin';
}

/** app/version.json에서 이 프로그램의 판 번호를 읽는다. 없으면 null */
export function readLocalVersion(appDir: string): string | null {
  try {
    const parsed = JSON.parse(readFileSync(join(appDir, 'version.json'), 'utf8')) as { version?: unknown };
    return typeof parsed.version === 'string' && parsed.version.trim() ? parsed.version.trim() : null;
  } catch {
    return null;
  }
}

/** 떠 있는 서버의 판과 내 판이 다른지 판단. 내 판을 알 수 없으면 건드리지 않고(false), 앞 판(판 정보 API 없음)이면 다름(true) */
export function isDifferentVersion(runningVersion: string | null, myVersion: string | null): boolean {
  if (!myVersion) return false;
  if (!runningVersion) return true;
  return runningVersion !== myVersion;
}

/** GET /api/version, POST /api/stop을 처리한다. 맡았으면 true */
export function handleControl(req: IncomingMessage, res: ServerResponse, path: string, deps: ControlDeps): boolean {
  if (path !== '/api/version' && path !== '/api/stop') return false;
  if (!isLocalOrSameOrigin(req)) {
    reply(res, 403, { ok: false });
    return true;
  }
  if (path === '/api/version') {
    if (req.method !== 'GET') {
      reply(res, 405, { ok: false });
      return true;
    }
    reply(res, 200, { app: CONTROL_APP, version: deps.version, active: Math.max(0, deps.active()) });
    return true;
  }
  // POST /api/stop: 다른 사이트의 단순 폼 요청으로 꺼지지 않도록 전용 헤더와 JSON 형식을 함께 확인한다.
  if (req.method !== 'POST') {
    reply(res, 405, { ok: false });
    return true;
  }
  if (req.headers[CONTROL_HEADER] !== '1') {
    reply(res, 403, { ok: false });
    return true;
  }
  if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) {
    reply(res, 415, { ok: false });
    return true;
  }
  req.resume();
  const active = Math.max(0, deps.active());
  if (active > 0) {
    reply(res, 409, { ok: false, busy: true, active });
    return true;
  }
  reply(res, 200, { ok: true, stopping: true });
  // 응답을 먼저 돌려보낸 뒤 정리를 시작한다.
  setTimeout(() => deps.stop(), 30).unref?.();
  return true;
}

/** 이 주소에 학생부 작업실(옛 이름 「세특 작업실」 포함) 서버가 켜져 있는지와 판 번호를 확인한다. */
export async function probeStudio(url: string, timeoutMs = 2500): Promise<StudioProbe> {
  const base = url.endsWith('/') ? url : `${url}/`;
  try {
    const r = await fetch(`${base}api/version`, { signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' });
    if (r.ok) {
      const data = (await r.json()) as { app?: unknown; version?: unknown; active?: unknown };
      if (data && data.app === CONTROL_APP) {
        return {
          running: true,
          version: typeof data.version === 'string' && data.version.trim() ? data.version.trim() : null,
          active: typeof data.active === 'number' && Number.isFinite(data.active) ? Math.max(0, Math.round(data.active)) : 0,
          hasApi: true,
        };
      }
    }
  } catch {
    // 앞 판이거나 아직 켜지지 않음 → 아래 제목 확인으로 넘어감
  }
  try {
    const r = await fetch(base, { signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' });
    if (!r.ok) return { running: false, version: null, active: 0, hasApi: false };
    const page = await r.text();
    const isStudio = page.includes('<title>학생부 작업실</title>') || page.includes('<title>세특 작업실</title>');
    return { running: isStudio, version: null, active: 0, hasApi: false };
  } catch {
    return { running: false, version: null, active: 0, hasApi: false };
  }
}

/** 해당 포트를 열고 있는 우리 앱(node + server.mjs) 프로세스 번호와, 옛 바로가기(cmd.exe /d /c app\start.cmd) 부모 창 PID만 찾는다. */
export function findOwnStudioPids(port: number, appServerPath: string, platform: NodeJS.Platform = process.platform): number[] {
  if (!Number.isInteger(port) || port <= 0 || port > 65535 || !appServerPath) return [];
  if (platform === 'win32') {
    const normServer = appServerPath.replace(/\//g, '\\');
    const needle = normServer.replace(/'/g, "''");
    const appDir = normServer.replace(/\\[^\\]+$/, '');
    const startCmd = `${appDir}\\start.cmd`.replace(/'/g, "''");
    const ps = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const script = [
      `$needle = '${needle}'`,
      `$startCmd = '${startCmd}'`,
      `function Test-OldStart([string]$cl) { if (-not $cl) { return $false }; $n = $cl.Replace('/', '\\'); if ($n.IndexOf($startCmd, [StringComparison]::OrdinalIgnoreCase) -ge 0) { return $true }; return ($cl -match '(?i)(?:^|\\s)/c\\s+"?(?:\\.[\\\\/])?app[\\\\/]start\\.cmd"?(?:\\s|$)') }`,
      `$ids = @(Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique)`,
      `if (-not $ids.Count) { exit 0 }`,
      `$nodes = @(); $extra = @()`,
      `foreach ($id in $ids) {`,
      `  $p = Get-CimInstance Win32_Process -Filter "ProcessId=$id" -ErrorAction SilentlyContinue`,
      `  if ($p -and $p.Name -eq 'node.exe' -and $p.CommandLine -and $p.CommandLine.Replace('/', '\\').IndexOf($needle, [StringComparison]::OrdinalIgnoreCase) -ge 0) {`,
      `    $nodes += [int]$id`,
      `    if ($p.ParentProcessId -gt 0) {`,
      `      $par = Get-CimInstance Win32_Process -Filter "ProcessId=$($p.ParentProcessId)" -ErrorAction SilentlyContinue`,
      `      if ($par -and $par.Name -ieq 'cmd.exe' -and (Test-OldStart $par.CommandLine)) {`,
      `        $extra += [int]$par.ProcessId`,
      `        if ($par.ParentProcessId -gt 0) {`,
      `          $gp = Get-CimInstance Win32_Process -Filter "ProcessId=$($par.ParentProcessId)" -ErrorAction SilentlyContinue`,
      `          if ($gp -and $gp.Name -ieq 'conhost.exe' -and (Test-OldStart $gp.CommandLine)) { $extra += [int]$gp.ProcessId }`,
      `        }`,
      `      }`,
      `    }`,
      `  }`,
      `}`,
      `foreach ($x in @($nodes + ($extra | Select-Object -Unique))) { Write-Output $x }`,
    ].join('; ');
    try {
      const r = spawnSync(ps, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], { encoding: 'utf8', windowsHide: true, timeout: 8000 });
      if (r.status !== 0) return [];
      return (r.stdout ?? '')
        .split(/\r?\n/)
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n > 0);
    } catch {
      return [];
    }
  }
  try {
    const lsof = spawnSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'], { encoding: 'utf8', timeout: 5000 });
    if (lsof.status !== 0) return [];
    const pids = (lsof.stdout ?? '')
      .split(/\r?\n/)
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n > 0);
    const out: number[] = [];
    for (const pid of pids) {
      const ps = spawnSync('ps', ['-p', String(pid), '-o', 'command='], { encoding: 'utf8', timeout: 3000 });
      const cmd = (ps.stdout ?? '').trim();
      if (/\bnode\b/i.test(cmd) && cmd.includes(appServerPath)) out.push(pid);
    }
    return out;
  } catch {
    return [];
  }
}

export type ReplaceOutcome = 'none' | 'same' | 'stopped' | 'busy' | 'failed';

export interface ReplaceOptions {
  waitActiveMs?: number;
  waitStopMs?: number;
  pollMs?: number;
  log?: (line: string) => void;
  killPids?: (pids: number[]) => void;
  findPids?: (port: number, appServerPath: string) => number[];
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

function defaultKillPids(pids: number[]): void {
  for (const pid of pids) {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // 이미 끝났거나 권한 없음
    }
  }
}

/**
 * 다른 판의 학생부 작업실 서버가 떠 있으면 안전하게 끈다.
 * - 진행 중인 AI 요청이 있으면 waitActiveMs까지 기다리고, 그래도 안 끝나면 끄지 않고 'busy'를 돌려준다.
 * - 먼저 /api/stop을 쓰고, 없을 때(앞 판)만 해당 포트의 우리 앱(node + server.mjs) PID를 끈다.
 */
export async function replaceOldStudio(
  url: string,
  port: number,
  appServerPath: string,
  myVersion: string | null,
  opts: ReplaceOptions = {},
): Promise<ReplaceOutcome> {
  const base = url.endsWith('/') ? url : `${url}/`;
  const waitActiveMs = opts.waitActiveMs ?? 15_000;
  const waitStopMs = opts.waitStopMs ?? 10_000;
  const pollMs = opts.pollMs ?? 400;
  const findPids = opts.findPids ?? findOwnStudioPids;
  const killPids = opts.killPids ?? defaultKillPids;

  let probe = await probeStudio(base);
  if (!probe.running) return 'none';
  if (!isDifferentVersion(probe.version, myVersion)) return 'same';

  opts.log?.(`다른 판 서버 감지(${probe.version ?? '이전 판'} → ${myVersion}): 안전하게 끈 뒤 새 판을 켭니다.`);

  if (probe.hasApi) {
    const activeDeadline = Date.now() + waitActiveMs;
    while (probe.running && probe.hasApi && probe.active > 0 && Date.now() < activeDeadline) {
      await sleep(pollMs);
      probe = await probeStudio(base);
    }
    if (!probe.running) return 'stopped';
    if (probe.hasApi && probe.active > 0) {
      opts.log?.(`진행 중인 AI 요청(${probe.active}건)이 있어 옛 판 서버를 끄지 못했습니다.`);
      return 'busy';
    }
    try {
      const r = await fetch(`${base}api/stop`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', [CONTROL_HEADER]: '1' },
        body: '{}',
        signal: AbortSignal.timeout(4000),
      });
      if (r.status === 409) {
        opts.log?.('진행 중인 AI 요청이 있어 옛 판 서버를 끄지 못했습니다.');
        return 'busy';
      }
      if (r.ok) {
        const stopDeadline = Date.now() + waitStopMs;
        while (Date.now() < stopDeadline) {
          await sleep(pollMs);
          if (!(await probeStudio(base, 1200)).running) return 'stopped';
        }
      }
    } catch {
      // 응답 도중 닫혔을 수 있으므로 아래에서 다시 확인
      if (!(await probeStudio(base, 1200)).running) return 'stopped';
    }
  }

  // 앞 판(/api/stop 없음)이거나 정상 종료 응답 후에도 남아 있으면, 우리 앱의 node + server.mjs PID만 끈다.
  const pids = findPids(port, appServerPath);
  if (!pids.length) {
    opts.log?.(`옛 판 서버의 프로세스를 확인하지 못해 끄지 않았습니다(${port}번).`);
    return 'failed';
  }
  opts.log?.(`옛 판 서버(PID ${pids.join(', ')})를 끕니다.`);
  killPids(pids);
  const killDeadline = Date.now() + 5000;
  while (Date.now() < killDeadline) {
    await sleep(250);
    if (!(await probeStudio(base, 1200)).running) return 'stopped';
  }
  return 'failed';
}
