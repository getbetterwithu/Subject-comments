// 응답 시트 주소로 올리기: 가짜 fetch와 가짜 창·채널로만 시험. 구글에 접속하지 않음. 지어낸 이름만 씀.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  parseSheetAddress, readResponseSheet, buildAuthUrl, requestToken, forgetToken, currentToken,
  DriveError, SHEETS_API, DRIVE_SCOPE, SHEETS_READ_SCOPE,
} from '../../src/drive';
import type { ChannelLike, OAuthEnv, SheetsClient, FetchLike, DriveConfig } from '../../src/drive';
import { takeSheet } from '../../src/app/screens/upload';
import { clearAll, emptyState, replaceState, work } from '../../src/app/store';
import { setMock } from '../../src/app/ai';
import { detectSurvey } from '../../src/survey';

const ID = 'AbCdEfGhIjKlMnOpQrStUvWxYz012345';
const ADDR = `https://docs.google.com/spreadsheets/d/${ID}/edit#gid=77`;
const VALUES = [
  ['타임스탬프', '학번', '이름', '이번 탐구에서 한 일을 자세히 써 주세요'],
  ['2026. 12. 1 오전 9:00:00', '99101', '가나람', '철이 녹스는 이유를 알아보려고 산화 실험을 설계하고 결과를 표로 정리했다'],
  ['2026. 12. 1 오전 9:05:00', '99102', '다라솔', '광합성 속도를 빛의 세기별로 재어 그래프로 나타내고 차이를 설명했다'],
];

function fakeSheetsFetch(status = 200): { fetch: FetchLike; urls: string[]; auth: string[] } {
  const urls: string[] = [];
  const auth: string[] = [];
  const fetch: FetchLike = async (url, init) => {
    urls.push(url);
    auth.push(init?.headers?.Authorization ?? '');
    const body = url.includes('/values/')
      ? { values: VALUES }
      : { properties: { title: '2학기 탐구 돌아보기(응답)' }, sheets: [{ properties: { sheetId: 0, title: '요약' } }, { properties: { sheetId: 77, title: "설문지 응답 시트1" } }] };
    return { ok: status === 200, status, json: async () => body, text: async () => JSON.stringify(body) };
  };
  return { fetch, urls, auth };
}

describe('응답 시트 주소 읽기', () => {
  it('주소에서 ID와 시트 번호를 읽고, 스프레드시트 주소가 아니면 null', () => {
    expect(parseSheetAddress(ADDR)).toEqual({ id: ID, gid: 77 });
    expect(parseSheetAddress(`https://docs.google.com/spreadsheets/u/1/d/${ID}/edit`)).toEqual({ id: ID, gid: null });
    expect(parseSheetAddress('https://example.com/spreadsheets/d/x')).toBeNull();
    expect(parseSheetAddress('그냥 글')).toBeNull();
  });

  it('주소의 시트(gid)를 읽어 파일과 같은 시트 표로 돌려줌. 토큰은 머리에만 실림', async () => {
    const f = fakeSheetsFetch();
    const c: SheetsClient = { fetch: f.fetch, token: () => 'test-token' };
    const got = await readResponseSheet(c, ADDR);
    expect(got.name).toBe('2학기 탐구 돌아보기(응답) (구글 시트)');
    expect(got.table.sheetName).toBe('설문지 응답 시트1');
    expect(got.table.headers).toEqual(VALUES[0]);
    expect(got.table.rows).toHaveLength(2);
    expect(f.urls[1]).toContain(`${SHEETS_API}/${ID}/values/${encodeURIComponent("'설문지 응답 시트1'")}`);
    expect(f.urls.every((u) => !u.includes('test-token'))).toBe(true);
    expect(f.auth.every((a) => a === 'Bearer test-token')).toBe(true);
    // 파일과 같은 판별로 학생 응답을 찾음
    const det = detectSurvey(got.table);
    expect(det.students.map((s) => s.name)).toEqual(['가나람', '다라솔']);
  });

  it('권한이 없으면(403) 선생님이 읽을 안내', async () => {
    const c: SheetsClient = { fetch: fakeSheetsFetch(403).fetch, token: () => 'test-token' };
    await expect(readResponseSheet(c, ADDR)).rejects.toThrow(DriveError);
    await expect(readResponseSheet(c, ADDR)).rejects.toThrow(/스프레드시트 보기/);
  });
});

