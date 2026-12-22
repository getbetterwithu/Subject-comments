// 화면으로 진행(skills/seteuk-studio/scripts/serve.ts) 시험: 빌드본 바꿔 끼우기, 127.0.0.1 서버, /api/ai 연결부.
// 실제 도구는 부르지 않음(모의 어댑터). 앱의 「직접 설정」 연결이 그대로 이 서버로 오는지 앱 코드로 확인.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as XLSX from 'xlsx';
import type { Server } from 'node:http';
import {
  LocalBridge, Roster, bootScript, localizeHtml, parseServeArgs, rosterIds, serve, startServer, type Adapter, type RunInput,
} from '../../skills/seteuk-studio/scripts/serve';
import { busyMessage } from '../../skills/seteuk-studio/scripts/serve';
import { parseSurveyFile, detectSurvey } from '../../src/survey';
import { readFileSync } from 'node:fs';
import { createAnthropicProvider, KeyRing } from '../../src/ai';
import { BackendError } from '../../skills/seteuk-studio/scripts/backends/types';

const NAMES = ['김하늘', '이바다'];
const IDS = ['10101', '10102'];

const sha = (s: string): string => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;

/** 실제 빌드본과 같은 모양의 작은 HTML(맨 앞 접속 스크립트 + 그 해시를 담은 정책) */
function fakeBuilt(): string {
  // 실제 CSP_BOOT처럼 「<」가 들어 있음(for 반복문)
  const boot = '(function(){var a=[1];for(var i=0;i<a.length;i++){}var m=document.createElement("meta");m.content="connect-src https://api.anthropic.com";})();';
  const app = 'console.log(1)';
  return `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="script-src ${sha(boot)} ${sha(app)}; img-src data:"><script>${boot}</script></head><body><div id="app"></div><script>${app}</script></body></html>`;
}

function rosterFile(dir: string): string {
  const aoa = [['타임스탬프', '학번', '이름', '1. 기억에 남는 활동은?'], ...NAMES.map((n, i) => ['2026. 12. 1. 오후 1:00:00', IDS[i], n, '실험'])];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '응답');
  const f = join(dir, 'survey.xlsx');
  writeFileSync(f, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer);
  return f;
}

const body = (user: string, model = 'claude-sonnet-5-5'): string =>
  JSON.stringify({
    model,
    max_tokens: 100,
    system: [{ type: 'text', text: '고정 지식' }, { type: 'text', text: '작업 지시' }],
    messages: [{ role: 'user', content: user }],
    output_config: { effort: 'low', format: { type: 'json_schema', schema: { type: 'object', properties: { ok: { type: 'boolean' } } } } },
  });

let dir: string;
let roster: string;
/** 앱이 자동 저장한 작업에서 화면이 보내는 것과 같은 모양 */
let surveys: unknown;
const servers: Server[] = [];
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'seteuk-serve-test-'));
  roster = rosterFile(dir);
  const b = readFileSync(roster);
  const table = parseSurveyFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
  surveys = [{ table, detected: detectSurvey(table) }];
  return () => rmSync(dir, { recursive: true, force: true });
});
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise((r) => s.close(r))));
});

