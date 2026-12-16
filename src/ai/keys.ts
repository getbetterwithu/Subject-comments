// 같은 프로바이더 키끼리 순환. 규칙(계획서 7절 오류 표):
//  크레딧 부족(402)            → 「크레딧 부족」 표시, 다음 키
//  월 한도(429 spend limit)    → 「월 한도」 표시, 다음 키
//  429 + retry-after 짧음      → 같은 키로 다시 / 길면 「일시 오류」 표시하고 다음 키
//  401·403                     → 「무효」 표시, 다음 키
//  529·5xx·연결 실패           → 키 그대로 잠시 뒤 다시
//  400 등 요청 문제·거절·형식   → 키 바꾸지 않고 오류로 돌려줌
// 모든 키가 막히면 다른 프로바이더로 넘어가지 않고 「묻기」 상태를 돌려줌.

import { AiError, isAiError, redactAiError } from './errors';
import { maskKey } from './providers/detect';
import type { ProviderId } from './types';

export type KeyStatus = 'ok' | 'credit' | 'spend_limit' | 'invalid' | 'temporary';

export const KEY_STATUS_LABEL: Record<KeyStatus, string> = {
  ok: '정상',
  credit: '크레딧 부족',
  spend_limit: '월 한도',
  invalid: '무효',
  temporary: '일시 오류',
};

export interface KeyInput {
  id: string;
  /** 화면에 보일 이름. */
  label?: string;
  value: string;
}

/** 밖으로 보이는 키 상태(값 없음). */
export interface KeyState {
  id: string;
  label: string;
  last4: string;
  status: KeyStatus;
  lastErrorAt?: number;
  lastError?: string;
}

export interface RotationOptions {
  /** 이 시간 이하의 retry-after면 같은 키로 다시. 기본 10초. */
  shortRetryMaxMs?: number;
  /** 같은 키 재시도(429 짧음) 최대 횟수. 기본 2. */
  maxSameKeyRetries?: number;
  /** 과부하·연결 실패 재시도 최대 횟수. 기본 3. */
  maxOverloadRetries?: number;
  /** 과부하 재시도 대기 시작값(밀리초, 회마다 2배). 기본 2000. */
  overloadBackoffMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** 키 값 대신 끝 4자리만 담긴 줄을 받음. */
  log?: (line: string) => void;
}

export type RotationResult<T> =
  | { status: 'ok'; value: T; keyId: string; keys: KeyState[] }
  /** 이 프로바이더의 키가 모두 막힘. 다른 프로바이더로 넘길지 사용자에게 물어야 함. */
  | { status: 'ask'; provider: ProviderId; keys: KeyState[] }
  /** 요청 자체의 문제 또는 재시도를 다 써도 일시 오류. 키를 바꿔도 소용없음. */
  | { status: 'error'; error: AiError; keys: KeyState[] };

const BLOCKING: KeyStatus[] = ['credit', 'spend_limit', 'invalid'];

export class KeyRing {
  readonly provider: ProviderId;
  private entries: { input: KeyInput; state: KeyState }[];

  constructor(provider: ProviderId, keys: KeyInput[]) {
    this.provider = provider;
    this.entries = keys
      .filter((k) => k.value.trim())
      .map((k) => ({
        input: { ...k, value: k.value.trim() },
        state: { id: k.id, label: k.label ?? maskKey(k.value), last4: k.value.trim().slice(-4), status: 'ok' },
      }));
  }

  /** 키별 상태(값은 들어 있지 않음). */
  states(): KeyState[] {
    return this.entries.map((e) => ({ ...e.state }));
  }

  /** 「시험」 성공 등으로 상태를 정상으로 되돌림. */
  reset(id?: string): void {
    for (const e of this.entries) {
      if (id === undefined || e.state.id === id) {
        e.state.status = 'ok';
        delete e.state.lastError;
        delete e.state.lastErrorAt;
      }
    }
  }

  /**
   * 키를 하나씩 넣어 call을 실행. call은 키 값을 받아 프로바이더를 만들고 호출하는 함수.
   * 이미 크레딧 부족·월 한도·무효로 표시된 키는 건너뜀(reset 전까지).
   */
  async run<T>(call: (keyValue: string) => Promise<T>, opts: RotationOptions = {}): Promise<RotationResult<T>> {
    const shortMax = opts.shortRetryMaxMs ?? 10_000;
    const maxSame = opts.maxSameKeyRetries ?? 2;
    const maxOverload = opts.maxOverloadRetries ?? 3;
    const backoff = opts.overloadBackoffMs ?? 2_000;
    const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    const now = opts.now ?? Date.now;
    const log = opts.log ?? (() => {});

    const mark = (e: (typeof this.entries)[number], status: KeyStatus, err: AiError) => {
      e.state.status = status;
      e.state.lastErrorAt = now();
      e.state.lastError = err.message;
      log(`[키 ${e.state.label} …${e.state.last4}] ${KEY_STATUS_LABEL[status]}: ${err.message}`);
    };

    for (const entry of this.entries) {
      if (BLOCKING.includes(entry.state.status)) continue;
      let sameKeyTries = 0;
      let overloadTries = 0;
      for (;;) {
        try {
          const value = await call(entry.input.value);
          entry.state.status = 'ok';
          return { status: 'ok', value, keyId: entry.state.id, keys: this.states() };
        } catch (raw) {
          // 상태(lastError)로 남기 전에 이 키 원문을 한 번 더 가림
          const secrets = [entry.input.value];
          const err = isAiError(raw)
            ? redactAiError(raw, secrets)
            : new AiError('unknown', raw instanceof Error ? raw.message : String(raw), { cause: raw, secrets });
          switch (err.kind) {
            case 'credit':
              mark(entry, 'credit', err);
              break;
            case 'spend_limit':
              mark(entry, 'spend_limit', err);
              break;
            case 'invalid_key':
              mark(entry, 'invalid', err);
              break;
            case 'rate_limit': {
              const wait = err.retryAfterMs;
              if (wait !== undefined && wait <= shortMax && sameKeyTries < maxSame) {
                sameKeyTries++;
                log(`[키 …${entry.state.last4}] ${Math.ceil(wait / 1000)}초 뒤 같은 키로 다시`);
                await sleep(wait);
                continue;
              }
              mark(entry, 'temporary', err);
              break;
            }
            case 'overloaded':
            case 'network': {
              if (overloadTries < maxOverload) {
                const wait = Math.max(err.retryAfterMs ?? 0, backoff * 2 ** overloadTries);
                overloadTries++;
                log(`[키 …${entry.state.last4}] 서버 일시 오류, ${Math.ceil(wait / 1000)}초 뒤 다시(${overloadTries}/${maxOverload})`);
                await sleep(wait);
                continue;
              }
              mark(entry, 'temporary', err);
              return { status: 'error', error: err, keys: this.states() };
            }
            default:
              // 요청 문제·거절·형식 오류: 키 탓이 아니므로 상태를 바꾸지 않음
              log(`[키 …${entry.state.last4}] 요청 오류(${err.kind}): ${err.message}`);
              return { status: 'error', error: err, keys: this.states() };
          }
          break; // 다음 키로
        }
      }
    }
    log(`[${this.provider}] 쓸 수 있는 키가 없음`);
    return { status: 'ask', provider: this.provider, keys: this.states() };
  }
}
