// @vitest-environment node
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LocalBridge, Roster, startServer } from '../../skills/seteuk-studio/scripts/serve';
import { mountHomeroom, type MountOptions } from '../../src/homeroom/mount';
import { newClass } from '../../src/homeroom/server/model';
import { Store } from '../../src/homeroom/server/store';

// 합친 서버: 세특 서버(serve.ts) 하나에 종합의견(/api/hr/...)을 붙였을 때

const undo: (() => void)[] = [];
afterEach(() => {
  while (undo.length) undo.pop()!();
});

const choice: MountOptions['choice'] = {
  status: async () => ({ local: true, chosen: null, list: [] }),
  choose: async () => ({}),
  login: async () => {},
  current: () => null,
};

/** 옛 종합의견 앱이 남긴 반 파일이 있는 자료 폴더 */
function oldData(): { root: string; file: string; before: string } {
  const root = mkdtempSync(join(tmpdir(), 'hr-mount-'));
  undo.push(() => rmSync(root, { recursive: true, force: true }));
  const c = newClass('old00001', { level: 'ms', grade: 2, semester: '2학기', classNo: '3', charLimit: 300, hasPrevTerm: 'none' });
  new Store(root).save(c);
  const file = join(root, 'classes', 'old00001.json');
  return { root, file, before: readFileSync(file, 'utf8') };
}

async function up(root: string, more: Partial<MountOptions> = {}) {
  const hr = mountHomeroom({ choice, env: { HAENGTEUK_DATA: root }, probe: async () => null, ...more });
  const roster = new Roster();
  const bridge = new LocalBridge({ adapter: { name: 'claude', run: async () => '{}' }, roster, rosterWaitMs: 10 });
  const s = await startServer('<!doctype html><title>학생부 작업실</title>', bridge, roster, 0, undefined, undefined, (req, res, path) => hr.handle(req, res, path));
  undo.push(() => {
    hr.close();
    (s.server as Server).close();
    s.server.closeAllConnections();
  });
  return { url: s.url.replace(/\/$/, ''), hr };
}

describe('종합의견을 세특 서버에 붙임', () => {
  it('옛 반 파일을 그대로 읽고, 읽기만 해서는 파일을 바꾸지 않음', async () => {
    const d = oldData();
    const { url } = await up(d.root);
    const r = await fetch(`${url}/api/hr/classes`);
    expect(r.status).toBe(200);
    const { classes } = (await r.json()) as { classes: { id: string }[] };
    expect(classes.map((c) => c.id)).toEqual(['old00001']);
    expect(readFileSync(d.file, 'utf8')).toBe(d.before);
  });

  it('새 반은 같은 자료 폴더에 파일로 생김. AI 상태는 세특과 같은 고르기에서 옴', async () => {
    const d = oldData();
    const { url } = await up(d.root);
    const made = await fetch(`${url}/api/hr/classes`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ grade: 1, classNo: '2' }) });
    expect(made.status).toBe(200);
    const { id } = (await made.json()) as { id: string };
    expect(existsSync(join(d.root, 'classes', `${id}.json`))).toBe(true);
    expect(readFileSync(d.file, 'utf8')).toBe(d.before);
    expect(await (await fetch(`${url}/api/hr/ai`)).json()).toMatchObject({ chosen: null, list: [] });
  });

  it('세특 길은 그대로이고, 앞머리가 다른 길은 종합의견이 맡지 않음', async () => {
    const d = oldData();
    const { url } = await up(d.root);
    expect(await (await fetch(`${url}/`)).text()).toContain('<title>학생부 작업실</title>');
    expect((await fetch(`${url}/api/hrx`)).status).toBe(404);
    expect((await fetch(`${url}/api/hr/nothing`)).status).toBe(404);
  });

  it('다른 사이트에서 보낸 요청은 받지 않음', async () => {
    const d = oldData();
    const { url } = await up(d.root);
    const r = await fetch(`${url}/api/hr/classes`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: '{}' });
    expect(r.status).toBe(403);
  });

  it('옛 종합의견 서버가 같은 자료로 켜져 있으면 받지 않고 자료 폴더도 건드리지 않음', async () => {
    const root = mkdtempSync(join(tmpdir(), 'hr-mount-'));
    undo.push(() => rmSync(root, { recursive: true, force: true }));
    const { url } = await up(root, { probe: async () => 'http://127.0.0.1:4790' });
    const r = await fetch(`${url}/api/hr/classes`);
    expect(r.status).toBe(409);
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe('old-running');
    expect(existsSync(join(root, 'classes'))).toBe(false);
  });

  it('옛 서버가 「이미 켜져 있나」 물으면 답하고, 자리를 적어 둠', async () => {
    const d = oldData();
    const { url } = await up(d.root, { port: 4780 });
    expect(await (await fetch(`${url}/api/app`)).json()).toEqual({ app: 'haengteuk' });
    expect(JSON.parse(readFileSync(join(d.root, 'running.json'), 'utf8'))).toEqual({ port: 4780 });
  });

  it('자료 폴더를 프로그램 폴더 안에 두라고 하면 붙이지 않음', () => {
    const app = mkdtempSync(join(tmpdir(), 'hr-app-'));
    undo.push(() => rmSync(app, { recursive: true, force: true }));
    expect(() => mountHomeroom({ choice, repo: app, env: { HAENGTEUK_DATA: join(app, 'data') } })).toThrow(/저장소/);
  });
});
