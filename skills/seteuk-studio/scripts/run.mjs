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
try {
  const { module: studio } = await runnerImport(resolve(skill, 'scripts/studio.ts'), {
    root, configFile: false, envDir: false,
  });
  console.log(JSON.stringify(await studio.main(skill, process.argv.slice(2)), null, 1));
} catch (e) {
  // 파일 경로, 설문 셀 값, 모델 답변이나 예외 원문은 기록하지 않는다(학생 글이 섞일 수 있음).
  console.error(e?.name === 'StudioError' ? e.message : '실행 실패. 입력 형식과 결과 폴더 권한을 확인하세요.');
  // 고칠 때만: 오류 위치(코드 줄)만 보임. 오류 문구는 학생 글이 섞일 수 있어 보이지 않음
  if (process.env.SETEUK_DEBUG && e?.stack) console.error(String(e.stack).split('\n').filter((l) => /^\s+at /.test(l)).join('\n'));
  process.exitCode = 1;
}
