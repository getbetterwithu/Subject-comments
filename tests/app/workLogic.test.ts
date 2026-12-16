import { describe, it, expect } from 'vitest';
import { emptyWork } from '../../src/app/store';
import { targetBytes, limitBytes } from '../../src/app/workLogic';
import type { Work } from '../../src/types';

function w(common: boolean, firstSemester = ''): Work {
  const x = emptyWork();
  x.survey = {
    fileName: 'a.xlsx',
    table: { sheetName: 's', sheetNames: ['s'], headers: [], rows: [] },
    detected: { columns: [], questions: [], students: [], missingIdentity: false },
    useQuestions: [],
    title: '과목',
    common,
    firstSemester,
  };
  return x;
}

describe('기본 분량', () => {
  it('일반 과목 1,500', () => {
    expect(targetBytes('subj', w(false))).toBe(1500);
    expect(limitBytes('subj', w(false))).toBe(1500);
  });
  it('공통과목: 1학기 세특이 없으면 750, 한도는 1,500', () => {
    expect(targetBytes('subj', w(true))).toBe(750);
    expect(limitBytes('subj', w(true))).toBe(1500);
  });
  it('공통과목: 1학기 세특이 있으면 1,500에서 뺀 남은 양', () => {
    const first = '가'.repeat(200); // 600바이트
    expect(targetBytes('subj', w(true, first))).toBe(900);
    expect(limitBytes('subj', w(true, first))).toBe(900);
    expect(targetBytes('subj', w(true, '가'.repeat(600)))).toBe(0);
  });
  it('동아리 1,500(공통과목 표시가 켜져 있어도)', () => {
    expect(targetBytes('club', w(false))).toBe(1500);
    expect(targetBytes('club', w(true))).toBe(1500);
  });
});
