/**
 * AI 호출 공통 기록 장치(켜고 끄기 가능, 이 컴퓨터 파일 ai-trace.jsonl).
 * - 기본 켬. 환경변수 SETEUK_TRACE=0 (또는 false/off)로 끈다.
 * - 테스트 환경(VITEST / NODE_ENV=test)에서는 SETEUK_TRACE_DIR 또는 setAiTraceConfig로 경로를 지정할 때만 기록한다.
 * - 지시문과 원문은 이미 명단 이름을 가린 글만 넘기고, 추가로 연락처·이메일·주민번호·API 키 모양을 한 번 더 가린다.
 */
import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export interface AiTraceMeta {
  /** 결과 글자 수 */
  chars?: number;
  /** 막힌 이유(원문 수정 필요·근거 부족 등의 구체 사유) */
  blockedReason?: string;
  /** 근거 부족 구체 사유 */
  insufficientReason?: string;
  /** 검사 결함 목록(학생 글 없는 코드·유형) */
  flaws?: readonly unknown[];
  /** 재시도 횟수 */
  retries?: number;
  /** 총 시도 횟수 */
  attempts?: number;
  /** 업무 상태(ok, weak, insufficient, fix-source, rejected 등) */
  status?: string;
  /** 268a: 직접 쓴 답 분량 판정(veryThin·medium·rich) */
  materialTier?: string;
  /** 268a: 단계 결과에서 분량 보호 등으로 막은 고침(글 없이 단계·사유·바이트만) */
  blocked?: readonly { stage: string; reason: string; beforeBytes: number; afterBytes: number }[];
  /** 268a: 이름 검사로 뺀 문장 수와 판정 종류별 개수(잡힌 말 자체는 남기지 않음) */
  nameGuard?: { dropped: number; kinds: Record<string, number>; regenerated?: boolean; outcome: string };
  /** 265e: 하한 회복(268b·268d) 결과(개수·바이트·고정 문구만) */
  recovery?: { attempted: boolean; addedCount: number; addedBytes: number; droppedCount: number; skippedReason?: string };
  /** 265d: 쓰기에 건넨 교사 체크 활동 수 */
  checkedActivities?: number;
  /** 280: 단계별 바뀐 문장 수와 종류(「verify:ungrounded」 → 개수). 글은 넣지 않음 */
  changes?: Record<string, number>;
}

export interface AiTraceEntry {
  at?: string;
  app?: 'seteuk' | 'homeroom' | 'cli';
  task?: string;
  backend: string;
  model: string;
  ms: number;
  ok: boolean;
  exitCode?: number | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  system?: string;
  user?: string;
  output?: string;
  meta?: AiTraceMeta;
}

export interface AiTraceConfig {
  enabled?: boolean;
  dir?: string;
}

const MAX_FIELD_CHARS = 60_000;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const TRACE_FILE = 'ai-trace.jsonl';

let override: AiTraceConfig = {};

export function setAiTraceConfig(cfg: AiTraceConfig): void {
  override = { ...cfg };
}

export function resetAiTraceConfig(): void {
  override = {};
}

function isOff(v: string | undefined): boolean {
  if (!v) return false;
  return /^(0|false|off|no)$/i.test(v.trim());
}

export function defaultTraceDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.SETEUK_TRACE_DIR?.trim()) return env.SETEUK_TRACE_DIR.trim();
  const base = process.platform === 'win32'
    ? env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')
    : join(homedir(), '.local', 'share');
  return join(base, 'SeteukStudio', 'logs');
}

export function traceFilePath(env: NodeJS.ProcessEnv = process.env): string {
  return join(override.dir ?? defaultTraceDir(env), TRACE_FILE);
}

export function isAiTraceEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (override.enabled !== undefined) return override.enabled;
  if (isOff(env.SETEUK_TRACE)) return false;
  const inTest = !!(env.VITEST || env.NODE_ENV === 'test');
  if (inTest && !env.SETEUK_TRACE_DIR?.trim() && !override.dir) return false;
  return true;
}

/** 학생 연락처·이메일·주민번호·API 키 모양을 한 번 더 가리고 길이를 자른다. */
export function redactTraceText(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  let s = raw
    .replace(/\b01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}\b/g, '[연락처]')
    .replace(/\b\d{6}[-\s]?[1-4]\d{6}\b/g, '[주민번호]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[이메일]')
    .replace(/\b(sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{20,})\b/g, '[키]');
  if (s.length > MAX_FIELD_CHARS) s = `${s.slice(0, MAX_FIELD_CHARS)}\n...(truncated ${s.length - MAX_FIELD_CHARS} chars)`;
  return s;
}

/** 한 건을 ai-trace.jsonl에 덧붙인다. 기록 실패는 호출 성공 여부에 영향을 주지 않는다. */
export function recordAiTrace(entry: AiTraceEntry, env: NodeJS.ProcessEnv = process.env): void {
  if (!isAiTraceEnabled(env)) return;
  try {
    const file = traceFilePath(env);
    mkdirSync(dirname(file), { recursive: true });
    try {
      if (statSync(file).size > MAX_FILE_BYTES) renameSync(file, `${file}.old`);
    } catch {
      // 첫 기록
    }
    const row = {
      at: entry.at ?? new Date().toISOString(),
      app: entry.app ?? 'cli',
      task: entry.task ?? 'unknown',
      backend: entry.backend,
      model: entry.model,
      ms: entry.ms,
      ok: entry.ok,
      exitCode: entry.exitCode ?? null,
      errorCode: entry.errorCode ?? null,
      ...(entry.errorMessage ? { errorMessage: redactTraceText(entry.errorMessage) } : {}),
      ...(entry.system !== undefined ? { system: redactTraceText(entry.system) } : {}),
      ...(entry.user !== undefined ? { user: redactTraceText(entry.user) } : {}),
      ...(entry.output !== undefined ? { output: redactTraceText(entry.output) } : {}),
      ...(entry.meta ? { meta: entry.meta } : {}),
    };
    appendFileSync(file, `${JSON.stringify(row)}\n`, 'utf8');
  } catch {
    // 기록하지 못해도 본 작업은 계속한다.
  }
}
