// 설치용 묶음 만들기: node scripts/pack.mjs
//   dist-pack/app/        받은 사람 컴퓨터에 그대로 놓이는 폴더(Node만 있으면 돎)
//   dist-pack/download/   공개 사이트의 download/에 올릴 것: 묶음 zip, sha256, version.json, 설치 파일, 설치 안내
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';
import { build } from 'vite';

const root = resolve(fileURLToPath(import.meta.url), '../..');
const out = join(root, 'dist-pack');
const app = join(out, 'app');
const download = join(out, 'download');
const scripts = join(root, 'skills/seteuk-studio/scripts');
const setup = join(root, 'setup');

/* ───── 판 번호: 커밋 시각(한국 시각)과 커밋 번호 ───── */
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
const commit = git('rev-parse', '--short=7', 'HEAD');
const dirty = git('status', '--porcelain') !== '';
const builtAt = dirty ? new Date() : new Date(git('show', '-s', '--format=%cI', 'HEAD'));
const kst = new Date(builtAt.getTime() + 9 * 3600_000).toISOString();
const version = `${kst.slice(0, 10).replace(/-/g, '.')}-${kst.slice(11, 16).replace(':', '')}-${commit}${dirty ? '-dev' : ''}`;

rmSync(out, { recursive: true, force: true });
mkdirSync(app, { recursive: true });
mkdirSync(download, { recursive: true });

