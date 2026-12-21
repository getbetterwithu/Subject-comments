import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { unitsOf, revisionFor } from '../../src/curriculum';
import { GRADED, usualGrade } from '../../src/curriculum/grades';
import { TEMPLATES } from '../../src/forms/templates';
import { hasBanned } from '../../src/rules/bannedWords';

const gazette = join(dirname(fileURLToPath(import.meta.url)), '../../../../99_outputs/Subject-comments/2026-12-21_교육과정원문');

const BOOKS = [
  { subject: '수학', revision: '2022' as const, file: '2022/[별책8] 수학과 교육과정.txt', code: /\[(9수\d{2}-\d{2})\]/g },
  { subject: '과학', revision: '2022' as const, file: '2022/[별책9] 과학과 교육과정.txt', code: /\[(9과\d{2}-\d{2})\]/g },
  { subject: '한문', revision: '2022' as const, file: '2022/[별책17] 한문과 교육과정.txt', code: /\[(9한\d{2}-\d{2})\]/g },
  { subject: '국어', revision: '2022' as const, file: '2022/[별책5] 국어과 교육과정.txt', code: /\[(9국\d{2}-\d{2})\]/g },
  { subject: '도덕', revision: '2022' as const, file: '2022/[별책6] 도덕과 교육과정.txt', code: /\[(9도\d{2}-\d{2})\]/g },
  { subject: '사회', revision: '2022' as const, file: '2022/[별책7] 사회과 교육과정.txt', code: /\[(9사\([^)]+\)\d{2}-\d{2})\]/g },
  { subject: '역사', revision: '2022' as const, file: '2022/[별책7] 사회과 교육과정.txt', code: /\[(9역\d{2}-\d{2})\]/g },
  { subject: '영어', revision: '2022' as const, file: '2022/[별책14] 영어과 교육과정.txt', code: /\[(9영\d{2}-\d{2})\]/g },
  { subject: '음악', revision: '2022' as const, file: '2022/[별책12] 음악과 교육과정.txt', code: /\[(9음\d{2}-\d{2})\]/g },
  { subject: '미술', revision: '2022' as const, file: '2022/[별책13] 미술과 교육과정.txt', code: /\[(9미\d{2}-\d{2})\]/g },
  { subject: '체육', revision: '2022' as const, file: '2022/[별책11] 체육과 교육과정.txt', code: /\[(9체\d{2}-\d{2})\]/g },
  { subject: '기술가정', revision: '2022' as const, file: '2022/[별책10] 실과(기술가정)정보과 교육과정(제2022-33호).txt', code: /\[(9기가\d{2}-\d{2})\]/g },
  { subject: '정보', revision: '2022' as const, file: '2022/[별책10] 실과(기술가정)정보과 교육과정(제2022-33호).txt', code: /\[(9정\d{2}-\d{2})\]/g },
  { subject: '진로', revision: '2022' as const, file: '2022/[별책18] 중학교 선택 교과 교육과정.txt', code: /\[(9진로\d{2}-\d{2})\]/g },
];

/** 원문과 비교할 글: 빈칸을 빼고 가운뎃점 글자만 맞춤 */
const flatten = (s: string): string => s.replace(/\s+/g, '').replace(/[･⋅]/g, '·');

const TAIL = ['으로부터', '에서', '으로', '에게', '까지', '부터', '와', '과', '을', '를', '이', '가', '은', '는', '의', '에', '로', '도'];

