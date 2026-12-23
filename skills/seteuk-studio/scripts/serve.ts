/**
 * 화면으로 진행: 앱 빌드본을 이 컴퓨터(127.0.0.1)에만 띄우고, 앱의 AI 호출을 /api/ai 연결부가 받아
 * 구독 로그인된 도구(claude·codex·antigravity·gemini CLI)로 답한다. API 키는 받지도 쓰지도 않는다.
 *
 * 앱 코드(src/)는 고치지 않는다. 앱에 이미 있는 「직접 설정(호환 주소)」 연결을 그대로 쓴다.
 * - 빌드본 index.html의 맨 앞 스크립트(접속 허용 정책)만 이 서버용으로 바꿔 끼운다.
 *   · AI 요청과 명부는 이 서버('self')로만 보내고, 바깥 연결은 선생님이 단추를 눌러 요청할 때 쓰는 구글 설문·구글 시트(드라이브) 두 곳만 연다.
 *   · 연결 목록 맨 위에 「내 컴퓨터」 연결(주소 <이 서버>/api/ai, 값은 키가 아닌 자리표시)을 넣는다.
 *   · 앱이 지금 연 작업의 설문 표를 받아 이 서버(POST /api/roster)로 보낸다.
 *     서버는 그 표에서 이름·학번만 뽑아 메모리에 두고(파일로 남기지 않음) 표는 버린다.
 * - 앱은 그 연결로 Anthropic Messages 형식 요청(POST /api/ai/v1/messages)을 보낸다.
 *   연결부는 명부가 오기 전의 요청은 보내지 않는다. 명부가 오면 보내기 직전 이름·학번과 연락처 모양을 다시 찾아,
 *   하나라도 있으면 보내지 않고 이 서버가 켜져 있는 동안 모든 AI 요청을 멈춘다.
 */
