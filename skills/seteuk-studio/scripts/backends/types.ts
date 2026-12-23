/**
 * 로컬 CLI 백엔드(claude, codex, antigravity, gemini) 공통 타입·오류·프로세스 실행기·JSON 추출기.
 * API 키는 일절 받거나 전달하지 않으며, 구독 로그인된 로컬 CLI만 실행한다.
 * 오류 메시지에는 학생 응답·프롬프트·stdout/stderr 원문을 절대 포함하지 않는다.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { recordAiTrace, type AiTraceMeta } from './trace';

export { recordAiTrace, isAiTraceEnabled, setAiTraceConfig, resetAiTraceConfig, traceFilePath, defaultTraceDir, redactTraceText, type AiTraceEntry, type AiTraceMeta, type AiTraceConfig } from './trace';

export type BackendName = 'claude' | 'codex' | 'antigravity' | 'gemini';
export type BackendPreference = BackendName | 'auto';
export type EffortLevel = 'low' | 'medium' | 'high';

export const BACKEND_NAMES: readonly BackendName[] = ['claude', 'codex', 'antigravity', 'gemini'];

/** 일반 AI 요청 기본 시간 제한(5분). 긴 초안·전수조사 호출을 수용하되 무한 대기는 막음. */
export const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;
/** 도구 설치·로그인 여부 확인 시간 제한(30초). 느린 컴퓨터에서 처음 열 때를 「설치되지 않음」으로 잘못 보지 않게 넉넉히 둔다. */
export const DETECT_TIMEOUT_MS = 30 * 1000;
/** stdout/stderr 수집 상한(64MB). */
export const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

export interface RunParams {
  model?: string;
  system: string;
  user: string;
  schema?: Record<string, unknown>;
  effort?: EffortLevel;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** 기록 장치용: 호출한 앱 구분 */
  app?: 'seteuk' | 'homeroom' | 'cli';
  /** 기록 장치용: 작업 이름(draft, plan, write, tonePairs 등) */
  task?: string;
  /** 기록 장치용: 실행기가 넘기는 검사/분량/사유 메타 */
  traceMeta?: AiTraceMeta;
}

export interface BackendStatus {
  name: BackendName;
  installed: boolean;
  loggedIn: boolean;
  authDeferred?: boolean;
  available: boolean;
  version?: string;
  reason?: string;
  /** 로그인은 되어 있지만 앱이 쓰는 방식이 아닐 때 화면에 보일 안내(없으면 기본 로그인 안내) */
  loginHint?: string;
}

export interface BackendAdapter {
  readonly name: BackendName;
  run(params: RunParams): Promise<string>;
  detect(): Promise<BackendStatus>;
  /** detect가 모델을 불러 오래 걸리는 도구에서, 설치·로그인만 빠르게 본 상태 */
  peek?(): Promise<BackendStatus>;
  mapModel(appModel?: string): string | undefined;
  /** 서버를 끌 때 미처 지우지 못한 대화를 한 번 더 지운다. 모두 비웠으면 true */
  cleanup?(): Promise<boolean>;
}

export type BackendErrorCode =
  | 'not_installed'
  | 'not_logged_in'
  | 'timeout'
  | 'aborted'
  | 'exec_failed'
  | 'guard_failed'
  | 'cleanup_failed'
  | 'usage_limit'
  | 'invalid_output';

export interface BackendErrorOptions {
  /** 다시 부르면 안 되는 실패. 화면 서버가 앱이 다시 시도하지 않는 응답으로 바꾸고 문구를 그대로 보이므로 고정 문장만 쓴다. */
  noRetry?: boolean;
  /** 도구의 대화 목록에 이번 글이 남았을 수 있음 */
  leftover?: boolean;
  /** 이번 요청(학생 한 명)만 건너뛰고 다른 학생 요청은 계속한다. 문구는 고정 문장으로 그대로 보인다 */
  skip?: boolean;
  /** CLI 종료 코드(있을 때만) */
  exitCode?: number | null;
}

export class BackendError extends Error {
  readonly name = 'BackendError';
  readonly backend: BackendName;
  readonly code: BackendErrorCode;
  readonly noRetry: boolean;
  readonly leftover: boolean;
  readonly skip: boolean;
  readonly exitCode: number | null;

  constructor(backend: BackendName, code: BackendErrorCode, message: string, opts: BackendErrorOptions = {}) {
    super(message);
    this.backend = backend;
    this.code = code;
    this.noRetry = opts.noRetry === true;
    this.leftover = opts.leftover === true;
    this.skip = opts.skip === true;
    this.exitCode = opts.exitCode ?? null;
  }
}

export interface FailureInfo {
  code: string;
  message: string;
  /** true이면 같은 묶음의 다른 학생 요청도 멈춘다 */
  stop: boolean;
  exitCode: number | null;
}

