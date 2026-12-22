import * as XLSX from 'xlsx';
import type { SheetTable } from './types';

export interface ParseOptions {
  /** 읽을 시트 이름이나 위치(0부터). 없으면 응답이 가장 많아 보이는 시트(같으면 앞 시트) */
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

function sheetRows(ws: XLSX.WorkSheet): string[][] {
  const raw = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '', raw: true, blankrows: true });
  return raw.map((r) => r.map(cellText));
}

const filled = (r: string[]) => r.filter((c) => c.trim() !== '').length;
const DATE_LIKE = /^\d{1,4}[-./]\s?\d{1,2}[-./]\s?\d{1,4}/;

/**
 * 제목 줄 위치. 맨 위 설문 제목·출력일 같은 줄, 「학생 정보」처럼 몇 칸만 묶은 줄을 건너뛰고
 * 처음으로 칸이 넉넉히 찬(가장 넓은 줄의 80% 이상) 글자 줄을 고름. 못 찾으면 처음 비지 않은 줄.
 */
export function findHeaderRow(all: string[][]): number {
  const nonEmpty = all.map((r, i) => ({ r, i })).filter((x) => filled(x.r) > 0);
  if (nonEmpty.length === 0) return -1;
  const sample = nonEmpty.slice(0, 40);
  const maxW = Math.max(...sample.map((x) => filled(x.r)));
  const need = Math.max(2, Math.ceil(maxW * 0.8));
  for (const { r, i } of nonEmpty.slice(0, 15)) {
    const cells = r.map((c) => c.trim()).filter((c) => c !== '');
    if (cells.length < need) continue;
    // 값 줄(날짜·숫자가 대부분)은 제목 줄이 아님
    const valueLike = cells.filter((c) => DATE_LIKE.test(c) || /^-?\d+(\.\d+)?$/.test(c)).length;
    if (valueLike > cells.length / 2) continue;
    return i;
  }
  return nonEmpty[0].i;
}

/** 시트마다 응답이 얼마나 있는지(제목 줄 아래 두 칸 이상 찬 줄 수 × 제목 칸 수). 요약·통계 시트는 낮춤 */
function sheetScore(name: string, all: string[][]): number {
  const h = findHeaderRow(all);
  if (h < 0) return 0;
  const width = filled(all[h]);
  const body = all.slice(h + 1).filter((r) => filled(r) >= 2).length;
  const penalty = /요약|통계|차트|분석|summary|chart|stat/i.test(name) ? 0.1 : 1;
  return body * width * penalty;
}

/** 여러 시트 가운데 설문 응답이 들어 있을 시트 이름(같으면 앞 시트) */
export function chooseSheet(buf: ArrayBuffer): string {
  const wb = readWorkbook(buf);
  return pickSheet(wb);
}

function pickSheet(wb: XLSX.WorkBook): string {
  let best = wb.SheetNames[0];
  let bestScore = -1;
  for (const n of wb.SheetNames) {
    const sc = sheetScore(n, sheetRows(wb.Sheets[n]));
    if (sc > bestScore) {
      best = n;
      bestScore = sc;
    }
  }
  return best;
}

/** 엑셀(xlsx·xls)·CSV → 시트 표. 맨 위 제목·빈 줄은 건너뛰고, 빈 줄은 버림 */
export function parseSurveyFile(buf: ArrayBuffer, opts: ParseOptions = {}): SheetTable {
  const wb = readWorkbook(buf);
  if (wb.SheetNames.length === 0) throw new Error('시트가 없습니다.');
  let sheetName: string;
  if (typeof opts.sheet === 'number') {
    sheetName = wb.SheetNames[opts.sheet];
  } else if (typeof opts.sheet === 'string') {
    sheetName = opts.sheet;
  } else {
    sheetName = pickSheet(wb);
  }
  const ws = sheetName !== undefined ? wb.Sheets[sheetName] : undefined;
  if (!ws) throw new Error(`시트를 찾을 수 없습니다: ${String(opts.sheet)}`);

  return tableFromRows(sheetRows(ws), sheetName, wb.SheetNames.slice());
}

/**
 * 글자 표(맨 위 제목 줄 등 포함) → 시트 표. 파일과 구글 응답 시트(Sheets API의 values)가 같이 씀.
 * 맨 위 제목·빈 줄은 건너뛰고, 빈 줄은 버림
 */
export function tableFromRows(all: string[][], sheetName: string, sheetNames: string[] = [sheetName]): SheetTable {
  const headIdx = findHeaderRow(all);
  if (headIdx < 0) return { sheetName, sheetNames, headers: [], rows: [], headerRow: 0 };

  let headers = all[headIdx].map((h) => h.replace(/\s+/g, ' ').trim());
  // 뒤쪽 빈 제목 칸 정리(그 칸에 값이 있으면 남김)
  const body = all.slice(headIdx + 1).filter((r) => r.some((c) => c.trim() !== ''));
  let width = headers.length;
  for (const r of body) width = Math.max(width, r.length);
  const emptyCol = (i: number) =>
    (headers[i] ?? '') === '' && body.every((r) => (r[i] ?? '').trim() === '');
  while (width > 0 && emptyCol(width - 1)) width--;
  headers = Array.from({ length: width }, (_, i) => headers[i] ?? '');
  const rows = body.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''));
  return { sheetName, sheetNames, headers, rows, headerRow: headIdx };
}
