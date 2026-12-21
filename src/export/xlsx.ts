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
    ws['!cols'] = [{ wch: 8 }, { wch: 8 }, { wch: 100 }, { wch: 7 }];
    XLSX.utils.book_append_sheet(wb, ws, exportSheetName(input.subjectName, '과목'));
  }
  if (input.club && input.club.length) {
    const aoa = [CLUB_HEAD, ...byId(input.club).map((r) => [r.studentId, r.name, r.clubName, r.text, niceBytes(r.text)])];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [{ wch: 8 }, { wch: 8 }, { wch: 14 }, { wch: 100 }, { wch: 7 }];
    const clubLabel = input.club[0]?.clubName || input.subjectName;
    let sheet = exportSheetName(clubLabel, '동아리');
    if (wb.SheetNames.includes(sheet)) sheet = exportSheetName(`${sheet} 동아리`, '동아리');
    XLSX.utils.book_append_sheet(wb, ws, sheet);
  }
  if (wb.SheetNames.length === 0) throw new Error('내보낼 결과가 없습니다.');
  return wb;
}

/** 엑셀 파일 바이트와 파일 이름. 화면에서 Blob으로 내려받기 */
export function exportXlsx(input: ExportInput): { fileName: string; data: Uint8Array } {
  const wb = buildWorkbook(input);
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true }) as ArrayBuffer;
  return { fileName: exportFileName(input.subjectName, input.date, !input.subject?.length && !!input.club?.length), data: new Uint8Array(out) };
}
