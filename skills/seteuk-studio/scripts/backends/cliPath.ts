/**
 * AI 도구가 설치되는 자리를 이 프로그램의 PATH 뒤에만 덧붙인다(컴퓨터 설정은 바꾸지 않음).
 * 방금 설치해 아직 PATH에 없는 도구와, 데스크톱 앱(GPT·Codex 앱, Claude 앱, Antigravity 앱) 안에 든 도구를 찾기 위한 것이다.
 * PATH에 이미 있는 도구가 먼저다.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';

const win = process.platform === 'win32';

/** 공식 설치 프로그램이 도구를 두는 자리. 나중에 설치해도 바로 찾도록 아직 없는 폴더도 넣는다 */
export function officialDirs(env: NodeJS.ProcessEnv = process.env): string[] {
  const home = homedir();
  if (!win) return [join(home, '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin'];
  const local = env.LOCALAPPDATA || join(home, 'AppData', 'Local');
  const roaming = env.APPDATA || join(home, 'AppData', 'Roaming');
  return [
    join(env.USERPROFILE || home, '.local', 'bin'),
    join(local, 'Programs', 'OpenAI', 'Codex', 'bin'),
    join(local, 'agy', 'bin'),
    join(local, 'Microsoft', 'WinGet', 'Links'),
    join(roaming, 'npm'),
  ];
}

const pathKey = (env: NodeJS.ProcessEnv): string => Object.keys(env).find((k) => (win ? k.toLowerCase() === 'path' : k === 'PATH')) ?? 'PATH';

export function pathDirs(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env[pathKey(env)] ?? '').split(delimiter).map((p) => p.trim().replace(/^"|"$/g, '')).filter((p) => isAbsolute(p));
}

/** GPT 앱(윈도우)에 든 codex.exe의 폴더. 앱 폴더를 먼저 보고, 없으면 앱이 풀어 둔 사본 가운데 가장 새것 */
function gptAppDirs(env: NodeJS.ProcessEnv): string[] {
  const out: string[] = [];
  const ps = join(env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const r = spawnSync(ps, ['-NoProfile', '-NonInteractive', '-Command',
    '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-AppxPackage OpenAI.Codex | ForEach-Object { $_.InstallLocation }'],
  { windowsHide: true, encoding: 'utf8', timeout: 15_000, stdio: ['ignore', 'pipe', 'ignore'] });
  for (const line of (r.stdout ?? '').split(/\r?\n/)) if (line.trim()) out.push(join(line.trim(), 'app', 'resources'));
  const bin = join(env.LOCALAPPDATA ?? '', 'OpenAI', 'Codex', 'bin');
  try {
    const copies = readdirSync(bin).filter((n) => !n.startsWith('.')).map((n) => join(bin, n)).filter((d) => existsSync(join(d, 'codex.exe')));
    copies.sort((a, b) => statSync(join(b, 'codex.exe')).mtimeMs - statSync(join(a, 'codex.exe')).mtimeMs);
    if (copies[0]) out.push(copies[0]);
  } catch {
    // 앱이 없거나 아직 풀지 않음
  }
  // 앱 폴더의 프로그램은 컴퓨터 설정에 따라 실행이 막힐 수 있어, 실제로 열리는 것만 쓴다.
  return out.filter((d) => {
    const exe = join(d, 'codex.exe');
    return existsSync(exe) && spawnSync(exe, ['--version'], { windowsHide: true, stdio: 'ignore', timeout: 30_000 }).status === 0;
  });
}

const hasTool = (name: string) => (dir: string): boolean =>
  (win ? [`${name}.exe`, `${name}.cmd`] : [name]).some((n) => existsSync(join(dir, n)));
const hasCodex = hasTool('codex');

/** 실제로 열리는 프로그램만(앱 폴더의 프로그램은 컴퓨터 설정에 따라 막힐 수 있음) */
const runs = (exe: string): boolean =>
  existsSync(exe) && spawnSync(exe, ['--version'], { windowsHide: true, stdio: 'ignore', timeout: 10_000, shell: /\.cmd$/i.test(exe) }).status === 0;

function parseVersion(text: string): number[] | null {
  const m = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(text);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)] : null;
}

