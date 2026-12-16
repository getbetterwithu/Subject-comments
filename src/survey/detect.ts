import type { ColumnInfo, ColumnRole, DetectedSurvey, Question, SheetTable, StudentResponse } from './types';

/** 설문 도구가 넣는 칸 제목(네이버 폼·구글 설문·MS Forms·카카오 톡파일 설문 등) */
const META_HEADER =
  /^(응답\s*일시|응답\s*시간|응답\s*시각|제출\s*(일시|시간|시각)|작성\s*(일시|시간)|타임스탬프|timestamp|참여자(\s*번호)?|응답자(\s*번호)?|응답\s*번호|이메일(\s*주소)?|e-?mail(\s*address)?|메일|점수|총점|score|시작\s*시간|완료\s*시간|마지막\s*수정\s*시간|id|no\.?|번호|순번)$/i;

const DATETIME_VALUE = /^\d{4}[-./]\s?\d{1,2}[-./]\s?\d{1,2}\.?(\s+(오전|오후)?\s*\d{1,2}:\d{2}(:\d{2})?)?$/;

const ID_RE = /\d{4,8}/;
/** 「10201 홍길동」「10201홍길동」「10201-홍길동」「홍길동 10201」 */
const ID_NAME_RE = /^\s*(?:(\d{4,8})\s*[-_.,/]?\s*([가-힣]{2,5})|([가-힣]{2,5})\s*[-_.,/]?\s*(\d{4,8}))\s*$/;
/** 이름만: 「홍길동」 */
const NAME_ONLY_RE = /^\s*[가-힣]{2,5}\s*$/;
/** 학번만: 「10201」 */
const ID_ONLY_RE = /^\s*\d{4,8}\s*$/;
/** 이름 자리에 오지 않는 말(「2학년 3반 홍길동」의 학년·반 등) */
const NOT_NAME = /^(학년|학번|이름|성명|번호|반|번)$/;

/** 학번·이름 칸으로 볼 비율 */
export const IDENTITY_RATIO = 0.7;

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
  // 「2학년 3반 5번 홍길동」: 학년·반·번 덩어리를 떼고, 이름 후보 가운데 마지막 것
  const rest = v.replace(/\d+\s*(학년|반|번)/g, ' ').replace(/학번|이름|성명/g, ' ');
  const id = ID_RE.exec(v)?.[0] ?? '';
  const tokens = (rest.match(/[가-힣]{2,5}/g) ?? []).filter((t) => !NOT_NAME.test(t));
  return { studentId: id, name: tokens[tokens.length - 1] ?? '' };
}

/** 학번·이름으로 볼 수 있는 값: 섞인 값, 이름만, 학번만, 「2학년 3반 홍길동」 */
function looksIdentity(v: string): boolean {
  const t = v.trim();
  if (ID_NAME_RE.test(t) || NAME_ONLY_RE.test(t) || ID_ONLY_RE.test(t)) return true;
  if ([...t].length > 20) return false;
  const { studentId, name } = splitIdName(t);
  return !!name && (!!studentId || /\d+\s*(학년|반|번)/.test(t));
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

/**
 * 학번·이름 칸 판별. 제목에 학번·이름·성명이 있으면(길이 상관없이) 값을 보고 정함:
 * 섞인 값·이름만·학번만을 합친 비율이 IDENTITY_RATIO 이상이면 학번·이름 칸, 아니면 「확인 필요」.
 * 제목에 없으면 값의 비율로만 판별(못 미치면 문항).
 */
function identityRole(header: string, values: string[], identitySeen: boolean): ColumnRole | null {
  const h = cleanTitle(header);
  const hasId = /학번/.test(h);
  const hasName = /이름|성명/.test(h);
  const idName = ratio(values, (v) => ID_NAME_RE.test(v) || (looksIdentity(v) && !NAME_ONLY_RE.test(v) && !ID_ONLY_RE.test(v)));
  const nameOnly = ratio(values, (v) => NAME_ONLY_RE.test(v));
  const idOnly = ratio(values, (v) => ID_ONLY_RE.test(v));
  const any = ratio(values, looksIdentity);
  if (hasId || hasName) {
    if (any < IDENTITY_RATIO) return 'unsure';
    if (hasId && !hasName && idOnly >= IDENTITY_RATIO) return 'id';
    if (hasName && !hasId && nameOnly >= IDENTITY_RATIO) return 'name';
    return 'idName';
  }
  if (identitySeen) return null;
  if (idName >= IDENTITY_RATIO) return 'idName';
  // 제목 없이 섞인 값과 이름만 있는 값이 함께 있는 칸
  if (idName > 0 && idName + nameOnly >= IDENTITY_RATIO) return 'idName';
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
    const idRole = identityRole(header, values, identitySeen);
    if (idRole) {
      role = idRole;
      if (idRole !== 'unsure') identitySeen = true;
    }
    columns.push({ col, header, title, role, no });
  });

  const questions: Question[] = columns
    .filter((c) => c.role === 'question')
    .map((c) => ({ no: c.no!, col: c.col, title: c.title, short: isShortQuestion(colValues(c.col)) }));

  const idNameCol = columns.find((c) => c.role === 'idName');
  const idCol = columns.find((c) => c.role === 'id');
  const nameCol = columns.find((c) => c.role === 'name');
  // 확인 필요 칸: 학번·이름 칸을 못 찾았을 때만 거기서 학번·이름을 꺼내 가리기 명단에 씀
  const unsureCol = !idNameCol && !idCol && !nameCol ? columns.find((c) => c.role === 'unsure') : undefined;

  const students: StudentResponse[] = [];
  table.rows.forEach((r, row) => {
    let studentId = '';
    let name = '';
    if (idNameCol) ({ studentId, name } = splitIdName(r[idNameCol.col] ?? ''));
    else if (unsureCol) {
      const v = r[unsureCol.col] ?? '';
      if (looksIdentity(v)) ({ studentId, name } = splitIdName(v));
    }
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
    unsureCols: columns.filter((c) => c.role === 'unsure').map((c) => c.col),
  };
}
