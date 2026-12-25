// @vitest-environment node
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackendError } from '../../skills/seteuk-studio/scripts/backends/types';
import { DEFAULTS, KNOWLEDGE } from '../../src/homeroom/ai/knowledge';
import type { AiLink } from '../../src/homeroom/ai/link';
import { createApp, type AppOptions } from '../../src/homeroom/server/app';
import { FileError, readTable } from '../../src/homeroom/server/files';
import { basisOf, classView, draftStatus, prepare, stateOf, studentView } from '../../src/homeroom/server/model';
import { dataDir, REPO, Store, WEB_OLD } from '../../src/homeroom/server/store';
import { buildFormPlan, createForm, GOOGLE_SCOPES, parseSheetUrl, readSheet, type FetchLike } from '../../src/homeroom/server/google';
import { roleForAi } from '../../src/homeroom/server/drafts';
import { budgetOf, newClass, newStudent, sizeOf } from '../../src/homeroom/server/model';
import { formItems, formScript, readResponses, ROLE_QUESTION } from '../../src/homeroom/server/survey';
import type { AiCall, AiRequest } from '../../src/homeroom';

// 모두 지어낸 학생. AI는 정해 둔 답을 돌려주는 가짜이고, 서버는 실제로 켜서 주소로 부름.

const guide = (name: string) => KNOWLEDGE.guides.find((g) => g.name === name)!;
/** 근거에서 바로 만든 글. 판단 문구는 받은 것 가운데 첫째를 씀 */
const smart: AiCall = async ({ role, user }) => {
  if (role === 'grounding') return JSON.stringify({ sentences: [1, 2].map((n) => ({ n, pass: true, reason: '' })) });
  if (role === 'quality') return '{"pass":true,"reasons":[]}';
  const duty = /^q1 [^\n]*?\) (.+)$/m.exec(user)![1]!;
  const help = /^q2 [^\n]*?\) (.+)$/m.exec(user)![1]!;
  if (role === 'plan') {
    return JSON.stringify({
      facts: [
        { source: 'q1', quote: duty, competency: '성실·책임', strength: 'repeated' },
        { source: 'q2', quote: help, competency: '배려·공감', strength: 'once' },
      ],
      skipped: [], conflicts: [],
    });
  }
  // 근거에 없는 행동 말(듣다·귀 기울이다)이 든 문구는 고르지 않음(작업군51: 판정표 문구는 고를 후보)
  const offered = (name: string): string => {
    const list = new RegExp(`- ${name}: .*\\n  판단 문구: ([^\\n]+)`).exec(user)![1]!.split(' / ').map((w) => w.trim());
    return list.find((w) => !/듣|들어|귀\s?기울|경청/.test(w)) ?? list[0]!;
  };
  const [a, b] = [offered('성실·책임'), offered('배려·공감')];
  return JSON.stringify({
    status: 'ok', competencies: ['성실·책임', '배려·공감'], missing: [], conflicts: [], blocked: [], notes: [],
    sentences: [
      { role: 'strength1', text: `${a}, ${duty}`, sources: ['q1'], evidence: [{ source: 'q1', quote: duty }], competency: '성실·책임', judgment: a, strength: 'repeated' },
      {
        role: 'strength2', sources: ['q2'], evidence: [{ source: 'q2', quote: help }], competency: '배려·공감', judgment: b, strength: 'once',
        text: /(?:있어|태도로)$/.test(b) ? `${b} ${help}` : `${help.replace(/줌\.$/, '주며')} ${b}.`,
      },
    ],
  });
};

function linkOf(call: AiCall | null): AiLink & { calls: AiRequest[] } {
  const calls: AiRequest[] = [];
  const status = async () => ({ chosen: call && ('claude' as const), chosenLabel: call && 'Anthropic (Claude)', list: [] });
  return {
    calls, status, choose: status, login: status, close: async () => ({ leftover: false }),
    current: () => call && ((r) => {
      calls.push(r);
      return call(r);
    }),
  };
}

const undo: (() => void)[] = [];
afterEach(() => {
  while (undo.length) undo.pop()!();
});
const tempDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'haengteuk-test-'));
  undo.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

