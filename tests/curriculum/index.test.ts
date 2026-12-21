import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { unitsOf, revisionFor } from '../../src/curriculum';
import { hasBanned } from '../../src/rules/bannedWords';

const gazette = join(dirname(fileURLToPath(import.meta.url)), '../../../../99_outputs/Subject-comments/2026-12-21_교육과정원문');

const BOOKS = [
  { subject: '수학', revision: '2022' as const, file: '2022/[별책8] 수학과 교육과정.txt', code: /\[(9수\d{2}-\d{2})\]/g },
  { subject: '과학', revision: '2022' as const, file: '2022/[별책9] 과학과 교육과정.txt', code: /\[(9과\d{2}-\d{2})\]/g },
  { subject: '한문', revision: '2022' as const, file: '2022/[별책17] 한문과 교육과정.txt', code: /\[(9한\d{2}-\d{2})\]/g },
];

const TAIL = ['으로부터', '에서', '으로', '에게', '까지', '부터', '와', '과', '을', '를', '이', '가', '은', '는', '의', '에', '로', '도'];

/** 짧은 이름의 낱말이 그 성취기준 문장 안에 있는지. 붙인 조사는 뺀다. */
function wordsFromSource(short: string, text: string): string[] {
  const flat = text.replace(/\s+/g, '');
  const missing: string[] = [];
  for (const token of short.split(/[^가-힣]+/).filter((t) => t.length >= 2)) {
    let stem = token;
    let found = false;
    while (stem.length >= 2) {
      if (flat.includes(stem)) {
        found = true;
        break;
      }
      const tail = TAIL.find((p) => stem.endsWith(p) && stem.length - p.length >= 2);
      if (!tail) break;
      stem = stem.slice(0, -tail.length);
    }
    if (!found) missing.push(token);
  }
  return missing;
}

describe('단원 자료', () => {
  it('개정이 시작되는 학년도를 가른다', () => {
    expect(revisionFor(1, 2024)).toBe('2015');
    expect(revisionFor(1, 2025)).toBe('2022');
    expect(revisionFor(2, 2025)).toBe('2015');
    expect(revisionFor(2, 2026)).toBe('2022');
    expect(revisionFor(3, 2026)).toBe('2015');
    expect(revisionFor(3, 2027)).toBe('2022');
  });

  it('없는 과목이나 개정은 없다', () => {
    expect(unitsOf('국어', '2022')).toBeNull();
    expect(unitsOf('수학', '2015')).toBeNull();
  });

  it.each(BOOKS)('$subject $revision 성취기준이 고시 원문과 맞다', ({ subject, revision, file, code }) => {
    const doc = unitsOf(subject, revision);
    expect(doc).not.toBeNull();
    if (!doc) return;
    expect(doc.source).toBe(file.split('/').pop());
    const raw = readFileSync(join(gazette, file), 'utf8');
    const flat = raw.replace(/\s+/g, '');
    const standards = doc.units.flatMap((u) => u.standards);
    const codes = standards.map((st) => st.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(new Set([...raw.matchAll(code)].map((m) => m[1])).size).toBe(codes.length);
    expect(doc.units.every((u) => u.standards.length > 0 && u.area && u.name)).toBe(true);
    for (const unit of doc.units) {
      expect(unit.id).toMatch(/^2022-.+-\d{2}-\d+$/);
      expect(unit.grade).toBeUndefined();
      expect(hasBanned(unit.area) || hasBanned(unit.name)).toBe(false);
      expect(flat.includes(unit.area.replace(/\s+/g, ''))).toBe(true);
      expect(flat.includes(unit.name.replace(/\s+/g, ''))).toBe(true);
      for (const st of unit.standards) {
        expect(st.short.length).toBeGreaterThan(0);
        expect(st.short.length).toBeLessThanOrEqual(20);
        expect(flat.includes(st.text.replace(/\s+/g, ''))).toBe(true);
        expect(wordsFromSource(st.short, st.text)).toEqual([]);
        expect(hasBanned([st.text, st.short, st.note ?? ''].join('\n'))).toBe(false);
      }
    }
  });
});
