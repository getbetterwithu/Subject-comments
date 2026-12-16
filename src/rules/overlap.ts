// 어절(띄어쓰기 단위) 기준 비교: 두 글이 얼마나 비슷한지, 여러 학생 초안 사이에 겹치는 구절.
// 과목·동아리 모두에 씀. AI 없이 코드만으로 계산.

/** 어절 목록. 앞뒤 문장부호를 떼고 빈 것은 버림. */
export function words(text: string): string[] {
  return text
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter(Boolean);
}

/**
 * 두 글의 어절 기준 비슷함(0~1). 겹치는 어절 수(중복 포함) × 2 ÷ 두 글 어절 수 합.
 * 1이면 어절 구성이 같고, 0이면 같은 어절이 하나도 없음. 둘 다 비면 1.
 */
export function wordSimilarity(a: string, b: string): number {
  const wa = words(a);
  const wb = words(b);
  if (!wa.length && !wb.length) return 1;
  if (!wa.length || !wb.length) return 0;
  const count = new Map<string, number>();
  for (const w of wa) count.set(w, (count.get(w) ?? 0) + 1);
  let common = 0;
  for (const w of wb) {
    const c = count.get(w) ?? 0;
    if (c > 0) {
      common++;
      count.set(w, c - 1);
    }
  }
  return (2 * common) / (wa.length + wb.length);
}

export interface OverlapDoc {
  id: string;
  text: string;
}

export interface Overlap {
  /** 겹치는 구절(어절을 띄어 이음). */
  phrase: string;
  /** 이 구절이 나온 글 id(입력 순서). 2개 이상. */
  ids: string[];
}

export interface OverlapOptions {
  /** 몇 어절 이상 이어서 같아야 겹침으로 보나. 기본 4. */
  minWords?: number;
  /** 몇 개 글에 나와야 겹침으로 보나. 기본 2. */
  minDocs?: number;
}

export const DEFAULT_OVERLAP_MIN_WORDS = 4;

/**
 * 여러 학생 초안 사이에서 겹치는 구절을 찾음.
 * 어절 n-그램(n = minWords)을 글마다 모아 여러 글에 나온 것을 고르고,
 * 한 글 안에서 이어지는(같은 글 묶음에 나온) n-그램은 하나의 긴 구절로 합침.
 * 결과는 나온 글 수가 많은 순, 같으면 구절이 긴 순.
 */
export function findOverlaps(docs: OverlapDoc[], opts: OverlapOptions = {}): Overlap[] {
  const n = Math.max(1, opts.minWords ?? DEFAULT_OVERLAP_MIN_WORDS);
  const minDocs = Math.max(2, opts.minDocs ?? 2);
  const tokens = docs.map((d) => words(d.text));

  // n-그램 → 나온 글 번호들
  const where = new Map<string, Set<number>>();
  tokens.forEach((ws, di) => {
    for (let i = 0; i + n <= ws.length; i++) {
      const key = ws.slice(i, i + n).join(' ');
      let set = where.get(key);
      if (!set) where.set(key, (set = new Set()));
      set.add(di);
    }
  });

  const found = new Map<string, Set<number>>();
  tokens.forEach((ws) => {
    let i = 0;
    while (i + n <= ws.length) {
      const set = where.get(ws.slice(i, i + n).join(' '))!;
      if (set.size < minDocs) {
        i++;
        continue;
      }
      // 같은 글 묶음이 이어지는 동안 늘림
      const sig = [...set].sort((x, y) => x - y).join(',');
      let j = i;
      while (j + 1 + n <= ws.length) {
        const next = where.get(ws.slice(j + 1, j + 1 + n).join(' '))!;
        if ([...next].sort((x, y) => x - y).join(',') !== sig) break;
        j++;
      }
      const phrase = ws.slice(i, j + n).join(' ');
      const prev = found.get(phrase);
      found.set(phrase, prev ? new Set([...prev, ...set]) : new Set(set));
      i = j + 1;
    }
  });

  // 더 긴 구절에 통째로 들어 있고 같은 글 묶음이면 짧은 것은 뺌
  const list = [...found.entries()].map(([phrase, set]) => ({ phrase, set }));
  const kept = list.filter(
    (a) => !list.some((b) => b !== a && b.phrase.length > a.phrase.length && ` ${b.phrase} `.includes(` ${a.phrase} `) && [...a.set].every((x) => b.set.has(x))),
  );
  return kept
    .map(({ phrase, set }) => ({ phrase, ids: [...set].sort((x, y) => x - y).map((i) => docs[i]!.id) }))
    .sort((a, b) => b.ids.length - a.ids.length || b.phrase.length - a.phrase.length);
}

/** 한 글에 대해: 이 글과 다른 글이 겹치는 구절만. */
export function overlapsFor(id: string, docs: OverlapDoc[], opts: OverlapOptions = {}): Overlap[] {
  return findOverlaps(docs, opts).filter((o) => o.ids.includes(id));
}
