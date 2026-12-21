// 프로바이더 오류를 키 순환이 쓰는 종류로 정리한 오류.

export type AiErrorKind =
  /** 402 billing_error 등 크레딧 부족·결제 문제 → 다음 키 */
  | 'credit'
  /** 429 enforced_spend_limit_reached, Gemini 일 할당량 소진 → 다음 키 */
  | 'spend_limit'
  /** 429 요청 많음. retryAfterMs가 짧으면 같은 키로 다시 */
  | 'rate_limit'
  /** 401 / 403, 잘못된 키 → 다음 키 */
  | 'invalid_key'
  /** 529 / 5xx → 키 그대로 잠시 뒤 다시 */
  | 'overloaded'
  /** 연결 실패·시간 초과 → 키 그대로 잠시 뒤 다시 */
  | 'network'
  /** 400 등 요청 자체의 문제 → 오류 표시 */
  | 'bad_request'
  /** 안전 분류기 거절(stop_reason "refusal") */
  | 'refusal'
  /** 출력 한도에 걸려 잘림 */
  | 'max_tokens'
  /** 응답이 JSON이 아니거나 스키마와 다름 */
  | 'schema'
  /** 아직 만들지 않은 기능(GPT 등) */
  | 'not_implemented'
  | 'unknown';

/** 오류 문구 최대 길이(이보다 길면 잘라 「…」) */
export const ERROR_TEXT_MAX = 300;

const tail4 = (s: string): string => `…${s.slice(-4)}`;

// 키처럼 보이는 것: Anthropic, Gemini, OpenAI 키, Bearer 토큰, x-api-key 헤더 값
const SECRET_PATTERNS: [RegExp, (m: string, ...g: string[]) => string][] = [
  [/\bBearer\s+([A-Za-z0-9._~+/=-]{8,})/gi, (_m, t) => `Bearer ${tail4(t!)}`],
  [/(x-api-key["']?\s*[:=]\s*["']?)([A-Za-z0-9._~+/=-]{8,})/gi, (_m, h, t) => `${h}${tail4(t!)}`],
  [/sk-ant-[A-Za-z0-9_-]{6,}/g, (m) => tail4(m)],
  [/AIza[0-9A-Za-z_-]{10,}/g, (m) => tail4(m)],
  [/\bAQ\.[0-9A-Za-z._-]{10,}/g, (m) => tail4(m)],
  [/sk-(?:proj-)?[A-Za-z0-9_-]{10,}/g, (m) => tail4(m)],
];

/**
 * 오류 문구에서 키를 가림: 그 호출에 쓴 키 원문(secrets)과 키처럼 보이는 것을 「…끝4자리」로 바꾸고
 * max자(기본 300)로 자름. 서버 응답 원문이 키 상태·학생 오류로 저장되기 전에 반드시 거침.
 */
export function redactSecrets(text: string, secrets: readonly (string | undefined | null)[] = [], max = ERROR_TEXT_MAX): string {
  let out = String(text ?? '');
  for (const raw of secrets) {
    const k = raw?.trim();
    if (k && k.length >= 8) out = out.split(k).join(tail4(k));
  }
  for (const [re, fn] of SECRET_PATTERNS) out = out.replace(re, fn as (m: string, ...g: string[]) => string);
  const chars = [...out];
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : out;
}

/** 원래 오류 → 「이름: 문구」 한 줄(키 가림, 200자). 객체는 남기지 않음 */
export function summarizeCause(cause: unknown, secrets: readonly (string | undefined | null)[] = []): string {
  if (typeof cause === 'string') return redactSecrets(cause, secrets, 200);
  const e = cause as { name?: unknown; message?: unknown } | null;
  const name = typeof e?.name === 'string' ? e.name : typeof cause;
  const msg = typeof e?.message === 'string' ? e.message : '';
  return redactSecrets(msg ? `${name}: ${msg}` : name, secrets, 200);
}

export class AiError extends Error {
  readonly kind: AiErrorKind;
  readonly status?: number;
  readonly retryAfterMs?: number;
  /** 거절 분류(cyber, bio 등). 거절일 때만. */
  readonly refusalCategory?: string | null;
  readonly details?: string[];

  constructor(
    kind: AiErrorKind,
    message: string,
    opts: {
      status?: number;
      retryAfterMs?: number;
      refusalCategory?: string | null;
      details?: string[];
      cause?: unknown;
      /** 이 호출에 쓴 키 원문. 문구에 섞여 있으면 가림 */
      secrets?: readonly (string | undefined | null)[];
    } = {},
  ) {
    // 모든 AiError 문구·세부 내용은 키를 가리고 길이를 자른 뒤 보관
    // cause에는 원래 오류 객체(요청 머리글 등)를 붙이지 않고, 키를 가린 짧은 요약 문자열만 남김
    super(redactSecrets(message, opts.secrets), opts.cause === undefined ? undefined : { cause: summarizeCause(opts.cause, opts.secrets) });
    this.name = 'AiError';
    this.kind = kind;
    this.status = opts.status;
    this.retryAfterMs = opts.retryAfterMs;
    this.refusalCategory = opts.refusalCategory;
    this.details = opts.details?.map((d) => redactSecrets(d, opts.secrets));
  }
}

/** 이미 만든 AiError를 그 호출의 키로 한 번 더 가림(키 원문을 아는 쪽에서 부름) */
export function redactAiError(e: AiError, secrets: readonly (string | undefined | null)[]): AiError {
  return new AiError(e.kind, e.message, {
    status: e.status,
    retryAfterMs: e.retryAfterMs,
    refusalCategory: e.refusalCategory,
    details: e.details,
    cause: e.cause,
    secrets,
  });
}

/** 화면에 보일 요청 오류 한 줄. 작업실이 우리말로 알린 것은 그대로, 나머지는 우리말을 앞에 둠(숫자 코드는 붙이지 않음) */
export const requestErrorText = (message: string): string => (/[가-힣]/.test(message) ? message : `AI가 요청을 받지 못했습니다. 다시 눌러 주세요. (받은 말: ${message})`);

export const isAiError = (e: unknown): e is AiError => e instanceof AiError;

/** retry-after 헤더(초 또는 HTTP 날짜) → 밀리초. 없거나 못 읽으면 undefined. */
export function parseRetryAfter(value: string | null | undefined, now = Date.now()): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Math.round(Number(trimmed) * 1000);
  const date = Date.parse(trimmed);
  if (!Number.isNaN(date)) return Math.max(0, date - now);
  return undefined;
}
