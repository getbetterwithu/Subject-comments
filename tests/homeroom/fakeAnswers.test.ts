// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { prepareForAi, type PrepareResult } from '../../src/homeroom';
import { DEFAULTS } from '../../src/homeroom/ai/knowledge';
import { readTable } from '../../src/homeroom/server/files';
import { readResponses } from '../../src/homeroom/server/survey';

// tests/fixtures/fake-answers.csv는 시험용으로 지어낸 학생 20명의 새 8문항(학번·이름 + 6문항) 응답. 실제 학생 자료가 아님.

const raw = readFileSync(new URL('./fixtures/fake-answers.csv', import.meta.url));
const table = readTable('fake-answers.csv', raw);
const parsed = readResponses(table, DEFAULTS.survey);
const roster = parsed.students.map((s, i) => ({ id: `s${i}`, name: s.name, studentNo: s.no }));
const results = new Map<string, PrepareResult>(
  parsed.students.map((s, i) => [
    s.no,
    prepareForAi({
      roster,
      selfId: `s${i}`,
      items: Object.entries(s.answers).map(([id, text]) => ({ id, text, selected: false })),
    }),
  ]),
);

it('20명, 8칸(학번·이름·문항 6개)으로 읽히고 제목 불일치 알림이 없음', () => {
  expect(table[0]).toHaveLength(8);
  expect(table.slice(1)).toHaveLength(20);
  expect(parsed.students).toHaveLength(20);
  expect(table.slice(1).every((r) => r.length === 8)).toBe(true);
  expect(parsed.notices.join()).not.toContain('차례대로');
  expect(parsed.notices.join()).not.toContain('이름 열이 없어');
});

it('교과 수업·대회·막는 표현이 없음', () => {
  const allText = parsed.students.flatMap((s) => Object.values(s.answers)).join('\n');
  expect(allText).not.toMatch(/대회|수행평가|조리\s*실습|뜀틀|실험\s*보고서|\uACAC\uC8FC|\uAE4C\uB2ED/);
  const blocks = [...results].flatMap(([no, r]) =>
    r.items.flatMap((x) => x.findings.filter((f) => f.level === 'block').map((f) => `${no}-${x.id}:${f.rule}:${f.text}`)),
  );
  expect(blocks).toEqual([]);
});

it('짧은 답·빈 답·채우기 답이 섞여 있음', () => {
  const answers = parsed.students.map((s) => s.answers);
  const flat = answers.flatMap((a) => Object.values(a));
  // 빈 답이 있는 학생
  expect(answers.some((a) => Object.keys(a).length === 0)).toBe(false);
  expect(answers.some((a) => Object.keys(a).length <= 2)).toBe(true);
  expect(answers.some((a) => Object.keys(a).length === 6)).toBe(true);
  // 짧은 답
  expect(flat.some((t) => t.trim().length > 0 && t.trim().length <= 10)).toBe(true);
  // 채우기 답
  expect(flat.some((t) => ['없음', 'ㅇㅇ', '딱히 없음', '모름', '기억 안 남', '잘 모름', '그냥 열심히 함'].includes(t.trim()))).toBe(true);
  // 1인 1역(q1)에도 빈 답·채우기 답이 섞임
  expect(parsed.students.some((s) => !s.answers.q1)).toBe(true);
  expect(parsed.students.some((s) => s.answers.q1 === '없음')).toBe(true);
});
