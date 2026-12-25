/**
 * 설치한 「학생부 작업실」을 앱 안에서 지운다(윈도우 설치본만).
 * - 지우는 것은 setup/setup.ps1이 만든 것뿐이다: %LOCALAPPDATA%\SeteukStudio 안의 app·app.old·node·settings·logs,
 *   설치 중 남은 new-xxxxxxxx 작업 폴더, 바탕화면 「학생부 작업실」·「세특 작업실」 바로가기. 폴더가 비면 SeteukStudio도 지운다.
 * - 남기는 것: 내려받은 엑셀·HTML·작업 파일(브라우저가 고른 폴더), 종합의견 반 자료(%LOCALAPPDATA%\haengteuk, 설치 폴더 밖),
 *   브라우저에 저장된 세특 작업, AI 프로그램.
 * - 설치 폴더 안에는 선생님 결과물이 없으므로 옮길 것이 없다. 목록에 없는 것은 건드리지 않고 남긴다.
 * - 서버는 지우는 스크립트(%TEMP%)를 떼어 띄운 뒤 스스로 꺼진다. 스크립트는 서버가 끝나길 기다렸다가 휴지통으로 보낸다.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { win32 } from 'node:path';
import { CONTROL_HEADER, isLocalOrSameOrigin, reply } from './versionControl';
import { SCRIPT_WAIT_SEC } from '../../../src/app/uninstallWait';

const wj = win32.join;
const wr = win32.resolve;

/** setup.ps1 :43 $Root 이름 */
export const ROOT_NAME = 'SeteukStudio';
/** setup.ps1 :1002 지우기에서 지우는 폴더(같은 목록) */
export const ROOT_DIRS = ['app', 'app.old', 'node', 'settings', 'logs'] as const;
/** setup.ps1 :47, :49 바탕화면 바로가기 */
export const LINK_NAMES = ['학생부 작업실.lnk', '세특 작업실.lnk'] as const;
/** setup.ps1 :1029 설치 중 작업 폴더(끝나면 지우지만 멈췄을 때 남을 수 있음) */
const WORK_DIR = /^new-[0-9a-f]{8}$/;
/** 설치본이라는 표시: setup.ps1 :1053이 확인하는 파일 가운데 앱이 늘 가진 것 */
export const MARKERS = ['server.mjs', 'index.html', 'version.json'] as const;

export interface UninstallEnv {
  platform: NodeJS.Platform;
  /** %LOCALAPPDATA% */
  localAppData: string | undefined;
  /** 지금 돌고 있는 server.mjs가 있는 폴더 */
  appDir: string;
  /** 바탕화면 폴더(없으면 바로가기는 건너뜀) */
  desktop: string | undefined;
  /** 종합의견 반 자료 폴더(열린 저장소의 실제 자리, 없으면 dataDir() 값). 모르면 지우지 않음 */
  dataDir: string | undefined;
}

/** 소문자·끝 \ 없는 win32 경로 */
const norm = (p: string): string => wr(p).replace(/\\+$/, '').toLowerCase();
/** a와 b가 같거나 한쪽이 다른 쪽 안에 있는지 */
export function overlaps(a: string, b: string): boolean {
  const x = norm(a);
  const y = norm(b);
  return x === y || x.startsWith(`${y}\\`) || y.startsWith(`${x}\\`);
}

export interface UninstallPlan {
  root: string;
  dirs: string[];
  links: string[];
}

export type PlanResult = { ok: true; plan: UninstallPlan } | { ok: false; reason: string };

const isDir = (p: string): boolean => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/** 지울 목록을 만든다. 조금이라도 이상하면 아무것도 만들지 않고 이유를 돌려준다(아무것도 바꾸지 않음). */
export function planUninstall(env: UninstallEnv): PlanResult {
  if (env.platform !== 'win32') return { ok: false, reason: 'not-windows' };
  const local = (env.localAppData ?? '').trim();
  if (!local || !win32.isAbsolute(local)) return { ok: false, reason: 'no-localappdata' };
  const root = wr(local, ROOT_NAME);
  if (win32.basename(root) !== ROOT_NAME || win32.dirname(root).toLowerCase() !== wr(local).toLowerCase()) return { ok: false, reason: 'bad-root' };
  if (!isDir(root)) return { ok: false, reason: 'not-installed' };
  const app = wj(root, 'app');
  if (MARKERS.some((m) => !existsSync(wj(app, m)))) return { ok: false, reason: 'not-installed' };
  // 개발 중(저장소에서 띄운 서버)이면 설치본이 있어도 지우지 않음
  if (wr(env.appDir).toLowerCase() !== app.toLowerCase()) return { ok: false, reason: 'not-installed-run' };
  let names: string[];
  try {
    names = readdirSync(root);
  } catch {
    return { ok: false, reason: 'not-installed' };
  }
  const dirs = [
    ...ROOT_DIRS.map((n) => wj(root, n)),
    ...names.filter((n) => WORK_DIR.test(n)).map((n) => wj(root, n)),
  ];
  const desk = (env.desktop ?? '').trim();
  const links = desk && win32.isAbsolute(desk) && isDir(desk) ? LINK_NAMES.map((n) => wj(wr(desk), n)) : [];
  for (const d of dirs) {
    if (win32.dirname(d) !== root || !d.startsWith(`${root}\\`)) return { ok: false, reason: 'bad-target' };
  }
  for (const l of links) {
    if (!l.toLowerCase().endsWith('.lnk') || !LINK_NAMES.includes(win32.basename(l) as (typeof LINK_NAMES)[number])) return { ok: false, reason: 'bad-target' };
  }
  // 반 자료가 지울 자리와 같거나 그 안·밖으로 겹치면 거절(HAENGTEUK_DATA를 설치 폴더 안에 둔 경우)
  const data = (env.dataDir ?? '').trim();
  if (!data || !win32.isAbsolute(data)) return { ok: false, reason: 'data-unknown' };
  if ([root, ...dirs, ...links].some((t) => overlaps(t, data))) return { ok: false, reason: 'data-inside' };
  return { ok: true, plan: { root, dirs, links } };
}