/** 두 앱 공통 실패 문구·갈래 분류(종합의견 aiFailure 기준). 529로 뭉개지 않고 갈래를 그대로 보인다. */
export function failureInfo(e: unknown): FailureInfo {
  const x = e as { name?: unknown; code?: unknown; noRetry?: unknown; skip?: unknown; message?: unknown; exitCode?: unknown } | null;
  const isBe = e instanceof BackendError || (typeof x === 'object' && x !== null && x.name === 'BackendError');
  if (!isBe) {
    return { code: 'unknown', message: 'AI가 답하지 않았습니다. 잠시 뒤 다시 만들어 주세요.', stop: false, exitCode: null };
  }
  const code = typeof x?.code === 'string' ? x.code : 'exec_failed';
  const exitCode = typeof x?.exitCode === 'number' ? x.exitCode : null;
  // 이 학생만 건너뛰는 실패: 고정 문구를 그대로 보이되 다른 학생은 계속 부른다
  if (x?.skip === true && typeof x.message === 'string' && x.message) {
    return { code, message: x.message, stop: false, exitCode };
  }
  if (x?.noRetry === true && typeof x.message === 'string' && x.message) {
    return { code, message: x.message, stop: true, exitCode };
  }
  if (code === 'not_logged_in') {
    return { code, message: 'AI 로그인이 풀렸습니다. 설정에서 다시 로그인해 주세요.', stop: true, exitCode };
  }
  if (code === 'not_installed') {
    return { code, message: 'AI 프로그램을 찾지 못했습니다. 설정에서 다시 확인해 주세요.', stop: true, exitCode };
  }
  if (code === 'timeout') {
    return { code, message: 'AI가 정한 시간 안에 답하지 않았습니다. 다시 만들어 주세요.', stop: false, exitCode };
  }
  if (code === 'aborted') {
    return { code, message: 'AI 요청이 취소되었습니다. 다시 만들어 주세요.', stop: false, exitCode };
  }
  if (code === 'invalid_output') {
    return { code, message: 'AI의 답을 읽지 못했습니다. 다시 만들어 주세요.', stop: false, exitCode };
  }
  return { code, message: 'AI가 답을 내지 못했습니다. 잠시 뒤 다시 만들어 주세요.', stop: false, exitCode };
}

export interface ExecRequest {
  command: string;
  args: string[];
  cwd: string;
  stdin?: string;
  timeoutMs: number;
  signal?: AbortSignal;
  env?: NodeJS.ProcessEnv;
  /** 출력이 올 때마다(끄는 중에 온 것까지) 호출한다. true를 돌려주면 프로세스를 바로 종료한다. */
  onStdout?: (text: string) => boolean | void;
  /** 출력이 없어도 검사하는 쪽이 끌 수 있는 신호. 끄면 결과의 halted가 true */
  haltSignal?: AbortSignal;
  /** 뒷정리 명령(대화 지우기). 서버를 끄는 중에도 실행한다. */
  cleanup?: boolean;
}

export interface ExecResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
  aborted: boolean;
  notFound: boolean;
  /** onStdout이 true를 돌려주거나 haltSignal이 켜져 종료했는지 */
  halted?: boolean;
  /** 프로그램을 띄우기 전에 취소되어 아무것도 실행하지 않았는지 */
  notStarted?: boolean;
}

export type ExecRunner = (req: ExecRequest) => Promise<ExecResult>;

/** API 키 환경변수를 제거해 구독 로그인(OAuth)만 쓰도록 보장한다. */
const STRIPPED_API_KEY_VARS = [
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'OPENAI_API_KEY',
  'GEMINI_API_KEY',
  'GOOGLE_API_KEY',
] as const;

export function safeCliEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base };
  for (const key of STRIPPED_API_KEY_VARS) {
    for (const name of Object.keys(env)) {
      if (name === key || (process.platform === 'win32' && name.toUpperCase() === key)) delete env[name];
    }
  }
  return env;
}

/** 격리된 빈 임시 폴더를 만들고 작업 후 예외와 무관하게 정리한다. */
export async function withTempWorkdir<T>(prefix: string, fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.add(dir);
  try {
    return await fn(dir);
  } finally {
    // 방금 끝난 프로그램이 폴더를 잠깐 더 붙잡고 있을 수 있어 몇 번 다시 지운다.
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    tempDirs.delete(dir);
  }
}

export interface SafeWorkdirResult<T> {
  hasValue: boolean;
  value?: T;
  error?: unknown;
  /** 아직 지우지 못한 임시 폴더 경로(다 지웠으면 undefined) */
  remainingDir?: string;
  /** 첫 삭제 시도 오류 메시지(없으면 undefined) */
  cleanupError?: string;
  /** 임시 폴더 삭제를 다시 시도한다. 지워졌으면 true */
  removeDir: () => boolean;
}

/**
 * 격리된 임시 폴더에서 fn을 실행하고, 폴더 삭제가 실패해도 fn의 반환값을 버리지 않고 돌려준다.
 * 백그라운드 업데이터가 잠시 작업 폴더를 붙잡고 있어도 호출자가 기다렸다가 다시 지울 수 있게 한다.
 */
