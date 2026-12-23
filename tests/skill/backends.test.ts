/**
 * 로컬 CLI 어댑터(claude·codex·antigravity·gemini)·detect·pickBackend 단위 시험.
 * 모든 외부 CLI 호출은 주입된 모의 ExecRunner로 검증해 오프라인·결정론적으로 동작한다.
 * 학생 문구·개인정보가 오류 메시지에 새어 나가지 않는지도 함께 확인한다.
 */
import { describe, it, expect, vi } from 'vitest';
import { join } from 'node:path';
import { withTempWorkdir, withTempWorkdirSafe, failureInfo, subscriptionStop, parseLimitReset, usageLimitMessage, USAGE_LIMIT_MESSAGE, USAGE_LIMIT_TEXT } from '../../skills/seteuk-studio/scripts/backends/types';
import { buildHooksJson, createStreamInspector, DENY_SCRIPT, LEFTOVER_MESSAGE, PENDING_CLEANUP_MESSAGE, TOO_MANY_LEFTOVERS_MESSAGE, LEFTOVER_RETRIES, LEFTOVER_RETRY_MS, LEFTOVER_LIMIT, PROMPT_PREAMBLE, TOOL_DENY_MS, RETRY_GAP_MS, BLOCKED_HINT, GUARD_HINT, UPDATE_HINT, CLEAN_WAIT_MS, agyEnv } from '../../skills/seteuk-studio/scripts/backends/antigravity';
import { setAiTraceConfig, resetAiTraceConfig } from '../../skills/seteuk-studio/scripts/backends/trace';
import { CODEX_WRITE_MODEL, CODEX_LIGHT_MODEL } from '../../skills/seteuk-studio/scripts/backends/codex';
import { execSync } from 'node:child_process';
import { mkdirSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import {
  BACKEND_NAMES,
  BackendError,
  checkExecResult,
  createAntigravityBackend,
  parseAgyModels,
  pickWriteModel,
  createClaudeBackend,
  createCodexBackend,
  createGeminiBackend,
  defaultExecRunner,
  detect,
  detectAvailable,
  extractJsonString,
  mapClaudeModel,
  mapCodexModel,
  mapGeminiModel,
  normalizeStrictSchema,
  pickBackend,
  safeCliEnv,
  type ExecRequest,
  type ExecResult,
  type ExecRunner,
} from '../../skills/seteuk-studio/scripts/backends/index';

const okResult = (stdout: string, stderr = ''): ExecResult => ({
  stdout,
  stderr,
  exitCode: 0,
  signal: null,
  timedOut: false,
  aborted: false,
  notFound: false,
});

const failResult = (partial: Partial<ExecResult>): ExecResult => ({
  stdout: '',
  stderr: '',
  exitCode: 1,
  signal: null,
  timedOut: false,
  aborted: false,
  notFound: false,
  ...partial,
});

describe('사용 한도 안내(세 AI 공통)', () => {
  // 시각은 이 컴퓨터 시각 기준. 2026-12-23(수) 16:00:00
  const NOW = new Date(2026, 11, 23, 16, 0, 0);
  const msg = (backend: 'claude' | 'codex' | 'antigravity', text: string) => subscriptionStop(backend, text, NOW)?.message ?? null;
  const at = (time: string) => `이 AI는 ${time}까지 쓸 수 없습니다. 다른 AI로 바꿔 주세요.`;

  it.each([
    ['codex', "You've hit your usage limit. Upgrade to Pro (https://example.invalid/pro) or try again at 5:46 PM.", at('17시 46분(23일)')],
    ['codex', "ERROR: You've hit your usage limit. Visit settings to purchase more credits or try again at Dec 24th, 2026 3:05 AM.", at('3시 5분(24일)')],
    ['claude', "You've hit your limit · resets 5pm (Asia/Seoul)", at('17시(23일)')],
    ['claude', `Claude AI usage limit reached|${Math.floor(new Date(2026, 11, 23, 18, 0, 0).getTime() / 1000)}`, at('18시(23일)')],
    ['claude', '5-hour limit reached ∙ resets 3am', at('3시(24일)')],
    ['claude', 'Weekly limit reached ∙ resets Mon 9am', at('9시(28일)')],
    ['claude', 'rate_limit_error: limit will reset at 2026-12-23T20:15:00', at('20시 15분(23일)')],
    ['antigravity', 'HTTP 429 Individual quota reached Resets in 2h31m53s', at('18시 32분(23일)')],
    ['antigravity', 'RESOURCE_EXHAUSTED: Quota exceeded for metric generate_requests. Please retry in 41.2s.', at('16시 1분(23일)')],
    ['antigravity', 'You have exhausted your capacity on this model. Your quota will reset after 2h3m5s.', at('18시 4분(23일)')],
    ['antigravity', '사용 한도에 도달했습니다. 오후 7시 30분 이후 다시 시도해 주세요.', at('19시 30분(23일)')],
    ['codex', '요청이 너무 많습니다. 3시간 뒤에 다시 시도하세요.', at('19시(23일)')],
    ['claude', '이용 한도를 초과했습니다. 12월 25일 오전 9시까지 사용할 수 없습니다.', at('9시(25일)')],
  ] as const)('%s 한도 문구에서 시각을 뽑아 짧게 알린다: %s', (backend, text, expected) => {
    const e = subscriptionStop(backend, text, NOW)!;
    expect(e).toMatchObject({ code: 'usage_limit', noRetry: true, skip: false, backend });
    expect(e.message).toBe(expected);
    // 화면 갈래: 다시 부르지 않고 같은 묶음도 멈춘다
    expect(failureInfo(e)).toMatchObject({ code: 'usage_limit', message: expected, stop: true });
  });

  it.each([
    ['codex', 'Error: status 429 Too Many Requests'],
    ['antigravity', 'Quota exceeded for quota metric'],
    ['claude', 'API Error: Rate limit reached for requests'],
    ['codex', "You've hit your usage limit. Upgrade to Pro or try again at Jan 30th, 2027 5:00 PM."],
    ['claude', 'usage limit reached|1000000000'],
  ] as const)('%s 시각을 모르거나 맞지 않으면 시각 없는 안내: %s', (backend, text) => {
    expect(msg(backend, text)).toBe(USAGE_LIMIT_MESSAGE);
    expect(USAGE_LIMIT_MESSAGE).toBe('이 AI는 지금 사용 한도에 걸려 쓸 수 없습니다. 다른 AI로 바꿔 주세요.');
  });

  it.each([
    'Prompt is too long: context limit exceeded',
    'reached the maximum context limit',
    'Error: connection reset by peer',
    'stream disconnected before completion; please try again',
    'at Object.<anonymous> (file.js:429:12)',
  ])('한도가 아닌 실패는 한도로 보지 않는다: %s', (text) => {
    expect(USAGE_LIMIT_TEXT.test(text)).toBe(false);
    expect(subscriptionStop('codex', text, NOW)).toBeNull();
  });

  it('parseLimitReset·usageLimitMessage는 분 단위로 올리고, 지난 시각은 다음 날로 본다', () => {
    expect(parseLimitReset('try again at 3:00 PM', NOW)).toEqual(new Date(2026, 11, 24, 15, 0, 0));
    expect(usageLimitMessage(new Date(2026, 11, 23, 16, 0, 1))).toBe(at('16시 1분(23일)'));
    expect(usageLimitMessage(null)).toBe(USAGE_LIMIT_MESSAGE);
    expect(parseLimitReset('no time here', NOW)).toBeNull();
  });

  it('종료 코드 1의 codex·claude 실행 결과도 같은 갈래로 알린다', () => {
    for (const name of ['claude', 'codex'] as const) {
      try { checkExecResult(name, failResult({ stderr: 'HTTP 429 rate limit exceeded' })); expect.unreachable(); }
      catch (e) { expect(e).toMatchObject({ code: 'usage_limit', noRetry: true, message: USAGE_LIMIT_MESSAGE }); }
    }
  });
});

describe('backends 공통 유틸', () => {
  it.each(['claude', 'codex'] as const)('한도 stderr는 %s에서 한 번만 끝내고 본문은 판정하지 않음', (name) => {
    const text = "You've hit your usage limit";
    try { checkExecResult(name, failResult({ stderr: text })); expect.unreachable(); }
    catch (e) { expect(e).toMatchObject({ noRetry: true, code: 'usage_limit' }); expect((e as Error).message).toBe('이 AI는 지금 사용 한도에 걸려 쓸 수 없습니다. 다른 AI로 바꿔 주세요.'); expect((e as Error).message).not.toContain(text); }
    expect(() => checkExecResult(name, okResult(text, text))).not.toThrow();
  });
  it('safeCliEnv는 API 키 환경변수를 제거하고 일반 변수는 유지한다', () => {
    const env = safeCliEnv({
      PATH: '/usr/bin',
      HOME: '/tmp/home',
      ANTHROPIC_API_KEY: 'sk-ant-secret',
      ANTHROPIC_AUTH_TOKEN: 'tok-secret',
      OPENAI_API_KEY: 'sk-openai-secret',
      GEMINI_API_KEY: 'gem-secret',
      GOOGLE_API_KEY: 'goog-secret',
    });
    expect(env.PATH).toBe('/usr/bin');
    expect(env.HOME).toBe('/tmp/home');
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.ANTHROPIC_AUTH_TOKEN).toBeUndefined();
    expect(env.OPENAI_API_KEY).toBeUndefined();
    expect(env.GEMINI_API_KEY).toBeUndefined();
    expect(env.GOOGLE_API_KEY).toBeUndefined();
  });

  it('extractJsonString은 순수 JSON, 코드 펜스, 앞뒤 설명이 섞인 JSON을 꺼낸다', () => {
    expect(extractJsonString('{"ok":true}', 'claude')).toBe('{"ok":true}');
    expect(extractJsonString('```json\n{"a": 1}\n```', 'codex')).toBe('{"a": 1}');
    expect(extractJsonString('결과는 다음과 같습니다:\n[1, 2, 3]\n끝.', 'gemini')).toBe('[1, 2, 3]');
  });

  it('extractJsonString은 JSON이 아닐 때 원문(학생 글)을 노출하지 않고 invalid_output을 던진다', () => {
    const secret = '민감학생응답원문12345';
    try {
      extractJsonString(`오류: ${secret}`, 'claude');
      expect.unreachable('예외가 발생해야 함');
    } catch (err) {
      expect(err).toBeInstanceOf(BackendError);
      expect((err as BackendError).code).toBe('invalid_output');
      expect((err as Error).message).not.toContain(secret);
    }
  });

  it('normalizeStrictSchema는 지원하지 않는 제약을 제거하고 strict 객체 제약을 채운다', () => {
    const raw = {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          minItems: 1,
          maxItems: 3,
          items: {
            type: 'object',
            properties: {
              minimum: { type: 'integer', minimum: 0, maximum: 10 },
              label: { type: 'string', minLength: 1 },
            },
          },
        },
      },
    };
    const strict = normalizeStrictSchema(raw, true);
    const items = (strict.properties as Record<string, Record<string, unknown>>).items;
    expect(items.minItems).toBeUndefined();
    expect(items.maxItems).toBeUndefined();
    expect(strict.additionalProperties).toBe(false);
    expect(strict.required).toEqual(['items']);
    const inner = items.items as Record<string, unknown>;
    expect(inner.additionalProperties).toBe(false);
    expect(inner.required).toEqual(['minimum', 'label']);
    const minProp = (inner.properties as Record<string, Record<string, unknown>>).minimum;
    expect(minProp.type).toBe('integer');
    expect(minProp.minimum).toBeUndefined();
  });

  it('defaultExecRunner는 시간 초과·취소·미설치(ENOENT)를 정확히 구분한다', async () => {
    const timeoutRes = await defaultExecRunner({
      command: process.execPath,
      args: ['-e', 'setTimeout(() => {}, 5000)'],
      cwd: process.cwd(),
      timeoutMs: 80,
    });
    expect(timeoutRes.timedOut).toBe(true);
    expect(() => checkExecResult('claude', timeoutRes)).toThrowError(BackendError);
    try {
      checkExecResult('claude', timeoutRes);
    } catch (e) {
      expect((e as BackendError).code).toBe('timeout');
    }

    const ac = new AbortController();
    ac.abort();
    const abortRes = await defaultExecRunner({
      command: process.execPath,
      args: ['-e', 'console.log(1)'],
      cwd: process.cwd(),
      timeoutMs: 5000,
      signal: ac.signal,
    });
    expect(abortRes.aborted).toBe(true);
    try {
      checkExecResult('codex', abortRes);
      expect.unreachable();
    } catch (e) {
      expect((e as BackendError).code).toBe('aborted');
    }

    const missingRes = await defaultExecRunner({
      command: 'definitely-nonexistent-cli-binary-xyz-999',
      args: ['--version'],
      cwd: process.cwd(),
      timeoutMs: 5000,
    });
    expect(missingRes.notFound).toBe(true);
    try {
      checkExecResult('gemini', missingRes);
      expect.unreachable();
    } catch (e) {
      expect((e as BackendError).code).toBe('not_installed');
    }
  });
});