import { createHash, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { detectSurvey, parseSurveyFile } from '../../../src/survey';
import type { DetectedSurvey, SheetTable } from '../../../src/survey/types';
import { StudioError } from './agent';
import { failureInfo, setBackendConcurrency, recordAiTrace, type AiTraceMeta } from './backends/types';
import { identityGuard } from './studio';

/* ───── 어댑터(backends/)와 맞춘 모양 ───── */

export const BACKENDS = ['claude', 'codex', 'antigravity', 'gemini'] as const;
export type BackendName = (typeof BACKENDS)[number];
type Effort = 'low' | 'medium' | 'high';

export interface RunInput {
  /** 앱이 고른 모델 이름(claude-opus-5-5 등). 도구별 실제 모델로 바꾸는 일은 어댑터(mapModel)가 함 */
  model: string;
  system: string;
  user: string;
  schema?: Record<string, unknown>;
  effort?: Effort;
  /** 기록 장치용: 호출한 앱 구분 */
  app?: 'seteuk' | 'homeroom' | 'cli';
  /** 기록 장치용: 작업 이름 */
  task?: string;
}

/** backends/의 어댑터 중 이 서버가 쓰는 부분 */
export interface Adapter {
  readonly name: BackendName;
  /** 모델이 낸 JSON 문자열 그대로 */
  run(input: RunInput): Promise<string>;
  /** 앱 모델 → 도구 모델(없으면 도구 기본). 기록에만 씀 */
  mapModel?(appModel?: string): string | undefined;
}

/** 화면에서 AI 고르기(backends/choice.ts의 AiChoice) 중 이 서버가 쓰는 부분 */
export interface Chooser {
  current(): Adapter | null;
  preset(adapter: Adapter): void;
  status(refresh?: boolean): Promise<unknown>;
  choose(id: 'codex' | 'claude' | 'antigravity'): Promise<unknown>;
  login(id: 'codex' | 'claude' | 'antigravity'): Promise<void>;
  /** 설치 창 열기(설정 화면의 「설치하기」). 없으면 화면에서 설치할 수 없음 */
  install?(id: 'codex' | 'claude' | 'antigravity'): Promise<void>;
  /** 모델 방식(fast: 모든 단계 가벼운 모델, careful: 쓰기 단계만 상위 모델) */
  modelMode?(): 'fast' | 'careful';
  chooseModelMode?(mode: 'fast' | 'careful'): Promise<unknown>;
}

/* ───── 빌드본 고치기 ───── */

const BRIDGE_ID = 'local-bridge';

/**
 * 명부 보내기: 이 창에서 연 작업들의 설문 표를 앱(src/app/store.ts openedSurveys → window.seteukSurveys)에서 바로 받아 이 서버로 보냄.
 * 저장소가 아니라 화면이 지금 쓰는 자료를 보므로, 작업을 막 바꾼 직후나 저장이 끝나기 전에도 지금 연 작업의 명부가 감.
 * 앞서 연 작업도 함께 보냄(뒤에서 초안을 마저 쓰고 있을 수 있음).
 * - 1초마다 보고, 작업이나 저장 시각이 바뀌었거나 10초가 지났으면 보냄(서버를 다시 켜도 곧 다시 받음)
 * - 설문 파일(.xlsx·.xls·.csv)을 앱이 읽는 순간(File.arrayBuffer) 그 파일도 보냄: 앱은 설문을 작업에 넣기 전에
 *   칸 역할 AI(columnRoles)를 먼저 부르므로(src/app/screens/upload.ts takeFile) 작업의 설문만으로는 늦음
 * - AI 요청(/api/ai/) 직전: 보내던 설문 파일이 서버에 다 들어간 뒤, 그때의 명부를 다시 보내고 요청을 보냄.
 *   그중 하나라도 실패하거나 앱에서 설문을 받을 길이 없으면 AI 요청을 보내지 않음(앱은 연결 오류로 다룸)
 */
const ROSTER_SENDER = `var F=window.fetch.bind(window),L="",T=0,P=[];function post(b){return F("/api/roster",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(b)}).then(function(r){if(!r.ok)throw new Error("roster")})}function g(f){return Promise.resolve().then(function(){var v=typeof window.seteukSurveys==="function"?window.seteukSurveys():null,n=Date.now();if(!v){if(f===1)throw new Error("roster");return}if(!v.surveys.length||(f!==1&&v.key===L&&n-T<1e4))return;L=v.key;T=n;return post({surveys:v.surveys}).catch(function(e){L="";if(f===1)throw e})})}setInterval(g,1e3);g();var A=Blob.prototype.arrayBuffer;Blob.prototype.arrayBuffer=function(){var me=this,p=A.call(me);if(typeof File!=="undefined"&&me instanceof File&&/\\.(xlsx|xls|csv)$/i.test(me.name)){var q=p.then(function(buf){var u=new Uint8Array(buf),c=[],i;for(i=0;i<u.length;i+=32768)c.push(String.fromCharCode.apply(null,u.subarray(i,i+32768)));return post({files:[btoa(c.join(""))]})});P.push(q);q.catch(function(){})}return p};window.fetch=function(u,o){var s=typeof u==="string"?u:u&&u.url?u.url:String(u);if(s.indexOf("/api/ai/")<0)return F(u,o);var w=P.splice(0);return Promise.all(w).then(function(){return g(1)}).then(function(){return F(u,o)})};window.seteukTrace=function(t,m){try{F("/api/trace",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({task:t,meta:m})}).catch(function(){})}catch(x){}};`;

/** 이 서버용 맨 앞 스크립트: 접속처를 이 서버와 구글 설문·시트(드라이브) API로 묶고, 「내 컴퓨터」 연결을 맨 위에 둔다 */
export function bootScript(): string {
  const entry = {
    id: BRIDGE_ID,
    name: '내 컴퓨터',
    // 키가 아님(밖으로 나가지 않음). 앱의 연결 목록이 비어 있지 않게 하는 자리표시
    value: BRIDGE_ID,
    kind: 'gateway',
    gateway: {
      key: BRIDGE_ID,
      name: '내 컴퓨터',
      baseUrl: '',
      api: 'anthropic-messages',
      authHeader: 'x-api-key',
      compat: { forceAdaptiveThinking: false },
      models: ['claude-opus-5-5', 'claude-sonnet-5-5'],
    },
    status: 'ok',
  };
  // 이 서버에서는 키를 쓰지 않음: 「내 컴퓨터」 줄의 「끝자리 …」와 「API 키 붙여 넣기」 칸을 숨김(앱 정책 style-src 'unsafe-inline')
  const css = `[data-key="${BRIDGE_ID}"] .ktail{display:none}.line.col:has(#kvalue){display:none}`;
  // main.ts는 정책이 「connect-src https://」로 시작하는지 본다. 같은 컴퓨터의 https 주소를 앞에 두고(아무 데도 나가지 않음)
  // AI 요청과 명부는 'self'(이 서버)로만 보내고, 바깥 연결은 구글 설문(설문 틀)·구글 시트(드라이브 저장·불러오기) 두 곳만 연다
  return `(function(){var e=${JSON.stringify(entry)};e.gateway.baseUrl=location.origin+"/api/ai";function w(s){try{var v=JSON.parse(s.getItem("seteuk.keys")||"[]");if(!Array.isArray(v))v=[];v=v.filter(function(k){return k&&k.id!=="${BRIDGE_ID}"});v.unshift(e);s.setItem("seteuk.keys",JSON.stringify(v))}catch(x){}}w(sessionStorage);w(localStorage);var m=document.createElement("meta");m.httpEquiv="Content-Security-Policy";m.content="connect-src https://127.0.0.1 'self' https://forms.googleapis.com https://sheets.googleapis.com";document.head.appendChild(m);var y=document.createElement("style");y.textContent=${JSON.stringify(css)};document.head.appendChild(y);${ROSTER_SENDER}})();`;
}

const sha = (s: string): string => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;

/** 빌드본의 맨 앞 스크립트를 bootScript()로 바꾸고 보안 정책의 해시도 바꾼다. 모양이 다르면 멈춘다 */
export function localizeHtml(html: string): string {
  const m = /<script>([\s\S]*?)<\/script>/.exec(html);
  const old = m?.[1];
  if (!m || !old || !old.includes('connect-src') || !html.includes(sha(old))) {
    throw new StudioError('빌드본에서 접속 허용 스크립트를 찾지 못했습니다.');
  }
  const boot = bootScript();
  const out = html.slice(0, m.index) + `<script>${boot}</script>` + html.slice(m.index + m[0].length);
  return out.replace(sha(old), () => sha(boot));
}

/* ───── 명부(화면에서 올린 설문에서 받음) ───── */

const isTable = (t: unknown): t is SheetTable => {
  const x = t as SheetTable;
  return !!x && Array.isArray(x.headers) && Array.isArray(x.rows) && x.rows.every((r) => Array.isArray(r));
};

/** 받은 설문(표, 앱이 찾은 결과)에서 이름·학번만 뽑음. 표는 남기지 않음 */
export function rosterIds(surveys: unknown): string[] {
  if (!Array.isArray(surveys)) return [];
  const out: string[] = [];
  const take = (d: Partial<DetectedSurvey> | null | undefined): void => {
    for (const s of [...(d?.students ?? []), ...(d?.duplicates ?? []).flatMap((g) => g?.candidates ?? [])]) {
      if (s && typeof s.name === 'string') out.push(s.name);
      if (s && typeof s.studentId === 'string') out.push(s.studentId);
    }
  };
  for (const v of surveys) {
    const { table, detected } = (v ?? {}) as { table?: unknown; detected?: Partial<DetectedSurvey> | null };
    if (isTable(table)) {
      try {
        take(detectSurvey({ ...table, sheetName: String(table.sheetName ?? ''), sheetNames: Array.isArray(table.sheetNames) ? table.sheetNames : [] }));
      } catch {
        /* 앱이 찾은 결과로 대신함 */
      }
    }
    if (detected && typeof detected === 'object') take(detected);
  }
  return out;
}

/** 이 서버가 켜져 있는 동안 받은 명부(합쳐 둠, 메모리에만) */
export class Roster {
  private ids = new Set<string>();
  private guard = identityGuard([]);
  get size(): number {
    return this.guard.size;
  }
  /** 마지막 명부 받기가 실패했는지. 실패한 동안은 AI 요청을 보내지 않음(다음에 받으면 풀림) */
  failed = false;
  /** 받은 설문(저장본의 표·찾은 결과)을 더함. 늘어난 이름·학번 수를 돌려줌 */
  add(surveys: unknown): number {
    return this.addIds(rosterIds(surveys));
  }
  /** 받은 설문 파일(base64)을 앱과 같은 방법으로 읽어 더함. 읽지 못하면 오류 */
  addFiles(files: unknown): number {
    if (!Array.isArray(files) || !files.length) throw new StudioError('설문 파일이 없습니다.');
    const ids: string[] = [];
    for (const f of files) {
      if (typeof f !== 'string') throw new StudioError('설문 파일 모양이 맞지 않습니다.');
      const buf = Buffer.from(f, 'base64');
      const table = parseSurveyFile(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
      const got = rosterIds([{ table, detected: null }]);
      // 이름·학번을 하나도 찾지 못한 파일은 앱도 설문으로 받지 않음: 받지 못한 것으로 침
      if (!got.length) throw new StudioError('설문 파일에서 이름·학번을 찾지 못했습니다.');
      ids.push(...got);
    }
    return this.addIds(ids);
  }
  private addIds(list: string[]): number {
    const before = this.guard.size;
    for (const id of list) this.ids.add(id);
    this.guard = identityGuard([...this.ids]);
    return this.guard.size - before;
  }
  check(text: string): void {
    this.guard.check(text);
  }
}

/* ───── 연결부 ───── */

type MessagesBody = {
  model?: unknown;
  system?: unknown;
  messages?: unknown;
  output_config?: { effort?: unknown; format?: { schema?: unknown } };
};

const textOf = (c: unknown): string =>
  typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => (x && typeof x === 'object' ? String((x as { text?: unknown }).text ?? '') : '')).join('\n') : '';

/** 앱이 보낸 Messages 요청 → 어댑터 입력(system은 고정 지식과 작업 지시를 이어 붙임) */
export function toRunInput(body: MessagesBody): RunInput {
  const system = Array.isArray(body.system) ? body.system.map((b) => textOf([b])).join('\n\n') : textOf(body.system);
  const user = Array.isArray(body.messages) ? body.messages.map((m) => textOf((m as { content?: unknown })?.content)).join('\n\n') : '';
  const schema = body.output_config?.format?.schema;
  const model = typeof body.model === 'string' ? body.model : '';
  const e = body.output_config?.effort;
  if (!model || !user || !schema || typeof schema !== 'object' || Array.isArray(schema)) throw new StudioError('앱 요청의 모양이 맞지 않습니다.');
  return { model, system, user, schema: schema as Record<string, unknown>, ...(e === 'low' || e === 'medium' || e === 'high' ? { effort: e } : {}) };
}

type ErrType = 'invalid_request_error' | 'overloaded_error';

export interface BridgeOptions {
  /** 답할 도구. 함수면 요청을 받을 때마다 물음(화면에서 바꾸면 다음 요청부터 바뀜) */
  adapter: Adapter | (() => Adapter | null);
  roster: Roster;
  /** 동시에 도구를 부르는 수 */
  parallel?: number;
  /** 명부가 아직 없을 때 기다리는 시간(밀리초). 기본 5초 */
  rosterWaitMs?: number;
  /** 한 줄 기록(학생 글은 넣지 않음) */
  log?: (line: string) => void;
  /** 모델 방식(fast면 모든 단계를 가벼운 모델로 보냄, careful이면 원래 단계별 모델 유지) */
  modelMode?: () => 'fast' | 'careful';
}

const CLOSING_MESSAGE = '작업실 서버를 끄는 중이라 보내지 않았습니다. 서버를 다시 켜 주세요.';

/** 어댑터가 다시 부르면 안 된다고 표시한 실패의 고정 문구. 모듈이 따로 불려 와 instanceof 대신 모양으로 본다 */
function noRetryMessage(e: unknown): string | null {
  const x = e as { name?: unknown; noRetry?: unknown; message?: unknown } | null;
  return x?.name === 'BackendError' && x.noRetry === true && typeof x.message === 'string' ? x.message : null;
}

const NO_AI_MESSAGE = '어떤 AI로 쓸지 먼저 골라 주세요.';
const STOP_MESSAGE = '학생 식별 정보가 감지되어 AI 연결을 멈췄습니다. 서버를 다시 켜 주세요.';

/** /api/ai 연결부. 명부가 오기 전에는 보내지 않고, 식별 정보가 한 번이라도 걸리면 그 뒤 요청은 모두 막는다 */
export class LocalBridge {
  stopped = false;
  /** 서버를 끄는 중: 새 요청을 도구로 보내지 않음 */
  closing = false;
  calls = 0;
  private active = 0;
  private waiters: (() => void)[] = [];
  constructor(private o: BridgeOptions) {}

  /** 지금 AI 도구로 보내 처리 중인 요청 수 */
  get activeCount(): number {
    return this.active;
  }

  private async slot(): Promise<void> {
    while (this.active >= (this.o.parallel ?? 3)) await new Promise<void>((r) => this.waiters.push(r));
    this.active++;
  }
  private release(): void {
    this.active--;
    this.waiters.shift()?.();
  }
  private stop(what: string): void {
    this.stopped = true;
    this.o.log?.(`멈춤: ${what}에서 학생 식별 정보가 감지되었습니다. 이후 AI 요청을 모두 막습니다.`);
    // 기다리던 요청도 깨워서 막히게 함
    this.waiters.splice(0).forEach((w) => w());
  }
  /** 끄기 시작: 기다리던 요청도 깨워서 보내지 않게 함 */
  close(): void {
    this.closing = true;
    this.waiters.splice(0).forEach((w) => w());
  }
  private async rosterReady(): Promise<boolean> {
    const until = Date.now() + (this.o.rosterWaitMs ?? 5000);
    while (!this.o.roster.size && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
    return this.o.roster.size > 0;
  }

  /** 보내는 것 전부(지시·자료·응답 형식·모델 이름)에 명부의 이름·학번이나 연락처가 없는지 */
  private passes(input: RunInput): boolean {
    try {
      for (const t of [input.system, input.user, JSON.stringify(input.schema), input.model]) this.o.roster.check(t);
      return true;
    } catch {
      return false;
    }
  }

  /** Messages 요청 본문(JSON 글) → [상태 코드, 응답 본문] */
  async handle(raw: string): Promise<[number, unknown]> {
    const fail = (status: number, type: ErrType, message: string): [number, unknown] => [status, { type: 'error', error: { type, message } }];
    if (this.stopped) return fail(400, 'invalid_request_error', STOP_MESSAGE);
    if (this.closing) return fail(400, 'invalid_request_error', CLOSING_MESSAGE);
    let input: RunInput;
    try {
      input = toRunInput(JSON.parse(raw) as MessagesBody);
    } catch {
      return fail(400, 'invalid_request_error', '앱 요청을 읽지 못했습니다.');
    }
    // 이 요청은 끝까지 지금 고른 도구가 맡음
    const adapter = typeof this.o.adapter === 'function' ? this.o.adapter() : this.o.adapter;
    if (!adapter) return fail(400, 'invalid_request_error', NO_AI_MESSAGE);
    if (!(await this.rosterReady())) return fail(400, 'invalid_request_error', '설문을 올린 뒤에 AI를 쓸 수 있습니다.');
    if (this.o.roster.failed) return fail(400, 'invalid_request_error', '명부를 받지 못해 보내지 않았습니다. 설문을 다시 올려 주세요.');
    if (!this.passes(input)) {
      this.stop('보낼 글');
      return fail(400, 'invalid_request_error', '보낼 글에서 학생 식별 정보가 감지되어 보내지 않고 멈췄습니다.');
    }
    const name = adapter.name;
    const effectiveModel = this.o.modelMode?.() === 'fast' ? 'light' : input.model;
    const model = adapter.mapModel?.(effectiveModel) ?? '기본 모델';
    await this.slot();
    // 기다리는 사이 다른 요청이 멈췄으면 보내지 않음
    if (this.stopped) {
      this.release();
      return fail(400, 'invalid_request_error', STOP_MESSAGE);
    }
    if (this.closing) {
      this.release();
      return fail(400, 'invalid_request_error', CLOSING_MESSAGE);
    }
    // 기다리는 사이 새 명부가 왔을 수 있으므로 보내기 직전 최신 명부로 한 번 더 검사
    if (!this.passes(input)) {
      this.release();
      this.stop('보낼 글');
      return fail(400, 'invalid_request_error', '보낼 글에서 학생 식별 정보가 감지되어 보내지 않고 멈췄습니다.');
    }
    const t0 = Date.now();
    const secs = (): number => Math.round((Date.now() - t0) / 1000);
    const task = /^#\s*작업:\s*([^\r\n]{1,40})/.exec(input.system)?.[1]?.trim() || 'seteuk';
    let text: string;
    try {
      text = await adapter.run({ ...input, model: effectiveModel, app: 'seteuk', task });
      this.calls++;
    } catch (e) {
      // 다시 부르면 대화가 더 남거나 막힌 도구를 또 부를 수 있는 실패와 일반 CLI 실패 모두 400으로 실제 갈래 문구를 그대로 보인다.
      // 529로 뭉개면 anthropic.ts가 「AI 서버가 일시적으로 바쁩니다」로 덮어쓰고 KeyRing이 3번 더 겹 재시도를 한다.
      const fixed = noRetryMessage(e);
      if (fixed !== null) {
        this.o.log?.(`실패(다시 시도하지 않음): ${name} ${model} ${secs()}초. ${fixed}`);
        return fail(400, 'invalid_request_error', fixed);
      }
      if (this.closing) return fail(400, 'invalid_request_error', CLOSING_MESSAGE);
      const info = failureInfo(e);
      this.o.log?.(`실패: ${name} ${model} ${secs()}초 code=${info.code}${info.exitCode !== null ? ` exit=${info.exitCode}` : ''}`);
      return fail(400, 'invalid_request_error', info.message);
    } finally {
      this.release();
    }
    if (this.stopped) return fail(400, 'invalid_request_error', STOP_MESSAGE);
    try {
      this.o.roster.check(text);
    } catch {
      this.stop('받은 답');
      return fail(400, 'invalid_request_error', '받은 답에서 학생 식별 정보가 감지되어 멈췄습니다.');
    }
    this.o.log?.(`응답: ${name} ${model} ${secs()}초`);
    return [
      200,
      {
        id: `msg_local_${randomBytes(6).toString('hex')}`,
        type: 'message',
        role: 'assistant',
        model: input.model,
        content: [{ type: 'text', text }],
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      },
    ];
  }
}

/* ───── 서버 ───── */

/** 요청 본문 상한: 설문 표 전체가 오는 /api/roster 기준 */
const MAX_BODY = 16 * 1024 * 1024;
const HOST = '127.0.0.1';

const SECURITY_HEADERS = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
};

function send(res: ServerResponse, status: number, type: string, body: string): void {
  res.writeHead(status, { ...SECURITY_HEADERS, 'content-type': type, 'content-length': Buffer.byteLength(body) });
  res.end(body);
}

function readBody(req: IncomingMessage): Promise<string | null> {
  return new Promise((ok) => {
    const parts: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        ok(null);
        req.destroy();
      } else parts.push(c);
    });
    req.on('end', () => ok(Buffer.concat(parts).toString('utf8')));
    req.on('error', () => ok(null));
  });
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0);
const short = (v: unknown, n: number): string => (typeof v === 'string' ? v.slice(0, n) : '');
const TIERS = new Set(['veryThin', 'medium', 'rich']);
const LEAK_KINDS = new Set(['label', 'roster', 'outside']);

