/**
 * 로컬 CLI 어댑터(claude·codex·gemini)·detect·pickBackend 단위 시험.
 * 모든 외부 CLI 호출은 주입된 모의 ExecRunner로 검증해 오프라인·결정론적으로 동작한다.
 * 학생 문구·개인정보가 오류 메시지에 새어 나가지 않는지도 함께 확인한다.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import {
  BackendError,
  checkExecResult,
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

describe('backends 공통 유틸', () => {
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
  it('앱 모델 매핑은 OpenAI/Codex 모델만 넘기고 나머지는 도구 기본을 쓴다', () => {
    expect(mapCodexModel('gpt-5.4')).toBe('gpt-5.4');
    expect(mapCodexModel('o3')).toBe('o3');
    expect(mapCodexModel('codex-mini')).toBe('codex-mini');
    expect(mapCodexModel('claude-opus-5-5')).toBeUndefined();
    expect(mapCodexModel('gemini-2.5-pro')).toBeUndefined();
    expect(mapCodexModel(undefined)).toBeUndefined();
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
    expect(seenReq!.args).not.toContain('-m');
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
  const makeFake = (name: 'claude' | 'codex' | 'gemini', installed: boolean, loggedIn: boolean) => ({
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
