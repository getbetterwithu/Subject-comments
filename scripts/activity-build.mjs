// 활동 이름(scripts/activity-names)과 직접 쓴 문항(scripts/activity-drafts)을 합쳐 src/curriculum/activities/<개정>-<과목>.json을 씀.
//   node scripts/activity-build.mjs [과목 …] [--revision 2022|2015]
// 과목을 적지 않으면 문항 파일이나 이름 파일이 있는 과목을 모두 봄(앱 자료만 있고 둘 다 없는 과목은 경고). 걸린 문항이나 빠진 활동이 있는 과목은 쓰지 않고 0이 아닌 값으로 끝남.
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const { module } = await runnerImport(fileURLToPath(new URL('./activity-runner.ts', import.meta.url)), { configFile: false, envDir: false });
process.exit(module.main(process.argv.slice(2), process.cwd()));
