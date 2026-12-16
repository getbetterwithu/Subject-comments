// 시험용 가짜 fetch. 실제 네트워크로 나가지 않음.

export interface Captured {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

export type Reply = { status: number; body: unknown; headers?: Record<string, string> };

export function mockFetch(replies: Reply[] | ((req: Captured, i: number) => Reply)) {
  const calls: Captured[] = [];
  const fn = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const req = input instanceof Request ? input : new Request(input as string, init);
    const headers: Record<string, string> = {};
    new Headers(init?.headers ?? req.headers).forEach((v, k) => (headers[k.toLowerCase()] = v));
    const text = typeof init?.body === 'string' ? init.body : await req.clone().text();
    const cap: Captured = { url: req.url, method: init?.method ?? req.method, headers, body: text ? JSON.parse(text) : {} };
    calls.push(cap);
    const i = calls.length - 1;
    const r = typeof replies === 'function' ? replies(cap, i) : replies[Math.min(i, replies.length - 1)];
    return new Response(JSON.stringify(r.body), {
      status: r.status,
      headers: { 'content-type': 'application/json', ...(r.headers ?? {}) },
    });
  };
  return { fetch: fn as typeof fetch, calls };
}

export function anthropicMessage(text: string, extra: Record<string, unknown> = {}) {
  return {
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    model: 'claude-sonnet-5-5',
    content: [{ type: 'text', text }],
    stop_reason: 'end_turn',
    stop_sequence: null,
    stop_details: null,
    usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 80, cache_creation_input_tokens: 0 },
    ...extra,
  };
}

export const anthropicError = (status: number, type: string, message: string, headers?: Record<string, string>): Reply => ({
  status,
  body: { type: 'error', error: { type, message } },
  headers,
});

// 가짜 키(실제 키 아님)
export const FAKE_ANT_KEY = 'sk-ant-api03-TESTONLYxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx1234';
export const FAKE_ANT_KEY2 = 'sk-ant-api03-TESTONLYyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy5678';
