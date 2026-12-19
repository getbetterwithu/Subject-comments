// node scripts/export-skill-data.mjs [--check]
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const args = process.argv.slice(2);
const check = args.includes('--check');
const unknown = args.filter((a) => a !== '--check');
if (unknown.length) {
  console.error('사용법: node scripts/export-skill-data.mjs [--check]');
  process.exit(1);
}

Object.defineProperty(globalThis, 'localStorage', { value: undefined, configurable: true });
const entry = fileURLToPath(new URL('./skill-data.ts', import.meta.url));
const { module: { exportSkillData, REGEN_COMMAND } } = await runnerImport(entry, { configFile: false, envDir: false });
const res = await exportSkillData(process.cwd(), { check });

if (check) {
  if (!res.ok) {
    console.error(`스킬 생성물이 현재 코드와 다릅니다: ${res.diffs.join(', ')}`);
    console.error(`다시 생성하려면 실행: ${REGEN_COMMAND}`);
    process.exit(1);
  }
  console.log(`OK (${res.ruleCount} rules, ${res.taskCount} tasks)`);
} else {
  console.log(`생성 완료: ${res.dir} (${res.ruleCount} rules, ${res.taskCount} tasks)`);
}
