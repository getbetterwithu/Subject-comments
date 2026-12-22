import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';

// 이 컴퓨터의 화면에서 온 요청만 받아 알맞은 처리로 넘기고, web/의 파일을 내줌.

/** 화면에 그대로 보일 실패 */
export class Refusal extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}
export const bad = (message: string): Refusal => new Refusal(400, 'bad-request', message);
export const conflict = (code: string, message: string): Refusal => new Refusal(409, code, message);

export type Json = Record<string, unknown>;
export interface Ctx {
  body: Json;
  raw: Buffer;
  query: URLSearchParams;
  params: Record<string, string>;
}
/** 내려받는 파일 */
export class Download {
  constructor(readonly name: string, readonly type: string, readonly data: string) {}
}
/** [방법, 주소, 처리]. 주소의 :이름은 params로 들어감 */
export type Route = [method: string, path: string, handler: (x: Ctx) => unknown];

const MAX_JSON = 1024 * 1024;
const MAX_FILE = 12 * 1024 * 1024;
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};
const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

/** 바깥 사이트가 이 주소로 몰래 보내거나(CSRF), 주소를 속여 들어오는 것(DNS 바꿔치기)을 막음 */
function guard(req: IncomingMessage): void {
  const hosts = [`127.0.0.1:${req.socket.localPort}`, `localhost:${req.socket.localPort}`];
  const { host, origin } = req.headers;
  const site = req.headers['sec-fetch-site'];
  const knownHost = !!host && hosts.includes(host);
  // 다른 곳의 링크를 눌러 화면을 여는 것은 괜찮음
  if (knownHost && req.method === 'GET' && !(req.url ?? '').startsWith('/api/')) return;
  const sameOrigin = origin === undefined || hosts.some((h) => origin === `http://${h}`);
  const sameSite = site === undefined || site === 'same-origin' || (site === 'none' && req.method === 'GET');
  if (!knownHost || !sameOrigin || !sameSite) throw new Refusal(403, 'outside', '이 컴퓨터의 작성기 화면에서만 쓸 수 있습니다.');
}

async function readBody(req: IncomingMessage, max: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > max) throw new Refusal(413, 'too-big', '파일이나 글이 너무 큽니다.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function readObject(raw: Buffer): Json {
  if (!raw.length) return {};
  try {
    const v: unknown = JSON.parse(raw.toString('utf8'));
    if (typeof v === 'object' && v !== null && !Array.isArray(v)) return v as Json;
  } catch {
    // 아래에서 알림
  }
  throw bad('보낸 글을 읽지 못했습니다.');
}

export type Listener = (req: IncomingMessage, res: ServerResponse) => void;

/** refusalOf는 다른 곳에서 난 오류를 화면에 보일 말로 바꿈. 모르는 오류면 null */
export function createHttp(routes: readonly Route[], webDir: string, refusalOf: (e: unknown) => Refusal | null): Server {
  return createServer(createListener(routes, webDir, refusalOf));
}

/** 요청 하나를 받는 함수. 합친 앱은 세특 서버가 /api/hr/... 요청을 /api/...로 바꿔 넘김(src/homeroom/mount.ts) */
export function createListener(routes: readonly Route[], webDir: string, refusalOf: (e: unknown) => Refusal | null): Listener {
  const table = routes.map(([method, path, handler]) => ({ method, parts: path.split('/'), handler }));

  const find = (method: string, path: string) => {
    const parts = path.split('/');
    const same = table.filter((r) => r.parts.length === parts.length && r.parts.every((p, i) => (p[0] === ':' ? !!parts[i] : p === parts[i])));
    const r = same.find((x) => x.method === method);
    if (!r) throw same.length ? new Refusal(405, 'method', '할 수 없는 요청입니다.') : new Refusal(404, 'no-route', '없는 요청입니다.');
    return { handler: r.handler, params: Object.fromEntries(r.parts.flatMap((p, i) => (p[0] === ':' ? [[p.slice(1), parts[i]!]] : []))) as Record<string, string> };
  };

  const sendStatic = async (path: string, res: ServerResponse): Promise<void> => {
    const missing = new Refusal(404, 'no-file', '없는 주소입니다.');
    const file = resolve(join(webDir, path === '/' ? 'index.html' : path));
    const inside = relative(resolve(webDir), file);
    const type = TYPES[extname(file).toLowerCase()];
    if (!type || inside.startsWith('..') || isAbsolute(inside) || /(?:^|[\\/])\.|[:\0]/.test(inside)) throw missing;
    const data = await readFile(file).catch(() => {
      throw missing;
    });
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' }).end(data);
  };

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', CSP);
    guard(req);
    let url: URL;
    let path: string;
    try {
      url = new URL(req.url ?? '/', 'http://127.0.0.1');
      path = decodeURIComponent(url.pathname);
    } catch {
      throw bad('주소가 맞지 않습니다.');
    }
    const method = req.method ?? 'GET';
    if (!path.startsWith('/api/')) {
      if (method !== 'GET') throw new Refusal(405, 'method', '할 수 없는 요청입니다.');
      return sendStatic(path, res);
    }
    const { handler, params } = find(method, path);
    let raw: Buffer = Buffer.alloc(0);
    let body: Json = {};
    if (method !== 'GET') {
      const isFile = path.endsWith('/responses');
      const type = (req.headers['content-type'] ?? '').split(';')[0]!.trim();
      raw = await readBody(req, isFile ? MAX_FILE : MAX_JSON);
      // 바깥 사이트의 폼은 이 종류를 쓸 수 없음. 보내는 글이 없는 단추는 종류를 적지 않아도 됨
      if (type !== (isFile ? 'application/octet-stream' : 'application/json') && (type || raw.length)) throw new Refusal(415, 'type', '보내는 글의 종류가 맞지 않습니다.');
      if (!isFile) body = readObject(raw);
    }
    const out = await handler({ body, raw, query: url.searchParams, params });
    res.setHeader('Cache-Control', 'no-store');
    if (out instanceof Download) {
      const name = encodeURIComponent(out.name).replace(/[()']/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
      res.writeHead(200, { 'Content-Type': out.type, 'Content-Disposition': `attachment; filename="export.csv"; filename*=UTF-8''${name}` }).end(out.data);
    } else res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(out));
  };

  return (req, res) => {
    handle(req, res).catch((e: unknown) => {
      const known = e instanceof Refusal ? e : refusalOf(e);
      const r = known ?? new Refusal(500, 'server', '처리하지 못했습니다. 다시 해 보고, 계속 그러면 프로그램을 껐다가 켜 주세요.');
      // 오류 글에 학생 글이 섞일 수 있어 종류만 남김
      if (!known) console.error(`오류: ${req.method} ${(req.url ?? '').split('?')[0]} (${e instanceof Error ? e.name : typeof e})`);
      if (res.headersSent) return void res.destroy();
      res.writeHead(r.status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...(r.status === 413 ? { Connection: 'close' } : {}) });
      res.end(JSON.stringify({ error: { code: r.code, message: r.message } }));
    });
  };
}