async function open(call: AiCall | null = smart, google?: AppOptions['google']) {
  const root = tempDir();
  const web = join(root, 'web');
  const store = new Store(join(root, 'data'));
  const link = linkOf(call);
  const { server, queue } = createApp({ store, ai: link, webDir: web, google: google ?? { env: {} } });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  undo.push(() => {
    queue.close();
    server.close();
    server.closeAllConnections();
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const send = async (method: string, path: string, body?: unknown, type = 'application/json') => {
    const r = await fetch(base + path, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': type }, body: type === 'application/json' ? JSON.stringify(body) : (body as string) }) });
    const text = await r.text();
    // 화면이 읽는 모양은 api.md에 있음
    return { status: r.status, headers: r.headers, text, json: (/json/.test(r.headers.get('content-type') ?? '') ? JSON.parse(text) : null) as any };
  };
  return { root, web, store, link, base, send };
}
type App = Awaited<ReturnType<typeof open>>;

const HEAD = ['타임스탬프', '이메일 주소', '학번', '이름', ...DEFAULTS.survey.questions.map((q) => q.title)];
const row = (no: string, name: string, answers: Record<string, string>): string[] =>
  ['2026. 12. 21', 'secret@example.com', no, name, ...DEFAULTS.survey.questions.map((q) => answers[q.id] ?? '')];
const csv = (...rows: string[][]): string => [HEAD, ...rows].map((r) => r.map((c) => `"${c.replaceAll('"', '""')}"`).join(',')).join('\n');
const CLASS = csv(
  row('90001', '갈유빈', { q1: '1년 동안 우유 당번을 맡음.', q2: '다솜이에게 학교 지도를 그려 줌.', q6: '내년에는 일찍 오고 싶음.' }),
  row('90002', '경다솜', { q1: '1년 동안 칠판 지우기를 맡음.', q2: '필기를 놓친 친구에게 공책을 빌려 줌.' }),
  row('90003', '공태웅', {}),
  row('90004', '기선율', { q1: '1년 동안 분리수거를 맡음.', q2: '박지율에게 우산을 씌워 줌.' }),
);

async function upload(a: App, text = CLASS) {
  const { json: c } = await a.send('POST', '/api/classes', { grade: 2, classNo: '3' });
  const r = await a.send('POST', `/api/classes/${c.id}/responses?name=a.csv`, text, 'application/octet-stream');
  expect(r.status).toBe(200);
  return { c: r.json, at: `/api/classes/${c.id}`, ids: r.json.summary.students.map((s: any) => s.id) as string[] };
}
/** 한 학생의 초안을 만들기 시작함(학생마다 확인하는 단계는 없음) */
const confirm = (a: App, at: string, id: string) => a.send('POST', `${at}/drafts`, { studentIds: [id] });
const settled = (a: App, at: string) =>
  vi.waitFor(async () => {
    const { json } = await a.send('GET', `${at}/summary`);
    expect(json.summary.busy).toBe(0);
    return json.summary;
  }, { timeout: 5000, interval: 20 });

describe('처음부터 내보내기까지', () => {
  it('가짜 AI로 7단계를 모두 지남', async () => {
    const a = await open();
    const { c, at, ids } = await upload(a);
    const [one, two, , four] = ids as [string, string, string, string];
    const stu = `${at}/students/`;

    // 1~3단계: 이메일은 저장하지 않고, 명단 이름은 저절로 가려지고, 명단에 없는 성+이름은 참고로 보이되 막지 않음(소유자 지시 2026-12-22)
    expect(c.upload).toMatchObject({ students: 4, answered: 3 });
    expect(JSON.stringify([...a.store.classes.values()])).not.toContain('secret@example.com');
    expect(c.maskSample).toEqual([{ label: '90001 갈유빈 (2번 문항)', before: '다솜이에게 학교 지도를 그려 줌.', after: '친구에게 학교 지도를 그려 줌.' }]);
    expect(c.names).toMatchObject([{ studentId: four, itemId: 'q2', text: '박지율에게', decision: '' }]);
    expect(c.summary.steps).toEqual({ namesLeft: 1, toneLeft: 10, surveyMade: false, ranksSaved: false, itemsSaved: false });
    const early = (await a.send('GET', stu + four)).json.student;
    expect(early.items.find((i: any) => i.id === 'q2')).toMatchObject({ id: 'q2', blocked: false });
    expect((await a.send('PATCH', stu + four, { selected: ['q1', 'q2'] })).status).toBe(200);
    const named = await a.send('POST', `${stu}${four}/names`, { itemId: 'q2', text: '박지율에게', action: 'mask' });
    expect(named.json.summary.steps.namesLeft).toBe(0);
    expect(named.json.student.outgoing).toEqual([{ itemId: 'q1', label: '1번', text: '1년 동안 분리수거를 맡음.' }, { itemId: 'q2', label: '2번', text: '친구에게 우산을 씌워 줌.' }]);

    // 4·5단계
    const order = c.ranks.map((r: any) => r.name).reverse();
    expect((await a.send('PUT', `${at}/ranks`, { order, cutoff: 6 })).json.ranks[0].name).toBe(order[0]);
    const picks = Object.fromEntries(DEFAULTS.tonePairs.map((p) => [p.id, 'a']));
    expect((await a.send('PUT', `${at}/tone`, { confirmed: true })).json.error.code).toBe('tone-left');
    const tone = (await a.send('PUT', `${at}/tone`, { picks, confirmed: true })).json;
    expect(tone.tone.confirmed).toBe(true);
    expect(tone.tone.sample).toContain(DEFAULTS.tonePairs[0]!.a.text);
    expect(tone.summary.steps.toneLeft).toBe(0);

    // 6·7단계: 학생마다 확인하지 않고, 만들기를 누르기 전에는 아무것도 보내지 않으며, 누르면 전원을 한 번에 만듦
    expect(a.link.calls).toHaveLength(0);
    for (const path of ['read', 'confirm', 'unrelated']) expect((await a.send('POST', `${stu}${one}/${path}`, {})).status, path).toBe(404);
    expect((await a.send('POST', `${at}/drafts`, {})).json.started).toBe(4);
    const done = await settled(a, at);
    expect(done.students.map((s: any) => s.draft)).toEqual(['ok', 'ok', 'insufficient', 'ok']);

    // 나간 글에 이름·학번·이메일이 없음
    const out = a.link.calls.map((r) => r.system + r.user).join('\n');
    expect(out).not.toMatch(/유빈|다솜|태웅|선율|지율|9000\d|secret/);
    expect(out).toContain(DEFAULTS.tonePairs[0]!.a.text);

    // 7단계
    const first = (await a.send('GET', stu + one)).json.student.draft;
    expect(first.sentences.map((s: any) => s.competency)).toEqual(['성실·책임', '배려·공감']);
    expect(first.sentences[0].evidence).toEqual([{ label: '1번', quote: '1년 동안 우유 당번을 맡음.' }]);
    expect(first).toMatchObject({ canCheck: true, checked: false, exportable: false, edited: false, overLimit: false });
    expect((await a.send('GET', `${at}/export`)).json).toMatchObject({ ready: 0, total: 4 });

    // 한 반의 판단 문구가 겹치지 않음
    const texts = await Promise.all([one, two, four].map(async (id) => (await a.send('GET', stu + id)).json.student.draft));
    const judged = texts.flatMap((d: any) => d.sentences.map((s: any) => s.judgment));
    expect(new Set(judged).size).toBe(judged.length);
    expect(texts.flatMap((d: any) => d.overlaps)).toEqual([]);

    expect((await a.send('POST', `${stu}${one}/draft/check`, { text: first.text })).json.student.draft).toMatchObject({ checked: true, exportable: true });
    const file = await a.send('GET', `${at}/export.csv`);
    expect(decodeURIComponent(/filename\*=UTF-8''(.+)$/.exec(file.headers.get('content-disposition')!)![1]!)).toBe('2학년_3반_행동특성_엑셀용(CSV).csv');
    expect(file.text.replace(/^\uFEFF/, '').trim().split('\r\n')).toEqual([
      '"학번","이름","행동특성 및 종합의견"', `"90001","갈유빈","${first.text}"`, '"90002","경다솜",""', '"90003","공태웅",""', '"90004","기선율",""',
    ]);

    // 껐다 켜도 남아 있음
    const again = new Store(join(a.root, 'data')).classes.get(c.id)!;
    expect(again.students[0]!.draft!.checkedText).toBe(first.text);
  });

  it('고른 것이 바뀌면 확인이 풀리고, 되돌리면 앞의 글이 다시 보이며, 새 재료면 새로 씀', async () => {
    const a = await open();
    const { at, ids } = await upload(a);
    const stu = `${at}/students/${ids[0]}`;
    await confirm(a, at, ids[0]!);
    await settled(a, at);
    const text = (await a.send('GET', stu)).json.student.draft.text;
    await a.send('POST', `${stu}/draft/check`, { text });
    const changed = (await a.send('PATCH', stu, { memo: '2학기 내내 창문을 여닫음.' })).json;
    expect(changed.student).toMatchObject({ draft: { status: 'none', text: '', exportable: false } });
    expect((await a.send('GET', `${at}/export`)).json.ready).toBe(0);
    expect((await a.send('PATCH', stu, { memo: '' })).json.student).toMatchObject({ draft: { status: 'ok', checked: true } });
    const before = a.link.calls.length;
    await a.send('PUT', `${stu}/draft`, { text: '1년 동안 우유 당번을 맡음.' });
    await a.send('PUT', `${stu}/items/q2`, { text: '전학 온 친구에게 학교 지도를 그려 줌.' });
    await confirm(a, at, ids[0]!);
    await settled(a, at);
    expect(a.link.calls.length).toBeGreaterThan(before);
    expect((await a.send('GET', stu)).json.student.draft).toMatchObject({ status: 'ok', checked: false, previousText: '1년 동안 우유 당번을 맡음.' });
  });

  it('236: 근거가 바뀌어 다시 쓸 때, 고치지 않은 통과 초안도 previousText로 남음', async () => {
    const a = await open();
    const { at, ids } = await upload(a);
    const stu = `${at}/students/${ids[0]}`;
    await confirm(a, at, ids[0]!);
    await settled(a, at);
    const old = (await a.send('GET', stu)).json.student.draft.text as string;
    expect(old).toBeTruthy();
    await a.send('PUT', `${stu}/items/q2`, { text: '전학 온 친구에게 학교 지도를 그려 줌.' });
    await confirm(a, at, ids[0]!);
    await settled(a, at);
    expect((await a.send('GET', stu)).json.student.draft).toMatchObject({ status: 'ok', previousText: old });
  });

  // 소유자 지시(2026-12-22): 「막힌 이야기와 관련 없음」 관문과 학생별 확인을 없앰
  it('다른 칸에 막힌 이야기가 있어도 학생마다 「관련 없음」을 누르지 않고 초안을 만듦. 막힌 칸은 보내지 않음', async () => {
    const a = await open();
    const { at, ids } = await upload(a, csv(row('90001', '갈유빈', { q2: '친구: 필기를 못 해서 공책을 빌려 줌.', q6: '성적을 올리고 싶음.' })));
    const stu = `${at}/students/${ids[0]}`;
    await a.send('PATCH', stu, { selected: ['q2'] });
    const s = (await a.send('GET', stu)).json.student;
    expect(s).not.toHaveProperty('canConfirm');
    expect(s.items.map((i: any) => i).every((i: any) => !('unrelatedKey' in i))).toBe(true);
    expect((await confirm(a, at, ids[0]!)).status).toBe(200);
    await settled(a, at);
    expect(a.link.calls.length).toBeGreaterThan(0);
    expect(a.link.calls.map((r) => r.user).join('\n')).not.toContain('성적');
  });

  it('메모의 이름은 명단 대조로 정하고, 칸 이름은 memo와 M1 둘 다 받음', async () => {
    const a = await open();
    const { at, ids } = await upload(a, csv(row('90001', '갈유빈', { q6: '성적을 올리고 싶음.' })));
    const stu = `${at}/students/${ids[0]}`;
    const memo = async () => (await a.send('GET', stu)).json.student.memo;
    await a.send('PATCH', stu, { memo: '김서준에게 공책을 빌려 줌.' });
    const name = (await memo()).names[0].text;
    expect((await a.send('POST', `${stu}/names`, { itemId: 'memo', text: name, action: 'mask' })).status).toBe(200);
    expect((await a.send('POST', `${stu}/names`, { itemId: 'M1', text: name, action: 'mask' })).status).toBe(200);
    expect((await memo()).names).toEqual([]);
    expect(await memo()).not.toHaveProperty('unrelatedKey');
    await a.send('PATCH', stu, { memo: '박서준에게 공책을 빌려 줌.' });
    expect((await a.send('POST', `${stu}/names`, { itemId: 'M1', text: '박서준에게', action: 'mask' })).status).toBe(200);
    expect((await confirm(a, at, ids[0]!)).status).toBe(200);
  });

  it('응답 많은 순으로 되돌림', async () => {
    const a = await open();
    const { c, at } = await upload(a);
    const put = async (order: unknown) => (await a.send('PUT', `${at}/ranks`, { order, cutoff: 6 }));
    const names = c.ranks.map((r: any) => r.name);
    expect((await put([...names].reverse())).json.ranks[0].name).toBe(names.at(-1));
    const { json } = await put(null);
    expect(json.ranks.map((r: any) => r.name)).toEqual(names);
    const counts = json.ranks.map((r: any) => r.count);
    expect(counts).toEqual([...counts].sort((x, y) => y - x));
    expect(new Set(json.ranks.slice(0, 2).map((r: any) => r.name))).toEqual(new Set(['배려·공감', '성실·책임']));
    expect((await put('x')).status).toBe(400);
  });

  it('231 C: 순서를 저장하면(되돌리기 포함) ranksSaved, 답 고르기·메모를 저장하면 itemsSaved가 요약에 실림', async () => {
    const a = await open();
    const { c, at, ids } = await upload(a);
    expect(c.summary.steps).toMatchObject({ ranksSaved: false, itemsSaved: false, surveyMade: false });
    const r = await a.send('PUT', `${at}/ranks`, { order: null, cutoff: 6 });
    expect(r.json.summary.steps.ranksSaved).toBe(true);
    const p = await a.send('PATCH', `${at}/students/${ids[0]}`, { memo: '쉬는 시간에 칠판을 지움.' });
    expect(p.json.summary.steps.itemsSaved).toBe(true);
  });

  it('대회 이야기가 있어도 다른 칸에 안내를 붙이지 않고 추천도 그대로 둠. 행사 이름만 바꿔 보내고 상은 AI가 빼게 함', async () => {
    // 소유자 지시(2026-12-22): 금지어가 든 답은 막지 않고 AI가 표현만 바꿔 살림
    const a = await open();
    const { at, ids } = await upload(a, csv(row('90001', '갈유빈', { q1: '1년 동안 우유 당번을 맡음.', q2: '필기를 놓친 친구에게 공책을 빌려 줌.' })));
    const stu = `${at}/students/${ids[0]}`;
    const get = async () => (await a.send('GET', stu)).json.student;
    const picked = (s: any) => s.items.filter((i: any) => i.selected).map((i: any) => i.id);
    await a.send('PATCH', stu, { memo: '교내 합창대회에서 반주함.' });
    let s = await get();
    expect(s.items.map((i: any) => [i.messages, i.recommended])).toEqual([[[], true], [[], true]]);
    expect(picked(s).sort()).toEqual(['q1', 'q2']);
    expect(s.outgoing.find((x: any) => x.itemId === 'M1').text).toBe('교내 합창 행사에서 반주함.');
    await a.send('PATCH', stu, { memo: '교내 합창대회에서 상을 받음.' });
    s = await get();
    expect(picked(s).sort()).toEqual(['q1', 'q2']);
    expect(s.memo.blocked).toBe(false);
    expect(s.memo.messages.map((m: any) => m.text).join(' ')).toContain('AI가 초안에서 이 내용은 빼고 씁니다.');
  });

  it('쓰는 사이 재료가 바뀌면 늦게 온 글을 버림', async () => {
    let release = (): void => {};
    const held = new Promise<void>((ok) => (release = ok));
    const a = await open(async (r) => {
      await held;
      return smart(r);
    });
    const { at, ids } = await upload(a);
    const stu = `${at}/students/${ids[0]}`;
    expect((await confirm(a, at, ids[0]!)).json.started).toBe(1);
    expect((await a.send('GET', stu)).json.student.draft.status).toBe('writing');
    await vi.waitFor(() => expect(a.link.calls).toHaveLength(1));
    const { json } = await a.send('PATCH', stu, { selected: ['q1'] });
    expect(json.summary.busy).toBe(0);
    expect(a.link.calls[0]!.signal.aborted).toBe(true);
    release();
    await new Promise((ok) => setTimeout(ok, 50));
    expect((await a.send('GET', stu)).json.student.draft).toMatchObject({ status: 'none', text: '' });
    expect(a.link.calls).toHaveLength(1);
  });

  it('사용량이 떨어지면 이유를 보이고 기다리는 학생은 보내지 않음', async () => {
    const a = await open(async () => {
      throw new BackendError('claude', 'exec_failed', '클로드 사용량을 다 썼습니다.', { noRetry: true });
    });
    const { at, ids } = await upload(a, csv(...[1, 2, 3, 4, 5, 6].map((n) => row(`9000${n}`, '', { q1: `친구에게 ${n}번 자리를 알려 줌.`, q5: '1년 동안 창문 닫기를 맡음.' }))));
    expect((await a.send('POST', `${at}/drafts`, {})).json.started).toBe(6);
    const s = await settled(a, at);
    expect(s.students.map((x: any) => x.draft)).toEqual(Array(6).fill('error'));
    expect((await a.send('GET', `${at}/students/${ids[5]}`)).json.student.draft.message).toContain('사용량');
    // 학생마다 두 번씩 되풀이하지 않음
    expect(a.link.calls.length).toBeLessThanOrEqual(6);
  });

  it('AI를 고르지 않았으면 만들기를 시작하지 않음', async () => {
    const a = await open(null);
    const { at, ids } = await upload(a);
    expect((await a.send('POST', `${at}/drafts`, {})).json.error.code).toBe('no-ai');
    expect((await a.send('GET', `${at}/students/${ids[0]}`)).json.student.draft.status).toBe('none');
  });

  it('일괄 생성은 이미 쓴 초안을 덮지 않고, 선생님이 고친 글을 지우지 않음', async () => {
    const a = await open();
    const { at, ids } = await upload(a);
    await a.send('POST', `${at}/drafts`, {});
    await settled(a, at);
    const calls = a.link.calls.length;
    // 모두 지금 재료로 썼으니 다시 눌러도 새로 쓰지 않음(fresh: 실패한 학생도 다시 부르지 않음)
    expect((await a.send('POST', `${at}/drafts`, { fresh: true })).json.error.code).toBe('nothing');
    expect((await a.send('POST', `${at}/drafts`, { studentIds: [ids[0]] })).json.error.code).toBe('nothing');
    expect(a.link.calls.length).toBe(calls);
    // 고친 뒤 재료가 바뀌어 새로 쓰면 고친 글은 따로 남김
    const stu = `${at}/students/${ids[0]}`;
    await a.send('PUT', `${stu}/draft`, { text: '1년 동안 우유 당번을 맡음.' });
    await a.send('PATCH', stu, { memo: '2학기 내내 창문을 여닫음.' });
    expect((await a.send('POST', `${at}/drafts`, { fresh: true })).json.started).toBe(1);
    await settled(a, at);
    expect((await a.send('GET', stu)).json.student.draft).toMatchObject({ status: 'ok', previousText: '1년 동안 우유 당번을 맡음.' });
  });

  it('7단계 반 전체 목록에 쓸 글과 확인 가능 여부를 요약에 실음', async () => {
    const a = await open();
    const { at } = await upload(a);
    await a.send('POST', `${at}/drafts`, {});
    const sum = await settled(a, at);
    const ok = sum.students.find((x: any) => x.draft === 'ok');
    expect(ok).toMatchObject({ canCheck: true, problem: null });
    expect(ok.text.length).toBeGreaterThan(0);
    expect(ok.chars).toBeGreaterThan(0);
    expect(sum.students.filter((x: any) => x.draft !== 'ok').every((x: any) => x.text === '' && !x.canCheck)).toBe(true);
    expect(sum.counts7).toMatchObject({ insufficient: 1, charLimit: 300 });
  });

  it('화면 이름은 「행동특성 및 종합의견 작성기」이고 파비콘이 있음', () => {
    const html = readFileSync(join(WEB_OLD, 'index.html'), 'utf8');
    expect(html).toContain('<title>행동특성 및 종합의견 작성기</title>');
    expect(html).toContain('href="favicon.svg"');
    expect(readFileSync(join(WEB_OLD, 'favicon.svg'), 'utf8')).toContain('<svg');
    for (const f of ['index.html', 'app.js']) expect(readFileSync(join(WEB_OLD, f), 'utf8'), f).not.toContain('행특');
  });

  it('6단계 카드: 앞선 역량에 맞는 답부터, 짧은 빈말은 아래로 내림(처음엔 모두 고른 상태, 28-⑦). 역량 이름은 하나만', async () => {
    const a = await open();
    const { at, ids } = await upload(a, csv(
      row('90001', '갈유빈', { q2: '필기를 놓친 친구에게 공책을 빌려 주고 모르는 문제를 같이 풀어 줌.', q5: '게시판 글씨가 틀어져 세 번 다시 써서 끝냄.', q3: '없음', q4: '기억 안 남' }),
      row('90002', '경다솜', { q5: '없음' }),
    ));
    const names = (await a.send('GET', at)).json.ranks.map((r: any) => r.name);
    const q5 = DEFAULTS.survey.questions.find((q) => q.id === 'q5')!.competencies;
    // q5의 역량을 맨 앞으로
    const order = [...q5, ...names.filter((n: string) => !q5.includes(n))];
    await a.send('PUT', `${at}/ranks`, { order, cutoff: names.length });
    const s = (await a.send('GET', `${at}/students/${ids[0]}`)).json.student;
    expect(s.items.map((i: any) => i.id).slice(0, 2)).toEqual(['q5', 'q2']);
    expect(s.items.slice(2).map((i: any) => [i.lowEffort, i.selected])).toEqual([[true, false], [true, false]]);
    expect(s.items[0].competency).toBe(q5[0]);
    expect(s.fewAnswers).toBe(false);
    const few = (await a.send('GET', `${at}/students/${ids[1]}`)).json;
    expect(few.student.fewAnswers).toBe(true);
    expect(few.summary.counts6.few).toBe(1);
  });

  it('어느 문장인지 적지 않은 품질 이유만 남으면 근거 대조를 통과한 글을 내고 그 이유를 주의로 보임(고정 문장 없음)', async () => {
    const a = await open(async (r) => (r.role === 'quality' ? '{"pass":false,"reasons":["어색합니다."]}' : smart(r)));
    const { at, ids } = await upload(a);
    await confirm(a, at, ids[0]!);
    await settled(a, at);
    const { draft } = (await a.send('GET', `${at}/students/${ids[0]}`)).json.student;
    expect(draft).toMatchObject({ status: 'ok', weak: false });
    expect(draft.text.length).toBeGreaterThan(0);
    expect(draft.problems.map((x: { text: string }) => x.text).join(' ')).toContain('품질 심사: 어색합니다.');
    expect(readFileSync(join(a.root, 'data', 'classes', `${at.split('/').at(-1)}.json`), 'utf8')).not.toContain('발전 가능성');
  });

  it('쓸 장면이 없으면 글을 지어내지 않고 비운 채 장면 한 줄을 물음', async () => {
    const a = await open(async (r) => (r.role === 'write'
      ? JSON.stringify({ status: 'insufficient', competencies: [], sentences: [], missing: ['strength1', 'strength2', 'change', 'potential'], conflicts: [], blocked: [], notes: [] })
      : smart(r)));
    const { at, ids } = await upload(a);
    await confirm(a, at, ids[0]!);
    await settled(a, at);
    const { draft } = (await a.send('GET', `${at}/students/${ids[0]}`)).json.student;
    expect(draft).toMatchObject({ status: 'insufficient', text: '' });
    expect(draft.message).toContain('쓸 수 있는 장면이 없어');
    expect(draft.questions).toEqual(['이 학생에 대해 기억나는 장면이 있으면 한 줄로 적어 주세요.']);
  });
});

describe('고치기와 다시 검사', () => {
  async function ready() {
    const a = await open();
    const { at, ids } = await upload(a);
    for (const id of ids.slice(0, 2)) await confirm(a, at, id);
    await settled(a, at);
    const stu = `${at}/students/${ids[0]}`;
    const edit = async (text: string) => (await a.send('PUT', `${stu}/draft`, { text })).json.student.draft;
    return { a, at, stu, ids, edit };
  }

  it('300자를 넘으면 확인이 풀리고 내보내지 않음. 한도에 딱 맞으면 됨', async () => {
    const { a, at, stu, edit } = await ready();
    const fit = `${'가'.repeat(298)}함.`;
    expect(await edit(fit)).toMatchObject({ chars: 300, overLimit: false, canCheck: true });
    await a.send('POST', `${stu}/draft/check`, { text: fit });
    expect(await edit(`가${fit}`)).toMatchObject({ chars: 301, overLimit: true, canCheck: false, checked: false });
    expect((await a.send('POST', `${stu}/draft/check`, { text: `가${fit}` })).json.error.code).toBe('not-ready');
    const why = async () => (await a.send('GET', `${at}/export`)).json;
    expect(await why()).toMatchObject({ ready: 0, rows: [{ text: '', status: '빈칸: 300자를 1자 넘었습니다. 줄여 주세요.' }, {}, {}, {}] });
    // 고칠 말도 함께 있으면 둘 다 말함
    await edit(`토익 책을 풂. ${fit}`);
    expect((await why()).rows[0].status).toMatch(/넘었습니다\. 줄여 주세요\. 고쳐야 할 말도 남아 있습니다\.$/);
    await edit('토익 책을 풂.');
    expect((await why()).rows[0].status).toBe('빈칸: 고쳐야 할 말이 남아 있습니다.');
    // 종합의견은 학기를 나누지 않음(28-②): 옛 화면이 다른 학기 글을 보내도 분량에서 빼지 않음
    await edit(fit);
    const after = (await a.send('PATCH', stu, { existingText: '1학기에 학급 달력을 넘김.' })).json.student;
    expect(after.draft).toMatchObject({ chars: 300, overLimit: false, canCheck: true });
    expect(after.existing).toMatchObject({ text: '', bytes: 0, remainChars: 300, problem: null });
    expect((await why()).rows[0].status).not.toContain('다른 학기 글');
  });

  it('48-10: 교사가 고친 글에 사람 자리로 쓰인 명단 밖 이름(「친구 연두와 함께」)은 block으로 막고 이름 아님 결정으로 풂, 조사 꼴로만 걸린 말은 warn', async () => {
    const { a, stu, edit } = await ready();
    const withName = await edit('친구 연두와 함께 1년 동안 우유 당번을 맡음.');
    expect(withName.exportable).toBe(false);
    expect(withName.canCheck).toBe(false);
    expect(withName.problems.some((p: any) => p.level === 'block' && p.text.includes('연두와'))).toBe(true);
    expect((await a.send('POST', `${stu}/draft/check`, { text: withName.text })).json.error?.code).toBe('not-ready');
    // 이름 글자 짝으로 된 명단 밖 이름도 그대로 막음
    const named = await edit('친구 태윤과 함께 1년 동안 우유 당번을 맡음.');
    expect(named.problems.some((p: any) => p.level === 'block' && p.text.includes('태윤'))).toBe(true);
    // 사람 자리가 아닌데 조사 꼴로만 걸린 말은 막지 않고 확인(warn)
    const plain = await edit('가로와 세로를 재어 1년 동안 우유 당번 표를 만듦.');
    expect(plain.problems.some((p: any) => p.rule === 'C06' && p.level === 'block')).toBe(false);
    await edit('친구 연두와 함께 1년 동안 우유 당번을 맡음.');
    // 오탐이면 기존 이름 아님 결정으로 해제
    await a.send('PATCH', stu, { memo: '연두와 함께함.' });
    await a.send('POST', `${stu}/names`, { itemId: 'memo', text: '연두와', action: 'not-name' });
    const cleared = (await a.send('GET', stu)).json.student.draft;
    expect(cleared.problems.some((p: any) => p.level === 'block' && p.text.includes('연두와'))).toBe(false);
  });

  it('재료가 바뀌어 다시 쓸 대상에 교사가 고친 글이 있으면 counts7.editedPending으로 알림', async () => {
    const { a, at, stu, edit } = await ready();
    await edit('1년 동안 우유 당번을 매일 맡음.');
    const changed = (await a.send('PATCH', stu, { memo: '2학기 내내 창문을 여닫음.' })).json;
    expect(changed.student.draft.status).toBe('none');
    expect(changed.summary.counts7.editedPending).toBe(1);
    expect((await a.send('GET', `${at}/summary`)).json.summary.counts7.editedPending).toBe(1);
  });

  it('명단 이름·기재금지·말끝은 막고, 고치면 풀림', async () => {
    const { a, stu, edit } = await ready();
    for (const text of ['다솜이와 함께 우유 당번을 맡음.', '전국 수학 경시대회에서 은상을 받음.', '1년 동안 우유 당번을 맡았다.', '']) {
      const d = await edit(text);
      expect(d.exportable, text).toBe(false);
      expect((await a.send('POST', `${stu}/draft/check`, { text })).json.error?.code, text).toBe('not-ready');
    }
    const d = await edit('1년 동안 우유 당번을 맡음.');
    expect(d).toMatchObject({ canCheck: true, edited: true });
    expect((await a.send('POST', `${stu}/draft/check`, { text: '화면에만 있는 글' })).json.error.code).toBe('changed');
    expect((await a.send('POST', `${stu}/draft/check`, { text: d.text })).json.student.draft.exportable).toBe(true);
    expect((await a.send('POST', `${stu}/draft/restore`)).json.student.draft).toMatchObject({ edited: false, checked: false, previousText: d.text });
  });

  it('다른 학생과 똑같은 문장은 두 학생 모두 내보내지 않음', async () => {
    const { a, at, ids } = await ready();
    const text = '학급 달력의 날짜를 아침마다 넘김.';
    for (const id of ids.slice(0, 2)) await a.send('PUT', `${at}/students/${id}/draft`, { text });
    expect((await a.send('POST', `${at}/students/${ids[1]}/draft/check`, { text })).json.error.message).toContain('같은 문장');
  });

  it('겹치는 판단 문구를 알리고, 누르면 다른 문구로 바꿈', async () => {
    const { a, at, stu, ids } = await ready();
    const c = [...a.store.classes.values()][0]!;
    const [x, y] = [c.students[0]!.draft!, c.students[1]!.draft!];
    const phrase = y.sentences[0]!.judgment;
    x.text = x.original = x.text.replace(x.sentences[0]!.judgment, phrase);
    x.sentences[0] = { ...x.sentences[0]!, text: x.sentences[0]!.text.replace(x.sentences[0]!.judgment, phrase), judgment: phrase };
    const seen = (await a.send('GET', stu)).json;
    expect(seen.student.draft.overlaps).toEqual([{ sentence: 0, phrase, otherNo: '90002', otherName: '경다솜', canReplace: true }]);
    expect(seen.summary.students[0].issue).toBe(true);
    const fixed = (await a.send('POST', `${stu}/draft/overlap`, { sentence: 0 })).json.student.draft;
    expect(fixed.overlaps).toEqual([]);
    expect(fixed.text).not.toContain(phrase);
    expect(guide('성실·책임').wording_repeated).toContain(fixed.sentences[0].judgment);
    expect((await a.send('GET', `${at}/students/${ids[1]}`)).json.student.draft.overlaps).toEqual([]);
  });

  it('다른 표현으로 바꾼 뒤에도 처음 초안으로 되돌림', async () => {
    const { a, at, stu, ids } = await ready();
    const c = [...a.store.classes.values()][0]!;
    const [x, y] = [c.students[0]!.draft!, c.students[1]!.draft!];
    const phrase = y.sentences[0]!.judgment;
    x.text = x.original = x.text.replace(x.sentences[0]!.judgment, phrase);
    x.sentences[0] = { ...x.sentences[0]!, text: x.sentences[0]!.text.replace(x.sentences[0]!.judgment, phrase), judgment: phrase };
    const first = (await a.send('GET', stu)).json.student.draft;
    const post = async (path: string, body?: unknown) => (await a.send('POST', `${stu}/draft/${path}`, body)).json.student.draft;
    expect(await post('overlap', { sentence: 0 })).toMatchObject({ edited: false, canRestore: true });
    // 껐다 켜도 처음 초안이 남음
    expect([...new Store(join(a.root, 'data')).classes.values()][0]!.students[0]!.draft!.first!.text).toBe(first.text);
    const back = await post('restore');
    expect(back).toMatchObject({ text: first.text, sentences: first.sentences, overlaps: first.overlaps, edited: false, canRestore: false });
    // 두 번 바꾸고 직접 고친 뒤에도 같음. 직접 고친 글은 따로 남김
    await post('overlap', { sentence: 0 });
    const swapped = (await a.send('GET', stu)).json.student.draft;
    const edited = `${swapped.text} 창문을 닫음.`;
    await a.send('PUT', `${stu}/draft`, { text: edited });
    c.students[1]!.draft!.sentences[0] = { ...y.sentences[0]!, judgment: swapped.sentences[0].judgment };
    c.students[1]!.draft!.text = y.text.replace(phrase, swapped.sentences[0].judgment);
    expect((await a.send('GET', stu)).json.student.draft.overlaps).toHaveLength(1);
    await post('overlap', { sentence: 0 });
    const again = await post('restore');
    expect(again).toMatchObject({ text: first.text, sentences: first.sentences, canRestore: false });
    expect(again.previousText).toContain('창문을 닫음.');
    expect((await a.send('GET', `${at}/students/${ids[0]}`)).json.student.draft.text).toBe(first.text);
  });

  it('응답을 여러 번 바꿔도 앞의 복사본이 모두 남음', async () => {
    const a = await open();
    const { at } = await upload(a);
    const dir = join(a.root, 'data', 'classes');
    const kept = () => readdirSync(dir).filter((f) => f.includes('.before'));
    const swap = async (no: string) => expect((await a.send('POST', `${at}/responses?name=b.csv&replace=1`, csv(row(no, '', { q5: '1년 동안 창문을 닫음.' })), 'application/octet-stream')).status).toBe(200);
    for (const no of ['90011', '90012', '90013']) await swap(no);
    expect(kept()).toHaveLength(3);
    const all = kept().map((f) => readFileSync(join(dir, f), 'utf8'));
    for (const no of ['90001', '90011', '90012']) expect(all.filter((t) => t.includes(`"${no}"`))).toHaveLength(1);
    // 복사본은 반 목록에 나오지 않음
    expect(new Store(join(a.root, 'data'))).toMatchObject({ unreadable: [], classes: { size: 1 } });
  });

  it('답과 메모의 메일 주소는 「이름 아님」을 눌러도, 짧은 학번은 묻지 않고 가려 AI로 나가지 않음', async () => {
    const a = await open();
    const { at, ids } = await upload(a, csv(
      row('1', '갈유빈', { q1: '12번을 도와 k1@example.com으로 자료를 보내 줌.', q5: '3월부터 12월까지 우유 당번을 맡음.' }),
      row('12', '경다솜', { q5: '1년 동안 칠판 지우기를 맡음.' }),
    ));
    const stu = `${at}/students/${ids[0]}`;
    await a.send('PATCH', stu, { memo: 'j2@example.com에 사진을 보내 줌.' });
    // 소유자 지시(2026-12-22): 학번 같은 식별 정보는 묻지 않고 가림. 칸을 막지도 않음
    expect((await a.send('PATCH', stu, { selected: ['q1', 'q5'] })).status).toBe(200);
    for (const itemId of ['q1', 'memo']) for (const text of ['k1', 'j2', 'k1@example.com', 'j2@example.com', 'k1@example.com으로']) await a.send('POST', `${stu}/names`, { itemId, text, action: 'not-name' });
    const { student } = (await a.send('GET', stu)).json;
    expect(student.items.find((i: any) => i.id === 'q1').names).toEqual([]);
    expect(JSON.stringify(student.outgoing)).not.toMatch(/example|12번/);
    expect(a.link.calls).toHaveLength(0);
    expect((await confirm(a, at, ids[0]!)).status).toBe(200);
    await settled(a, at);
    const sent = a.link.calls.map((x) => x.user).join('\n');
    expect(sent).toContain('친구를 도와 메일 주소로 자료를 보내 줌');
    expect(sent).toContain('우유 당번');
    expect(sent).not.toMatch(/example|k1|j2|12번/);
  });
});

describe('들어오는 요청', () => {
  it('바깥 사이트와 다른 주소 이름으로 온 요청을 막음', async () => {
    const a = await open();
    const port = new URL(a.base).port;
    let made = 0;
    const raw = (headers: Record<string, string>, method = 'POST', path = '/api/classes'): Promise<number> =>
      new Promise((ok, no) => {
        const r = request({ host: '127.0.0.1', port, path, method, headers: { 'Content-Type': 'application/json', ...headers } }, (res) => {
          res.resume();
          ok(res.statusCode!);
        });
        r.on('error', no);
        // 241: 같은 학년·반은 두 번 만들지 않으므로 반 번호를 매번 바꿈
        r.end(method === 'GET' ? undefined : JSON.stringify({ classNo: String(++made) }));
      });
    expect(await raw({})).toBe(200);
    expect(await raw({ Origin: a.base })).toBe(200);
    expect(await raw({ Origin: 'https://evil.example' })).toBe(403);
    expect(await raw({ Origin: 'null' })).toBe(403);
    expect(await raw({ Host: `evil.example:${port}` })).toBe(403);
    expect(await raw({ Host: `evil.example:${port}` }, 'GET')).toBe(403);
    expect(await raw({ 'Sec-Fetch-Site': 'cross-site' }, 'GET')).toBe(403);
    expect(await raw({ 'Content-Type': 'text/plain' })).toBe(415);
  });

  it('web 폴더 밖의 파일은 내주지 않음', async () => {
    const a = await open();
    mkdirSync(a.web);
    writeFileSync(join(a.web, 'index.html'), '<p>화면</p>');
    writeFileSync(join(a.web, '.env'), '비밀');
    writeFileSync(join(a.root, 'out.json'), '{}');
    const page = await a.send('GET', '/');
    expect(page.text).toBe('<p>화면</p>');
    expect(page.headers.get('content-security-policy')).toContain("default-src 'self'");
    for (const p of ['/..%2fout.json', '/%2e%2e/out.json', '/..%5cout.json', '/.env', '/data/classes', '/C:%5cWindows%5cwin.ini', '/no.html']) expect((await a.send('GET', p)).status, p).toBe(404);
  });

  it('241: 만든 반의 학년·반은 바꾸지 않고, 같은 학년·반은 두 번 만들지 않음', async () => {
    const a = await open();
    const { at } = await upload(a);
    const before = (await a.send('GET', at)).json;
    for (const b of [{ classNo: '8' }, { grade: 3 }, { grade: before.settings.grade === 1 ? 2 : 1, classNo: '8' }]) {
      const r = await a.send('PATCH', at, b);
      expect(r.status, JSON.stringify(b)).toBe(409);
      expect(r.json.error.code).toBe('class-fixed');
    }
    // 같은 값을 보내는 것은 됨
    expect((await a.send('PATCH', at, { grade: before.settings.grade, classNo: before.settings.classNo })).status).toBe(200);
    const after = (await a.send('GET', at)).json;
    expect(after.settings).toMatchObject({ grade: before.settings.grade, classNo: before.settings.classNo });
    expect(after.summary.students.length).toBe(before.summary.students.length);
    // 같은 학년·반을 새로 만들면 막고, 다른 반은 새로 생김
    const dup = await a.send('POST', '/api/classes', { grade: before.settings.grade, classNo: before.settings.classNo });
    expect(dup.status).toBe(409);
    const made = await a.send('POST', '/api/classes', { grade: before.settings.grade, classNo: '8' });
    expect(made.status).toBe(200);
    expect(made.json.id).not.toBe(before.id);
    expect((await a.send('GET', '/api/classes')).json.classes).toHaveLength(2);
  });

  it('맞지 않는 값은 저장하지 않음', async () => {
    const a = await open();
    const { c, at, ids } = await upload(a);
    for (const b of [{ grade: 4 }, { semester: '3학기' }]) expect((await a.send('PATCH', at, b)).status, JSON.stringify(b)).toBe(400);
    // 글자 수는 중·고 모두 300자로 고정. 보내온 값은 받지 않음
    for (const b of [{ level: 'ms', charLimit: 500 }, { charLimit: 99 }, { level: 'hs' }]) expect((await a.send('PATCH', at, b)).json.settings.charLimit, JSON.stringify(b)).toBe(300);
    expect((await a.send('PUT', `${at}/ranks`, { order: ['배려'], cutoff: 1 })).status).toBe(400);
    expect((await a.send('PUT', `${at}/survey`, { ...c.survey, questions: c.survey.questions.slice(1) })).status).toBe(400);
    expect((await a.send('PATCH', `${at}/students/${ids[0]}`, { memo: '창문을 엶.', selected: ['q99'] })).status).toBe(400);
    expect((await a.send('GET', `${at}/students/${ids[0]}`)).json.student.memo.text).toBe('');
    expect((await a.send('GET', '/api/classes/none')).status).toBe(404);
    expect((await a.send('DELETE', at, {})).status).toBe(405);
  });

  it('응답을 다시 올릴 때는 물어본 뒤에만 바꿈', async () => {
    const a = await open();
    const { at, ids } = await upload(a);
    const again = (more: string) => a.send('POST', `${at}/responses?name=a.csv${more}`, CLASS, 'application/octet-stream');
    expect((await again('')).json.error.code).toBe('already-uploaded');
    expect((await again('&replace=1')).json.summary.students.map((s: any) => s.id)).not.toContain(ids[0]);
  });
});

describe('설문과 응답 파일', () => {
  const survey = DEFAULTS.survey;
  it('학생에게 생기부 문장을 쓰게 하는 설문은 스크립트를 주지 않음', async () => {
    const a = await open();
    const { json: c } = await a.send('POST', '/api/classes', {});
    const at = `/api/classes/${c.id}/survey`;
    expect((await a.send('GET', `${at}/script`)).json.script).toBe(formScript(survey, '1학년 1반'));
    const bad = await a.send('PUT', at, { ...survey, notice: '생기부에 써 줄 문장을 적어 주세요.' });
    expect(bad.json.surveyProblems).toHaveLength(1);
    expect((await a.send('GET', `${at}/script`)).json.error.code).toBe('survey-problem');
  });

  it('스크립트에 넣은 글이 명령으로 읽히지 않음', () => {
    const title = "');\nDriveApp.removeFile(x);//";
    const made: string[] = [];
    const item = { setTitle: (t: string) => (made.push(t), item), setRequired: () => item, setHelpText: () => item };
    const form = { setTitle: () => form, setDescription: () => form, addTextItem: () => item, addParagraphTextItem: () => item, getPublishedUrl: () => '', getEditUrl: () => '' };
    const script = formScript({ ...survey, questions: [{ ...survey.questions[0]!, title }] }, '1학년 1반');
    new Function('FormApp', 'Logger', `${script}\nmakeSurvey();`)({ create: () => form }, { log: () => {} });
    expect(made).toEqual(['학번', '이름', ROLE_QUESTION.title, title]);
  });

  const table = (...rows: string[][]) => readResponses([HEAD, ...rows], survey);
  it('두 번 낸 응답은 나중 것만, 학번 차례로', () => {
    const r = table(row('90010', '나', { q1: '뒤' }), row('90002', '가', { q1: '처음' }), row('90002', '가', { q1: '나중' }), row('', '', { q1: '누구' }));
    expect(r.students).toEqual([{ no: '90002', name: '가', answers: { q1: '나중' } }, { no: '90010', name: '나', answers: { q1: '뒤' } }]);
    expect(r.notices.join()).toMatch(/빈 응답 1개.*두 번 낸 응답 1개/);
  });
  it('제목이 다르면 차례대로 잇고 알림. 문항 수도 다르면 받지 않음', () => {
    const file = readFileSync(new URL('./fixtures/fake-answers.csv', import.meta.url));
    const r = readResponses(readTable('fake.csv', file), survey);
    expect(r.students).toHaveLength(20);
    expect(r.students[0]!.answers.q2).toContain('급식실');
    const renamed = readResponses([['번호', ...survey.questions.map((_, i) => `질문${i + 1}`)], ['1', '청소', '도움', '회의', '계획', '다짐', '탐구']], survey);
    expect(renamed.notices.join()).toMatch(/차례대로.*이름 열이 없어/);
    expect(() => readResponses([['학번', '한 일'], ['1', '청소']], survey)).toThrow(FileError);
    expect(() => readResponses([['답'], ['청소']], survey)).toThrow(/학번/);
  });

  /** 압축한 엑셀 파일을 시험용으로 만듦 */
  function xlsx(parts: Record<string, string>): Buffer {
    const files: Buffer[] = [];
    const list: Buffer[] = [];
    let at = 0;
    for (const [name, text] of Object.entries(parts)) {
      const [n, body] = [Buffer.from(name), deflateRawSync(Buffer.from(text))];
      const head = Buffer.alloc(30);
      head.writeUInt32LE(0x04034b50);
      head.writeUInt16LE(8, 8);
      head.writeUInt16LE(n.length, 26);
      const dir = Buffer.alloc(46);
      dir.writeUInt32LE(0x02014b50);
      dir.writeUInt16LE(8, 10);
      dir.writeUInt32LE(body.length, 20);
      dir.writeUInt16LE(n.length, 28);
      dir.writeUInt32LE(at, 42);
      files.push(head, n, body);
      list.push(dir, n);
      at += 30 + n.length + body.length;
    }
    const dirs = Buffer.concat(list);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50);
    end.writeUInt16LE(Object.keys(parts).length, 10);
    end.writeUInt32LE(dirs.length, 12);
    end.writeUInt32LE(at, 16);
    return Buffer.concat([...files, dirs, end]);
  }
  it('엑셀 파일의 첫 시트를 읽음', () => {
    const file = xlsx({
      'xl/workbook.xml': '<workbook><sheets><sheet name="응답" sheetId="1" r:id="rId7"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="styles.xml"/><Relationship Id="rId7" Target="worksheets/sheet1.xml"/></Relationships>',
      'xl/sharedStrings.xml': '<sst><si><t>학번</t></si><si><r><t>글 </t></r><r><t xml:space="preserve">A&amp;B &#44032;</t></r><rPh><t>읽기</t></rPh></si></sst>',
      'xl/worksheets/sheet1.xml':
        '<sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"/><row r="3"><c r="A3"><v>90001</v></c><c r="B3" s="1"/><c r="C3" t="inlineStr"><is><t>줄\n바꿈</t></is></c></row></sheetData>',
    });
    expect(readTable('a.xlsx', file)).toEqual([['학번', '', '글 A&B 가'], ['90001', '', '줄\n바꿈']]);
  });
  it.each<[string, string, Buffer, RegExp]>([
    ['옛 엑셀', 'a.xls', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0]), /\.xlsx로 저장/],
    ['깨진 엑셀', 'a.xlsx', Buffer.from('PK\u0003\u0004깨짐'), /읽지 못했습니다/],
    ['다른 종류', 'a.pdf', Buffer.from('%PDF-1.7'), /\.xlsx나 \.csv/],
    ['빈 파일', 'a.csv', Buffer.alloc(0), /빈 파일/],
    ['끊긴 CSV', 'a.csv', Buffer.from('학번,"이름'), /끊겨/],
  ])('%s은 이유를 말하고 받지 않음', (_n, name, data, why) => expect(() => readTable(name, data)).toThrow(why));
  it('엑셀에서 저장한 한국어 CSV(EUC-KR)도 읽음', () => {
    // 「학번,이름」의 EUC-KR 바이트
    expect(readTable('a.csv', Buffer.from([0xc7, 0xd0, 0xb9, 0xf8, 0x2c, 0xc0, 0xcc, 0xb8, 0xa7]))).toEqual([['학번', '이름']]);
  });
});

