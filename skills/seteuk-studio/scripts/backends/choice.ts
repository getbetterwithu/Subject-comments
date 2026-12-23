/**
 * 화면에서 AI 고르기: 도구마다 쓸 수 있는지 보고, 고른 것을 기억하고, 그 도구의 공식 로그인 창을 띄운다.
 * 로그인은 도구가 제 창에서 직접 받는다. 여기서는 계정 이름이나 토큰을 읽지도 적지도 않는다.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { safeCliEnv, windowsCli, type BackendAdapter, type BackendStatus } from './types';

export type AiId = 'codex' | 'claude' | 'antigravity';
export type AiState = 'ready' | 'login' | 'install' | 'checking';
/** fast(기본): 모든 단계를 가벼운 모델로 / careful: 쓰기 단계만 상위 모델로 */
export type ModelMode = 'fast' | 'careful';
export const isModelMode = (v: unknown): v is ModelMode => v === 'fast' || v === 'careful';
/** installing: 화면에서 누른 설치가 아직 도는 중(창 없이 설치함) */
export interface AiInfo { id: AiId; label: string; state: AiState; hint: string; installing?: boolean }
export interface AiStatus { local: boolean; chosen: AiId | null; list: AiInfo[]; modelMode?: ModelMode }

/** setup: 설치 프로그램(setup.ps1 -Ai · setup.sh)에 넘기는 이름 */
const TOOLS: Record<AiId, { label: string; command: string; login: string[]; ready: string; setup: 'gpt' | 'claude' | 'google' }> = {
  codex: { label: 'ChatGPT', command: 'codex', login: ['login'], ready: '바로 쓸 수 있습니다. ChatGPT 구독 계정으로 글을 씁니다.', setup: 'gpt' },
  claude: { label: 'Claude', command: 'claude', login: ['auth', 'login'], ready: '바로 쓸 수 있습니다. Claude 유료 요금제(Pro 이상) 계정이 필요합니다.', setup: 'claude' },
  antigravity: { label: 'Gemini(구글)', command: 'agy', login: ['login'], ready: '바로 쓸 수 있습니다. 고를 때 확인하느라 몇 분 걸릴 수 있고, 사용량이 빨리 줄어드는 편입니다.', setup: 'google' },
};
export const AI_IDS = Object.keys(TOOLS) as AiId[];
export const isAiId = (v: unknown): v is AiId => typeof v === 'string' && (AI_IDS as string[]).includes(v);

/** 화면에 그대로 보이는 고정 문장만 담는 오류 */
export class ChoiceError extends Error {
  readonly name = 'ChoiceError';
}

/** 고른 AI를 적어 두는 곳 */
export interface ChoiceStore {
  load(): AiId | null;
  save(id: AiId): void;
  loadModelMode?(): ModelMode | null;
  saveModelMode?(mode: ModelMode): void;
}