function compareVersion(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function agyExeIn(dir: string): string | null {
  const names = win ? ['agy.exe', 'agy.cmd'] : ['agy'];
  const hit = names.map((n) => join(dir, n)).find((f) => existsSync(f));
  return hit ?? null;
}

function agyVersion(exe: string): number[] | null {
  const r = spawnSync(exe, ['--version'], {
    windowsHide: true,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 10_000,
    shell: /\.cmd$/i.test(exe),
  });
  if (r.status !== 0) return null;
  return parseVersion(`${r.stdout ?? ''}`) ?? [];
}

function agyCandidateDirs(env: NodeJS.ProcessEnv, includePath: boolean): string[] {
  const home = homedir();
  const local = env.LOCALAPPDATA || join(home, 'AppData', 'Local');
  const raw: string[] = [];
  if (includePath) raw.push(...pathDirs(env));
  raw.push(...officialDirs(env));
  raw.push(
    ...(win
      ? [join(local, 'Programs', 'Antigravity', 'bin'), join(local, 'Programs', 'Antigravity', 'resources', 'app', 'bin')]
      : ['/Applications/Antigravity.app/Contents/Resources/app/bin', join(home, 'Applications', 'Antigravity.app', 'Contents', 'Resources', 'app', 'bin')]),
  );
  if (win) {
    // WinGet으로 깐 agy는 Links 폴더가 없어도 Packages\Google.AntigravityCLI_*\agy.exe에 있을 수 있다.
    const pkgRoot = join(local, 'Microsoft', 'WinGet', 'Packages');
    try {
      const pkgs = readdirSync(pkgRoot)
        .filter((n) => n.toLowerCase().startsWith('google.antigravitycli_'))
        .map((n) => join(pkgRoot, n))
        .filter((d) => !!agyExeIn(d));
      raw.push(...pkgs);
    } catch {
      // WinGet 폴더가 없음
    }
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const d of raw) {
    const k = win ? d.toLowerCase() : d;
    if (seen.has(k)) continue;
    seen.add(k);
    if (agyExeIn(d)) out.push(d);
  }
  return out;
}

/** 여러 곳에 agy가 있으면(PATH·공식 폴더·WinGet·앱 bin) --version 판 번호가 가장 높은 폴더를 고른다. */
export function bestAgyDir(env: NodeJS.ProcessEnv): string | null {
  let best: { dir: string; ver: number[] } | null = null;
  for (const dir of agyCandidateDirs(env, true)) {
    const exe = agyExeIn(dir);
    if (!exe) continue;
    const ver = agyVersion(exe);
    if (!ver) continue;
    if (!best || compareVersion(ver, best.ver) > 0) best = { dir, ver };
  }
  return best?.dir ?? null;
}

/** 폴더 안 하위 폴더 가운데 file이 든 것을 새것 차례로 */
function newestWith(parent: string, file: string): string[] {
  try {
    const dirs = readdirSync(parent).filter((n) => !n.startsWith('.')).map((n) => join(parent, n)).filter((d) => existsSync(join(d, file)));
    return dirs.sort((a, b) => statSync(join(b, file)).mtimeMs - statSync(join(a, file)).mtimeMs);
  } catch {
    return [];
  }
}

/**
 * Claude 앱과 Antigravity 앱 안에 든 claude·agy의 폴더. 따로 설치한 것이 PATH에 없을 때만 찾는다.
 * - Claude 앱: 앱이 내려받아 둔 Claude Code(AppData\Roaming\Claude\claude-code\<판>\claude.exe)
 * - Antigravity 앱·WinGet 패키지: 판 번호가 가장 높은 agy 폴더
 */
export function desktopAppDirs(env: NodeJS.ProcessEnv, need: { claude: boolean; agy: boolean } = { claude: true, agy: true }): string[] {
  const home = homedir();
  const out: string[] = [];
  if (need.claude) {
    const base = win ? join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'Claude', 'claude-code') : join(home, 'Library', 'Application Support', 'Claude', 'claude-code');
    const exe = win ? 'claude.exe' : 'claude';
    const hit = newestWith(base, exe).find((d) => runs(join(d, exe)));
    if (hit) out.push(hit);
  }
  if (need.agy) {
    let best: { dir: string; ver: number[] } | null = null;
    for (const dir of agyCandidateDirs(env, false)) {
      const exe = agyExeIn(dir);
      if (!exe) continue;
      const ver = agyVersion(exe);
      if (!ver) continue;
      if (!best || compareVersion(ver, best.ver) > 0) best = { dir, ver };
    }
    if (best) out.push(best.dir);
  }
  return out;
}

/** 이 프로그램의 PATH를 넓힌다. 여러 번 불러도 같은 폴더를 두 번 넣지 않는다 */
export function extendCliPath(
  env: NodeJS.ProcessEnv = process.env,
  appDirs: (env: NodeJS.ProcessEnv) => string[] = gptAppDirs,
  otherApps: (env: NodeJS.ProcessEnv, need: { claude: boolean; agy: boolean }) => string[] = desktopAppDirs,
): void {
  const key = pathKey(env);
  const same = (a: string, b: string): boolean => (win ? a.toLowerCase() === b.toLowerCase() : a === b);
  const add = (dirs: string[]): void => {
    const fresh = dirs.filter((d) => !pathDirs(env).some((p) => same(p, d)));
    if (fresh.length) env[key] = [env[key], ...fresh].filter(Boolean).join(delimiter);
  };
  add(officialDirs(env));
  // 앱 찾기는 1초쯤 걸리므로 codex가 다른 곳에 없을 때만 한다.
  if (win && !pathDirs(env).some(hasCodex)) add(appDirs(env).slice(0, 1));
  // Claude 앱·Antigravity 앱 안의 것도 따로 설치한 것이 없을 때만 찾는다.
  const need = { claude: !pathDirs(env).some(hasTool('claude')), agy: !pathDirs(env).some(hasTool('agy')) };
  if (need.claude || need.agy) add(otherApps(env, need));
  // agy가 여러 곳에 있으면(오래된 판이 앞자리에 있을 때 포함) 가장 새 판을 맨 앞으로 둔다.
  if (otherApps === desktopAppDirs) {
    const best = bestAgyDir(env);
    if (best) {
      const rest = (env[key] ?? '').split(delimiter).filter((p) => p.trim() && !same(p.trim().replace(/^"|"$/g, ''), best));
      env[key] = [best, ...rest].join(delimiter);
    }
  }
}
