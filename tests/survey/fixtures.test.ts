// 합성 설문 모음 전부로 판별 시험: 학번·이름 칸을 놓치지 않는지(놓치면 「확인 필요」), 메타가 문항으로 새지 않는지, 문항 번호 유지.
import { describe, it, expect } from 'vitest';
import { parseSurveyFile, detectSurvey, buildColumnRoleQuery, IDENTITY_ROLES } from '../../src/survey';
import { FIXTURES, fixtureFile, fixtureSecrets } from './fixtures';

describe.each(FIXTURES.map((f) => [f.id, f] as const))('합성 설문 %s', (_id, f) => {
  const table = parseSurveyFile(fixtureFile(f));
  const s = detectSurvey(table);
  const role = (title: string) => s.columns.find((c) => c.title === title)?.role;

  it(`${f.label}: 시트·제목 줄`, () => {
    if (f.expect.sheet) expect(table.sheetName).toBe(f.expect.sheet);
    if (f.expect.headerRow !== undefined) expect(table.headerRow).toBe(f.expect.headerRow);
    expect(table.headers.length).toBeGreaterThan(0);
  });

  it('메타 칸은 메타로, 문항으로 새지 않음', () => {
    for (const m of f.expect.meta) expect(role(m), m).toBe('meta');
    const qTitles = s.questions.map((q) => q.title);
    for (const m of f.expect.meta) expect(qTitles).not.toContain(m);
    // 문항 답에 날짜·이메일 모양이 대부분인 문항이 없어야 함
    for (const q of s.questions) {
      const vals = s.students.map((x) => x.answers[q.no]).filter(Boolean);
      const metaLike = vals.filter((v) => /^\d{4}[-./]|^\d{1,2}\/\d{1,2}\/\d{4}|@/.test(v)).length;
      expect(metaLike, q.title).toBeLessThan(Math.max(1, vals.length / 2));
    }
  });

  it('학번·이름 칸을 놓치지 않음(없으면 「확인 필요」)', () => {
    for (const [title, r] of Object.entries(f.expect.identity)) expect(role(title), title).toBe(r);
    if (f.expect.missingIdentity) {
      expect(s.missingIdentity).toBe(true);
      // 확인할 칸이 있어야 선생님·AI가 고를 수 있음
      expect((s.lowConfidenceCols ?? []).length + (s.unsureCols ?? []).length).toBeGreaterThan(0);
    } else {
      expect(s.missingIdentity).toBe(false);
      expect(s.columns.some((c) => IDENTITY_ROLES.includes(c.role))).toBe(true);
    }
  });

  it('문항 번호 유지, 학생마다 같은 번호로 답', () => {
    expect(s.questions.map((q) => q.no)).toEqual(f.expect.questionNos);
    expect(s.students.length).toBe(f.expect.students);
    for (const st of s.students) expect(Object.keys(st.answers).map(Number)).toEqual(f.expect.questionNos);
    if (f.expect.first) expect({ studentId: s.students[0].studentId, name: s.students[0].name }).toEqual(f.expect.first);
    // 번호가 겹치지 않음
    const nos = s.columns.filter((c) => c.no !== undefined).map((c) => c.no);
    expect(new Set(nos).size).toBe(nos.length);
  });

  it('객관식 표시', () => {
    expect(s.questions.filter((q) => q.choice).map((q) => q.no)).toEqual(f.expect.choiceNos ?? []);
  });

  it('칸마다 확신 정도가 있음', () => {
    for (const c of s.columns) expect(['high', 'low']).toContain(c.confidence);
  });

  it('AI에 보낼 칸 역할 질문에 이름·학번·이메일 원문이 없음', () => {
    const q = buildColumnRoleQuery(table, s);
    expect(q.columns.map((c) => c.col).sort()).toEqual([...(s.lowConfidenceCols ?? [])].sort());
    const text = JSON.stringify(q);
    for (const secret of fixtureSecrets(f)) expect(text.includes(secret), secret).toBe(false);
    for (const c of q.columns) expect(c.samples.length).toBeLessThanOrEqual(5);
  });
});