/**
 * 268a: 앱이 보낸 판정 기록(왜 그렇게 나왔는지)을 정해진 칸만 골라 ai-trace.jsonl 한 줄로 만듦.
 * 글(초안·응답·잡힌 말)은 받지 않음. 칸이 하나도 없으면 null
 */
export function decisionTrace(raw: string): { task: string; meta: AiTraceMeta } | null {
  let b: { task?: unknown; meta?: Record<string, unknown> };
  try {
    b = JSON.parse(raw) as typeof b;
  } catch {
    return null;
  }
  const task = short(b?.task, 40).trim();
  const m = b?.meta;
  if (!task || !m || typeof m !== 'object') return null;
  const meta: { -readonly [K in keyof AiTraceMeta]: AiTraceMeta[K] } = {};
  if (typeof m.materialTier === 'string' && TIERS.has(m.materialTier)) meta.materialTier = m.materialTier;
  if (Array.isArray(m.blocked)) {
    meta.blocked = m.blocked.slice(0, 20).map((x) => {
      const o = (x ?? {}) as Record<string, unknown>;
      // 사유는 숫자·고정 문구만 남김(글 조각이 섞여도 120자 안으로)
      return { stage: short(o.stage, 20), reason: short(o.reason, 120), beforeBytes: num(o.beforeBytes), afterBytes: num(o.afterBytes) };
    });
  }
  const ng = m.nameGuard as Record<string, unknown> | undefined;
  if (ng && typeof ng === 'object') {
    const kinds: Record<string, number> = {};
    for (const [k, v] of Object.entries((ng.kinds ?? {}) as Record<string, unknown>)) if (LEAK_KINDS.has(k)) kinds[k] = num(v);
    meta.nameGuard = { dropped: num(ng.dropped), kinds, ...(typeof ng.regenerated === 'boolean' ? { regenerated: ng.regenerated } : {}), outcome: short(ng.outcome, 20) };
  }
  const rc = m.recovery as Record<string, unknown> | undefined;
  if (rc && typeof rc === 'object') {
    // 건너뛴 이유는 코드가 정한 고정 문구라 짧게만 남김
    const skipped = short(rc.skippedReason, 40);
    meta.recovery = { attempted: rc.attempted === true, addedCount: num(rc.addedCount), addedBytes: num(rc.addedBytes), droppedCount: num(rc.droppedCount), ...(skipped ? { skippedReason: skipped } : {}) };
  }
  if (typeof m.checkedActivities === 'number') meta.checkedActivities = num(m.checkedActivities);
  const ch = m.changes as Record<string, unknown> | undefined;
  if (ch && typeof ch === 'object') {
    // 280: 「단계:종류」 열쇠는 코드가 정한 짧은 말만 받음(글 조각이 섞이지 않게)
    const changes: Record<string, number> = {};
    for (const [k, v] of Object.entries(ch).slice(0, 20)) if (/^[a-z]{1,10}:[a-z]{1,12}$/.test(k)) changes[k] = num(v);
    if (Object.keys(changes).length) meta.changes = changes;
  }
  if (typeof m.status === 'string') meta.status = short(m.status, 30);
  return Object.keys(meta).length ? { task, meta } : null;
}

