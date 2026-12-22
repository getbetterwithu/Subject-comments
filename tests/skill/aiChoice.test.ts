// 화면에서 AI 고르기: 상태·고르기·로그인(가짜 도구만 씀), 새 주소의 검사, 앱 쪽 aiChoice.ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { AiChoice, ChoiceError, createAntigravityBackend, desktopAppDirs, extendCliPath, fileStore, installWindowCommand, loginWindowCommand, windowsCli, type AiId, type BackendAdapter, type BackendStatus, type ChoiceOptions } from '../../skills/seteuk-studio/scripts/backends';
import { LocalBridge, Roster, bootScript, serve } from '../../skills/seteuk-studio/scripts/serve';
import { chooseAi, getAiStatus, installAi, openAiLogin } from '../../src/app/aiChoice';

type Mark = 'ready' | 'login' | 'install';
const cleanups: (() => unknown)[] = [];
afterEach(async () => { for (const f of cleanups.splice(0)) await f(); });
const tempDir = (name = 'choice-'): string => {
  const d = mkdtempSync(join(tmpdir(), name));
  cleanups.push(() => rmSync(d, { recursive: true, force: true }));
  return d;
};

const statusOf = (name: AiId, m: Mark): BackendStatus => ({ name, installed: m !== 'install', loggedIn: m === 'ready', available: m === 'ready' });
function tools(marks: Record<AiId, Mark>, run?: (id: AiId) => Promise<string>) {
  const calls: string[] = [];
  const one = (name: AiId): BackendAdapter => ({
    name,
    mapModel: () => undefined,
    detect: async () => (calls.push(name), statusOf(name, marks[name])),
    run: async () => (run ? run(name) : JSON.stringify({ from: name })),
  });
  return { marks, calls, adapters: { codex: one('codex'), claude: one('claude'), antigravity: one('antigravity') } };
}
const choiceOf = (t: ReturnType<typeof tools>, o: Partial<ChoiceOptions> = {}) => new AiChoice({ adapters: t.adapters, openLogin: async () => {}, ...o });

const ask = (user: string): string => JSON.stringify({ model: 'claude-sonnet-5-5', messages: [{ role: 'user', content: user }], output_config: { format: { schema: { type: 'object' } } } });