export function fileStore(file: string): ChoiceStore {
  const read = (): Record<string, unknown> => {
    try {
      const v = JSON.parse(readFileSync(file, 'utf8')) as unknown;
      return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  };
  return {
    load: () => {
      const { ai } = read();
      return isAiId(ai) ? ai : null;
    },
    save: (id) => {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(`${file}.new`, JSON.stringify({ ...read(), ai: id }, null, 1));
      renameSync(`${file}.new`, file);
    },
    loadModelMode: () => {
      const { modelMode } = read();
      return isModelMode(modelMode) ? modelMode : null;
    },
    saveModelMode: (mode) => {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(`${file}.new`, JSON.stringify({ ...read(), modelMode: mode }, null, 1));
      renameSync(`${file}.new`, file);
    },
  };
}

export interface ChoiceOptions {
  adapters: Record<AiId, BackendAdapter>;
  /** 없으면 켜져 있는 동안만 기억 */
  store?: ChoiceStore;
  /** 로그인 창을 여는 방법 */
  openLogin: (id: AiId) => Promise<void>;
  /** 설치(공식 설치 → 로그인 창)를 시작하는 방법. 없으면 화면에서 설치할 수 없음.
   *  finished가 있으면 창 없이 설치하는 것이고, 끝나면 잘 됐는지(true)를 알려 준다 */
  openInstall?: (id: AiId) => Promise<InstallJob | void>;
  /** 새로 볼 때마다 도구 자리를 다시 찾음 */
  rescan?: () => void;
  log?: (line: string) => void;
  /** 상태를 물었을 때 확인이 끝나기를 기다리는 시간. 넘으면 'checking'으로 답함 */
  waitMs?: number;
}

export interface InstallJob { finished: Promise<boolean> }

/** 다시 확인을 잇달아 눌러도 도구를 거듭 띄우지 않는 시간 */
const FRESH_MS = 1500;
const LOGIN_GAP_MS = 3000;

export class AiChoice {
  private adapter: BackendAdapter | null = null;
  private mode: ModelMode = 'fast';
  private seen = new Map<AiId, BackendStatus>();
  private checking = new Set<AiId>();
  private round: Promise<void> | null = null;
  private checkedAt = 0;
  private turn = 0;
  private loginAt = new Map<AiId, number>();
  /** 창 없이 설치하는 중인 것과, 마지막 설치가 안 된 것 */
  private installing = new Set<AiId>();
  private installFailed = new Set<AiId>();

  constructor(private o: ChoiceOptions) {
    const saved = o.store?.load();
    if (saved) this.adapter = o.adapters[saved];
    const savedMode = o.store?.loadModelMode?.();
    if (savedMode) this.mode = savedMode;
  }

  modelMode(): ModelMode {
    return this.mode;
  }

  async chooseModelMode(mode: ModelMode): Promise<AiStatus> {
    if (!isModelMode(mode)) throw new ChoiceError('고를 수 없는 모델 방식입니다.');
    this.mode = mode;
    this.o.log?.(`모델 방식 고름: ${mode}`);
    try {
      this.o.store?.saveModelMode?.(mode);
    } catch {
      this.o.log?.('고른 모델 방식을 적어 두지 못했습니다. 다음에 켤 때 다시 골라야 합니다.');
    }
    return this.status();
  }

  /** 다음 요청을 맡을 도구. 아직 고르지 않았으면 null */
  current(): BackendAdapter | null {
    return this.adapter;
  }

  get chosen(): AiId | null {
    const name = this.adapter?.name;
    return isAiId(name) ? name : null;
  }

  /** 켤 때 명령으로 정한 도구(기억해 두지는 않음) */
  preset(adapter: BackendAdapter): void {
    this.adapter = adapter;
  }

  private async look(id: AiId): Promise<void> {
    const a = this.o.adapters[id];
    try {
      this.seen.set(id, await (a.peek ?? a.detect)());
    } catch {
      this.seen.set(id, { name: a.name, installed: false, loggedIn: false, available: false });
    } finally {
      this.checking.delete(id);
    }
  }

  private check(refresh: boolean): Promise<void> {
    if (this.round) return this.round;
    if (this.checkedAt && (!refresh || Date.now() - this.checkedAt < FRESH_MS)) return Promise.resolve();
    for (const id of AI_IDS) this.checking.add(id);
    if (this.checkedAt) this.o.rescan?.();
    this.round = Promise.all(AI_IDS.map((id) => this.look(id))).then(() => {
      this.checkedAt = Date.now();
      this.round = null;
      // 고른 적이 없고 준비된 것이 하나뿐이면 그것으로 둠(기억해 두지는 않음)
      const ready = AI_IDS.filter((id) => this.stateOf(id) === 'ready');
      if (!this.adapter && ready.length === 1) this.adapter = this.o.adapters[ready[0]!];
    });
    return this.round;
  }

  private stateOf(id: AiId): AiState {
    const s = this.seen.get(id);
    if (this.checking.has(id) || !s) return 'checking';
    if (!s.installed) return 'install';
    return s.loggedIn ? 'ready' : 'login';
  }

  private info(id: AiId): AiInfo {
    const { label, ready } = TOOLS[id];
    const state = this.stateOf(id);
    const installing = state === 'install' && this.installing.has(id);
    const hint = installing
      ? INSTALLING_HINT
      : state === 'install' && this.installFailed.has(id)
        ? '설치하지 못했습니다. 인터넷이 되는지 보고 「설치하기」를 한 번 더 눌러 주세요.'
        : {
          ready,
          login: this.seen.get(id)?.loginHint ?? '로그인 창을 열어 선생님 계정으로 한 번 로그인하면 쓸 수 있습니다.',
          install: '이 컴퓨터에 아직 없습니다. 「설치하기」를 누르면 공식 설치 프로그램으로 설치하고 로그인 창을 띄웁니다.',
          checking: '쓸 수 있는지 확인하고 있습니다.',
        }[state];
    return installing ? { id, label, state, hint, installing } : { id, label, state, hint };
  }

  async status(refresh = false): Promise<AiStatus> {
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([this.check(refresh), new Promise<void>((r) => { timer = setTimeout(r, this.o.waitMs ?? 4000); })]);
    clearTimeout(timer);
    return { local: true, chosen: this.chosen, list: AI_IDS.map((id) => this.info(id)), modelMode: this.mode };
  }

  /** 바로 쓸 수 있는지 새로 확인한 뒤에만 바꾼다. 이미 받은 요청은 앞 도구가 끝낸다 */
  async choose(id: AiId): Promise<AiStatus> {
    const turn = ++this.turn;
    const { label } = TOOLS[id];
    const adapter = this.o.adapters[id];
    this.o.rescan?.();
    let s: BackendStatus;
    try {
      s = await adapter.detect();
    } catch {
      throw new ChoiceError(`${label} 연결을 확인하지 못했습니다. 잠시 뒤 다시 골라 주세요.`);
    }
    this.seen.set(id, s);
    if (!s.installed) throw new ChoiceError(`${label} 프로그램이 이 컴퓨터에 없습니다. 먼저 설치해 주세요.`);
    if (!s.loggedIn) throw new ChoiceError(s.loginHint ?? `${label} 로그인이 필요합니다. 로그인한 뒤 다시 골라 주세요.`);
    if (!s.available) throw new ChoiceError(s.reason ?? `지금은 ${label} 연결을 쓸 수 없습니다.`);
    // 확인하는 사이 다른 것을 골랐으면 나중에 고른 것을 따름
    if (turn === this.turn) {
      this.adapter = adapter;
      this.o.log?.(`AI 고름: ${id}`);
      try {
        this.o.store?.save(id);
      } catch {
        this.o.log?.('고른 AI를 적어 두지 못했습니다. 다음에 켤 때 다시 골라야 합니다.');
      }
    }
    return this.status();
  }

  async login(id: AiId): Promise<void> {
    const { label } = TOOLS[id];
    // 두 번 눌러도 창은 하나만
    if (Date.now() - (this.loginAt.get(id) ?? 0) < LOGIN_GAP_MS) return;
    this.loginAt.set(id, Date.now());
    try {
      if (this.seen.get(id)?.installed === false) await this.check(true);
      if (this.seen.get(id)?.installed === false) throw new ChoiceError(`${label} 프로그램이 이 컴퓨터에 없습니다. 먼저 설치해 주세요.`);
      await this.o.openLogin(id);
      this.o.log?.(`로그인 창 열기: ${id}`);
    } catch (e) {
      this.loginAt.delete(id);
      throw e instanceof ChoiceError ? e : new ChoiceError('로그인 창을 열지 못했습니다. 잠시 뒤 다시 눌러 주세요.');
    }
  }

  private installAt = new Map<AiId, number>();

  /** 설치를 시작한다. 설치가 끝나면 설치 프로그램이 로그인 창까지 띄운다.
   *  창 없이 설치하면 도는 동안 상태에 installing을 싣고, 끝나면 다음 상태 조회 때 도구를 새로 확인한다 */
  async install(id: AiId): Promise<void> {
    if (!this.o.openInstall) throw new ChoiceError('이 화면에서는 설치할 수 없습니다. 설치 파일을 한 번 더 눌러 AI를 골라 주세요.');
    if (this.installing.has(id)) return;
    if (Date.now() - (this.installAt.get(id) ?? 0) < INSTALL_GAP_MS) return;
    this.installAt.set(id, Date.now());
    try {
      const job = await this.o.openInstall(id);
      this.o.log?.(`설치 시작: ${id}`);
      this.installFailed.delete(id);
      if (job) {
        this.installing.add(id);
        void job.finished.catch(() => false).then((ok) => {
          this.installing.delete(id);
          this.installAt.delete(id);
          if (!ok) this.installFailed.add(id);
          this.o.log?.(`설치 끝: ${id} ${ok ? '됨' : '안 됨'}`);
          // 다음 상태 조회 때 도구를 새로 찾음
          this.checkedAt = 0;
          this.o.rescan?.();
        });
      }
    } catch {
      this.installAt.delete(id);
      throw new ChoiceError('설치 창을 열지 못했습니다. 잠시 뒤 다시 눌러 주세요.');
    }
  }
}

/** 설치 창을 잇달아 눌러도 하나만 */
const INSTALL_GAP_MS = 20_000;
export const INSTALLING_HINT = '설치하고 있습니다. 창 없이 설치하므로 몇 분 걸릴 수 있습니다. 로그인 창이 뜨면 선생님 계정으로 로그인하고 「허용」을 눌러 주세요.';

/* ───── 설치 창 ───── */

/** 설치 프로그램을 「AI만」으로 띄우는 명령. 공식 설치 프로그램을 부르고 로그인 창을 띄운다.
 *  윈도우는 검은 창 없이 숨겨 돌리고(hidden), 맥은 터미널 창에서 돌린다 */
export function installWindowCommand(id: AiId, setupScript: string, env: NodeJS.ProcessEnv = safeCliEnv(), platform = process.platform) {
  const { setup } = TOOLS[id];
  if (platform === 'win32') {
    const ps = `${env.SystemRoot || 'C:\\Windows'}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`;
    return {
      command: ps,
      args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', setupScript, '-Ai', setup, '-AiOnly'],
      env,
      hidden: true,
    };
  }
  if (platform === 'darwin') {
    const line = `bash ${shQuote(setupScript)} ${setup} ai-only`;
    return {
      command: 'osascript',
      args: ['-e', 'on run argv', '-e', 'tell application "Terminal"', '-e', 'activate', '-e', 'do script (item 1 of argv)', '-e', 'end tell', '-e', 'end run', line],
      env,
    };
  }
  throw new ChoiceError('이 컴퓨터에서는 화면에서 설치할 수 없습니다.');
}

/** 윈도우: 숨긴 설치를 시작하고, 끝나면 finished로 잘 됐는지 알려 줌. 맥: 터미널 창을 띄우고 끝 */
export function openInstallWindow(id: AiId, setupScript: string): Promise<InstallJob | void> {
  const c = installWindowCommand(id, setupScript);
  if ('hidden' in c) {
    return new Promise((ok, no) => {
      const child = spawn(c.command, c.args, { env: c.env, stdio: 'ignore', windowsHide: true });
      const finished = new Promise<boolean>((done) => {
        child.once('exit', (code) => done(code === 0));
        child.once('error', () => done(false));
      });
      child.once('error', no);
      child.once('spawn', () => ok({ finished }));
    });
  }
  return new Promise((ok, no) => {
    const child = spawn(c.command, c.args, { env: c.env, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true });
    child.once('error', no);
    child.once('exit', (code) => (code === 0 ? ok() : no(new Error('install window'))));
  });
}

/* ───── 로그인 창 ───── */

const shQuote = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`;

/** 새 창에서 script(login-window.mjs)를 띄우는 명령. 도구의 로그인은 그 창이 직접 받는다 */
export function loginWindowCommand(id: AiId, script: string, env: NodeJS.ProcessEnv = safeCliEnv(), platform = process.platform) {
  const { command, login, label } = TOOLS[id];
  if (platform === 'win32') {
    const cli = windowsCli(command, login, env);
    const job = Buffer.from(JSON.stringify({ label, command: cli.command, args: cli.args })).toString('base64');
    // 경로에 셸 글자가 있어도 다시 풀리지 않도록 환경변수로 넘긴다. 첫 따옴표는 창 제목이다.
    return {
      command: env.ComSpec || 'cmd.exe',
      args: ['/d', '/s', '/c', '"start "학생부 작업실 로그인" "%SETEUK_NODE%" "%SETEUK_LOGIN%""'],
      env: { ...env, SETEUK_NODE: process.execPath, SETEUK_LOGIN: script, SETEUK_LOGIN_JOB: job } as NodeJS.ProcessEnv,
    };
  }
  if (platform === 'darwin') {
    const job = Buffer.from(JSON.stringify({ label, command, args: login })).toString('base64');
    const line = `PATH=${shQuote(env.PATH ?? '')} SETEUK_LOGIN_JOB=${job} ${shQuote(process.execPath)} ${shQuote(script)}`;
    return {
      command: 'osascript',
      args: ['-e', 'on run argv', '-e', 'tell application "Terminal"', '-e', 'activate', '-e', 'do script (item 1 of argv)', '-e', 'end tell', '-e', 'end run', line],
      env,
    };
  }
  throw new ChoiceError(`터미널에서 「${command} ${login.join(' ')}」로 로그인해 주세요.`);
}

export function openLoginWindow(id: AiId, script: string): Promise<void> {
  const c = loginWindowCommand(id, script);
  return new Promise((ok, no) => {
    const child = spawn(c.command, c.args, { env: c.env, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true });
    child.once('error', no);
    child.once('exit', (code) => (code === 0 ? ok() : no(new Error('login window'))));
  });
}