describe('응답 시트 읽기 권한', () => {
  const CFG: DriveConfig = { clientId: 'test-client.apps.googleusercontent.com', redirectUri: '' };
  function env(): OAuthEnv & { opened: string[]; answer(token: string): void } {
    const chans: ChannelLike[] = [];
    const e = {
      opened: [] as string[],
      open: (u: string) => (e.opened.push(u), { closed: false }),
      channel: () => {
        const ch: ChannelLike = { onmessage: null, postMessage: () => {}, close: () => void chans.splice(chans.indexOf(ch), 1) };
        chans.push(ch);
        return ch;
      },
      random: () => 'state-1',
      now: () => 1_000_000,
      setTimeout: () => 1,
      clearTimeout: () => {},
      setInterval: () => 1,
      clearInterval: () => {},
      hasFocus: () => true,
      location: { protocol: 'https:', hostname: 'seteuk.example.org', origin: 'https://seteuk.example.org', pathname: '/', hash: '' },
      replaceUrl: () => {},
      closeWindow: () => {},
      showNotice: () => {},
      answer: (token: string) => [...chans].forEach((c) => c.onmessage?.({ data: { state: 'state-1', accessToken: token, expiresIn: 3600 } })),
    };
    return e as never;
  }
  beforeEach(() => forgetToken());

  it('로그인 주소에 읽기 권한을 더 청함(기본은 drive.file 하나)', () => {
    const one = new URL(buildAuthUrl(CFG, 'https://seteuk.example.org/', 's'));
    expect(one.searchParams.get('scope')).toBe(DRIVE_SCOPE);
    const two = new URL(buildAuthUrl(CFG, 'https://seteuk.example.org/', 's', { scopes: [SHEETS_READ_SCOPE] }));
    expect(two.searchParams.get('scope')).toBe(`${DRIVE_SCOPE} ${SHEETS_READ_SCOPE}`);
  });

  it('drive.file 토큰만 있으면 시트를 읽을 때 다시 로그인해 권한을 받고, 그 뒤 저장에도 같은 토큰을 씀', async () => {
    const e = env();
    const p1 = requestToken(CFG, e);
    e.answer('tok-a');
    await p1;
    expect(currentToken(1_000_000, [SHEETS_READ_SCOPE])).toBeNull();
    const p2 = requestToken(CFG, e, [SHEETS_READ_SCOPE]);
    expect(e.opened).toHaveLength(2);
    expect(new URL(e.opened[1]!).searchParams.get('scope')).toContain(SHEETS_READ_SCOPE);
    e.answer('tok-b');
    expect((await p2).accessToken).toBe('tok-b');
    // 받은 뒤에는 둘 다 창 없이
    expect((await requestToken(CFG, e)).accessToken).toBe('tok-b');
    expect((await requestToken(CFG, e, [SHEETS_READ_SCOPE])).accessToken).toBe('tok-b');
    expect(e.opened).toHaveLength(2);
  });
});

describe('1단계 응답 올리기: 시트 주소로', () => {
  beforeEach(async () => {
    await clearAll();
    replaceState(emptyState(false));
    setMock(true);
  });
  afterEach(() => setMock(true));

  it('읽은 시트 표가 파일과 같이 작업에 들어감', async () => {
    const f = fakeSheetsFetch();
    const c: SheetsClient = { fetch: f.fetch, token: () => 'test-token' };
    await takeSheet(ADDR, 'subj', (a) => readResponseSheet(c, a));
    const sv = work().survey!;
    expect(sv.fileName).toBe('2학기 탐구 돌아보기(응답) (구글 시트)');
    expect(sv.detected.students).toHaveLength(2);
    expect(sv.useQuestions.length).toBeGreaterThan(0);
  });

  it('읽기에 실패하면 지금 작업은 그대로', async () => {
    const c: SheetsClient = { fetch: fakeSheetsFetch(404).fetch, token: () => 'test-token' };
    await takeSheet(ADDR, 'subj', (a) => readResponseSheet(c, a));
    expect(work().survey).toBeFalsy();
  });
});
