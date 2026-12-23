/** 246: 설치 창(시작 → AI 고르기 → 설치 중 → 완료), 새 아이콘, 바탕화면 바로가기(wscript + launch.vbs) */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { installWindowCommand } from '../../skills/seteuk-studio/scripts/backends';

const read = (f: string) => readFileSync(resolve(f), 'utf8').replace(/^\uFEFF/, '');
const win = process.platform === 'win32';

/** ICO 안의 칸 크기와 모양(png/bmp) */
function icoFrames(buf: Buffer): { size: number; kind: 'png' | 'bmp' }[] {
  expect(buf.readUInt16LE(0)).toBe(0);
  expect(buf.readUInt16LE(2)).toBe(1);
  const n = buf.readUInt16LE(4);
  return Array.from({ length: n }, (_, i) => {
    const e = 6 + 16 * i;
    const size = buf[e] || 256;
    const off = buf.readUInt32LE(e + 12);
    const kind = buf.subarray(off, off + 4).toString('latin1') === '\x89PNG' ? 'png' : 'bmp';
    if (kind === 'bmp') expect(buf.readUInt32LE(off + 4), `bmp ${size}`).toBe(size);
    return { size, kind } as const;
  });
}
const pngSize = (buf: Buffer) => [buf.readUInt32BE(16), buf.readUInt32BE(20)];

describe('아이콘', () => {
  it('studio.ico는 16·24·32·48·64·256, 작은 칸은 옛 비트맵(알림 영역·.NET이 읽음), 256만 PNG', () => {
    const f = icoFrames(readFileSync(resolve('setup/studio.ico')));
    expect(f.map((x) => x.size)).toEqual([16, 24, 32, 48, 64, 256]);
    expect(f.filter((x) => x.kind === 'png').map((x) => x.size)).toEqual([256]);
  });
  it('알림 영역용 tray.ico는 16·32를 포함한 작은 크기만', () => {
    const f = icoFrames(readFileSync(resolve('setup/tray.ico')));
    expect(f.map((x) => x.size)).toEqual(expect.arrayContaining([16, 32]));
    expect(Math.max(...f.map((x) => x.size))).toBeLessThanOrEqual(48);
    expect(f.every((x) => x.kind === 'bmp')).toBe(true);
  });
  it('앱 favicon과 구글 권한 화면 로고(120×120)', () => {
    for (const [file, px] of [['src/app/icons/favicon-16.png', 16], ['src/app/icons/favicon-32.png', 32], ['src/app/icons/favicon-48.png', 48], ['src/app/icons/favicon-180.png', 180], ['public/logo-120.png', 120]] as const)
      expect(pngSize(readFileSync(resolve(file))), file).toEqual([px, px]);
    expect(read('index.html')).toContain('./src/app/icons/favicon-32.png');
  });
  it('설치본에 tray.ico와 launch.vbs(있으면 바이트 그대로)를 담음', () => {
    const pack = read('scripts/pack.mjs');
    expect(pack).toContain("copyFileSync(join(setup, 'tray.ico'), join(app, 'tray.ico'))");
    expect(pack).toContain("if (existsSync(join(setup, 'launch.vbs'))) copyFileSync(join(setup, 'launch.vbs'), join(app, 'launch.vbs'))");
  });
});

