import * as XLSX from 'xlsx';
import { niceBytes } from '../rules/check';

export interface SubjectRow {
  studentId: string;
  name: string;
  /** 최종 세특 */
  text: string;
}

export interface ClubRow {
  studentId: string;
  name: string;
  clubName: string;
  /** 최종 특기사항 */
  text: string;
}

export interface ExportInput {
  /** 과목명(파일 이름에 씀) */
  subjectName: string;
  subject?: SubjectRow[];
  club?: ClubRow[];
  /** 파일 이름 날짜(기본 오늘) */
  date?: Date;
}

const SUBJECT_HEAD = ['학번', '이름', '최종 세특', '바이트'];
const CLUB_HEAD = ['학번', '이름', '동아리명', '최종 특기사항', '바이트'];

function ymd(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
}

/** 「과목명_세특_20261216.xlsx」, 동아리는 「동아리명_동아리_20261216.xlsx」. 파일 이름에 못 쓰는 글자는 뺌 */
export function exportFileName(subjectName: string, date: Date = new Date(), club = false): string {
  const safe = subjectName.replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim() || (club ? '동아리' : '과목');
  return `${safe}_${club ? '동아리' : '세특'}_${ymd(date)}.xlsx`;
}

/** 엑셀 시트 이름(못 쓰는 글자 \ / ? * [ ] : 와 양끝 ' 제거, 31자 한도) */
export function exportSheetName(name: string, fallback = '과목'): string {
  const clean = name
    .replace(/[\\/?*[\]:\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^'+|'+$/g, '')
    .trim()
    .slice(0, 31)
    .trim()
    .replace(/^'+|'+$/g, '')
    .trim();
  return clean || fallback;
}

function byId<T extends { studentId: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => a.studentId.localeCompare(b.studentId, 'ko', { numeric: true }));
}

/** 엑셀 워크북 만들기(과목 탭, 동아리 탭은 자료가 있을 때만) */
export function buildWorkbook(input: ExportInput): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  if (input.subject && input.subject.length) {
    const aoa = [SUBJECT_HEAD, ...byId(input.subject).map((r) => [r.studentId, r.name, r.text, niceBytes(r.text)])];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [{ wch: 8 }, { wch: 8 }, { wch: 80 }, { wch: 7 }];
    XLSX.utils.book_append_sheet(wb, ws, exportSheetName(input.subjectName, '과목'));
  }
  if (input.club && input.club.length) {
    const aoa = [CLUB_HEAD, ...byId(input.club).map((r) => [r.studentId, r.name, r.clubName, r.text, niceBytes(r.text)])];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [{ wch: 8 }, { wch: 8 }, { wch: 14 }, { wch: 80 }, { wch: 7 }];
    const clubLabel = input.club[0]?.clubName || input.subjectName;
    let sheet = exportSheetName(clubLabel, '동아리');
    if (wb.SheetNames.includes(sheet)) sheet = exportSheetName(`${sheet} 동아리`, '동아리');
    XLSX.utils.book_append_sheet(wb, ws, sheet);
  }
  if (wb.SheetNames.length === 0) throw new Error('내보낼 결과가 없습니다.');
  return wb;
}

/** 자동 줄바꿈할 열 머리글 */
const WRAP_HEAD = new Set(['최종 세특', '최종 특기사항', '확인할 곳', '사유']);

/** 글을 열 너비(wch)에 넣을 때 예상 줄 수(한글·전각 글자는 두 칸으로 셈) */
export function wrappedLines(text: string, wch: number): number {
  if (!text) return 1;
  const usable = Math.max(8, wch - 2);
  let lines = 0;
  for (const part of text.split(/\r?\n/)) {
    let units = 0;
    let n = 1;
    for (const ch of part) {
      const w = (ch.codePointAt(0) ?? 0) > 0xff ? 2 : 1;
      if (units + w > usable) {
        n++;
        units = w;
      } else units += w;
    }
    lines += n;
  }
  return Math.max(1, lines);
}

function wrapSpecs(wb: XLSX.WorkBook): Map<string, { col: number; wch: number }[]> {
  const out = new Map<string, { col: number; wch: number }[]>();
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    if (!ws) continue;
    const range = XLSX.utils.decode_range(ws['!ref'] ?? 'A1');
    const cols: { col: number; wch: number }[] = [];
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cell = ws[XLSX.utils.encode_cell({ r: range.s.r, c })] as XLSX.CellObject | undefined;
      const head = cell && cell.v != null ? String(cell.v).trim() : '';
      if (!WRAP_HEAD.has(head)) continue;
      cols.push({ col: c, wch: ws['!cols']?.[c]?.wch ?? 80 });
    }
    if (cols.length) out.set(name, cols);
  }
  return out;
}

const unxml = (s: string): string =>
  s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** SheetJS 무료판은 셀 스타일을 쓰지 않으므로, 만든 파일을 다시 열어 styles.xml에 자동 줄바꿈 스타일을 더하고 대상 칸에 붙임 */
