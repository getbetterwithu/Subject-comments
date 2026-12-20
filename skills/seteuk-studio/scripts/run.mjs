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
    const buildApp = async () => {
      // 빌드 결과는 임시 폴더에 두고 읽은 뒤 바로 지움(레포의 dist는 건드리지 않음)
      const out = mkdtempSync(resolve(tmpdir(), 'seteuk-serve-'));
      try {
        await build({ root, logLevel: 'warn', build: { outDir: out, emptyOutDir: true } });
        return readFileSync(resolve(out, 'index.html'), 'utf8');
      } finally {
        rmSync(out, { recursive: true, force: true });
      }
    };
    const s = await m.serve(argv.slice(1), { build: buildApp, pick: (p) => backends.pickBackend(p) });
    console.log(`${s.url}  (연결: ${s.backend}, 끄기: Ctrl+C)`);
    process.on('SIGINT', () => s.server.close(() => process.exit(0)));
  } else {
    const { module: studio } = await runnerImport(resolve(skill, 'scripts/studio.ts'), {
      root, configFile: false, envDir: false,
    });
    console.log(JSON.stringify(await studio.main(skill, argv), null, 1));
  }
} catch (e) {
  // 파일 경로, 설문 셀 값, 모델 답변이나 예외 원문은 기록하지 않는다(학생 글이 섞일 수 있음).
  console.error(e?.name === 'StudioError' ? e.message : '실행 실패. 입력 형식과 결과 폴더 권한을 확인하세요.');
  // 고칠 때만: 오류 위치(코드 줄)만 보임. 오류 문구는 학생 글이 섞일 수 있어 보이지 않음
  if (process.env.SETEUK_DEBUG && e?.stack) console.error(String(e.stack).split('\n').filter((l) => /^\s+at /.test(l)).join('\n'));
  process.exitCode = 1;
}
