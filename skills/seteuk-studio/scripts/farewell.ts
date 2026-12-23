/**
 * 「끄기」 전에 열린 화면에 저장을 한 번 시키기.
 * - 화면(src/app/quitSave.ts)은 GET /api/bye를 걸어 두고 기다린다. 서버는 끌 때만 {"save":true}로 답한다.
 * - 화면은 고친 것이 있으면 저장한 뒤 POST /api/bye로 알린다.
 * - 서버는 상한까지만 기다린다. 답이 없어도 끄기는 이어 간다(app.ts).
 * 같은 화면에서 온 요청만 받는다(주소 이름은 serve.ts가 먼저 확인함).
 */
import type { IncomingMessage, ServerResponse } from 'node:http';

/** 걸어 둔 요청을 이만큼 지나면 빈 답으로 풀어 화면이 다시 걸게 함(연결이 오래 묶여 끊기지 않게) */
const HOLD_MS = 60_000;

const HEADERS = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-type': 'application/json' };

function reply(res: ServerResponse, status: number, body: string): void {
  if (res.writableEnded) return;
  res.writeHead(status, { ...HEADERS, 'content-length': Buffer.byteLength(body) });
  res.end(body);
}

/** 같은 화면에서 온 요청인지: Origin이 있으면 이 주소와 같아야 하고, 없으면 브라우저가 알려 준 출처가 같아야 함 */
function sameOrigin(req: IncomingMessage): boolean {
  const own = `http://${req.headers.host ?? ''}`;
  const { origin } = req.headers;
  if (origin !== undefined) return origin === own;
  const site = req.headers['sec-fetch-site'];
  return req.method === 'GET' && (site === undefined || site === 'same-origin');
}

export interface Farewell {
  /** /api/bye를 맡았으면 true */
  handle(req: IncomingMessage, res: ServerResponse, path: string): boolean;
  /** 기다리는 화면에 저장을 시키고, 모두 답하거나 상한이 지나면 끝남. asked: 요청한 화면 수, saved: 답한 수 */
  askSave(limitMs: number): Promise<{ asked: number; saved: number }>;
}

export function createFarewell(holdMs = HOLD_MS, quit?: () => void): Farewell {
  const waiting = new Set<ServerResponse>();
  let asking: { asked: number; saved: number; done: () => void } | null = null;

  return {
    handle(req, res, path) {
      if (path === '/api/quit') {
        if (!sameOrigin(req)) { reply(res, 403, '{}'); return true; }
        if (req.method !== 'POST') { reply(res, 405, '{}'); return true; }
        if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) { reply(res, 415, '{}'); return true; }
        if (!quit) { reply(res, 503, '{}'); return true; }
        req.resume();
        reply(res, 200, '{"ok":true}');
        setImmediate(quit);
        return true;
      }
      if (path !== '/api/bye') return false;
      if (!sameOrigin(req)) {
        reply(res, 403, '{}');
        return true;
      }
      if (req.method === 'GET') {
        // 끄는 중이면 바로 저장하라고 답함
        if (asking) {
          asking.asked++;
          reply(res, 200, '{"save":true}');
          return true;
        }
        waiting.add(res);
        const timer = setTimeout(() => {
          waiting.delete(res);
          reply(res, 200, '{"save":false}');
        }, holdMs);
        timer.unref?.();
        res.once('close', () => {
          clearTimeout(timer);
          waiting.delete(res);
        });
        return true;
      }
      if (req.method === 'POST') {
        if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) {
          reply(res, 415, '{}');
          return true;
        }
        req.resume();
        reply(res, 200, '{"ok":true}');
        if (asking) {
          asking.saved++;
          if (asking.saved >= asking.asked) asking.done();
        }
        return true;
      }
      reply(res, 405, '{}');
      return true;
    },

    askSave(limitMs) {
      return new Promise((ok) => {
        const state = { asked: 0, saved: 0, done: () => {} };
        let timer: NodeJS.Timeout | undefined;
        const finish = (): void => {
          clearTimeout(timer);
          asking = null;
          ok({ asked: state.asked, saved: state.saved });
        };
        state.done = finish;
        asking = state;
        for (const res of [...waiting]) {
          waiting.delete(res);
          state.asked++;
          reply(res, 200, '{"save":true}');
        }
        if (state.asked === 0) return finish();
        timer = setTimeout(finish, limitMs);
      });
    },
  };
}
