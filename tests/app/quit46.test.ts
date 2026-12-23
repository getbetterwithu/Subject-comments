import { describe, it, expect } from 'vitest';
import { createServer } from 'node:http';
import { createFarewell } from '../../skills/seteuk-studio/scripts/farewell';
import { quitApp, CLOSE_NOTICE } from '../../src/app/quitSave';

describe('화면 종료', () => {
  it('종료 위치를 같은 이름으로 안내', () => {
    expect(CLOSE_NOTICE).toContain('오른쪽 위 「설정」 옆 「종료」');
    expect(CLOSE_NOTICE).not.toContain('끄기');
  });
  it('저장한 다음 종료를 요청하고 저장 실패면 요청하지 않음', async () => {
    const order: string[] = [];
    const deps = { isDirty: () => true, saveNow: async () => { order.push('save'); }, fetch: async () => { order.push('quit'); return { ok: true } as Response; } };
    await quitApp(deps);
    expect(order).toEqual(['save', 'quit']);
    order.length = 0;
    await expect(quitApp({ ...deps, saveNow: async () => { throw Error('save'); } })).rejects.toThrow('save');
    expect(order).toEqual([]);
  });
  it('다른 출처 및 출처 없는 POST는 거절하고 같은 출처만 종료', async () => {
    let stopped = 0;
    const f = createFarewell(100, () => { stopped++; });
    const server = createServer((req, res) => { if (!f.handle(req, res, '/api/quit')) res.end(); });
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
    const address = server.address() as { port: number };
    const url = `http://127.0.0.1:${address.port}`;
    try {
      for (const origin of ['https://other.invalid', '']) {
        const res = await fetch(url, { method: 'POST', headers: { ...(origin ? { origin } : {}), 'content-type': 'application/json' }, body: '{}' });
        expect(res.status).toBe(403);
      }
      expect(stopped).toBe(0);
      expect((await fetch(url, { method: 'POST', headers: { origin: url, 'content-type': 'application/json' }, body: '{}' })).status).toBe(200);
      await new Promise(r => setImmediate(r));
      expect(stopped).toBe(1);
    } finally { await new Promise<void>(r => server.close(() => r())); }
  });
});
