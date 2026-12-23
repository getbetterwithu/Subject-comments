import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONTROL_HEADER, findOwnStudioPids, handleControl, isDifferentVersion, probeStudio, replaceOldStudio } from '../../skills/seteuk-studio/scripts/versionControl';

const win = process.platform === 'win32';

function listen(server: Server): Promise<{ url: string; port: number }> {
  return new Promise((ok, no) => {
    server.once('error', no);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') return no(new Error('no address'));
      ok({ url: `http://127.0.0.1:${addr.port}/`, port: addr.port });
    });
  });
}

function closeServer(server: Server): Promise<void> {
  return new Promise((ok) => {
    server.closeAllConnections?.();
    server.close(() => ok());
  });
}

function makeZip(dir: string, zipPath: string): string {
  const ps = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const script = `Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory('${dir.replace(/'/g, "''")}', '${zipPath.replace(/'/g, "''")}')`;
  const r = spawnSync(ps, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], { encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error(r.stdout + r.stderr);
  return createHash('sha256').update(readFileSync(zipPath)).digest('hex');
}

describe('옛 판 서버 판 비교와 안전 교체(versionControl)', () => {
  it('판 비교 규칙: 내 판을 모르면 false, 앞 판(버전 없음)이면 true, 다르면 true', () => {
    expect(isDifferentVersion('1.0', '1.0')).toBe(false);
    expect(isDifferentVersion('1.0', '2.0')).toBe(true);
    expect(isDifferentVersion(null, '2.0')).toBe(true);
    expect(isDifferentVersion('1.0', null)).toBe(false);
    expect(isDifferentVersion(null, null)).toBe(false);
  });

  it('/api/version·/api/stop 보안 검사와 진행 중 요청 보호', async () => {
    let active = 1;
    let stopped = 0;
    const server = createServer((req, res) => {
      const path = (req.url ?? '/').split('?')[0]!;
      if (handleControl(req, res, path, { version: '2026.12.23-new', active: () => active, stop: () => { stopped++; } })) return;
      res.writeHead(404);
      res.end();
    });
    const { url } = await listen(server);
    try {
      // 다른 사이트 출처 거절
      expect((await fetch(`${url}api/version`, { headers: { origin: 'https://evil.example' } })).status).toBe(403);
      // 전용 헤더 없는 POST 거절
      expect((await fetch(`${url}api/stop`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status).toBe(403);
      // JSON 아닌 POST 거절
      expect((await fetch(`${url}api/stop`, { method: 'POST', headers: { [CONTROL_HEADER]: '1', 'content-type': 'text/plain' }, body: '' })).status).toBe(415);
      // 진행 중 요청이 있으면 409로 거부하고 끄지 않음
      const busy = await fetch(`${url}api/stop`, { method: 'POST', headers: { [CONTROL_HEADER]: '1', 'content-type': 'application/json' }, body: '{}' });
      expect(busy.status).toBe(409);
      expect(stopped).toBe(0);
      // 요청이 끝나면 200과 함께 종료 콜백 호출
      active = 0;
      const ok = await fetch(`${url}api/stop`, { method: 'POST', headers: { [CONTROL_HEADER]: '1', 'content-type': 'application/json' }, body: '{}' });
      expect(ok.status).toBe(200);
      await new Promise((r) => setTimeout(r, 60));
      expect(stopped).toBe(1);
    } finally {
      await closeServer(server);
    }
  });

  it('같은 판은 그대로 두고(same), 다른 판은 진행 중 요청 완료 뒤 정상 종료(/api/stop)한다', async () => {
    let active = 1;
    let stopCalled = 0;
    const server = createServer((req, res) => {
      const path = (req.url ?? '/').split('?')[0]!;
      if (handleControl(req, res, path, {
        version: 'old-1',
        active: () => active,
        stop: () => {
          stopCalled++;
          void closeServer(server);
        },
      })) return;
      res.writeHead(404);
      res.end();
    });
    const { url, port } = await listen(server);
    try {
      expect(await replaceOldStudio(url, port, 'server.mjs', 'old-1')).toBe('same');
      expect(stopCalled).toBe(0);

      setTimeout(() => { active = 0; }, 120);
      const outcome = await replaceOldStudio(url, port, 'server.mjs', 'new-2', { waitActiveMs: 2000, waitStopMs: 2000, pollMs: 50 });
      expect(outcome).toBe('stopped');
      expect(stopCalled).toBe(1);
    } finally {
      await closeServer(server);
    }
  });

  it('진행 중 요청이 끝나지 않으면 끄지 않고 busy를 돌려준다', async () => {
    let killed = 0;
    const server = createServer((req, res) => {
      const path = (req.url ?? '/').split('?')[0]!;
      if (handleControl(req, res, path, { version: 'old-1', active: () => 2, stop: () => { killed++; } })) return;
      res.writeHead(404);
      res.end();
    });
    const { url, port } = await listen(server);
    try {
      const outcome = await replaceOldStudio(url, port, 'server.mjs', 'new-2', {
        waitActiveMs: 120,
        pollMs: 40,
        killPids: () => { killed++; },
      });
      expect(outcome).toBe('busy');
      expect(killed).toBe(0);
    } finally {
      await closeServer(server);
    }
  });

  it('/api/version이 없는 옛 판 서버(세특 작업실 제목)는 PID를 찾아 끄고, 무관한 서버는 건드리지 않는다', async () => {
    const oldServer = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<title>세특 작업실</title>');
    });
    const otherServer = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<title>다른 프로그램</title>');
    });
    const oldInfo = await listen(oldServer);
    const otherInfo = await listen(otherServer);
    let killedPids: number[] = [];
    try {
      expect(await probeStudio(otherInfo.url)).toEqual({ running: false, version: null, active: 0, hasApi: false });
      expect(await replaceOldStudio(otherInfo.url, otherInfo.port, 'server.mjs', 'new-2', {
        findPids: () => [99999],
        killPids: (pids) => { killedPids = pids; },
      })).toBe('none');
      expect(killedPids).toEqual([]);

      expect(await probeStudio(oldInfo.url)).toEqual({ running: true, version: null, active: 0, hasApi: false });
      const outcome = await replaceOldStudio(oldInfo.url, oldInfo.port, 'server.mjs', 'new-2', {
        findPids: () => [12345],
        killPids: (pids) => {
          killedPids = pids;
          void closeServer(oldServer);
        },
      });
      expect(outcome).toBe('stopped');
      expect(killedPids).toEqual([12345]);
    } finally {
      await closeServer(oldServer);
      await closeServer(otherServer);
    }
  });
});