/** 파워셸 작은따옴표 글 */
// 파워셸은 ‘ ’ ‚ ‛도 작은따옴표로 읽으므로 같은 글자를 두 번 써서 막음
export const q = (s: string): string => `'${s.replace(/['\u2018\u2019\u201A\u201B]/g, (c) => c + c)}'`;

/** 서버(pid)가 끝나길 기다린 뒤 목록의 것만 휴지통으로 보내고 스스로 지우는 파워셸 스크립트 */
export function cleanupScript(plan: UninstallPlan, pid: number): string {
  if (!Number.isInteger(pid) || pid <= 0) throw new Error('bad pid');
  return [
    '# 학생부 작업실 지우기: 앱이 만든 일회용 스크립트입니다. 끝나면 스스로 지워집니다.',
    "$ErrorActionPreference = 'Continue'",
    `$Root = ${q(plan.root)}`,
    `$Dirs = @(${plan.dirs.map(q).join(', ')})`,
    `$Links = @(${plan.links.map(q).join(', ')})`,
    `$ServerPid = ${pid}`,
    // 목록이 비었거나 설치 폴더 밖이면 아무것도 지우지 않고 멈춤
    "if ([string]::IsNullOrWhiteSpace($Root) -or -not $Root.EndsWith('\\SeteukStudio')) { exit 2 }",
    // 설치 폴더 자체가 연결 지점(정션·링크)이면 멈춤
    "if ([IO.Directory]::Exists($Root) -and ((Get-Item -LiteralPath $Root -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) { exit 2 }",
    'foreach ($d in $Dirs) { if ([string]::IsNullOrWhiteSpace($d) -or -not $d.StartsWith($Root + \'\\\', [StringComparison]::OrdinalIgnoreCase)) { exit 2 } }',
    "foreach ($l in $Links) { if ([string]::IsNullOrWhiteSpace($l) -or -not $l.EndsWith('.lnk', [StringComparison]::OrdinalIgnoreCase)) { exit 2 } }",
    // 서버가 꺼질 때까지(화면보다 짧게) 기다림. 그래도 켜져 있으면 아무것도 지우지 않음
    `try { Wait-Process -Id $ServerPid -Timeout ${SCRIPT_WAIT_SEC} -ErrorAction Stop } catch { }`,
    'if (Get-Process -Id $ServerPid -ErrorAction SilentlyContinue) { exit 3 }',
    'Start-Sleep -Milliseconds 800',
    '$Bin = $false',
    'try { Add-Type -AssemblyName Microsoft.VisualBasic -ErrorAction Stop; $Bin = $true } catch { }',
    // 휴지통으로 보낼 수 없으면 아무것도 지우지 않음(영구 삭제는 하지 않음)
    'if (-not $Bin) { exit 4 }',
    'function Remove-One([string]$Path, [bool]$IsDir) {',
    '  if ($IsDir) { if (-not [IO.Directory]::Exists($Path)) { return } } elseif (-not [IO.File]::Exists($Path)) { return }',
    // 연결 지점(정션·심볼릭 링크)이거나 그 안에 연결 지점이 있으면 건너뜀
    '  if ((Get-Item -LiteralPath $Path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { return }',
    '  if ($IsDir -and (Get-ChildItem -LiteralPath $Path -Recurse -Force -Attributes ReparsePoint -ErrorAction SilentlyContinue | Select-Object -First 1)) { return }',
    '  try {',
    '    if ($IsDir) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($Path, [Microsoft.VisualBasic.FileIO.UIOption]::OnlyErrorDialogs, [Microsoft.VisualBasic.FileIO.RecycleOption]::SendToRecycleBin) }',
    '    else { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($Path, [Microsoft.VisualBasic.FileIO.UIOption]::OnlyErrorDialogs, [Microsoft.VisualBasic.FileIO.RecycleOption]::SendToRecycleBin) }',
    '  } catch { }',
    // 휴지통으로 못 보냈으면 그대로 둠
    '}',
    'foreach ($d in $Dirs) { Remove-One $d $true }',
    'foreach ($l in $Links) { Remove-One $l $false }',
    // 목록에 없는 것이 남아 있으면 SeteukStudio 폴더는 그대로 둠
    'if ([IO.Directory]::Exists($Root) -and -not (Get-ChildItem -LiteralPath $Root -Force)) { Remove-Item -LiteralPath $Root -Force -ErrorAction SilentlyContinue }',
    'Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue',
    '',
  ].join('\r\n');
}

