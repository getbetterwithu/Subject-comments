// 드라이브 저장: 가짜 fetch(메모리 속 스프레드시트)와 가짜 창·채널로만 시험. 구글에 접속하지 않음.
import { describe, it, expect, beforeEach } from 'vitest';
import {
  buildAuthUrl, parseRedirectHash, handleOAuthRedirect, requestToken, forgetToken, currentToken,
  driveAvailable, redirectUriOf, parseSpreadsheetId, createSpreadsheet, saveToSpreadsheet, loadLatest,
  humanRows, humanSheetFor, stateJson, colName, CHUNK, DriveError, SHEETS_API, DRIVE_SCOPE,
  rememberSpreadsheet, rememberedSpreadsheet, forgetSpreadsheet, LOGIN_FAILED, POPUP_CLOSED_TICKS,
  OAUTH_TIMEOUT_MS, OAUTH_ACK_TIMEOUT_MS, OAUTH_ORPHAN_MESSAGE, OAUTH_ERROR_ORPHAN_MESSAGE,
} from '../../src/drive';
import type { OAuthEnv, ChannelLike, FetchLike, SheetsClient, DriveConfig } from '../../src/drive';
import fs from 'node:fs';
import { DRIVE_CONNECT_ORIGINS } from '../../src/drive/config';

it('설문 API는 실제 접속 정책에 포함하고 로그인 범위는 유지', () => {
 const config = fs.readFileSync('vite.config.ts', 'utf8');
 const boot = /const CSP_BOOT = (`[\s\S]*?`);/.exec(config)![1]!;
 let content = '';
 new Function('document','localStorage','sessionStorage',new Function('return ' + boot)())({
  createElement:()=>({}), head:{appendChild:(m: {content:string})=>{content=m.content}}
 }, {getItem:()=>null},{getItem:()=>null});
 expect(content.split(' ')).toContain('https://forms.googleapis.com');
 expect(DRIVE_CONNECT_ORIGINS).toContain('https://forms.googleapis.com');
 expect(DRIVE_SCOPE).toBe('https://www.googleapis.com/auth/drive.file');

});
import { demoState } from '../../src/app/demo';
import { fakeSheets } from './fakeSheets';
import { emptyState } from '../../src/app/store';

const CFG: DriveConfig = { clientId: 'test-client.apps.googleusercontent.com', redirectUri: '' };
const LOC = { protocol: 'https:', hostname: 'seteuk.example.org', origin: 'https://seteuk.example.org', pathname: '/app/', hash: '' };