/** 세특 밖의 길(종합의견 /api/hr/... 등)을 먼저 맡는 함수. 맡았으면 true(src/homeroom/mount.ts) */
export type ExtraRoutes = (req: IncomingMessage, res: ServerResponse, path: string) => boolean;

/** 127.0.0.1에만 여는 서버. html: 바꿔 끼운 빌드본 */
export function startServer(html: string, bridge: LocalBridge, roster: Roster, port: number, log?: (line: string) => void, ai?: Chooser, extra?: ExtraRoutes): Promise<{ server: Server; url: string }> {
  const server = createServer(async (req, res) => {
    const addr = server.address();
    const p = typeof addr === 'object' && addr ? addr.port : port;
    const origins = [`http://${HOST}:${p}`, `http://localhost:${p}`];
    // 다른 주소 이름으로 들어온 요청(DNS 재바인딩)은 받지 않음
    if (!origins.some((o) => o === `http://${req.headers.host ?? ''}`)) return send(res, 421, 'text/plain; charset=utf-8', '');
    const path = (req.url ?? '/').split('?')[0];
    if (extra?.(req, res, path!)) return;
    if (req.method === 'GET' && (path === '/' || path === '/index.html')) return send(res, 200, 'text/html; charset=utf-8', html);
    if (req.method === 'POST' && path === '/api/trace') {
      // 268a: 앱 판정 기록. 같은 화면에서 온 JSON만, 명부 이름·학번이 섞이면 남기지 않음
      if (!origins.includes(String(req.headers.origin ?? ''))) return send(res, 403, 'text/plain; charset=utf-8', '');
      if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return send(res, 415, 'text/plain; charset=utf-8', '');
      const raw = await readBody(req);
      if (raw === null) return send(res, 413, 'text/plain; charset=utf-8', '');
      const d = decisionTrace(raw);
      if (!d) return send(res, 400, 'application/json', '{"ok":false}');
      try {
        roster.check(JSON.stringify(d));
      } catch {
        return send(res, 400, 'application/json', '{"ok":false}');
      }
      recordAiTrace({ app: 'seteuk', task: `앱 판정: ${d.task}`, backend: 'app', model: '-', ms: 0, ok: true, meta: d.meta });
      return send(res, 200, 'application/json', '{"ok":true}');
    }
    if (req.method === 'POST' && (path === '/api/ai/v1/messages' || path === '/api/roster')) {
      // 다른 사이트가 보낸 요청은 받지 않음(같은 화면에서 온 요청만)
      if (!origins.includes(String(req.headers.origin ?? ''))) return send(res, 403, 'text/plain; charset=utf-8', '');
      if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return send(res, 415, 'text/plain; charset=utf-8', '');
      const raw = await readBody(req);
      if (raw === null) return send(res, 413, 'text/plain; charset=utf-8', '');
      if (path === '/api/roster') {
        let added: number;
        try {
          const b = JSON.parse(raw) as { surveys?: unknown; files?: unknown };
          added = b.files !== undefined ? roster.addFiles(b.files) : roster.add(b.surveys);
          roster.failed = false;
        } catch {
          roster.failed = true;
          log?.('명부를 받지 못했습니다. 다시 받을 때까지 AI 요청을 보내지 않습니다.');
          return send(res, 400, 'application/json', '{"ok":false}');
        }
        if (added) log?.(`명부: 이름·학번 ${roster.size}개 대조`);
        return send(res, 200, 'application/json', JSON.stringify({ ok: true, size: roster.size }));
      }
      const [status, body] = await bridge.handle(raw);
      return send(res, status, 'application/json', JSON.stringify(body));
    }
    const aiCall = ai && { '/api/status': 'GET', '/api/choose': 'POST', '/api/login': 'POST', '/api/install': 'POST', '/api/model-mode': 'POST' }[path!];
    if (aiCall && req.method === aiCall) {
      // 같은 화면의 GET에는 브라우저가 Origin을 붙이지 않으므로, 붙어 있으면 맞는지 보고 브라우저가 알려 주는 출처(sec-fetch-site)도 봄.
      // JSON 형식을 요구해 다른 사이트의 요청은 사전 확인(preflight)에서 막힘
      const { origin } = req.headers;
      const site = req.headers['sec-fetch-site'];
      const sameOrigin = aiCall === 'POST' || origin !== undefined ? origins.includes(String(origin ?? '')) : site === undefined || site === 'same-origin';
      if (!sameOrigin) return send(res, 403, 'text/plain; charset=utf-8', '');
      if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return send(res, 415, 'text/plain; charset=utf-8', '');
      try {
        if (aiCall === 'GET') return send(res, 200, 'application/json', JSON.stringify(await ai!.status(/[?&]refresh=1\b/.test(req.url ?? ''))));
        const raw = await readBody(req);
        if (raw === null) return send(res, 413, 'text/plain; charset=utf-8', '');
        if (path === '/api/model-mode') {
          let mode: unknown;
          try {
            mode = (JSON.parse(raw) as { mode?: unknown } | null)?.mode;
          } catch {
            /* 아래에서 거절 */
          }
          if (mode !== 'fast' && mode !== 'careful') return send(res, 400, 'application/json', JSON.stringify({ error: '고를 수 없는 모델 방식입니다.' }));
          if (!ai!.chooseModelMode) return send(res, 409, 'application/json', JSON.stringify({ error: '이 화면에서는 모델 방식을 바꿀 수 없습니다.' }));
          return send(res, 200, 'application/json', JSON.stringify(await ai!.chooseModelMode(mode)));
        }
        let id: unknown;
        try {
          id = (JSON.parse(raw) as { id?: unknown } | null)?.id;
        } catch {
          /* 아래에서 거절 */
        }
        if (id !== 'codex' && id !== 'claude' && id !== 'antigravity') return send(res, 400, 'application/json', JSON.stringify({ error: '고를 수 없는 AI입니다.' }));
        if (path === '/api/choose') return send(res, 200, 'application/json', JSON.stringify(await ai!.choose(id)));
        if (path === '/api/install') {
          if (!ai!.install) return send(res, 409, 'application/json', JSON.stringify({ error: '이 화면에서는 설치할 수 없습니다. 설치 파일을 한 번 더 눌러 AI를 골라 주세요.' }));
          await ai!.install(id);
          return send(res, 200, 'application/json', '{"ok":true}');
        }
        await ai!.login(id);
        return send(res, 200, 'application/json', '{"ok":true}');
      } catch (e) {
        // ChoiceError에는 화면에 보일 고정 문장만 있음
        const known = (e as { name?: unknown } | null)?.name === 'ChoiceError';
        return send(res, known ? 409 : 500, 'application/json', JSON.stringify({ error: known ? (e as Error).message : 'AI 상태를 확인하지 못했습니다. 잠시 뒤 다시 해 주세요.' }));
      }
    }
    return send(res, 404, 'text/plain; charset=utf-8', '');
  });
  return new Promise((ok, no) => {
    server.once('error', () => no(new StudioError(`${HOST}:${port}에 서버를 열지 못했습니다(이미 쓰는 번호일 수 있음).`)));
    server.listen(port, HOST, () => {
      const addr = server.address();
      ok({ server, url: `http://${HOST}:${typeof addr === 'object' && addr ? addr.port : port}/` });
    });
  });
}

