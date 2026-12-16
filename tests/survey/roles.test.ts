import { describe, it, expect } from 'vitest';
import {
  parseSurveyFile, detectSurvey, applyColumnRoles, applyAiColumnRoles, buildColumnRoleQuery, maskSample,
  composeStudentId, findHeaderRow, isChoiceColumn,
} from '../../src/survey';
import type { SheetTable } from '../../src/survey';
import { FIXTURES, fixtureFile } from './fixtures';

const fx = (id: string) => {
  const f = FIXTURES.find((x) => x.id === id)!;
  const table = parseSurveyFile(fixtureFile(f));
  return { table, s: detectSurvey(table) };
};

function t(headers: string[], rows: string[][]): SheetTable {
  return { sheetName: 'S', sheetNames: ['S'], headers, rows };
}

describe('작은 함수', () => {
  it('학년·반·번호 → 학번', () => {
    expect(composeStudentId('1', '2', '3')).toBe('10203');
    expect(composeStudentId('2학년', '11반', '25번')).toBe('21125');
    expect(composeStudentId('', '3', '15')).toBe('0315');
    expect(composeStudentId('1', '', '3')).toBe('');
  });

  it('제목 줄 찾기: 제목·출력일·묶음 줄 건너뜀', () => {
    expect(findHeaderRow([['설문 결과'], [], ['학생 정보', '', '', '응답'], ['학년', '반', '번호', '소감'], ['1', '2', '3', '좋음']])).toBe(3);
    expect(findHeaderRow([['학번 이름', '소감'], ['10201 김가나', '좋음']])).toBe(0);
    expect(findHeaderRow([])).toBe(-1);
  });

  it('객관식 판별', () => {
    expect(isChoiceColumn(['예', '아니오', '예', '예', '아니오'])).toBe(true);
    expect(isChoiceColumn(['가, 나', '나', '가, 다', '다, 나', '가'])).toBe(true);
    expect(isChoiceColumn(['실험이 재미있었다', '토론이 좋았다', '발표가 어려웠다', '모둠 활동이 즐거웠다'])).toBe(false);
    expect(isChoiceColumn(['예', '예'])).toBe(false); // 답이 너무 적음
  });

  it('값 가리기: 이메일·네 자리 이상 숫자·이름', () => {
    expect(maskSample('s10201@example.school', [])).toBe('○○○@○○○');
    expect(maskSample('10201 김가나', ['김가나'])).toBe('##### ○○○');
    expect(maskSample('박마바', [])).toBe('○○○'); // 명단에 없어도 짧은 값의 흔한 성 + 이름
    expect(maskSample('매우 만족', [])).toBe('매우 만족');
    expect(maskSample('3', [])).toBe('3'); // 반·번호 같은 작은 수는 그대로
    expect(maskSample('가'.repeat(80), [], 60)).toHaveLength(61);
  });
});

describe('applyColumnRoles: 선생님이 칸 역할을 바꾸면 다시 계산', () => {
  it('「누구」 칸을 이름으로 바꾸면 학번·이름 칸을 찾음, 뒤 문항 번호 유지', () => {
    const { table, s } = fx('unclear-header');
    expect(s.missingIdentity).toBe(true);
    const col = s.columns.find((c) => c.title === '누구')!;
    expect(col.confidence).toBe('low');
    const s2 = applyColumnRoles(table, s, { [col.col]: 'name' });
    expect(s2.missingIdentity).toBe(false);
    expect(s2.students[0].name).toBe('김가나');
    expect(s2.questions.map((q) => q.no)).toEqual([2]);
    const c2 = s2.columns.find((c) => c.col === col.col)!;
    expect(c2).toMatchObject({ role: 'name', confidence: 'high', source: 'teacher' });
    // 원래 결과는 그대로(순수 함수)
    expect(s.columns.find((c) => c.col === col.col)!.role).toBe('question');
  });

  it('문항을 제외해도 다른 문항 번호는 그대로', () => {
    const { table, s } = fx('choice-mixed');
    const q3 = s.questions.find((q) => q.no === 3)!;
    const s2 = applyColumnRoles(table, s, { [q3.col]: 'exclude' });
    expect(s2.questions.map((q) => q.no)).toEqual([2, 4, 5]);
    expect(Object.keys(s2.students[0].answers).map(Number)).toEqual([2, 4, 5]);
  });

  it('메타 칸을 제외로 바꾸면 메타 그대로(번호가 밀리지 않음)', () => {
    const { table, s } = fx('google');
    const meta = s.columns.find((c) => c.title === '이메일 주소')!;
    const s2 = applyColumnRoles(table, s, { [meta.col]: 'exclude' });
    expect(s2.columns.find((c) => c.col === meta.col)!.role).toBe('meta');
    expect(s2.questions.map((q) => q.no)).toEqual([3, 4, 5]);
  });

  it('객관식 표시를 바꾸고, 학번 칸을 문항으로 돌리면 학번·이름 칸이 사라져 확인 필요', () => {
    const { table, s } = fx('google');
    const q5 = s.questions.find((q) => q.no === 5)!;
    const s2 = applyColumnRoles(table, s, { [q5.col]: { role: 'question', choice: false } });
    expect(s2.questions.find((q) => q.no === 5)!.choice).toBeUndefined();
    const idc = s.columns.find((c) => c.role === 'id')!;
    const namec = s.columns.find((c) => c.role === 'name')!;
    const s3 = applyColumnRoles(table, s, { [idc.col]: 'question', [namec.col]: 'exclude' });
    expect(s3.missingIdentity).toBe(true);
    expect(s3.questions.map((q) => q.no)).toEqual([1, 3, 4, 5]);
  });

  it('학년·반·번호를 합쳐 학번', () => {
    const { s } = fx('riro');
    expect(s.students.map((x) => x.studentId)).toEqual(['20311', '20312', '20313', '20314', '20315', '20316']);
    expect(s.studentsWithoutId).toBe(0);
  });
});

