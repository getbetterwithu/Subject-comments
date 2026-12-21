// 실제 설문 파일 시험의 공통 부분(tests/realSurvey.ts): 파일 자리 찾기와, 응답 수를 파일에서 읽기
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as XLSX from 'xlsx';
import { afterAll, describe, expect, it } from 'vitest';
import { realFile, responseRows } from '../realSurvey';

const dir = mkdtempSync(join(tmpdir(), 'real-survey-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const xlsxOf = (rows: unknown[][]): ArrayBuffer => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), '응답');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
};

describe('실제 설문 파일 자리와 응답 수', () => {
  it('SETEUK_REAL_DIR을 먼저 보고, 없으면 내려받기 폴더를 봄', () => {
    writeFileSync(join(dir, '가.xlsx'), '');
    expect(realFile('가.xlsx', { SETEUK_REAL_DIR: dir }, join(dir, '없는집'))).toBe(join(dir, '가.xlsx'));
    expect(realFile('가.xlsx', {}, join(dir, '없는집'))).toBeNull();
    expect(realFile('없는파일.xlsx', { SETEUK_REAL_DIR: dir }, dir)).toBeNull();
  });

  it('응답 수는 숫자로 박지 않고 파일의 비지 않은 줄을 셈(받은 때마다 다른 수)', () => {
    const head = ['응답일시', '참여자', '학번 이름', '느낀 점'];
    const row = (i: number) => ['2026-12-01', `p${i}`, `1010${i} 가나다`, '열심히 함'];
    expect(responseRows(xlsxOf([head, row(1), row(2), row(3)]))).toBe(3);
    expect(responseRows(xlsxOf([head, row(1), [], row(2)]))).toBe(2);
  });
});
