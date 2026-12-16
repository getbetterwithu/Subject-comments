// 모델 자동 선택(접수 8). 선생님은 키만 넣고, 어떤 모델을 쓸지는 앱이 정함.
// Claude: 초안·표현(쓰기) claude-opus-5-5, 키워드·검수·칸 역할(가벼움) claude-sonnet-5-5 고정.
// Gemini: 그 키로 받은 모델 목록(공식 @google/genai의 ai.models.list())에서 아래 규칙으로 하나씩 고름.

import { GoogleGenAI } from '@google/genai';

export const CLAUDE_WRITE_MODEL = 'claude-opus-5-5';
export const CLAUDE_LIGHT_MODEL = 'claude-sonnet-5-5';

export type ModelWeight = 'write' | 'light';

export const claudeModelFor = (w: ModelWeight): string => (w === 'write' ? CLAUDE_WRITE_MODEL : CLAUDE_LIGHT_MODEL);

/** ai.models.list()가 주는 Model에서 고르는 데 쓰는 칸만. */
export interface GeminiModelInfo {
  name?: string;
  displayName?: string;
  supportedActions?: string[];
  outputTokenLimit?: number;
}

export interface GeminiChoice {
  write: string;
  light: string;
}

/** 이 앱의 가장 긴 출력(키워드·가상 학생 16,000토큰)보다 출력 한도가 작으면 쓰지 않음. */
export const MIN_GEMINI_OUTPUT_TOKENS = 16000;

/** 글 쓰기용이 아닌 모델(이미지·음성·임베딩·실시간·실험 등). */
const NOT_FOR_TEXT = /embed|image|imagen|tts|audio|live|native|vision|aqa|robotics|computer-use|learnlm|nano|veo|lyria|gemma|exp/;

type Tier = 'pro' | 'flash' | 'flash-lite';

interface Ranked {
  id: string;
  tier: Tier;
  stable: boolean;
  version: number;
}

function rank(m: GeminiModelInfo): Ranked | null {
  const id = (m.name ?? '').replace(/^models\//, '').trim();
  if (!id.startsWith('gemini-')) return null;
  if (NOT_FOR_TEXT.test(id)) return null;
  if (m.supportedActions && !m.supportedActions.includes('generateContent')) return null;
  if (typeof m.outputTokenLimit === 'number' && m.outputTokenLimit < MIN_GEMINI_OUTPUT_TOKENS) return null;
  const tier: Tier | null = /flash-lite/.test(id) ? 'flash-lite' : /flash/.test(id) ? 'flash' : /-pro\b/.test(id) ? 'pro' : null;
  if (!tier) return null;
  const v = /^gemini-(\d+(?:\.\d+)?)/.exec(id);
  // gemini-pro-latest 같은 별칭은 판 번호가 없음: 번호 있는 정식 판보다 뒤
  const version = v ? Number(v[1]) : -1;
  return { id, tier, stable: !/preview/.test(id), version };
}

/** 정식 판 먼저 → 판 번호 큰 것 → 이름이 짧은 것(날짜·번호 꼬리 없는 이름) → 이름순. */
const better = (a: Ranked, b: Ranked): number =>
  Number(b.stable) - Number(a.stable) || b.version - a.version || a.id.length - b.id.length || a.id.localeCompare(b.id);

/**
 * 모델 목록에서 쓰기용·가벼운 용 하나씩 고름. 고를 것이 없으면 null.
 * 규칙
 * 1. 이름이 gemini-로 시작하고, generateContent를 지원하고(정보가 있을 때), 출력 한도가 16,000 이상(정보가 있을 때).
 * 2. 이미지·음성·임베딩·실시간·실험(exp)·gemma 등 글 쓰기용이 아닌 것은 뺌.
 * 3. 쓰기용: pro 중 가장 좋은 것, 없으면 flash, 없으면 flash-lite.
 *    가벼운 용: flash 중 가장 좋은 것, 없으면 flash-lite, 없으면 쓰기용과 같은 것.
 * 4. 「가장 좋은 것」: 정식 판(preview 아님)이 먼저, 그다음 판 번호가 큰 것, 그다음 이름이 짧은 것.
 */
export function chooseGeminiModels(list: readonly GeminiModelInfo[]): GeminiChoice | null {
  const ok = list.map(rank).filter((r): r is Ranked => !!r);
  const best = (tier: Tier) => ok.filter((r) => r.tier === tier).sort(better)[0]?.id;
  const write = best('pro') ?? best('flash') ?? best('flash-lite');
  if (!write) return null;
  const light = best('flash') ?? best('flash-lite') ?? write;
  return { write, light };
}

/** ai.models.list()의 모양(시험에서 바꿔 끼움). Pager는 for await로 모든 쪽을 돎. */
export interface GeminiModelsClient {
  models: { list(params?: { config?: { pageSize?: number } }): Promise<AsyncIterable<GeminiModelInfo>> };
}

/** 이 키로 쓸 수 있는 Gemini 모델 목록. 최대 500개까지만 읽음. */
export async function listGeminiModels(apiKey: string, client?: GeminiModelsClient): Promise<GeminiModelInfo[]> {
  const c = client ?? (new GoogleGenAI({ apiKey }) as unknown as GeminiModelsClient);
  const pager = await c.models.list({ config: { pageSize: 100 } });
  const out: GeminiModelInfo[] = [];
  for await (const m of pager) {
    out.push({ name: m.name, displayName: m.displayName, supportedActions: m.supportedActions, outputTokenLimit: m.outputTokenLimit });
    if (out.length >= 500) break;
  }
  return out;
}
