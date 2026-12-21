/**
 * Gemini CLI(`gemini`) 어댑터.
 * 구독 로그인(Google OAuth)만 사용하며 API 키 환경변수는 차단한다.
 */
import { tmpdir } from 'node:os';
import {
  BackendError,
  DEFAULT_TIMEOUT_MS,
  DETECT_TIMEOUT_MS,
  checkExecResult,
  cleanVersionLine,
  defaultExecRunner,
  extractJsonString,
  isAuthFailureText,
  safeCliEnv,
  withTempWorkdir,
  type BackendAdapter,
  type BackendStatus,
  type ExecRunner,
  type RunParams,
} from './types';

/** 앱 모델 이름을 Gemini CLI 모델 이름으로 매핑한다(모르면 undefined → 도구 기본). */
export function mapGeminiModel(appModel?: string): string | undefined {
  const raw = appModel?.trim();
  if (!raw) return undefined;
  if (/^gemini-/i.test(raw)) return raw;
  return undefined;
}

function buildGeminiPrompt(params: RunParams): string {
  const parts = [
    '<system_instructions>',
    params.system,
    '</system_instructions>',
    '',
    '<user_request>',
    params.user,
    '</user_request>',
  ];
  if (params.schema) {
    parts.push('', '<response_json_schema>', JSON.stringify(params.schema), '</response_json_schema>');
  }
  parts.push('', '설명이나 코드 펜스 없이 요청된 형식에 맞는 유효한 JSON만 출력하세요.');
  return parts.join('\n');
}

interface GeminiEnvelope {
  response?: unknown;
  error?: { message?: unknown; type?: unknown } | string;
}

export function createGeminiBackend(exec: ExecRunner = defaultExecRunner): BackendAdapter {
  const run = async (params: RunParams): Promise<string> => {
    const mapped = mapGeminiModel(params.model);
    const args: string[] = ['-p', '', '--output-format', 'json'];
    if (mapped) args.push('-m', mapped);

    const prompt = buildGeminiPrompt(params);
    const res = await withTempWorkdir('seteuk-gemini-', (cwd) =>
      exec({
        command: 'gemini',
        args,
        cwd,
        stdin: prompt,
        timeoutMs: params.timeoutMs ?? DEFAULT_TIMEOUT_MS,
        signal: params.signal,
        env: safeCliEnv(),
      }),
    );

    checkExecResult('gemini', res);

    const trimmed = res.stdout.trim();
    if (!trimmed) {
      throw new BackendError('gemini', 'invalid_output', 'gemini 응답이 비어 있습니다.');
    }

    try {
      const parsed = JSON.parse(trimmed) as GeminiEnvelope;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        if (parsed.error) {
          const errText =
            typeof parsed.error === 'string'
              ? parsed.error
              : `${String(parsed.error.type ?? '')} ${String(parsed.error.message ?? '')}`;
          if (isAuthFailureText(errText)) {
            throw new BackendError('gemini', 'not_logged_in', 'gemini 로그인이 필요합니다.');
          }
          throw new BackendError('gemini', 'exec_failed', 'gemini 요청이 실패했습니다.');
        }
        if (typeof parsed.response === 'string') {
          return extractJsonString(parsed.response, 'gemini');
        }
      }
    } catch (err) {
      if (err instanceof BackendError) throw err;
    }

    return extractJsonString(trimmed, 'gemini');
  };

  const detect = async (): Promise<BackendStatus> => {
    const verRes = await exec({
      command: 'gemini',
      args: ['--version'],
      cwd: tmpdir(),
      timeoutMs: DETECT_TIMEOUT_MS,
      env: safeCliEnv(),
    });
    if (verRes.notFound || verRes.exitCode !== 0) {
      return {
        name: 'gemini',
        installed: false,
        loggedIn: false,
        available: false,
        reason: '설치되지 않음',
      };
    }

    const version = cleanVersionLine(verRes.stdout || verRes.stderr);
    // 일부 버전은 auth status를 질문으로 처리한다. 자동 선택은 검증된 로그인만 사용한다.
    if (process.platform === 'win32') {
      const help = await exec({
        command: 'gemini', args: ['--help'], cwd: tmpdir(), timeoutMs: DETECT_TIMEOUT_MS, env: safeCliEnv(),
      });
      if (help.exitCode === 0 && !/gemini\s+auth\b/i.test(help.stdout)) {
        return {
          name: 'gemini', installed: true, loggedIn: false, available: false, version,
          authDeferred: true, reason: '로그인은 첫 요청 때 확인합니다.',
        };
      }
    }
    const authRes = await exec({
      command: 'gemini',
      args: ['auth', 'status'],
      cwd: tmpdir(),
      timeoutMs: DETECT_TIMEOUT_MS,
      env: safeCliEnv(),
    });

    let loggedIn = false;
    if (!authRes.notFound && !authRes.timedOut && authRes.exitCode === 0) {
      try {
        const parsed = JSON.parse(authRes.stdout) as { loggedIn?: unknown; authenticated?: unknown };
        loggedIn = parsed.loggedIn === true || parsed.authenticated === true;
      } catch {
        const combined = `${authRes.stdout}\n${authRes.stderr}`;
        loggedIn =
          /\b(logged in|authenticated)\b/i.test(combined) &&
          !/\b(not logged in|unauthenticated)\b/i.test(combined);
      }
    }

    return loggedIn
      ? { name: 'gemini', installed: true, loggedIn: true, available: true, version }
      : {
          name: 'gemini',
          installed: true,
          loggedIn: false,
          available: false,
          version,
          reason: '로그인 확인 필요 (gemini 실행 후 로그인)',
        };
  };

  return {
    name: 'gemini',
    run,
    detect,
    mapModel: mapGeminiModel,
  };
}

export const geminiBackend = createGeminiBackend();
export const run = geminiBackend.run;
export const detect = geminiBackend.detect;
export const mapModel = geminiBackend.mapModel;
