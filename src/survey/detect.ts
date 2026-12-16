import type { ColumnInfo, ColumnRole, DetectedSurvey, Question, SheetTable, StudentResponse } from './types';

/** 설문 도구가 넣는 칸 제목(네이버 폼·구글 설문·MS Forms·카카오 톡파일 설문 등) */
const META_HEADER =
  /^(응답\s*일시|응답\s*시간|응답\s*시각|제출\s*(일시|시간|시각)|작성\s*(일시|시간)|타임스탬프|timestamp|참여자(\s*번호)?|응답자(\s*번호)?|응답\s*번호|이메일(\s*주소)?|e-?mail(\s*address)?|메일|점수|총점|score|시작\s*시간|완료\s*시간|마지막\s*수정\s*시간|id|no\.?|번호|순번)$/i;

const DATETIME_VALUE = /^\d{4}[-./]\s?\d{1,2}[-./]\s?\d{1,2}\.?(\s+(오전|오후)?\s*\d{1,2}:\d{2}(:\d{2})?)?$/;

const ID_RE = /\d{4,6}/;
const NAME_RE = /[가-힣]{2,5}/;
/** 「10201 홍길동」「10201홍길동」「10201-홍길동」「홍길동 10201」 */
const ID_NAME_RE = /^\s*(?:(\d{4,6})\s*[-_.,/]?\s*([가-힣]{2,5})|([가-힣]{2,5})\s*[-_.,/]?\s*(\d{4,6}))\s*$/;

/** 짧은 답으로 보는 길이(글자) */
export const SHORT_ANSWER_MAX_LEN = 5;
/** 이 비율 이상의 답이 짧으면 짧은 답 문항 */
export const SHORT_ANSWER_RATIO = 0.8;

/** 제목 끝 「(*)」「*」 제거 */
export function cleanTitle(header: string): string {
  return header.replace(/\s*(\(\s*\*\s*\)|\*)\s*$/, '').trim();
}

/** 「10201 홍길동」 → { studentId: '10201', name: '홍길동' }. 못 나누면 숫자·한글을 따로 찾음 */
export function splitIdName(value: string): { studentId: string; name: string } {
  const v = value.trim();
  const m = ID_NAME_RE.exec(v);
  if (m) {
    return m[1] ? { studentId: m[1], name: m[2] } : { studentId: m[4], name: m[3] };
  }
  const id = ID_RE.exec(v)?.[0] ?? '';
  const name = NAME_RE.exec(v.replace(/학번|이름|성명/g, ''))?.[0] ?? '';
  return { studentId: id, name };
}

function nonEmpty(values: string[]): string[] {
  return values.map((v) => v.trim()).filter((v) => v !== '');
}

function ratio(values: string[], test: (v: string) => boolean): number {
  const xs = nonEmpty(values);
  if (xs.length === 0) return 0;
  return xs.filter(test).length / xs.length;
}

function isMetaColumn(header: string, values: string[]): boolean {
  const h = cleanTitle(header);
  if (META_HEADER.test(h)) return true;
  if (/학번|이름|성명/.test(h)) return false;
  const xs = nonEmpty(values);
  if (xs.length === 0) return h === '';
  if (ratio(xs, (v) => DATETIME_VALUE.test(v)) >= 0.95) return true;
  // 1, 2, 3 … 처럼 줄 번호만 있는 칸
  const nums = xs.map((v) => Number(v));
  if (nums.every((n) => Number.isInteger(n)) && h === '') return true;
  return false;
}

function identityRole(header: string, values: string[]): ColumnRole | null {
  const h = cleanTitle(header);
  const hasId = /학번/.test(h);
  const hasName = /이름|성명/.test(h);
  if (hasId && hasName) return 'idName';
  if (hasId) return ratio(values, (v) => ID_NAME_RE.test(v)) >= 0.7 ? 'idName' : 'id';
  if (hasName && h.length <= 30) {
    if (ratio(values, (v) => ID_NAME_RE.test(v)) >= 0.7) return 'idName';
    if (ratio(values, (v) => /^[가-힣]{2,5}$/.test(v)) >= 0.7) return 'name';
  }
  return null;
}

function isShortQuestion(values: string[]): boolean {
  const xs = nonEmpty(values);
  if (xs.length === 0) return false;
  return ratio(xs, (v) => [...v].length <= SHORT_ANSWER_MAX_LEN) >= SHORT_ANSWER_RATIO;
}

/** 시트 표 → 칸 역할, 문항(원래 번호 유지), 학생별 답 */
export function detectSurvey(table: SheetTable): DetectedSurvey {
  const colValues = (c: number) => table.rows.map((r) => r[c] ?? '');
  const columns: ColumnInfo[] = [];
  let no = 0;
  let identitySeen = false;

  table.headers.forEach((header, col) => {
    const values = colValues(col);
    const title = cleanTitle(header);
    if (isMetaColumn(header, values)) {
      columns.push({ col, header, title, role: 'meta' });
      return;
    }
    no += 1;
    let role: ColumnRole = 'question';
    const idRole = identityRole(header, values);
    if (idRole) {
      role = idRole;
      identitySeen = true;
    } else if (!identitySeen && ratio(values, (v) => ID_NAME_RE.test(v)) >= 0.7) {
      // 제목에 학번·이름이 없어도 값이 「10201 홍길동」 꼴이면
      role = 'idName';
      identitySeen = true;
    }
    columns.push({ col, header, title, role, no });
  });

  const questions: Question[] = columns
    .filter((c) => c.role === 'question')
    .map((c) => ({ no: c.no!, col: c.col, title: c.title, short: isShortQuestion(colValues(c.col)) }));

  const idNameCol = columns.find((c) => c.role === 'idName');
  const idCol = columns.find((c) => c.role === 'id');
  const nameCol = columns.find((c) => c.role === 'name');

  const students: StudentResponse[] = [];
  table.rows.forEach((r, row) => {
    let studentId = '';
    let name = '';
    if (idNameCol) ({ studentId, name } = splitIdName(r[idNameCol.col] ?? ''));
    if (idCol) studentId = (ID_RE.exec(r[idCol.col] ?? '')?.[0] ?? (r[idCol.col] ?? '').trim()) || studentId;
    if (nameCol) name = (r[nameCol.col] ?? '').trim() || name;
    const answers: Record<number, string> = {};
    for (const q of questions) answers[q.no] = (r[q.col] ?? '').trim();
    const empty = !studentId && !name && Object.values(answers).every((a) => a === '');
    if (!empty) students.push({ row, studentId, name, answers });
  });

  return {
    columns,
    questions,
    students,
    missingIdentity: !idNameCol && !idCol && !nameCol,
  };
}