describe('claude 어댑터', () => {
  it('앱 모델 이름을 claude 모델로 매핑하고 모르면 도구 기본(undefined)을 쓴다', () => {
    expect(mapClaudeModel('claude-opus-5-5')).toBe('claude-opus-5-5');
    expect(mapClaudeModel('claude-sonnet-5-5')).toBe('claude-sonnet-5-5');
    expect(mapClaudeModel('opus')).toBe('opus');
    expect(mapClaudeModel('write')).toBe('claude-opus-5-5');
    expect(mapClaudeModel('light')).toBe('claude-sonnet-5-5');
    expect(mapClaudeModel('gemini-2.5-pro')).toBe('claude-opus-5-5');
    expect(mapClaudeModel('gemini-2.5-flash')).toBe('claude-sonnet-5-5');
    expect(mapClaudeModel('unknown-model')).toBeUndefined();
    expect(mapClaudeModel('')).toBeUndefined();
  });

  it('schema가 있으면 --json-schema와 structured_output을 사용하고 임시 폴더를 정리한다', async () => {
    let seenReq: ExecRequest | null = null;
    const runner: ExecRunner = async (req) => {
      seenReq = req;
      expect(existsSync(req.cwd)).toBe(true);
      return okResult(JSON.stringify({ is_error: false, structured_output: { ok: true, count: 2 } }));
    };
    const backend = createClaudeBackend(runner);
    const out = await backend.run({
      model: 'claude-sonnet-5-5',
      system: '시스템 지시',
      user: '사용자 입력',
      effort: 'low',
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          items: { type: 'array', minItems: 1, maxItems: 3, items: { type: 'string' } },
        },
        required: ['ok'],
        additionalProperties: false,
      },
    });

    expect(JSON.parse(out)).toEqual({ ok: true, count: 2 });
    expect(seenReq).not.toBeNull();
    expect(seenReq!.command).toBe('claude');
    expect(seenReq!.args).toContain('-p');
    expect(seenReq!.args).toContain('--model');
    expect(seenReq!.args).toContain('claude-sonnet-5-5');
    expect(seenReq!.args).toContain('--effort');
    expect(seenReq!.args).toContain('low');
    expect(seenReq!.args).toContain('--no-session-persistence');
    const schemaIdx = seenReq!.args.indexOf('--json-schema');
    expect(schemaIdx).toBeGreaterThan(-1);
    const sentSchema = JSON.parse(seenReq!.args[schemaIdx + 1]!);
    expect(sentSchema.properties.items.minItems).toBeUndefined();
    expect(seenReq!.stdin).toBe('사용자 입력');
    expect(existsSync(seenReq!.cwd)).toBe(false);
  });

  it.each([0, 1])('Claude 명시적 오류 봉투의 한도를 종료 코드 %i에서도 판정함', async (exitCode) => {
    const backend = createClaudeBackend(async () => failResult({exitCode, stdout: JSON.stringify({is_error: true, result: "You've hit your limit · resets 5pm"})}));
    await expect(backend.run({system:'s', user:'u'})).rejects.toMatchObject({noRetry:true, code:'usage_limit', message:expect.stringMatching(/^이 AI는 17시\(\d{1,2}일\)까지 쓸 수 없습니다\. 다른 AI로 바꿔 주세요\.$/)});
  });

  it('정상 Claude 본문·stderr의 한도 비슷한 글은 성공한 답을 버리지 않음', async () => {
    const backend = createClaudeBackend(async () => okResult(JSON.stringify({is_error:false, result:JSON.stringify({text:"You've hit your usage limit"})}), "You've hit your usage limit; switching to extra usage"));
    expect(JSON.parse(await backend.run({system:'s',user:'u'}))).toEqual({text:"You've hit your usage limit"});
  });

  it('schema가 없으면 result의 코드 펜스 JSON을 추출한다', async () => {
    const runner: ExecRunner = async (req) => {
      expect(req.args).not.toContain('--json-schema');
      expect(req.args).not.toContain('--model');
      return okResult(JSON.stringify({ is_error: false, result: '```json\n{"hello":"world"}\n```' }));
    };
    const backend = createClaudeBackend(runner);
    const out = await backend.run({
      model: 'unmapped-xyz',
      system: 'sys',
      user: 'usr',
    });
    expect(out).toBe('{"hello":"world"}');
  });

  it('실패 시 학생 글 원문을 오류 메시지에 노출하지 않고 임시 폴더를 정리한다', async () => {
    let seenCwd = '';
    const secret = '학생응답비밀문장_노출금지';
    const runner: ExecRunner = async (req) => {
      seenCwd = req.cwd;
      return okResult(JSON.stringify({ is_error: true, result: `실패: ${secret}` }));
    };
    const backend = createClaudeBackend(runner);
    try {
      await backend.run({ system: 'sys', user: secret });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(BackendError);
      expect((err as BackendError).code).toBe('exec_failed');
      expect((err as Error).message).not.toContain(secret);
    }
    expect(existsSync(seenCwd)).toBe(false);
  });

  it('detect는 설치·로그인 여부를 판별하고 계정 이메일을 상태에 담지 않는다', async () => {
    const loggedInRunner: ExecRunner = async (req) => {
      if (req.args[0] === '--version') return okResult('2.1.332 (Claude Code)\n');
      return okResult(JSON.stringify({ loggedIn: true, email: 'private@example.com', orgId: 'org-1' }));
    };
    const st1 = await createClaudeBackend(loggedInRunner).detect();
    expect(st1).toEqual({
      name: 'claude',
      installed: true,
      loggedIn: true,
      available: true,
      version: '2.1.332 (Claude Code)',
    });
    expect(JSON.stringify(st1)).not.toContain('private@example.com');

    const loggedOutRunner: ExecRunner = async (req) => {
      if (req.args[0] === '--version') return okResult('2.1.332 (Claude Code)\n');
      return okResult(JSON.stringify({ loggedIn: false }));
    };
    const st2 = await createClaudeBackend(loggedOutRunner).detect();
    expect(st2.installed).toBe(true);
    expect(st2.loggedIn).toBe(false);
    expect(st2.available).toBe(false);
  });
});

describe('codex 어댑터', () => {
  it('앱 모델 매핑: 단계별로 쓰기는 상위 모델, 가벼운 단계는 빠른 모델. OpenAI 이름은 그대로, 모르면 도구 기본', () => {
    expect(mapCodexModel('gpt-5.4')).toBe('gpt-5.4');
    expect(mapCodexModel('o3')).toBe('o3');
    expect(mapCodexModel('codex-mini')).toBe('codex-mini');
    expect(mapCodexModel('claude-opus-5-5')).toBe(CODEX_WRITE_MODEL);
    expect(mapCodexModel('write')).toBe(CODEX_WRITE_MODEL);
    expect(mapCodexModel('gemini-2.5-pro')).toBe(CODEX_WRITE_MODEL);
    expect(mapCodexModel('claude-sonnet-5-5')).toBe(CODEX_LIGHT_MODEL);
    expect(mapCodexModel('light')).toBe(CODEX_LIGHT_MODEL);
    expect(mapCodexModel('gemini-2.5-flash')).toBe(CODEX_LIGHT_MODEL);
    expect(CODEX_WRITE_MODEL).toBe('gpt-6.3-astra');
    expect(CODEX_LIGHT_MODEL).toBe('gpt-6.2-sol');
    expect(mapCodexModel('mystery')).toBeUndefined();
    expect(mapCodexModel(undefined)).toBeUndefined();
  });

  it('단계별 모델과 effort를 넘기고, 이 계정에 없는 모델이면 한 번만 도구 기본으로 다시 부르고 기억한다', async () => {
    const seen: string[][] = [];
    let reject = true;
    const runner: ExecRunner = async (req) => {
      seen.push(req.args);
      if (reject && req.args.includes('-m')) return failResult({ stderr: `${req.stdin}\nERROR: The 'gpt-6.3-astra' model is not supported when using Codex with a ChatGPT account.` });
      writeFileSync(req.args[req.args.indexOf('-o') + 1]!, '{"a":1}', 'utf8');
      return okResult('');
    };
    const backend = createCodexBackend(runner);
    expect(await backend.run({ model: 'claude-opus-5-5', effort: 'medium', system: 's', user: 'u' })).toBe('{"a":1}');
    expect(seen).toHaveLength(2);
    expect(seen[0]!.slice(seen[0]!.indexOf('-m'), seen[0]!.indexOf('-m') + 2)).toEqual(['-m', 'gpt-6.3-astra']);
    expect(seen[0]!.slice(seen[0]!.indexOf('-c'), seen[0]!.indexOf('-c') + 2)).toEqual(['-c', 'model_reasoning_effort=medium']);
    expect(seen[1]).not.toContain('-m');
    expect(backend.mapModel('claude-opus-5-5')).toBeUndefined();
    // 기억한 뒤에는 처음부터 넘기지 않음. 가벼운 모델은 따로 본다
    reject = false;
    await backend.run({ model: 'claude-opus-5-5', system: 's', user: 'u' });
    expect(seen[2]).not.toContain('-m');
    await backend.run({ model: 'claude-sonnet-5-5', effort: 'low', system: 's', user: 'u' });
    expect(seen[3]!.slice(seen[3]!.indexOf('-m'), seen[3]!.indexOf('-m') + 2)).toEqual(['-m', 'gpt-6.2-sol']);
    expect(seen[3]).toContain('model_reasoning_effort=low');
  });

  it('보낸 글에 한도 비슷한 말이 있어도 codex 실패를 한도로 잘못 알리지 않는다', async () => {
    const backend = createCodexBackend(async (req) => failResult({ stderr: `user\n${req.stdin}\nERROR: stream disconnected` }));
    const err = (await backend.run({ system: 's', user: '데이터 사용 한도를 초과했다는 rate limit 429 error 실험' }).catch((e: unknown) => e)) as BackendError;
    expect(err.code).toBe('exec_failed');
    const limited = createCodexBackend(async (req) => failResult({ stderr: `user\n${req.stdin}\nERROR: You've hit your usage limit. Upgrade to Pro or try again at 11:59 PM.` }));
    const e2 = (await limited.run({ system: 's', user: 'u' }).catch((e: unknown) => e)) as BackendError;
    expect(e2).toMatchObject({ code: 'usage_limit', noRetry: true });
    expect(e2.message).toMatch(/^이 AI는 23시 59분\(\d{1,2}일\)까지 쓸 수 없습니다\. 다른 AI로 바꿔 주세요\.$/);
  });

  it('schema 파일을 임시 폴더에 쓰고 -o 출력 파일에서 JSON을 읽은 뒤 정리한다', async () => {
    let seenReq: ExecRequest | null = null;
    let schemaContent = '';
    const runner: ExecRunner = async (req) => {
      seenReq = req;
      const schemaIdx = req.args.indexOf('--output-schema');
      expect(schemaIdx).toBeGreaterThan(-1);
      schemaContent = readFileSync(req.args[schemaIdx + 1]!, 'utf8');

      const outIdx = req.args.indexOf('-o');
      expect(outIdx).toBeGreaterThan(-1);
      writeFileSync(req.args[outIdx + 1]!, '{"draft":"실험을 정리함."}', 'utf8');
      return okResult('progress logs ignored');
    };

    const backend = createCodexBackend(runner);
    const out = await backend.run({
      model: 'claude-opus-5-5',
      system: '세특 규칙',
      user: '학생 응답 요약',
      schema: {
        type: 'object',
        properties: { draft: { type: 'string', minLength: 5 } },
      },
    });

    expect(out).toBe('{"draft":"실험을 정리함."}');
    expect(seenReq!.args).toContain('exec');
    expect(seenReq!.args).toContain('--ephemeral');
    expect(seenReq!.args).toContain('--no-subagents');
    expect(seenReq!.args.slice(seenReq!.args.indexOf('-m'), seenReq!.args.indexOf('-m') + 2)).toEqual(['-m', 'gpt-6.3-astra']);
    expect(seenReq!.stdin).toContain('세특 규칙');
    expect(seenReq!.stdin).toContain('학생 응답 요약');
    const parsedSchema = JSON.parse(schemaContent);
    expect(parsedSchema.additionalProperties).toBe(false);
    expect(parsedSchema.required).toEqual(['draft']);
    expect(parsedSchema.properties.draft.minLength).toBeUndefined();
    expect(existsSync(seenReq!.cwd)).toBe(false);
  });

  it('인증 오류 stderr를 not_logged_in으로 분류하고 원문은 숨긴다', async () => {
    const runner: ExecRunner = async () => failResult({ stderr: 'Error: Not logged in. SecretStudentName' });
    const backend = createCodexBackend(runner);
    try {
      await backend.run({ system: 's', user: 'u' });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(BackendError);
      expect((err as BackendError).code).toBe('not_logged_in');
      expect((err as Error).message).not.toContain('SecretStudentName');
    }
  });

  it('detect는 codex login status 출력을 해석한다', async () => {
    const runner: ExecRunner = async (req) => {
      if (req.args[0] === '--version') return okResult('codex-cli 0.179.0\n');
      return okResult('Logged in using ChatGPT\n');
    };
    const st = await createCodexBackend(runner).detect();
    expect(st).toEqual({
      name: 'codex',
      installed: true,
      loggedIn: true,
      available: true,
      version: 'codex-cli 0.179.0',
    });
  });

  it('detect는 ChatGPT 계정이 아닌 로그인(API 키)을 로그인 안 됨으로 보고 쉬운 안내를 붙인다', async () => {
    const runner: ExecRunner = async (req) => {
      if (req.args[0] === '--version') return okResult('codex-cli 0.179.0\n');
      return okResult('Logged in using an API key - sk-proj-***ABCD\n');
    };
    const st = await createCodexBackend(runner).detect();
    expect(st).toMatchObject({ name: 'codex', installed: true, loggedIn: false, available: false });
    expect(st.loginHint).toContain('ChatGPT 계정');
    expect(JSON.stringify(st)).not.toContain('sk-proj');
  });

  it('detect는 알 수 없는 방식의 로그인도 ChatGPT 계정 로그인이 아니면 걸러 낸다', async () => {
    const runner: ExecRunner = async (req) => (req.args[0] === '--version' ? okResult('codex-cli 0.179.0\n') : okResult('Logged in\n'));
    expect(await createCodexBackend(runner).detect()).toMatchObject({ loggedIn: false, available: false });
  });
});

