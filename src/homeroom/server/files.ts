import { inflateRawSync } from 'node:zlib';

// 구글 설문 응답 파일(.csv, .xlsx)을 표로 읽음. 엑셀 파일은 압축을 풀어 첫 시트의 글자만 꺼냄.

/** 선생님에게 그대로 보일 문장 */
export class FileError extends Error {}

const MAX_PART = 40 * 1024 * 1024;

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  const endCell = (): void => {
    rows.at(-1)!.push(cell);
    cell = '';
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"' && !cell) quoted = true;
    else if (ch === ',') endCell();
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      endCell();
      rows.push([]);
    } else cell += ch;
  }
  if (quoted) throw new FileError('CSV 파일이 중간에 끊겨 있습니다. 응답 파일을 다시 내려받아 주세요.');
  endCell();
  return rows;
}

/** 엑셀에서 저장한 CSV는 한국어 윈도우 글자표일 수 있음 */
function decodeText(data: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return new TextDecoder('euc-kr').decode(data);
  }
}

const broken = (): FileError => new FileError('엑셀 파일을 읽지 못했습니다. 파일을 엑셀에서 열어 .xlsx로 다시 저장하거나 CSV로 내려받아 주세요.');

function unzip(data: Buffer): (name: string) => string | null {
  let end = data.length - 22;
  while (end >= 0 && data.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw broken();
  const parts = new Map<string, { at: number; size: number; method: number }>();
  let p = data.readUInt32LE(end + 16);
  for (let i = data.readUInt16LE(end + 10); i > 0; i--) {
    if (data.readUInt32LE(p) !== 0x02014b50) throw broken();
    const [nameLen, extra, note] = [data.readUInt16LE(p + 28), data.readUInt16LE(p + 30), data.readUInt16LE(p + 32)];
    parts.set(data.toString('utf8', p + 46, p + 46 + nameLen), { at: data.readUInt32LE(p + 42), size: data.readUInt32LE(p + 20), method: data.readUInt16LE(p + 10) });
    p += 46 + nameLen + extra + note;
  }
  return (name) => {
    const f = parts.get(name);
    if (!f) return null;
    const from = f.at + 30 + data.readUInt16LE(f.at + 26) + data.readUInt16LE(f.at + 28);
    const raw = data.subarray(from, from + f.size);
    if (f.method === 0) return raw.toString('utf8');
    if (f.method !== 8) throw broken();
    return inflateRawSync(raw, { maxOutputLength: MAX_PART }).toString('utf8');
  };
}

const NAMED: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
const plain = (xml: string): string =>
  xml
    .replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, hex?: string, dec?: string, name?: string) =>
      name ? (NAMED[name] ?? m) : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(dec)),
    )
    .replace(/_x000D_/g, '');
/** <t> 안의 글만. 읽는 법(<rPh>)은 뺌 */
const textOf = (xml: string): string => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => plain(m[1]!)).join('');

function readXlsx(data: Buffer): string[][] {
  const part = unzip(data);
  const first = /<sheet\b[^>]*\br:id="([^"]+)"/.exec(part('xl/workbook.xml') ?? '')?.[1];
  const rel = [...(part('xl/_rels/workbook.xml.rels') ?? '').matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((r) => r.includes(`Id="${first}"`));
  const target = /\bTarget="([^"]+)"/.exec(rel ?? '')?.[1];
  const sheet = target && part(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
  if (!sheet) throw broken();
  const shared = [...(part('xl/sharedStrings.xml') ?? '').matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]!));
  return [...sheet.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)].map((r) => {
    const row: string[] = [];
    for (const c of (r[1] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = /\br="([A-Z]+)\d+"/.exec(c[1]!)?.[1];
      const col = ref ? [...ref].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : row.length;
      if (col > 200) continue;
      const type = /\bt="(\w+)"/.exec(c[1]!)?.[1];
      const value = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(c[2] ?? '')?.[1] ?? '';
      while (row.length < col) row.push('');
      row[col] = type === 's' ? (shared[Number(value)] ?? '') : type === 'inlineStr' ? textOf(c[2] ?? '') : plain(value);
    }
    return row;
  });
}

/** 빈 줄을 뺀 표. 첫 줄이 제목 */
export function readTable(name: string, data: Buffer): string[][] {
  if (data.length < 4) throw new FileError('빈 파일입니다. 응답 파일을 다시 골라 주세요.');
  let rows: string[][];
  if (data.readUInt16LE(0) === 0x4b50) {
    try {
      rows = readXlsx(data);
    } catch (e) {
      throw e instanceof FileError ? e : broken();
    }
  } else if (/\.xls$/i.test(name) || data.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))) {
    throw new FileError('옛 엑셀 파일(.xls)은 바로 읽지 못합니다. 엑셀에서 「다른 이름으로 저장」을 눌러 .xlsx로 저장한 뒤 올려 주세요.');
  } else if (/\.csv$/i.test(name)) rows = parseCsv(decodeText(data).replace(/^\uFEFF/, ''));
  else throw new FileError('.xlsx나 .csv 파일만 올릴 수 있습니다.');
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean));
}
