// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BackendError,
  failureInfo,
  getBackendConcurrency,
  isAiTraceEnabled,
  recordAiTrace,
  redactTraceText,
  resetAiTraceConfig,
  setAiTraceConfig,
  setBackendConcurrency,
  traceFilePath,
  withBackendSlot,
  type ExecRequest,
  type ExecResult,
} from '../../skills/seteuk-studio/scripts/backends/types';
import { mapAntigravityModel } from '../../skills/seteuk-studio/scripts/backends/antigravity';
import { createCodexBackend } from '../../skills/seteuk-studio/scripts/backends/codex';
import {
  COMPETENCIES,
  parseBanned,
  prepareForAi,
  SINGLE_TEACHER_QUESTION,
  writeVerified,
  type AiCall,
  type CompetencyGuide,
  type Draft,
  type DraftSentence,
  type PrepareInput,
} from '../../src/homeroom';

const tempDirs: string[] = [];
const makeTemp = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'r24d-test-'));
  tempDirs.push(dir);
  return dir;
};

afterEach(() => {
  resetAiTraceConfig();
  setBackendConcurrency(3);
  while (tempDirs.length) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('231b 공통 기록 장치(trace.ts)', () => {
  it('ai-trace.jsonl에 메타와 함께 기록하고 개인정보 모양을 가린다', () => {
    const dir = makeTemp();
    setAiTraceConfig({ enabled: true, dir });
    expect(isAiTraceEnabled()).toBe(true);
    recordAiTrace({
      app: 'homeroom',
      task: 'write',
      backend: 'codex',
      model: 'gpt-5',
      ms: 123,
      ok: true,
      exitCode: 0,
      system: '문의 user@example.com 전화 010-1234-5678',
      user: '키 sk-1234567890abcdef 주민 900101-1234567',
      output: '{"ok":true}',
      meta: { status: 'ok', chars: 210, retries: 1, flaws: [{ type: '분량' }] },
    });
    const raw = readFileSync(traceFilePath(), 'utf8').trim();
    const row = JSON.parse(raw);
    expect(row).toMatchObject({
      app: 'homeroom',
      task: 'write',
      backend: 'codex',
      model: 'gpt-5',
      ms: 123,
      ok: true,
      exitCode: 0,
      output: '{"ok":true}',
      meta: { status: 'ok', chars: 210, retries: 1 },
    });
    expect(row.system).toBe('문의 [이메일] 전화 [연락처]');
    expect(row.user).toBe('키 [키] 주민 [주민번호]');
    expect(raw).not.toMatch(/user@example\.com|010-1234-5678|sk-1234567890abcdef|900101-1234567/);
  });

  it('SETEUK_TRACE=0이면 기록하지 않는다', () => {
    const dir = makeTemp();
    expect(isAiTraceEnabled({ SETEUK_TRACE: '0', SETEUK_TRACE_DIR: dir })).toBe(false);
    expect(isAiTraceEnabled({ SETEUK_TRACE: 'off', SETEUK_TRACE_DIR: dir })).toBe(false);
    expect(isAiTraceEnabled({ SETEUK_TRACE_DIR: dir })).toBe(true);
    expect(redactTraceText('hello AIzaSy1234567890123456789012')).toBe('hello [키]');
  });
});

describe('231b 단일 실행 큐·실패 갈래', () => {
  it('withBackendSlot이 세특·종합의견 혼합 호출의 동시 실행 상한을 하나로 지킨다', async () => {
    setBackendConcurrency(2);
    expect(getBackendConcurrency()).toBe(2);
    let active = 0;
    let peak = 0;
    await Promise.all(
      Array.from({ length: 6 }, () =>
        withBackendSlot(async () => {
          active++;
          peak = Math.max(peak, active);
          await new Promise((r) => setTimeout(r, 25));
          active--;
        }),
      ),
    );
    expect(peak).toBe(2);
    expect(active).toBe(0);
  });

  it('failureInfo가 오류 갈래를 529로 뭉개지 않고 그대로 분류한다', () => {
    expect(failureInfo(new BackendError('codex', 'not_logged_in', 'x', { exitCode: 1 }))).toMatchObject({
      code: 'not_logged_in',
      stop: true,
      exitCode: 1,
    });
    expect(failureInfo(new BackendError('claude', 'not_installed', 'x'))).toMatchObject({
      code: 'not_installed',
      stop: true,
    });
    expect(failureInfo(new BackendError('antigravity', 'timeout', 'x'))).toMatchObject({
      code: 'timeout',
      stop: false,
    });
    expect(failureInfo(new BackendError('codex', 'invalid_output', 'x'))).toMatchObject({
      code: 'invalid_output',
      stop: false,
    });
    expect(failureInfo(new BackendError('codex', 'exec_failed', '고정 안내', { noRetry: true, exitCode: 2 }))).toEqual({
      code: 'exec_failed',
      message: '고정 안내',
      stop: true,
      exitCode: 2,
    });
  });
});

describe('231b agy 모델 매핑·codex 격리 플래그', () => {
  it('mapAntigravityModel이 기본 hydrogen-low, 쓰기 neon-medium(268a), 명시 모델을 돌려준다', () => {
    expect(mapAntigravityModel()).toBe('gemini-4-hydrogen-low');
    expect(mapAntigravityModel('')).toBe('gemini-4-hydrogen-low');
    expect(mapAntigravityModel('light')).toBe('gemini-4-hydrogen-low');
    expect(mapAntigravityModel('write')).toBe('gemini-4-neon-medium');
    expect(mapAntigravityModel('claude-opus-5-5')).toBe('gemini-4-neon-medium');
    expect(mapAntigravityModel('gemini-4-hydrogen-low')).toBe('gemini-4-hydrogen-low');
    expect(mapAntigravityModel('gemini-4-neon-high')).toBe('gemini-4-neon-high');
  });

  it('codex 실행 인자에 --ignore-user-config 와 --ignore-rules 가 포함된다', async () => {
    const seen: ExecRequest[] = [];
    const exec = async (req: ExecRequest): Promise<ExecResult> => {
      seen.push(req);
      return { stdout: '{"ok":true}', stderr: '', exitCode: 0, signal: null, timedOut: false, aborted: false, notFound: false };
    };
    const adapter = createCodexBackend(exec);
    const out = await adapter.run({ system: '지시', user: '연습', schema: { type: 'object', properties: { ok: { type: 'boolean' } } } });
    expect(out).toBe('{"ok":true}');
    expect(seen[0]?.args).toContain('--ignore-user-config');
    expect(seen[0]?.args).toContain('--ignore-rules');
  });
});

describe('231b 종합의견 28-⑨·28-⑫', () => {
  const banned = parseBanned(JSON.stringify([{ id: 'F01', pattern: '도움이 될 것임', regex: false, type: '추측', reason: '추측', fix: '' }]));
  const guides: CompetencyGuide[] = COMPETENCIES.map((name) => ({
    name,
    behaviors: [`${name} 행동`],
    not_this: '구별',
    wording_repeated: [name === '성실·책임' ? '맡은 일을 꾸준히 챙기는 책임감이 있는 학생으로' : `${name} 태도를 지닌 학생으로`],
    wording_once: [`${name} 모습을 보임`],
  }));
  const input = (): PrepareInput => ({
    roster: [{ id: 'a', name: '김하늘' }],
    selfId: 'a',
    items: [{ id: 'q5', text: '1년 동안 매일 아침 교실 창문을 열고 우유 당번을 맡아 친구들과 나누어 정리함.', selected: true }],
  });
  const prepared = prepareForAi({ ...input(), confirmedReadKey: prepareForAi(input()).readKey });
  const plan = JSON.stringify({
    facts: [{ source: 'q5', quote: '1년 동안 매일 아침 교실 창문을 열고 우유 당번을 맡아 친구들과 나누어 정리함.', competency: '성실·책임', strength: 'repeated' }],
    skipped: [],
    conflicts: [],
  });
  const makeDraft = (text: string): string => {
    const s: DraftSentence & { competency: string; judgment: string; strength: string } = {
      role: 'strength1',
      text,
      sources: ['q5'],
      evidence: [{ source: 'q5', quote: '1년 동안 매일 아침 교실 창문을 열고 우유 당번을 맡아 친구들과 나누어 정리함.' }],
      competency: '성실·책임',
      judgment: '맡은 일을 꾸준히 챙기는 책임감이 있는 학생으로',
      strength: 'repeated',
    };
    return JSON.stringify({ status: 'ok', competencies: ['성실·책임'], sentences: [s], missing: [], conflicts: [], blocked: [], notes: [] });
  };
  const shortText = '맡은 일을 꾸준히 챙기는 책임감이 있는 학생으로, 1년 동안 우유 당번을 맡아 정리함.';
  const longText = '맡은 일을 꾸준히 챙기는 책임감이 있는 학생으로, 1년 동안 매일 아침 교실 창문을 먼저 열고 우유 당번을 맡아 친구들과 나누어 정리하며 교실 환경을 성실하게 가꾸었음. 하루도 빠지지 않고 정해진 차례에 맞추어 빈 상자까지 제자리에 모아 두어 학급의 아침 일과가 원활하게 이루어지도록 꾸준히 도왔음.';
  const runPipe = (ai: AiCall) =>
    writeVerified({
      prepared,
      info: { grade: 2, itemCompetencies: { q5: ['성실·책임'] } },
      context: { remainingBytes: 900, targetMin: 240, targetMax: 300, roster: input().roster, selfId: 'a' },
      prompts: { plan: '판정', write: '쓰기 {{목표_최소}}~{{목표_최대}} {{상한_바이트}}', grounding: '대조', quality: '품질' },
      banned,
      guides,
      ai,
    });

  // 작업군47: 분량은 품질 기준이 아님. 짧은 글을 [분량]으로 다시 쓰게 하지 않고 담임이 볼 주의(W10)로만 알림
  it('targetMax=300일 때 150자 미만 초안도 다시 쓰지 않고 통과하며, 짧다는 것은 주의(W10)로만 알린다', async () => {
    const writes: string[] = [];
    let n = 0;
    const ai: AiCall = async (req) => {
      if (req.role === 'plan') return plan;
      if (req.role === 'write') {
        writes.push(req.user);
        return n++ === 0 ? makeDraft(shortText) : makeDraft(longText);
      }
      if (req.role === 'grounding') return '{"sentences":[{"n":1,"pass":true,"reason":""}]}';
      return '{"pass":true,"reasons":[]}';
    };
    const r = await runPipe(ai);
    expect(r).toMatchObject({ status: 'passed', writes: 1, text: shortText });
    expect(r.flaws).not.toContainEqual(expect.objectContaining({ type: '분량' }));
    expect(writes).toHaveLength(1);
    expect(r.status === 'passed' && r.findings.some((f) => f.rule === 'W10' && f.level === 'warn')).toBe(true);
    expect(SINGLE_TEACHER_QUESTION).toBe('이 학생에 대해 기억나는 장면이 있으면 한 줄로 적어 주세요.');
  });

  it('150자 미만이라도 심사가 깨지면 재시도하지 않고 failed로 반환한다', async () => {
    let writes = 0;
    const ai: AiCall = async (req) => {
      if (req.role === 'plan') return plan;
      if (req.role === 'write') {
        writes++;
        return makeDraft(shortText);
      }
      if (req.role === 'grounding') return '{"sentences":[{"n":1,"pass":true,"reason":""}]}';
      return 'broken';
    };
    const r = await runPipe(ai);
    expect(r).toMatchObject({ status: 'failed', stage: 'quality', writes: 1 });
    expect(writes).toBe(1);
  });
});
