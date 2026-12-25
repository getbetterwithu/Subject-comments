/**
 * 설치한 「학생부 작업실」의 시작점(scripts/pack.mjs가 server.mjs 한 파일로 묶음). Node만 있으면 돈다.
 * - 검은 명령 창 없이 실행되며(setup/launch.vbs), 앱 창은 크롬·Edge의 「앱 창」(--app=)으로 연다.
 * - 예전 판은 기본 브라우저로 열었으므로 세특 저장(IndexedDB·localStorage)은 기본 브라우저에 있다. 그래서 처음 켤 때
 *   기본 브라우저가 크롬이나 Edge이면 그것을 쓰고, 둘 다 아니면 크롬 → Edge → 기본 브라우저 순으로 고른다.
 *   한 번 고른 것은 settings/settings.json(appBrowser)에 적어 두고 다음부터 같은 것을 써서 저장이 갈리지 않게 한다.
 * - 기존 브라우저 프로필에 저장된 선생님 작업을 그대로 지키기 위해 --incognito나 임시 --user-data-dir을 쓰지 않는다.
 * - 이미 켜져 있으면 기존 창을 앞으로 가져오고(없을 때만 한 창 새로 열기), 알림 영역 아이콘(열기/끄기)을 둔다.
 * - 기록은 logs/studio.log에 남긴다(학생 글과 이름은 기록하지 않음).
 */
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AiChoice, BACKENDS, extendCliPath, fileStore, openInstallWindow, openLoginWindow, pickBackend, shutdownBackends } from './backends';
import { mountHomeroom, type HomeroomMount } from '../../../src/homeroom/mount';
import { dataDir } from '../../../src/homeroom/server/store';
import { busyMessage, installStop, serve } from './serve';
import { focusAppWindow, resolveTrayIcon, startTray, type TrayHandle } from './tray';
import { createFarewell } from './farewell';
import { handleControl, probeStudio, readLocalVersion, replaceOldStudio } from './versionControl';
import { findDesktop, handleUninstall } from './uninstall';

const APP = dirname(fileURLToPath(import.meta.url));
const VERSION_URL = 'https://getbetterwithu.github.io/Subject-comments/download/version.json';
const MAX_LOG = 1024 * 1024;
/** 끄기 전 저장 답을 기다리는 상한 */
const SAVE_WAIT_MS = 3000;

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

export type AppBrowserKind = 'chrome' | 'edge' | 'default';

export interface AppBrowserSpec {
  kind: AppBrowserKind;
  command: string;
  args: string[];
  /** 로그에 남길 짧은 설명(개인정보·토큰 없음) */
  label: string;
}

/** 그 브라우저의 앱 창(--app=) 명령. 이 컴퓨터에 없으면 null */
function appWindowOf(
  kind: 'chrome' | 'edge',
  url: string,
  platform: NodeJS.Platform,
  exists: (p: string) => boolean,
  env: NodeJS.ProcessEnv,
): AppBrowserSpec | null {
  const spec = findAppBrowser(url, platform, (p) => exists(p) && (kind === 'chrome' ? /chrome(\.exe)?$/i.test(p) : /edge(\.exe)?$/i.test(p)), env);
  return spec.kind === kind ? spec : null;
}

/** 기본 브라우저 표시(ProgId)를 크롬·Edge·그 밖으로 나눔. ChromeHTML, MSEdgeHTM(뒤에 붙는 글자가 있을 수 있음) */
export function browserOfProgId(progId: string | null | undefined): 'chrome' | 'edge' | 'other' | null {
  if (!progId) return null;
  if (/^ChromeHTML/i.test(progId)) return 'chrome';
  if (/^MSEdgeHTM/i.test(progId)) return 'edge';
  return 'other';
}

/** 윈도우 기본 브라우저(http를 여는 것)의 ProgId. 읽지 못하면 null */
export function readDefaultBrowserProgId(): string | null {
  if (process.platform !== 'win32') return null;
  try {
    const r = spawnSync('reg.exe', ['query', 'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\http\\UserChoice', '/v', 'ProgId'], { encoding: 'utf8', windowsHide: true, timeout: 3000 });
    return /ProgId\s+REG_\w+\s+(\S+)/i.exec(r.stdout ?? '')?.[1] ?? null;
  } catch {
    return null;
  }
}