describe('빌드본 바꿔 끼우기', () => {
  it('맨 앞 스크립트와 그 해시만 바꾸고, 앱 스크립트 해시는 그대로', () => {
    const before = fakeBuilt();
    const after = localizeHtml(before);
    const boot = bootScript();
    expect(after).toContain(`<script>${boot}</script>`);
    expect(after).toContain(sha(boot));
    expect(after).toContain(sha('console.log(1)'));
    expect(after).not.toContain('api.anthropic.com');
  });

  it('접속처는 이 컴퓨터와 구글 설문·시트 API뿐이고, 그 밖의 바깥 주소는 막으며 「내 컴퓨터」 연결을 맨 위에 넣음(키 값 없음)', () => {
    const boot = bootScript();
    expect(boot).toContain(`connect-src https://127.0.0.1 'self' https://forms.googleapis.com https://sheets.googleapis.com`);
    expect(boot).not.toMatch(/anthropic\.com|openai|generativelanguage|example\.invalid/);
    // 와일드카드(*)나 스킴 전체 허용(https: )이 들어가면 안 됨
    const policy = /connect-src ([^";]+)/.exec(boot)?.[1]?.trim().split(/\s+/) ?? [];
    expect(policy).toEqual(['https://127.0.0.1', "'self'", 'https://forms.googleapis.com', 'https://sheets.googleapis.com']);
    expect(boot).toContain('"kind":"gateway"');
    expect(boot).toContain('location.origin+"/api/ai"');
    // 앱 main.ts가 보는 정책 모양(connect-src https://로 시작)
    expect(/(^|;)\s*connect-src\s+https:\/\//.test(`connect-src https://127.0.0.1 'self'`)).toBe(true);
  });

  it('스킬 화면에서는 단추를 누르기 전까지 구글 시트(드라이브)로 나가지 않고, 드라이브 저장을 부를 때만 나감', async () => {
    await import('../../src/app/screens/start');
    const { mountShell, show } = await import('../../src/app/router');
    const { saveToDrive } = await import('../../src/app/driveFlow');
    const urls: string[] = [];
    const orig = window.fetch;
    window.fetch = (async (u: RequestInfo | URL) => {
      urls.push(String(u));
      return new Response('{}');
    }) as typeof fetch;
    const origAB = Blob.prototype.arrayBuffer;
    vi.useFakeTimers({ toFake: ['setInterval'] });
    try {
      new Function(bootScript())();
      document.body.innerHTML = '<div id="app"></div>';
      mountShell(document.getElementById('app')!);
      show('start');
      await new Promise((r) => setTimeout(r, 0));
      expect(urls.some((u) => u.includes('googleapis.com'))).toBe(false);

      const driveUrls: string[] = [];
      await saveToDrive({
        requestToken: async () => ({ accessToken: 'fictional-token', expiresAt: Date.now() + 60_000 }),
        fetch: async (u) => {
          driveUrls.push(u);
          if (u.includes('/spreadsheets') && !u.includes('/values')) {
            return { ok: true, status: 200, json: async () => ({ spreadsheetId: 'sp1' }), text: async () => '' };
          }
          return { ok: true, status: 200, json: async () => ({}), text: async () => '' };
        },
      });
      expect(driveUrls.length).toBeGreaterThan(0);
      expect(driveUrls.every((u) => u.startsWith('https://sheets.googleapis.com/'))).toBe(true);
    } finally {
      vi.useRealTimers();
      window.fetch = orig;
      Blob.prototype.arrayBuffer = origAB;
    }
  });

  it('실제 빌드본(vite.config.ts의 CSP_BOOT)도 바꿔 끼움', async () => {
    const out = mkdtempSync(join(tmpdir(), 'seteuk-serve-build-'));
    try {
      const { build } = await import('vite');
      await build({ root: join(__dirname, '../..'), logLevel: 'silent', build: { outDir: out, emptyOutDir: true } });
      const built = readFileSync(join(out, 'index.html'), 'utf8');
      const old = /<script>([\s\S]*?)<\/script>/.exec(built)![1]!;
      expect(old).toContain('<'); // 실제 CSP_BOOT에는 「<」가 있음
      const after = localizeHtml(built);
      expect(after).toContain(`<script>${bootScript()}</script>`);
      expect(after).toContain(sha(bootScript()));
      expect(after).not.toContain(old);
      expect(after).not.toContain(sha(old));
      // 앱 스크립트와 나머지는 그대로
      expect(after.replace(`<script>${bootScript()}</script>`, '').replace(sha(bootScript()), '')).toBe(built.replace(`<script>${old}</script>`, '').replace(sha(old), ''));
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  }, 60_000);

  it('맨 앞 스크립트: 연결을 넣고, 자동 저장본의 설문을 명부로 보내고, AI 요청 전에는 명부를 먼저 보냄', async () => {
    const { emptyState, setInitial } = await import('../../src/app/store');
    const st = emptyState();
    st.works.subj.survey = (surveys as never[])[0]!;
    setInitial(st);
    const calls: { url: string; body: string }[] = [];
    const orig = window.fetch;
    window.fetch = (async (u: RequestInfo | URL, o?: RequestInit) => {
      calls.push({ url: String(u), body: String(o?.body ?? '') });
      return new Response('{}');
    }) as typeof fetch;
    const origAB = Blob.prototype.arrayBuffer;
    vi.useFakeTimers({ toFake: ['setInterval'] });
    try {
      new Function(bootScript())();
      const keys = JSON.parse(sessionStorage.getItem('seteuk.keys')!);
      expect(keys[0]).toMatchObject({ id: 'local-bridge', kind: 'gateway', gateway: { baseUrl: `${location.origin}/api/ai` } });
      expect(JSON.stringify(keys)).not.toMatch(/sk-|AIza/);
      await vi.waitFor(() => expect(calls.map((c) => c.url)).toEqual(['/api/roster']));
      expect(rosterIds(JSON.parse(calls[0]!.body).surveys).length).toBeGreaterThan(0);
      await window.fetch('/api/ai/v1/messages', { method: 'POST', body: '{}' });
      expect(calls.map((c) => c.url)).toEqual(['/api/roster', '/api/roster', '/api/ai/v1/messages']);
      await window.fetch('/other');
      expect(calls.at(-1)!.url).toBe('/other');
    } finally {
      setInitial(emptyState());
      vi.useRealTimers();
      window.fetch = orig;
      Blob.prototype.arrayBuffer = origAB;
    }
  });

  it('맨 앞 스크립트: 설정 화면에서 「내 컴퓨터」 줄의 「끝자리」와 「API 키 붙여 넣기」 칸만 숨김', async () => {
    await import('../../src/app/screens/settings');
    const { mountShell, show } = await import('../../src/app/router');
    const { addKey } = await import('../../src/app/keyStore');
    const orig = window.fetch;
    window.fetch = (async () => new Response('{}')) as typeof fetch;
    const origAB = Blob.prototype.arrayBuffer;
    vi.useFakeTimers({ toFake: ['setInterval'] });
    try {
      new Function(bootScript())();
      // 선생님이 전에 넣어 둔 다른 키가 있어도 그 줄의 끝자리는 그대로 보임
      addKey({ name: '', kind: 'anthropic', value: 'sk-ant-api03-TESTONLYzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzAB12' });
      document.body.innerHTML = '<div id="app"></div>';
      mountShell(document.getElementById('app')!);
      show('settings');
      // 앞 시험에서 넣은 같은 스타일이 남아 있을 수 있어 마지막 것만 봄
      const css = [...document.head.querySelectorAll('style')].at(-1)!.textContent ?? '';
      const hidden = css.split('}').filter(Boolean).flatMap((r) => [...document.querySelectorAll(r.split('{')[0]!)]);
      const bridgeTail = document.querySelector('[data-key="local-bridge"] .ktail');
      const paste = document.querySelector('#kvalue')!.closest('.line');
      expect(bridgeTail?.textContent).toContain('끝자리');
      expect(hidden).toEqual([bridgeTail, paste]);
      expect(document.querySelector('[data-key="local-bridge"] .kname')?.textContent).toBe('내 컴퓨터');
      expect(document.querySelector('[data-key="local-bridge"] .chip')?.textContent).toBe('연결됨');
      // 공유받은 키 칸은 앱에서 없어졌고, 「내 컴퓨터」(gateway 구조)는 그대로 목록 맨 위
      expect(document.querySelector('#gw, #gjson, #gkey, [data-act="addGw"]')).toBeNull();
      expect(document.body.textContent).not.toContain('공유받은');
      expect(document.querySelector('.keyrow')?.getAttribute('data-key')).toBe('local-bridge');
    } finally {
      vi.useRealTimers();
      window.fetch = orig;
      Blob.prototype.arrayBuffer = origAB;
    }
  });

  it('맨 앞 스크립트: 앱이 설문 파일을 읽는 순간 그 파일도 보내고, AI 요청은 그 뒤에 보냄. 명부 보내기가 실패하면 AI 요청을 보내지 않음', async () => {
    const { emptyState, setInitial } = await import('../../src/app/store');
    const st = emptyState();
    st.works.subj.survey = (surveys as never[])[0]!;
    setInitial(st);
    const calls: { url: string; body: string }[] = [];
    let rosterOk = true;
    const orig = window.fetch;
    const origAB = Blob.prototype.arrayBuffer;
    window.fetch = (async (u: RequestInfo | URL, o?: RequestInit) => {
      calls.push({ url: String(u), body: String(o?.body ?? '') });
      return new Response('{}', { status: String(u) === '/api/roster' && !rosterOk ? 400 : 200 });
    }) as typeof fetch;
    vi.useFakeTimers({ toFake: ['setInterval'] });
    try {
      new Function(bootScript())();
      await vi.waitFor(() => expect(calls.length).toBeGreaterThan(0));
      calls.length = 0;
      const file = new File([readFileSync(roster)], 'survey.xlsx');
      await file.arrayBuffer();
      await window.fetch('/api/ai/v1/messages', { method: 'POST', body: '{}' });
      const first = JSON.parse(calls[0]!.body) as { files: string[] };
      expect(calls[0]!.url).toBe('/api/roster');
      const r = new Roster();
      expect(r.addFiles(first.files)).toBe(4);
      expect(calls.at(-1)!.url).toBe('/api/ai/v1/messages');
      // 설문이 아닌 파일은 보내지 않음
      calls.length = 0;
      await new File(['x'], 'note.txt').arrayBuffer();
      rosterOk = false;
      await expect(window.fetch('/api/ai/v1/messages', { method: 'POST', body: '{}' })).rejects.toThrow();
      expect(calls.map((c) => c.url)).not.toContain('/api/ai/v1/messages');
    } finally {
      setInitial(emptyState());
      vi.useRealTimers();
      window.fetch = orig;
      Blob.prototype.arrayBuffer = origAB;
    }
  });

  it('맨 앞 스크립트: 작업을 막 바꾼 직후의 AI 요청에도 지금 연 작업의 명부가 먼저 가고, 받지 못하면 요청을 막음', async () => {
    const { emptyState, setInitial, update, state } = await import('../../src/app/store');
    const jobs = await import('../../src/app/jobs');
    const slice = (name: string, id: string): never => {
      const table = { sheetName: 'S', sheetNames: ['S'], headers: ['학번', '이름', '느낀 점'], rows: [[id, name, '좋았다']] };
      return { fileName: 'a.xlsx', title: '', table, detected: detectSurvey(table), useQuestions: [], common: false, firstSemester: '' } as never;
    };
    setInitial(emptyState());
    let server = new Roster();
    const leak = (t: string): boolean => {
      try {
        server.check(t);
        return false;
      } catch {
        return true;
      }
    };
    const sent: string[] = [];
    let mode: 'ok' | 'down' = 'ok';
    const orig = window.fetch;
    const origAB = Blob.prototype.arrayBuffer;
    window.fetch = (async (u: RequestInfo | URL, o?: RequestInit) => {
      if (String(u) === '/api/roster') {
        // 명부가 늦게 닿아도 AI 요청이 앞지르지 않아야 함
        await new Promise((r) => setTimeout(r, 30));
        if (mode === 'down') return new Response('{}', { status: 400 });
        server.add((JSON.parse(String(o?.body)) as { surveys: unknown }).surveys);
      } else sent.push(leak(String(o?.body)) ? '막힘' : '이름이 나감');
      return new Response('{}');
    }) as typeof fetch;
    const ask = (name: string): Promise<Response> => window.fetch('/api/ai/v1/messages', { method: 'POST', body: `${name} 학생` });
    vi.useFakeTimers({ toFake: ['setInterval'] });
    try {
      new Function(bootScript())();
      const a = await jobs.createJob();
      update((w) => void (w.survey = slice('김가온', '10301')));
      await jobs.createJob();
      expect(leak('이다솜')).toBe(false);
      // 저장도, 1초마다 보내는 것도 기다리지 않고 바로 물음
      update((w) => void (w.survey = slice('이다솜', '20102')));
      await ask('이다솜');
      expect(leak('이다솜')).toBe(true);
      // 뒤에서 앞 작업의 글을 쓰는 요청도 걸림
      expect(leak('김가온')).toBe(true);
      expect(sent).toEqual(['막힘']);
      // 서버를 다시 켜 명부가 비었어도, 되돌아온 작업의 명부가 요청보다 먼저 감
      server = new Roster();
      await Promise.all([jobs.openJob(a.id), ask('김가온')]);
      expect(state().works.subj.survey!.table.rows[0]![1]).toBe('김가온');
      expect(leak('김가온')).toBe(true);
      const n = sent.length;
      mode = 'down';
      await expect(ask('김가온')).rejects.toThrow();
      expect(sent).toHaveLength(n);
      // 앱이 명부를 내주지 못하면(고리가 없으면) 요청을 보내지 않음
      mode = 'ok';
      const hook = window.seteukSurveys;
      delete window.seteukSurveys;
      await expect(ask('김가온')).rejects.toThrow();
      window.seteukSurveys = hook;
      expect(sent).toHaveLength(n);
    } finally {
      setInitial(emptyState());
      vi.useRealTimers();
      window.fetch = orig;
      Blob.prototype.arrayBuffer = origAB;
    }
  });

  it('모양이 다른 HTML은 받지 않음', () => {
    expect(() => localizeHtml('<html><script>alert(1)</script></html>')).toThrow();
  });
});

const adapter = (run: (i: RunInput) => Promise<string>, name: Adapter['name'] = 'claude'): Adapter => ({ name, run });
const rosterOf = (): Roster => {
  const r = new Roster();
  r.add(surveys);
  return r;
};

describe('명부', () => {
  it('화면이 보낸 설문 표에서 이름·학번만 뽑고, 여러 번 받으면 합침', () => {
    expect([...new Set(rosterIds(surveys))].sort()).toEqual([...NAMES, ...IDS].sort());
    const r = new Roster();
    expect(r.size).toBe(0);
    expect(r.add(surveys)).toBe(4);
    expect(r.add(surveys)).toBe(0);
    expect(r.add([{ detected: { students: [{ name: '최별', studentId: '10201' }] } }])).toBe(2);
  });

  it('모양이 다른 것은 무시', () => {
    expect(rosterIds(null)).toEqual([]);
    expect(rosterIds([{ table: { headers: 1 } }, 3])).toEqual([]);
  });
});

describe('연결부', () => {

  it('앱 요청을 어댑터 입력으로 바꾸고, 답을 Messages 응답으로 돌려줌', async () => {
    const seen: RunInput[] = [];
    const bridge = new LocalBridge({ adapter: adapter(async (i) => (seen.push(i), '{"ok":true}')), roster: rosterOf() });
    const [status, res] = await bridge.handle(body('학생 A의 응답'));
    expect(status).toBe(200);
    expect(seen[0]).toEqual({ app: 'seteuk', task: 'seteuk', model: 'claude-sonnet-5-5', system: '고정 지식\n\n작업 지시', user: '학생 A의 응답', schema: { type: 'object', properties: { ok: { type: 'boolean' } } }, effort: 'low' });
    expect((res as { content: { text: string }[] }).content[0]!.text).toBe('{"ok":true}');
  });

  it('명부가 오기 전에는 보내지 않음(멈춤은 아님)', async () => {
    let calls = 0;
    const r = new Roster();
    const bridge = new LocalBridge({ adapter: adapter(async () => (calls++, '{"ok":true}')), roster: r, rosterWaitMs: 50 });
    expect((await bridge.handle(body('학생 A')))[0]).toBe(400);
    expect(bridge.stopped).toBe(false);
    // 기다리는 사이 명부가 오면 보냄
    const pending = bridge.handle(body('학생 A'));
    r.add(surveys);
    expect((await pending)[0]).toBe(200);
    expect(calls).toBe(1);
  });

  it('이름·학번·연락처가 있으면 보내지 않고, 그 뒤 요청도 모두 막음', async () => {
    let calls = 0;
    const bridge = new LocalBridge({ adapter: adapter(async () => (calls++, '{"ok":true}')), roster: rosterOf() });
    expect((await bridge.handle(body('이바다가 발표함')))[0]).toBe(400);
    expect(bridge.stopped).toBe(true);
    expect((await bridge.handle(body('학생 A')))[0]).toBe(400);
    expect(calls).toBe(0);
    const b2 = new LocalBridge({ adapter: adapter(async () => '{"ok":true}'), roster: rosterOf() });
    expect((await b2.handle(body('연락처 010-1234-5678')))[0]).toBe(400);
  });

  it('응답 형식(schema)·모델 이름도 검사함', async () => {
    const b1 = new LocalBridge({ adapter: adapter(async () => '{"ok":true}'), roster: rosterOf() });
    const withSchema = JSON.parse(body('학생 A'));
    withSchema.output_config.format.schema.description = '10101 학생용';
    expect((await b1.handle(JSON.stringify(withSchema)))[0]).toBe(400);
    const b2 = new LocalBridge({ adapter: adapter(async () => '{"ok":true}'), roster: rosterOf() });
    expect((await b2.handle(body('학생 A', 'claude-김하늘')))[0]).toBe(400);
  });

  it('멈추면 기다리던 요청도 보내지 않고, 이미 나간 요청의 답도 돌려주지 않음', async () => {
    const started: string[] = [];
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    const bridge = new LocalBridge({
      adapter: adapter(async (i) => {
        started.push(i.user);
        await gate;
        return '{"ok":true}';
      }),
      roster: rosterOf(),
      parallel: 1,
    });
    const first = bridge.handle(body('학생 A'));
    const queued = bridge.handle(body('학생 B'));
    await new Promise((r) => setTimeout(r, 20));
    expect((await bridge.handle(body('김하늘')))[0]).toBe(400);
    open();
    expect((await first)[0]).toBe(400);
    expect((await queued)[0]).toBe(400);
    expect(started).toEqual(['학생 A']);
  });

  it('답에 식별 정보가 있으면 돌려주지 않고 멈춤', async () => {
    const bridge = new LocalBridge({ adapter: adapter(async () => '{"name":"김하늘"}'), roster: rosterOf() });
    expect((await bridge.handle(body('학생 A')))[0]).toBe(400);
    expect(bridge.stopped).toBe(true);
  });

  it('도구 실패는 529로 뭉개지 않고 400과 실패 갈래 문장으로 알리며, 오류 원문은 넘기지 않음', async () => {
    const bridge = new LocalBridge({ adapter: adapter(async () => { throw new Error('학생 글 원문'); }, 'codex'), roster: rosterOf() });
    const [status, res] = await bridge.handle(body('학생 A'));
    expect(status).toBe(400);
    expect(JSON.stringify(res)).not.toContain('학생 글 원문');
  });

  it('다시 부르면 안 되는 실패는 400과 고정 문장으로 알리고, 앱은 다시 시도하지 않으며 그 문장을 보임', async () => {
    let calls = 0;
    const text = 'GPT 사용량을 다 썼습니다. 사용량이 풀린 뒤에 이어서 쓰면 됩니다. 지금까지 쓴 글은 저장되어 있습니다.';
    const bridge = new LocalBridge({
      adapter: adapter(async () => { calls++; throw new BackendError('antigravity', 'cleanup_failed', text, { noRetry: true }); }, 'antigravity'),
      roster: rosterOf(),
    });
    const params = { system: '작업 지시', cacheable: '고정 지식', user: '학생 A', effort: 'medium' as const, maxTokens: 1000, schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false } };
    const viaApp = (b: LocalBridge) => new KeyRing('anthropic', [{ id: 'k', value: 'local-bridge' }]).run(
      (apiKey) => createAnthropicProvider({
        apiKey, model: 'claude-opus-5-5', baseUrl: 'http://127.0.0.1:1/api/ai', refusalFallback: false,
        fetch: async (_u, init) => {
          const [status, res] = await b.handle(String(init?.body));
          return new Response(JSON.stringify(res), { status, headers: { 'content-type': 'application/json' } });
        },
      }).generateJSON(params),
      { sleep: async () => {} },
    );
    const r = await viaApp(bridge);
    expect(r).toMatchObject({ status: 'error', error: { kind: 'bad_request', status: 400 } });
    expect((r as { error: Error }).error.message).toBe(text);
    expect(calls).toBe(1);
    // 시간 초과도 529로 뭉개지 않아 앱이 겹 재시도하지 않음
    let plain = 0;
    const t = await viaApp(new LocalBridge({ adapter: adapter(async () => { plain++; throw new BackendError('antigravity', 'timeout', 'x'); }, 'antigravity'), roster: rosterOf() }));
    expect(t).toMatchObject({ status: 'error', error: { kind: 'bad_request', status: 400 } });
    expect(plain).toBe(1);
  });

  it('끄기 시작하면 기다리던 요청도 새 요청도 도구로 보내지 않음', async () => {
    const started: string[] = [];
    let cut!: () => void;
    const bridge = new LocalBridge({
      adapter: adapter((i) => { started.push(i.user); return new Promise((_ok, no) => (cut = () => no(new Error('취소')))); }),
      roster: rosterOf(),
      parallel: 1,
    });
    const first = bridge.handle(body('학생 A'));
    const queued = bridge.handle(body('학생 B'));
    await new Promise((r) => setTimeout(r, 20));
    bridge.close();
    cut();
    for (const r of [await first, await queued, await bridge.handle(body('학생 C'))]) {
      expect(r[0]).toBe(400);
      expect(JSON.stringify(r[1])).toContain('끄는 중');
    }
    expect(started).toEqual(['학생 A']);
  });

  it('동시에 부르는 수를 지킴', async () => {
    let active = 0;
    let peak = 0;
    const run = async () => {
      peak = Math.max(peak, ++active);
      await new Promise((r) => setTimeout(r, 20));
      active--;
      return '{"ok":true}';
    };
    const bridge = new LocalBridge({ adapter: adapter(run), roster: rosterOf(), parallel: 2 });
    await Promise.all(Array.from({ length: 6 }, () => bridge.handle(body('학생 A'))));
    expect(peak).toBe(2);
  });
});

describe('서버', () => {
  async function up(run: (i: RunInput) => Promise<string> = async () => '{"ok":true}', r = rosterOf()) {
    const bridge = new LocalBridge({ adapter: adapter(run), roster: r, rosterWaitMs: 50 });
    const s = await startServer(localizeHtml(fakeBuilt()), bridge, r, 0);
    servers.push(s.server);
    return s;
  }

  it('127.0.0.1에만 열고 화면을 줌', async () => {
    const { server, url } = await up();
    expect((server.address() as { address: string }).address).toBe('127.0.0.1');
    const res = await fetch(url);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain(bootScript());
    expect((await fetch(`${url}other.js`)).status).toBe(404);
  });

  it('다른 사이트에서 온 요청·다른 주소 이름은 받지 않음', async () => {
    const { url } = await up();
    const post = (headers: Record<string, string>) => fetch(`${url}api/ai/v1/messages`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: body('학생 A') });
    expect((await post({})).status).toBe(403);
    expect((await post({ origin: 'https://evil.example' })).status).toBe(403);
    expect((await post({ origin: url.slice(0, -1) })).status).toBe(200);
  });

  it('화면이 보낸 명부를 받은 뒤부터 AI 요청을 보냄', async () => {
    const r = new Roster();
    const { url } = await up(undefined, r);
    const origin = url.slice(0, -1);
    const post = (path: string, b: string) => fetch(`${url}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: b });
    expect((await post('api/ai/v1/messages', body('학생 A'))).status).toBe(400);
    const res = await post('api/roster', JSON.stringify({ surveys }));
    expect(await res.json()).toEqual({ ok: true, size: 4 });
    expect((await post('api/ai/v1/messages', body('학생 A'))).status).toBe(200);
    expect((await post('api/roster', '{')).status).toBe(400);
    const other = await fetch(`${url}api/roster`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: '{}' });
    expect(other.status).toBe(403);
  });

  it('명부 받기가 실패하면 다시 받을 때까지 AI 요청을 보내지 않음', async () => {
    const r = rosterOf();
    const { url } = await up(undefined, r);
    const origin = url.slice(0, -1);
    const post = (path: string, b: string) => fetch(`${url}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: b });
    expect((await post('api/roster', JSON.stringify({ files: ['bm90IGEgc3VydmV5'] }))).status).toBe(400);
    expect(r.failed).toBe(true);
    expect((await post('api/ai/v1/messages', body('학생 A'))).status).toBe(400);
    expect((await post('api/roster', JSON.stringify({ surveys }))).status).toBe(200);
    expect((await post('api/ai/v1/messages', body('학생 A'))).status).toBe(200);
  });

  it('앱의 「직접 설정」 연결(Anthropic SDK)이 그대로 이 서버로 와서 답을 받음', async () => {
    const seen: RunInput[] = [];
    const { url } = await up(async (i: RunInput) => (seen.push(i), '{"ok":true}'));
    const origin = url.slice(0, -1);
    const p = createAnthropicProvider({
      apiKey: 'local-bridge',
      model: 'claude-opus-5-5',
      baseUrl: `${origin}/api/ai`,
      authHeader: 'x-api-key',
      refusalFallback: false,
      // 브라우저는 같은 주소에서 부르면 Origin을 붙임
      fetch: (u, init) => fetch(u, { ...init, headers: { ...Object.fromEntries(new Headers(init?.headers).entries()), origin } }),
    });
    const r = await p.generateJSON<{ ok: boolean }>({
      system: '작업 지시', cacheable: '고정 지식', user: '학생 A', effort: 'medium', maxTokens: 1000,
      schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false },
    });
    expect(r.data).toEqual({ ok: true });
    expect(seen[0]!.model).toBe('claude-opus-5-5');
    expect(seen[0]!.system).toBe('고정 지식\n\n작업 지시');
  });
});