describe('AI 고르기', () => {
  it('셋의 상태를 이름표와 함께 알리고, 준비된 것이 둘 이상이면 고르지 않은 채로 둔다', async () => {
    const s = await choiceOf(tools({ codex: 'ready', claude: 'ready', antigravity: 'install' })).status();
    expect(s.local).toBe(true);
    expect(s.chosen).toBeNull();
    expect(s.list.map((x) => [x.id, x.label, x.state])).toEqual([['codex', 'ChatGPT', 'ready'], ['claude', 'Claude', 'ready'], ['antigravity', 'Gemini(구글)', 'install']]);
  });

  it('로그인 방식이 맞지 않는 도구는 「로그인」 상태로 그 도구의 안내를 보이고, 고르면 같은 안내로 막는다', async () => {
    const t = tools({ codex: 'ready', claude: 'ready', antigravity: 'install' });
    const wrong: BackendStatus = { name: 'codex', installed: true, loggedIn: false, available: false, loginHint: 'ChatGPT 계정으로 다시 로그인해 주세요.' };
    t.adapters.codex.detect = async () => wrong;
    const c = choiceOf(t);
    const gpt = (await c.status()).list.find((x) => x.id === 'codex')!;
    expect([gpt.state, gpt.hint]).toEqual(['login', 'ChatGPT 계정으로 다시 로그인해 주세요.']);
    await expect(c.choose('codex')).rejects.toThrow('ChatGPT 계정으로 다시 로그인해 주세요.');
  });

  it('준비된 것이 하나뿐이면 골라 둔 상태로 알리되 적어 두지는 않는다', async () => {
    const save = vi.fn();
    const c = choiceOf(tools({ codex: 'login', claude: 'ready', antigravity: 'install' }), { store: { load: () => null, save } });
    expect((await c.status()).chosen).toBe('claude');
    expect(save).not.toHaveBeenCalled();
  });

  it('고른 것을 설정 파일에 적고 다음에 켤 때 쓴다. 다른 설정은 남기고, 깨진 파일은 고르지 않은 것으로 본다', async () => {
    const file = join(tempDir(), '한글 폴더', 'settings.json');
    const t = tools({ codex: 'ready', claude: 'ready', antigravity: 'ready' });
    await choiceOf(t, { store: fileStore(file) }).choose('codex');
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), other: 1 }));
    const again = choiceOf(t, { store: fileStore(file) });
    expect(again.chosen).toBe('codex');
    await again.choose('claude');
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ ai: 'claude', other: 1 });
    writeFileSync(file, '{');
    expect(fileStore(file).load()).toBeNull();
    writeFileSync(file, '{"ai":"gemini"}');
    expect(fileStore(file).load()).toBeNull();
  });

  it('준비되지 않은 것을 고르면 이유를 말하고 앞에 고른 것을 그대로 쓴다. 준비되면 바뀐다', async () => {
    const t = tools({ codex: 'ready', claude: 'login', antigravity: 'install' });
    const c = choiceOf(t);
    await c.choose('codex');
    await expect(c.choose('claude')).rejects.toThrow('Claude 로그인이 필요합니다');
    await expect(c.choose('antigravity')).rejects.toBeInstanceOf(ChoiceError);
    expect(c.chosen).toBe('codex');
    t.marks.claude = 'ready';
    expect((await c.choose('claude')).chosen).toBe('claude');
  });

  it('잇달아 고르면 늦게 끝난 앞의 것이 나중에 고른 것을 덮지 않는다', async () => {
    const t = tools({ codex: 'ready', claude: 'ready', antigravity: 'ready' });
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    const slow = t.adapters.codex.detect;
    t.adapters.codex.detect = async () => { await gate; return slow(); };
    const c = choiceOf(t, { waitMs: 10 });
    const first = c.choose('codex');
    await c.choose('claude');
    open();
    await first;
    expect(c.chosen).toBe('claude');
  });

  it('확인이 오래 걸리면 그 도구만 checking으로 먼저 답하고, 다시 확인을 거듭 눌러도 도구를 거듭 띄우지 않는다', async () => {
    const t = tools({ codex: 'ready', claude: 'ready', antigravity: 'ready' });
    let open!: () => void;
    t.adapters.claude.detect = async () => { await new Promise<void>((r) => (open = r)); return statusOf('claude', 'ready'); };
    const c = choiceOf(t, { waitMs: 20 });
    expect((await c.status()).list.map((x) => x.state)).toEqual(['ready', 'checking', 'ready']);
    open();
    expect((await c.status(true)).list.every((x) => x.state === 'ready')).toBe(true);
    await c.status(true);
    expect(t.calls.filter((x) => x === 'codex')).toHaveLength(1);
  });

  it('구글은 상태를 볼 때 모델을 부르지 않고, 로그인 확인에서 나온 글을 옮기지 않는다', async () => {
    const seen: string[][] = [];
    const agy = (code: number) => createAntigravityBackend(async (r) => {
      seen.push(r.args);
      const login = r.args[0] === 'login';
      return { stdout: login ? 'someone@example.com' : '1.6.1', stderr: '', exitCode: login ? code : 0, signal: null, timedOut: false, aborted: false, notFound: false };
    });
    const on = await agy(0).peek!();
    expect(on).toMatchObject({ installed: true, loggedIn: true });
    expect(await agy(1).peek!()).toMatchObject({ installed: true, loggedIn: false, available: false });
    expect(seen).toEqual([['--version'], ['login', '--status'], ['--version'], ['login', '--status']]);
    expect(JSON.stringify(on)).not.toContain('@');
  });
});