/**
 * 자리(포트)를 다른 프로그램이 쓸 때의 안내. 설치 안내(INSTALL-PLAN.md)와 같은 차례:
 * 그 프로그램을 닫고 다시 켜기 → 닫을 수 없으면 다른 자리로 켜기(그때는 구글 로그인이 되지 않음)
 */
export function busyMessage(port: number, appDir: string, platform: NodeJS.Platform): string {
  const other = port === 4780 ? 4781 : port + 1;
  const sep = platform === 'win32' ? '\\' : '/';
  const starter = `"${appDir}${sep}${platform === 'win32' ? 'start.cmd' : 'start.sh'}" --port ${other}`;
  return [
    '학생부 작업실을 켜지 못했습니다.',
    `다른 프로그램이 같은 자리(${port}번)를 쓰고 있습니다.`,
    '',
    '1. 그 프로그램을 닫은 뒤 「학생부 작업실」을 다시 눌러 주세요. 무엇인지 모르면 컴퓨터를 다시 켠 뒤 눌러 주세요.',
    `2. 닫을 수 없을 때만 아래 명령으로 다른 자리(${other}번)에서 켭니다.`,
    `   ${starter}`,
    '   이때는 구글 로그인이 되지 않아, 설문은 설문 만들기 화면의 글을 복사해 직접 만들어야 하고',
    `   구글 드라이브 저장·불러오기도 쓸 수 없습니다. ${port}번에서 하던 작업도 보이지 않습니다.`,
  ].join('\n');
}