const isBrowserKind = (v: unknown): v is AppBrowserKind => v === 'chrome' || v === 'edge' || v === 'default';

/**
 * 앱 창을 열 브라우저를 고른다.
 * 1. 앞서 고른 것(saved)이 아직 있으면 그대로(저장이 갈리지 않게)
 * 2. 처음이면 기본 브라우저가 크롬·Edge인 경우 그것(예전 판의 저장이 거기 있음)
 * 3. 그 밖에는 크롬 → Edge → 기본 브라우저
 * fresh: 이번에 새로 고른 것이라 적어 둘 것인지
 */
export function chooseAppBrowser(
  url: string,
  saved: unknown,
  defaultProgId: string | null,
  platform: NodeJS.Platform = process.platform,
  exists: (p: string) => boolean = existsSync,
  env: NodeJS.ProcessEnv = process.env,
): { spec: AppBrowserSpec; fresh: boolean } {
  if (isBrowserKind(saved)) {
    const again = saved === 'default' ? findAppBrowser(url, platform, () => false, env) : appWindowOf(saved, url, platform, exists, env);
    if (again) return { spec: again, fresh: false };
  }
  const def = browserOfProgId(defaultProgId);
  const preferred = def === 'chrome' || def === 'edge' ? appWindowOf(def, url, platform, exists, env) : null;
  return { spec: preferred ?? findAppBrowser(url, platform, exists, env), fresh: true };
}

