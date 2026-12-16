/** 설정 화면의 순수 계산: 키 종류 표시, 게이트웨이 설정 만들기, 입력값 다듬기 */
import { detectProvider, parseProviderConfig, type GatewayConfig } from '../../ai';
import type { KeyEntry, KeyKind } from '../keyStore';

export const KIND_LABEL: Record<KeyKind, string> = { anthropic: 'Claude', gemini: 'Gemini', gateway: '직접 설정' };

export const kindName = (k: Pick<KeyEntry, 'kind' | 'gateway'>): string =>
  k.kind === 'gateway' ? (k.gateway?.name ?? KIND_LABEL.gateway) : KIND_LABEL[k.kind];

/** 붙여 넣은 키의 판별 결과(키 값은 돌려주지 않음) */
export type KeyGuess =
  | { kind: 'anthropic' | 'gemini'; label: string }
  | { kind: 'openai'; label: string }
  | { kind: 'unknown'; label: string }
  | { kind: 'empty'; label: '' };

export function guessKey(value: string): KeyGuess {
  if (!value.trim()) return { kind: 'empty', label: '' };
  const d = detectProvider(value);
  if (d.provider === 'anthropic' || d.provider === 'gemini') return { kind: d.provider, label: KIND_LABEL[d.provider] };
  if (d.provider === 'openai') return { kind: 'openai', label: 'GPT 키는 아직 쓸 수 없습니다' };
  return { kind: 'unknown', label: '직접 설정' };
}

/** 쉼표·줄바꿈으로 나눈 목록 */
export const words = (s: string): string[] => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);

/** 기본 분량(바이트): 150~1500, 숫자가 아니면 이전 값 */
export function clampTarget(v: string, prev: number): number {
  const n = Math.round(Number(v));
  return v.trim() && Number.isFinite(n) ? Math.max(150, Math.min(1500, n)) : prev;
}

export interface GatewayForm {
  json: string;
  name: string;
  url: string;
  auth: 'bearer' | 'x-api-key';
  models: string;
}

/** 설정 JSON이 있으면 그것을, 없으면 칸 입력으로 게이트웨이 설정을 만듦. 틀리면 한국어 오류를 던짐 */
export function buildGateway(f: GatewayForm): GatewayConfig {
  if (f.json.trim()) return parseProviderConfig(f.json).providers[0]!;
  return parseProviderConfig({
    providers: {
      custom: {
        name: f.name.trim() || KIND_LABEL.gateway,
        baseUrl: f.url.trim(),
        api: 'anthropic-messages',
        authHeader: f.auth === 'bearer',
        models: words(f.models),
      },
    },
  }).providers[0]!;
}