function applyWrapStyle(raw: Uint8Array, wrap: Map<string, { col: number; wch: number }[]>, sheetNames: string[]): Uint8Array {
  const cfb = XLSX.CFB.read(raw, { type: 'array' });
  const byPath = new Map<string, any>();
  for (let i = 0; i < cfb.FullPaths.length; i++) {
    const path = String(cfb.FullPaths[i] ?? '').replace(/^Root Entry\/?/, '');
    const f = cfb.FileIndex[i];
    if (path && f?.content) byPath.set(path, f);
  }
  const dec = new TextDecoder();
  const enc = new TextEncoder();
  const setText = (f: any, text: string): void => {
    f.content = enc.encode(text);
    f.size = f.content.length;
  };
  const stylesEntry = byPath.get('xl/styles.xml');
  if (!stylesEntry) return raw;
  const stylesXml = dec.decode(stylesEntry.content);
  const xfs = /<cellXfs\b([^>]*)>([\s\S]*?)<\/cellXfs>/.exec(stylesXml);
  if (!xfs) return raw;
  const count = Number(/\bcount="(\d+)"/.exec(xfs[1]!)![1]);
  const style = '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>';
  const nextXfs = xfs[0].replace(/\bcount="\d+"/, `count="${count + 1}"`).replace('</cellXfs>', `${style}</cellXfs>`);
  setText(stylesEntry, stylesXml.replace(xfs[0], nextXfs));

  const wbEntry = byPath.get('xl/workbook.xml');
  const relEntry = byPath.get('xl/_rels/workbook.xml.rels');
  const targets = new Map<string, string>();
  if (wbEntry && relEntry) {
    const rels = new Map<string, string>();
    for (const m of dec.decode(relEntry.content).matchAll(/<Relationship\b[^>]*>/g)) {
      const id = /\bId="([^"]+)"/.exec(m[0]!)?.[1];
      const target = /\bTarget="([^"]+)"/.exec(m[0]!)?.[1];
      if (id && target) rels.set(id, target);
    }
    for (const m of dec.decode(wbEntry.content).matchAll(/<sheet\b[^>]*>/g)) {
      const name = /\bname="([^"]*)"/.exec(m[0]!)?.[1];
      const rid = /\br:id="([^"]+)"/.exec(m[0]!)?.[1];
      const target = rid ? rels.get(rid) : undefined;
      if (name && target) targets.set(unxml(name), target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    }
  }
  const colNo = (letters: string): number => {
    let n = 0;
    for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  };
  for (const [name, cols] of wrap) {
    const path = targets.get(name) ?? `xl/worksheets/sheet${sheetNames.indexOf(name) + 1}.xml`;
    const entry = byPath.get(path);
    if (!entry) continue;
    const want = new Set(cols.map((c) => c.col));
    const xml = dec.decode(entry.content).replace(/<c\b([^>]*?)(\/?)>/g, (whole: string, attrs: string, close: string) => {
      const ref = /\br="([A-Z]+)(\d+)"/.exec(attrs);
      if (!ref || !want.has(colNo(ref[1]!)) || Number(ref[2]!) < 2) return whole;
      const next = /\bs="[^"]*"/.test(attrs) ? attrs.replace(/\bs="[^"]*"/, `s="${count}"`) : `${attrs} s="${count}"`;
      return `<c${next}${close}>`;
    });
    setText(entry, xml);
  }
  const out = XLSX.CFB.write(cfb, { type: 'array', fileType: 'zip', compression: true }) as Uint8Array | ArrayBuffer;
  return out instanceof Uint8Array ? out : new Uint8Array(out);
}

/** 워크북을 자동 줄바꿈·줄 높이와 함께 엑셀 파일 바이트로 씀 */
export function writeXlsx(wb: XLSX.WorkBook): Uint8Array {
  const wrap = wrapSpecs(wb);
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    const cols = wrap.get(name);
    if (!ws || !cols) continue;
    const range = XLSX.utils.decode_range(ws['!ref'] ?? 'A1');
    const rows = (ws['!rows'] ??= []);
    for (let r = range.s.r + 1; r <= range.e.r; r++) {
      const texts = cols.map((c) => {
        const cell = ws[XLSX.utils.encode_cell({ r, c: c.col })] as XLSX.CellObject | undefined;
        return cell && cell.v != null ? String(cell.v) : '';
      });
      if (!texts.some(Boolean)) continue;
      const lines = Math.max(...cols.map((c, i) => wrappedLines(texts[i]!, c.wch)));
      rows[r] = { ...(rows[r] ?? {}), hpt: Math.min(409, Math.max(18, lines * 15 + 4)) };
    }
  }
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true }) as ArrayBuffer;
  return applyWrapStyle(new Uint8Array(out), wrap, wb.SheetNames);
}

/** 엑셀 파일 바이트와 파일 이름. 화면에서 Blob으로 내려받기 */
export function exportXlsx(input: ExportInput): { fileName: string; data: Uint8Array } {
  const wb = buildWorkbook(input);
  return { fileName: exportFileName(input.subjectName, input.date, !input.subject?.length && !!input.club?.length), data: writeXlsx(wb) };
}
