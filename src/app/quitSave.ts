/**
 * 알림 영역 「종료」 전에 서버가 저장을 시키면 저장하고 알림(서버: skills/seteuk-studio/scripts/farewell.ts).
 * GET /api/bye를 걸어 두고 기다리다가 {"save":true}가 오면 고친 것이 있을 때만 저장한 뒤 POST /api/bye로 알린다.
 * 이 컴퓨터에 설치한 학생부 작업실 화면에서만 돈다. 서버가 이 길을 모르면(앞 판) 조용히 멈춘다.
 */
export interface QuitSaveDeps {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  isDirty: () => boolean;
  saveNow: () => Promise<void>;
  sleep: (ms: number) => Promise<void>;
}

/** 서버에 닿지 않으면 이만큼 쉬고 다시 걸고, 이 횟수가 넘으면 멈춤 */
const RETRY_MS = 10_000;
const MAX_FAILS = 30;

/** 화면의 종료 단추에서 부를 공통 동작. 저장 실패 시 서버에 종료를 요청하지 않음. */
export async function quitApp(d: Pick<QuitSaveDeps, 'fetch' | 'isDirty' | 'saveNow'>): Promise<void> {
  if (d.isDirty()) await d.saveNow();
  const r = await d.fetch('/api/quit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  if (!r.ok) throw new Error('작업실을 종료하지 못했습니다. 다시 시도하거나 알림 영역에서 종료해 주세요.');
}

export const CLOSE_NOTICE = '창을 닫아도 작업실은 계속 켜져 있습니다. 완전히 끝내려면 오른쪽 위 「설정」 옆 「종료」를 눌러 주세요.';

/** 저장을 시켜 받았으면 'saved', 서버가 이 길을 모르거나 계속 닿지 않으면 'stopped' */
export async function listenForQuit(d: QuitSaveDeps): Promise<'saved' | 'stopped'> {
  let fails = 0;
  for (;;) {
    let body: { save?: unknown } | null;
    try {
      const r = await d.fetch('/api/bye', { cache: 'no-store' });
      if (!r.ok) return 'stopped';
      body = (await r.json()) as { save?: unknown } | null;
      fails = 0;
    } catch {
      if (++fails > MAX_FAILS) return 'stopped';
      await d.sleep(RETRY_MS);
      continue;
    }
    if (body?.save !== true) continue;
    try {
      if (d.isDirty()) await d.saveNow();
    } catch {
      /* 저장이 안 돼도 서버에는 알림(종료는 이어 감) */
    }
    await d.fetch('/api/bye', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => undefined);
    return 'saved';
  }
}
