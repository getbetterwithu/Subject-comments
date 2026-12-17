// 키 앞부분으로 프로바이더 판별. 키 값은 저장·출력하지 않음.

import type { ProviderId } from '../types';

export type DetectResult =
  | { provider: 'anthropic' | 'gemini'; ready: true }
  /** GPT 키: 다음 판에서 지원 */
  | { provider: 'openai'; ready: false }
  /** 알 수 없는 키: 직접 설정(게이트웨이 등) 필요 */
  | { provider: null; ready: false };

export function detectProvider(key: string): DetectResult {
  const k = key.trim();
  if (k.startsWith('sk-ant-')) return { provider: 'anthropic', ready: true };
  // Gemini: 예전 키 AIza…, AI Studio가 새로 발급하는 키 AQ.…
  if (k.startsWith('AIza') || k.startsWith('AQ.')) return { provider: 'gemini', ready: true };
  if (k.startsWith('sk-proj-') || k.startsWith('sk-')) return { provider: 'openai', ready: false };
  return { provider: null, ready: false };
}

export const isProviderId = (v: unknown): v is ProviderId => v === 'anthropic' || v === 'gemini' || v === 'openai';

/** 화면·로그용: 끝 4자리만. */
export function maskKey(key: string): string {
  const k = key.trim();
  return `…${k.slice(-4)}`;
}
