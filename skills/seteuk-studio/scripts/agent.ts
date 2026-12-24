/**
 * 앱(src)이 Anthropic으로 보내는 요청을 가로채 에이전트에게 넘기는 다리. API 키는 쓰지 않는다.
 * - claude 방식: 요청마다 `claude -p`(앱이 고른 모델·작업 강도·system·JSON 스키마 그대로)로 답을 받음
 * - answers 방식: 요청을 결과 폴더의 .answers/<열쇠>.request.json으로 남기고 멈춤. 에이전트가 같은 이름의
 *   <열쇠>.json에 답을 써 두고 다시 돌리면 이어서 진행(Codex 등 claude CLI가 없는 도구용)
 * 받은 답은 .answers/<열쇠>.json에 남겨, 다시 돌리면 같은 요청은 다시 부르지 않는다.
 * 보내기 전에 모든 요청에서 학생 이름·학번·연락처를 찾아, 하나라도 있으면 보내지 않고 멈춘다.
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { toAnthropicSchema } from '../../../src/ai/schema';
import type { JsonSchema } from '../../../src/ai/types';

export class StudioError extends Error {
  name = 'StudioError';
}

/* ───── 규칙·지시문 생성물(generated/) ───── */

interface GeneratedTask {
  name: string;
  systemTemplate: string;
  schema: unknown;
}

export interface Guide {
  commit: string;
  generatedAt: string;
  /** rules.json·prompts.json 내용이 version.json의 sourceHash와 맞는지 */
  intact: boolean;
  ruleCount: number;
  ruleIds: string[];
  tasks: Record<string, GeneratedTask>;
  cacheablePrefix: string;
  /** 고정 지식 끝에 붙는 공통 작성 규칙. 중학교 작업은 다른 기재요령 발췌 + 이 규칙으로 시작함(280) */
  commonWritingRules?: string;
}