/** settings/settings.json의 한 칸을 읽고 쓴다(다른 칸은 그대로 둠, fileStore와 같은 방식) */
function settingsFile(home: string) {
  const file = join(home, 'settings', 'settings.json');
  const read = (): Record<string, unknown> => {
    try {
      const v = JSON.parse(readFileSync(file, 'utf8')) as unknown;
      return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  };
  return {
    get: (key: string): unknown => read()[key],
    set: (key: string, value: unknown): void => {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(`${file}.new`, JSON.stringify({ ...read(), [key]: value }, null, 1));
      renameSync(`${file}.new`, file);
    },
  };
}

/**
 * 크롬 앱 창(--app=) → Edge 앱 창(--app=) → 기본 브라우저 순으로 이 컴퓨터에 있는 것을 찾는다.
 * 기존 브라우저 프로필(localStorage·IndexedDB·구글 로그인)의 작업을 지키기 위해
 * --incognito나 임시 --user-data-dir을 절대 붙이지 않는다.
 */
export function findAppBrowser(
  url: string,
  platform: NodeJS.Platform = process.platform,
  exists: (p: string) => boolean = existsSync,
  env: NodeJS.ProcessEnv = process.env,
): AppBrowserSpec {
  if (platform === 'win32') {
    // 시험(다른 운영체제에서 돌 때)에서도 윈도우 경로로 잇도록 win32.join
    const wj = win32.join;
    const pf = env.PROGRAMFILES || env.ProgramFiles || 'C:\\Program Files';
    const pf86 = env['PROGRAMFILES(X86)'] || env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const local = env.LOCALAPPDATA || '';
    const chromeCandidates = [
      wj(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      wj(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      ...(local ? [wj(local, 'Google', 'Chrome', 'Application', 'chrome.exe')] : []),
    ];
    for (const exe of chromeCandidates) {
      if (exists(exe)) return { kind: 'chrome', command: exe, args: [`--app=${url}`], label: 'chrome (앱 창)' };
    }
    const edgeCandidates = [
      wj(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      wj(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      ...(local ? [wj(local, 'Microsoft', 'Edge', 'Application', 'msedge.exe')] : []),
    ];
    for (const exe of edgeCandidates) {
      if (exists(exe)) return { kind: 'edge', command: exe, args: [`--app=${url}`], label: 'edge (앱 창)' };
    }
    return {
      kind: 'default',
      command: wj(env.SystemRoot || 'C:\\Windows', 'System32', 'rundll32.exe'),
      args: ['url.dll,FileProtocolHandler', url],
      label: 'default (기본 브라우저)',
    };
  }
  if (platform === 'darwin') {
    const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    if (exists(chrome)) return { kind: 'chrome', command: chrome, args: [`--app=${url}`], label: 'chrome (앱 창)' };
    const edge = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';
    if (exists(edge)) return { kind: 'edge', command: edge, args: [`--app=${url}`], label: 'edge (앱 창)' };
    return { kind: 'default', command: 'open', args: [url], label: 'default (기본 브라우저)' };
  }
  return { kind: 'default', command: 'xdg-open', args: [url], label: 'default (기본 브라우저)' };
}

function defaultBrowserSpec(url: string): AppBrowserSpec {
  return findAppBrowser(url, process.platform, () => false, process.env);
}

/** 부모(서버)와 떼어 앱 창을 띄운다. 서버를 끌 때 이 창을 종료하지 않는다. */
function openBrowser(url: string, home: string, log?: (line: string) => void): AppBrowserSpec {
  const store = settingsFile(home);
  const { spec, fresh } = chooseAppBrowser(url, store.get('appBrowser'), readDefaultBrowserProgId());
  if (fresh) {
    try {
      store.set('appBrowser', spec.kind);
      log?.(`앱 창 브라우저 정함: ${spec.kind}`);
    } catch {
      log?.('앱 창 브라우저를 적어 두지 못함');
    }
  }
  log?.(`창 열기: ${spec.label}`);
  const child = spawn(spec.command, spec.args, { stdio: 'ignore', detached: true, windowsHide: true });
  child.once('error', () => {
    if (spec.kind !== 'default') {
      const fb = defaultBrowserSpec(url);
      log?.(`창 열기 실패(${spec.kind}) → ${fb.label}`);
      const fbChild = spawn(fb.command, fb.args, { stdio: 'ignore', detached: true, windowsHide: true });
      fbChild.once('error', () => say(`브라우저를 열지 못했습니다. 주소창에 ${url} 을 넣어 주세요.`));
      fbChild.unref();
      return;
    }
    say(`브라우저를 열지 못했습니다. 주소창에 ${url} 을 넣어 주세요.`);
  });
  child.unref();
  return spec;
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

function createLogger(home: string): (line: string) => void {
  const logFile = join(home, 'logs', 'studio.log');
  return (line: string): void => {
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
}

/** 종합의견 반 자료 폴더. 정할 수 없으면 undefined(그러면 지우기를 거절함) */
function homeroomData(): string | undefined {
  try {
    return dataDir(process.env, APP);
  } catch {
    return undefined;
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  process.title = '학생부 작업실';
  // 학교 보안 프로그램이 바꾼 인증서도 믿도록, 부르는 도구에도 넘긴다.
  process.env.NODE_USE_SYSTEM_CA = '1';
  const url = `http://127.0.0.1:${args.port}/`;
  const log = createLogger(args.home);

  const bringForwardOrOpen = async (): Promise<void> => {
    if (!args.open) return;
    const focused = await focusAppWindow();
    if (focused) {
      log('창 앞으로: 기존 창 재사용');
      return;
    }
    openBrowser(url, args.home, log);
  };

  const already = async (): Promise<void> => {
    say('학생부 작업실이 이미 켜져 있어 그 화면을 다시 엽니다.');
    await bringForwardOrOpen();
  };
  const myVersion = readLocalVersion(APP);
  const appServerPath = fileURLToPath(import.meta.url);
  if (args.port) {
    const outcome = await replaceOldStudio(url, args.port, appServerPath, myVersion, { log });
    if (outcome === 'same') return await already();
    if (outcome === 'busy') {
      say('진행 중인 AI 요청이 있어 실행 중인 창을 종료하지 않았습니다. 작업이 끝난 뒤 다시 열어 주세요.');
      await bringForwardOrOpen();
      return;
    }
    if (outcome === 'failed') {
      say('다른 판 학생부 작업실이 켜져 있어 자동으로 종료하지 못했습니다. 알림 영역 아이콘의 「종료」로 종료한 뒤 다시 눌러 주세요.');
      await bringForwardOrOpen();
      return;
    }
  }

  extendCliPath();
  // 「종료」 전에 열린 화면에 저장을 한 번 시킴(/api/bye)
  const farewell = createFarewell(undefined, () => stopWithSave());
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
  let tray: TrayHandle | undefined;
  const stopper = installStop({
    shutdown: shutdownBackends,
    current: () => running,
    cleanup: () => {
      tray?.stop();
      hr?.close();
    },
    // 끄는 안내는 창에도 보인다.
    log: (line) => { say(line); log(line); },
  });
  const stopWithSave = (): void => {
    // 열린 화면에 저장을 시키고 답을 잠깐 기다림. 답이 없어도 끄기는 이어 감
    void farewell.askSave(SAVE_WAIT_MS).then(
      (n) => log(`끄기 전 저장: 화면 ${n.asked}개에 요청, ${n.saved}개 답함`),
      () => log('끄기 전 저장 요청 실패'),
    ).finally(() => void stopper.requestStop('SIGTERM'));
  };
  try {
    running = await serve(['--port', String(args.port)], {
      build: async () => readFileSync(join(APP, 'index.html'), 'utf8'),
      pick: async (p) => (p === 'auto' ? null : pickBackend(p)),
      ai,
      log,
      extra: (req, res, path) =>
        handleControl(req, res, path, {
          version: myVersion,
          active: () => (running?.bridge.activeCount ?? 0) + (hr?.activeCount() ?? 0),
          stop: () => {
            log('새 판 교체를 위한 종료 요청');
            stopWithSave();
          },
        })
        // 설정의 「학생부 작업실 지우기」(설치본에서만 됨)
        || handleUninstall(req, res, path, {
          env: () => ({ platform: process.platform, localAppData: process.env.LOCALAPPDATA, appDir: APP, desktop: findDesktop(), dataDir: hr?.root ?? homeroomData() }),
          active: () => (running?.bridge.activeCount ?? 0) + (hr?.activeCount() ?? 0),
          stop: () => stopWithSave(),
          log,
        })
        || farewell.handle(req, res, path)
        || (hr ? hr.handle(req, res, path) : false),
    });
  } catch (e) {
    if ((e as { name?: unknown } | null)?.name !== 'StudioError') throw e;
    // 아이콘을 잇달아 눌러 먼저 켜진 쪽이 있으면 그 화면을 연다.
    if ((await probeStudio(url)).running) return await already();
    say(busyMessage(args.port, APP, process.platform));
    log(`켜지 못함: ${args.port}번 자리를 다른 프로그램이 씀`);
    process.exitCode = 1;
    return;
  }
  // 화면이 물을 때 바로 답하도록 어떤 AI를 쓸 수 있는지 미리 본다.
  void ai.status();
  say(`학생부 작업실이 켜져 있습니다.\n작업 중에는 알림 영역의 아이콘에서 종료하지 마세요.\n\n화면을 닫았다면 바탕화면의 「학생부 작업실」을 다시 누르세요.`);
  log(`켜짐: ${running.url} (Node ${process.versions.node})`);
  if (args.open) {
    openBrowser(running.url, args.home, log);
    tray = startTray({
      iconPath: resolveTrayIcon(APP),
      onOpen: () => void bringForwardOrOpen(),
      onQuit: () => {
        log('알림 영역 메뉴에서 끄기 요청');
        stopWithSave();
      },
      log,
    });
  }
  const latest = await newerVersion(args.versionUrl);
  if (latest) {
    say(`\n새 판이 있습니다(${latest}). 설치할 때 했던 것을 한 번 더 하면 바뀝니다.\n지금 하던 작업은 그대로 남습니다.`);
    log(`새 판 있음: ${latest}`);
  }
}

// 직접 실행될 때만 main() 호출(단위 시험에서 findAppBrowser 등을 불러올 때는 실행하지 않음)
const isDirectRun = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((e: unknown) => {
    // 오류 원문에는 학생 글이 섞일 수 있어 보이지 않는다.
    say(e instanceof Error && e.message.startsWith('알 수 없는 옵션') ? e.message : '학생부 작업실을 켜지 못했습니다. 설치를 한 번 더 해 주세요.');
    process.exitCode = 1;
  });
}