describe('바꾼 뒤의 요청', () => {
  it('진행 중인 요청은 앞 AI가 끝내고 다음 요청부터 바뀐다. 이름표 막음은 그대로 이어진다', async () => {
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    const t = tools({ codex: 'ready', claude: 'ready', antigravity: 'install' }, async (id) => {
      if (id === 'codex') await gate;
      return JSON.stringify({ from: id });
    });
    const c = choiceOf(t);
    const roster = new Roster();
    const bridge = new LocalBridge({ adapter: () => c.current(), roster, rosterWaitMs: 20 });
    const text = ([status, res]: [number, unknown]) => [status, (res as { content?: { text: string }[] }).content?.[0]?.text];
    const none = await bridge.handle(ask('학생 A'));
    expect(none[0]).toBe(400);
    expect(JSON.stringify(none[1])).toContain('어떤 AI로 쓸지 먼저 골라 주세요');
    await c.choose('codex');
    expect((await bridge.handle(ask('학생 A')))[0]).toBe(400); // 이름표가 아직 없음
    roster.add([{ detected: { students: [{ name: '최별빛', studentId: '10201' }] } }]);
    const first = bridge.handle(ask('학생 A'));
    await c.choose('claude');
    expect(text(await bridge.handle(ask('학생 A')))).toEqual([200, '{"from":"claude"}']);
    open();
    expect(text(await first)).toEqual([200, '{"from":"codex"}']);
    // 바꾼 뒤에도 이름이 걸리면 멈추고, 다시 바꿔도 풀리지 않음
    expect((await bridge.handle(ask('최별빛이 발표함')))[0]).toBe(400);
    await c.choose('codex');
    expect((await bridge.handle(ask('학생 A')))[0]).toBe(400);
    expect(bridge.stopped).toBe(true);
  });
});

/** 접속 스크립트가 든 가장 작은 화면 */
async function up(ai: AiChoice): Promise<{ url: string; roster: Roster }> {
  const { createHash } = await import('node:crypto');
  const boot = 'var a="connect-src https://api.anthropic.com";';
  const html = `<html><head><meta content="'sha256-${createHash('sha256').update(boot).digest('base64')}'"><script>${boot}</script></head></html>`;
  const s = await serve(['--port', '0'], { build: async () => html, pick: async () => null, ai, log: () => {}, rosterWaitMs: 20 });
  cleanups.push(() => new Promise((r) => { (s.server as Server).close(r); s.server.closeAllConnections(); }));
  return { url: s.url, roster: s.roster };
}