describe('설치 창', () => {
  const ps = read('setup/setup.ps1');

  it('두 번 눌러 연 설치는 창으로, AI만 더하기·지우기·창이 시킨 설치·입력이 막힌 곳은 글로', () => {
    expect(ps).toContain('$Gui = -not ($Uninstall -or $AiOnly -or $StatusFile -or $NoGui -or $TestSnap -or $TestChild) -and -not [Console]::IsInputRedirected -and [Environment]::UserInteractive');
    expect(ps).toMatch(/if \(\$Gui\) \{\s*\$code = \$null\s*try \{ \$code = Show-Wizard \}/);
    // 창을 띄우지 못하면 글 방식으로 이어 감(예전 AI 고르기 단추 창 그대로)
    expect(ps).toMatch(/if \(-not \[Console\]::IsInputRedirected -and \[Environment\]::UserInteractive\) \{ \$Ai = Select-Ai \}/);
  });

  it('네 단계와 지금 AI 고르기 창의 문구·단추·요금제 안내를 그대로 씀. 시작 화면 설명 카드 세 장과 「관리자 권한 없이」', () => {
    for (const t of ["'학생부 작업실 설치'", "'구독 중인 AI를 선택해 주세요'", "'Claude는 유료 요금제(Pro 이상)에 가입한 계정이어야 쓸 수 있습니다.'", "'나중에 고르기'",
      "Label = 'ChatGPT'", "Label = 'Claude'", "Label = 'Gemini(구글)'",
      "'시작'", "'AI 고르기'", "'설치'", "'완료'",
      "'전용 앱 창으로 실행'", "'개인정보 보호 기본 적용'", "'구독 중인 AI와 바로 연결'",
      "'관리자 권한 없이'", "'내 계정에만 설치됩니다.'",
      "'설치하는 중입니다'", "'설치를 마쳤습니다'", "'지금 열기'", "'설치하지 못했습니다'", "'다시 하기'"])
      expect(ps, t).toContain(t);
    // 내 계정에만: 놓이는 곳은 %LOCALAPPDATA%와 내 바탕화면뿐
    expect(ps).toContain("$Root = Join-Path $env:LOCALAPPDATA 'SeteukStudio'");
    expect(ps).toContain("$Desktop = [Environment]::GetFolderPath('Desktop')");
    expect(ps).not.toMatch(/ProgramFiles|HKLM:|RunAs|-Verb\s+RunAs/);
  });

  it('설치는 창 없는 파워셸이 -StatusFile로 하고, 창은 그 단계만 읽음. 설치 중에는 창을 닫지 못함', () => {
    expect(ps).toContain("'-WindowStyle', 'Hidden', '-File', (& $q $PSCommandPath), '-Ai', $pick, '-StatusFile'");
    for (const step of ["Set-Status 'app'", "Set-Status 'node'", "Set-Status 'link'", "Set-Status 'ai'", "Set-Status 'done'", "Set-Status 'error'"]) expect(ps, step).toContain(step);
    expect(ps).toContain("$script:W.Notice = '설치가 끝날 때까지 기다려 주세요.'");
    expect(ps).toContain("if ($code -eq 0 -or $code -eq 2)");
  });

  it('「지금 열기」는 launch.vbs를 wscript로 엶(없으면 바로가기)', () => {
    expect(ps).toMatch(/Start-Process -FilePath \(Join-Path \$env:SystemRoot 'System32\\wscript\.exe'\) -ArgumentList '\/\/nologo launch\.vbs' -WorkingDirectory \$App/);
  });

  it('창 아이콘(16·32)과 그림(128)은 파일 안에 글자로 담음', () => {
    const ico = Buffer.from(/\$WizIco = '([A-Za-z0-9+/=]+)'/.exec(ps)![1]!, 'base64');
    expect(icoFrames(ico).map((x) => x.size)).toEqual([16, 32]);
    const png = Buffer.from(/\$WizPng = '([A-Za-z0-9+/=]+)'/.exec(ps)![1]!, 'base64');
    expect(pngSize(png)).toEqual([128, 128]);
  });

  it('바탕화면 바로가기: launch.vbs가 있으면 wscript, 없는 앞 판이면 예전 명령 창 방식. 옛 이름 바로가기는 새 것으로 바뀜', () => {
    expect(ps).toMatch(/if \(\[IO\.File\]::Exists\(\(Join-Path \$App 'launch\.vbs'\)\)\) \{\s*\$s\.TargetPath = Join-Path \$env:SystemRoot 'System32\\wscript\.exe'\s*\$s\.Arguments = '\/\/nologo launch\.vbs'\s*\$s\.WorkingDirectory = '%LOCALAPPDATA%\\SeteukStudio\\app'/);
    expect(ps).toContain("$s.TargetPath = Join-Path $env:SystemRoot 'System32\\conhost.exe'");
    expect(ps).toContain("$s.IconLocation = '%LOCALAPPDATA%\\SeteukStudio\\app\\studio.ico,0'");
  });
});

describe('두 번 누르는 설치 파일', () => {
  it('영문만. 인수 없이 누르면 창 없는 파워셸로 setup-boot.ps1(받기 → 설치 창)을 돌리고, 인수가 있으면 예전처럼 이 창에서', () => {
    const raw = readFileSync(resolve('setup/SeteukStudio-Setup.cmd'));
    expect([...raw].every((b) => b < 128)).toBe(true);
    const cmd = raw.toString();
    const enc = /-WindowStyle Hidden -EncodedCommand ([A-Za-z0-9+/=]+)/.exec(cmd)?.[1];
    expect(cmd).toMatch(/if not "%~1"=="" goto console\r\nstart "" "%PS%" -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -EncodedCommand /);
    const boot = read('setup/setup-boot.ps1').replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim() && !l.trim().startsWith('#')).join('\n');
    // 다르면: 이 값으로 SeteukStudio-Setup.cmd의 -EncodedCommand 뒤를 바꿉니다
    expect(enc, Buffer.from(boot, 'utf16le').toString('base64')).toBe(Buffer.from(boot, 'utf16le').toString('base64'));
    expect(boot).toContain("Invoke-WebRequest 'https://getbetterwithu.github.io/Subject-comments/download/setup.ps1'");
    expect(boot).toContain("'설치 파일을 받지 못했습니다. 인터넷이 되는지 보고 한 번 더 해 주세요.'");
    expect(boot).toContain('try { & $f } finally');
    expect(cmd).toContain(':console');
    expect(cmd).toContain('"%PS%" -NoProfile -ExecutionPolicy Bypass -File "%SETEUK_SETUP%" %*');
  });
});

/* 실제로 설치해 봄: 내려받는 곳은 이 컴퓨터 폴더, %LOCALAPPDATA%와 바탕화면은 임시 폴더. 브라우저·인터넷을 쓰지 않음 */
function powershell(args: string[], env: Record<string, string> = {}) {
  return spawnSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'), ['-NoProfile', '-ExecutionPolicy', 'Bypass', ...args], {
    encoding: 'utf8', input: '', env: { ...process.env, ...env }, timeout: 120_000,
  });
}
function makeDownload(dir: string, version: string, withVbs: boolean) {
  const src = join(dir, `src-${version}`);
  mkdirSync(src, { recursive: true });
  for (const f of ['server.mjs', 'index.html', 'start.cmd', 'login-window.mjs']) writeFileSync(join(src, f), `// ${f}\n`);
  writeFileSync(join(src, 'studio.ico'), readFileSync(resolve('setup/studio.ico')));
  if (withVbs) writeFileSync(join(src, 'launch.vbs'), "' launch\r\n");
  const file = `seteuk-studio-${version}.zip`;
  const r = powershell(['-Command', `Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory('${src}', '${join(dir, file)}')`]);
  expect(r.status, r.stderr).toBe(0);
  const sha256 = createHash('sha256').update(readFileSync(join(dir, file))).digest('hex');
  writeFileSync(join(dir, 'version.json'), JSON.stringify({ app: 'seteuk-studio', version, file, sha256 }));
}
function shortcut(lnk: string) {
  const r = powershell(['-Command', `$s = (New-Object -ComObject WScript.Shell).CreateShortcut('${lnk}'); [Console]::OutputEncoding = [Text.Encoding]::UTF8; @{ t = $s.TargetPath; a = $s.Arguments; w = $s.WorkingDirectory; i = $s.IconLocation } | ConvertTo-Json -Compress`]);
  expect(r.status, r.stderr).toBe(0);
  return JSON.parse(r.stdout) as { t: string; a: string; w: string; i: string };
}

