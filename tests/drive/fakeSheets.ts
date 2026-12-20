// 가짜 Sheets API(메모리 속 스프레드시트). 구글에 접속하지 않음. 토큰은 'tok-1'만 받음
import { expect } from 'vitest';
import { SHEETS_API } from '../../src/drive';
import type { FetchLike } from '../../src/drive';

export function fakeSheets() {
  // humanName: 만들 때 정한 첫 시트 이름(없는 시트 이름으로 읽고 쓰면 구글처럼 400)
  const files = new Map<string, { human: string[][]; log: string[][]; hasLog: boolean; humanName: string }>();
  const calls: { method: string; url: string; auth?: string; body?: string }[] = [];
  let seq = 0;
  const ok = (v: unknown) => ({ ok: true, status: 200, json: async () => v, text: async () => JSON.stringify(v) });
  const fail = (status: number) => ({ ok: false, status, json: async () => ({ error: { code: status } }), text: async () => '' });
  const fetch: FetchLike = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    calls.push({ method, url, auth: init.headers?.Authorization, body: init.body });
    if (init.headers?.Authorization !== 'Bearer tok-1') return fail(401);
    expect(url.startsWith(SHEETS_API)).toBe(true);
    const path = decodeURIComponent(url.slice(SHEETS_API.length).split('?')[0]);
    if (method === 'POST' && path === '') {
      const id = `sheet${++seq}`.padEnd(30, 'x');
      const made = init.body ? (JSON.parse(init.body) as { sheets?: { properties: { title: string } }[] }) : {};
      files.set(id, { human: [], log: [], hasLog: true, humanName: made.sheets?.[0]?.properties.title ?? '세특' });
      return ok({ spreadsheetId: id, spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${id}/edit` });
    }
    const opM = /:(clear|append)$/.exec(path);
    const op = opM?.[1];
    const m = /^\/([^/]+)\/values\/'([^']+)'(?:!(.+))?$/.exec(opM ? path.slice(0, opM.index) : path);
    if (!m) return fail(400);
    const f = files.get(m[1]);
    if (!f) return fail(404);
    const [, , sheet, a1] = m;
    const body = init.body ? (JSON.parse(init.body) as { values?: string[][] }) : {};
    if (sheet === '기록' && !f.hasLog) return fail(400);
    if (sheet === f.humanName && op === 'clear') {
      f.human = [];
      return ok({});
    }
    if (sheet === f.humanName && method === 'PUT') {
      f.human = body.values!;
      return ok({});
    }
    // 시트 이름만 쓴 범위(a1 없음) = 시트 전체
    if (sheet === '기록' && op === 'clear' && a1 === undefined) {
      f.log = [];
      return ok({});
    }
    if (sheet === '기록' && method === 'PUT' && a1 === 'A1') {
      f.log.splice(0, body.values!.length, ...body.values!);
      return ok({});
    }
    if (sheet === '기록' && op === 'append') {
      f.log.push(...body.values!);
      return ok({});
    }
    if (sheet === '기록' && method === 'GET') {
      if (a1 === 'A:A') return ok({ values: f.log.map((r) => [r[0]]) });
      const r = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(a1)!;
      const row = f.log[Number(r[2]) - 1] ?? [];
      const from = r[1] === 'A' ? 0 : 2;
      const toIdx = (s: string) => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      return ok({ values: [row.slice(from, toIdx(r[3]) + 1)] });
    }
    return fail(400);
  };
  return { fetch, files, calls };
}

