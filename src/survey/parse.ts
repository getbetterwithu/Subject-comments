import * as XLSX from 'xlsx';
import type { SheetTable } from './types';

export interface ParseOptions {
  /** 읽을 시트 이름이나 위치(0부터). 없으면 첫 시트 */
  sheet?: string | number;
}

function isZip(b: Uint8Array): boolean {
  return b.length > 3 && b[0] === 0x50 && b[1] === 0x4b; // PK (xlsx)
}

function isOle(b: Uint8Array): boolean {
  return b.length > 7 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0; // xls
}

/** CSV 바이트를 글자로. UTF-8이 깨지면 EUC-KR(엑셀 한글 CSV)로 다시 읽음 */
export function decodeCsv(bytes: Uint8Array): string {
  let text = new TextDecoder('utf-8').decode(bytes);
  if (text.includes('�')) {
    try {
      text = new TextDecoder('euc-kr').decode(bytes);
    } catch {
      /* euc-kr을 못 쓰는 환경이면 utf-8 결과 그대로 */
    }
  }
  return text.replace(/^﻿/, '');
}

function readWorkbook(buf: ArrayBuffer): XLSX.WorkBook {
  const bytes = new Uint8Array(buf);
  if (isZip(bytes) || isOle(bytes)) {
    return XLSX.read(bytes, { type: 'array', cellDates: true });
  }
  return XLSX.read(decodeCsv(bytes), { type: 'string', raw: true });
}

/** 파일 안 시트 이름 목록 */
export function listSheets(buf: ArrayBuffer): string[] {
  return readWorkbook(buf).SheetNames.slice();
}

function cellText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) {
    const p = (n: number) => String(n).padStart(2, '0');
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())} ${p(v.getHours())}:${p(v.getMinutes())}:${p(v.getSeconds())}`;
  }
  return String(v).replace(/\r\n?/g, '\n');
}

/** 엑셀(xlsx·xls)·CSV → 시트 표. 빈 줄은 버림 */
export function parseSurveyFile(buf: ArrayBuffer, opts: ParseOptions = {}): SheetTable {
  const wb = readWorkbook(buf);
  if (wb.SheetNames.length === 0) throw new Error('시트가 없습니다.');
  let sheetName: string;
  if (typeof opts.sheet === 'number') {
    sheetName = wb.SheetNames[opts.sheet];
  } else if (typeof opts.sheet === 'string') {
    sheetName = opts.sheet;
  } else {
    sheetName = wb.SheetNames[0];
  }
  const ws = sheetName !== undefined ? wb.Sheets[sheetName] : undefined;
  if (!ws) throw new Error(`시트를 찾을 수 없습니다: ${String(opts.sheet)}`);

  const raw = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '', raw: true, blankrows: false });
  const all = raw.map((r) => r.map(cellText));
  // 제목 줄: 처음으로 비어 있지 않은 줄
  const headIdx = all.findIndex((r) => r.some((c) => c.trim() !== ''));
  if (headIdx < 0) return { sheetName, sheetNames: wb.SheetNames.slice(), headers: [], rows: [] };

  let headers = all[headIdx].map((h) => h.trim());
  // 뒤쪽 빈 제목 칸 정리(그 칸에 값이 있으면 남김)
  const body = all.slice(headIdx + 1).filter((r) => r.some((c) => c.trim() !== ''));
  let width = headers.length;
  for (const r of body) width = Math.max(width, r.length);
  const emptyCol = (i: number) =>
    (headers[i] ?? '') === '' && body.every((r) => (r[i] ?? '').trim() === '');
  while (width > 0 && emptyCol(width - 1)) width--;
  headers = Array.from({ length: width }, (_, i) => headers[i] ?? '');
  const rows = body.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''));
  return { sheetName, sheetNames: wb.SheetNames.slice(), headers, rows };
}