/* ───── 명령 ───── */

export interface ServeOptions {
  backend: BackendName | 'auto';
  port: number;
  parallel: number;
}

export function parseServeArgs(argv: string[]): ServeOptions {
  const o: ServeOptions = { backend: 'auto', port: 4780, parallel: 3 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = argv[i + 1];
    const need = (): string => {
      if (v === undefined) throw new StudioError(`${a} 뒤에 값이 필요합니다.`);
      i++;
      return v;
    };
    if (a === '--backend') {
      const b = need();
      if (b !== 'auto' && !(BACKENDS as readonly string[]).includes(b)) throw new StudioError('--backend는 claude, codex, antigravity, gemini, auto 중 하나입니다.');
      o.backend = b as ServeOptions['backend'];
    } else if (a === '--port') {
      const n = Number(need());
      if (!Number.isInteger(n) || n < 0 || n > 65535) throw new StudioError('--port는 0~65535 사이 정수입니다.');
      o.port = n;
    } else if (a === '--parallel') {
      const n = Number(need());
      if (!Number.isInteger(n) || n < 1 || n > 8) throw new StudioError('--parallel은 1~8 사이 정수입니다.');
      o.parallel = n;
    } else throw new StudioError(`알 수 없는 옵션: ${a}`);
  }
  return o;
}