describe.skipIf(!win)('창 없이 설치해 봄(윈도우)', () => {
  it('상태 파일에 단계를 적고, 바로가기는 wscript + launch.vbs. 옛 이름 바로가기는 새 것으로 바뀌고, launch.vbs 없는 판은 예전 방식', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'seteuk-setup-'));
    try {
      const dl = join(tmp, 'dl');
      const local = join(tmp, 'local');
      const desk = join(tmp, 'desk');
      for (const d of [dl, local, desk]) mkdirSync(d, { recursive: true });
      makeDownload(dl, 't1', true);
      // 앞 판의 바로가기(옛 이름, 명령 창 방식)
      const old = join(desk, '세특 작업실.lnk');
      powershell(['-Command', `$s = (New-Object -ComObject WScript.Shell).CreateShortcut('${old}'); $s.TargetPath = Join-Path $env:SystemRoot 'System32\\conhost.exe'; $s.Arguments = 'cmd.exe /d /c app\\start.cmd'; $s.Save()`]);
      expect(existsSync(old)).toBe(true);
      const status = join(tmp, 'status.json');
      const run = () => powershell(['-File', resolve('setup/setup.ps1'), '-Ai', 'none', '-Port', '0', '-StatusFile', status, '-From', dl, '-Desktop', desk, '-SearchPath', dirname(process.execPath)], { LOCALAPPDATA: local });
      const r = run();
      expect(r.status, r.stdout + r.stderr).toBe(0);
      expect(JSON.parse(readFileSync(status, 'utf8').replace(/^\uFEFF/, ''))).toMatchObject({ step: 'done', error: '' });
      expect(existsSync(join(local, 'SeteukStudio', 'app', 'launch.vbs'))).toBe(true);
      expect(existsSync(old)).toBe(false);
      const lnk = shortcut(join(desk, '학생부 작업실.lnk'));
      expect(lnk.t.toLowerCase()).toMatch(/\\system32\\wscript\.exe$/);
      expect(lnk.a).toBe('//nologo launch.vbs');
      expect(lnk.w).toMatch(/SeteukStudio\\app$/);
      expect(lnk.i).toMatch(/SeteukStudio\\app\\studio\.ico,0$/);
      expect(readdirSync(desk)).toEqual(['학생부 작업실.lnk']);

      // launch.vbs가 없는 판으로 바꾸면 예전처럼 명령 창 방식
      makeDownload(dl, 't2', false);
      const r2 = run();
      expect(r2.status, r2.stdout + r2.stderr).toBe(0);
      const lnk2 = shortcut(join(desk, '학생부 작업실.lnk'));
      expect(lnk2.t.toLowerCase()).toMatch(/\\system32\\conhost\.exe$/);
      expect(lnk2.a).toBe('cmd.exe /d /c app\\start.cmd');

      // 받은 파일이 다르면 상태 파일에 이유를 적고 1로 끝남
      writeFileSync(join(dl, 'version.json'), JSON.stringify({ app: 'seteuk-studio', version: 't3', file: 'seteuk-studio-t2.zip', sha256: '0'.repeat(64) }));
      const r3 = run();
      expect(r3.status).toBe(1);
      expect(JSON.parse(readFileSync(status, 'utf8').replace(/^\uFEFF/, ''))).toMatchObject({ step: 'error', error: '받은 파일이 원본과 다릅니다.' });
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 180_000);

  it('설치 창이 쓰는 길(창 없는 파워셸 + 상태 파일)이 띄어쓰기·한글이 든 경로에서도 끝까지 감', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'seteuk-child-'));
    try {
      const base = join(tmp, '설치 시험 폴더');
      const dl = join(base, 'dl');
      const local = join(base, 'local app');
      const desk = join(base, '바탕 화면');
      for (const d of [dl, local, desk]) mkdirSync(d, { recursive: true });
      makeDownload(dl, 't1', true);
      const r = powershell(['-File', resolve('setup/setup.ps1'), '-TestChild', '-Ai', 'none', '-Port', '0', '-From', dl, '-Desktop', desk, '-SearchPath', dirname(process.execPath)], { LOCALAPPDATA: local });
      expect(r.status, r.stdout + r.stderr).toBe(0);
      const out = JSON.parse(r.stdout.trim().split('\n').pop()!) as { page: string; code: number; error: string; seen: string[] };
      expect(out, r.stdout).toMatchObject({ page: 'done', code: 0, error: '' });
      expect(existsSync(join(desk, '학생부 작업실.lnk'))).toBe(true);
      expect(existsSync(join(local, 'SeteukStudio', 'app', 'launch.vbs'))).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 180_000);

  it('설치 창의 모든 화면을 창 없이 그림 파일로 그려 봄(시작·AI 고르기·설치 중·완료·실패)', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'seteuk-snap-'));
    try {
      const r = powershell(['-File', resolve('setup/setup.ps1'), '-TestSnap', tmp]);
      expect(r.status, r.stdout + r.stderr).toBe(0);
      const files = readdirSync(tmp).sort();
      expect(files).toEqual(['1-start.png', '2-ai-empty.png', '2-ai.png', '3-run.png', '4-done-aifail.png', '4-done.png', '5-fail.png', '6-stop.png']);
      for (const f of files) expect(pngSize(readFileSync(join(tmp, f)))[0], f).toBeGreaterThanOrEqual(720);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 120_000);
});