// ───────── 가짜 창·채널 ─────────
function fakeEnv(over: Partial<OAuthEnv> = {}) {
  const channels: ChannelLike[] = [];
  const opened: string[] = [];
  const timers = new Map<number, { fn: () => void; ms: number }>();
  let nextTimerId = 1;
  const intervals = new Map<number, () => void>();
  let t = 1_000_000;
  const env: OAuthEnv & {
    opened: string[]; fireTimers(): void; fireTimersAt(ms: number): void; timerDelays(): number[];
    broadcast(m: unknown): void; sent: unknown[]; notices: string[]; advance(ms: number): void; closed: boolean; replaced: string[];
    /** 연 로그인 창(closed를 바꿔 닫힘 흉내) */
    popup: { closed: boolean };
    focused: boolean;
    /** 창 확인 간격 n번 지남 */
    tick(n?: number): void;
    intervalCount(): number;
  } = {
    opened,
    closed: false,
    replaced: [],
    sent: [],
    notices: [],
    popup: { closed: false },
    focused: true,
    open: (url) => {
      opened.push(url);
      return env.popup;
    },
    channel: () => {
      const ch: ChannelLike = {
        onmessage: null,
        postMessage: (m) => { env.sent.push(m); env.broadcast(m); },
        close: () => {
          const i = channels.indexOf(ch);
          if (i >= 0) channels.splice(i, 1);
        },
      };
      channels.push(ch);
      return ch;
    },
    random: () => 'state-123',
    now: () => t,
    setTimeout: (fn, ms) => {
      const id = nextTimerId++;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimeout: (id) => {
      timers.delete(id as number);
    },
    setInterval: (fn) => {
      const id = intervals.size + 1 + Math.floor(Math.random() * 1e6);
      intervals.set(id, fn);
      return id;
    },
    clearInterval: (id) => {
      intervals.delete(id as number);
    },
    hasFocus: () => env.focused,
    tick: (n = 1) => {
      for (let i = 0; i < n; i++) [...intervals.values()].forEach((f) => f());
    },
    intervalCount: () => intervals.size,
    timerDelays: () => [...timers.values()].map((x) => x.ms),
    location: { ...LOC },
    replaceUrl: (u) => env.replaced.push(u),
    closeWindow: () => {
      env.closed = true;
    },
    showNotice: (text) => { env.notices.push(text); },
    fireTimers: () => { const list = [...timers.entries()]; timers.clear(); list.forEach(([, x]) => x.fn()); },
    fireTimersAt: (ms) => { for (const [id, x] of [...timers.entries()]) { if (x.ms <= ms) { timers.delete(id); x.fn(); } } },
    broadcast: (m) => [...channels].forEach((c) => c.onmessage?.({ data: m })),
    advance: (ms) => {
      t += ms;
    },
    ...over,
  };
  return env;
}

describe('설정과 보일 조건', () => {
  it('클라이언트 ID가 없으면 숨김, file://에서도 숨김', () => {
    expect(driveAvailable({ clientId: '', redirectUri: '' }, LOC)).toBe(false);
    expect(driveAvailable(CFG, LOC)).toBe(true);
    expect(driveAvailable(CFG, { ...LOC, protocol: 'file:', hostname: '', origin: 'null' })).toBe(false);
    expect(driveAvailable(CFG, { ...LOC, protocol: 'http:', hostname: 'localhost' })).toBe(true);
    expect(driveAvailable(CFG, { ...LOC, protocol: 'http:', hostname: 'seteuk.example.org' })).toBe(false);
  });

  it('돌아올 주소: 설정값, 없으면 지금 페이지', () => {
    expect(redirectUriOf(CFG, LOC)).toBe('https://seteuk.example.org/app/');
    expect(redirectUriOf({ ...CFG, redirectUri: 'https://x.example/return' }, LOC)).toBe('https://x.example/return');
  });
});

describe('구글 로그인(토큰 흐름)', () => {
  beforeEach(() => forgetToken());

  it('로그인 주소: 토큰 흐름, drive.file 권한, state', () => {
    const u = new URL(buildAuthUrl(CFG, 'https://seteuk.example.org/app/', 'abc'));
    expect(u.origin + u.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(u.searchParams.get('response_type')).toBe('token');
    expect(u.searchParams.get('scope')).toBe(DRIVE_SCOPE);
    expect(u.searchParams.get('scope')).toBe('https://www.googleapis.com/auth/drive.file');
    expect(u.searchParams.get('state')).toBe('abc');
    expect(u.searchParams.get('redirect_uri')).toBe('https://seteuk.example.org/app/');
  });

  it('돌아온 주소 읽기', () => {
    expect(parseRedirectHash('#access_token=ya29.tok&token_type=Bearer&expires_in=3599&state=s1')).toEqual({ state: 's1', accessToken: 'ya29.tok', expiresIn: 3599 });
    expect(parseRedirectHash('#error=access_denied&state=s1')).toEqual({ state: 's1', error: 'access_denied' });
    expect(parseRedirectHash('#demo')).toBeNull();
    expect(parseRedirectHash('')).toBeNull();
    expect(parseRedirectHash('#access_token=x')).toBeNull(); // state 없음
  });

  it('팝업 → 돌아온 창이 채널로 넘김 → 토큰은 메모리에만', async () => {
    const env = fakeEnv();
    const p = requestToken(CFG, env);
    expect(env.opened).toHaveLength(1);
    expect(new URL(env.opened[0]).searchParams.get('state')).toBe('state-123');
    // 팝업 창 쪽: 같은 출처 페이지가 시작되며 handleOAuthRedirect
    const popup = fakeEnv({ location: { ...LOC, hash: '#access_token=ya29.secret-token&expires_in=3600&state=state-123' } });
    popup.channel = env.channel;
    expect(handleOAuthRedirect(popup)).toBe(true);
    expect(popup.closed).toBe(true);
    expect(popup.notices).toEqual([]);
    const ackSent = env.sent.find((x) => (x as { type?: string })?.type === 'ack');
    expect(ackSent).toEqual({ type: 'ack', state: 'state-123' });
    expect(JSON.stringify(ackSent)).not.toContain('secret-token');
    expect(popup.replaced).toEqual(['https://seteuk.example.org/app/']); // 주소창에서 토큰 지움
    const tok = await p;
    expect(tok.accessToken).toBe('ya29.secret-token');
    expect(tok.expiresAt).toBe(env.now() + 3600 * 1000);
    expect(currentToken(env.now())?.accessToken).toBe('ya29.secret-token');
    // 다시 부르면 팝업 없이 메모리 토큰
    await requestToken(CFG, env);
    expect(env.opened).toHaveLength(1);
    // 저장소에 남지 않음
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('secret-token');
    for (const s of [localStorage, sessionStorage]) for (let i = 0; i < s.length; i++) expect(s.getItem(s.key(i)!)).not.toContain('secret-token');
  });

  it('다른 state의 답은 무시, 거절은 cancelled', async () => {
    const env = fakeEnv();
    const p = requestToken(CFG, env);
    env.broadcast({ state: 'other', accessToken: 'evil' });
    env.broadcast({ state: 'state-123', error: 'access_denied' });
    await expect(p).rejects.toMatchObject({ kind: 'cancelled' });
    expect(currentToken()).toBeNull();
  });

  it('팝업이 막히면 popup, 시간이 지나면 timeout, 클라이언트 ID 없으면 config', async () => {
    await expect(requestToken(CFG, fakeEnv({ open: () => null }))).rejects.toMatchObject({ kind: 'popup' });
    const env = fakeEnv();
    const p = requestToken(CFG, env);
    env.fireTimers();
    await expect(p).rejects.toMatchObject({ kind: 'timeout', message: LOGIN_FAILED });
    expect(env.intervalCount()).toBe(0);
    await expect(requestToken({ clientId: '', redirectUri: '' }, fakeEnv())).rejects.toMatchObject({ kind: 'config' });
  });

  it('로그인 창을 닫으면(구글 오류 화면에서 닫은 경우 포함) 곧 끝남: 같은 한 줄, 창 확인도 멈춤', async () => {
    const env = fakeEnv();
    const p = requestToken(CFG, env);
    let settled = false;
    p.catch(() => {}).finally(() => (settled = true));
    env.tick(10);
    await Promise.resolve();
    expect(settled).toBe(false); // 열려 있는 동안은 기다림
    env.popup.closed = true;
    env.tick(POPUP_CLOSED_TICKS);
    await expect(p).rejects.toMatchObject({ kind: 'timeout', message: LOGIN_FAILED });
    expect(env.intervalCount()).toBe(0);
    expect(currentToken()).toBeNull();
  });

  it('닫힌 것으로 보여도 원래 창이 뒤에 있으면(아직 로그인 창에 있음) 기다림', async () => {
    const env = fakeEnv();
    env.focused = false;
    env.popup.closed = true; // 구글 로그인 화면의 창 격리로 closed가 true로 보이는 경우
    const p = requestToken(CFG, env);
    env.tick(POPUP_CLOSED_TICKS * 4);
    env.broadcast({ state: 'state-123', accessToken: 'ok-1', expiresIn: 3600 });
    await expect(p).resolves.toMatchObject({ accessToken: 'ok-1' });
    expect(env.intervalCount()).toBe(0);
  });

  it('결과를 넘기고 닫히는 정상 경우는 토큰을 받음', async () => {
    const env = fakeEnv();
    const p = requestToken(CFG, env);
    env.tick(1);
    env.popup.closed = true;
    env.tick(1); // 닫힘을 본 직후 결과가 도착
    env.broadcast({ state: 'state-123', accessToken: 'ok-2', expiresIn: 3600 });
    env.tick(POPUP_CLOSED_TICKS);
    await expect(p).resolves.toMatchObject({ accessToken: 'ok-2' });
  });

  it('구글이 오류로 돌려보내면 이유와 관계없이 같은 한 줄, 다시 로그인 창을 열지 않을 종류', async () => {
    for (const error of ['access_denied', 'server_error', 'invalid_request']) {
      forgetToken();
      const env = fakeEnv();
      const p = requestToken(CFG, env);
      env.broadcast({ state: 'state-123', error });
      await expect(p).rejects.toMatchObject({ kind: 'cancelled', message: LOGIN_FAILED });
      expect(env.intervalCount()).toBe(0);
    }
  });

  it('만료가 가까운 토큰은 다시 받음', async () => {
    const env = fakeEnv();
    const p = requestToken(CFG, env);
    env.broadcast({ state: 'state-123', accessToken: 't1', expiresIn: 120 });
    await p;
    env.advance(90 * 1000);
    expect(currentToken(env.now())).toBeNull();
  });

  it('로그인 팝업이 아닌 창에서는 아무것도 안 함', () => {
    const env = fakeEnv({ location: { ...LOC, hash: '#demo' } });
    expect(handleOAuthRedirect(env)).toBe(false);
    expect(env.closed).toBe(false);
  });

  it('5분 넘어(10분 뒤) 돌아온 답도 받고, 15분 넘으면 timeout으로 끝남', async () => {
    expect(OAUTH_TIMEOUT_MS).toBe(15 * 60 * 1000);
    const env1 = fakeEnv();
    const p1 = requestToken(CFG, env1);
    expect(env1.timerDelays()).toEqual([15 * 60 * 1000]);
    env1.advance(10 * 60 * 1000);
    env1.fireTimersAt(6 * 60 * 1000);
    const popup = fakeEnv({ location: { ...LOC, hash: '#access_token=ya29.after10m&expires_in=3600&state=state-123' } });
    popup.channel = env1.channel;
    expect(handleOAuthRedirect(popup)).toBe(true);
    expect(popup.closed).toBe(true);
    await expect(p1).resolves.toMatchObject({ accessToken: 'ya29.after10m' });

    forgetToken();
    const env2 = fakeEnv();
    const p2 = requestToken(CFG, env2);
    env2.advance(15 * 60 * 1000 + 1);
    env2.fireTimersAt(15 * 60 * 1000);
    await expect(p2).rejects.toMatchObject({ kind: 'timeout', message: LOGIN_FAILED });
  });

  it('원래 창이 없거나 state가 다르면 신호를 보내지 않고, 팝업은 2초 뒤 닫히지 않은 채 안내를 보이며 토큰은 화면에 없음', async () => {
    const orphan = fakeEnv({ location: { ...LOC, hash: '#access_token=ya29.orphan-secret&expires_in=3600&state=state-orphan' } });
    expect(handleOAuthRedirect(orphan)).toBe(true);
    expect(orphan.replaced).toEqual(['https://seteuk.example.org/app/']);
    expect(orphan.closed).toBe(false);
    expect(orphan.timerDelays()).toEqual([OAUTH_ACK_TIMEOUT_MS]);
    expect(OAUTH_ACK_TIMEOUT_MS).toBe(2000);
    orphan.fireTimers();
    expect(orphan.closed).toBe(false);
    expect(orphan.notices).toEqual([OAUTH_ORPHAN_MESSAGE]);
    expect(orphan.notices.join()).not.toContain('orphan-secret');

    const opener = fakeEnv({ random: () => 'state-new' });
    const p = requestToken(CFG, opener);
    const oldPopup = fakeEnv({ location: { ...LOC, hash: '#access_token=ya29.old-secret&expires_in=3600&state=state-old' } });
    oldPopup.channel = opener.channel;
    expect(handleOAuthRedirect(oldPopup)).toBe(true);
    expect(opener.sent.filter((x) => (x as { type?: string })?.type === 'ack')).toEqual([]);
    oldPopup.fireTimers();
    expect(oldPopup.closed).toBe(false);
    expect(oldPopup.notices).toEqual([OAUTH_ORPHAN_MESSAGE]);
    expect(oldPopup.notices.join()).not.toContain('old-secret');

    document.body.innerHTML = '<div id="app"></div>';
    const domPopup = fakeEnv({ location: { ...LOC, hash: '#access_token=ya29.dom-secret&expires_in=3600&state=state-dom' }, showNotice: undefined });
    expect(handleOAuthRedirect(domPopup)).toBe(true);
    domPopup.fireTimers();
    expect(domPopup.closed).toBe(false);
    expect(document.getElementById('app')?.textContent).toBe(OAUTH_ORPHAN_MESSAGE);
    expect(document.body.textContent).not.toContain('dom-secret');

    const newPopup = fakeEnv({ location: { ...LOC, hash: '#access_token=ya29.new-secret&expires_in=3600&state=state-new' } });
    newPopup.channel = opener.channel;
    expect(handleOAuthRedirect(newPopup)).toBe(true);
    expect(newPopup.closed).toBe(true);
    await expect(p).resolves.toMatchObject({ accessToken: 'ya29.new-secret' });
  });

  it('로그인 실패나 취소로 돌아왔을 때 원래 창이 없으면 성공 문구 대신 실패 안내를 보임', () => {
    const errPopup = fakeEnv({ location: { ...LOC, hash: '#error=access_denied&state=state-err-orphan' } });
    expect(handleOAuthRedirect(errPopup)).toBe(true);
    expect(errPopup.replaced).toEqual(['https://seteuk.example.org/app/']);
    expect(errPopup.closed).toBe(false);
    errPopup.fireTimers();
    expect(errPopup.closed).toBe(false);
    expect(errPopup.notices).toEqual([OAUTH_ERROR_ORPHAN_MESSAGE]);
    expect(errPopup.notices[0]).toContain('구글 로그인을 마치지 못했습니다');
    expect(errPopup.notices[0]).not.toContain('구글 로그인은 됐지만');

    document.body.innerHTML = '<div id="app"></div>';
    const domErrPopup = fakeEnv({ location: { ...LOC, hash: '#error=access_denied&state=state-err-dom' }, showNotice: undefined });
    expect(handleOAuthRedirect(domErrPopup)).toBe(true);
    domErrPopup.fireTimers();
    expect(domErrPopup.closed).toBe(false);
    expect(document.getElementById('app')?.textContent).toBe(OAUTH_ERROR_ORPHAN_MESSAGE);
  });
});

describe('스프레드시트 저장·이어 하기', () => {
  const client = (fetch: FetchLike, token = 'tok-1'): SheetsClient => ({ fetch, token: () => token });

  it('주소에서 ID 꺼내기', () => {
    const id = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-';
    expect(parseSpreadsheetId(`https://docs.google.com/spreadsheets/d/${id}/edit#gid=0`)).toBe(id);
    expect(parseSpreadsheetId(`https://docs.google.com/spreadsheets/u/1/d/${id}/edit`)).toBe(id);
    expect(parseSpreadsheetId(`  ${id}  `)).toBe(id);
    expect(parseSpreadsheetId('https://example.com/abc')).toBeNull();
    expect(parseSpreadsheetId('짧은글')).toBeNull();
    expect(colName(0)).toBe('A');
    expect(colName(26)).toBe('AA');
  });

  it('만들기 → 저장 두 번 → 기록은 최신 한 줄만 남고 사람용 표도 최신 → 그 기록으로 이어 하기', async () => {
    const fake = fakeSheets();
    const c = client(fake.fetch);
    const ref = await createSpreadsheet(c, '통합과학2 세특');
    const create = JSON.parse(fake.calls[0].body!) as { sheets: { properties: { title: string; hidden?: boolean } }[] };
    expect(create.sheets.map((s) => [s.properties.title, !!s.properties.hidden])).toEqual([['세특', false], ['기록', true]]);

    const st = demoState();
    const first = st.works.subj.survey!.detected.students[0];
    st.works.subj.students[String(first.row)] = { ...(st.works.subj.students[String(first.row)] ?? {}), draft: '첫 저장 초안', status: '초안' } as never;
    const r1 = await saveToSpreadsheet(c, ref.spreadsheetId, st, { now: new Date('2026-12-16T01:00:00Z') });
    st.works.subj.students[String(first.row)]!.draft = '두 번째 저장 초안';
    const r2 = await saveToSpreadsheet(c, ref.spreadsheetId, st, { now: new Date('2026-12-16T02:00:00Z') });
    expect(r1.parts).toBe(1);
    expect(r2.savedAt).toBe('2026-12-16T02:00:00.000Z');

    const f = fake.files.get(ref.spreadsheetId)!;
    expect(f.log).toHaveLength(1);
    expect(f.log.map((r) => r[0])).toEqual(['2026-12-16T02:00:00.000Z']);
    expect(f.log.flat().join('')).not.toContain('첫 저장 초안');
    expect(f.human[0]).toEqual(['학번', '이름', '최종 세특', '상태']);
    // 두 탭 모두 설문이 있으면 탭 머리 줄
    expect(f.human[1][0]).toMatch(/^과목: /);
    expect(f.human.some((r) => r[2] === '두 번째 저장 초안' && r[3] === '초안')).toBe(true);
    expect(f.human.some((r) => r[2] === '첫 저장 초안')).toBe(false);
    expect(f.human.some((r) => /^동아리: /.test(r[0]))).toBe(true);

    const latest = await loadLatest(c, ref.spreadsheetId);
    expect(latest.savedAt).toBe('2026-12-16T02:00:00.000Z');
    expect(latest.count).toBe(1);
    const back = JSON.parse(latest.json);
    expect(back.works.subj.students[String(first.row)].draft).toBe('두 번째 저장 초안');
    expect(back.app).toBe('seteuk-studio');
  });

  it('과목 작업: 첫 시트 「세특」에 지우기·쓰기, 기록 시트 비우기·한 줄 쓰기 순서', async () => {
    const fake = fakeSheets();
    const c = client(fake.fetch);
    const st = demoState();
    expect(humanSheetFor(st)).toBe('세특');
    const ref = await createSpreadsheet(c, 'x', humanSheetFor(st));
    fake.calls.length = 0;
    await saveToSpreadsheet(c, ref.spreadsheetId, st);
    expect(fake.calls.map((x) => `${x.method} ${decodeURIComponent(x.url.slice(SHEETS_API.length).split('?')[0]!).replace(ref.spreadsheetId, 'ID')}`)).toEqual([
      "POST /ID/values/'세특'!A:Z:clear",
      "PUT /ID/values/'세특'!A1",
      "POST /ID/values/'기록':clear",
      "PUT /ID/values/'기록'!A1",
    ]);
  });

  it('동아리만 하는 작업으로 새로 만들면 첫 시트 이름은 「동아리」, 예전 「세특」 파일에는 그대로 저장', async () => {
    const fake = fakeSheets();
    const c = client(fake.fetch);
    const st = demoState();
    st.works.subj.survey = null;
    expect(humanSheetFor(st)).toBe('동아리');
    const club = await createSpreadsheet(c, '방송반', humanSheetFor(st));
    const made = JSON.parse(fake.calls[0]!.body!) as { sheets: { properties: { title: string; hidden?: boolean } }[] };
    expect(made.sheets.map((x) => [x.properties.title, !!x.properties.hidden])).toEqual([['동아리', false], ['기록', true]]);
    await saveToSpreadsheet(c, club.spreadsheetId, st);
    expect(fake.files.get(club.spreadsheetId)!.human[0]).toEqual(['학번', '이름', '최종 특기사항', '상태']);
    // 설문 전 동아리 탭에서 만든 경우도 「동아리」
    const empty = emptyState();
    empty.tab = 'club';
    expect(humanSheetFor(empty)).toBe('동아리');
    // 예전에 만든 파일(첫 시트 「세특」)은 이름을 바꾸지 않고 그 시트에 씀
    const old = await createSpreadsheet(c, '예전');
    await saveToSpreadsheet(c, old.spreadsheetId, st);
    expect(fake.files.get(old.spreadsheetId)!.human.length).toBeGreaterThan(1);
    // 동아리로 만든 파일에 나중에 과목 설문이 생겨도 그 파일의 「동아리」 시트에 씀
    await saveToSpreadsheet(c, club.spreadsheetId, demoState());
    expect(fake.files.get(club.spreadsheetId)!.human.some((r) => /^과목: /.test(r[0]!))).toBe(true);
    const latest = await loadLatest(c, club.spreadsheetId);
    expect(latest.count).toBe(1);
  });

  it('예전 방식으로 기록이 여러 줄 쌓인 파일: 마지막 줄을 읽고, 다음 저장에서 최신 한 줄만 남김', async () => {
    const fake = fakeSheets();
    const c = client(fake.fetch);
    const ref = await createSpreadsheet(c, '예전 파일');
    const row = (at: string, draft: string) => {
      const st = demoState();
      st.works.subj.styleGuide = draft;
      return [at, '1', JSON.stringify(st)];
    };
    const f = fake.files.get(ref.spreadsheetId)!;
    f.log = [row('2026-12-01T00:00:00.000Z', '첫째'), row('2026-12-02T00:00:00.000Z', '둘째'), row('2026-12-03T00:00:00.000Z', '셋째')];
    const latest = await loadLatest(c, ref.spreadsheetId);
    expect(latest.savedAt).toBe('2026-12-03T00:00:00.000Z');
    expect(latest.count).toBe(3);
    expect(JSON.parse(latest.json).works.subj.styleGuide).toBe('셋째');

    await saveToSpreadsheet(c, ref.spreadsheetId, demoState(), { now: new Date('2026-12-20T00:00:00Z') });
    expect(f.log).toHaveLength(1);
    expect(f.log[0]![0]).toBe('2026-12-20T00:00:00.000Z');
    expect(f.log.flat().join('')).not.toMatch(/첫째|둘째|셋째/);
    expect((await loadLatest(c, ref.spreadsheetId)).savedAt).toBe('2026-12-20T00:00:00.000Z');
  });

  it('큰 작업은 5만 자 한도 아래로 조각 내어 저장하고 그대로 되살림', async () => {
    const fake = fakeSheets();
    const c = client(fake.fetch);
    const ref = await createSpreadsheet(c, '큰 작업');
    const st = demoState();
    st.works.subj.styleGuide = '가'.repeat(CHUNK * 2 + 10);
    const r = await saveToSpreadsheet(c, ref.spreadsheetId, st);
    expect(r.parts).toBe(3);
    const row = fake.files.get(ref.spreadsheetId)!.log[0];
    expect(row[1]).toBe('3');
    for (const part of row.slice(2)) expect(part.length).toBeLessThanOrEqual(CHUNK);
    const latest = await loadLatest(c, ref.spreadsheetId);
    expect(JSON.parse(latest.json).works.subj.styleGuide).toHaveLength(CHUNK * 2 + 10);
  });

  it('키·토큰은 기록에 들어가지 않음', async () => {
    const st = emptyState() as unknown as Record<string, unknown>;
    (st as { apiKey?: string }).apiKey = 'sk-ant-api03-LEAKED-KEY-1234';
    (st as { works: { subj: { styleGuide: string } } }).works.subj.styleGuide = '메모 sk-ant-api03-OTHER-KEY-5678';
    const json = stateJson(st as never, ['sk-ant-api03-OTHER-KEY-5678']);
    expect(json).not.toContain('LEAKED');
    expect(json).not.toContain('OTHER-KEY');
    expect(json).toContain('[가림]');
    // 저장 요청 본문 어디에도 토큰이 없음(머리글에만)
    const fake = fakeSheets();
    const c = client(fake.fetch);
    const ref = await createSpreadsheet(c, 't');
    await saveToSpreadsheet(c, ref.spreadsheetId, demoState());
    for (const call of fake.calls) expect(call.body ?? '').not.toContain('tok-1');
    expect(fake.calls.every((x) => x.auth === 'Bearer tok-1')).toBe(true);
  });

  it('설문이 한 탭에만 있으면 머리 줄 없이 학생 줄만', () => {
    const st = demoState();
    st.works.club.survey = null;
    const rows = humanRows(st);
    expect(rows[0]).toEqual(['학번', '이름', '최종 세특', '상태']);
    expect(rows.slice(1).every((r) => /^\d{5}$/.test(r[0]))).toBe(true);
    expect(rows.slice(1).every((r) => r[3] === '대기' || r[3] === '초안')).toBe(true);
  });

  it('오류: 401 auth, 없는 파일 notFound, 기록 없는 파일 noRecord', async () => {
    const fake = fakeSheets();
    await expect(createSpreadsheet(client(fake.fetch, 'expired'), 'x')).rejects.toMatchObject({ kind: 'auth', status: 401 });
    await expect(loadLatest(client(fake.fetch), 'nope'.padEnd(30, 'y'))).rejects.toMatchObject({ kind: 'notFound' });
    const ref = await createSpreadsheet(client(fake.fetch), 'empty');
    await expect(loadLatest(client(fake.fetch), ref.spreadsheetId)).rejects.toMatchObject({ kind: 'noRecord' });
    fake.files.get(ref.spreadsheetId)!.hasLog = false;
    await expect(loadLatest(client(fake.fetch), ref.spreadsheetId)).rejects.toMatchObject({ kind: 'noRecord' });
    const netFail: FetchLike = async () => {
      throw new Error('offline');
    };
    const e = await createSpreadsheet(client(netFail), 'x').catch((x) => x);
    expect(e).toBeInstanceOf(DriveError);
    expect(e.kind).toBe('network');
  });

  it('형식이 다른 기록은 받지 않음', async () => {
    const fake = fakeSheets();
    const c = client(fake.fetch);
    const ref = await createSpreadsheet(c, 'x');
    fake.files.get(ref.spreadsheetId)!.log.push(['2026-12-16T00:00:00Z', '1', '{"app":"other"}']);
    await expect(loadLatest(c, ref.spreadsheetId)).rejects.toMatchObject({ kind: 'noRecord' });
  });

  it('마지막 스프레드시트 기억(ID·주소만)', () => {
    forgetSpreadsheet();
    expect(rememberedSpreadsheet()).toBeNull();
    rememberSpreadsheet({ spreadsheetId: 'abc'.padEnd(30, 'z'), url: 'https://docs.google.com/spreadsheets/d/abc/edit' });
    expect(rememberedSpreadsheet()?.spreadsheetId).toBe('abc'.padEnd(30, 'z'));
    forgetSpreadsheet();
    expect(rememberedSpreadsheet()).toBeNull();
  });
});
