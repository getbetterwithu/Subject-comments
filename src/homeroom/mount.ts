/**
 * 종합의견 작성기를 세특 서버(4780) 안에 붙이는 곳. 서버를 따로 켜지 않는다.
 * - 화면은 /api/hr/... 로 부르고, 여기서 앞머리를 /api/... 로 바꿔 종합의견 처리(server/app.ts)에 넘긴다.
 * - 반 파일은 옛 자리(%LOCALAPPDATA%\haengteuk\classes) 그대로 쓴다. 옮기거나 모양을 바꾸지 않는다.
 * - 옛 종합의견 서버(4790 등)가 같은 자료로 켜져 있으면 서로 덮으므로, 그동안은 종합의견 요청을 받지 않는다.
 * - 처음 종합의견 요청이 올 때 자료를 읽는다(세특만 쓰면 자료 폴더를 건드리지 않음).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { createAiLink, type SharedChoice } from './ai/link';
import { createApp, type AppOptions } from './server/app';
import type { DraftQueue } from './server/drafts';
import type { Listener } from './server/http';
import { DRIVE_CONFIG } from '../drive/config';
import { HR_PREFIX } from './paths';
import { dataDir, REPO, Store, WEB_OLD } from './server/store';

export { HR_PREFIX };

/** 옛 종합의견 서버가 「이미 켜져 있나」 물을 때 쓰는 주소. 여기서도 답해 두 서버가 같은 자료를 같이 쓰지 않게 함 */
const OLD_PROBE = '/api/app';

export interface MountOptions {
  /** 세특과 같이 쓰는 AI 고르기 */
  choice: SharedChoice;
  /** 학생 자료를 두면 안 되는 프로그램 폴더. 설치본은 app 폴더 */
  repo?: string;
  env?: NodeJS.ProcessEnv;
  /** 이 서버의 번호(running.json에 적음). 0이면 적지 않음 */
  port?: number;
  log?: (line: string) => void;
  /** 시험용 */
  google?: AppOptions['google'];
  /** 시험용: 옛 서버가 켜져 있는지 묻는 방법 */
  probe?: (lock: string) => Promise<string | null>;
}

export interface HomeroomMount {
  /** 종합의견 요청이면 맡고 true. 아니면 false(세특이 처리) */
  handle(req: IncomingMessage, res: ServerResponse, path: string): boolean;
  /** 쓰던 초안 작업을 멈춤 */
  close(): void;
  /** 진행 중이거나 기다리는 종합의견 초안 작업 수 */
  activeCount(): number;
  /** 학생 자료를 두는 곳 */
  readonly root: string;
}

/** 같은 자료로 이미 켜져 있는 옛 종합의견 서버 주소(hc-26 src/server/main.ts의 runningAt과 같음) */
async function oldServerAt(lock: string): Promise<string | null> {
  try {
    const { port } = JSON.parse(readFileSync(lock, 'utf8')) as { port: unknown };
    if (!Number.isInteger(port)) return null;
    const url = `http://127.0.0.1:${port as number}`;
    const reply = await fetch(`${url}${OLD_PROBE}`, { signal: AbortSignal.timeout(2000) });
    return ((await reply.json()) as { app?: unknown }).app === 'haengteuk' ? url : null;
  } catch {
    return null;
  }
}

function refuse(res: ServerResponse, status: number, code: string, message: string): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify({ error: { code, message } }));
}

export function mountHomeroom(o: MountOptions): HomeroomMount {
  const root = dataDir(o.env, o.repo ?? REPO);
  const lock = join(root, 'running.json');
  const probe = o.probe ?? oldServerAt;
  type Ready = { listener: Listener; queue: DraftQueue };
  let ready: Ready | null = null;
  let opening: Promise<Ready | null> | null = null;

  const open = (): Promise<Ready | null> => {
    if (ready) return Promise.resolve(ready);
    opening ??= (async (): Promise<Ready | null> => {
      const port = o.port ?? 0;
      const other = await probe(lock);
      // 자기 자신(같은 번호)이 적어 둔 것이면 막지 않음
      if (other && !(port && other.endsWith(`:${port}`))) return null;
      const store = new Store(root);
      if (store.unreadable.length) o.log?.(`종합의견: 읽지 못한 반 파일 ${store.unreadable.length}개는 그대로 두었습니다.`);
      if (port) writeFileSync(lock, JSON.stringify({ port }));
      const app = createApp({ store, ai: createAiLink(o.choice), webDir: WEB_OLD, google: { clientId: DRIVE_CONFIG.clientId, ...o.google } });
      ready = { listener: app.listener, queue: app.queue };
      return ready;
    })().finally(() => {
      opening = null;
    });
    return opening;
  };

  return {
    root,
    handle(req, res, path) {
      const old = path === OLD_PROBE;
      if (!old && path !== HR_PREFIX && !path.startsWith(`${HR_PREFIX}/`)) return false;
      if (old && req.method !== 'GET') return false;
      void open().then(
        (r) => {
          if (old) {
            // 옛 서버에는 「이미 켜져 있다」고만 답함. 자료는 보내지 않음
            if (!r) return refuse(res, 404, 'no-route', '');
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
            return void res.end(JSON.stringify({ app: 'haengteuk' }));
          }
          if (!r) return refuse(res, 409, 'old-running', '예전 「행동특성 및 종합의견 작성기」 창이 켜져 있습니다. 같은 자료를 두 곳에서 고치면 서로 덮어쓰므로, 그 창을 닫은 뒤 다시 해 주세요.');
          req.url = `/api${(req.url ?? '').slice(HR_PREFIX.length)}`;
          r.listener(req, res);
        },
        () => refuse(res, 500, 'server', '종합의견 자료를 열지 못했습니다. 프로그램을 껐다가 켜 주세요.'),
      );
      return true;
    },
    close() {
      ready?.queue.close();
    },
    activeCount() {
      return ready?.queue.activeCount ?? 0;
    },
  };
}