describe('명령', () => {
  it('옵션', () => {
    expect(parseServeArgs([])).toEqual({ backend: 'auto', port: 4780, parallel: 3 });
    expect(parseServeArgs(['--backend', 'codex', '--port', '0', '--parallel', '2'])).toEqual({ backend: 'codex', port: 0, parallel: 2 });
    expect(() => parseServeArgs(['--backend', 'openai'])).toThrow();
    expect(() => parseServeArgs(['--roster', 'x'])).toThrow();
  });

  it('고른 도구로 띄우고, 빌드본을 바꿔 끼워 줌(모의 어댑터)', async () => {
    const asked: string[] = [];
    const s = await serve(['--port', '0'], {
      build: async () => fakeBuilt(),
      pick: async (p) => (asked.push(p), adapter(async () => '{"ok":true}', 'gemini')),
      log: () => {},
    });
    servers.push(s.server);
    expect(asked).toEqual(['auto']);
    expect(s.backend).toBe('gemini');
    expect(s.roster.size).toBe(0);
    expect(s.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
    expect(await (await fetch(s.url)).text()).toContain(bootScript());
  });

  it('쓸 도구가 없으면 시작하지 않음', async () => {
    await expect(serve([], { build: async () => fakeBuilt(), pick: async () => { throw new Error('로그인된 도구가 없습니다.'); } })).rejects.toThrow('로그인된 도구가 없습니다.');
  });
});

describe('자리(포트)를 다른 프로그램이 쓸 때의 안내', () => {
  it('설치 안내와 같은 차례: 닫고 다시 켜기 → 못 닫으면 4781번, 그때 안 되는 것', () => {
    const w = busyMessage(4780, 'C:\\세특\\app', 'win32');
    expect(w).toContain('같은 자리(4780번)');
    expect(w).toContain('그 프로그램을 닫은 뒤');
    expect(w).toContain('"C:\\세특\\app\\start.cmd" --port 4781');
    expect(w).toContain('구글 로그인이 되지 않아');
    expect(w).toContain('드라이브 저장·불러오기도 쓸 수 없습니다');
    expect(w.indexOf('닫은 뒤')).toBeLessThan(w.indexOf('--port 4781'));
    expect(busyMessage(4780, '/앱', 'darwin')).toContain('"/앱/start.sh" --port 4781');
  });
});
