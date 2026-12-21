import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { exportXlsx, exportFileName } from '../../src/export/xlsx';

describe('내보내기', () => {
  it('파일 이름', () => {
    expect(exportFileName('통합과학', new Date(2026, 11, 16))).toBe('통합과학_세특_20261216.xlsx');
    expect(exportFileName('물리/화학?', new Date(2026, 0, 2))).toBe('물리 화학_세특_20260102.xlsx');
    expect(exportFileName('방송반', new Date(2026, 11, 16), true)).toBe('방송반_동아리_20261216.xlsx');
  });
  it('동아리 탭만 내보내면 파일 이름에 「동아리」', () => {
    const { fileName } = exportXlsx({
      subjectName: '방송반',
      date: new Date(2026, 11, 16),
      club: [{ studentId: '10301', name: '박마바', clubName: '방송반', text: '촬영함.' }],
    });
    expect(fileName).toBe('방송반_동아리_20261216.xlsx');
  });
  it('과목·동아리 탭', () => {
    const { fileName, data } = exportXlsx({
      subjectName: '통합과학',
      date: new Date(2026, 11, 16),
      subject: [
        { studentId: '10202', name: '이다라', text: '실험함.' },
        { studentId: '10201', name: '김가나', text: '탐구함.\n발표함.' },
      ],
      club: [{ studentId: '10301', name: '박마바', clubName: '방송반', text: '촬영함.' }],
    });
    expect(fileName).toBe('통합과학_세특_20261216.xlsx');
    const wb = XLSX.read(data, { type: 'array' });
    expect(wb.SheetNames).toEqual(['통합과학', '방송반']);
    const s = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['통합과학'], { header: 1 });
    expect(s[0]).toEqual(['학번', '이름', '최종 세특', '바이트']);
    expect(s[1]).toEqual(['10201', '김가나', '탐구함.\n발표함.', 21]);
    const c = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['방송반'], { header: 1 });
    expect(c[0]).toEqual(['학번', '이름', '동아리명', '최종 특기사항', '바이트']);
    expect(c[1]).toEqual(['10301', '박마바', '방송반', '촬영함.', 10]);
  });
  it('빈 결과는 오류', () => {
    expect(() => exportXlsx({ subjectName: 'x' })).toThrow();
  });
});