/**
 * 바깥(run.mjs)에서 넣어 주는 것. vite 모듈 실행기는 serve.ts를 불러온 뒤 닫히므로,
 * 빌드(vite)와 어댑터(backends/)는 serve.ts 안에서 동적으로 불러오지 않고 받아서 씀
 */
export interface ServeDeps {
  /** 앱을 빌드해 index.html 글을 돌려줌 */
  build: () => Promise<string>;
  /** 'auto' 또는 도구 이름 → 쓸 수 있는 어댑터(설치·로그인 확인 포함). backends/index.ts의 pickBackend. null이면 화면에서 고름(ai가 있을 때만) */
  pick: (preference: BackendName | 'auto') => Promise<Adapter | null>;
  /** 화면에서 AI 고르기. 있으면 준비된 AI가 없어도 켜짐 */
  ai?: Chooser;
  log?: (line: string) => void;
  /** 시험용: 명부를 기다리는 시간 */
  rosterWaitMs?: number;
  /** 세특 밖의 길(종합의견) */
  extra?: ExtraRoutes;
}

/** 서버를 띄우고 주소를 돌려줌(끄기 전까지 계속 돎) */
export async function serve(argv: string[], deps: ServeDeps) {
  const o = parseServeArgs(argv);
  setBackendConcurrency(o.parallel);
  const log = deps.log ?? ((l: string) => console.error(l));
  let adapter: Adapter | null;
  try {
    adapter = await deps.pick(o.backend);
  } catch (e) {
    // 어댑터 오류 문구는 도구 상태만 담음(학생 글 없음)
    throw new StudioError(e instanceof Error && e.message ? e.message : '쓸 수 있는 도구를 찾지 못했습니다.');
  }
  if (!adapter && !deps.ai) throw new StudioError('쓸 수 있는 도구를 찾지 못했습니다.');
  if (adapter) deps.ai?.preset(adapter);
  const html = localizeHtml(await deps.build());
  const roster = new Roster();
  const bridge = new LocalBridge({ adapter: deps.ai ? () => deps.ai!.current() : adapter!, roster, parallel: o.parallel, log, rosterWaitMs: deps.rosterWaitMs, ...(deps.ai?.modelMode ? { modelMode: () => deps.ai!.modelMode!() } : {}) });
  const { server, url } = await startServer(html, bridge, roster, o.port, log, deps.ai, deps.extra);
  return { server, url, backend: adapter?.name ?? null, bridge, roster };
}

