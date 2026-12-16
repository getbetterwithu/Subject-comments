// 이 앱의 응답 스키마에 쓰는 JSON Schema 부분집합 검사기와 프로바이더별 변환.
// 지원: type(object/array/string/integer/number/boolean/null), properties, required,
// additionalProperties:false, items, enum, minItems, maxItems.

import type { JsonSchema } from './types';

type S = JsonSchema & {
  type?: string;
  properties?: Record<string, S>;
  required?: string[];
  additionalProperties?: boolean;
  items?: S;
  enum?: unknown[];
  minItems?: number;
  maxItems?: number;
};

const typeOf = (v: unknown): string => {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : 'number';
  return typeof v;
};

/** 스키마에 맞지 않는 곳을 「경로: 이유」 목록으로 돌려줌. 빈 배열이면 통과. */
export function validateSchema(schema: JsonSchema, value: unknown, path = '$'): string[] {
  const s = schema as S;
  const errors: string[] = [];
  const actual = typeOf(value);

  if (s.type) {
    const ok = s.type === actual || (s.type === 'number' && actual === 'integer');
    if (!ok) return [`${path}: ${s.type} 이어야 하는데 ${actual}`];
  }
  if (s.enum && !s.enum.some((e) => e === value)) {
    errors.push(`${path}: 허용 값(${s.enum.join(', ')})이 아님`);
  }
  if (actual === 'object' && (s.type === 'object' || s.properties)) {
    const obj = value as Record<string, unknown>;
    for (const key of s.required ?? []) {
      if (!(key in obj)) errors.push(`${path}.${key}: 빠짐`);
    }
    for (const [key, v] of Object.entries(obj)) {
      const sub = s.properties?.[key];
      if (sub) errors.push(...validateSchema(sub, v, `${path}.${key}`));
      else if (s.additionalProperties === false) errors.push(`${path}.${key}: 스키마에 없는 항목`);
    }
  }
  if (actual === 'array') {
    const arr = value as unknown[];
    if (s.minItems !== undefined && arr.length < s.minItems) {
      errors.push(`${path}: 항목 ${arr.length}개, 최소 ${s.minItems}개`);
    }
    if (s.maxItems !== undefined && arr.length > s.maxItems) {
      errors.push(`${path}: 항목 ${arr.length}개, 최대 ${s.maxItems}개`);
    }
    if (s.items) arr.forEach((item, i) => errors.push(...validateSchema(s.items as S, item, `${path}[${i}]`)));
  }
  return errors;
}

// Anthropic 구조화 출력이 받지 않는 제약(개수·길이·범위). 보내기 전에 빼고, 받은 뒤 validateSchema로 검사.
const ANTHROPIC_UNSUPPORTED = new Set([
  'minItems',
  'maxItems',
  'minLength',
  'maxLength',
  'minimum',
  'maximum',
  'multipleOf',
  'exclusiveMinimum',
  'exclusiveMaximum',
]);

/** Anthropic output_config.format용 스키마(지원하지 않는 제약 제거, 깊은 복사). */
export function toAnthropicSchema(schema: JsonSchema): JsonSchema {
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk);
    if (node && typeof node === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(node)) {
        if (ANTHROPIC_UNSUPPORTED.has(k)) continue;
        // properties 안의 키 이름은 제약이 아니라 필드 이름이므로 그대로 둠
        out[k] = k === 'properties' && v && typeof v === 'object'
          ? Object.fromEntries(Object.entries(v).map(([pk, pv]) => [pk, walk(pv)]))
          : walk(v);
      }
      return out;
    }
    return node;
  };
  return walk(schema) as JsonSchema;
}

/** 응답 텍스트 → JSON → 스키마 검사. 실패하면 AiError('schema')를 던질 수 있게 오류 목록 반환. */
export function parseJsonText(text: string): { ok: true; value: unknown } | { ok: false; error: string } {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return { ok: true, value: JSON.parse(trimmed) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
