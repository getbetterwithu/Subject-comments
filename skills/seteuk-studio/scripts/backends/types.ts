/**
 * 로컬 CLI 백엔드(claude, codex, gemini) 공통 타입·오류·프로세스 실행기·JSON 추출기.
 * API 키는 일절 받거나 전달하지 않으며, 구독 로그인된 로컬 CLI만 실행한다.
 * 오류 메시지에는 학생 응답·프롬프트·stdout/stderr 원문을 절대 포함하지 않는다.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export type BackendName = 'claude' | 'codex' | 'gemini';
export type BackendPreference = BackendName | 'auto';
export type EffortLevel = 'low' | 'medium' | 'high';

export const BACKEND_NAMES: readonly BackendName[] = ['claude', 'codex', 'gemini'];

/** 일반 AI 요청 기본 시간 제한(5분). 긴 초안·전수조사 호출을 수용하되 무한 대기는 막음. */
export const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;
/** 도구 설치·로그인 여부 확인 시간 제한(10초). */
export const DETECT_TIMEOUT_MS = 10 * 1000;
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
}

export interface BackendStatus {
  name: BackendName;
  installed: boolean;
  loggedIn: boolean;
  available: boolean;
  version?: string;
  reason?: string;
}

export interface BackendAdapter {
  readonly name: BackendName;
  run(params: RunParams): Promise<string>;
  detect(): Promise<BackendStatus>;
  mapModel(appModel?: string): string | undefined;
}

export type BackendErrorCode =
  | 'not_installed'
  | 'not_logged_in'
  | 'timeout'
  | 'aborted'
  | 'exec_failed'
  | 'invalid_output';

export class BackendError extends Error {
  readonly name = 'BackendError';
  readonly backend: BackendName;
  readonly code: BackendErrorCode;

  constructor(backend: BackendName, code: BackendErrorCode, message: string) {
    super(message);
    this.backend = backend;
    this.code = code;
  }
}

export interface ExecRequest {
  command: string;
  args: string[];
  cwd: string;
  stdin?: string;
  timeoutMs: number;
  signal?: AbortSignal;
  env?: NodeJS.ProcessEnv;
}

export interface ExecResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
  aborted: boolean;
  notFound: boolean;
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
    delete env[key];
  }
  return env;
}

/** 격리된 빈 임시 폴더를 만들고 작업 후 예외와 무관하게 정리한다. */
export async function withTempWorkdir<T>(prefix: string, fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  try {
    return await fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** 기본 CLI 실행기: 타임아웃·AbortSignal·출력 상한을 처리하고 stdin을 즉시 닫는다. */
export const defaultExecRunner: ExecRunner = (req) =>
  new Promise((resolve) => {
    if (req.signal?.aborted) {
      resolve({
        stdout: '',
        stderr: '',
        exitCode: null,
        signal: null,
        timedOut: false,
        aborted: true,
        notFound: false,
      });
      return;
    }

    const child = spawn(req.command, req.args, {
      cwd: req.cwd,
      env: req.env ?? safeCliEnv(),
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let overflowed = false;
    let timedOut = false;
    let aborted = false;
    let notFound = false;
    let settled = false;

    const killChild = () => {
      try {
        child.kill('SIGTERM');
      } catch {
        // 이미 종료된 프로세스
      }
      const hardKill = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // 이미 종료된 프로세스
        }
      }, 2000);
      hardKill.unref();
    };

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

    const finish = (exitCode: number | null, signal: NodeJS.Signals | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      req.signal?.removeEventListener('abort', onAbort);
      resolve({
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
        exitCode: overflowed ? null : exitCode,
        signal,
        timedOut,
        aborted,
        notFound,
      });
    };

    child.stdout?.on('data', (chunk: Buffer) => {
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
    const combined = `${res.stderr}\n${res.stdout}`;
    if (isAuthFailureText(combined)) {
      throw new BackendError(backend, 'not_logged_in', `${backend} 로그인이 필요합니다.`);
    }
    throw new BackendError(backend, 'exec_failed', `${backend} 실행이 실패했습니다.`);
  }
}

/** stderr/stdout 내부 판별 전용(외부에 노출하지 않음). */
export function isAuthFailureText(text: string): boolean {
  return /\b(not logged in|unauthenticated|login required|please log in|auth login|sign in required|unauthorized)\b/i.test(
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
