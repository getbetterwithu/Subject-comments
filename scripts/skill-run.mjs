// 사용법:
//   node scripts/skill-run.mjs --list
//   node scripts/skill-run.mjs build <task> [--input <file.json>] [--no-cacheable]
//   node scripts/skill-run.mjs validate <task> [--input <file.json>]
//   node scripts/skill-run.mjs check [--input <file.json>]
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const USAGE = [
  '사용법:',
  '  node scripts/skill-run.mjs --list',
  '  node scripts/skill-run.mjs build <task> [--input <file.json>] [--no-cacheable]',
  '  node scripts/skill-run.mjs validate <task> [--input <file.json>]',
  '  node scripts/skill-run.mjs check [--input <file.json>]',
].join('\n');

async function readJsonInput(filePath) {
  if (filePath) return JSON.parse(await readFile(filePath, 'utf8'));
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) throw new Error('JSON 입력이 비어 있습니다(--input <file.json> 또는 stdin으로 전달).');
  return JSON.parse(raw);
}

const argv = process.argv.slice(2);
if (!argv.length || argv.includes('--help') || argv.includes('-h')) {
  console.log(USAGE);
  process.exit(0);
}

Object.defineProperty(globalThis, 'localStorage', { value: undefined, configurable: true });
const entry = fileURLToPath(new URL('./skill-runner.ts', import.meta.url));
const { module: mod } = await runnerImport(entry, { configFile: false, envDir: false });

if (argv[0] === '--list') {
  console.log(JSON.stringify(mod.listSkillTasks(), null, 2));
  process.exit(0);
}

let inputFile;
let noCacheable = false;
const positional = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--input' || a === '-i') {
    inputFile = argv[++i];
    if (!inputFile) {
      console.error('--input 뒤에 파일 경로가 필요합니다.');
      process.exit(1);
    }
  } else if (a === '--no-cacheable') {
    noCacheable = true;
  } else {
    positional.push(a);
  }
}

const [cmd, taskName, ...extra] = positional;
try {
  if (cmd === 'build') {
    if (!taskName || extra.length) throw new Error('build에는 작업 이름 하나가 필요합니다.');
    const input = await readJsonInput(inputFile);
    const out = mod.runSkillBuild(taskName, input, { includeCacheable: !noCacheable });
    console.log(JSON.stringify(out, null, 2));
  } else if (cmd === 'validate') {
    if (!taskName || extra.length) throw new Error('validate에는 작업 이름 하나가 필요합니다.');
    const payload = await readJsonInput(inputFile);
    const out = mod.runSkillValidate(taskName, payload);
    console.log(JSON.stringify(out, null, 2));
  } else if (cmd === 'check') {
    if (taskName || extra.length) throw new Error('check에는 추가 위치 인자가 필요하지 않습니다.');
    const input = await readJsonInput(inputFile);
    const out = mod.runSkillCheck(input);
    console.log(JSON.stringify(out, null, 2));
  } else {
    console.error(`알 수 없는 명령: ${cmd}\n${USAGE}`);
    process.exit(1);
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
