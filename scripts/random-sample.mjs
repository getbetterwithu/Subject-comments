// node scripts/random-sample.mjs [3|4|5] [결과.html]
import { randomInt } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const [size, output, ...rest] = process.argv.slice(2);
if (rest.length || (size !== undefined && !/^[345]$/.test(size)) || (output !== undefined && !/\.html$/i.test(output))) {
  console.error('사용법: node scripts/random-sample.mjs [3|4|5] [결과.html]');
  process.exit(1);
}
// 실행 환경의 저장 설정과 무관하게 앱의 메모리 저장소만 쓴다.
Object.defineProperty(globalThis, 'localStorage', { value: undefined });
const entry = fileURLToPath(new URL('./sample-drafts.ts', import.meta.url));
const { module: { sampleDrafts } } = await runnerImport(entry, { configFile: false, envDir: false });
const page = await sampleDrafts(size ? Number(size) : randomInt(3, 6));
const file = output ?? `random-sample-${Date.now()}.html`;
await writeFile(file, page, { flag: 'wx' });
console.log(file);