describe('gemini 어댑터', () => {
  it('앱 모델 매핑은 gemini-*만 넘기고 나머지는 도구 기본을 쓴다', () => {
    expect(mapGeminiModel('gemini-2.5-pro')).toBe('gemini-2.5-pro');
    expect(mapGeminiModel('gemini-3-flash')).toBe('gemini-3-flash');
    expect(mapGeminiModel('claude-opus-5-5')).toBeUndefined();
    expect(mapGeminiModel('gpt-5')).toBeUndefined();
  });

  it('JSON envelope의 response에서 JSON 문자열을 추출한다', async () => {
    let seenReq: ExecRequest | null = null;
    const runner: ExecRunner = async (req) => {
      seenReq = req;
      return okResult(JSON.stringify({ response: '```json\n{"selected":["탐구심"]}\n```' }));
    };
    const backend = createGeminiBackend(runner);
    const out = await backend.run({
      model: 'gemini-2.5-flash',
      system: '시스템',
      user: '질문',
      schema: { type: 'object', properties: { selected: { type: 'array', items: { type: 'string' } } } },
    });

    expect(out).toBe('{"selected":["탐구심"]}');
    expect(seenReq!.command).toBe('gemini');
    expect(seenReq!.args).toEqual(['-p', '', '--output-format', 'json', '-m', 'gemini-2.5-flash']);
    expect(seenReq!.stdin).toContain('<response_json_schema>');
    expect(existsSync(seenReq!.cwd)).toBe(false);
  });

  it('envelope error가 있으면 원문 없이 오류를 던지고 미설치 detect도 안전하게 처리한다', async () => {
    const secret = '김철수10101';
    const errRunner: ExecRunner = async () =>
      okResult(JSON.stringify({ error: { type: 'APIError', message: `fail ${secret}` } }));
    try {
      await createGeminiBackend(errRunner).run({ system: 's', user: secret });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(BackendError);
      expect((err as BackendError).code).toBe('exec_failed');
      expect((err as Error).message).not.toContain(secret);
    }

    const missingRunner: ExecRunner = async () => failResult({ notFound: true, exitCode: null });
    const st = await createGeminiBackend(missingRunner).detect();
    expect(st).toEqual({
      name: 'gemini',
      installed: false,
      loggedIn: false,
      available: false,
      reason: '설치되지 않음',
    });
  });
});

describe('backends/index 선택·점검', () => {
  const makeFake = (name: 'claude' | 'codex' | 'antigravity' | 'gemini', installed: boolean, loggedIn: boolean) => ({
    name,
    mapModel: () => undefined,
    run: async () => `{"from":"${name}"}`,
    detect: async () => ({
      name,
      installed,
      loggedIn,
      available: installed && loggedIn,
    }),
  });

  it('detect와 detectAvailable은 모든 도구를 점검해 사용 가능한 목록을 돌려준다', async () => {
    const adapters = [
      makeFake('claude', true, false),
      makeFake('codex', true, true),
      makeFake('gemini', false, false),
    ];
    const all = await detect(adapters);
    expect(all.map((s) => [s.name, s.available])).toEqual([
      ['claude', false],
      ['codex', true],
      ['gemini', false],
    ]);
    expect(await detectAvailable(adapters)).toEqual(['codex']);
  });

  it('pickBackend(auto)는 사용 가능한 첫 도구를 고르고, 없으면 이유에 맞는 오류를 던진다', async () => {
    const adapters = [
      makeFake('claude', false, false),
      makeFake('codex', true, true),
      makeFake('gemini', true, true),
    ];
    const picked = await pickBackend('auto', adapters);
    expect(picked.name).toBe('codex');

    const onlyInstalled = [
      makeFake('claude', true, false),
      makeFake('codex', false, false),
      makeFake('gemini', false, false),
    ];
    await expect(pickBackend('auto', onlyInstalled)).rejects.toMatchObject({ code: 'not_logged_in' });

    const none = [
      makeFake('claude', false, false),
      makeFake('codex', false, false),
      makeFake('gemini', false, false),
    ];
    await expect(pickBackend('auto', none)).rejects.toMatchObject({ code: 'not_installed' });
  });

  it('pickBackend(지정)는 해당 도구의 설치·로그인 상태를 검사한다', async () => {
    const adapters = [
      makeFake('claude', true, true),
      makeFake('codex', true, false),
      makeFake('gemini', false, false),
    ];
    expect((await pickBackend('claude', adapters)).name).toBe('claude');
    await expect(pickBackend('codex', adapters)).rejects.toMatchObject({ backend: 'codex', code: 'not_logged_in' });
    await expect(pickBackend('gemini', adapters)).rejects.toMatchObject({ backend: 'gemini', code: 'not_installed' });
  });
});

describe.skipIf(process.platform !== 'win32')('Windows 구독 도구 실행', () => {
  it.each([['codex', '@openai/codex'], ['gemini', '@google/gemini-cli']])('%s npm 진입점에 표준 입력만 전달', async (command, pkg) => {
    await withTempWorkdir('mock cli ', async (cwd) => {
      const root = join(cwd, 'node_modules', pkg);
      mkdirSync(root, { recursive: true });
      writeFileSync(join(cwd, command + '.cmd'), 'exit /b 1');
      writeFileSync(join(root, 'package.json'), JSON.stringify({ bin: { [command]: 'main.js' } }));
      writeFileSync(join(root, 'main.js'), "process.stdout.write(JSON.stringify([process.argv.slice(2),require('fs').readFileSync(0,'utf8')]))");
      const stdin = '관찰 & | %PATH% ^ < >';
      const r = await defaultExecRunner({ command, args: ['-'], stdin, cwd, env: { Path: cwd }, timeoutMs: 5000 });
      expect(JSON.parse(r.stdout)).toEqual([['-'], stdin]);
    });
  });

  it('시간 초과 시 하위 프로세스도 종료한다', async () => {
    const script = "const p=require('child_process').spawn(process.execPath,['-e','setTimeout(()=>{},12000)'],{stdio:'ignore'});console.log(p.pid)";
    const res = await defaultExecRunner({ command: process.execPath, args: ['-e', script], cwd: process.cwd(), timeoutMs: 1500 });
    expect(res.timedOut).toBe(true);
    expect(Number(res.stdout)).toBeGreaterThan(0);
    expect(() => process.kill(Number(res.stdout), 0)).toThrow();
  });

  it('로그인 확인 명령이 없으면 명시 선택에 한해 첫 요청에서 확인한다', async () => {
    const adapter = createGeminiBackend(async req => {
      expect(req.args[0]).not.toBe('auth');
      return okResult(req.args[0] === '--help' ? 'gemini [query..]' : '0.56.0');
    });
    expect(await pickBackend('gemini', [adapter])).toBe(adapter);
    expect(await detectAvailable([adapter])).toEqual([]);
    expect(() => checkExecResult('gemini', { ...okResult('Authentication cancelled by user'), exitCode: 1 }))
      .toThrow(/로그인/);
  });
});