export async function withTempWorkdirSafe<T>(
  prefix: string,
  fn: (dir: string) => Promise<T>,
  tryRemoveDir?: (remove: () => boolean) => boolean,
): Promise<SafeWorkdirResult<T>> {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.add(dir);
  let hasValue = false;
  let value: T | undefined;
  let error: unknown;
  try {
    value = await fn(dir);
    hasValue = true;
  } catch (err) {
    error = err;
  }
  const removeDir = (): boolean => {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
      tempDirs.delete(dir);
      return true;
    } catch {
      return false;
    }
  };
  let cleanupError: string | undefined;
  if (tryRemoveDir) {
    try {
      if (!tryRemoveDir(removeDir)) cleanupError = 'EBUSY: temp dir locked';
    } catch (err) {
      cleanupError = err instanceof Error ? err.message : String(err);
    }
  } else {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      tempDirs.delete(dir);
    } catch (err) {
      cleanupError = err instanceof Error ? err.message : String(err);
    }
  }
  return {
    hasValue,
    ...(hasValue ? { value } : { error }),
    ...(cleanupError !== undefined ? { remainingDir: dir, cleanupError } : {}),
    removeDir,
  };
}

/* ───── 서버 끄기(모든 연결 공통) ───── */

/** 켜지면 뒷정리 명령을 뺀 모든 실행을 끊고, 새 실행을 시작하지 않는다. */
const stopAll = new AbortController();
let refuseAll = false;
const leftoverAdapters = new Set<BackendAdapter>();
const cleanupAdapters = new Set<BackendAdapter>();
const pending = new Set<Promise<unknown>>();
const forceKills = new Set<() => void>();
const tempDirs = new Set<string>();

/* ───── 단일 동시 실행 창구(세특·종합의견 공통) ───── */

let maxConcurrency = 3;
let activeSlots = 0;
const slotWaiters: Array<() => void> = [];

export function setBackendConcurrency(limit: number): void {
  if (Number.isInteger(limit) && limit >= 1 && limit <= 16) maxConcurrency = limit;
}

export function getBackendConcurrency(): number {
  return maxConcurrency;
}

/** 프로세스 전체에서 동시에 실행되는 백엔드 CLI 호출 수를 maxConcurrency 이하로 제한한다. */
export async function withBackendSlot<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  while (activeSlots >= maxConcurrency) {
    if (signal?.aborted) throw new BackendError('claude', 'aborted', '요청이 취소되었습니다.');
    await new Promise<void>((resolve, reject) => {
      const wake = () => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      };
      const onAbort = () => {
        const i = slotWaiters.indexOf(wake);
        if (i >= 0) slotWaiters.splice(i, 1);
        reject(new BackendError('claude', 'aborted', '요청이 취소되었습니다.'));
      };
      slotWaiters.push(wake);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }
  activeSlots += 1;
  try {
    return await fn();
  } finally {
    activeSlots -= 1;
    slotWaiters.shift()?.();
  }
}

/** 끄기가 요청의 뒷정리(임시 폴더·대화 지우기)까지 기다릴 수 있게 run·detect를 세어 둔다. */
export function trackBackend(adapter: BackendAdapter): BackendAdapter {
  if (adapter.cleanup) cleanupAdapters.add(adapter);
  const track = <T>(fn: () => Promise<T>): Promise<T> => {
    if (stopAll.signal.aborted) return Promise.reject(new BackendError(adapter.name, 'aborted', '서버를 끄는 중입니다.', { noRetry: true }));
    const job = fn();
    pending.add(job);
    job.then(
      () => pending.delete(job),
      (err: unknown) => {
        if (err instanceof BackendError && err.leftover) leftoverAdapters.add(adapter);
        pending.delete(job);
      },
    );
    return job;
  };
  const runTracked = (params: RunParams): Promise<string> =>
    track(async () => {
      const t0 = Date.now();
      const mapped = adapter.mapModel(params.model) ?? 'default';
      try {
        const output = await withBackendSlot(() => adapter.run(params), params.signal);
        recordAiTrace({
          app: params.app ?? 'cli',
          task: params.task ?? 'unknown',
          backend: adapter.name,
          model: mapped,
          ms: Date.now() - t0,
          ok: true,
          exitCode: 0,
          errorCode: null,
          system: params.system,
          user: params.user,
          output,
          meta: { chars: output.length, ...params.traceMeta },
        });
        return output;
      } catch (err) {
        const info = failureInfo(err);
        recordAiTrace({
          app: params.app ?? 'cli',
          task: params.task ?? 'unknown',
          backend: adapter.name,
          model: mapped,
          ms: Date.now() - t0,
          ok: false,
          exitCode: info.exitCode,
          errorCode: info.code,
          errorMessage: info.message,
          system: params.system,
          user: params.user,
          meta: params.traceMeta,
        });
        throw err;
      }
    });
  return {
    name: adapter.name,
    mapModel: (m) => adapter.mapModel(m),
    run: runTracked,
    detect: () => track(() => adapter.detect()),
    ...(adapter.peek ? { peek: () => track(() => adapter.peek!()) } : {}),
    ...(adapter.cleanup ? { cleanup: () => adapter.cleanup!() } : {}),
  };
}

