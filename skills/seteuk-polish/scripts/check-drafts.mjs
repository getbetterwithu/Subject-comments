// check-drafts.ts를 레포에 이미 있는 vite로 불러 실행한다(따로 설치할 것 없음).
// 레포 뿌리에서: node skills/seteuk-polish/scripts/check-drafts.mjs <입력.json> [--out 결과.json]
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const server = await createServer({
  root,
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
});
try {
  const mod = await server.ssrLoadModule(resolve(here, 'check-drafts.ts'));
  mod.main(process.argv.slice(2));
} finally {
  await server.close();
}