/* ───── 끄기 ───── */

/** 신호마다 뒷정리를 기다리는 상한. 창을 닫으면(SIGHUP) 윈도우가 몇 초 뒤 강제로 끝내므로 짧게 둠 */
export const STOP_LIMIT_MS = { SIGINT: 15_000, SIGBREAK: 15_000, SIGTERM: 15_000, SIGHUP: 4_000 } as const;
type StopSignal = keyof typeof STOP_LIMIT_MS;

/** 끌 때 자동 지우기를 마치지 못했을 때 남기는 기록. 선생님이 할 일은 넣지 않음 */
export const LEFTOVER_STOP_NOTE = '[정리] 안티그래비티 대화를 자동으로 지우려 했지만 다 지우지 못했을 수 있습니다. 따로 하실 일은 없습니다.';

export interface StopDeps {
  /** 진행 중인 요청을 끊고 임시 폴더·대화 지우기가 끝나기를 상한까지 기다림. backends/types.ts의 shutdownBackends */
  shutdown: (limitMs: number) => Promise<{ done: boolean; leftover: boolean }>;
  /** 이미 뜬 서버(아직 켜는 중이면 없음) */
  current: () => { server: Server; bridge: LocalBridge } | undefined;
  /** 켜는 중에 만든 임시 폴더 등 마지막에 치울 것 */
  cleanup?: () => void;
  log?: (line: string) => void;
  exit?: (code: number) => void;
}

/** 끄기 신호(Ctrl+C, Ctrl+Break, 창 닫기)를 받으면 뒷정리를 마치고 끝냄. 켜는 중에도 듣도록 맨 먼저 부름. 끄는 중인지와 수동 끄기 함수를 돌려줌 */
export function installStop(d: StopDeps): { readonly stopping: boolean; requestStop(signal?: StopSignal): Promise<void> } {
  const log = d.log ?? ((l: string) => console.error(l));
  const exit = d.exit ?? ((code: number) => process.exit(code));
  let stopping = false;
  const stop = async (signal: StopSignal = 'SIGTERM'): Promise<void> => {
    // 여러 번 눌러도 하던 정리를 이어 감(상한이 있어 멈춰 있지 않음)
    if (stopping) return;
    stopping = true;
    // 창이 닫혀 글을 쓸 곳이 없어도 정리는 끝까지 함
    process.stdout.on('error', () => {});
    process.stderr.on('error', () => {});
    log('끄는 중입니다. 진행 중인 요청을 멈추고 정리합니다.');
    let ok = false;
    try {
      const cur = d.current();
      cur?.bridge.close();
      cur?.server.close();
      const r = await d.shutdown(STOP_LIMIT_MS[signal]);
      ok = r.done;
      // 남은 대화 지우기는 shutdown이 어댑터 cleanup으로 이미 시도함. 선생님에게 지우기·다시 켜기를 시키지 않고 기록만 남김
      if (r.leftover || !r.done) log(LEFTOVER_STOP_NOTE);
      // 끊긴 요청의 마지막 응답이 화면에 닿을 만큼만 기다리고 남은 연결을 닫음
      await new Promise((done) => setTimeout(done, 100));
      cur?.server.closeAllConnections();
    } finally {
      try {
        d.cleanup?.();
      } finally {
        exit(ok ? 0 : 1);
      }
    }
  };
  for (const signal of Object.keys(STOP_LIMIT_MS) as StopSignal[]) process.on(signal, () => void stop(signal));
  return {
    get stopping() {
      return stopping;
    },
    requestStop: (signal: StopSignal = 'SIGTERM') => stop(signal),
  };
}