describe('새 주소', () => {
  const json = { 'content-type': 'application/json' };

  it('준비된 AI가 하나도 없어도 켜지고, 상태를 돌려준다', async () => {
    const { url } = await up(choiceOf(tools({ codex: 'install', claude: 'install', antigravity: 'install' })));
    expect((await fetch(url)).status).toBe(200);
    const s = await (await fetch(`${url}api/status`, { headers: json })).json();
    expect(s).toMatchObject({ local: true, chosen: null });
    expect(s.list).toHaveLength(3);
  });

  it('다른 사이트에서 온 것, 형식이 다른 것, 없는 AI는 받지 않는다', async () => {
    const login = vi.fn(async () => {});
    const c = choiceOf(tools({ codex: 'ready', claude: 'ready', antigravity: 'install' }), { openLogin: login });
    const { url } = await up(c);
    const origin = url.slice(0, -1);
    const get = async (h: Record<string, string>) => (await fetch(`${url}api/status`, { headers: h })).status;
    expect(await get({ ...json, origin: 'https://evil.example' })).toBe(403);
    expect(await get({ ...json, 'sec-fetch-site': 'cross-site' })).toBe(403);
    expect(await get({})).toBe(415);
    expect(await get({ ...json, origin })).toBe(200);
    for (const path of ['choose', 'login']) {
      const post = async (h: Record<string, string>, body = '{"id":"claude"}', method = 'POST') => (await fetch(`${url}api/${path}`, { method, headers: h, ...(method === 'POST' ? { body } : {}) })).status;
      expect(await post(json)).toBe(403);
      expect(await post({ ...json, origin: 'https://evil.example' })).toBe(403);
      expect(await post({ 'content-type': 'text/plain', origin })).toBe(415);
      expect(await post({ ...json, origin }, '{"id":"gemini"}')).toBe(400);
      expect(await post({ ...json, origin }, 'null')).toBe(400);
      expect(await post({ ...json, origin }, '{')).toBe(400);
      expect(await post({ ...json, origin }, '', 'GET')).toBe(404);
    }
    // DNS 재바인딩: 다른 이름으로 온 요청
    const { request } = await import('node:http');
    const other = await new Promise((r) => request(`${url}api/status`, { headers: { ...json, host: 'evil.example' } }, (res) => { res.resume(); r(res.statusCode); }).end());
    expect(other).toBe(421);
    expect(c.chosen).toBeNull();
    expect(login).not.toHaveBeenCalled();
  });

  it('고르기가 안 되면 409와 이유, 뜻밖의 오류는 원문 없이 알린다', async () => {
    const { url } = await up(choiceOf(tools({ codex: 'login', claude: 'ready', antigravity: 'install' }), { openLogin: async () => { throw new Error('C:\\비밀 경로'); } }));
    const post = (path: string, id: string) => fetch(`${url}api/${path}`, { method: 'POST', headers: { ...json, origin: url.slice(0, -1) }, body: JSON.stringify({ id }) });
    const no = await post('choose', 'codex');
    expect(no.status).toBe(409);
    expect((await no.json()).error).toContain('ChatGPT 로그인이 필요합니다');
    const bad = await post('login', 'codex');
    expect(bad.status).toBe(409);
    expect(await bad.text()).not.toContain('비밀 경로');
  });
});

describe('앱 쪽(src/app/aiChoice.ts)', () => {
  it('공개 웹사이트에서는 아무 데도 묻지 않고 local=false', async () => {
    const f = vi.spyOn(globalThis, 'fetch');
    cleanups.push(() => f.mockRestore());
    expect(await getAiStatus(true)).toEqual({ local: false, chosen: null, list: [] });
    expect(f).not.toHaveBeenCalled();
  });

  it('설치한 화면에서는 확인이 끝날 때까지 기다려 돌려주고, 고르기·로그인·이유가 그대로 이어진다', async () => {
    const t = tools({ codex: 'ready', claude: 'login', antigravity: 'install' });
    const slow = t.adapters.codex.detect;
    t.adapters.codex.detect = async () => { await new Promise((r) => setTimeout(r, 300)); return slow(); };
    const login = vi.fn(async () => {});
    const { url } = await up(choiceOf(t, { waitMs: 20, openLogin: login }));
    // 이 서버가 화면에 넣는 정책 그대로
    const meta = document.createElement('meta');
    meta.httpEquiv = 'Content-Security-Policy';
    meta.content = /m\.content="([^"]+)"/.exec(bootScript())![1]!;
    document.head.append(meta);
    cleanups.push(() => meta.remove());
    const real = globalThis.fetch;
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation((u, o) => real(new URL(String(u), url), { ...o, headers: { ...(o?.headers as object), origin: url.slice(0, -1) } }));
    cleanups.push(() => f.mockRestore());
    const s = await getAiStatus();
    expect(s.list.map((x) => x.state)).toEqual(['ready', 'login', 'install']);
    expect(s.chosen).toBe('codex');
    await expect(chooseAi('claude')).rejects.toThrow('Claude 로그인이 필요합니다');
    await openAiLogin('claude');
    expect(login).toHaveBeenCalledWith('claude');
    t.marks.claude = 'ready';
    expect((await chooseAi('claude')).chosen).toBe('claude');
    f.mockRejectedValue(new TypeError('fetch failed'));
    await expect(getAiStatus()).rejects.toThrow('학생부 작업실이 꺼져 있습니다');
  });
});

