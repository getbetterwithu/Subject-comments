import { realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const skill = resolve(dirname(realpathSync(fileURLToPath(import.meta.url))), '..');
const root = resolve(skill, '../..');
for (const name of ['localStorage', 'sessionStorage']) {
  Object.defineProperty(globalThis, name, { value: undefined });
}
process.umask(0o077);
const argv = process.argv.slice(2);
let stop;
try {
  if (argv[0] === 'serve') {
    // 화면으로 진행: 127.0.0.1에 앱을 띄우고 끌 때(Ctrl+C)까지 돎
    // 모듈 실행기는 불러온 뒤 닫히므로, serve.ts가 쓸 빌드·어댑터는 여기서 미리 불러 넘김
    const opts = { root, configFile: false, envDir: false };
    const { module: m } = await runnerImport(resolve(skill, 'scripts/serve.ts'), opts);
    const { module: backends } = await runnerImport(resolve(skill, 'scripts/backends/index.ts'), opts);
    const { build } = await import('vite');
    const { mkdtempSync, readFileSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    let running;
    let buildDir;
    let hr;
    // 켜는 중(도구 확인·빌드)에 끄더라도 정리하도록 서버를 띄우기 전에 듣기 시작함
    stop = m.installStop({
      shutdown: (ms) => backends.shutdownBackends(ms),
      current: () => running,
      cleanup: () => { hr?.close(); if (buildDir) rmSync(buildDir, { recursive: true, force: true, maxRetries: 3 }); },
    });
    const buildApp = async () => {
      // 빌드 결과는 임시 폴더에 두고 읽은 뒤 바로 지움(레포의 dist는 건드리지 않음)
      const out = mkdtempSync(resolve(tmpdir(), 'seteuk-serve-'));
      buildDir = out;
      try {
        await build({ root, logLevel: 'warn', build: { outDir: out, emptyOutDir: true } });
        return readFileSync(resolve(out, 'index.html'), 'utf8');
      } finally {
        rmSync(out, { recursive: true, force: true });
        buildDir = undefined;
      }
    };
    // 켤 때 정한 도구로 시작하고 화면에서 바꿀 수 있음. 여기서 바꾼 것은 끄면 잊음(설치한 앱만 기억함)
    const ai = new backends.AiChoice({
      adapters: backends.BACKENDS,
      openLogin: (id) => backends.openLoginWindow(id, resolve(skill, 'scripts/login-window.mjs')),
      rescan: () => backends.extendCliPath(),
    });
    // auto인데 준비된 도구가 없으면 멈추지 않고 화면에서 고르게 함
    const pick = (p) => (p === 'auto' ? backends.pickBackend(p).catch(() => null) : backends.pickBackend(p));
    // 종합의견 작성기(/api/hr/...)를 같은 서버에 붙임. 열지 못해도 세특은 켬
    try {
      const { module: homeroom } = await runnerImport(resolve(root, 'src/homeroom/mount.ts'), opts);
      const port = Number(argv[argv.indexOf('--port') + 1]);
      hr = homeroom.mountHomeroom({ choice: ai, port: argv.includes('--port') ? port : 4780, log: (l) => console.error(l) });
    } catch {
      console.error('종합의견 작성기를 붙이지 못했습니다. 세특만 켭니다.');
    }
    running = await m.serve(argv.slice(1), { build: buildApp, pick, ai, extra: hr && ((req, res, path) => hr.handle(req, res, path)) });
    console.log(`${running.url}  (연결: ${running.backend ?? '화면에서 고르세요'}, 끄기: Ctrl+C)`);
  } else {
    const { module: studio } = await runnerImport(resolve(skill, 'scripts/studio.ts'), {
      root, configFile: false, envDir: false,
    });
    console.log(JSON.stringify(await studio.main(skill, argv), null, 1));
  }
} catch (e) {
  // 끄는 중에 끊긴 준비 작업의 실패는 알리지 않음(정리를 마친 installStop이 끝냄)
  if (!stop?.stopping) {
    // 파일 경로, 설문 셀 값, 모델 답변이나 예외 원문은 기록하지 않는다(학생 글이 섞일 수 있음).
    console.error(e?.name === 'StudioError' ? e.message : '실행 실패. 입력 형식과 결과 폴더 권한을 확인하세요.');
    // 고칠 때만: 오류 위치(코드 줄)만 보임. 오류 문구는 학생 글이 섞일 수 있어 보이지 않음
    if (process.env.SETEUK_DEBUG && e?.stack) console.error(String(e.stack).split('\n').filter((l) => /^\s+at /.test(l)).join('\n'));
    process.exitCode = 1;
  }
}