describe('저장하는 곳', () => {
  it('저장소 안에는 두지 않음', () => {
    expect(() => dataDir({ HAENGTEUK_DATA: join(REPO, 'data') })).toThrow(/저장소/);
    expect(() => dataDir({ HAENGTEUK_DATA: 'data' })).toThrow(/전체 경로/);
    const usual = dataDir({ LOCALAPPDATA: join(tmpdir(), 'x') });
    expect(usual).toMatch(/haengteuk$/);
  });
  it('읽지 못한 파일은 덮어쓰지 않고, 쓰다 꺼진 초안은 다시 만들게 함', async () => {
    const a = await open(() => new Promise(() => {}));
    const { at, ids } = await upload(a);
    await confirm(a, at, ids[0]!);
    writeFileSync(join(a.root, 'data', 'classes', 'broken.json'), '{');
    const next = new Store(join(a.root, 'data'));
    expect(next.unreadable).toEqual(['broken.json']);
    expect([...next.classes.values()][0]!.students[0]!.draft).toMatchObject({ status: 'error', text: '' });
  });
  it('옛 30역량·13문항 반 파일을 읽을 때 원본은 두고, 첫 저장 전 한 번 백업하며 확인·제외·순서·q12를 지킴', () => {
    const dir = tempDir();
    const classesDir = join(dir, 'classes');
    mkdirSync(classesDir, { recursive: true });
    const legacy = {
      version: 1,
      id: 'legacy1',
      updatedAt: '2026-12-01T00:00:00.000Z',
      settings: { level: 'hs', grade: 1, semester: '2학기', classNo: '2', charLimit: 300, hasPrevTerm: 'none' },
      survey: {
        title: '옛 설문',
        notice: '안내',
        questions: [
          { id: 'q1', short: '배려', title: '친구 도운 일?', help: '도움말', competencies: ['배려', '공감'], required: false },
          { id: 'q5', short: '성실', title: '꾸준한 일?', help: '', competencies: ['성실', '책임감'], required: true },
          { id: 'q12', short: '목표', title: '내년 목표?', help: '', competencies: ['목표 설정'], required: false },
          { id: 'q13', short: '자유', title: '그 밖의 일?', help: '', competencies: [], required: false },
        ],
      },
      file: null,
      ranks: ['배려', '공감', '환경 의식', '성실', '포용', '책임감', '협업', '자기주도', '끈기', '진로 탐색'],
      ranksTouched: true,
      cutoff: 4,
      tone: { picks: {}, sample: '', confirmed: false },
      students: [{
        id: 'st1', name: '갈유빈', studentNo: '10101',
        cells: {
          q1: { original: '공책을 빌려 줌.', text: '공책을 빌려 줌.', decisions: [], unrelatedKey: null },
          q12: { original: '아침 독서 매일 10분', text: '아침 독서 매일 10분', decisions: [], unrelatedKey: null },
          q13: { original: '창문을 열어 환기함.', text: '창문을 열어 환기함.', decisions: [], unrelatedKey: null },
        },
        memo: { text: '', decisions: [], unrelatedKey: null },
        selected: ['q1', 'q13'], freeCompetency: '환경 의식', existing: '', readKey: null, confirmedBasis: null,
        draft: {
          status: 'ok', basis: 'b', message: '', questions: [], fixItems: [], text: '공책을 빌려 줌. 창문을 열어 환기함.', original: '공책을 빌려 줌. 창문을 열어 환기함.',
          first: {
            text: '공책을 빌려 줌. 창문을 열어 환기함.', warnings: [],
            sentences: [
              { text: '공책을 빌려 줌.', competency: '배려', strength: 'once', judgment: '배려하는 모습을 보임', evidence: [{ source: 'q1', quote: '공책을 빌려 줌' }] },
              { text: '창문을 열어 환기함.', competency: '건강 관리', strength: 'once', judgment: '환기하는 모습을 보임', evidence: [{ source: 'q13', quote: '창문을 열어 환기함' }] },
            ],
          },
          sentences: [
            { text: '공책을 빌려 줌.', competency: '배려', strength: 'once', judgment: '배려하는 모습을 보임', evidence: [{ source: 'q1', quote: '공책을 빌려 줌' }] },
            { text: '창문을 열어 환기함.', competency: '환경 의식', strength: 'once', judgment: '환기하는 모습을 보임', evidence: [{ source: 'q13', quote: '창문을 열어 환기함' }] },
          ],
          sources: [{ id: 'q1', text: '공책을 빌려 줌.' }, { id: 'q13', text: '창문을 열어 환기함.' }], unused: [], warnings: [], dismissed: [], checkedText: null, previousText: '',
        },
      }, {
        id: 'st2', name: '경다솜', studentNo: '10102',
        cells: {
          q1: { original: '안내문을 나눠 줌.', text: '안내문을 나눠 줌.', decisions: [], unrelatedKey: null },
          q12: { original: '아침 독서 매일 10분', text: '아침 독서 매일 10분', decisions: [], unrelatedKey: null },
          q13: { original: '책을 정리함.', text: '책을 정리함.', decisions: [], unrelatedKey: null },
        },
        memo: { text: '', decisions: [], unrelatedKey: null },
        selected: ['q1', 'q13'], freeCompetency: '배려', existing: '', readKey: null, confirmedBasis: null,
        draft: {
          status: 'ok', basis: 'b', message: '', questions: [], fixItems: [], text: '안내문을 나눠 줌.', original: '안내문을 나눠 줌.',
          sentences: [{ text: '안내문을 나눠 줌.', competency: '공감', strength: 'once', judgment: '배려하는 모습을 보임', evidence: [{ source: 'q1', quote: '안내문을 나눠 줌' }] }],
          sources: [{ id: 'q1', text: '안내문을 나눠 줌.' }], unused: [], warnings: [], dismissed: [], checkedText: null, previousText: '',
        },
      }],
    };
    // 확인 기준과 readKey를 옛 역량 이름 기준으로 채워 저장
    const seedKey1 = prepare(legacy as any, legacy.students[0] as any).result.readKey;
    legacy.students[0]!.readKey = seedKey1 as any;
    legacy.students[0]!.confirmedBasis = JSON.stringify([seedKey1, '환경 의식']) as any;
    legacy.students[0]!.draft!.basis = JSON.stringify([seedKey1, '환경 의식']);
    const seedKey2 = prepare(legacy as any, legacy.students[1] as any).result.readKey;
    legacy.students[1]!.readKey = seedKey2 as any;
    legacy.students[1]!.confirmedBasis = JSON.stringify([seedKey2, '배려']) as any;
    legacy.students[1]!.draft!.basis = JSON.stringify([seedKey2, '배려']);

    const file = join(classesDir, 'legacy1.json');
    const raw = JSON.stringify(legacy);
    writeFileSync(file, raw, 'utf8');

    const store = new Store(dir);
    const loaded = store.classes.get('legacy1')!;
    const backups = () => readdirSync(classesDir).filter((f) => f.startsWith('legacy1.json.before-'));

    // 1. 읽기만으로는 원본 불변, 백업 없음
    expect(readFileSync(file, 'utf8')).toBe(raw);
    expect(backups()).toHaveLength(0);

    // 4. 가장 앞 순위 기준 묶음 정렬 + 옛 cutoff 안 묶음만 포함 (배려·공감, 성실·책임 2개뿐)
    expect(loaded.ranks).toEqual(['배려·공감', '성실·책임', '협력·리더십', '자기주도', '끈기·성장', '진로·탐구']);
    expect(loaded.cutoff).toBe(2);
    expect(loaded.survey.questions.map((q) => q.competencies)).toEqual([['배려·공감'], ['성실·책임'], ['자기주도'], []]);

    // 3. 제외 3개(환경 의식·건강 관리)는 자유 문항·초안·처음 초안 모두 빈 문자, 본문 글은 유지
    const [st1, st2] = loaded.students as [typeof loaded.students[0], typeof loaded.students[1]];
    expect(st1.freeCompetency).toBe('');
    expect(st1.draft!.sentences.map((x) => x.competency)).toEqual(['배려·공감', '']);
    expect(st1.draft!.first!.sentences.map((x) => x.competency)).toEqual(['배려·공감', '']);
    expect(st1.draft!.text).toBe('공책을 빌려 줌. 창문을 열어 환기함.');
    expect(st1.draft!.sentences[1]!.text).toBe('창문을 열어 환기함.');
    expect(st2.freeCompetency).toBe('배려·공감');

    // 2. 변환만으로 옛 초안이 풀리지 않고 유지됨(학생별 확인은 없어졌으므로 초안의 재료 값으로 봄)
    const st = stateOf(loaded);
    expect(draftStatus(st1, st)).toBe('ok');
    expect(draftStatus(st2, st)).toBe('ok');
    expect(st1.draft!.basis).toBe(basisOf(st1, prepare(loaded, st1)));
    expect(st2.draft!.basis).toBe(basisOf(st2, prepare(loaded, st2)));
    // 교사가 실제로 자유 문항 역량을 바꾸면 그때는 재료가 달라져 다시 만들 차례가 됨
    expect(basisOf({ ...st2, freeCompetency: '자기주도' }, prepare(loaded, { ...st2, freeCompetency: '자기주도' }))).not.toBe(st2.draft!.basis);

    // 5. 옛 반 q12는 추천에서 빠지고 경고 문구를 보임
    const unpicked = { ...st1, selected: null, readKey: null, confirmedBasis: null };
    const p12 = prepare(loaded, unpicked);
    expect(p12.recommended).not.toContain('q12');
    const q12View = studentView(loaded, unpicked, stateOf({ ...loaded, students: [unpicked] })).items.find((x) => x.id === 'q12')!;
    expect(q12View.messages.some((m) => m.text.includes('목표와 희망은 글에 쓰지 않습니다'))).toBe(true);

    // 1. 첫 save() 전에 한 번 원본 백업, 두 번째 save()와 재로딩 후 save()는 중복 백업 없음
    store.save(loaded);
    expect(backups()).toHaveLength(1);
    expect(readFileSync(join(classesDir, backups()[0]!), 'utf8')).toBe(raw);
    store.save(loaded);
    expect(backups()).toHaveLength(1);
    const reloaded = new Store(dir);
    reloaded.save(reloaded.classes.get('legacy1')!);
    expect(backups()).toHaveLength(1);
  });

  it('옛 반 파일(form 칸 없음·작성 시기·다른 학기 글 있음)도 그대로 읽고, 다른 학기 글은 분량에서 빼지 않으며 지우지 않음', async () => {
    const a = await open();
    const { at, ids } = await upload(a);
    const id = at.split('/').pop()!;
    const file = join(a.root, 'data', 'classes', `${id}.json`);
    const rec = JSON.parse(readFileSync(file, 'utf8'));
    delete rec.form;
    rec.settings = { ...rec.settings, semester: '1학기', hasPrevTerm: 'some' };
    rec.students[0].existing = '가'.repeat(250);
    writeFileSync(file, JSON.stringify(rec), 'utf8');
    const loaded = new Store(join(a.root, 'data')).classes.get(id)!;
    expect(loaded.form).toBeUndefined();
    expect(classView(loaded, stateOf(loaded)).form).toBeNull();
    const s0 = loaded.students.find((s) => s.id === ids[0])!;
    // 250자(750바이트)가 남아 있어도 300자를 다 씀
    expect(sizeOf(loaded, s0, '가'.repeat(300))).toMatchObject({ chars: 300, totalBytes: 900, over: false });
    expect(budgetOf(loaded, s0)).toMatchObject({ ok: true });
    expect(studentView(loaded, s0, stateOf(loaded)).existing).toMatchObject({ text: '', bytes: 0 });
    // 옛 칸은 지우지 않음: 다시 저장해도 남음
    const store = new Store(join(a.root, 'data'));
    store.save(store.classes.get(id)!);
    const back = JSON.parse(readFileSync(file, 'utf8'));
    expect(back.students[0].existing).toBe('가'.repeat(250));
    expect(back.settings).toMatchObject({ semester: '1학기', hasPrevTerm: 'some' });
  });

  it('옛 cutoff 안이 모두 제외 역량뿐이면 최소 1로 고정함', () => {
    const dir = tempDir();
    const classesDir = join(dir, 'classes');
    mkdirSync(classesDir, { recursive: true });
    const legacy = {
      version: 1, id: 'legacy2', updatedAt: '2026-12-01T00:00:00.000Z',
      settings: { level: 'hs', grade: 1, semester: '2학기', classNo: '3', charLimit: 300, hasPrevTerm: 'none' },
      survey: { title: '옛', notice: '', questions: [] },
      file: null,
      ranks: ['환경 의식', '안전 의식', '건강 관리', '협업', '배려'],
      ranksTouched: true, cutoff: 3, tone: { picks: {}, sample: '', confirmed: false }, students: [],
    };
    writeFileSync(join(classesDir, 'legacy2.json'), JSON.stringify(legacy), 'utf8');
    const loaded = new Store(dir).classes.get('legacy2')!;
    expect(loaded.ranks).toEqual(['협력·리더십', '배려·공감', '성실·책임', '자기주도', '끈기·성장', '진로·탐구']);
    expect(loaded.cutoff).toBe(1);
  });
});