describe('도구 찾기와 로그인 창', () => {
  it('설치 자리는 PATH 뒤에 한 번만 덧붙이고, GPT 앱 안의 codex는 다른 곳에 없을 때만 찾는다', () => {
    const dir = tempDir();
    const appDirs = vi.fn(() => [join(dir, 'gpt-app')]);
    const env: NodeJS.ProcessEnv = { Path: dir, PATH: undefined, USERPROFILE: dir, LOCALAPPDATA: join(dir, 'L'), APPDATA: join(dir, 'R') };
    delete env.PATH;
    if (process.platform !== 'win32') { env.PATH = dir; delete env.Path; }
    const key = process.platform === 'win32' ? 'Path' : 'PATH';
    extendCliPath(env, appDirs);
    const once = env[key]!;
    expect(once.split(delimiter)[0]).toBe(dir);
    extendCliPath(env, appDirs);
    expect(env[key]).toBe(once);
    if (process.platform !== 'win32') return;
    expect(once.split(delimiter).at(-1)).toBe(join(dir, 'gpt-app'));
    writeFileSync(join(dir, 'codex.cmd'), '');
    appDirs.mockClear();
    extendCliPath(env, appDirs);
    expect(appDirs).not.toHaveBeenCalled();
  });

  it('npm으로 설치한 claude는 패키지 안의 프로그램으로 연다', () => {
    const dir = tempDir();
    const bin = join(dir, 'node_modules', '@anthropic-ai', 'claude-code', 'bin');
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'claude.exe'), '');
    expect(windowsCli('claude', ['-p'], { Path: dir })).toEqual({ command: join(bin, 'claude.exe'), args: ['-p'] });
    writeFileSync(join(dir, 'claude.exe'), '');
    expect(windowsCli('claude', ['-p'], { Path: dir }).command).toBe('claude');
  });

  it('로그인 창은 도구의 공식 로그인을 그대로 띄우고, 키와 토큰 환경변수는 넘기지 않는다', () => {
    const dir = tempDir('로그인 창 ');
    const fake = join(dir, 'fake.mjs');
    writeFileSync(fake, `import { writeFileSync } from 'node:fs'; writeFileSync(process.argv[2], JSON.stringify(process.argv.slice(3)));`);
    const c = loginWindowCommand('claude', 'C:\\한글 폴더\\login-window.mjs', { ComSpec: 'cmd.exe' }, 'win32');
    expect(JSON.parse(Buffer.from(c.env.SETEUK_LOGIN_JOB!, 'base64').toString('utf8'))).toEqual({ label: 'Claude', command: 'claude', args: ['auth', 'login'] });
    expect(c.env.SETEUK_LOGIN).toBe('C:\\한글 폴더\\login-window.mjs');
    expect(c.args.join(' ')).not.toContain('한글');
    // 창 없이 가짜 도구로 끝까지
    const script = join(__dirname, '../../skills/seteuk-studio/scripts/login-window.mjs');
    const mark = join(dir, 'mark');
    const go = (args: string[]) => spawnSync(process.execPath, [script], { encoding: 'utf8', input: '', windowsHide: true, env: { ...process.env, SETEUK_LOGIN_JOB: Buffer.from(JSON.stringify({ label: 'GPT', command: process.execPath, args })).toString('base64') } });
    const ok = go([fake, mark, 'login']);
    expect(ok.status).toBe(0);
    expect(JSON.parse(readFileSync(mark, 'utf8'))).toEqual(['login']);
    expect(ok.stdout).toContain('로그인을 마쳤습니다');
    expect(go(['-e', 'process.exit(3)']).stdout).toContain('마치지 못했습니다');
    expect(existsSync(mark)).toBe(true);
  });

  it('맥은 터미널 창으로 띄우고 경로의 따옴표를 감싼다', () => {
    const c = loginWindowCommand('codex', "/Users/o'k 폴더/login-window.mjs", { PATH: '/usr/bin' }, 'darwin');
    expect(c.command).toBe('osascript');
    expect(c.args.at(-1)).toContain(`'/Users/o'\\''k 폴더/login-window.mjs'`);
  });

  it('로그인 단추를 두 번 눌러도 창은 하나, 설치되지 않은 것은 띄우지 않는다', async () => {
    const openLogin = vi.fn(async () => {});
    const c = choiceOf(tools({ codex: 'login', claude: 'login', antigravity: 'install' }), { openLogin });
    await c.status();
    await Promise.all([c.login('codex'), c.login('codex')]);
    expect(openLogin).toHaveBeenCalledTimes(1);
    await expect(c.login('antigravity')).rejects.toThrow('이 컴퓨터에 없습니다');
    expect(openLogin).toHaveBeenCalledTimes(1);
  });
});

