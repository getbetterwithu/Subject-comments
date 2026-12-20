/**
 * OpenAI Codex CLI(`codex exec`) 어댑터.
 * 구독 로그인(ChatGPT 로그인)만 사용하며 API 키 환경변수는 차단한다.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DEFAULT_TIMEOUT_MS,
  DETECT_TIMEOUT_MS,
  checkExecResult,
  cleanVersionLine,
  defaultExecRunner,
  extractJsonString,
  normalizeStrictSchema,
  safeCliEnv,
  withTempWorkdir,
  type BackendAdapter,
  type BackendStatus,
  type ExecRunner,
  type RunParams,
} from './types';

/** 앱 모델 이름을 Codex CLI 모델 이름으로 매핑한다(모르면 undefined → 도구 기본). */
export function mapCodexModel(appModel?: string): string | undefined {
  const raw = appModel?.trim();
  if (!raw) return undefined;
  if (/^(gpt-|o[134](?:-|$)|codex-)/i.test(raw)) return raw;
  return undefined;
}

function buildCodexPrompt(params: RunParams): string {
  return [
    '<system_instructions>',
    params.system,
    '</system_instructions>',
    '',
    '<user_request>',
    params.user,
    '</user_request>',
    '',
    '도구나 셸 명령을 실행하지 말고, 요청된 형식에 맞는 유효한 JSON만 출력하세요.',
  ].join('\n');
}

export function createCodexBackend(exec: ExecRunner = defaultExecRunner): BackendAdapter {
  const run = async (params: RunParams): Promise<string> => {
    const mapped = mapCodexModel(params.model);
    const prompt = buildCodexPrompt(params);

    const { res, lastMessage } = await withTempWorkdir('seteuk-codex-', async (cwd) => {
      const outFile = join(cwd, 'last-message.txt');
      const args: string[] = [
        'exec',
        '--skip-git-repo-check',
        '--sandbox',
        'read-only',
        '--ephemeral',
        '--no-subagents',
        '--color',
        'never',
      ];
      if (mapped) args.push('-m', mapped);
      if (params.schema) {
        const schemaFile = join(cwd, 'schema.json');
        writeFileSync(schemaFile, JSON.stringify(normalizeStrictSchema(params.schema, true)), {
          encoding: 'utf8',
          mode: 0o600,
        });
        args.push('--output-schema', schemaFile);
      }
      args.push('-o', outFile, '-');

      const execRes = await exec({
        command: 'codex',
        args,
        cwd,
        stdin: prompt,
        timeoutMs: params.timeoutMs ?? DEFAULT_TIMEOUT_MS,
        signal: params.signal,
        env: safeCliEnv(),
      });

      let fileText = '';
      if (existsSync(outFile)) {
        fileText = readFileSync(outFile, 'utf8');
      }
      return { res: execRes, lastMessage: fileText };
    });

    checkExecResult('codex', res);

    const raw = lastMessage.trim() ? lastMessage : res.stdout;
    return extractJsonString(raw, 'codex');
  };

  const detect = async (): Promise<BackendStatus> => {
    const verRes = await exec({
      command: 'codex',
      args: ['--version'],
      cwd: tmpdir(),
      timeoutMs: DETECT_TIMEOUT_MS,
      env: safeCliEnv(),
    });
    if (verRes.notFound || verRes.exitCode !== 0) {
      return {
        name: 'codex',
        installed: false,
        loggedIn: false,
        available: false,
        reason: '설치되지 않음',
      };
    }

    const version = cleanVersionLine(verRes.stdout || verRes.stderr);
    const authRes = await exec({
      command: 'codex',
      args: ['login', 'status'],
      cwd: tmpdir(),
      timeoutMs: DETECT_TIMEOUT_MS,
      env: safeCliEnv(),
    });

    const combined = `${authRes.stdout}\n${authRes.stderr}`;
    const loggedIn =
      !authRes.notFound &&
      !authRes.timedOut &&
      authRes.exitCode === 0 &&
      /logged in/i.test(combined) &&
      !/not logged in/i.test(combined);

    return loggedIn
      ? { name: 'codex', installed: true, loggedIn: true, available: true, version }
      : {
          name: 'codex',
          installed: true,
          loggedIn: false,
          available: false,
          version,
          reason: '로그인 필요 (codex login)',
        };
  };

  return {
    name: 'codex',
    run,
    detect,
    mapModel: mapCodexModel,
  };
}

export const codexBackend = createCodexBackend();
export const run = codexBackend.run;
export const detect = codexBackend.detect;
export const mapModel = codexBackend.mapModel;
