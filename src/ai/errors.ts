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
    } = {},
  ) {
    super(message, opts.cause === undefined ? undefined : { cause: opts.cause });
    this.name = 'AiError';
    this.kind = kind;
    this.status = opts.status;
    this.retryAfterMs = opts.retryAfterMs;
    this.refusalCategory = opts.refusalCategory;
    this.details = opts.details;
  }
}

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
