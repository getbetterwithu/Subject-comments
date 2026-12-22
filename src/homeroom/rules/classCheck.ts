import { splitSentences, words } from './text';
import type { Level } from './types';

export interface ClassDoc {
  id: string;
  text: string;
}

export interface ClassFinding {
  rule: 'C05' | 'W07' | 'W08';
  level: Level;
  reason: string;
  /** 겹친 학생들. 예문과 겹치면 한 명일 수 있음 */
  ids: string[];
  /** 겹친 말. 글 전체의 비슷함이면 빈 글 */
  text: string;
}

// 아래 숫자는 시작값. 실제 초안으로 맞춰 본 값이 아님
export const OVERLAP_WORDS = 4;
export const SIMILARITY_LIMIT = 0.5;
export const SAME_FRAME_STUDENTS = 3;

/** 겹치는 어절 수(중복 포함) × 2 ÷ 두 글 어절 수 합 */
export function wordSimilarity(a: string, b: string): number {
  const wa = words(a);
  const wb = words(b);
  if (!wa.length || !wb.length) return 0;
  const left = new Map<string, number>();
  for (const w of wa) left.set(w, (left.get(w) ?? 0) + 1);
  let common = 0;
  for (const w of wb) {
    const n = left.get(w) ?? 0;
    if (n > 0) {
      common++;
      left.set(w, n - 1);
    }
  }
  return (2 * common) / (wa.length + wb.length);
}

function addTo(map: Map<string, Set<string>>, key: string, id: string): void {
  const set = map.get(key);
  if (set) set.add(id);
  else map.set(key, new Set([id]));
}

const gramsOf = (sentence: string): string[] => {
  const ws = words(sentence);
  return Array.from({ length: Math.max(0, ws.length - OVERLAP_WORDS + 1) }, (_, i) => ws.slice(i, i + OVERLAP_WORDS).join(' '));
};

/** 반 전체 겹침 검사. examples는 지시문 예문처럼 학생 글이 따라 쓰면 안 되는 글 */
export function checkClass(docs: readonly ClassDoc[], examples: readonly string[] = []): ClassFinding[] {
  const out: ClassFinding[] = [];

  // C05: 공백과 문장부호를 지우고 똑같은 문장
  const sentences = new Map<string, Set<string>>();
  const shown = new Map<string, string>();
  for (const d of docs) {
    for (const s of splitSentences(d.text)) {
      const key = s.replace(/[^\p{L}\p{N}]/gu, '');
      if (!key) continue;
      if (!shown.has(key)) shown.set(key, s);
      addTo(sentences, key, d.id);
    }
  }
  for (const [key, ids] of sentences) {
    if (ids.size >= 2) out.push({ rule: 'C05', level: 'block', reason: '다른 학생과 똑같은 문장입니다.', ids: [...ids], text: shown.get(key)! });
  }

  // W07: 네 어절 이상 이어서 같은 구절. 같은 학생들에게 이어지는 조각은 한 구절로 합침
  const students = new Map<string, Set<string>>();
  for (const d of docs) for (const s of splitSentences(d.text)) for (const g of gramsOf(s)) addTo(students, g, d.id);
  const inExamples = new Set(examples.flatMap((e) => splitSentences(e).flatMap(gramsOf)));
  const phrases = new Map<string, { ids: string[]; example: boolean }>();
  for (const d of docs) {
    for (const s of splitSentences(d.text)) {
      const ws = words(s);
      const grams = gramsOf(s);
      const mark = (g: string): string => JSON.stringify([[...students.get(g)!], inExamples.has(g)]);
      for (let i = 0; i < grams.length; ) {
        const g = grams[i]!;
        let j = i;
        while (j + 1 < grams.length && mark(grams[j + 1]!) === mark(g)) j++;
        const ids = [...students.get(g)!];
        const example = inExamples.has(g);
        if (ids.length >= 2 || example) phrases.set(ws.slice(i, j + OVERLAP_WORDS).join(' '), { ids, example });
        i = j + 1;
      }
    }
  }
  for (const [text, { ids, example }] of phrases) {
    out.push({ rule: 'W07', level: 'warn', reason: example ? '예문과 같은 구절입니다.' : '다른 학생과 같은 구절입니다.', ids, text });
  }

  // W08: 글 전체의 비슷함
  docs.forEach((a, i) => {
    for (const b of docs.slice(i + 1)) {
      if (wordSimilarity(a.text, b.text) >= SIMILARITY_LIMIT) {
        out.push({ rule: 'W08', level: 'warn', reason: '두 학생의 글이 전체적으로 비슷합니다.', ids: [a.id, b.id], text: '' });
      }
    }
  });
  // W08: 첫 문장과 끝 문장의 앞 두 어절
  for (const [at, name] of [[0, '첫'], [-1, '끝']] as const) {
    const heads = new Map<string, Set<string>>();
    for (const d of docs) {
      const ws = words(splitSentences(d.text).at(at) ?? '');
      if (ws.length >= 2) addTo(heads, ws.slice(0, 2).join(' '), d.id);
    }
    for (const [text, ids] of heads) {
      if (ids.size >= SAME_FRAME_STUDENTS) out.push({ rule: 'W08', level: 'warn', reason: `${name} 문장이 같은 말로 시작합니다.`, ids: [...ids], text });
    }
  }
  return out;
}