/* ───── 화면 ───── */
const tmp = mkdtempSync(join(tmpdir(), 'seteuk-pack-'));
try {
  await build({ root, logLevel: 'warn', build: { outDir: tmp, emptyOutDir: true } });
  copyFileSync(join(tmp, 'index.html'), join(app, 'index.html'));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

/* ───── 서버(쓰는 묶음까지 한 파일) ───── */
await build({
  root,
  configFile: false,
  envDir: false,
  publicDir: false,
  logLevel: 'warn',
  ssr: { target: 'node', noExternal: true },
  build: {
    ssr: join(scripts, 'app.ts'),
    outDir: app,
    emptyOutDir: false,
    target: 'node22',
    minify: false,
    rollupOptions: {
      output: {
        format: 'es',
        entryFileNames: 'server.mjs',
        codeSplitting: false,
        // 앱 코드가 브라우저 저장소를 찾지 않게 함(run.mjs와 같음)
        banner: "for (const name of ['localStorage', 'sessionStorage']) Object.defineProperty(globalThis, name, { value: undefined });",
      },
    },
  },
});
const left = [...readFileSync(join(app, 'server.mjs'), 'utf8').matchAll(/^import\s[^'"]*['"]([^'"]+)['"]/gm)].map((m) => m[1]).filter((m) => !m.startsWith('node:'));
const { builtinModules } = await import('node:module');
const outside = left.filter((m) => !builtinModules.includes(m));
if (outside.length) throw new Error(`서버 묶음에 밖에서 받아야 하는 것이 남음: ${outside.join(', ')}`);

/* ───── 나머지 파일 ───── */
const text = (f) => readFileSync(f, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
/** 윈도우 파워셸 5.1은 BOM이 없으면 한글을 잘못 읽는다 */
const ps1 = '\uFEFF' + text(join(setup, 'setup.ps1')).replace(/\n/g, '\r\n');
const guide = text(join(root, '설치.md'));
copyFileSync(join(scripts, 'login-window.mjs'), join(app, 'login-window.mjs'));
copyFileSync(join(setup, 'studio.ico'), join(app, 'studio.ico'));
// 알림 영역 아이콘(작은 크기만)
copyFileSync(join(setup, 'tray.ico'), join(app, 'tray.ico'));
// 바탕화면 아이콘이 wscript로 여는 시작 파일(서버를 창 없이 켜고 앱 창을 엶). 없는 판이면 설치가 예전처럼 start.cmd를 엶
// 바이트 그대로 옮김(wscript는 UTF-8을 읽지 못하므로, 글자 방식은 만든 쪽이 정한 대로 둠)
if (existsSync(join(setup, 'launch.vbs'))) copyFileSync(join(setup, 'launch.vbs'), join(app, 'launch.vbs'));
writeFileSync(join(app, 'start.cmd'), text(join(setup, 'start.cmd')).replace(/\n/g, '\r\n'));
writeFileSync(join(app, 'start.sh'), text(join(setup, 'start.sh')), { mode: 0o755 });
for (const dir of [app, download]) {
  writeFileSync(join(dir, 'setup.ps1'), ps1);
  writeFileSync(join(dir, 'setup.sh'), text(join(setup, 'setup.sh')), { mode: 0o755 });
}
writeFileSync(join(download, 'install.md'), guide);
// 선생님이 받아 두 번 누르는 설치 파일 하나(setup.ps1을 받아 실행)
writeFileSync(join(download, 'SeteukStudio-Setup.cmd'), text(join(setup, 'SeteukStudio-Setup.cmd')).replace(/\n/g, '\r\n'));
const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;
writeFileSync(join(app, 'licenses.txt'), ['@anthropic-ai/sdk', '@google/genai', 'qrcode-generator', 'xlsx'].map((name) => {
  const dir = join(root, 'node_modules', name);
  const file = readdirSync(dir).find((f) => /^licen[sc]e/i.test(f));
  if (file) return `===== ${name} =====\n${text(join(dir, file))}\n`;
  // 이용 허락 파일이 없는 것(qrcode-generator)은 코드 맨 앞의 저작권 표시를 옮김
  const info = JSON.parse(text(join(dir, 'package.json')));
  const head = /^(?:\/\/.*\r?\n)+/.exec(text(join(dir, info.main)))?.[0].replace(/^\/\/-*[ \t]?/gm, '').trim() ?? '';
  if (!/copyright/i.test(head)) throw new Error(`${name}의 저작권 표시를 찾지 못했습니다.`);
  return `===== ${name} =====\n${head}\n\n${info.license === 'MIT' ? MIT : info.license}\n`;
}).join('\n'));
const info = { app: 'seteuk-studio', version, builtAt: builtAt.toISOString(), node: '22.12.0' };
writeFileSync(join(app, 'version.json'), JSON.stringify(info, null, 1));

/* ───── zip(파일 이름은 모두 영문) ───── */
function zip(files) {
  const parts = [];
  const central = [];
  let at = 0;
  const d = new Date(builtAt.getTime() + 9 * 3600_000);
  const time = (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1);
  const date = ((d.getUTCFullYear() - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate();
  for (const [name, data, mode] of files) {
    const n = Buffer.from(name, 'ascii');
    const z = deflateRawSync(data, { level: 9 });
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(0, 2);
    common.writeUInt16LE(8, 4);
    common.writeUInt16LE(time, 6);
    common.writeUInt16LE(date, 8);
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(z.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(n.length, 22);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), common, n, z);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE((mode << 16) >>> 0, 6);
    tail.writeUInt32LE(at, 10);
    // 만든 쪽 3 = 유닉스(실행 권한을 남김)
    central.push(Buffer.from('PK\x01\x02\x14\x03', 'latin1'), common, tail, n);
    at += 30 + n.length + z.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1');
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}
const file = `seteuk-studio-${version}.zip`;
const data = zip(readdirSync(app).sort().map((n) => [n, readFileSync(join(app, n)), n.endsWith('.sh') ? 0o100755 : 0o100644]));
const sha256 = createHash('sha256').update(data).digest('hex');
writeFileSync(join(download, file), data);
writeFileSync(join(download, `${file}.sha256`), `${sha256}  ${file}\n`);
writeFileSync(join(download, 'version.json'), JSON.stringify({ ...info, file, sha256, size: data.length }, null, 1));
console.log(`${file}  ${(data.length / 1024 / 1024).toFixed(1)}MB  sha256 ${sha256}`);
