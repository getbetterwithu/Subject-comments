// src/ai 공통 타입. 메인(src/types.ts)이 필요한 것만 옮겨 합칩니다.

export type ProviderId = 'anthropic' | 'gemini' | 'openai';

/** 호출마다 지정하는 생각 깊이. */
export type Effort = 'low' | 'medium' | 'high';

/** JSON Schema (이 앱이 쓰는 부분집합). */
export type JsonSchema = { [key: string]: unknown };

export interface GenerateJSONParams {
  /** 호출별 지시(작업 프롬프트). */
  system: string;
  /** 모든 호출에 똑같이 붙는 고정 앞부분(기재요령 지식). 프롬프트 캐시 대상. */
  cacheable: string;
  /** 이번 호출의 자료(학생 응답 등). */
  user: string;
  /** 돌려받을 JSON의 스키마. 최상위는 object. */
  schema: JsonSchema;
  effort: Effort;
  maxTokens: number;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  /** 캐시에서 읽은 입력 토큰. */
  cacheReadTokens: number;
  /** 캐시에 새로 쓴 입력 토큰(Anthropic만). */
  cacheWriteTokens: number;
}

export interface GenerateJSONResult<T = unknown> {
  data: T;
  usage: Usage;
  /** 실제로 응답한 모델(대체 모델이 응답했으면 그 모델). */
  model: string;
}

export interface Provider {
  readonly id: ProviderId;
  readonly model: string;
  generateJSON<T = unknown>(params: GenerateJSONParams): Promise<GenerateJSONResult<T>>;
}

export const emptyUsage = (): Usage => ({
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
});
