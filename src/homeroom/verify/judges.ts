// 심사 AI의 답을 읽음. 약속한 모양과 조금이라도 다르면 null이고, null은 통과로 세지 않음.

export interface GroundingVerdict {
  sentences: { n: number; pass: boolean; reason: string }[];
}
export interface QualityVerdict {
  pass: boolean;
  reasons: string[];
}

/** 답 전체가 JSON 하나일 때만 읽음. 답 전체를 감싼 코드 울타리는 벗김 */
export function readJson(reply: unknown): unknown {
  if (typeof reply !== 'string') return undefined;
  const t = reply.replace(/^\uFEFF/, '').trim();
  const fenced = /^```(?:json)?\s*\n([\s\S]*?)\n?```$/.exec(t);
  try {
    return JSON.parse(fenced ? fenced[1]! : t) as unknown;
  } catch {
    return undefined;
  }
}

const hasOnly = (v: unknown, ...keys: string[]): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).sort().join() === [...keys].sort().join();

/** 1번부터 count번까지 문장마다 판정이 꼭 하나씩 있어야 함 */
export function readGrounding(reply: unknown, count: number): GroundingVerdict | null {
  const v = readJson(reply);
  if (!hasOnly(v, 'sentences') || !Array.isArray(v.sentences) || v.sentences.length !== count) return null;
  const seen = new Set<number>();
  const out: GroundingVerdict['sentences'] = [];
  for (const s of v.sentences as unknown[]) {
    if (!hasOnly(s, 'n', 'pass', 'reason')) return null;
    const { n, pass, reason } = s;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > count || seen.has(n)) return null;
    if (typeof pass !== 'boolean' || typeof reason !== 'string') return null;
    // 통과라면서 이유를 적었거나, 떨어뜨리면서 이유가 없으면 믿지 않음
    if (pass === !!reason.trim()) return null;
    seen.add(n);
    out.push({ n, pass, reason: reason.trim() });
  }
  return { sentences: out.sort((a, b) => a.n - b.n) };
}

export function readQuality(reply: unknown): QualityVerdict | null {
  const v = readJson(reply);
  if (!hasOnly(v, 'pass', 'reasons') || typeof v.pass !== 'boolean' || !Array.isArray(v.reasons)) return null;
  const reasons = v.reasons as unknown[];
  if (!reasons.every((r): r is string => typeof r === 'string' && !!r.trim())) return null;
  if (v.pass === reasons.length > 0) return null;
  return { pass: v.pass, reasons: reasons.map((r) => r.trim()) };
}