/** ms만큼 쉰다. 요청이 취소되거나 서버를 끄기 시작하면 바로 깨어나 false를 돌려준다. */
export function pauseUnlessStopped(ms: number, signal?: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    const signals = [stopAll.signal, ...(signal ? [signal] : [])];
    const end = (ok: boolean) => {
      clearTimeout(timer);
      for (const s of signals) s.removeEventListener('abort', stop);
      resolve(ok);
    };
    const stop = () => end(false);
    const timer = setTimeout(() => end(true), Math.max(0, ms));
    if (signals.some((s) => s.aborted)) return stop();
    for (const s of signals) s.addEventListener('abort', stop, { once: true });
  });
}

export interface ShutdownResult {
  /** 상한 시간 안에 뒷정리까지 끝났는지 */
  done: boolean;
  /** 안티그래비티 대화 목록에 글이 남았을 수 있는지 */
  leftover: boolean;
}

let shuttingDown: Promise<ShutdownResult> | null = null;

/** 진행 중인 요청을 모두 끊고 뒷정리가 끝나기를 limitMs까지만 기다린다. 넘기면 남은 프로그램을 강제로 끝낸다. */
export function shutdownBackends(limitMs: number): Promise<ShutdownResult> {
  shuttingDown ??= (async () => {
    stopAll.abort();
    const settle = async (): Promise<true> => {
      while (pending.size) await Promise.allSettled([...pending]);
      await Promise.allSettled(
        [...cleanupAdapters].map(async (a) => {
          try {
            if (await a.cleanup!()) leftoverAdapters.delete(a);
            else leftoverAdapters.add(a);
          } catch {
            leftoverAdapters.add(a);
          }
        }),
      );
      return true;
    };
    let timer: NodeJS.Timeout | undefined;
    const limit = new Promise<false>((r) => { timer = setTimeout(() => r(false), limitMs); });
    const done = await Promise.race([settle(), limit]);
    clearTimeout(timer);
    refuseAll = true;
    for (const kill of [...forceKills]) kill();
    for (const dir of [...tempDirs]) {
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
      } catch {
        // 끄는 중이라 더 할 수 있는 일이 없다.
      }
    }
    return { done, leftover: leftoverAdapters.size > 0 };
  })();
  return shuttingDown;
}

const windowsTaskkill = (): string =>
  join(process.env.SystemRoot || process.env.windir || 'C:\\Windows', 'System32', 'taskkill.exe');

