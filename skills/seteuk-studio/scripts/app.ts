/**
 * 설치한 「학생부 작업실」의 시작점(scripts/pack.mjs가 server.mjs 한 파일로 묶음). Node만 있으면 돈다.
 * 이미 켜져 있으면 그 화면만 다시 열고, 아니면 켠 뒤 평소 쓰는 브라우저로 연다.
 * 창에는 안내만 보이고 기록은 logs/studio.log에 남긴다(학생 글과 이름은 기록하지 않음).
 */
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AiChoice, BACKENDS, extendCliPath, fileStore, openInstallWindow, openLoginWindow, pickBackend, shutdownBackends } from './backends';
import { mountHomeroom, type HomeroomMount } from '../../../src/homeroom/mount';
import { busyMessage, installStop, serve } from './serve';

const APP = dirname(fileURLToPath(import.meta.url));
const VERSION_URL = 'https://getbetterwithu.github.io/Subject-comments/download/version.json';
const MAX_LOG = 1024 * 1024;

interface Args { open: boolean; port: number; home: string; versionUrl: string }

function parseArgs(argv: string[]): Args {
  const o: Args = { open: true, port: 4780, home: resolve(APP, '..'), versionUrl: VERSION_URL };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--no-open') o.open = false;
    else if (a === '--port' && /^\d{1,5}$/.test(argv[i + 1] ?? '') && Number(argv[i + 1]) <= 65535) o.port = Number(argv[++i]);
    else if (a === '--home' && argv[i + 1]) o.home = resolve(argv[++i]!);
    else if (a === '--version-url' && argv[i + 1]) o.versionUrl = argv[++i]!;
    else throw new Error(`알 수 없는 옵션: ${a}`);
  }
  return o;
}

const say = (text: string): void => console.log(text.split('\n').map((l) => `  ${l}`).join('\n'));

/** 이 번호에 이미 학생부 작업실이 켜져 있는지 */
async function studioAt(url: string): Promise<boolean> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(3000) });
    if (!r.ok) return false;
    const page = await r.text();
    // 앞 판(옛 이름 「세특 작업실」)이 켜져 있어도 같은 앱으로 알아봄
    return page.includes('<title>학생부 작업실</title>') || page.includes('<title>세특 작업실</title>');
  } catch {
    return false;
  }
}

function openBrowser(url: string): void {
  const [cmd, args] = process.platform === 'win32'
    ? [join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'rundll32.exe'), ['url.dll,FileProtocolHandler', url]]
    : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  const child = spawn(cmd as string, args as string[], { stdio: 'ignore', detached: true });
  child.once('error', () => say(`브라우저를 열지 못했습니다. 주소창에 ${url} 을 넣어 주세요.`));
  child.unref();
}

/** 새 판이 나왔는지 판 번호만 본다. 저절로 바꾸지 않고, 확인하지 못하면 조용히 넘어간다 */
async function newerVersion(url: string): Promise<string | null> {
  try {
    const mine = JSON.parse(readFileSync(join(APP, 'version.json'), 'utf8')) as { version: string; builtAt: string };
    const r = await fetch(url, { signal: AbortSignal.timeout(5000), cache: 'no-store' });
    const latest = (await r.json()) as { version?: unknown; builtAt?: unknown };
    return typeof latest.version === 'string' && /^[\w.-]{1,40}$/.test(latest.version) && typeof latest.builtAt === 'string'
      && latest.version !== mine.version && Date.parse(latest.builtAt) > Date.parse(mine.builtAt) ? latest.version : null;
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  process.title = '학생부 작업실';
  // 학교 보안 프로그램이 바꾼 인증서도 믿도록, 부르는 도구에도 넘긴다.
  process.env.NODE_USE_SYSTEM_CA = '1';
  const url = `http://127.0.0.1:${args.port}/`;
  const already = (): void => {
    say('학생부 작업실이 이미 켜져 있어 그 화면을 다시 엽니다.');
    if (args.open) openBrowser(url);
  };
  if (args.port && await studioAt(url)) return already();

  const logFile = join(args.home, 'logs', 'studio.log');
  const log = (line: string): void => {
    try {
      mkdirSync(dirname(logFile), { recursive: true });
      try {
        if (statSync(logFile).size > MAX_LOG) renameSync(logFile, `${logFile}.old`);
      } catch {
        // 첫 기록
      }
      appendFileSync(logFile, `${new Date().toISOString()} ${line}\n`);
    } catch {
      // 기록하지 못해도 작업은 이어 간다.
    }
  };

  extendCliPath();
  const ai = new AiChoice({
    adapters: BACKENDS,
    store: fileStore(join(args.home, 'settings', 'settings.json')),
    openLogin: (id) => openLoginWindow(id, join(APP, 'login-window.mjs')),
    // 설치본 안의 설치 프로그램을 「AI만」으로 띄움(공식 설치 → 로그인 창)
    openInstall: (id) => openInstallWindow(id, join(APP, process.platform === 'win32' ? 'setup.ps1' : 'setup.sh')),
    rescan: () => extendCliPath(),
    log,
  });
  // 종합의견 작성기(/api/hr/...)를 같은 서버에 붙임. 반 파일은 옛 자리 그대로. 열지 못해도 세특은 켬
  let hr: HomeroomMount | undefined;
  try {
    hr = mountHomeroom({ choice: ai, repo: APP, port: args.port, log });
  } catch {
    log('종합의견 작성기를 붙이지 못함(자료 폴더 설정 확인)');
  }
  let running: Awaited<ReturnType<typeof serve>> | undefined;
  installStop({
    shutdown: shutdownBackends,
    current: () => running,
    cleanup: () => hr?.close(),
    // 끄는 안내는 창에도 보인다.
    log: (line) => { say(line); log(line); },
  });
  try {
    running = await serve(['--port', String(args.port)], {
      build: async () => readFileSync(join(APP, 'index.html'), 'utf8'),
      pick: async (p) => (p === 'auto' ? null : pickBackend(p)),
      ai,
      log,
      extra: hr && ((req, res, path) => hr.handle(req, res, path)),
    });
  } catch (e) {
    if ((e as { name?: unknown } | null)?.name !== 'StudioError') throw e;
    // 아이콘을 잇달아 눌러 먼저 켜진 쪽이 있으면 그 화면을 연다.
    if (await studioAt(url)) return already();
    say(busyMessage(args.port, APP, process.platform));
    log(`켜지 못함: ${args.port}번 자리를 다른 프로그램이 씀`);
    process.exitCode = 1;
    return;
  }
  // 화면이 물을 때 바로 답하도록 어떤 AI를 쓸 수 있는지 미리 본다.
  void ai.status();
  say(`학생부 작업실이 켜져 있습니다.\n작업 중에는 이 창을 닫지 마세요.\n\n화면을 닫았다면 바탕화면의 「학생부 작업실」을 다시 누르세요.`);
  log(`켜짐: ${running.url} (Node ${process.versions.node})`);
  if (args.open) openBrowser(running.url);
  const latest = await newerVersion(args.versionUrl);
  if (latest) {
    say(`\n새 판이 있습니다(${latest}). 설치할 때 했던 것을 한 번 더 하면 바뀝니다.\n지금 하던 작업은 그대로 남습니다.`);
    log(`새 판 있음: ${latest}`);
  }
}

main().catch((e: unknown) => {
  // 오류 원문에는 학생 글이 섞일 수 있어 보이지 않는다.
  say(e instanceof Error && e.message.startsWith('알 수 없는 옵션') ? e.message : '학생부 작업실을 켜지 못했습니다. 설치를 한 번 더 해 주세요.');
  process.exitCode = 1;
});