describe.skipIf(!win)('setup.ps1 옛 판 서버 교체(임시 폴더·임시 포트)', () => {
  it('파일이 이미 새 판이어도 옛 판 서버(세특 작업실, API 없음)가 떠 있으면 끄고 settings·logs를 지킨다', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'seteuk-oldsrv-'));
    const local = join(tmp, 'local');
    const root = join(local, 'SeteukStudio');
    const appDir = join(root, 'app');
    const settingsDir = join(root, 'settings');
    const logsDir = join(root, 'logs');
    const desk = join(tmp, 'desk');
    const from = join(tmp, 'from');
    const pkgSrc = join(tmp, 'pkg');
    for (const d of [appDir, settingsDir, logsDir, desk, from, pkgSrc]) mkdirSync(d, { recursive: true });

    const fakeOldCode = `
import { createServer } from 'node:http';
const port = Number(process.argv[2]);
const s = createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end('<title>세특 작업실</title>');
});
s.listen(port, '127.0.0.1', () => console.log('READY'));
`;
    const serverPath = join(appDir, 'server.mjs');
    writeFileSync(serverPath, fakeOldCode, 'utf8');
    writeFileSync(join(appDir, 'index.html'), '<title>학생부 작업실</title>', 'utf8');
    writeFileSync(join(appDir, 'start.cmd'), '@echo off\r\n', 'utf8');
    writeFileSync(join(appDir, 'login-window.mjs'), '', 'utf8');
    writeFileSync(join(appDir, 'studio.ico'), '', 'utf8');
    writeFileSync(join(appDir, 'launch.vbs'), '', 'utf8');
    writeFileSync(join(appDir, 'version.json'), JSON.stringify({ version: '2026.12.23-new', builtAt: '2026-12-23T05:00:00Z' }), 'utf8');
    writeFileSync(join(settingsDir, 'settings.json'), '{"keep":true}', 'utf8');
    writeFileSync(join(logsDir, 'studio.log'), 'KEEP_LOG\n', 'utf8');

    // 새 배포 zip 준비
    for (const f of ['server.mjs', 'index.html', 'start.cmd', 'login-window.mjs', 'studio.ico', 'launch.vbs']) {
      writeFileSync(join(pkgSrc, f), readFileSync(join(appDir, f)));
    }
    writeFileSync(join(pkgSrc, 'version.json'), readFileSync(join(appDir, 'version.json')));
    const zipName = 'seteuk-studio-test.zip';
    const sha = makeZip(pkgSrc, join(from, zipName));
    writeFileSync(join(from, 'version.json'), JSON.stringify({ version: '2026.12.23-new', file: zipName, sha256: sha }), 'utf8');

    // 임시 빈 포트 찾기
    const probeSrv = createServer();
    const { port } = await listen(probeSrv);
    await closeServer(probeSrv);

    const oldProc = spawn(process.execPath, [serverPath, String(port)], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    try {
      await new Promise<void>((ok, no) => {
        const timer = setTimeout(() => no(new Error('old server timeout')), 5000);
        oldProc.stdout.on('data', (chunk) => {
          if (chunk.toString().includes('READY')) {
            clearTimeout(timer);
            ok();
          }
        });
        oldProc.once('exit', (code) => {
          clearTimeout(timer);
          no(new Error(`old server exited early: ${code}`));
        });
      });
      expect((await probeStudio(`http://127.0.0.1:${port}/`)).running).toBe(true);

      const ps = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const r = spawnSync(
        ps,
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', resolve('setup/setup.ps1'), '-NoGui', '-Ai', 'none', '-Port', String(port), '-From', from, '-Desktop', desk],
        {
          env: { ...process.env, LOCALAPPDATA: local, USERPROFILE: tmp, APPDATA: join(tmp, 'roaming') },
          encoding: 'utf8',
          windowsHide: true,
          timeout: 60_000,
        },
      );
      expect(r.status, r.stdout + r.stderr).toBe(0);
      expect(r.stdout).toContain('켜져 있는 옛 판 서버');
      expect((await probeStudio(`http://127.0.0.1:${port}/`)).running).toBe(false);
      // settings·logs 보존 확인
      expect(readFileSync(join(settingsDir, 'settings.json'), 'utf8')).toBe('{"keep":true}');
      expect(readFileSync(join(logsDir, 'studio.log'), 'utf8')).toContain('KEEP_LOG');
      expect(existsSync(join(desk, '학생부 작업실.lnk'))).toBe(true);
    } finally {
      try { oldProc.kill(); } catch { /* already stopped */ }
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 90_000);

  it('다른 프로그램이 같은 포트를 쓰고 있으면 절대 끄지 않는다', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'seteuk-other-'));
    const local = join(tmp, 'local');
    const desk = join(tmp, 'desk');
    const from = join(tmp, 'from');
    const pkgSrc = join(tmp, 'pkg');
    for (const d of [local, desk, from, pkgSrc]) mkdirSync(d, { recursive: true });
    for (const f of ['server.mjs', 'index.html', 'start.cmd', 'login-window.mjs', 'studio.ico', 'launch.vbs']) {
      writeFileSync(join(pkgSrc, f), '', 'utf8');
    }
    const zipName = 'seteuk-studio-test.zip';
    const sha = makeZip(pkgSrc, join(from, zipName));
    writeFileSync(join(from, 'version.json'), JSON.stringify({ version: '2026.12.23-new', file: zipName, sha256: sha }), 'utf8');

    const other = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<title>다른 프로그램</title>');
    });
    const { url, port } = await listen(other);
    try {
      const ps = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const r = spawnSync(
        ps,
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', resolve('setup/setup.ps1'), '-NoGui', '-Ai', 'none', '-Port', String(port), '-From', from, '-Desktop', desk],
        {
          env: { ...process.env, LOCALAPPDATA: local, USERPROFILE: tmp, APPDATA: join(tmp, 'roaming') },
          encoding: 'utf8',
          windowsHide: true,
          timeout: 60_000,
        },
      );
      expect(r.status, r.stdout + r.stderr).toBe(0);
      expect((await fetch(url)).status).toBe(200);
    } finally {
      await closeServer(other);
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 90_000);

  it('옛 바로가기(cmd.exe /d /c app\\start.cmd, if errorlevel 1 pause)로 켠 경우 부모 cmd 창도 닫고 무관한 cmd 창은 그대로 둔다', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'seteuk-oldcmd-'));
    const local = join(tmp, 'local');
    const root = join(local, 'SeteukStudio');
    const appDir = join(root, 'app');
    const desk = join(tmp, 'desk');
    const from = join(tmp, 'from');
    const pkgSrc = join(tmp, 'pkg');
    for (const d of [appDir, desk, from, pkgSrc]) mkdirSync(d, { recursive: true });

    const probeSrv = createServer();
    const { port } = await listen(probeSrv);
    await closeServer(probeSrv);

    const serverPath = join(appDir, 'server.mjs');
    writeFileSync(serverPath, `
import { createServer } from 'node:http';
const s = createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end('<title>세특 작업실</title>');
});
s.listen(${port}, '127.0.0.1', () => console.log('READY'));
`, 'utf8');
    // 옛 판 start.cmd와 똑같이 if errorlevel 1 pause 포함
    writeFileSync(join(appDir, 'start.cmd'), `@echo off\r\n"${process.execPath}" "${serverPath}"\r\nif errorlevel 1 pause\r\n`, 'utf8');
    writeFileSync(join(appDir, 'index.html'), '<title>학생부 작업실</title>', 'utf8');
    writeFileSync(join(appDir, 'login-window.mjs'), '', 'utf8');
    writeFileSync(join(appDir, 'studio.ico'), '', 'utf8');
    writeFileSync(join(appDir, 'launch.vbs'), '', 'utf8');
    writeFileSync(join(appDir, 'version.json'), JSON.stringify({ version: '2026.12.23-new', builtAt: '2026-12-23T05:00:00Z' }), 'utf8');

    for (const f of ['server.mjs', 'index.html', 'start.cmd', 'login-window.mjs', 'studio.ico', 'launch.vbs', 'version.json']) {
      writeFileSync(join(pkgSrc, f), readFileSync(join(appDir, f)));
    }
    const zipName = 'seteuk-studio-test.zip';
    const sha = makeZip(pkgSrc, join(from, zipName));
    writeFileSync(join(from, 'version.json'), JSON.stringify({ version: '2026.12.23-new', file: zipName, sha256: sha }), 'utf8');

    const cmdExe = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
    // 실제 옛 바로가기 명령줄(상대 경로 app\start.cmd, 작업 폴더 root)
    const oldCmd = spawn(cmdExe, ['/d', '/c', 'app\\start.cmd'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    // 무관한 cmd 창 (절대 건드리면 안 됨, 임시 폴더 잠금 방지를 위해 tmpdir()에서 실행)
    const otherCmd = spawn(cmdExe, ['/d', '/c', 'ping -n 30 127.0.0.1 >nul'], { cwd: tmpdir(), stdio: 'ignore', windowsHide: true });
    try {
      await new Promise<void>((ok, no) => {
        const timer = setTimeout(() => no(new Error('old cmd server timeout')), 5000);
        oldCmd.stdout.on('data', (chunk) => {
          if (chunk.toString().includes('READY')) { clearTimeout(timer); ok(); }
        });
        oldCmd.once('exit', (code) => { clearTimeout(timer); no(new Error(`old cmd exited early: ${code}`)); });
      });

      // versionControl.ts의 findOwnStudioPids도 node.exe와 부모 cmd.exe PID를 함께 찾는지 확인
      const foundPids = findOwnStudioPids(port, serverPath);
      expect(foundPids.length).toBeGreaterThanOrEqual(2);
      expect(foundPids).toContain(oldCmd.pid);
      expect(foundPids).not.toContain(otherCmd.pid);

      const ps = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const exited = new Promise<boolean>((ok) => {
        const timer = setTimeout(() => ok(false), 15_000);
        oldCmd.once('exit', () => { clearTimeout(timer); ok(true); });
      });
      const r = spawnSync(
        ps,
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', resolve('setup/setup.ps1'), '-NoGui', '-Ai', 'none', '-Port', String(port), '-From', from, '-Desktop', desk],
        { env: { ...process.env, LOCALAPPDATA: local, USERPROFILE: tmp, APPDATA: join(tmp, 'roaming') }, encoding: 'utf8', windowsHide: true, timeout: 60_000 },
      );
      expect(r.status, r.stdout + r.stderr).toBe(0);
      expect(await exited).toBe(true);
      expect((await probeStudio(`http://127.0.0.1:${port}/`)).running).toBe(false);
      // 무관한 cmd 창은 여전히 살아 있어야 함
      expect(otherCmd.exitCode).toBeNull();
    } finally {
      oldCmd.stdout?.destroy();
      oldCmd.stderr?.destroy();
      try { oldCmd.kill(); } catch { /* already stopped */ }
      if (otherCmd.pid) {
        try {
          spawnSync(join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', String(otherCmd.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
        } catch { /* cleanup */ }
      }
      // Windows가 종료된 cmd/conhost의 작업 폴더 핸들을 놓을 때까지 잠깐 기다림 (잠깐 남는 임시 폴더는 무시)
      try {
        rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      } catch {
        // Windows에서 방금 닫힌 cmd.exe의 작업 폴더 핸들이 수 초간 남을 수 있음(시험 검증은 위에서 모두 통과)
      }
    }
  }, 90_000);
});
