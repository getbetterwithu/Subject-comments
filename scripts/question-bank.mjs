// 과목의 모든 단원에 「역량 × 단원」 문항을 만들어 src/curriculum/questions/<개정>-<과목>.json에 넣음.
//   node scripts/question-bank.mjs <과목> [--ai claude|codex|antigravity] [--revision 2022|2015] [--jobs 3] [--limit 묶음수] [--only 단원id,…] [--redo 문항id,…] [--plan]
// 묶음이 하나 끝날 때마다 저장하므로 끊겨도 같은 명령을 다시 치면 남은 것부터 이어짐.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

Object.defineProperty(globalThis, 'localStorage', { value: undefined, configurable: true });
const load = async (path) => (await runnerImport(fileURLToPath(new URL(path, import.meta.url)), { configFile: false, envDir: false })).module;
// 단원 자료가 아직 없는 브랜치에서도 --units로 돌려 볼 수 있음
const units = existsSync(new URL('../src/curriculum/index.ts', import.meta.url)) ? await load('../src/curriculum/index.ts') : { unitsOf: () => null };
const { main } = await load('./bank-runner.ts');
process.exit(await main(process.argv.slice(2), units.unitsOf));