describe('AI 칸 역할 질문과 답 반영', () => {
  const table = t(
    ['응답일시', '누구', '확인', '느낀 점'],
    [
      ['2026-12-01 10:00', '김가나', '1', '실험에서 지시약 색이 바뀌는 것이 신기했다'],
      ['2026-12-01 10:01', '이다라', '2', '모둠 발표를 준비하며 자료를 정리했다'],
      ['2026-12-01 10:02', '박마바', '3', '변인 통제를 처음 제대로 해 보았다'],
      ['2026-12-01 10:03', '최사아', '4', '회로를 꾸며 전류를 재 보았다'],
    ],
  );
  const s = detectSurvey(table);

  it('확신 낮은 칸만, 제목과 가린 값 3~5개', () => {
    const q = buildColumnRoleQuery(table, s);
    expect(q.columns.map((c) => c.title)).toEqual(['누구', '확인']);
    const who = q.columns[0];
    expect(who.samples.length).toBeGreaterThanOrEqual(3);
    expect(who.samples.length).toBeLessThanOrEqual(5);
    expect(who.samples.every((v) => /^○+$/.test(v))).toBe(true);
    expect(who).toMatchObject({ current: 'question', filled: 4, distinct: 4 });
    expect(q.allTitles).toEqual(['응답일시', '누구', '확인', '느낀 점']);
    expect(buildColumnRoleQuery(table, s, { samples: 3 }).columns[0].samples).toHaveLength(3);
  });

  it('AI 답: 확신 높은 답만 반영, 묻지 않은 칸·알 수 없는 낱말은 무시', () => {
    const q = buildColumnRoleQuery(table, s);
    const s2 = applyAiColumnRoles(table, s, {
      columns: [
        { col: 1, role: 'name', confidence: 'high' },
        { col: 2, role: 'meta', confidence: 'low' },
        { col: 3, role: 'exclude', confidence: 'high' }, // 묻지 않은 칸
        { col: 0, role: 'teacher' as never, confidence: 'high' },
      ],
    }, q);
    expect(s2.columns[1]).toMatchObject({ role: 'name', source: 'ai', confidence: 'high' });
    expect(s2.columns[2]).toMatchObject({ role: 'question', confidence: 'low' });
    expect(s2.columns[3].role).toBe('question');
    expect(s2.missingIdentity).toBe(false);
    // 선생님이 정한 칸은 AI가 바꾸지 않음
    const s3 = applyColumnRoles(table, s, { 1: 'question' });
    const s4 = applyAiColumnRoles(table, s3, { columns: [{ col: 1, role: 'name', confidence: 'high' }] });
    expect(s4.columns[1].role).toBe('question');
    // 선생님이 정한 칸은 다시 묻지 않음
    expect(buildColumnRoleQuery(table, s3).columns.map((c) => c.col)).toEqual([2]);
  });

  it('객관식 답 → 문항 + 객관식 표시', () => {
    const s2 = applyAiColumnRoles(table, s, { columns: [{ col: 2, role: 'choice', confidence: 'high' }] });
    expect(s2.questions.find((q) => q.col === 2)!.choice).toBe(true);
  });
});
