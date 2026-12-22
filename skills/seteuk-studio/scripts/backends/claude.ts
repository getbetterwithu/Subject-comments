/**
 * Claude Code CLI(`claude -p`) 어댑터.
 * 구독 로그인(claude.ai OAuth)만 사용하며 API 키 환경변수는 차단한다.
 */
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BackendError,
  DEFAULT_TIMEOUT_MS,
  DETECT_TIMEOUT_MS,
  checkExecResult,
  subscriptionStop,
  cleanVersionLine,
  defaultExecRunner,
  extractJsonString,
  isAuthFailureText,
  normalizeStrictSchema,
  safeCliEnv,
  withTempWorkdir,
  type BackendAdapter,
  type BackendStatus,
  type ExecRunner,
  type RunParams,
} from './types';

const CLAUDE_WRITE_MODEL = 'claude-opus-5-5';
const CLAUDE_LIGHT_MODEL = 'claude-sonnet-5-5';
const SYSTEM_FILE = 'system.txt';
const CLAUDE_ALIASES = new Set(['opus', 'sonnet', 'haiku']);

/** 앱 모델 이름을 Claude CLI 모델 이름으로 매핑한다(모르면 undefined → 도구 기본). */
export function mapClaudeModel(appModel?: string): string | undefined {
  const raw = appModel?.trim();
  if (!raw) return undefined;
  const lower = raw.toLowerCase();
  if (lower.startsWith('claude-')) return raw;
  if (CLAUDE_ALIASES.has(lower)) return lower;
  if (lower === 'write') return CLAUDE_WRITE_MODEL;
  if (lower === 'light') return CLAUDE_LIGHT_MODEL;
  if (/^gemini-.*pro/i.test(raw)) return CLAUDE_WRITE_MODEL;
  if (/^gemini-.*flash/i.test(raw)) return CLAUDE_LIGHT_MODEL;
  return undefined;
}

interface ClaudeEnvelope {
  is_error?: boolean;
  result?: unknown;
  structured_output?: unknown;
}

export function createClaudeBackend(exec: ExecRunner = defaultExecRunner): BackendAdapter {
  const run = async (params: RunParams): Promise<string> => {
    const mapped = mapClaudeModel(params.model);
    const args: string[] = ['-p'];
    if (mapped) args.push('--model', mapped);
    args.push(
      // 지시문이 길어(종합의견 작성지침 등) 명령 길이 한도에 걸리지 않게 파일로 넘김
      '--system-prompt-file',
      SYSTEM_FILE,
      '--tools',
      '',
      '--setting-sources',
      '',
      '--no-session-persistence',
      '--strict-mcp-config',
      '--disable-slash-commands',
    );
    if (params.effort) args.push('--effort', params.effort);
    args.push('--output-format', 'json');
    if (params.schema) {
      args.push('--json-schema', JSON.stringify(normalizeStrictSchema(params.schema, false)));
    }

    const res = await withTempWorkdir('seteuk-claude-', (cwd) => {
      writeFileSync(join(cwd, SYSTEM_FILE), params.system, 'utf8');
      return exec({
        command: 'claude',
        args,
        cwd,
        stdin: params.user,
        timeoutMs: params.timeoutMs ?? DEFAULT_TIMEOUT_MS,
        signal: params.signal,
        // 이 컴퓨터의 다른 작업 지침이 지시문에 섞이지 않게 함
        env: { ...safeCliEnv(), CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' },
      });
    });

    let envelope: ClaudeEnvelope;
    try {
      envelope = JSON.parse(res.stdout) as ClaudeEnvelope;
    } catch {
      checkExecResult('claude', res);
      throw new BackendError('claude', 'invalid_output', 'claude 출력 형식을 읽지 못했습니다.');
    }

    if (!res.notFound && !res.aborted && !res.timedOut && envelope?.is_error === true && typeof envelope.result === 'string') {
      const stopped = subscriptionStop('claude', envelope.result);
      if (stopped) throw stopped;
    }
    checkExecResult('claude', res);

    if (envelope?.is_error) {
      if (typeof envelope.result === 'string' && isAuthFailureText(envelope.result)) {
        throw new BackendError('claude', 'not_logged_in', 'claude 로그인이 필요합니다.');
      }
      throw new BackendError('claude', 'exec_failed', 'claude 요청이 실패했습니다.');
    }

    if (params.schema) {
      if (envelope.structured_output !== undefined) {
        return JSON.stringify(envelope.structured_output);
      }
      if (typeof envelope.result === 'string') {
        return extractJsonString(envelope.result, 'claude');
      }
      throw new BackendError('claude', 'invalid_output', 'claude 구조화 응답이 비어 있습니다.');
    }

    if (typeof envelope.result === 'string') {
      return extractJsonString(envelope.result, 'claude');
    }
    if (envelope.structured_output !== undefined) {
      return JSON.stringify(envelope.structured_output);
    }
    throw new BackendError('claude', 'invalid_output', 'claude 응답이 비어 있습니다.');
  };

  const detect = async (): Promise<BackendStatus> => {
    const verRes = await exec({
      command: 'claude',
      args: ['--version'],
      cwd: tmpdir(),
      timeoutMs: DETECT_TIMEOUT_MS,
      env: safeCliEnv(),
    });
    if (verRes.notFound || verRes.exitCode !== 0) {
      return {
        name: 'claude',
        installed: false,
        loggedIn: false,
        available: false,
        reason: '설치되지 않음',
      };
    }

    const version = cleanVersionLine(verRes.stdout || verRes.stderr);
    const authRes = await exec({
      command: 'claude',
      args: ['auth', 'status'],
      cwd: tmpdir(),
      timeoutMs: DETECT_TIMEOUT_MS,
      env: safeCliEnv(),
    });

    let loggedIn = false;
    if (!authRes.notFound && !authRes.timedOut && authRes.exitCode === 0) {
      try {
        const parsed = JSON.parse(authRes.stdout) as { loggedIn?: unknown };
        loggedIn = parsed.loggedIn === true;
      } catch {
        const combined = `${authRes.stdout}\n${authRes.stderr}`;
        loggedIn = /logged in/i.test(combined) && !/not logged in/i.test(combined);
      }
    }

    return loggedIn
      ? { name: 'claude', installed: true, loggedIn: true, available: true, version }
      : {
          name: 'claude',
          installed: true,
          loggedIn: false,
          available: false,
          version,
          reason: '로그인 필요 (claude auth login)',
        };
  };

  return {
    name: 'claude',
    run,
    detect,
    mapModel: mapClaudeModel,
  };
}

export const claudeBackend = createClaudeBackend();
export const run = claudeBackend.run;
export const detect = claudeBackend.detect;
export const mapModel = claudeBackend.mapModel;
