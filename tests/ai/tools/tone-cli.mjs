// 말투 작업을 한 줄 명령으로 돌려 보는 도구. JSON을 넣으면 JSON이 나옴.
//   node tests/ai/tools/tone-cli.mjs <명령> <입력.json> [출력.json]
// 명령: prompt(호출 없이 보낼 글만) | pairs | decide | choose | preview | correct | draft
// 실제로 부른 횟수는 환경변수 TONE_CALL_LOG에 적은 파일에 한 줄씩 쌓임. TONE_MAX_CALLS를 넘기면 부르지 않고 멈춤.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const [cmd, inFile, outFile] = process.argv.slice(2);
if (!cmd || !inFile) {
  console.error('사용법: node tests/ai/tools/tone-cli.mjs <prompt|pairs|decide|choose|preview|correct|draft> <입력.json> [출력.json]');
  process.exit(1);
}
Object.defineProperty(globalThis, 'localStorage', { value: undefined, configurable: true });
const entry = fileURLToPath(new URL('./tone-cli.ts', import.meta.url));
const { module: mod } = await runnerImport(entry, { configFile: false, envDir: false });
const out = JSON.stringify(await mod.runTone(cmd, JSON.parse(await readFile(inFile, 'utf8'))), null, 2);
if (outFile) await writeFile(outFile, `${out}\n`, 'utf8');
else console.log(out);