/** Windows npm의 .cmd는 실행하지 않고 같은 설치 폴더의 bin을 Node로 직접 연다. */
export function windowsCli(command: string, args: string[], env: NodeJS.ProcessEnv) {
  const pkg = command === 'codex' ? '@openai/codex' : command === 'gemini' ? '@google/gemini-cli' : null;
  if (pkg) {
    const path = Object.entries(env).find(([k]) => k.toLowerCase() === 'path')?.[1] ?? '';
    for (const part of path.split(';')) {
      const dir = part.trim().replace(/^"|"$/g, '');
      if (!isAbsolute(dir)) continue;
      const exe = join(dir, command + '.exe');
      if (existsSync(exe)) return { command: exe, args };
      if (!existsSync(join(dir, command + '.cmd'))) continue;
      const root = join(dir, 'node_modules', pkg);
      try {
        const { bin } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
        const entry = typeof bin === 'string' ? bin : bin?.[command];
        if (typeof entry !== 'string' || !/\.[cm]?js$/i.test(entry)) continue;
        const file = resolve(root, entry);
        if (!relative(root, file).startsWith('..') && !isAbsolute(relative(root, file)) && existsSync(file)) {
          return { command: process.execPath, args: [file, ...args] };
        }
      } catch {
        // npm이 아닌 실행 파일 또는 불완전한 설치는 건너뛴다.
      }
    }
  }
  // npm으로 설치한 claude는 PATH에 .cmd만 있고 진짜 프로그램은 패키지 안에 있다. PATH에 claude.exe가 있으면 그것을 쓴다.
  if (command === 'claude') {
    const dirs = (Object.entries(env).find(([k]) => k.toLowerCase() === 'path')?.[1] ?? '')
      .split(';').map((p) => p.trim().replace(/^"|"$/g, '')).filter((p) => isAbsolute(p));
    if (!dirs.some((d) => existsSync(join(d, 'claude.exe')))) {
      const exe = dirs.map((d) => join(d, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')).find((f) => existsSync(f));
      if (exe) return { command: exe, args };
    }
  }
  // agy도 PATH에 agy.exe가 있으면 .cmd를 거치지 않고 직접 실행한다.
  if (command === 'agy') {
    const dirs = (Object.entries(env).find(([k]) => k.toLowerCase() === 'path')?.[1] ?? '')
      .split(';').map((p) => p.trim().replace(/^"|"$/g, '')).filter((p) => isAbsolute(p));
    const exe = dirs.map((d) => join(d, 'agy.exe')).find((f) => existsSync(f));
    if (exe) return { command: exe, args };
  }
  return { command, args };
}

/** 기본 CLI 실행기: 타임아웃·AbortSignal·서버 끄기·출력 상한을 처리하고 stdin을 즉시 닫는다. */
export const defaultExecRunner: ExecRunner = (req) =>
  new Promise((resolve) => {
    const stopSignal = req.cleanup ? undefined : stopAll.signal;
    if (req.signal?.aborted || stopSignal?.aborted || refuseAll) {
      resolve({
        stdout: '',
        stderr: '',
        exitCode: null,
        signal: null,
        timedOut: false,
        aborted: true,
        notFound: false,
        notStarted: true,
      });
      return;
    }

    const env = req.env ?? safeCliEnv();
    const cli = process.platform === 'win32' ? windowsCli(req.command, req.args, env) : req;
    const child = spawn(cli.command, cli.args, {
      windowsHide: true,
      cwd: req.cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      // 윈도우가 아니면 자기 묶음으로 띄워, 끝낼 때 하위 프로그램까지 한꺼번에 끝낸다.
      detached: process.platform !== 'win32',
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let overflowed = false;
    let timedOut = false;
    let aborted = false;
    let notFound = false;
    let halted = false;
    let settled = false;
    const decoder = new StringDecoder('utf8');

    let stopping = false;
    const killChild = () => {
      if (stopping || settled) return;
      stopping = true;
      if (process.platform === 'win32' && child.pid) {
        if (child.exitCode !== null) return;
        // Node의 kill은 Windows에서 부모만 종료한다. 부모가 살아 있을 때 트리 전체를 종료한다.
        const killer = spawn(windowsTaskkill(),
          ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', env: safeCliEnv() });
        const fallback = () => { if (!settled && child.exitCode === null) child.kill(); };
        killer.once('error', fallback);
        killer.once('exit', (code) => { if (code !== 0) fallback(); });
        return;
      }
      killGroup('SIGTERM');
      const hardKill = setTimeout(() => killGroup('SIGKILL'), 2000);
      hardKill.unref();
    };
    const killGroup = (sig: NodeJS.Signals) => {
      try {
        if (child.pid) process.kill(-child.pid, sig);
      } catch {
        // 이미 종료된 프로세스
      }
    };
    /** 끄기 상한을 넘겼을 때: 기다리지 않고 하위 프로그램까지 바로 끝낸다. */
    const forceKill = () => {
      if (!child.pid || settled) return;
      if (process.platform === 'win32') {
        const res = spawnSync(windowsTaskkill(), ['/PID', String(child.pid), '/T', '/F'],
          { windowsHide: true, stdio: 'ignore', env: safeCliEnv(), timeout: 2000 });
        if (res.status !== 0) child.kill();
      } else {
        killGroup('SIGKILL');
      }
    };
    forceKills.add(forceKill);

    const timer = setTimeout(() => {
      timedOut = true;
      killChild();
    }, Math.max(1, req.timeoutMs));
    timer.unref();

    const onAbort = () => {
      aborted = true;
      killChild();
    };
    req.signal?.addEventListener('abort', onAbort, { once: true });
    stopSignal?.addEventListener('abort', onAbort, { once: true });
    const onHalt = () => {
      if (settled) return;
      halted = true;
      killChild();
    };
    req.haltSignal?.addEventListener('abort', onHalt, { once: true });

    const finish = (exitCode: number | null, signal: NodeJS.Signals | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      forceKills.delete(forceKill);
      req.signal?.removeEventListener('abort', onAbort);
      stopSignal?.removeEventListener('abort', onAbort);
      req.haltSignal?.removeEventListener('abort', onHalt);
      resolve({
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
        exitCode: overflowed ? null : exitCode,
        signal,
        timedOut,
        aborted,
        notFound,
        halted,
      });
    };

    child.stdout?.on('data', (chunk: Buffer) => {
      // 검사는 상한을 넘기거나 끄는 중에 온 출력까지 한다(열린 도구를 놓치지 않기 위해).
      if (req.onStdout) {
        let stop: boolean | void = false;
        try {
          stop = req.onStdout(decoder.write(chunk));
        } catch {
          stop = true;
        }
        if (stop === true) onHalt();
      }
      stdoutBytes += chunk.length;
      if (stdoutBytes > MAX_OUTPUT_BYTES) {
        overflowed = true;
        killChild();
        return;
      }
      stdoutChunks.push(chunk);
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      stderrBytes += chunk.length;
      if (stderrBytes > MAX_OUTPUT_BYTES) {
        overflowed = true;
        killChild();
        return;
      }
      stderrChunks.push(chunk);
    });

    child.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') notFound = true;
      finish(null, null);
    });

    child.on('close', (code, signal) => {
      finish(code, signal);
    });

    child.stdin?.on('error', () => {
      // 프로세스가 stdin을 읽기 전에 종료된 경우 EPIPE 무시
    });
    child.stdin?.end(req.stdin ?? '');
  });

/**
 * 실행 실패 결과를 안전한 BackendError로 변환한다.
 * 학생 글이 섞일 수 있는 stdout/stderr 원문은 오류 메시지에 절대 넣지 않는다.
 */
export function checkExecResult(backend: BackendName, res: ExecResult): void {
  if (res.notFound) {
    throw new BackendError(backend, 'not_installed', `${backend} CLI가 설치되어 있지 않습니다.`);
  }
  if (res.aborted) {
    throw new BackendError(backend, 'aborted', `${backend} 요청이 취소되었습니다.`);
  }
  if (res.timedOut) {
    throw new BackendError(backend, 'timeout', `${backend} 응답 시간이 초과되었습니다.`);
  }
  if (res.exitCode !== 0) {
    const stopped = subscriptionStop(backend, res.stderr);
    if (stopped) throw stopped;
    const combined = `${res.stderr}\n${res.stdout}`;
    if (isAuthFailureText(combined)) {
      throw new BackendError(backend, 'not_logged_in', `${backend} 로그인이 필요합니다.`, { exitCode: res.exitCode });
    }
    throw new BackendError(backend, 'exec_failed', `${backend} 실행이 실패했습니다.`, { exitCode: res.exitCode });
  }
}

/* ───── 사용 한도(세 AI 공통) ───── */

/**
 * 사용 한도에 걸렸다는 도구 진단 글. claude(오류 봉투의 result), codex·antigravity(stderr)에 같이 쓴다.
 * 학생 글이 섞일 수 있는 곳에는 쓰지 않는다(codex는 stderr에서 보낸 글을 뺀 뒤 검사).
 * 「context limit」처럼 한도가 아닌 길이 초과 문구는 잡지 않도록 limit 앞 낱말을 정해 둔다.
 */
export const USAGE_LIMIT_TEXT = new RegExp(
  [
    String.raw`individual quota reached`,
    String.raw`usage limit`,
    String.raw`(?:you(?:'ve| have) hit|reached|hit) (?:your |the )?(?:usage |rate |weekly |daily |session |monthly |hourly |\d+-hour )?limit\b`,
    String.raw`(?:usage|rate|weekly|daily|session|monthly|hourly|\d+-hour|plan) limit (?:reached|exceeded|hit)`,
    String.raw`out of (?:extra )?usage`,
    String.raw`exceeded your (?:current )?quota`,
    String.raw`quota (?:exceeded|exhausted|reached|will reset|resets?)`,
    String.raw`exhausted your (?:capacity|quota)`,
    String.raw`resource[_ ]exhausted`,
    String.raw`rate[ _-]?limit`,
    String.raw`too many requests`,
    String.raw`(?:status|code|http|error)\W{0,3}429\b`,
    String.raw`\b429\b\W{0,3}(?:too many|rate|quota|resource)`,
    String.raw`try again at\b`,
    String.raw`(?:사용|이용|요청)\s*(?:량\s*)?한도`,
    String.raw`사용량을\s*(?:모두|다)\s*(?:사용|썼)`,
    String.raw`요청(?:이|을)?\s*너무\s*많`,
  ].join('|'),
  'i',
);

/** 한도에 걸렸는데 풀리는 시각을 모를 때 */
export const USAGE_LIMIT_MESSAGE = '이 AI는 지금 사용 한도에 걸려 쓸 수 없습니다. 다른 AI로 바꿔 주세요.';

/** 한도 안내 문구. 풀리는 시각을 알면 「○시 ○분(○일)까지」를 넣는다(이 컴퓨터 시각 기준, 분 단위로 올림) */
export function usageLimitMessage(reset: Date | null): string {
  if (!reset) return USAGE_LIMIT_MESSAGE;
  const d = new Date(Math.ceil(reset.getTime() / 60_000) * 60_000);
  const time = `${d.getHours()}시${d.getMinutes() ? ` ${d.getMinutes()}분` : ''}(${d.getDate()}일)`;
  return `이 AI는 ${time}까지 쓸 수 없습니다. 다른 AI로 바꿔 주세요.`;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DURATION_UNIT = String.raw`(?:days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)(?![a-z])`;
const UNIT_MS: Record<string, number> = { d: 86_400_000, h: 3_600_000, m: 60_000, s: 1_000 };
/** 한도가 풀리는 시각을 말하는 앞말 */
const RESET_KEY = String.raw`(?:resets?|reset (?:at|on)|try again|retry|available again|until)`;

/** 「2h31m53s」「3 hours 5 minutes」「41.2s」를 ms로. 읽지 못하면 null */
function durationMs(text: string): number | null {
  let total = 0;
  let seen = false;
  for (const m of text.matchAll(new RegExp(String.raw`(\d+(?:\.\d+)?)\s*(${DURATION_UNIT})`, 'gi'))) {
    const unit = m[2]!.toLowerCase();
    const key = unit.startsWith('d') ? 'd' : unit.startsWith('h') ? 'h' : unit.startsWith('m') ? 'm' : 's';
    total += Number(m[1]) * UNIT_MS[key]!;
    seen = true;
  }
  return seen ? total : null;
}

/** 「5:46 PM」「5pm」「17:46」「오후 5시 46분」에서 시·분. 없으면 null */
function clockOf(text: string): { h: number; m: number } | null {
  const ampm = /\b(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s?m\b\.?/i.exec(text);
  if (ampm) {
    const h = Number(ampm[1]) % 12 + (ampm[3]!.toLowerCase() === 'p' ? 12 : 0);
    return { h, m: Number(ampm[2] ?? 0) };
  }
  const ko = /(오전|오후)?\s*(\d{1,2})\s*(?::\s*(\d{2})|시(?:\s*(\d{1,2})\s*분)?)/.exec(text);
  if (ko) {
    const raw = Number(ko[2]);
    const h = ko[1] === '오후' ? (raw % 12) + 12 : ko[1] === '오전' ? raw % 12 : raw;
    return { h, m: Number(ko[3] ?? ko[4] ?? 0) };
  }
  return null;
}

/**
 * 한도 문구에서 다시 쓸 수 있는 시각을 뽑는다(모르면 null). 학생 글은 넣지 않는다.
 * 읽는 꼴: Claude 옛 꼴 「usage limit reached|유닉스 초」, ISO 시각, 「resets in 2h31m」「retry in 41s」「2시간 3분 뒤」,
 * 「try again at Dec 24th, 2026 5:46 PM」「resets 5pm」「resets Mon 9am」「12월 24일 오후 5시까지」.
 * 지금보다 앞서거나 14일 넘게 뒤면 잘못 읽은 것으로 보고 null.
 */
export function parseLimitReset(text: string, now: Date = new Date()): Date | null {
  const t = text.replace(/\s+/g, ' ');
  const sane = (d: Date | null): Date | null =>
    d && !Number.isNaN(d.getTime()) && d.getTime() > now.getTime() - 60_000 && d.getTime() < now.getTime() + 14 * 86_400_000 ? d : null;

  const epoch = /limit reached\|(\d{10})\b/i.exec(t);
  if (epoch) return sane(new Date(Number(epoch[1]) * 1000));

  const iso = new RegExp(RESET_KEY + String.raw`\D{0,20}(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)`, 'i').exec(t);
  if (iso) return sane(new Date(iso[1]!.replace(' ', 'T')));

  const rel = new RegExp(RESET_KEY + String.raw`(?: after| in)\s+((?:\d+(?:\.\d+)?\s*${DURATION_UNIT}[\s,]*(?:and\s*)?)+)`, 'i').exec(t);
  if (rel) {
    const ms = durationMs(rel[1]!);
    if (ms !== null) return sane(new Date(now.getTime() + ms));
  }
  const koRel = /((?:\d+\s*(?:일|시간|분|초)\s*)+)(?:후|뒤)/.exec(t);
  if (koRel) {
    let ms = 0;
    for (const m of koRel[1]!.matchAll(/(\d+)\s*(일|시간|분|초)/g)) {
      ms += Number(m[1]) * (m[2] === '일' ? 86_400_000 : m[2] === '시간' ? 3_600_000 : m[2] === '분' ? 60_000 : 1_000);
    }
    return sane(new Date(now.getTime() + ms));
  }

  // 시각을 말하는 부분: 영어는 앞말 뒤 50자, 한국어는 「까지·에·이후·부터」 앞 30자
  const en = new RegExp(RESET_KEY + String.raw`(?: at| on)?\s*([^\n(·∙|]{1,50})`, 'i').exec(t)?.[1];
  const ko = /([^\n(·∙|]{1,30}?)\s*(?:까지|이후|부터|에\s*다시)/.exec(t)?.[1];
  for (const part of [en, ko]) {
    if (!part) continue;
    const clock = clockOf(part);
    const md = new RegExp(String.raw`\b(${MONTHS.join('|')})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s*(\d{4}))?`, 'i').exec(part);
    const koMd = /(?:(\d{1,2})\s*월\s*)?(\d{1,2})\s*일/.exec(part);
    const wd = new RegExp(String.raw`\b(${WEEKDAYS.join('|')})(?:[a-z]*day)?\.?(?![a-z])`, 'i').exec(part);
    if (!clock && !md && !koMd) continue;
    const d = new Date(now.getTime());
    d.setSeconds(0, 0);
    d.setHours(clock?.h ?? 0, clock?.m ?? 0);
    if (md || koMd) {
      const month = md ? MONTHS.indexOf(md[1]!.toLowerCase()) : koMd![1] ? Number(koMd![1]) - 1 : now.getMonth();
      const day = Number(md ? md[2] : koMd![2]);
      d.setFullYear(md?.[3] ? Number(md[3]) : now.getFullYear(), month, day);
      if (!md?.[3] && d.getTime() < now.getTime() - 86_400_000) d.setFullYear(d.getFullYear() + 1);
    } else if (wd) {
      const ahead = (WEEKDAYS.indexOf(wd[1]!.toLowerCase().slice(0, 3)) - now.getDay() + 7) % 7;
      d.setDate(d.getDate() + ahead);
      if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 7);
    } else if (d.getTime() <= now.getTime()) {
      d.setDate(d.getDate() + 1);
    }
    return sane(d);
  }
  return null;
}

/** 도구 진단(stderr 또는 Claude의 명시적 오류 봉투)만 검사한다. 원문은 화면에 옮기지 않는다. */
export function subscriptionStop(backend: BackendName, stderr: string, now: Date = new Date()): BackendError | null {
  const account = backend === 'antigravity' && /verify your account|eligibility check failed/i.test(stderr);
  if (account) return new BackendError(backend, 'not_logged_in', '구글 계정 확인이 필요합니다. 안티그래비티에서 확인을 마친 뒤 다시 써 주세요. 지금까지 쓴 글은 저장되어 있습니다. 대화를 지우거나 서버를 다시 켤 필요는 없습니다.', { noRetry: true });
  if (!USAGE_LIMIT_TEXT.test(stderr)) return null;
  return new BackendError(backend, 'usage_limit', usageLimitMessage(parseLimitReset(stderr, now)), { noRetry: true });
}

/** stderr/stdout 내부 판별 전용(외부에 노출하지 않음). */
export function isAuthFailureText(text: string): boolean {
  return /\b(not logged in|unauthenticated|login required|please log in|auth login|sign in required|unauthorized|authentication cancelled|authentication required|please set an auth method)\b/i.test(
    text,
  );
}

/**
 * 모델이 돌려준 문자열에서 유효한 JSON 문자열을 꺼낸다.
 * 이미 유효한 JSON이면 그대로 돌려주고, 마크다운 코드 펜스(```json ... ```)가 감싸고 있으면 벗겨 낸다.
 */
export function extractJsonString(raw: string, backend: BackendName): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new BackendError(backend, 'invalid_output', `${backend} 응답이 비어 있습니다.`);
  }

  if (isValidJson(trimmed)) return trimmed;

  const fenceRe = /```(?:json)?\s*([\s\S]*?)```/gi;
  for (const match of trimmed.matchAll(fenceRe)) {
    const candidate = match[1]?.trim();
    if (candidate && isValidJson(candidate)) return candidate;
  }

  const objStart = trimmed.indexOf('{');
  const objEnd = trimmed.lastIndexOf('}');
  if (objStart >= 0 && objEnd > objStart) {
    const slice = trimmed.slice(objStart, objEnd + 1);
    if (isValidJson(slice)) return slice;
  }

  const arrStart = trimmed.indexOf('[');
  const arrEnd = trimmed.lastIndexOf(']');
  if (arrStart >= 0 && arrEnd > arrStart) {
    const slice = trimmed.slice(arrStart, arrEnd + 1);
    if (isValidJson(slice)) return slice;
  }

  throw new BackendError(backend, 'invalid_output', `${backend} 응답을 JSON으로 읽지 못했습니다.`);
}

function isValidJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** CLI 구조화 출력(Anthropic·OpenAI strict mode)이 거부하는 길이·개수 제약을 제거한 스키마 사본. */
const UNSUPPORTED_SCHEMA_KEYS = new Set([
  'minItems',
  'maxItems',
  'minLength',
  'maxLength',
  'minimum',
  'maximum',
  'multipleOf',
  'exclusiveMinimum',
  'exclusiveMaximum',
]);

export function normalizeStrictSchema(schema: Record<string, unknown>, enforceStrictObjects = false): Record<string, unknown> {
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk);
    if (node && typeof node === 'object') {
      const src = node as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(src)) {
        if (UNSUPPORTED_SCHEMA_KEYS.has(k)) continue;
        if (k === 'properties' && v && typeof v === 'object' && !Array.isArray(v)) {
          out[k] = Object.fromEntries(
            Object.entries(v as Record<string, unknown>).map(([pk, pv]) => [pk, walk(pv)]),
          );
        } else {
          out[k] = walk(v);
        }
      }
      if (enforceStrictObjects && (out.type === 'object' || out.properties)) {
        out.type = 'object';
        if (out.additionalProperties === undefined) {
          out.additionalProperties = false;
        }
        if (out.properties && typeof out.properties === 'object') {
          out.required = Object.keys(out.properties as Record<string, unknown>);
        }
      }
      return out;
    }
    return node;
  };
  return walk(schema) as Record<string, unknown>;
}

/** 버전 문자열의 첫 줄만 정리해 반환(민감 정보 미포함). */
export function cleanVersionLine(raw: string): string | undefined {
  const line = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  return line ? line.slice(0, 80) : undefined;
}
