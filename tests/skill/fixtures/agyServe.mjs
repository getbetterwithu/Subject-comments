// 시험용: run.mjs serve와 같은 끄기 순서로 화면 서버를 띄우되, agy만 가짜 프로그램으로 바꾼다(빌드는 작은 HTML).
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const scripts = join(root, 'skills/seteuk-studio/scripts');
const opts = { root, configFile: false, envDir: false };
const { module: m } = await runnerImport(join(scripts, 'serve.ts'), opts);
const { module: b } = await runnerImport(join(scripts, 'backends/index.ts'), opts);

const exec = (req) => b.defaultExecRunner({ ...req, command: process.execPath, args: [join(here, 'fakeCli.mjs'), ...req.args] });
const agy = b.trackBackend(b.createAntigravityBackend(exec, { brainDir: join(process.env.FAKE_DIR, 'brain') }));
let running;
const stop = m.installStop({ shutdown: (ms) => b.shutdownBackends(ms), current: () => running });
const boot = 'connect-src';
const html = `<html><meta content="'sha256-${createHash('sha256').update(boot).digest('base64')}'"><script>${boot}</script></html>`;
try {
  running = await m.serve(['--port', '0'], { build: async () => html, pick: () => b.pickBackend('antigravity', [agy]) });
  console.log(running.url);
} catch (e) {
  if (!stop.stopping) throw e;
}