describe.skipIf(!win)('앱 「설정」의 AI 설치는 검은 창 없이(윈도우)', () => {
  it('숨긴 파워셸로 「AI만」을 돌려 끝 코드로 됨(0)·안 됨(2)을 알림', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'seteuk-aionly-'));
    try {
      const home = join(tmp, '사용자 폴더');
      const empty = join(tmp, 'empty');
      for (const d of [home, empty]) mkdirSync(d, { recursive: true });
      const env = { ...process.env, USERPROFILE: home, LOCALAPPDATA: join(home, 'L'), APPDATA: join(home, 'R') };
      const c = installWindowCommand('claude', resolve('setup/setup.ps1'), env, 'win32');
      expect(c.args).toContain('Hidden');
      const run = (installer: string) => {
        writeFileSync(join(tmp, 'fake.ps1'), '\uFEFF' + installer);
        // 시험에서는 진짜 공식 설치 프로그램 대신 가짜를 쓰고, 이 컴퓨터의 도구를 찾지 않게 빈 폴더만 봄
        return spawnSync(c.command, [...c.args, '-SearchPath', empty, '-TestAiInstaller', join(tmp, 'fake.ps1')], { env: c.env, stdio: 'ignore', windowsHide: true, timeout: 120_000 });
      };
      expect(run('exit 0').status).toBe(2);
      const made = join(home, '.local', 'bin', 'claude.cmd');
      expect(run(`New-Item -ItemType Directory -Force (Split-Path '${made}') | Out-Null; Set-Content '${made}' '@echo off'`).status).toBe(0);
      expect(existsSync(made)).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 240_000);

  it('agy 세 갈래(이미 있음·로그인됨 / 로그인 안 됨 / 없음·설치)를 WinGet 경로·이메일 미출력·실제 상태 확인으로 검증', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'seteuk-agy-setup-'));
    try {
      const local = join(tmp, 'local');
      const empty = join(tmp, 'empty');
      const pkg = join(local, 'Microsoft', 'WinGet', 'Packages', 'Google.AntigravityCLI_test');
      const status = join(tmp, 'status.json');
      const log = join(tmp, 'agy-calls.log');
      const marker = join(tmp, 'logged-in.flag');
      for (const d of [local, empty, pkg]) mkdirSync(d, { recursive: true });

      const writeFakeAgy = (target: string, mode: 'logged-in' | 'login-succeeds' | 'login-timeout', version = '1.6.2', tag = '') => {
        mkdirSync(dirname(target), { recursive: true });
        const body = [
          '@echo off',
          `echo ${tag ? tag + ' ' : ''}%*>>"${log}"`,
          `if "%1"=="--version" (echo ${version} & exit /b 0)`,
          'if "%1"=="login" if "%2"=="--status" (',
          mode === 'logged-in' ? '  echo secret-email@example.com & exit /b 0' : '',
          mode === 'login-succeeds' ? `  if exist "${marker}" (echo secret-email@example.com & exit /b 0) else (exit /b 1)` : '',
          mode === 'login-timeout' ? '  exit /b 1' : '',
          ')',
          mode === 'login-succeeds' ? `if "%1"=="login" (echo ok>"${marker}" & exit /b 0)` : 'if "%1"=="login" exit /b 0',
          'exit /b 1',
          '',
        ].filter(Boolean).join('\r\n');
        writeFileSync(target, body, 'utf8');
      };

      const runSetup = (extraArgs: string[] = []) => {
        if (existsSync(status)) rmSync(status);
        if (existsSync(log)) rmSync(log);
        if (existsSync(marker)) rmSync(marker);
        return powershell(
          ['-File', resolve('setup/setup.ps1'), '-Ai', 'google', '-AiOnly', '-SearchPath', empty, '-StatusFile', status, '-LoginWaitSec', '2', ...extraArgs],
          { LOCALAPPDATA: local, USERPROFILE: tmp, APPDATA: join(tmp, 'roaming') },
        );
      };
      const readStatus = () => JSON.parse(readFileSync(status, 'utf8').replace(/^\uFEFF/, '')) as { aiState: string; login: boolean; loginState: string };

      // 1) 오래된 판(1.6.1)이 앞자리(agy\bin)에, 새 판(1.6.2)이 WinGet 패키지에 있으면 새 판을 고르고 로그인됨 확인
      writeFakeAgy(join(local, 'agy', 'bin', 'agy.cmd'), 'logged-in', '1.6.1', 'OLD');
      writeFakeAgy(join(pkg, 'agy.cmd'), 'logged-in', '1.6.2', 'NEW');
      const r1 = runSetup();
      expect(r1.status, r1.stdout + r1.stderr).toBe(0);
      expect(readStatus()).toMatchObject({ aiState: 'found', login: true, loginState: 'ok' });
      expect(r1.stdout).toContain('이미 설치되어 있고 로그인되어 있습니다');
      expect(r1.stdout + r1.stderr).not.toContain('secret-email');
      expect(readFileSync(log, 'utf8')).toContain('NEW login --status');
      rmSync(join(local, 'agy', 'bin'), { recursive: true, force: true });

      // 2a) 이미 깔려 있으나 로그인 안 됨 → 로그인 창 띄운 뒤 실제 상태(ok) 확인
      writeFakeAgy(join(pkg, 'agy.cmd'), 'login-succeeds', '1.6.2');
      const r2a = runSetup();
      expect(r2a.status, r2a.stdout + r2a.stderr).toBe(0);
      expect(readStatus()).toMatchObject({ aiState: 'found', login: true, loginState: 'ok' });
      expect(r2a.stdout).toContain('로그인되었습니다');
      expect(r2a.stdout + r2a.stderr).not.toContain('secret-email');

      // 2b) 로그인 안 됨 + 제한 시간 초과 → 로그인 완료로 표시하지 않고, 끝 문구도 로그인이 남았다고 안내
      writeFakeAgy(join(pkg, 'agy.cmd'), 'login-timeout', '1.6.2');
      const r2b = runSetup();
      expect(r2b.status, r2b.stdout + r2b.stderr).toBe(0);
      expect(readStatus()).toMatchObject({ aiState: 'found', login: false, loginState: 'pending' });
      expect(r2b.stdout).toContain('로그인 완료를 아직 확인하지 못했습니다');
      expect(r2b.stdout).toContain('로그인이 남았습니다');

      // 3) 없는 경우 → 설치 후 --version 사전 실행 + 이미 로그인되어 있으면 창 없이 ok
      rmSync(pkg, { recursive: true, force: true });
      const installedAgy = join(local, 'agy', 'bin', 'agy.cmd');
      const fakeInstaller = join(tmp, 'install-agy.ps1');
      writeFakeAgy(join(tmp, 'src-agy.cmd'), 'logged-in', '1.6.2');
      writeFileSync(fakeInstaller, `\uFEFFNew-Item -ItemType Directory -Force (Split-Path '${installedAgy}') | Out-Null; Copy-Item '${join(tmp, 'src-agy.cmd')}' '${installedAgy}' -Force\n`, 'utf8');
      const r3 = runSetup(['-TestAiInstaller', fakeInstaller]);
      expect(r3.status, r3.stdout + r3.stderr).toBe(0);
      expect(readStatus()).toMatchObject({ aiState: 'installed', login: true, loginState: 'ok' });
      expect(readFileSync(log, 'utf8')).toContain('--version');
      expect(r3.stdout).toContain('이미 로그인되어 있습니다');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 180_000);

  it('setup.sh도 시간 제한·뒤에서 로그인 실행·출력 숨김·--version·미완료 안내 흐름을 가짐', () => {
    const sh = readFileSync(resolve('setup/setup.sh'), 'utf8');
    expect(sh).toContain('run_with_timeout()');
    expect(sh).toContain('check_agy_login()');
    expect(sh).toContain('"$1" $login </dev/null >/dev/null 2>&1 &');
    expect(sh).toContain('run_with_timeout 15 "$found" --version');
    expect(sh).toContain('로그인되었습니다. 학생부 작업실에서 바로 쓸 수 있습니다.');
    expect(sh).toContain('로그인 완료를 아직 확인하지 못했습니다.');
    expect(sh).toContain('아직 구글 로그인이 남았습니다.');
  });
});
