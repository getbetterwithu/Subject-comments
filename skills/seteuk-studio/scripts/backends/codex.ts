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
  subscriptionStop,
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

/**
 * 단계별 모델(클로드와 같은 나눔). 앱이 단계마다 정해 넘기며 선생님이 고르지 않는다.
 * 쓰기(초안 쓰기·말투 등 app의 'write' = claude-opus-5-5) → 가장 좋은 모델,
 * 가벼운 단계(글감·검수·칸 역할 등 'light' = claude-sonnet-5-5) → 빠른 일상용 모델.
 * 이름은 이 컴퓨터의 codex-cli 0.179.0 `codex debug models --bundled`와 ~/.codex/models_cache.json에서 확인(2026-12-23).
 */
export const CODEX_WRITE_MODEL = 'gpt-6.3-astra';
export const CODEX_LIGHT_MODEL = 'gpt-6.2-sol';

/** 앱 모델 이름을 Codex CLI 모델 이름으로 매핑한다(모르면 undefined → 도구 기본). */
export function mapCodexModel(appModel?: string): string | undefined {
  const raw = appModel?.trim();
  if (!raw) return undefined;
  if (/^(gpt-|o[134](?:-|$)|codex-)/i.test(raw)) return raw;
  const lower = raw.toLowerCase();
  if (lower === 'write' || lower.includes('opus') || /^gemini-.*pro/.test(lower)) return CODEX_WRITE_MODEL;
  if (lower === 'light' || /sonnet|haiku/.test(lower) || /^gemini-.*flash/.test(lower)) return CODEX_LIGHT_MODEL;
  return undefined;
}

/** codex는 진행 기록(stderr)에 보낸 글을 다시 적는다. 한도·로그인 판별이 학생 글을 읽지 않게 그 부분을 뺀다 */
export function withoutEcho(stderr: string, prompt: string): string {
  return prompt ? stderr.split(prompt).join('') : stderr;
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

/** codex login status가 ChatGPT 계정 로그인이라고 할 때의 말(「Logged in using ChatGPT」). API 키 로그인은 「using an API key」 */
const CHATGPT_LOGIN = /logged in using chatgpt/i;
/** 화면 안내. 쉬운 말로, 키 이름이나 명령은 넣지 않음 */
export const WRONG_LOGIN_HINT = 'GPT가 선생님의 ChatGPT 계정이 아닌 다른 방식으로 로그인되어 있습니다. 로그인 창을 열어 ChatGPT 계정으로 다시 로그인하면 쓸 수 있습니다.';

/** 고른 모델을 이 계정에서 쓸 수 없다는 codex 오류(보낸 글을 뺀 stderr에만 씀) */
export const MODEL_REJECTED = /\b(?:model\b[^\n]{0,80}?(?:not (?:supported|found|available|exist)|does not exist|unsupported|no access)|unsupported model|unknown model|invalid model)/i;

export function createCodexBackend(exec: ExecRunner = defaultExecRunner): BackendAdapter {
  /** 이 계정이 거부한 단계별 모델. 다음부터는 넘기지 않고 도구 기본 모델로 돈다 */
  const rejected = new Set<string>();

  const runOnce = async (params: RunParams, prompt: string, mapped: string | undefined) =>
    withTempWorkdir('seteuk-codex-', async (cwd) => {
      const outFile = join(cwd, 'last-message.txt');
      const args: string[] = [
        'exec',
        '--skip-git-repo-check',
        '--sandbox',
        'read-only',
        '--ephemeral',
        '--no-subagents',
        '--ignore-user-config',
        '--ignore-rules',
        '--color',
        'never',
      ];
      if (mapped) args.push('-m', mapped);
      // 클로드의 --effort와 같은 값. codex exec에는 따로 된 옵션이 없어 help가 안내하는 -c model_reasoning_effort를 씀
      if (params.effort) args.push('-c', `model_reasoning_effort=${params.effort}`);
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

  const run = async (params: RunParams): Promise<string> => {
    const asked = mapCodexModel(params.model);
    // 단계별 모델(앱이 정한 이름)만 거부 기억 대상. gpt-로 직접 넘긴 이름은 그대로 둠
    const staged = asked === CODEX_WRITE_MODEL || asked === CODEX_LIGHT_MODEL;
    const mapped = staged && rejected.has(asked) ? undefined : asked;
    const prompt = buildCodexPrompt(params);

    let { res, lastMessage } = await runOnce(params, prompt, mapped);
    let diag = withoutEcho(res.stderr, prompt);
    if (staged && mapped && res.exitCode !== 0 && !res.timedOut && !res.aborted && !res.notFound && MODEL_REJECTED.test(diag) && !subscriptionStop('codex', diag)) {
      // 이 계정에 없는 모델: 한 번만 도구 기본 모델로 다시 부르고 기억해 둔다
      rejected.add(mapped);
      ({ res, lastMessage } = await runOnce(params, prompt, undefined));
      diag = withoutEcho(res.stderr, prompt);
    }
    checkExecResult('codex', { ...res, stderr: diag });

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

    if (loggedIn && !CHATGPT_LOGIN.test(combined)) {
      // API 키 등 다른 방식의 로그인. 앱은 선생님의 ChatGPT 계정 로그인만 씀(키 값은 읽지도 적지도 않음)
      return {
        name: 'codex',
        installed: true,
        loggedIn: false,
        available: false,
        version,
        reason: 'ChatGPT 계정이 아닌 방식으로 로그인됨 (codex login으로 ChatGPT 계정 로그인 필요)',
        loginHint: WRONG_LOGIN_HINT,
      };
    }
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
    // 기록에는 실제로 넘긴 모델(거부되어 도구 기본으로 돈 뒤면 undefined → 기본)을 남김
    mapModel: (m?: string) => {
      const x = mapCodexModel(m);
      return x && rejected.has(x) ? undefined : x;
    },
  };
}

export const codexBackend = createCodexBackend();
export const run = codexBackend.run;
export const detect = codexBackend.detect;
export const mapModel = codexBackend.mapModel;
