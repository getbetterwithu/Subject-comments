// 드라이브 흐름: 가짜 fetch와 가짜 로그인으로만. 구글에 접속하지 않음.
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { saveToDrive, continueFromDrive } from '../../src/app/driveFlow';
import { replaceState, state, clearAll, emptyState } from '../../src/app/store';
import { demoState } from '../../src/app/demo';
import { addKey, clearKeys } from '../../src/app/keyStore';
import { rememberedSpreadsheet, forgetSpreadsheet, forgetToken, type DriveToken, type FetchLike } from '../../src/drive';
import { fakeSheets } from '../drive/fakeSheets';

const KEY = 'sk-ant-api03-SECRET-VALUE-0000';

function login(tokens: string[]) {
  let n = 0;
  const fn = async (): Promise<DriveToken> => ({ accessToken: tokens[Math.min(n++, tokens.length - 1)]!, expiresAt: Date.now() + 3600_000 });
  return Object.assign(fn, { count: () => n });
}

describe('드라이브 흐름', () => {
  beforeEach(async () => {
    await clearAll();
    clearKeys();
    forgetSpreadsheet();
    forgetToken();
    replaceState(demoState());
  });

  it('처음 저장: 새 스프레드시트를 만들고 기억, 두 번째는 같은 파일에 저장하고 기록은 최신 한 줄', async () => {
    const fake = fakeSheets();
    const tok = login(['tok-1']);
    const a = await saveToDrive({ fetch: fake.fetch, requestToken: tok });
    expect(a.created).toBe(true);
    const ref = rememberedSpreadsheet()!;
    expect(a.url).toBe(ref.url);
    const b = await saveToDrive({ fetch: fake.fetch, requestToken: tok });
    expect(b.created).toBe(false);
    expect(fake.files.size).toBe(1);
    expect(fake.files.get(ref.spreadsheetId)!.log).toHaveLength(1);
    const create = JSON.parse(fake.calls[0]!.body!) as { properties: { title: string } };
    expect(create.properties.title).toBe('통합과학2·방송반 세특 작업');
  });

  it('동아리만 하는 작업의 첫 저장: 새 파일의 첫 시트 이름은 「동아리」', async () => {
    const st = demoState();
    st.works.subj.survey = null;
    st.tab = 'club';
    replaceState(st);
    const fake = fakeSheets();
    await saveToDrive({ fetch: fake.fetch, requestToken: login(['tok-1']) });
    const create = JSON.parse(fake.calls[0]!.body!) as { sheets: { properties: { title: string } }[] };
    expect(create.sheets[0]!.properties.title).toBe('동아리');
    expect([...fake.files.values()][0]!.human[0]).toEqual(['학번', '이름', '최종 특기사항', '상태']);
  });

  it('넣어 둔 키 원문은 기록에 들어가지 않음', async () => {
    addKey({ kind: 'anthropic', value: KEY, name: '' });
    const st = demoState();
    st.works.subj.styleGuide = `메모 ${KEY}`;
    replaceState(st);
    const fake = fakeSheets();
    await saveToDrive({ fetch: fake.fetch, requestToken: login(['tok-1']) });
    for (const c of fake.calls) expect(c.body ?? '').not.toContain(KEY);
  });

  it('401이면 토큰을 버리고 한 번 더', async () => {
    const fake = fakeSheets();
    const tok = login(['expired', 'tok-1']);
    const r = await saveToDrive({ fetch: fake.fetch, requestToken: tok });
    expect(r.created).toBe(true);
    expect(tok.count()).toBeGreaterThanOrEqual(2);
  });

  it('기억한 파일이 지워졌으면 새로 만들어 저장', async () => {
    const fake = fakeSheets();
    const tok = login(['tok-1']);
    await saveToDrive({ fetch: fake.fetch, requestToken: tok });
    fake.files.clear();
    const r = await saveToDrive({ fetch: fake.fetch, requestToken: tok });
    expect(r.created).toBe(true);
    expect(fake.files.size).toBe(1);
  });

  it('이어 하기: 주소 → 마지막 기록으로 작업을 바꾸고 그 파일을 기억', async () => {
    const fake = fakeSheets();
    const tok = login(['tok-1']);
    const st = demoState();
    st.works.subj.styleGuide = '마지막 저장의 말투';
    replaceState(st);
    const saved = await saveToDrive({ fetch: fake.fetch, requestToken: tok });
    forgetSpreadsheet();
    replaceState(emptyState());
    const r = await continueFromDrive(`${saved.url}#gid=0`, { fetch: fake.fetch, requestToken: tok });
    expect(r.savedAt).toBe(saved.savedAt);
    expect(state().works.subj.styleGuide).toBe('마지막 저장의 말투');
    expect(rememberedSpreadsheet()?.url).toBe(saved.url);
  });

  it('실패는 선생님이 읽을 한 줄, 지금 작업은 그대로', async () => {
    const fake = fakeSheets();
    const tok = login(['tok-1']);
    replaceState(demoState());
    const before = JSON.stringify(state().works);
    await expect(continueFromDrive('https://example.com/x', { fetch: fake.fetch, requestToken: tok })).rejects.toThrow('스프레드시트 주소를 확인해 주세요.');
    await expect(continueFromDrive('https://docs.google.com/spreadsheets/d/' + 'n'.repeat(30) + '/edit', { fetch: fake.fetch, requestToken: tok })).rejects.toThrow('스프레드시트를 찾지 못했습니다.');
    // 기록이 없는 파일
    const made = await saveToDrive({ fetch: fake.fetch, requestToken: tok });
    const id = rememberedSpreadsheet()!.spreadsheetId;
    fake.files.get(id)!.log.length = 0;
    await expect(continueFromDrive(made.url, { fetch: fake.fetch, requestToken: tok })).rejects.toThrow('이 스프레드시트에는 저장 기록이 없습니다.');
    // 형식이 다른 기록(앱 이름은 맞지만 importJson이 거부)
    fake.files.get(id)!.log.push(['2026-12-17T00:00:00Z', '1', '{"app":"seteuk-studio","version":99}']);
    const err = (await continueFromDrive(made.url, { fetch: fake.fetch, requestToken: tok }).catch((e: Error) => e)) as Error;
    expect(err).toBeInstanceOf(Error);
    expect(err.message.length).toBeGreaterThan(0);
    expect(err.message).not.toMatch(/Error|undefined|JSON/);
    expect(JSON.stringify(state().works)).toBe(before);
    const offline: FetchLike = async () => {
      throw new Error('offline');
    };
    await expect(saveToDrive({ fetch: offline, requestToken: tok })).rejects.toThrow('구글에 연결하지 못했습니다.');
  });
});