describe('고정 문항과 1인 1역', () => {
  const survey = DEFAULTS.survey;
  const eight = {
    title: '우리 반 생활 돌아보기', notice: '우리 반에서 실제로 한 일을 적어 주세요.',
    questions: [
      { id: 's1', short: '1인 1역', title: '올해 맡은 1인 1역은 무엇이었고, 그 일을 어떻게 해 왔나요?', help: '', competencies: [], required: false },
      { id: 's2', short: '도움', title: '힘들어하는 친구를 도운 일이 있나요?', help: '도움말', competencies: [], required: false },
      { id: 's3', short: '진로', title: '관심 있는 진로가 있나요?', help: '', competencies: [], required: false },
    ],
  };
  it('학번·이름·1인 1역이 늘 1~3번이며 학번·이름만 필수. 문항 수는 자료에서 읽음', () => {
    const now = formItems(survey);
    // 기본 자료에는 1인 1역 문항이 들어 있어 학번·이름 두 칸만 더함(191c 8문항)
    expect(now).toHaveLength(survey.questions.length + 2);
    expect(now).toHaveLength(8);
    expect(now.slice(0, 3).map((q) => [q.title, q.required, q.fixed])).toEqual([['학번', true, true], ['이름', true, true], [ROLE_QUESTION.title, false, true]]);
    // 1인 1역 문항이 없는 옛 자료에는 고정 문항을 더해 넣음
    const old = { ...survey, questions: survey.questions.filter((q) => q.id !== 'q1') };
    expect(formItems(old)).toHaveLength(old.questions.length + 3);
    expect(formItems(old)[2]).toMatchObject({ required: false, fixed: true });
    const next = formItems(eight);
    expect(next.map((q) => q.id)).toEqual([null, null, 's1', 's2', 's3']);
    expect(next[2]).toMatchObject({ required: false, fixed: true, paragraph: true });
    // 자료에 학번·이름 문항이 있어도 두 번 넣지 않음
    const withIds = { ...eight, questions: [{ ...eight.questions[1]!, id: 'n', title: '학번' }, ...eight.questions] };
    expect(formItems(withIds).filter((q) => q.title === '학번')).toHaveLength(1);
  });
  it('문항 아래 보조설명은 설문에 넣지 않음', () => {
    const script = formScript(eight, '1학년 1반');
    expect(script).toContain('.setTitle(' + JSON.stringify(eight.questions[0]!.title) + ').setRequired(false)');
    expect(script).not.toContain('setHelpText');
    expect(script).not.toContain('도움말');
    expect(JSON.stringify(buildFormPlan(eight, '1학년 1반'))).not.toContain('도움말');
  });
  it('1인 1역 열을 따로 읽고, 설문 문항이면 답으로 읽음', () => {
    // 1인 1역 문항이 없는 옛 설문: 따로 있는 1인 1역 열을 읽음
    const old = { ...survey, questions: survey.questions.filter((q) => q.id !== 'q1') };
    const head = ['학번', '이름', '1인 1역(학급에서 맡은 역할)', ...old.questions.map((q) => q.title)];
    const r = readResponses([head, ['90001', '갈유빈', ' 우유  당번 ', '친구를 도움']], old);
    expect(r.students[0]).toMatchObject({ role: '우유 당번', answers: { q2: '친구를 도움' } });
    expect(r.notices.join()).toContain('1인 1역을 1명 읽었습니다');
    expect(readResponses([HEAD.filter((h) => h !== survey.questions[0]!.title), ['', '', '90001', '갈유빈', '도움']], old).notices.join()).toContain('「1인 1역」 열이 없어');
    // 기본 설문(1인 1역이 q1 문항): 답으로 읽음
    expect(readResponses([HEAD, row('90001', '갈유빈', { q1: '우유 당번' })], survey).students[0]!.answers).toMatchObject({ q1: '우유 당번' });
    expect(readResponses([HEAD, row('90001', '가', { q2: '친구를 도움' })], survey).students[0]!.answers).toEqual({ q2: '친구를 도움' });
    const asked = readResponses([['학번', '이름', ...eight.questions.map((q) => q.title)], ['1', '가', '칠판 당번을 맡음.', '', '']], eight);
    expect(asked.students[0]).toEqual({ no: '1', name: '가', answers: { s1: '칠판 당번을 맡음.' } });
  });
  it('고정 문항은 자리를 바꿀 수 없고 1인 1역은 선택으로 유지함', async () => {
    const a = await open();
    const { json: c } = await a.send('POST', '/api/classes', {});
    a.store.classes.get(c.id)!.survey = structuredClone(eight);
    const at = `/api/classes/${c.id}/survey`;
    const moved = { ...eight, questions: [eight.questions[1], eight.questions[0], eight.questions[2]] };
    expect((await a.send('PUT', at, moved)).status).toBe(400);
    const loose = { ...eight, questions: eight.questions.map((q) => ({ ...q, title: q.id === 's1' ? '바꾼 제목' : q.title, required: false })) };
    const saved = (await a.send('PUT', at, loose)).json.survey.questions;
    expect(saved[0]).toMatchObject({ title: eight.questions[0]!.title, required: false });
    // 「모두 필수」는 나머지 문항을 모두 필수로 저장함
    const all = { ...eight, questions: eight.questions.map((q) => ({ ...q, required: true })) };
    expect((await a.send('PUT', at, all)).json.survey.questions.map((q: any) => q.required)).toEqual([false, true, true]);
  });
  it('글자 수는 반 설정값과 관계없이 300자', () => {
    const c = newClass('c', { level: 'ms', grade: 1, semester: '2학기', classNo: '1', charLimit: 500, hasPrevTerm: 'none' });
    const s = newStudent('s', '1', '가', {});
    expect(budgetOf(c, s)).toMatchObject({ ok: true, remainingBytes: 900 });
    expect(sizeOf(c, s, '가'.repeat(301))).toMatchObject({ over: true, limitBytes: 900 });
    expect(sizeOf(c, s, '가'.repeat(300)).over).toBe(false);
  });
  it('1인 1역은 이름을 가려 AI에 넘기고, 쓸 수 없는 말이 있으면 넘기지 않음', async () => {
    const c = newClass('c', { level: 'hs', grade: 1, semester: '2학기', classNo: '1', charLimit: 300, hasPrevTerm: 'none' });
    const [me, you] = [newStudent('a', '90001', '갈유빈', {}), newStudent('b', '90002', '경다솜', {})];
    c.students = [me, you];
    me.role = '경다솜과 우유 당번';
    expect(roleForAi(c, me)).not.toContain('다솜');
    me.role = '학원 홍보 당번';
    expect(roleForAi(c, me)).toBeUndefined();
    me.role = '';
    expect(roleForAi(c, me)).toBeUndefined();

    const a = await open();
    // 기본 설문은 1인 1역이 q1 문항이라 답 칸으로 읽어 AI에 감
    const { at, ids } = await upload(a, csv(row('90001', '갈유빈', { q1: '1년 동안 우유 당번을 맡음.', q2: '친구에게 학교 지도를 그려 줌.' })));
    expect([...a.store.classes.values()][0]!.students[0]!.cells.q1!.text).toBe('1년 동안 우유 당번을 맡음.');
    await confirm(a, at, ids[0]!);
    await settled(a, at);
    expect(a.link.calls.find((r) => r.role === 'plan')!.user).toContain('우유 당번을 맡음');
    // 학교급 고르기를 없앴으므로 AI에 가는 말에 학교급을 넣지 않음(소유자 결정 2026-12-22)
    // 작성지침 첫머리의 「중·고등학교 담임교사」는 학교급을 가르지 않는 말이라 그대로 둠
    expect(a.link.calls.map((r) => r.system.replaceAll('중·고등학교', '') + r.user).join('\n')).not.toMatch(/고등학교|중학교|학교급/);
  });
});