/** 짧은 이름의 낱말이 그 성취기준 문장 안에 있는지. 붙인 조사는 뺀다. */
function wordsFromSource(short: string, text: string): string[] {
  const flat = text.replace(/\s+/g, '');
  const missing: string[] = [];
  for (const token of short.split(/[^가-힣]+/).filter((t) => t.length >= 2 && !(t === '읽기' && /읽[는고을]/.test(text)))) {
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
    expect(unitsOf('보건', '2022')).toBeNull();
  });

  const COUNTS = {
    '2022': { 과학: 87, 국어: 51, 기술가정: 52, 도덕: 22, 미술: 13, 사회: 74, 수학: 60, 역사: 40, 영어: 21, 음악: 13, 정보: 25, 진로: 14, 체육: 51, 한문: 12 },
    '2015': { 과학: 92, 국어: 51, 기술가정: 54, 도덕: 23, 미술: 15, 사회: 74, 수학: 61, 역사: 45, 영어: 34, 음악: 11, 정보: 17, 진로: 18, 체육: 54, 한문: 19 },
  };
  it.each(['2022', '2015'] as const)('%s 개정은 14과목이 다 있고 성취기준 개수가 원문에서 센 것과 같다', (revision) => {
    for (const [subject, n] of Object.entries(COUNTS[revision])) {
      const all = unitsOf(subject, revision)!.units.flatMap((u) => u.standards);
      expect([subject, all.length, new Set(all.map((x) => x.code)).size]).toEqual([subject, n, n]);
      expect(all.filter((x) => !x.text || !x.short || x.short.length > 20 || hasBanned(x.short))).toEqual([]);
    }
  });

  it.each(['2022', '2015'] as const)('%s 개정 자료의 가운뎃점은 한 글자다', (revision) => {
    for (const { subject } of TEMPLATES) expect([subject, JSON.stringify(unitsOf(subject, revision)).match(/[･⋅‧・ㆍ∙]/g)]).toEqual([subject, null]);
  });
  it('문항 자료의 가운뎃점은 한 글자다', () => {
    const files = import.meta.glob<string>('../../src/curriculum/activities/*.json', { query: '?raw', import: 'default', eager: true });
    expect(Object.keys(files).length).toBeGreaterThan(0);
    for (const [name, text] of Object.entries(files)) expect([name, text.match(/[･⋅‧・ㆍ∙]/g)]).toEqual([name, null]);
  });

  it('수학·과학은 모든 단원이 정확히 한 학년에 들어가고, 다른 과목은 학년을 나누지 않는다', () => {
    for (const revision of ['2022', '2015'] as const) for (const { subject } of TEMPLATES) {
      const ids = unitsOf(subject, revision)!.units.map((u) => u.id);
      const graded = GRADED[`${revision}-${subject}`];
      if (subject !== '수학' && subject !== '과학') { expect(graded).toBeUndefined(); continue; }
      expect(graded!.flat().sort()).toEqual([...ids].sort());
      expect(ids.every((id) => usualGrade(id))).toBe(true);
    }
    expect([usualGrade('2022-수학-02-10'), usualGrade('2022-수학-03-8'), usualGrade('2015-수학-02-3'), usualGrade('2022-국어-01-1')]).toEqual([3, 3, 2, undefined]);
  });

  // 고시 원문은 레포 밖에 있어, 없는 컴퓨터에서는 건너뜀
  it.skipIf(!existsSync(gazette)).each(BOOKS)('$subject $revision 성취기준이 고시 원문과 맞다', ({ subject, revision, file, code }) => {
    const doc = unitsOf(subject, revision);
    expect(doc).not.toBeNull();
    if (!doc) return;
    expect(doc.source).toBe(file.split('/').pop());
    const raw = readFileSync(join(gazette, file), 'utf8');
    const flat = flatten(raw);
    const standards = doc.units.flatMap((u) => u.standards);
    const codes = standards.map((st) => st.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(new Set([...raw.matchAll(code)].map((m) => m[1])).size).toBe(codes.length);
    expect(doc.units.every((u) => u.standards.length > 0 && u.area && u.name)).toBe(true);
    for (const unit of doc.units) {
      expect(unit.id).toMatch(new RegExp(`^${revision}-.+-\\d{2}-\\d+$`));
      expect(unit.grade).toBeUndefined();
      expect(hasBanned(unit.area) || hasBanned(unit.name)).toBe(false);
      expect(flat.includes(flatten(unit.area))).toBe(true);
      expect(flat.includes(flatten(unit.name))).toBe(true);
      for (const st of unit.standards) {
        expect(st.short.length).toBeGreaterThan(0);
        expect(st.short.length).toBeLessThanOrEqual(20);
        expect(flat.includes(flatten(st.text))).toBe(true);
        expect(wordsFromSource(st.short, st.text)).toEqual([]);
        expect(hasBanned([st.text, st.short, st.note ?? ''].join('\n'))).toBe(false);
      }
    }
  });
});