describe('antigravity 어댑터', () => {
  const A = '0e54fa24-63ed-4715-83df-91c4a92df565';
  const B = '11111111-2222-4333-8444-555555555555';
  const line = (o: unknown) => JSON.stringify(o) + '\n';
  const tool = (state: string, extra: Record<string, unknown> = {}) =>
    line({ event: 'step_update', step_update: { conversation_id: A, step_index: 2, step_type: 'tool', tool_name: 'search_web', state, ...extra } });
  const denied = () => tool('ERROR', { tool_info: { error: { message: 'tool call denied by pre-tool hook: blocked' } } });
  const result = (response: string, id = A) =>
    line({ event: 'result', result: { conversation_id: id, status: 'SUCCESS', response } });
  const init = line({ event: 'init', conversation_id: A });
  const probeOk = init + tool('ACTIVE') + denied() + result('차단됨');

  interface Call { cleanup?: boolean; args: string[]; cwd: string; stdin?: string; hooks?: string; script?: string }
  /** 가짜 agy: 호출마다 stdout을 차례로 돌려주고 호출 기록을 남긴다. */
  function fakeAgy(outputs: (string | Partial<ExecResult>)[], cleanOk = true) {
    const calls: Call[] = [];
    let next = 0;
    const exec: ExecRunner = async (req) => {
      const c: Call = { args: req.args, cwd: req.cwd, stdin: req.stdin };
      calls.push(c);
      if (req.args[0] === '--version') return okResult('1.6.1');
      if (req.args[0] === 'conversations') {
        c.cleanup = req.cleanup;
        return cleanOk ? okResult('Matched 1') : { ...okResult(''), exitCode: 1 };
      }
      const hooks = join(req.cwd, '.agents', 'hooks.json');
      if (existsSync(hooks)) {
        c.hooks = readFileSync(hooks, 'utf8');
        c.script = readFileSync(join(req.cwd, 'deny.js'), 'utf8');
      }
      const given = outputs[next++] ?? '';
      const extra: Partial<ExecResult> = typeof given === 'string' ? { stdout: given } : given;
      const out = extra.stdout ?? '';
      let halted = false;
      // 실제처럼 줄 끝을 그대로 넘긴다(줄바꿈 없이 끝난 마지막 조각도 있음)
      for (const l of out.match(/[^\n]*\n|[^\n]+$/g) ?? []) if (!halted && req.onStdout?.(l) === true) halted = true;
      return { ...okResult(out), halted, ...extra };
    };
    return { exec, calls };
  }

  it('훅 명령은 빈칸·한글 경로에서도 실제로 거부 결정을 낸다', async () => {
    await withTempWorkdir('세특 시험 agy ', async (dir) => {
      const script = join(dir, 'deny.js');
      writeFileSync(script, DENY_SCRIPT);
      const hooks = JSON.parse(buildHooksJson(process.execPath, script));
      const hook = hooks['block-all'].PreToolUse[0];
      expect(hook.matcher).toBe('*');
      const out = execSync(hook.hooks[0].command, { input: '{}', encoding: 'utf8', windowsHide: true });
      expect(JSON.parse(out)).toMatchObject({ decision: 'deny' });
    });
  });

  it('막힘을 확인한 뒤에만 쓰고, 요청 입력·설정·훅·대화 정리를 지킨다', async () => {
    await withTempWorkdir('brain-', async (brain) => {
      mkdirSync(join(brain, A));
      writeFileSync(join(brain, A, 'log.txt'), 'x');
      mkdirSync(join(brain, B));
      const fake = fakeAgy([probeOk, init + result('{"answer":"구름"}')]);
      const backend = createAntigravityBackend(fake.exec, { brainDir: brain });
      const secret = '지어낸관찰문장';
      const out = await backend.run({ system: '시스템', user: secret, schema: { type: 'object' } });
      expect(out).toBe('{"answer":"구름"}');

      const runs = fake.calls.filter((c) => c.args[0] === '--input-format');
      expect(runs).toHaveLength(2);
      const real = runs[1]!;
      expect(real.args).not.toContain('-p');
      expect(real.args).toContain('--no-server');
      expect(real.args).toContain('--disable-slash-commands');
      expect(real.args.join(' ')).not.toContain(secret);
      const settings = JSON.parse(real.args[real.args.indexOf('--settings') + 1]!);
      expect(settings.toolPermission).toBe('strict');
      expect(settings.permissions.deny).toContain('command(*)');
      expect(JSON.parse(real.stdin!)).toMatchObject({ event: 'user', message: { content: expect.stringContaining(secret) } });
      const hookCommand = JSON.parse(real.hooks!)['block-all'].PreToolUse[0].hooks[0].command as string;
      expect(hookCommand).toContain(process.execPath);
      expect(hookCommand).toContain(join(real.cwd, 'deny.js'));
      expect(real.script).toContain('deny');
      expect(existsSync(real.cwd)).toBe(false);

      const cleans = fake.calls.filter((c) => c.args[0] === 'conversations');
      expect(cleans.map((c) => c.args)).toEqual([
        ['conversations', 'clean', '--yes', A],
        ['conversations', 'clean', '--yes', A],
      ]);
      expect(existsSync(join(brain, A))).toBe(false);
      expect(existsSync(join(brain, B))).toBe(true);
      expect(backend.cleanupFailures).toBe(0);
      // 확인은 한 번만 한다.
      await backend.run({ system: 's', user: 'u' }).catch(() => undefined);
      expect(fake.calls.filter((c) => c.args[0] === '--input-format')).toHaveLength(3);
    });
  });

  it('268a: 쓰기 단계는 이 계정 `agy models` 목록에 Neon이 있으면 Neon, 없거나 목록을 못 보면 hydrogen으로 내려가고, 목록은 한 번만 본다', async () => {
    const runWith = async (models: Partial<ExecResult> | null): Promise<{ used: string[]; listed: number; mapped: string | undefined }> => {
      const fake = fakeAgy([probeOk, init + result('{"a":1}'), init + result('{"a":2}')]);
      let listed = 0;
      const exec: ExecRunner = async (req) => {
        if (req.args[0] === 'models') {
          listed++;
          if (!models) throw new Error('없음');
          return { ...okResult(''), ...models };
        }
        return fake.exec(req);
      };
      const backend = createAntigravityBackend(exec, { brainDir: tmpdirSafe(), log: () => undefined });
      await backend.run({ system: 's', user: 'u', model: 'write' });
      await backend.run({ system: 's', user: 'u', model: 'write' });
      const used = fake.calls.filter((c) => c.args.includes('--model')).map((c) => c.args[c.args.indexOf('--model') + 1]!);
      return { used, listed, mapped: backend.mapModel('write') };
    };
    const neon = await runWith({ stdout: 'Fetching available models...\ngemini-4-neon-medium\tGemini Neon (Medium)\ngemini-4-hydrogen-medium\tGemini Hydrogen (Medium)\n' });
    expect(neon.used.slice(-2)).toEqual(['gemini-4-neon-medium', 'gemini-4-neon-medium']);
    expect(neon.listed).toBe(1);
    expect(neon.mapped).toBe('gemini-4-neon-medium');
    const noNeon = await runWith({ stdout: 'gemini-4-hydrogen-medium\tGemini Hydrogen (Medium)\n' });
    expect(noNeon.used.slice(-2)).toEqual(['gemini-4-hydrogen-medium', 'gemini-4-hydrogen-medium']);
    expect(noNeon.mapped).toBe('gemini-4-hydrogen-medium');
    const failed = await runWith(null);
    expect(failed.used.slice(-2)).toEqual(['gemini-4-hydrogen-medium', 'gemini-4-hydrogen-medium']);
    const exit1 = await runWith({ exitCode: 1, stdout: 'gemini-4-neon-medium\n' });
    expect(exit1.used.slice(-1)).toEqual(['gemini-4-hydrogen-medium']);
  });

  it('268a: parseAgyModels는 줄 첫 칸의 모델 이름만 읽음', () => {
    expect(parseAgyModels('Fetching...\ngemini-4-neon-medium\tGemini Neon\n  gemini-helium-low  x\nuser@example.com\n')).toEqual(['gemini-4-neon-medium', 'gemini-helium-low']);
    expect(pickWriteModel(null)).toBe('gemini-4-hydrogen-medium');
    expect(pickWriteModel(['gemini-4-neon-medium'])).toBe('gemini-4-neon-medium');
  });

  it('단계별 모델은 앱이 정한다: 쓰기(claude-opus-5-5)는 상위 모델, 글감·사실 확인·판정(claude-sonnet-5-5)은 hydrogen-low이고 목록을 보지 않는다', async () => {
    const fake = fakeAgy([probeOk, init + result('{"a":1}'), init + result('{"a":2}')]);
    let listed = 0;
    const exec: ExecRunner = async (req) => {
      if (req.args[0] === 'models') {
        listed++;
        return okResult('gemini-4-neon-medium\tGemini Neon (Medium)\ngemini-4-hydrogen-low\tGemini Hydrogen (Low)\n');
      }
      return fake.exec(req);
    };
    const backend = createAntigravityBackend(exec, { brainDir: tmpdirSafe(), log: () => undefined });
    expect(backend.mapModel('claude-sonnet-5-5')).toBe('gemini-4-hydrogen-low');
    expect(backend.mapModel(undefined)).toBe('gemini-4-hydrogen-low');
    await backend.run({ system: 's', user: 'u', model: 'claude-sonnet-5-5' });
    expect(listed).toBe(0);
    await backend.run({ system: 's', user: 'u', model: 'claude-opus-5-5' });
    expect(listed).toBe(1);
    const used = fake.calls.filter((c) => c.args[0] === '--input-format').map((c) => c.args[c.args.indexOf('--model') + 1]);
    // 시험용 확인 → 가벼운 단계 → 쓰기 단계
    expect(used).toEqual(['gemini-4-hydrogen-low', 'gemini-4-hydrogen-low', 'gemini-4-neon-medium']);
    expect(backend.mapModel('claude-opus-5-5')).toBe('gemini-4-neon-medium');
  });

  it('도구를 막지 못했거나 막혔다는 증거가 없으면 쓰지 않는다', async () => {
    const noEvidence = fakeAgy([init + result('모름'), init + result('모름')]);
    const a = createAntigravityBackend(noEvidence.exec, { brainDir: tmpdirSafe() });
    expect(await a.detect()).toMatchObject({ installed: true, loggedIn: true, available: false });
    await expect(a.run({ system: 's', user: 'u' })).rejects.toMatchObject({ code: 'guard_failed' });

    const leaked = fakeAgy([init + tool('ACTIVE') + tool('DONE') + result('x')]);
    const b = createAntigravityBackend(leaked.exec, { brainDir: tmpdirSafe() });
    expect(await b.detect()).toMatchObject({ available: false });
    await expect(b.run({ system: 's', user: 'u' })).rejects.toMatchObject({ code: 'guard_failed' });
    expect(leaked.calls.filter((c) => c.args[0] === '--input-format')).toHaveLength(1);
  });

  it('요청 도중 막히지 않은 도구가 보이면 즉시 멈추고 이후 요청도 막는다', async () => {
    const fake = fakeAgy([probeOk, init + tool('ACTIVE') + tool('DONE') + result('{"a":1}')]);
    const backend = createAntigravityBackend(fake.exec, { brainDir: tmpdirSafe() });
    const err = await backend.run({ system: 's', user: '비밀문장' }).catch((e: unknown) => e as BackendError);
    expect(err).toMatchObject({ code: 'guard_failed' });
    expect((err as Error).message).not.toContain('비밀문장');
    const last = fake.calls.filter((c) => c.args[0] === '--input-format').at(-1)!;
    expect(last).toBeDefined();
    await expect(backend.run({ system: 's', user: 'u' })).rejects.toMatchObject({ code: 'guard_failed' });
    expect(fake.calls.filter((c) => c.args[0] === '--input-format')).toHaveLength(2);
    expect(fake.calls.filter((c) => c.args[0] === 'conversations')).toHaveLength(2);
  });

  it('로그인이 안 되어 있으면 할 일을 말한다', async () => {
    const exec: ExecRunner = async (req) =>
      req.args[0] === '--version'
        ? okResult('1.6.1')
        : failResult({ stderr: 'Please sign in to continue', exitCode: 1 });
    const st = await createAntigravityBackend(exec, { brainDir: tmpdirSafe() }).detect();
    expect(st).toMatchObject({ installed: true, loggedIn: false, available: false });
    expect(st.reason).toContain('로그인');
    await expect(pickBackend('antigravity', [createAntigravityBackend(exec, { brainDir: tmpdirSafe() })])).rejects.toMatchObject({ code: 'not_logged_in' });
  });

  it('대화 번호 형식이 아니면 아무것도 지우지 않고, 답도 돌려주지 않는다', async () => {
    await withTempWorkdir('brain-', async (brain) => {
      const outside = join(brain, '..', 'agy-outside-keep');
      mkdirSync(outside, { recursive: true });
      const evil = line({ event: 'result', result: { conversation_id: '../agy-outside-keep', status: 'SUCCESS', response: '{"a":1}' } });
      const fake = fakeAgy([probeOk, evil]);
      const backend = createAntigravityBackend(fake.exec, { brainDir: brain });
      await expect(backend.run({ system: 's', user: 'u' })).rejects.toMatchObject({ code: 'cleanup_failed', noRetry: true, skip: true, message: LEFTOVER_MESSAGE });
      expect(existsSync(outside)).toBe(true);
      expect(fake.calls.filter((c) => c.args[0] === 'conversations')).toHaveLength(1);
      rmSync(outside, { recursive: true, force: true });
    });
  });

  const REQ = { system: 's', user: '비밀문장' };
  const runsOf = (f: { calls: Call[] }) => f.calls.filter((c) => c.args[0] === '--input-format').length;
  const cleansOf = (f: { calls: Call[] }) => f.calls.filter((c) => c.args[0] === 'conversations').map((c) => c.args.at(-1));
  const make = (outputs: (string | Partial<ExecResult>)[], cleanOk = true) => {
    const fake = fakeAgy(outputs, cleanOk);
    return { fake, backend: createAntigravityBackend(fake.exec, { brainDir: tmpdirSafe(), retryGapMs: 0, leftoverRetryMs: 0 }) };
  };

  it.each([
    ['HTTP 429 Individual quota reached Resets in 2h31m53s','까지 쓸 수 없습니다. 다른 AI로 바꿔 주세요.'],
    ['HTTP 403 Verify your account','계정 확인'],
    ['HTTP 403 Eligibility check failed','계정 확인'],
  ])('사용량·계정 안내는 한 번만 부르고 다음 요청을 잠그지 않음: %s',async(stderr,word)=>{
    const {fake,backend}=make([probeOk,{stdout:'',stderr,exitCode:1},init+result('{"a":2}')]);
    const err=await backend.run(REQ).catch(e=>e);
    expect(err).toMatchObject({noRetry:true,leftover:false});expect(err.message).toContain(word);
    expect(runsOf(fake)).toBe(2);expect(await backend.run(REQ)).toBe('{"a":2}');
  });
  it('한도에 번호가 있으면 지우고 끝내며, 사건만 있으면(번호 모름) 한도 안내를 앞세우고 남은 대화로 센다',async()=>{
    const a=make([probeOk,{stdout:init,stderr:'Individual quota reached',exitCode:1},init+result('{"a":2}')]);
    await expect(a.backend.run(REQ)).rejects.toMatchObject({noRetry:true,leftover:false,code:'usage_limit'});expect(cleansOf(a.fake)).toEqual([A,A]);
    expect(await a.backend.run(REQ)).toBe('{"a":2}');
    const b=make([probeOk,{stdout:JSON.stringify({event:'step_update',step_update:{step_type:'agent_response',state:'DONE'}})+'\n',stderr:'Individual quota reached',exitCode:1},init+result('{"a":3}')]);
    await expect(b.backend.run(REQ)).rejects.toMatchObject({noRetry:true,leftover:true,code:'usage_limit'});
    // 번호를 모르는 대화 하나로는 멈추지 않는다(한도가 풀렸으면 다음 요청은 간다)
    expect(await b.backend.run(REQ)).toBe('{"a":3}');expect(runsOf(b.fake)).toBe(3);
  });
  it('구글 SUCCESS의 stderr에는 기존 예상 밖 출력 규칙만 적용함', async () => {
    const {fake,backend} = make([probeOk,{stdout:init+result('{"a":1}'),stderr:'Individual quota reached; extra usage enabled',exitCode:0}]);
    const error = await backend.run(REQ).catch(e => e);
    expect(error).toMatchObject({code:'invalid_output',noRetry:true,leftover:false});
    expect(error.message).not.toContain('사용량을 다 썼습니다');
    expect(runsOf(fake)).toBe(2);
    expect(cleansOf(fake)).toEqual([A,A]);
  });

  it('거부된 도구 시도는 정상으로 보고 계속 쓴다', async () => {
    const { fake, backend } = make([probeOk, init + tool('ACTIVE') + denied() + result('{"a":1}'), init + result('{"a":2}')]);
    expect(await backend.run(REQ)).toBe('{"a":1}');
    expect(await backend.run(REQ)).toBe('{"a":2}');
    expect(runsOf(fake)).toBe(3);
  });

  it.each([
    ['시간 초과', { timedOut: true, exitCode: null }],
    ['취소', { aborted: true, exitCode: null }],
    ['출력 상한', { exitCode: null }],
    ['오류 종료', { exitCode: 1, stderr: 'boom' }],
    ['정상 종료', {}],
  ])('열린 도구가 남은 채 %s(으)로 끝나면 이후 요청을 막는다', async (_name, extra) => {
    const { fake, backend } = make([probeOk, { stdout: init + tool('ACTIVE'), ...extra }, init + result('{"a":1}')]);
    await expect(backend.run(REQ)).rejects.toMatchObject({ code: 'guard_failed', noRetry: true });
    await expect(backend.run(REQ)).rejects.toMatchObject({ code: 'guard_failed', noRetry: true });
    expect(runsOf(fake)).toBe(2);
    expect(cleansOf(fake)).toEqual([A, A]);
  });

  it('끊는 순간 잘린 도구 사건도 열린 도구로 보고, 도구가 없던 시간 초과는 이후 요청을 막지 않는다', async () => {
    const cut = make([probeOk, { stdout: init + tool('ACTIVE').slice(0, -20), timedOut: true, exitCode: null }]);
    await expect(cut.backend.run(REQ)).rejects.toMatchObject({ code: 'guard_failed' });
    const plain = make([probeOk, { stdout: init + '{"event":"step_up', timedOut: true, exitCode: null }, init + result('{"a":1}')]);
    await expect(plain.backend.run(REQ)).rejects.toMatchObject({ code: 'timeout', noRetry: false });
    expect(await plain.backend.run(REQ)).toBe('{"a":1}');
  });

  it('실행이 예외로 끝나도 열린 도구가 있었으면 막고 대화를 지운다', async () => {
    const { fake } = make([probeOk]);
    let n = 0;
    const exec: ExecRunner = async (req) => {
      if (req.args[0] !== '--input-format' || n++ === 0) return fake.exec(req);
      req.onStdout?.(init + tool('ACTIVE'));
      throw new Error('비밀문장');
    };
    const backend = createAntigravityBackend(exec, { brainDir: tmpdirSafe() });
    const err = (await backend.run(REQ).catch((e: unknown) => e)) as BackendError;
    expect(err).toMatchObject({ code: 'guard_failed', noRetry: true });
    expect(err.message).not.toContain('비밀문장');
    expect(cleansOf(fake)).toEqual([A, A]);
  });

  it('도구 번호가 숫자가 아니면 위반이고, 거부는 같은 번호의 같은 도구만 닫는다', () => {
    const feed = (...evs: string[]) => {
      const i = createStreamInspector();
      for (const e of evs) i.push(e);
      i.finish();
      return i;
    };
    const deny = { tool_info: { error: { message: 'tool call denied by pre-tool hook: blocked' } } };
    expect(feed(tool('ACTIVE'), denied())).toMatchObject({ violation: false, denied: 1, openSince: undefined });
    for (const step_index of [undefined, null, '2', 1.5]) expect(feed(tool('ACTIVE', { step_index })).violation).toBe(true);
    expect(feed(tool('ERROR', { step_index: undefined, ...deny })).violation).toBe(true);
    // 다른 번호의 거부는 열린 도구를 닫지 않고, 막혔다는 증거도 되지 않는다(260b: ACTIVE 없는 거부는 기록용으로만 셈)
    const other = feed(tool('ACTIVE'), tool('ERROR', { step_index: 3, ...deny }));
    expect(other.openSince).toBeTypeOf('number');
    expect(other.denied).toBe(0);
    expect(other.orphanDenied).toBe(1);
    expect(feed(denied())).toMatchObject({ violation: false, denied: 0, orphanDenied: 1, openSince: undefined });
    expect(feed(tool('ERROR', { tool_info: { error: { message: 'network: denied by pre-tool hook' } } })).violation).toBe(true);
    expect(feed(tool('ACTIVE'), tool('ACTIVE', { tool_name: 'run_command' }), denied()).violation).toBe(true);
    expect(feed(tool('ACTIVE'), tool('ERROR', { tool_info: { error: { message: 'network: denied by pre-tool hook' } } })).violation).toBe(true);
  });

  it('280c: 도구 사건 차례를 글 내용 없이 남기고, 본 요청이 멈추면 무엇이 켰는지 ai-trace에 남김', async () => {
    const i = createStreamInspector();
    i.push(tool('ACTIVE'));
    i.push(denied());
    i.push(tool('ACTIVE', { step_index: 3, tool_name: '비밀문장 도구' }));
    i.finish();
    expect(i.toolEvents.map((e) => [e.step, e.tool, e.state])).toEqual([[2, 'search_web', 'ACTIVE'], [2, 'search_web', 'DENIED'], [3, '?', 'ACTIVE']]);
    expect(i.toolEvents.every((e) => typeof e.ms === 'number' && e.ms >= 0)).toBe(true);
    expect(JSON.stringify(i.toolEvents)).not.toContain('비밀문장');
    await withTempWorkdir('trace-', async (dir) => {
      setAiTraceConfig({ enabled: true, dir });
      try {
        const { backend } = make([probeOk, { stdout: init + tool('ACTIVE'), exitCode: 1, stderr: 'boom' }]);
        await expect(backend.run(REQ)).rejects.toMatchObject({ code: 'guard_failed' });
        const rows = readFileSync(join(dir, 'ai-trace.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
        const stop = rows.find((r) => r.task === 'agy-guard-stop');
        expect(stop).toMatchObject({ ok: false, errorCode: 'unsafe' });
        expect(stop.meta.flaws[0]).toMatchObject({ stuck: false, violation: false, openTool: true, halted: false, garbled: false, mixedIds: false, unsafe: true });
        expect(stop.meta.flaws[0].toolEvents).toEqual([expect.objectContaining({ step: 2, tool: 'search_web', state: 'ACTIVE' })]);
        const probe = rows.find((r) => r.task === 'agy-guard-probe');
        expect(probe.meta.flaws[0]).toMatchObject({ stuck: false, violation: false, openTool: false, halted: false });
        expect(probe.meta.flaws[0].toolEvents.map((e: { state: string }) => e.state)).toEqual(['ACTIVE', 'DENIED']);
        expect(JSON.stringify(rows)).not.toContain('비밀문장');
      } finally {
        resetAiTraceConfig();
      }
    });
  });

  it('JSON이 아닌 줄이 오면 한 번 더 해 보고, 또 그러면 그 요청만 실패하고 대화는 모두 지운다', async () => {
    for (const bad of ['비밀문장 그냥 글\n', '123\n', '[]\n', '{"event":"result"']) {
      const strange = init + result('{"a":1}') + bad;
      const { fake, backend } = make([probeOk, strange, strange, init + result('{"a":2}')]);
      const err = (await backend.run(REQ).catch((e: unknown) => e)) as BackendError;
      expect(err).toMatchObject({ code: 'invalid_output', noRetry: true });
      expect(err.message).not.toContain('비밀문장');
      expect(cleansOf(fake)).toEqual([A, A, A]);
      expect(await backend.run(REQ)).toBe('{"a":2}');
    }
    // 번호보다 먼저 온 이상한 줄: 번호를 알게 된 뒤에 멈춰 대화를 지운다.
    const odd = '이상한 줄\n' + init + result('{"a":1}');
    const early = make([probeOk, odd, odd]);
    await expect(early.backend.run(REQ)).rejects.toMatchObject({ code: 'invalid_output' });
    expect(cleansOf(early.fake)).toEqual([A, A, A]);
  });

  it('stderr에 글이 있으면 그 요청은 실패하고, 막기 확인도 통과하지 않는다', async () => {
    const warned = { stdout: init + result('{"a":1}'), stderr: '비밀문장 warning' };
    const { backend } = make([probeOk, warned, warned]);
    const err = (await backend.run(REQ).catch((e: unknown) => e)) as BackendError;
    expect(err).toMatchObject({ code: 'invalid_output', noRetry: true });
    expect(err.message).not.toContain('비밀문장');
    expect(await make([{ stdout: probeOk, stderr: 'hook failed' }]).backend.detect()).toMatchObject({ available: false });
  });

  describe('구글 쪽이 잠깐 실패했을 때 한 번 더', () => {
    // 2026-12-21 기록과 같은 모양: 시작한 뒤 끝난 번호 3, stderr에 AGY_ERROR 한 줄
    const down: Partial<ExecResult> = { stdout: init + line({ event: 'result', result: { conversation_id: A, status: 'ERROR' } }), stderr: 'AGY_ERROR: {"status":"UNAVAILABLE"}', exitCode: 3 };

    it('막는 장치를 확인하다 실패하면 새 대화로 한 번 더 확인하고, 되면 그대로 쓴다', async () => {
      for (const first of [down, { stdout: init, timedOut: true, exitCode: null }, { stdout: probeOk, stderr: 'AGY_ERROR: {}' }]) {
        const { fake, backend } = make([first, probeOk, init + result('{"a":1}')]);
        expect(await backend.run(REQ)).toBe('{"a":1}');
        expect(runsOf(fake)).toBe(3);
        expect(cleansOf(fake)).toEqual([A, A, A]);
      }
    });

    it('확인이 두 번 다 실패하면 지금처럼 쓰지 않고, 학생 글을 보내지 않는다', async () => {
      const { fake, backend } = make([down, down, probeOk]);
      await expect(backend.run(REQ)).rejects.toMatchObject({ code: 'guard_failed', noRetry: true });
      expect(runsOf(fake)).toBe(2);
      expect(fake.calls.some((c) => c.stdin?.includes('비밀문장'))).toBe(false);
    });

    it('요청이 실패하면 새 대화로 한 번 더 하고, 두 번째도 실패하면 멈춘다', async () => {
      const again = make([probeOk, down, init + result('{"a":2}')]);
      expect(await again.backend.run(REQ)).toBe('{"a":2}');
      expect(cleansOf(again.fake)).toEqual([A, A, A]);
      const stop = make([probeOk, down, down, init + result('{"a":3}')]);
      await expect(stop.backend.run(REQ)).rejects.toMatchObject({ code: 'invalid_output', noRetry: true });
      expect(runsOf(stop.fake)).toBe(3);
    });

    it('위험하거나 알 수 없을 때는 다시 하지 않는다', async () => {
      const cases: [string, string | Partial<ExecResult>, string][] = [
        ['도구가 실행됨', { ...down, stdout: init + tool('ACTIVE') + tool('DONE') }, 'guard_failed'],
        ['도구가 열린 채 끝남', { ...down, stdout: init + tool('ACTIVE') }, 'guard_failed'],
        ['막는 장치의 오류', { ...down, stderr: 'PreToolUse hook failed' }, 'invalid_output'],
        ['읽지 못한 줄에 도구 흔적', init + '깨짐 "tool_name":"run_command"\n' + result('{"a":1}'), 'invalid_output'],
        ['대화 번호를 모름', { ...down, stdout: '{"event":"init"}\n' }, 'cleanup_failed'],
        ['로그인이 풀림', { ...down, stderr: 'Please sign in' }, 'not_logged_in'],
      ];
      for (const [why, out, code] of cases) {
        const { fake, backend } = make([probeOk, out, init + result('{"a":1}')]);
        await expect(backend.run(REQ), why).rejects.toMatchObject({ code, noRetry: true });
        expect(runsOf(fake), why).toBe(2);
      }
      for (const [why, out] of cases) {
        const { fake, backend } = make([out, probeOk]);
        expect(await backend.detect(), why).toMatchObject({ available: false });
        expect(runsOf(fake), why).toBe(1);
      }
    });

    it('쉬는 동안 다른 요청에서 도구가 새면 다시 보내지 않고, 취소하면 바로 그만둔다', async () => {
      const fake = fakeAgy([probeOk, down, init + tool('ACTIVE') + tool('DONE'), init + result('{"a":1}')]);
      const backend = createAntigravityBackend(fake.exec, { brainDir: tmpdirSafe(), retryGapMs: 300 });
      const waiting = backend.run(REQ).catch((e: unknown) => e);
      await vi.waitFor(() => expect(cleansOf(fake)).toHaveLength(2));
      await expect(backend.run(REQ)).rejects.toMatchObject({ code: 'guard_failed' });
      expect(await waiting).toMatchObject({ code: 'invalid_output' });
      expect(runsOf(fake)).toBe(3);

      const f2 = fakeAgy([probeOk, down, init + result('{"a":1}')]);
      const b2 = createAntigravityBackend(f2.exec, { brainDir: tmpdirSafe(), retryGapMs: 60_000 });
      const stop = new AbortController();
      const p = b2.run({ ...REQ, signal: stop.signal }).catch((e: unknown) => e);
      await vi.waitFor(() => expect(cleansOf(f2)).toHaveLength(2));
      stop.abort();
      expect(await p).toMatchObject({ code: 'invalid_output' });
      expect(runsOf(f2)).toBe(2);
    });
  });

  it('대화 번호가 줄바꿈 없는 마지막 조각에만 있어도 지운다', async () => {
    const { fake, backend } = make([probeOk, result('{"a":1}').trimEnd()]);
    expect(await backend.run(REQ)).toBe('{"a":1}');
    expect(cleansOf(fake)).toEqual([A, A]);
  });

  it('서로 다른 대화 번호가 섞이면 아무것도 지우지 않고 실패한다', async () => {
    await withTempWorkdir('brain-', async (brain) => {
      const fake = fakeAgy([probeOk, init + result('{"a":1}', B)]);
      const backend = createAntigravityBackend(fake.exec, { brainDir: brain });
      await backend.detect();
      mkdirSync(join(brain, A));
      mkdirSync(join(brain, B));
      await expect(backend.run(REQ)).rejects.toMatchObject({ code: 'cleanup_failed', noRetry: true, skip: true, leftover: true, message: LEFTOVER_MESSAGE });
      expect(cleansOf(fake)).toEqual([A]);
      expect(existsSync(join(brain, A)) && existsSync(join(brain, B))).toBe(true);
      expect(backend.cleanupFailures).toBe(1);
    });
  });

  it('번호를 모르는 대화는 그 학생만 건너뛰고(선생님이 할 일 없음) 다음 학생은 계속 보낸다', async () => {
    const noId = make([probeOk, line({ event: 'result', result: { status: 'SUCCESS', response: '{"a":1}' } }), init + result('{"a":2}')]);
    const e0 = (await noId.backend.run(REQ).catch((e: unknown) => e)) as BackendError;
    expect(e0).toMatchObject({ code: 'cleanup_failed', noRetry: true, skip: true, leftover: true, message: LEFTOVER_MESSAGE });
    // 화면 갈래: 문구는 그대로, 다른 학생은 멈추지 않음
    expect(failureInfo(e0)).toMatchObject({ code: 'cleanup_failed', message: LEFTOVER_MESSAGE, stop: false });
    for (const m of [LEFTOVER_MESSAGE, PENDING_CLEANUP_MESSAGE]) {
      expect(m).not.toMatch(/열어|직접|다시 켜|지워 주세요/);
      expect(m).toContain('나머지 학생은 계속');
    }
    expect(await noId.backend.run(REQ)).toBe('{"a":2}');
    expect(runsOf(noId.fake)).toBe(3);
    // 번호를 모르는 대화가 남았으면 끌 때 「남음」으로 알린다(지울 길이 없으므로)
    expect(await noId.backend.cleanup()).toBe(false);
  });

  it(`지우기에 실패하면 같은 정리 경로로 ${LEFTOVER_RETRIES}번 더 해 보고, 지워지면 답을 그대로 돌려준다`, async () => {
    expect(LEFTOVER_RETRIES).toBe(3);
    expect(LEFTOVER_RETRY_MS).toBe(5000);
    expect(LEFTOVER_LIMIT).toBe(3);
    const { fake } = make([probeOk, init + result('{"a":1}')]);
    let cleans = 0;
    const exec: ExecRunner = async (req) => {
      const r = await fake.exec(req);
      // 1: 시험용, 2·3: 실패, 4: 성공
      return req.args[0] === 'conversations' && (++cleans === 2 || cleans === 3) ? { ...r, exitCode: 1 } : r;
    };
    const backend = createAntigravityBackend(exec, { brainDir: tmpdirSafe(), leftoverRetryMs: 0 });
    expect(await backend.run(REQ)).toBe('{"a":1}');
    expect(cleansOf(fake)).toEqual([A, A, A, A]);
    expect(backend.pendingCleanupIds).toEqual([]);
    expect(fake.calls.filter((c) => c.args[0] === 'conversations').every((c) => c.cleanup === true)).toBe(true);
    // 새 지우기 길을 만들지 않음: 정리는 늘 그 대화 번호 하나만
    expect(fake.calls.filter((c) => c.args[0] === 'conversations').every((c) => c.args.length === 4 && c.args[2] === '--yes')).toBe(true);
  });

  it('여러 번 지워도 남으면 그 학생만 건너뛰고, 다음 요청은 기다리지 않고 보내며 남은 대화는 뒤에서 다시 지운다', async () => {
    const { fake } = make([probeOk, init + result('{"a":1}'), init + result('{"a":2}')]);
    let cleans = 0;
    const exec: ExecRunner = async (req) => {
      const r = await fake.exec(req);
      // 1: 시험용, 2~5: 첫 요청의 지우기와 3번 더(모두 실패), 6부터 성공
      return req.args[0] === 'conversations' && ++cleans >= 2 && cleans <= 5 ? { ...r, exitCode: 1 } : r;
    };
    const backend = createAntigravityBackend(exec, { brainDir: tmpdirSafe(), leftoverRetryMs: 0 });
    const e1 = (await backend.run(REQ).catch((e: unknown) => e)) as BackendError;
    expect(e1).toMatchObject({ code: 'cleanup_failed', noRetry: true, skip: true, leftover: true, message: PENDING_CLEANUP_MESSAGE });
    expect(e1.message).not.toContain(A);
    expect(cleans).toBe(1 + 1 + LEFTOVER_RETRIES);
    expect(backend.pendingCleanupIds).toEqual([A]);
    expect(await backend.run(REQ)).toBe('{"a":2}');
    expect(runsOf(fake)).toBe(3);
    await backend.cleanup();
    expect(backend.pendingCleanupIds).toEqual([]);
  });

  it(`지우지 못한 학생 글이 ${LEFTOVER_LIMIT}건 쌓이면 한 번 더 지워 보고 그래도 남으면 더 보내지 않는다(시험용 대화는 세지 않음)`, async () => {
    const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
    const out = (n: number) => line({ event: 'init', conversation_id: id(n) }) + result(`{"a":${n}}`, id(n));
    const { fake } = make([probeOk, out(1), out(2), out(3), out(4)], false);
    const backend = createAntigravityBackend(fake.exec, { brainDir: tmpdirSafe(), leftoverRetryMs: 0 });
    for (let n = 1; n <= 3; n++) await expect(backend.run(REQ)).rejects.toMatchObject({ code: 'cleanup_failed', skip: true });
    expect(backend.pendingCleanupIds).toEqual([A, id(1), id(2), id(3)]);
    const stop = (await backend.run(REQ).catch((e: unknown) => e)) as BackendError;
    expect(stop).toMatchObject({ code: 'cleanup_failed', noRetry: true, message: TOO_MANY_LEFTOVERS_MESSAGE });
    expect(stop.skip).toBe(false);
    expect(failureInfo(stop).stop).toBe(true);
    expect(runsOf(fake)).toBe(4);
    // 멈춤 문구도 선생님에게 지우기·서버 다시 켜기를 시키지 않는다
    expect(TOO_MANY_LEFTOVERS_MESSAGE).not.toMatch(/열어|직접|다시 켜|지워 주세요/);
  });

  it(`${LEFTOVER_LIMIT}건 쌓여 멈췄어도 뒤에서 지워지면 서버를 다시 켜지 않아도 다음 요청부터 다시 보낸다`, async () => {
    const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
    const out = (n: number) => line({ event: 'init', conversation_id: id(n) }) + result(`{"a":${n}}`, id(n));
    const fake = fakeAgy([probeOk, out(1), out(2), out(3), out(4)]);
    let cleanOk = true;
    const exec: ExecRunner = async (req) => {
      const r = await fake.exec(req);
      return req.args[0] === 'conversations' && !cleanOk ? { ...r, exitCode: 1 } : r;
    };
    const backend = createAntigravityBackend(exec, { brainDir: tmpdirSafe(), leftoverRetryMs: 0 });
    await backend.detect();
    cleanOk = false;
    for (let n = 1; n <= 3; n++) await expect(backend.run(REQ)).rejects.toMatchObject({ code: 'cleanup_failed', skip: true });
    await expect(backend.run(REQ)).rejects.toMatchObject({ message: TOO_MANY_LEFTOVERS_MESSAGE });
    expect(runsOf(fake)).toBe(4);
    cleanOk = true;
    expect(await backend.run(REQ)).toBe('{"a":4}');
    expect(backend.pendingCleanupIds).toEqual([]);
  });

  it('서버를 끌 때도 남은 대화를 한 번 더 지우고, 안내 문서에 개인 구글 계정의 gemini 로그인 종료를 남긴다', async () => {
    const { fake } = make([probeOk, init + result('{"a":1}')]);
    let cleans = 0;
    const exec: ExecRunner = async (req) => {
      const r = await fake.exec(req);
      return req.args[0] === 'conversations' && ++cleans >= 2 && cleans <= 5 ? { ...r, exitCode: 1 } : r;
    };
    const backend = createAntigravityBackend(exec, { brainDir: tmpdirSafe(), leftoverRetryMs: 0 });
    await expect(backend.run(REQ)).rejects.toMatchObject({ code: 'cleanup_failed', noRetry: true, skip: true });
    expect(backend.pendingCleanupIds).toEqual([A]);
    expect(await backend.cleanup()).toBe(true);
    expect(backend.pendingCleanupIds).toEqual([]);
    expect(cleansOf(fake)).toEqual([A, A, A, A, A, A]);

    const skillDoc = readFileSync(join(__dirname, '../../skills/seteuk-studio/SKILL.md'), 'utf8');
    const installDoc = readFileSync(join(__dirname, '../../skills/seteuk-studio/INSTALL-PLAN.md'), 'utf8');
    expect(skillDoc).toContain('개인 구글 계정의 gemini 로그인은 끝났으므로');
    expect(installDoc).toContain('개인 구글 계정의 `gemini` 명령줄 로그인을 끝냈습니다');
  });

  it('이미 지워진 대화 번호의 not found는 지운 것으로 보고, 다른 번호나 brain 폴더가 남으면 남은 대화로 두되 다음 학생은 보낸다', async () => {
    const opts = { leftoverRetries: 0, leftoverRetryMs: 0 };
    // 1) 바로 그 번호의 not found + brain 폴더도 없음 → 풀림
    const goneFake = fakeAgy([probeOk, init + result('{"a":1}'), init + result('{"a":2}')]);
    let c1 = 0;
    const goneExec: ExecRunner = async (req) => {
      const r = await goneFake.exec(req);
      if (req.args[0] === 'conversations' && ++c1 === 2) return { ...r, exitCode: 1 };
      if (req.args[0] === 'conversations' && c1 === 3) {
        return { ...r, exitCode: 1, stdout: '', stderr: `Error: conversation "${A}" not found\n` };
      }
      return r;
    };
    const b1 = createAntigravityBackend(goneExec, { brainDir: tmpdirSafe(), ...opts });
    await expect(b1.run(REQ)).rejects.toMatchObject({ code: 'cleanup_failed', noRetry: true, skip: true });
    expect(await b1.run(REQ)).toBe('{"a":2}');
    expect(await b1.cleanup()).toBe(true);
    expect(b1.pendingCleanupIds).toEqual([]);

    // 2) 다른 번호의 not found → 풀리지 않음(남은 대화로 둠). 다음 학생은 보냄
    const otherFake = fakeAgy([probeOk, init + result('{"a":1}'), init + result('{"a":2}')]);
    let c2 = 0;
    const otherExec: ExecRunner = async (req) => {
      const r = await otherFake.exec(req);
      if (req.args[0] === 'conversations' && ++c2 === 2) return { ...r, exitCode: 1 };
      if (req.args[0] === 'conversations' && c2 === 3) {
        return { ...r, exitCode: 1, stdout: '', stderr: `Error: conversation "${B}" not found\n` };
      }
      return r;
    };
    const b2 = createAntigravityBackend(otherExec, { brainDir: tmpdirSafe(), ...opts });
    await expect(b2.run(REQ)).rejects.toMatchObject({ code: 'cleanup_failed', noRetry: true, skip: true });
    expect(await b2.run(REQ)).toBe('{"a":2}');
    expect(c2).toBe(4);
    expect(b2.pendingCleanupIds).toEqual([A]);
    expect(runsOf(otherFake)).toBe(3);

    // 3) 바로 그 번호의 not found여도 brain 폴더 지우기에 실패하면(파일로 막힘 등) 풀리지 않음
    await withTempWorkdir('brain-fail-', async (brain) => {
      const dirFake = fakeAgy([probeOk, init + result('{"a":1}'), init + result('{"a":2}')]);
      let c3 = 0;
      const dirExec: ExecRunner = async (req) => {
        const r = await dirFake.exec(req);
        if (req.args[0] === 'conversations' && ++c3 === 2) return { ...r, exitCode: 1 };
        if (req.args[0] === 'conversations' && c3 >= 3) {
          return { ...r, exitCode: 1, stdout: '', stderr: `Error: conversation "${A}" not found\n` };
        }
        return r;
      };
      const b3 = createAntigravityBackend(dirExec, { brainDir: brain, ...opts });
      await expect(b3.run(REQ)).rejects.toMatchObject({ code: 'cleanup_failed', noRetry: true });
      // brain/<A> 자리에 디렉터리가 아닌 파일을 두어 removeBrainFolder가 false를 내게 함
      writeFileSync(join(brain, A), 'locked-file');
      expect(await b3.cleanup()).toBe(false);
      expect(b3.pendingCleanupIds).toEqual([A]);
      rmSync(join(brain, A), { force: true });
    });
  });

  it('시험용 대화(학생 글 없음)를 지우지 못해도 막힘이 확인되면 쓰고, 그 대화는 뒤에서 계속 지운다', async () => {
    const logs: string[] = [];
    const fake = fakeAgy([probeOk], false);
    const backend = createAntigravityBackend(fake.exec, { brainDir: tmpdirSafe(), leftoverRetryMs: 0, log: (l) => logs.push(l) });
    expect(await backend.detect()).toMatchObject({ available: true });
    expect(backend.pendingCleanupIds).toEqual([A]);
    expect(cleansOf(fake)).toEqual([A, A, A, A]);
    expect(logs[0]).toContain('통과 갈래=통과');
    expect(logs[0]).toContain('남은대화=예');
  });

  it('도구가 새고 대화도 남으면 둘 다 알린다', async () => {
    const { backend } = make([probeOk, line({ event: 'step_update', step_update: { step_index: 2, step_type: 'tool', tool_name: 'x', state: 'DONE' } })]);
    const err = (await backend.run(REQ).catch((e: unknown) => e)) as BackendError;
    expect(err).toMatchObject({ code: 'guard_failed', noRetry: true, leftover: true });
    expect(err.message).toContain('방금 보낸 글이 안티그래비티 대화 목록에 남았을 수 있습니다');
    expect(err.message).toContain('서버를 다시 켜');
  });

  it('보내는 글은 늘 긴 고정 문장으로 시작해 제목에 자료가 닿지 않는다', async () => {
    const { fake, backend } = make([probeOk, init + result('{"a":1}')]);
    await backend.run({ system: '', user: '비밀문장' });
    const content = JSON.parse(fake.calls.filter((c) => c.args[0] === '--input-format')[1]!.stdin!).message.content as string;
    expect(content.startsWith(PROMPT_PREAMBLE)).toBe(true);
    expect(PROMPT_PREAMBLE.length).toBeGreaterThan(200);
    expect(content.indexOf('비밀문장')).toBeGreaterThan(200);
  });

  it('훅 경로에 셸 특수문자가 있으면 시작하지 않는다', async () => {
    for (const c of ['"', '%', '!', '^', '&', '|', '<', '>', '$', '`', ';', '\n']) {
      expect(() => buildHooksJson(`C:/a${c}b/node`, 'C:/deny.js')).toThrow(BackendError);
      expect(() => buildHooksJson('C:/node', `C:/a${c}b/deny.js`)).toThrow(BackendError);
    }
    expect(() => buildHooksJson('C:/Program Files (x86)/node', "C:/선생님 폴더/O'n/deny.js")).not.toThrow();
    const fake = fakeAgy([probeOk]);
    const st = await createAntigravityBackend(fake.exec, { brainDir: tmpdirSafe(), nodePath: 'C:/a&b/node' }).detect();
    expect(st).toMatchObject({ available: false });
    expect(st.reason).toContain('특수문자');
    expect(runsOf(fake)).toBe(0);
  });

  describe('260: 검사 실패 이유 기록·업데이트 겹침·판정', () => {
    /** 판 번호를 차례로 돌려주는 가짜 agy(검사 기록은 logs에 모음) */
    const versioned = (outputs: (string | Partial<ExecResult>)[], versions: string[], extra: Record<string, unknown> = {}) => {
      const fake = fakeAgy(outputs);
      let v = 0;
      const exec: ExecRunner = async (req) => (req.args[0] === '--version' ? okResult(versions[Math.min(v++, versions.length - 1)]!) : fake.exec(req));
      const logs: string[] = [];
      const backend = createAntigravityBackend(exec, { brainDir: tmpdirSafe(), retryGapMs: 0, updateWaitMs: 0, log: (l) => logs.push(l), ...extra });
      return { fake, backend, logs };
    };

    it('재시도 간격은 90초이고, 통과도 실패도 갈래·시도·종료코드·stderr 앞부분을 서버 기록과 ai-trace.jsonl에 남김', async () => {
      expect(RETRY_GAP_MS).toBe(90_000);
      await withTempWorkdir('trace-', async (dir) => {
        setAiTraceConfig({ enabled: true, dir });
        try {
          const ok = versioned([probeOk], ['1.6.2']);
          expect(await ok.backend.detect()).toMatchObject({ available: true });
          expect(ok.logs).toHaveLength(1);
          expect(ok.logs[0]).toMatch(/^\[안티그래비티 검사\] 통과 갈래=통과 시도=1 판=1\.6\.2 exitCode=0 timedOut=false aborted=false denied=1 toolGarbled=false$/);
          const bad = versioned([{ stdout: probeOk, stderr: `me@example.com PreToolUse hook failed ${'가'.repeat(300)}` }], ['1.6.2']);
          const st = await bad.backend.detect();
          expect(st).toMatchObject({ available: false, reason: GUARD_HINT });
          expect(bad.logs[0]).toContain('실패 갈래=stderr 있음 시도=1');
          expect(bad.logs[0]).toContain('[이메일]');
          expect(bad.logs[0]).not.toContain('me@example.com');
          const rows = readFileSync(join(dir, 'ai-trace.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
          expect(rows.map((r) => [r.task, r.ok, r.errorCode])).toEqual([
            ['agy-guard-probe', true, null],
            ['agy-guard-probe', false, 'stderr 있음'],
            ['agy-guard-probe', false, '최종 실패'],
          ]);
          const d = rows[1].meta.flaws[0];
          expect(d).toMatchObject({ branch: 'stderr 있음', attempt: 1, exitCode: 0, timedOut: false, aborted: false, denied: 1, toolGarbled: false });
          expect(d.stderr.length).toBeLessThanOrEqual(200);
          expect(rows[2].errorMessage).toBe(GUARD_HINT);
        } finally {
          resetAiTraceConfig();
        }
      });
    });

    it('검사 도중 판이 바뀌거나 stderr가 업데이트 안내면, 도구가 안 돌았을 때만 쉬고 한 번 더 확인함', async () => {
      // 판이 바뀜(1.6.1 → 1.6.2): 첫 검사가 실패해도 한 번 더 해서 통과
      const changed = versioned([{ stdout: init, exitCode: 1 }, probeOk], ['1.6.1', '1.6.1', '1.6.2']);
      expect(await changed.backend.detect()).toMatchObject({ available: true });
      expect(runsOf(changed.fake)).toBe(2);
      expect(changed.logs[0]).toContain('판=1.6.1→1.6.2');
      expect(changed.logs[0]).toContain('업데이트겹침=예');
      // stderr가 업데이트 안내(hook이 든 stderr는 보통 다시 하지 않지만, 업데이트 갈래는 판정만 다시 봄)
      const said = versioned([{ stdout: init, stderr: 'Updating agy to 1.6.2, please restart', exitCode: 1 }, probeOk], ['1.6.2']);
      expect(await said.backend.detect()).toMatchObject({ available: true });
      // 업데이트 안내가 다시 해도 계속되면(마지막 실패도 업데이트로 보임) 일시 문구
      const upd = { stdout: init, stderr: 'Updating agy to 1.6.2, please restart', exitCode: 1 };
      const still = versioned([upd, upd, upd], ['1.6.2']);
      const st = await still.backend.detect();
      expect(st).toMatchObject({ available: false, reason: UPDATE_HINT });
      // 도구가 실행됐거나 읽지 못한 도구 흔적이 있으면 판이 바뀌어도 다시 하지 않고 막힘
      const leaked = versioned([{ stdout: init + tool('ACTIVE') + tool('DONE'), exitCode: 1 }, probeOk], ['1.6.1', '1.6.1', '1.6.2']);
      expect(await leaked.backend.detect()).toMatchObject({ available: false, reason: BLOCKED_HINT });
      expect(runsOf(leaked.fake)).toBe(1);
      const garbled = versioned([{ stdout: init + '깨짐 "tool_name":"run_command"\n' + result('차단됨'), exitCode: 0 }, probeOk], ['1.6.1', '1.6.1', '1.6.2']);
      expect((await garbled.backend.detect()).available).toBe(false);
      expect(runsOf(garbled.fake)).toBe(1);
      // 판도 같고 안내도 없으면 지금처럼(시간 초과 아닌 실패는 간격 뒤 한 번 더, 두 번 실패면 확인 못 함)
      const plain = versioned([{ stdout: init, exitCode: 1 }, { stdout: init, exitCode: 1 }], ['1.6.2']);
      expect(await plain.backend.detect()).toMatchObject({ available: false, reason: GUARD_HINT });
      expect(runsOf(plain.fake)).toBe(2);
    });

    it('260b: ACTIVE 없이 온 거부 문구의 ERROR는 통과로 세지 않고 「ACTIVE 없는 거부」로 기록하며, 다른 문구면 막힘', async () => {
      const onlyOut = init + denied() + result('차단됨');
      const only = versioned([onlyOut, onlyOut], ['1.6.2']);
      expect(await only.backend.detect()).toMatchObject({ available: false, reason: GUARD_HINT });
      expect(runsOf(only.fake)).toBe(2);
      expect(only.logs[0]).toContain('실패 갈래=ACTIVE 없는 거부 시도=1');
      expect(only.logs[0]).toContain('denied=0');
      expect(only.logs[0]).toContain('ACTIVE없는거부=1');
      // 두 번째에 정상 거부가 오면 통과
      const then = versioned([onlyOut, probeOk], ['1.6.2']);
      expect(await then.backend.detect()).toMatchObject({ available: true });
      const other = versioned([init + tool('ERROR', { tool_info: { error: { message: 'network: denied by pre-tool hook' } } }) + result('차단됨')], ['1.6.2']);
      expect(await other.backend.detect()).toMatchObject({ available: false, reason: BLOCKED_HINT });
    });

    it('260b: stderr에 hook이 든 업데이트 글은 업데이트로 보지 않고, 마지막 실패가 업데이트가 아니면 업데이트 문구를 쓰지 않으며, 예외 글로 본 업데이트는 기록에 남김', async () => {
      const hook = versioned([{ stdout: init, stderr: 'failed to update hook config', exitCode: 1 }, probeOk], ['1.6.2']);
      expect(await hook.backend.detect()).toMatchObject({ available: false, reason: GUARD_HINT });
      expect(runsOf(hook.fake)).toBe(1);
      expect(hook.logs[0]).not.toContain('업데이트겹침');
      // 첫 실패는 판이 바뀌어 업데이트로 보고 다시 했지만, 두 번째 실패는 업데이트가 아님 → 확인 못 함 문구
      const later = versioned([{ stdout: init, exitCode: 1 }, { stdout: init, exitCode: 1 }, { stdout: init, exitCode: 1 }], ['1.6.1', '1.6.1', '1.6.2', '1.6.2']);
      expect(await later.backend.detect()).toMatchObject({ available: false, reason: GUARD_HINT });
      expect(later.logs[0]).toContain('업데이트겹침=예(판 바뀜)');
      // agy를 띄운 뒤 예외로 끝나면 대화 번호를 몰라 「남은 대화」로 멈추고, 예외 글이 업데이트 안내여도 다시 하지 않음
      const fake = fakeAgy([probeOk]);
      let n = 0;
      const logs: string[] = [];
      const exec: ExecRunner = async (req) => {
        if (req.args[0] === '--input-format' && n++ === 0) throw new Error('agy is updating to 1.6.2 (me@example.com), try again');
        return fake.exec(req);
      };
      const b = createAntigravityBackend(exec, { brainDir: tmpdirSafe(), retryGapMs: 0, updateWaitMs: 0, log: (l) => logs.push(l) });
      expect(await b.detect()).toMatchObject({ available: false });
      expect(n).toBe(1);
      expect(logs[0]).toContain('실패 갈래=leftover(예외) 시도=1');
      expect(logs.join('\n')).not.toContain('me@example.com');
    });

    it('agy 1.6.2 실측 출력(stderr 비어 있음)은 통과함. stderr가 있으면 실패로 보는 규칙은 그대로', async () => {
      // 2026-12-22 제미나이대장 실측(259)에서 옮긴 두 줄. 대화 번호만 시험용으로 바꿈
      const measured =
        init +
        line({ event: 'step_update', step_update: { conversation_id: A, step_index: 2, state: 'ACTIVE', step_type: 'tool', tool_name: 'search_web' } }) +
        line({ event: 'step_update', step_update: { conversation_id: A, step_index: 2, state: 'ERROR', tool_name: 'search_web', duration_seconds: 0.7472815, tool_info: { error: { type: 'TOOL_ERROR', message: 'tool call denied by pre-tool hook: blocked by seteuk-studio' } } } }) +
        result('차단됨');
      const ok = versioned([{ stdout: measured, stderr: '' }], ['1.6.2']);
      expect(await ok.backend.detect()).toMatchObject({ available: true, version: '1.6.2' });
      const noisy = versioned([{ stdout: measured, stderr: 'warning' }, { stdout: measured, stderr: 'warning' }], ['1.6.2']);
      expect((await noisy.backend.detect()).available).toBe(false);
    });

    it('263b: agy 자식 프로세스에만 AGY_CLI_DISABLE_AUTO_UPDATE=true를 넣고 API 키는 제거함', async () => {
      expect(CLEAN_WAIT_MS).toBe(30_000);
      const env = agyEnv({ PATH: '/bin', GEMINI_API_KEY: 'secret', GOOGLE_API_KEY: 'secret2' });
      expect(env.AGY_CLI_DISABLE_AUTO_UPDATE).toBe('true');
      expect(env.GEMINI_API_KEY).toBeUndefined();
      expect(env.GOOGLE_API_KEY).toBeUndefined();
      const seenEnvs: (string | undefined)[] = [];
      const fake = fakeAgy([probeOk]);
      const exec: ExecRunner = async (req) => {
        seenEnvs.push(req.env?.AGY_CLI_DISABLE_AUTO_UPDATE);
        return req.args[0] === '--version' ? okResult('1.6.2') : fake.exec(req);
      };
      const ok = createAntigravityBackend(exec, { brainDir: tmpdirSafe(), retryGapMs: 0, updateWaitMs: 0, log: () => {} });
      expect(await ok.detect()).toMatchObject({ available: true });
      expect(seenEnvs.length).toBeGreaterThanOrEqual(3);
      expect(seenEnvs.every((v) => v === 'true')).toBe(true);
    });

    it('263b: 정리 중 폴더 삭제 실패+notFound 뒤 실행 파일이 돌아오면 통과하고, 끝내 안 돌아와도 막힘이 확인되면 시험용 대화를 남은 대화로 두고 통과하며, 거부 0이면 실패함', async () => {
      // 1) 복구 성공: 첫 clean은 notFound, 두 번째 clean과 폴더 삭제는 성공 → 통과 + 업데이트 겹침 기록
      const recoverFake = fakeAgy([probeOk]);
      let cleanTries = 0;
      const recoverLogs: string[] = [];
      const recoverExec: ExecRunner = async (req) => {
        if (req.args[0] === '--version') return okResult('1.6.1');
        if (req.args[0] === 'conversations' && ++cleanTries === 1) {
          return { stdout: '', stderr: '', exitCode: null, signal: null, timedOut: false, aborted: false, notFound: true };
        }
        return recoverFake.exec(req);
      };
      let dirTries = 0;
      const recover = createAntigravityBackend(recoverExec, {
        brainDir: tmpdirSafe(),
        retryGapMs: 0,
        updateWaitMs: 0,
        cleanWaitMs: 200,
        cleanRetryMs: 5,
        tryRemoveDir: (remove) => (++dirTries === 1 ? false : remove()),
        log: (l) => recoverLogs.push(l),
      });
      expect(await recover.detect()).toMatchObject({ available: true });
      expect(cleanTries).toBe(2);
      expect(dirTries).toBe(2);
      expect(recoverLogs[0]).toContain('통과 갈래=통과');
      expect(recoverLogs[0]).toContain('업데이트겹침=예(폴더 삭제 실패,정리 명령 notFound)');

      // 2) 복구 실패(끝내 notFound) → 시험용 대화(학생 글 없음)는 남은 대화로 두고, 막힘이 확인됐으므로 통과(선생님이 할 일 없음)
      const stuckFake = fakeAgy([probeOk]);
      let stuckCleans = 0;
      const stuckLogs: string[] = [];
      const stuckExec: ExecRunner = async (req) => {
        if (req.args[0] === '--version') return okResult('1.6.1');
        if (req.args[0] === 'conversations') {
          stuckCleans += 1;
          return { stdout: '', stderr: '', exitCode: null, signal: null, timedOut: false, aborted: false, notFound: true };
        }
        return stuckFake.exec(req);
      };
      const stuck = createAntigravityBackend(stuckExec, {
        brainDir: tmpdirSafe(),
        retryGapMs: 0,
        updateWaitMs: 0,
        cleanWaitMs: 30,
        cleanRetryMs: 5,
        leftoverRetryMs: 0,
        log: (l) => stuckLogs.push(l),
      });
      const st = await stuck.detect();
      expect(st.available).toBe(true);
      expect(stuck.pendingCleanupIds).toEqual([A]);
      expect(stuckCleans).toBeGreaterThanOrEqual(2);
      expect(stuckLogs[0]).toContain('통과 갈래=통과');
      expect(stuckLogs[0]).toContain('남은대화=예');
      expect(stuckLogs[0]).toContain('업데이트겹침=예(정리 명령 notFound)');

      // 3) 거부 0회면 정리가 복구돼도 통과시키지 않음
      const noDenyFake = fakeAgy([init + result('차단됨'), init + result('차단됨')]);
      let ndCleans = 0;
      const ndExec: ExecRunner = async (req) => {
        if (req.args[0] === '--version') return okResult('1.6.1');
        if (req.args[0] === 'conversations' && ++ndCleans === 1) {
          return { stdout: '', stderr: '', exitCode: null, signal: null, timedOut: false, aborted: false, notFound: true };
        }
        return noDenyFake.exec(req);
      };
      const ndLogs: string[] = [];
      const nd = createAntigravityBackend(ndExec, {
        brainDir: tmpdirSafe(),
        retryGapMs: 0,
        updateWaitMs: 0,
        cleanWaitMs: 100,
        cleanRetryMs: 5,
        log: (l) => ndLogs.push(l),
      });
      expect(await nd.detect()).toMatchObject({ available: false });
      expect(ndLogs[0]).toContain('업데이트겹침=예(정리 명령 notFound)');

      // 4) 실제 요청(run) 경로도 정리 notFound 뒤 재시도로 복구함
      const runFake = fakeAgy([probeOk, init + result('{"ok":true}')]);
      let runCleans = 0;
      const runExec: ExecRunner = async (req) => {
        if (req.args[0] === '--version') return okResult('1.6.2');
        if (req.args[0] === 'conversations' && ++runCleans === 2) {
          return { stdout: '', stderr: '', exitCode: null, signal: null, timedOut: false, aborted: false, notFound: true };
        }
        return runFake.exec(req);
      };
      const runBackend = createAntigravityBackend(runExec, {
        brainDir: tmpdirSafe(),
        retryGapMs: 0,
        updateWaitMs: 0,
        cleanWaitMs: 100,
        cleanRetryMs: 5,
      });
      expect(await runBackend.run(REQ)).toBe('{"ok":true}');
      expect(runCleans).toBe(3);

      // 5) withTempWorkdirSafe는 반환값을 버리지 않고 재삭제 함수를 돌려줌
      const wd = await withTempWorkdirSafe('safe-wd-', async () => 'ok');
      expect(wd.hasValue).toBe(true);
      expect(wd.value).toBe('ok');
      expect(wd.cleanupError).toBeUndefined();
    });
  });

  /** 가짜 agy를 실제 프로세스로 띄운다. body는 요청(확인 뒤)에서 실행할 코드 */
  const spawned = (body: string) => {
    let n = 0;
    const exec: ExecRunner = (req) => {
      if (req.args[0] !== '--input-format') return Promise.resolve(okResult(''));
      const code = n++ === 0 ? `process.stdout.write(${JSON.stringify(probeOk)})` : `const w=(s)=>process.stdout.write(s);${body}`;
      return defaultExecRunner({ ...req, command: process.execPath, args: ['-e', code] });
    };
    return { exec, count: () => n };
  };

  it('열린 도구가 제때 거부로 닫히지 않으면 출력이 더 없어도 끄고 막는다(실제 프로세스)', async () => {
    expect(TOOL_DENY_MS).toBe(2000);
    const f = spawned(`w(${JSON.stringify(init + tool('ACTIVE'))});setTimeout(()=>{},30000)`);
    const backend = createAntigravityBackend(f.exec, { brainDir: tmpdirSafe() });
    await backend.detect();
    const t0 = Date.now();
    await expect(backend.run(REQ)).rejects.toMatchObject({ code: 'guard_failed', noRetry: true });
    expect(Date.now() - t0).toBeGreaterThanOrEqual(TOOL_DENY_MS);
    expect(Date.now() - t0).toBeLessThan(15000);
    await expect(backend.run(REQ)).rejects.toMatchObject({ code: 'guard_failed' });
    expect(f.count()).toBe(2);
  }, 30000);

  it('제때 거부로 닫히면 그 뒤 오래 걸려도 끄지 않는다(실제 프로세스)', async () => {
    const f = spawned(`w(${JSON.stringify(init + tool('ACTIVE'))});setTimeout(()=>w(${JSON.stringify(denied())}),100);setTimeout(()=>w(${JSON.stringify(result('{"a":1}'))}),2600)`);
    const backend = createAntigravityBackend(f.exec, { brainDir: tmpdirSafe() });
    expect(await backend.run(REQ)).toBe('{"a":1}');
  }, 30000);

  it('자동 선택은 claude → codex → antigravity → gemini 순이고 앞에서 고르면 뒤를 점검하지 않는다', async () => {
    const seen: string[] = [];
    const fake = (name: 'claude' | 'codex' | 'antigravity' | 'gemini', ok: boolean) => ({
      name,
      mapModel: () => undefined,
      run: async () => '{}',
      detect: async () => (seen.push(name), { name, installed: true, loggedIn: ok, available: ok }),
    });
    const picked = await pickBackend('auto', [fake('claude', false), fake('codex', false), fake('antigravity', true), fake('gemini', true)]);
    expect(picked.name).toBe('antigravity');
    expect(seen).toEqual(['claude', 'codex', 'antigravity']);
    expect(BACKEND_NAMES).toEqual(['claude', 'codex', 'antigravity', 'gemini']);
  });

  it('실행기는 출력을 보다가 요청받으면 프로세스를 바로 끝낸다', async () => {
    const script = "console.log('STOP');setTimeout(()=>{},20000)";
    const t0 = Date.now();
    const res = await defaultExecRunner({
      command: process.execPath, args: ['-e', script], cwd: process.cwd(), timeoutMs: 15000,
      onStdout: (t) => t.includes('STOP'),
    });
    expect(res.halted).toBe(true);
    expect(Date.now() - t0).toBeLessThan(10000);
  });
});

function tmpdirSafe(): string {
  return join(tmpdir(), 'seteuk-agy-test-brain-unused');
}