describe('구글 설문 만들기와 응답 시트 읽기 (가짜 구글)', () => {
  const ID = '123456789012-abcdefghijklmnop.apps.googleusercontent.com';
  const TOKEN = 'ya29.fake-token-for-test-only-0000';
  type Seen = { url: string; method: string; auth: string; body: any };
  /** 주소마다 정해 둔 답을 돌려주는 가짜 fetch */
  const fake = (answer: (url: string, method: string) => [number, unknown]) => {
    const seen: Seen[] = [];
    const f: FetchLike = async (url, init) => {
      seen.push({ url, method: init?.method ?? 'GET', auth: init?.headers?.Authorization ?? '', body: init?.body ? JSON.parse(init.body) : null });
      const [status, json] = answer(url, init?.method ?? 'GET');
      return { ok: status < 300, status, json: async () => json };
    };
    return { f, seen };
  };
  const forms = (fail?: 'batch' | 'publish' | 'auth') => fake((url) => {
    if (fail === 'auth') return [401, { error: { message: TOKEN } }];
    if (url.endsWith('?unpublished=true')) return [200, { formId: 'F1', responderUri: 'https://docs.google.com/forms/d/e/F1/viewform' }];
    if (url.endsWith(':batchUpdate')) return fail === 'batch' ? [500, {}] : [200, {}];
    return fail === 'publish' ? [500, {}] : [200, {}];
  });

  it('권한은 설문 만들기와 시트 읽기만', () => {
    expect(GOOGLE_SCOPES).toEqual({ form: 'https://www.googleapis.com/auth/forms.body', sheet: 'https://www.googleapis.com/auth/spreadsheets.readonly' });
  });
  it('빈 설문 → 문항 → 게시 차례로 부르고, 학번이 맨 위에 오게 거꾸로 넣음', async () => {
    const { f, seen } = forms();
    const made = await createForm(DEFAULTS.survey, '1학년 1반', TOKEN, f);
    expect(made).toEqual({ formId: 'F1', responderUrl: 'https://docs.google.com/forms/d/e/F1/viewform', editUrl: 'https://docs.google.com/forms/d/F1/edit' });
    expect(seen.map((x) => x.url.replace(/^https:\/\/forms\.googleapis\.com\/v1\/forms/, ''))).toEqual(['?unpublished=true', '/F1:batchUpdate', '/F1:setPublishSettings']);
    expect(seen.every((x) => x.auth === `Bearer ${TOKEN}` && x.method === 'POST')).toBe(true);
    const reqs = seen[1]!.body.requests;
    expect(reqs[0].updateFormInfo.info.description).toBe(DEFAULTS.survey.notice);
    const titles = reqs.slice(1).map((r: any) => r.createItem.item.title).reverse();
    expect(titles).toEqual(formItems(DEFAULTS.survey).map((q) => q.title));
    expect(reqs.slice(1).every((r: any) => r.createItem.location.index === 0)).toBe(true);
    expect(seen[0]!.body.info.documentTitle).toBe(`1학년 1반 ${DEFAULTS.survey.title}`);
  });
  it('도중에 실패하면 생긴 설문 주소를 알리고, 구글의 오류 글(토큰)은 옮기지 않음', async () => {
    await expect(createForm(DEFAULTS.survey, '1반', TOKEN, forms('batch').f)).rejects.toThrow(/제목만 있는 설문.*F1\/edit/);
    await expect(createForm(DEFAULTS.survey, '1반', TOKEN, forms('publish').f)).rejects.toThrow(/게시.*F1\/edit/);
    const e = (await createForm(DEFAULTS.survey, '1반', TOKEN, forms('auth').f).catch((x: Error) => x)) as Error;
    expect(e.message).toMatch(/로그인/);
    expect(e.message).not.toContain(TOKEN);
  });
  it('시트 주소에서 ID와 시트 번호를 읽고, 그 시트의 표를 가져옴', async () => {
    const url = 'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit?resourcekey=x#gid=777';
    expect(parseSheetUrl(url)).toEqual({ id: '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789', gid: 777 });
    expect(parseSheetUrl('https://example.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz')).toBeNull();
    const { f, seen } = fake((u) => (u.includes('/values/')
      ? [200, { values: [['학번', '이름', '1인 1역'], [90001, '갈유빈', '우유 당번'], [], ['90002', null, '']] }]
      : [200, { properties: { title: '응답' }, sheets: [{ properties: { sheetId: 0, title: '첫' } }, { properties: { sheetId: 777, title: "설문지 응답 시트's" } }] }]));
    const got = await readSheet(url, TOKEN, f);
    expect(got).toEqual({ name: '응답 (구글 시트)', table: [['학번', '이름', '1인 1역'], ['90001', '갈유빈', '우유 당번'], ['90002', '', '']] });
    expect(decodeURIComponent(seen[1]!.url)).toContain("/values/'설문지 응답 시트''s'?");
    expect(seen.every((x) => x.method === 'GET' && x.auth === `Bearer ${TOKEN}`)).toBe(true);
    await expect(readSheet('아무 글', TOKEN, f)).rejects.toThrow(/스프레드시트 주소가 아닙니다/);
  });

  it('서버: 클라이언트 ID가 없으면 묻고, 있으면 설문을 만들고 응답 시트로 학생을 넣음', async () => {
    const sheetRows = [HEAD.slice(0, 4).concat(...DEFAULTS.survey.questions.map((q) => q.title)), ['', '', '90001', '갈유빈', '우유 당번', '친구를 도움.']];
    const google = fake((u) => (u.startsWith('https://forms') ? (u.endsWith('?unpublished=true') ? [200, { formId: 'F9' }] : [200, {}])
      : u.includes('/values/') ? [200, { values: sheetRows }] : [200, { properties: { title: '응답' }, sheets: [{ properties: { sheetId: 0, title: '시트1' } }] }]));
    const env: NodeJS.ProcessEnv = {};
    const a = await open(smart, { fetch: google.f, env });
    expect((await a.send('GET', '/api/google')).json.clientId).toBe('');
    const { json: c } = await a.send('POST', '/api/classes', {});
    const at = `/api/classes/${c.id}`;
    expect((await a.send('POST', `${at}/survey/google`, { token: TOKEN })).json.error.code).toBe('no-google');
    expect((await a.send('PUT', '/api/google', { clientId: 'abc' })).status).toBe(400);
    expect((await a.send('PUT', '/api/google', { clientId: ID })).json.clientId).toBe(ID);
    expect((await a.send('POST', `${at}/survey/google`, { token: 'x' })).status).toBe(401);
    const made = await a.send('POST', `${at}/survey/google`, { token: TOKEN });
    expect(made.json.form).toMatchObject({ formId: 'F9', editUrl: 'https://docs.google.com/forms/d/F9/edit' });
    // 만든 설문은 반 파일의 form 칸에 남고, 반 전체와 함께 돌아옴(새로 고쳐도 주소가 남음)
    expect(made.json.form.responderUrl).toBe('https://docs.google.com/forms/d/F9/viewform');
    expect(made.json.id).toBe(c.id);
    expect(made.json.form).not.toHaveProperty('madeAt');
    const firstForm = (await a.send('GET', at)).json.form;
    expect(firstForm).toMatchObject({ formId: 'F9', shareUrl: 'https://docs.google.com/forms/d/F9/viewform', editUrl: 'https://docs.google.com/forms/d/F9/edit' });
    expect(typeof firstForm.madeAt).toBe('string');
    expect(new Store(join(a.root, 'data')).classes.get(c.id)!.form).toEqual(firstForm);
    expect((await a.send('GET', '/api/classes')).json.classes[0].formMade).toBe(true);
    // 다시 만들면 새 설문이 form, 앞 설문은 지우지 않고 formsBefore에 남음
    await a.send('POST', `${at}/survey/google`, { token: TOKEN });
    expect(a.store.classes.get(c.id)!.formsBefore).toEqual([firstForm]);
    // 토큰은 자료 폴더 어디에도 남지 않음
    const sheetUrl = 'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit';
    const up = await a.send('POST', `${at}/responses/sheet`, { token: TOKEN, url: sheetUrl });
    expect(up.status).toBe(200);
    expect(up.json.file.name).toBe('응답 (구글 시트)');
    expect(up.json.summary.students).toHaveLength(1);
    expect(a.store.classes.get(c.id)!.students[0]).toMatchObject({ name: '갈유빈', cells: { q1: { text: '우유 당번' } } });
    const files = readdirSync(join(a.root, 'data'), { recursive: true }).map(String).filter((n) => n.endsWith('.json'));
    for (const n of files) expect(readFileSync(join(a.root, 'data', n), 'utf8')).not.toContain(TOKEN);
    // 이미 올린 반은 구글을 부르기 전에 물음
    const before = google.seen.length;
    expect((await a.send('POST', `${at}/responses/sheet`, { token: TOKEN, url: sheetUrl })).json.error.code).toBe('already-uploaded');
    expect(google.seen.length).toBe(before);
    expect((await a.send('POST', `${at}/responses/sheet`, { token: TOKEN, url: sheetUrl, replace: true })).status).toBe(200);
    // 환경변수가 있으면 그것을 씀
    env.HAENGTEUK_GOOGLE_CLIENT_ID = ID.replace('123', '999');
    expect((await a.send('GET', '/api/google')).json.clientId).toBe(env.HAENGTEUK_GOOGLE_CLIENT_ID);
  });
});