/** generated/{rules,prompts,version}.json을 읽음. 실제 실행은 앱 코드가 하고, 이 내용은 앱과 어긋났는지 비교하는 데 씀 */
export function loadGuide(skill: string): Guide {
  try {
    const read = (name: string): string => readFileSync(join(skill, 'generated', `${name}.json`), 'utf8');
    const rulesText = read('rules');
    const promptsText = read('prompts');
    const rules = JSON.parse(rulesText);
    const prompts = JSON.parse(promptsText);
    const version = JSON.parse(read('version'));
    const digest = createHash('sha256').update(rulesText).update('\n---\n').update(promptsText).digest('hex');
    const list: { id: string }[] = [...rules.checkRules, ...rules.qualityRules, ...rules.extraRules];
    return {
      commit: String(version.commit ?? ''),
      generatedAt: String(version.generatedAt ?? ''),
      intact: digest === version.sourceHash && list.length === rules.counts?.total,
      ruleCount: list.length,
      ruleIds: list.map((r) => r.id),
      tasks: prompts.tasks,
      cacheablePrefix: String(prompts.shared?.cacheablePrefix ?? ''),
      commonWritingRules: String(prompts.shared?.commonWritingRules ?? ''),
    };
  } catch {
    throw new StudioError('generated 폴더의 rules.json, prompts.json, version.json을 읽지 못했습니다.');
  }
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 48-24: 결과 화면에 보일 작업 이름(쉬운 말) */
const TASK_LABEL: Record<string, string> = {
  shared: '공통', keywords: '역량 후보 찾기', draft: '초안 쓰기', review: '검수', polish: '고쳐 쓰기',
  columnRoles: '설문 칸 알아보기', styleGuide: '말투 정리', virtualStudents: '연습용 학생 만들기',
  sentencePair: '문장 고르기 문제 만들기', sentencePairReview: '문장 고르기 문제 검토',
};
/** 48-24: 앱과 어긋난 곳을 쉬운 말로(「초안 쓰기: 지시문이 앱과 다름」) */
export const driftText = (task: string, part: string): string => `${TASK_LABEL[task] ?? task}: ${part}이 앱과 다름`;

/** 생성물의 지시문 틀({{자리}})이 앱이 실제로 보낸 지시문과 맞는지 */
function templateMatches(template: string, text: string): boolean {
  const re = new RegExp(`^${template.split(/\{\{\w+\}\}/).map(escapeRe).join('[\\s\\S]*?')}$`);
  return re.test(text);
}

/* ───── 에이전트에게 넘기는 요청 ───── */

export interface AgentRequest {
  key: string;
  /** 생성물의 작업 이름(draft, review, polish, keywords …). 못 찾으면 '?' */
  task: string;
  model: string;
  effort: string;
  system: string;
  user: string;
  schema: unknown;
}

/** 요청 하나에 JSON 답 하나 */
export type Answerer = (req: AgentRequest) => Promise<unknown>;

/** `claude -p`로 답 받기(시험 1~3회차와 같은 옵션). 키를 쓰지 않고 로그인된 Claude Code로 부름 */
export function claudeAnswerer(): Answerer {
  return (req) =>
    new Promise((resolve, reject) => {
      // 지침·설정 파일이 끼어들지 않게 빈 임시 폴더에서 실행
      const cwd = mkdtempSync(join(tmpdir(), 'seteuk-agent-'));
      const args = [
        '-p', '--model', req.model, '--system-prompt', req.system,
        '--tools', '', '--setting-sources', '', '--no-session-persistence', '--strict-mcp-config', '--disable-slash-commands',
        '--effort', req.effort, '--output-format', 'json', '--json-schema', JSON.stringify(req.schema),
      ];
      const child = execFile('claude', args, { cwd, windowsHide: true, maxBuffer: 64 * 1024 * 1024, timeout: 15 * 60 * 1000 }, (err, stdout) => {
        rmSync(cwd, { recursive: true, force: true });
        // 오류 원문(학생 글이 섞일 수 있음)은 넘기지 않음
        if (err) return reject(new StudioError('claude -p 실행 실패'));
        try {
          const d = JSON.parse(stdout);
          if (d.is_error || d.structured_output === undefined) return reject(new StudioError('claude -p 결과 없음'));
          resolve(d.structured_output);
        } catch {
          reject(new StudioError('claude -p 결과를 읽지 못함'));
        }
      });
      child.stdin?.end(req.user);
    });
}

type Body = {
  model?: string;
  system?: { text: string }[] | string;
  messages?: { content: string | { text?: string }[] }[];
  output_config?: { effort?: string; format?: { schema?: unknown } };
};

const textOf = (c: string | { text?: string }[]): string => (typeof c === 'string' ? c : c.map((x) => x.text ?? '').join('\n'));

export interface BridgeStats {
  calls: number;
  cached: number;
  byModel: Record<string, number>;
  byTask: Record<string, number>;
}

/**
 * 앱의 RealAiDeps.fetch 자리에 꽂는 가짜 fetch. 앱 코드는 고치지 않고 그대로 씀.
 * check: 보내기 전에 글 하나를 검사(식별 정보가 있으면 StudioError를 던짐)
 */
export class AgentBridge {
  pending: AgentRequest[] = [];
  failure: StudioError | null = null;
  /** 생성물과 앱 지시문이 어긋난 곳(작업 이름: 부분) */
  drift = new Set<string>();
  stats: BridgeStats = { calls: 0, cached: 0, byModel: {}, byTask: {} };
  private active = 0;
  private waiters: (() => void)[] = [];

  constructor(
    private dir: string,
    private guide: Guide,
    private check: (text: string) => void,
    private answer: Answerer | null,
    private parallel = 4,
  ) {}

  private identify(system: string, schema: unknown): string {
    const prefix = this.guide.cacheablePrefix;
    // 280: 중학교 작업은 고정 지식이 중학교 기재요령 발췌로 바뀌고 끝의 공통 작성 규칙은 같음. 이 경우는 어긋남으로 치지 않음
    const rules = this.guide.commonWritingRules ?? '';
    const ruleEnd = prefix && !system.startsWith(prefix) && rules && system.startsWith('# 학교생활기록부 기재요령 발췌(중학교)') ? system.indexOf(rules) : -1;
    const cut = prefix && system.startsWith(prefix) ? prefix.length : ruleEnd >= 0 ? ruleEnd + rules.length : -1;
    if (prefix && cut < 0) this.drift.add(driftText('shared', '기재요령 발췌와 공통 작성 규칙'));
    const own = cut >= 0 ? system.slice(cut).replace(/^\n\n/, '') : system;
    const keys = (s: unknown): string => Object.keys((s as { properties?: object })?.properties ?? {}).sort().join(',');
    const tasks = Object.entries(this.guide.tasks);
    // 48-24: 앱은 보내기 전에 개수·길이 제약(minItems 등)을 뺀 형식을 보냄(toAnthropicSchema). 생성물도 같게 빼고 비교
    const sent = (s: unknown): unknown => toAnthropicSchema(s as JsonSchema);
    let found = tasks.find(([, t]) => isDeepStrictEqual(sent(t.schema), sent(schema)));
    if (!found) {
      // 맨 위 칸 이름이 같으면 같은 작업으로 보고, 형식이 바뀐 것을 기록
      found = tasks.find(([, t]) => keys(t.schema) === keys(schema));
      this.drift.add(driftText(found?.[0] ?? '?', '답변 형식'));
      if (!found) return '?';
    }
    const [name, t] = found;
    if (!templateMatches(t.systemTemplate, own)) this.drift.add(driftText(name, '지시문'));
    return name;
  }

  private async slot(): Promise<void> {
    if (this.active < this.parallel) {
      this.active++;
      return;
    }
    await new Promise<void>((r) => this.waiters.push(r));
    this.active++;
  }

  private release(): void {
    this.active--;
    this.waiters.shift()?.();
  }

  private error(status: number): Response {
    return new Response(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'agent unavailable' } }), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }

  fetch = async (_input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (this.failure) return this.error(400);
    let req: AgentRequest;
    try {
      const body = JSON.parse(String(init?.body ?? '{}')) as Body;
      const system = Array.isArray(body.system) ? body.system.map((b) => b.text).join('\n\n') : String(body.system ?? '');
      const user = (body.messages ?? []).map((m) => textOf(m.content)).join('\n\n');
      const schema = body.output_config?.format?.schema;
      const model = String(body.model ?? '');
      const effort = String(body.output_config?.effort ?? 'medium');
      // 보내기 전 검사: 식별 정보가 하나라도 있으면 이 요청과 이후 요청을 모두 막음
      this.check(system);
      this.check(user);
      if (!schema || !model) throw new StudioError('앱 요청에 모델이나 응답 형식이 없습니다.');
      const key = createHash('sha256').update(JSON.stringify([model, effort, system, user, schema])).digest('hex').slice(0, 24);
      req = { key, task: this.identify(system, schema), model, effort, system, user, schema };
    } catch (e) {
      this.failure = e instanceof StudioError ? e : new StudioError('앱 요청을 읽지 못했습니다.');
      return this.error(400);
    }

    const file = join(this.dir, `${req.key}.json`);
    let data: unknown;
    if (existsSync(file)) {
      if (!lstatSync(file).isFile()) {
        this.failure = new StudioError('.answers 안에는 일반 파일만 둘 수 있습니다.');
        return this.error(400);
      }
      try {
        data = JSON.parse(readFileSync(file, 'utf8'));
      } catch {
        this.failure = new StudioError(`응답 파일 ${req.key}.json이 JSON이 아닙니다.`);
        return this.error(400);
      }
      this.stats.cached++;
    } else if (!this.answer) {
      // answers 방식: 요청을 남기고 이번 실행에서는 실패로 돌려줌(앱은 재시도 뒤 이 학생을 멈춤)
      if (!this.pending.some((p) => p.key === req.key)) {
        this.pending.push(req);
        writeFileSync(join(this.dir, `${req.key}.request.json`), JSON.stringify(req, null, 1), { mode: 0o600 });
      }
      return this.error(500);
    } else {
      await this.slot();
      try {
        data = await this.answer(req);
      } catch {
        return this.error(500);
      } finally {
        this.release();
      }
      this.stats.calls++;
      this.stats.byModel[req.model] = (this.stats.byModel[req.model] ?? 0) + 1;
      writeFileSync(file, JSON.stringify(data), { mode: 0o600 });
    }
    this.stats.byTask[req.task] = (this.stats.byTask[req.task] ?? 0) + 1;
    try {
      this.check(JSON.stringify(data));
    } catch (e) {
      this.failure = e instanceof StudioError ? e : new StudioError('답에서 식별 정보가 감지되었습니다.');
      return this.error(400);
    }
    return new Response(
      JSON.stringify({
        id: `msg_${req.key}`,
        type: 'message',
        role: 'assistant',
        model: req.model,
        content: [{ type: 'text', text: JSON.stringify(data) }],
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
}