describe('AI 설치 흐름(설정에서 더하기 · 데스크톱 앱 안 찾기)', () => {
  const json = { 'content-type': 'application/json' };

  it('설치는 설치 프로그램을 「AI만」으로 띄우고(윈도우는 검은 창 없이), 설치 프로그램에 넘기는 이름이 맞음', () => {
    const env: NodeJS.ProcessEnv = { ComSpec: 'cmd.exe', SystemRoot: 'C:\\Windows' };
    const pairs: [AiId, string][] = [['codex', 'gpt'], ['claude', 'claude'], ['antigravity', 'google']];
    for (const [id, name] of pairs) {
      const w = installWindowCommand(id, 'C:\\앱 폴더\\setup.ps1', env, 'win32');
      expect(w.command).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
      expect(w.args).toEqual(['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', 'C:\\앱 폴더\\setup.ps1', '-Ai', name, '-AiOnly']);
      expect('hidden' in w && w.hidden).toBe(true);
      const m = installWindowCommand(id, '/앱/setup.sh', {}, 'darwin');
      expect(m.args.at(-1)).toBe(`bash '/앱/setup.sh' ${name} ai-only`);
    }
  });

  it('설치 창은 두 번 눌러도 하나만, 설치할 길이 없으면 고정 문장', async () => {
    const open = vi.fn(async () => {});
    const c = choiceOf(tools({ codex: 'install', claude: 'install', antigravity: 'install' }), { openInstall: open });
    await c.install('claude');
    await c.install('claude');
    expect(open).toHaveBeenCalledTimes(1);
    const none = choiceOf(tools({ codex: 'install', claude: 'install', antigravity: 'install' }));
    await expect(none.install('codex')).rejects.toBeInstanceOf(ChoiceError);
    const s = await none.status();
    expect(s.list[0]!.hint).toContain('「설치하기」');
  });

  it('창 없이 설치하는 동안 installing, 끝나면 도구를 새로 보고, 안 되면 다시 하라고 알림', async () => {
    const t = tools({ codex: 'install', claude: 'install', antigravity: 'install' });
    const jobs: ((ok: boolean) => void)[] = [];
    const open = vi.fn(async () => ({ finished: new Promise<boolean>((r) => jobs.push(r)) }));
    const c = choiceOf(t, { openInstall: open });
    await c.status();
    await c.install('claude');
    let s = await c.status();
    expect(s.list[1]).toMatchObject({ state: 'install', installing: true });
    expect(s.list[1]!.hint).toContain('창 없이 설치하므로');
    await c.install('claude');
    expect(open).toHaveBeenCalledTimes(1);
    jobs[0]!(false);
    await new Promise((r) => setTimeout(r, 0));
    s = await c.status();
    expect(s.list[1]!.installing).toBeUndefined();
    expect(s.list[1]!.hint).toContain('설치하지 못했습니다');
    await c.install('claude');
    expect(open).toHaveBeenCalledTimes(2);
    t.marks.claude = 'login';
    jobs[1]!(true);
    await new Promise((r) => setTimeout(r, 0));
    s = await c.status();
    expect(s.list[1]).toMatchObject({ state: 'login' });
    expect(s.list[1]!.installing).toBeUndefined();
  });

  it('POST /api/install: 같은 화면에서만, 고른 AI의 설치 창을 띄움', async () => {
    const open = vi.fn(async () => {});
    const { url } = await up(choiceOf(tools({ codex: 'install', claude: 'ready', antigravity: 'install' }), { openInstall: open }));
    const origin = url.slice(0, -1);
    const post = (h: Record<string, string>, body: string) => fetch(`${url}api/install`, { method: 'POST', headers: h, body });
    expect((await post(json, '{"id":"codex"}')).status).toBe(403);
    expect((await post({ ...json, origin }, '{"id":"gemini"}')).status).toBe(400);
    expect((await post({ ...json, origin }, '{"id":"antigravity"}')).status).toBe(200);
    expect(open).toHaveBeenCalledWith('antigravity');
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"ok":true}', { status: 200, headers: json }));
    cleanups.push(() => f.mockRestore());
    await installAi('claude');
    expect(f).toHaveBeenCalledWith('/api/install', expect.objectContaining({ method: 'POST', body: '{"id":"claude"}' }));
  });

  it('Claude 앱·Antigravity 앱 안의 것은 따로 설치한 것이 없을 때만 찾는다', () => {
    const dir = tempDir();
    const env: NodeJS.ProcessEnv = { Path: dir, USERPROFILE: dir, LOCALAPPDATA: join(dir, 'L'), APPDATA: join(dir, 'R') };
    if (process.platform !== 'win32') { env.PATH = dir; delete env.Path; }
    const key = process.platform === 'win32' ? 'Path' : 'PATH';
    const other = vi.fn(() => [join(dir, 'claude-app')]);
    extendCliPath(env, () => [], other);
    expect(other).toHaveBeenCalledWith(env, { claude: true, agy: true });
    expect(env[key]!.split(delimiter)).toContain(join(dir, 'claude-app'));
    const ext = process.platform === 'win32' ? '.exe' : '';
    writeFileSync(join(dir, `claude${ext}`), '');
    writeFileSync(join(dir, `agy${ext}`), '');
    other.mockClear();
    extendCliPath(env, () => [], other);
    expect(other).not.toHaveBeenCalled();
    // 앱이 없으면 아무것도 더하지 않음
    expect(desktopAppDirs({ APPDATA: join(dir, 'none'), LOCALAPPDATA: join(dir, 'none') })).toEqual([]);
  });

  it.skipIf(process.platform !== 'win32')('WinGet Packages\\Google.AntigravityCLI_* 안의 agy도 Links 없이 찾고, 오래된 판보다 새 판을 고름', () => {
    const dir = tempDir();
    const oldDir = join(dir, 'L', 'agy', 'bin');
    const pkg = join(dir, 'L', 'Microsoft', 'WinGet', 'Packages', 'Google.AntigravityCLI_test');
    mkdirSync(oldDir, { recursive: true });
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(oldDir, 'agy.cmd'), '@echo off\r\nif "%1"=="--version" (echo 1.6.1 & exit /b 0)\r\nexit /b 1\r\n');
    writeFileSync(join(pkg, 'agy.cmd'), '@echo off\r\nif "%1"=="--version" (echo 1.6.2 & exit /b 0)\r\nexit /b 1\r\n');
    const env: NodeJS.ProcessEnv = { Path: oldDir, USERPROFILE: dir, LOCALAPPDATA: join(dir, 'L'), APPDATA: join(dir, 'R') };
    expect(desktopAppDirs(env, { claude: false, agy: true })).toEqual([pkg]);
    extendCliPath(env, () => []);
    expect(env.Path!.split(delimiter)[0]).toBe(pkg);
  });
});