/** 윈도우가 쓰는 바탕화면 폴더(setup.ps1 :46과 같은 방법). 못 찾으면 사용자 폴더의 Desktop */
let desktopSeen: { v: string | undefined } | undefined;
export function findDesktop(env: NodeJS.ProcessEnv = process.env): string | undefined {
  desktopSeen ??= { v: askDesktop(env) };
  return desktopSeen.v;
}

function askDesktop(env: NodeJS.ProcessEnv): string | undefined {
  if (process.platform !== 'win32') return undefined;
  try {
    const ps = wj(env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const r = spawnSync(ps, ['-NoProfile', '-NonInteractive', '-Command', "[Console]::OutputEncoding = [Text.Encoding]::UTF8; [Environment]::GetFolderPath('Desktop')"], { encoding: 'utf8', windowsHide: true, timeout: 8000 });
    const out = (r.stdout ?? '').trim();
    if (out && win32.isAbsolute(out)) return out;
  } catch {
    // 아래로
  }
  return env.USERPROFILE ? wj(env.USERPROFILE, 'Desktop') : undefined;
}

export interface UninstallDeps {
  env: () => UninstallEnv;
  active: () => number;
  /** 응답한 뒤 서버를 끔 */
  stop: () => void;
  pid?: number;
  tmp?: string;
  /** 스크립트를 떼어 띄움(시험에서 바꿈) */
  launch?: (scriptPath: string) => Promise<void>;
  log?: (line: string) => void;
}

/** 떼어 띄움. 실제로 시작되면 풀리고, 시작하지 못하면 실패 */
function launchDetached(scriptPath: string): Promise<void> {
  const ps = wj(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const child = spawn(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptPath], {
    cwd: tmpdir(), detached: true, stdio: 'ignore', windowsHide: true,
  });
  return new Promise<void>((ok, fail) => {
    child.once('error', fail);
    child.once('spawn', () => {
      child.unref();
      ok();
    });
  });
}

async function readBody(req: IncomingMessage): Promise<string> {
  let text = '';
  for await (const chunk of req) {
    text += String(chunk);
    if (text.length > 1024) break;
  }
  return text;
}

/** GET /api/uninstall: 지울 수 있는지. POST /api/uninstall {"confirm":"uninstall"}: 지우기 시작 */
export function handleUninstall(req: IncomingMessage, res: ServerResponse, path: string, deps: UninstallDeps): boolean {
  if (path !== '/api/uninstall') return false;
  if (!isLocalOrSameOrigin(req)) {
    reply(res, 403, { ok: false });
    return true;
  }
  if (req.method === 'GET') {
    req.resume();
    reply(res, 200, { available: planUninstall(deps.env()).ok });
    return true;
  }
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
  void readBody(req).then(async (text) => {
    let confirm: unknown;
    try {
      confirm = (JSON.parse(text) as { confirm?: unknown }).confirm;
    } catch {
      confirm = undefined;
    }
    if (confirm !== 'uninstall') return reply(res, 400, { ok: false, reason: 'confirm' });
    if (deps.active() > 0) return reply(res, 409, { ok: false, busy: true });
    const r = planUninstall(deps.env());
    if (!r.ok) {
      deps.log?.(`지우기 거절: ${r.reason}`);
      return reply(res, 409, { ok: false, reason: r.reason });
    }
    const file = wj(deps.tmp ?? tmpdir(), `seteuk-uninstall-${Date.now().toString(36)}.ps1`);
    try {
      // 윈도우 파워셸 5.1이 한글 경로를 바르게 읽도록 BOM을 붙임
      writeFileSync(file, `\uFEFF${cleanupScript(r.plan, deps.pid ?? process.pid)}`, 'utf8');
      await (deps.launch ?? launchDetached)(file);
    } catch {
      // 띄우지 못하면 서버를 끄지 않고 실패로 답함
      try { rmSync(file, { force: true }); } catch { /* 남아도 실행되지 않음 */ }
      deps.log?.('지우기 스크립트를 띄우지 못함');
      return reply(res, 500, { ok: false, reason: 'launch' });
    }
    deps.log?.('지우기 시작: 서버를 끕니다');
    reply(res, 200, { ok: true });
    setTimeout(() => deps.stop(), 50).unref?.();
  }, () => reply(res, 400, { ok: false }));
  return true;
}
