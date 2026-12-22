import { flat } from '../rules/text';
import type { Finding } from '../rules/types';

// 금지표현.json: 나오면 고쳐서도 쓰기 어려운 표현 목록. 목록을 읽지 못하면 검사를 건너뛰지 않고 오류를 냄.

export const BANNED_TYPES = ['빈말', '추측', '지어낸칭찬', '기재금지', '기타'] as const;
export type BannedType = (typeof BANNED_TYPES)[number];

export interface BannedRule {
  id: string;
  type: BannedType;
  reason: string;
  fix: string;
  pattern: RegExp;
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 금지표현.json의 글을 읽음. 한 항목이라도 약속한 모양이 아니면 오류 */
export function parseBanned(json: string): BannedRule[] {
  const list: unknown = JSON.parse(json.replace(/^\uFEFF/, ''));
  if (!Array.isArray(list) || !list.length) throw new Error('금지표현: 빈 목록이거나 배열이 아님');
  const ids = new Set<string>();
  return list.map((x: unknown, i): BannedRule => {
    const fail = (why: string): never => {
      throw new Error(`금지표현 ${i + 1}번째: ${why}`);
    };
    if (typeof x !== 'object' || x === null) return fail('객체가 아님');
    const { id, pattern, regex, type, reason, fix } = x as Record<string, unknown>;
    if (typeof id !== 'string' || !/^F\d{2,3}$/.test(id)) return fail('id는 F01 꼴이어야 함');
    if (ids.has(id)) return fail(`id가 겹침: ${id}`);
    ids.add(id);
    if (typeof pattern !== 'string' || !pattern.trim()) return fail('pattern이 비어 있음');
    if (typeof regex !== 'boolean') return fail('regex는 true나 false여야 함');
    if (!BANNED_TYPES.includes(type as BannedType)) return fail('정해진 type이 아님');
    if (typeof reason !== 'string' || !reason.trim() || typeof fix !== 'string') return fail('reason이나 fix가 없음');
    let re: RegExp;
    try {
      re = new RegExp(regex ? pattern : flat(pattern).split(' ').map(escapeRe).join('\\s*'), 'g');
    } catch {
      return fail('정규식을 읽을 수 없음');
    }
    if (''.match(re)) return fail('빈 글자에도 걸리는 pattern');
    return { id, type: type as BannedType, reason, fix, pattern: re };
  });
}

/** 문장마다 금지표현을 찾음. 위치는 공백을 한 칸으로 줄인 문장 기준 */
export function checkBanned(sentences: readonly string[], rules: readonly BannedRule[]): Finding[] {
  return sentences.flatMap((s, sentence) => {
    const text = flat(s);
    return rules.flatMap((r) =>
      [...text.matchAll(r.pattern)].filter((m) => m[0]).map((m): Finding => ({
        rule: r.id,
        level: 'block',
        reason: [r.reason, r.fix].filter(Boolean).join(' '),
        basis: `금지표현(${r.type})`,
        text: m[0],
        start: m.index,
        end: m.index + m[0].length,
        sentence,
      })),
    );
  });
}
