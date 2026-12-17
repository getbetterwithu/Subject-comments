import { AiError } from '../errors';
import { parseJsonText, trimToMaxItems, validateSchema } from '../schema';
import type { JsonSchema } from '../types';

/** 모델이 돌려준 텍스트를 JSON으로 읽고 스키마를 검사. 실패하면 AiError('schema'). */
export function decodeStructured<T>(text: string | undefined, schema: JsonSchema): T {
  if (!text) throw new AiError('schema', '응답에 내용이 없습니다.');
  const parsed = parseJsonText(text);
  if (!parsed.ok) throw new AiError('schema', `응답이 JSON이 아닙니다: ${parsed.error}`);
  const value = trimToMaxItems(schema, parsed.value);
  const errors = validateSchema(schema, value);
  if (errors.length) {
    throw new AiError('schema', 'AI가 낸 글의 모양이 맞지 않아 받지 않았습니다. 다시 시도해 주세요.', { details: errors.slice(0, 20) });
  }
  return value as T;
}
