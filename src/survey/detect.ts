import type {
  ColumnInfo,
  ColumnRole,
  Confidence,
  DetectedSurvey,
  DuplicateGroup,
  MetaKind,
  Question,
  SheetTable,
  StudentResponse,
} from './types';

/** 설문 도구가 넣는 칸 제목(네이버 폼·구글 설문·MS Forms·카카오 톡파일 설문·리로스쿨 등) */
const META_HEADER: [RegExp, MetaKind][] = [
  [/^(응답\s*일시|응답\s*시간|응답\s*시각|응답\s*일자|제출\s*(일시|시간|시각|일)|작성\s*(일시|시간|일)|등록\s*(일시|일)|타임스탬프|timestamp|시작\s*시간|완료\s*시간|마지막\s*수정\s*시간|날짜|일시)$/i, 'timestamp'],
  [/^(이메일(\s*주소)?|e-?mail(\s*address)?|메일(\s*주소)?|email\s*주소)$/i, 'email'],
  [/^(참여자(\s*번호)?|응답자(\s*(번호|이름|아이디|id))?|응답\s*번호|아이디|id|닉네임|사용자)$/i, 'participant'],
  [/^(점수|총점|score|득점|정답\s*수)$/i, 'score'],
  [/^(no\.?|번호|순번|연번)$/i, 'rowNo'],
];

const DATETIME_VALUE =
  /^(\d{4}[-./]\s?\d{1,2}[-./]\s?\d{1,2}\.?|\d{1,2}\/\d{1,2}\/\d{4})(\s+(오전|오후|AM|PM)?\s*\d{1,2}:\d{2}(:\d{2})?(\s*(AM|PM))?(\s*(GMT|UTC)[+-]?\d*)?)?$/i;
const EMAIL_VALUE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** 「8 / 10」「8/10점」 */
const SCORE_VALUE = /^\d+(\.\d+)?\s*\/\s*\d+(\.\d+)?\s*점?$/;

const ID_RE = /\d{4,8}/;
/** 「10201 홍길동」「10201홍길동」「10201-홍길동」「홍길동 10201」 */
const ID_NAME_RE = /^\s*(?:(\d{4,8})\s*[-_.,/]?\s*([가-힣]{2,5})|([가-힣]{2,5})\s*[-_.,/]?\s*(\d{4,8}))\s*$/;
/** 이름만: 「홍길동」 */
const NAME_ONLY_RE = /^\s*[가-힣]{2,5}\s*$/;
/** 학번만: 「10201」 */
const ID_ONLY_RE = /^\s*\d{4,8}\s*$/;
/** 이름 자리에 오지 않는 말(「2학년 3반 홍길동」의 학년·반 등) */
const NOT_NAME = /^(학년|학번|이름|성명|번호|반|번)$/;

/** 이름 첫 글자로 흔한 성(값이 이름처럼 보이는지 볼 때) */
export const SURNAMES = new Set(
  '김 이 박 최 정 강 조 윤 장 임 한 오 서 신 권 황 안 송 류 유 전 홍 고 문 양 손 배 백 허 남 심 노 하 곽 성 차 주 우 구 민 진 나 지 엄 채 원 천 방 공 현 함 변 염 여 추 도 소 석 선 설 마 길 연 위 표 명 기 반 왕 금 옥 육 인 맹 제 모 탁 국 어 은 편 용 예 봉 경 남궁 황보 제갈 선우 독고 사공'.split(' '),
);

/** 학번·이름 칸으로 볼 비율 */
export const IDENTITY_RATIO = 0.7;
/** 값으로 판별할 때 이 비율 이상이면 확신 높음 */
export const HIGH_CONFIDENCE_RATIO = 0.9;
/** 메타 칸으로 볼 값 모양 비율 */
export const META_VALUE_RATIO = 0.9;

/** 짧은 답으로 보는 길이(글자) */
export const SHORT_ANSWER_MAX_LEN = 5;
/** 이 비율 이상의 답이 짧으면 짧은 답 문항 */
export const SHORT_ANSWER_RATIO = 0.8;

/** 객관식 판별: 보기 하나의 최대 글자 수, 서로 다른 답(보기) 최대 개수 */
export const CHOICE = { maxLen: 30, maxOptions: 7, minAnswers: 4 } as const;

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
  const id = ID_RE.exec(v)?.[0] ?? composeFromText(v);
  const tokens = (rest.match(/[가-힣]{2,5}/g) ?? []).filter((t) => !NOT_NAME.test(t));
  return { studentId: id, name: tokens[tokens.length - 1] ?? '' };
}

/** 「2학년 3반 5번」 → 20305. 반·번이 없으면 '' */
function composeFromText(v: string): string {
  const g = /(\d{1,2})\s*학년/.exec(v)?.[1] ?? '';
  const c = /(\d{1,2})\s*반/.exec(v)?.[1];
  const n = /(\d{1,2})\s*번/.exec(v)?.[1];
  if (!c || !n) return '';
  return composeStudentId(g, c, n);
}

const pad2 = (s: string) => s.padStart(2, '0');

/** 학년·반·번호 → 학번(1학년 2반 3번 → 10203). 학년이 없으면 반·번호 네 자리 */
export function composeStudentId(grade: string, cls: string, num: string): string {
  const g = /\d+/.exec(grade)?.[0] ?? '';
  const c = /\d+/.exec(cls)?.[0] ?? '';
  const n = /\d+/.exec(num)?.[0] ?? '';
  if (!c || !n) return '';
  return `${g}${pad2(c)}${pad2(n)}`;
}

/** 학번·이름으로 볼 수 있는 값: 섞인 값, 이름만, 학번만, 「2학년 3반 홍길동」 */
export function looksIdentity(v: string): boolean {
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

const isInt = (v: string) => /^\d+$/.test(v.trim());
const smallInt = (max: number) => (v: string) => {
  const m = /^(\d{1,2})\s*(학년|반|번)?$/.exec(v.trim());
  return !!m && Number(m[1]) >= 1 && Number(m[1]) <= max;
};

interface MetaGuess {
  kind: MetaKind;
  confidence: Confidence;
}

/** 메타 칸 판별: 제목, 그다음 값 모양(날짜·이메일·점수·줄 번호) */
function metaGuess(header: string, values: string[], rosterCols: boolean): MetaGuess | null {
  const h = cleanTitle(header);
  const xs = nonEmpty(values);
  for (const [re, kind] of META_HEADER) {
    if (!re.test(h)) continue;
    // 학년·반과 함께 있는 「번호」는 출석 번호(학생 칸)
    if (kind === 'rowNo' && rosterCols && ratio(xs, smallInt(60)) >= IDENTITY_RATIO) return null;
    return { kind, confidence: 'high' };
  }
  if (/학번|이름|성명|학년|^반$|학급/.test(h)) return null;
  if (xs.length === 0) return h === '' ? { kind: 'empty', confidence: 'high' } : null;
  if (ratio(xs, (v) => DATETIME_VALUE.test(v)) >= META_VALUE_RATIO) return { kind: 'timestamp', confidence: 'high' };
  if (ratio(xs, (v) => EMAIL_VALUE.test(v)) >= META_VALUE_RATIO) return { kind: 'email', confidence: 'high' };
  if (ratio(xs, (v) => SCORE_VALUE.test(v)) >= META_VALUE_RATIO) return { kind: 'score', confidence: 'high' };
  // 1, 2, 3 … 처럼 줄 번호만 있는 칸
  if (xs.every(isInt)) {
    const nums = xs.map(Number);
    const sequential = nums.length >= 3 && nums.every((n, i) => i === 0 || n === nums[i - 1] + 1);
    if (h === '') return { kind: 'rowNo', confidence: sequential ? 'high' : 'low' };
  }
  return null;
}

interface IdentityGuess {
  role: ColumnRole;
  confidence: Confidence;
}

/**
 * 학번·이름 칸 판별. 제목이 학생 자신의 학번·이름을 물으면(길이 상관없이) 값을 보고 정함:
 * 섞인 값·이름만·학번만을 합친 비율이 IDENTITY_RATIO 이상이면 학번·이름 칸, 아니면 「확인 필요」.
 * 제목에 없으면 값의 비율로만 판별(못 미치면 문항).
 */
function identityGuess(header: string, values: string[], identitySeen: boolean): IdentityGuess | null {
  const h = cleanTitle(header);
  const hasId = /학번/.test(h);
  const hasName = /이름|성명/.test(h);
  const idName = ratio(values, (v) => ID_NAME_RE.test(v) || (looksIdentity(v) && !NAME_ONLY_RE.test(v) && !ID_ONLY_RE.test(v)));
  const nameOnly = ratio(values, (v) => NAME_ONLY_RE.test(v));
  const idOnly = ratio(values, (v) => ID_ONLY_RE.test(v));
  const any = ratio(values, looksIdentity);
  const conf = (r: number): Confidence => (r >= HIGH_CONFIDENCE_RATIO ? 'high' : 'low');
  if (hasId || hasName) {
    if (any < IDENTITY_RATIO) return { role: 'unsure', confidence: 'low' };
    if (hasId && !hasName && idOnly >= IDENTITY_RATIO) return { role: 'id', confidence: conf(idOnly) };
    if (hasName && !hasId && nameOnly >= IDENTITY_RATIO) return { role: 'name', confidence: conf(nameOnly) };
    return { role: 'idName', confidence: conf(any) };
  }
  if (identitySeen) return null;
  if (idName >= IDENTITY_RATIO) return { role: 'idName', confidence: conf(idName) };
  // 제목 없이 섞인 값과 이름만 있는 값이 함께 있는 칸
  if (idName > 0 && idName + nameOnly >= IDENTITY_RATIO) return { role: 'idName', confidence: 'low' };
  return null;
}

/**
 * 제목의 「이름」이 누구·무엇의 이름인지.
 * - self: 응답한 학생 자신(「이름」「학번과 이름을 쓰세요」)이거나 무엇의 이름인지 안 적힌 제목
 * - other: 다른 사람(「모둠원 이름을 쓰세요」). 문항도 학생 칸도 아니므로 늘 「확인 필요」
 * - thing: 물건·활동(「정리한 자료의 이름과, …」)
 * - unknown: 위 어디에도 없는 말(「로봇의 이름과 …」), 또는 물건 이름과 함께 친구 등이 나오는 제목
 */
export type NameOwner = 'self' | 'other' | 'thing' | 'unknown';

const SELF_OWNER = /(학생|본인|자신|자기|작성자|응답자|참여자|참가자|제출자|학년|번호)$|^(나|내|저|제|너|네|우리|\d*반|\d*번)$/;
const OTHER_PERSON = /(모둠원|조원|팀원|부원|구성원|친구|짝꿍|짝|동료|멤버|급우|선배|후배|모둠장|조장|팀장|반장|부장|발표자|도우미|파트너)/;
const OTHER_OWNER = new RegExp(`(${OTHER_PERSON.source}|선생님|선생|교사|담임|부모님|부모|보호자|가족|사람|상대방|상대)(들)?$|^분(들)?$`);
const THING_OWNER =
  /(자료|활동|실험|도구|재료|음식|요리|작품|노래|악기|매체|소설|영화|사건|사료|기록|지역|나라|도시|장소|프로그램|게임|종목|운동|경기|주제|단원|개념|공식|제품|물건|장면|기술|기법|직업|문화재|유물|유적|유적지|그림|사진|영상|기사|사이트|단어|한자|성어|보고서|프로젝트|그래프|도형|식물|동물|물질|기구|장치|발명품|행사|대회|수업|과제)$/;
/** 한 글자라 다른 말의 끝과 겹치는 것은 낱말 전체가 같을 때만 */
const THING_WORD = /^(것|곡|책|글|시|앱|춤|법칙)$/;

export function nameOwner(title: string, known = false): NameOwner {
  const h = cleanTitle(title);
  if (/학번/.test(h)) return 'self';
  const found = [...h.matchAll(/이름|성명/g)].map((m): NameOwner => {
    // 「매체(영상·광고 등)의 이름」 → 「매체」
    const before = h.slice(0, m.index).trimEnd().replace(/의$/, '').trimEnd().replace(/\s*\([^()]*\)$/, '');
    const word = /[가-힣A-Za-z0-9]+$/.exec(before)?.[0] ?? '';
    if (word === '') return 'self';
    if (OTHER_OWNER.test(word)) return 'other';
    if (THING_OWNER.test(word) || THING_WORD.test(word)) return 'thing';
    return SELF_OWNER.test(word) ? 'self' : 'unknown';
  });
  for (const o of ['self', 'other'] as const) if (found.length === 0 || found.includes(o)) return o;
  if (OTHER_PERSON.test(h)) return 'unknown';
  return known || !found.includes('unknown') ? 'thing' : 'unknown';
}

/** 사람 이름 꼴: 흔한 성 + 두 글자(두 글자 성이면 네 글자까지) */
function namelike(word: string): boolean {
  const n = [...word].length;
  if (!/^[가-힣]+$/.test(word)) return false;
  return (n === 3 && SURNAMES.has(word[0]!)) || ((n === 3 || n === 4) && SURNAMES.has(word.slice(0, 2)));
}

/** 짧은 답을 낱말로 나눔(「김가나, 이다라」「김가나와 이다라」) */
const words = (v: string): string[] =>
  v.split(/[\s,，、·/&+]+/).map((w) => w.replace(/[.!~]+$/, '')).filter(Boolean);
const bare = (w: string): string => (/^[가-힣]{4,6}$/.test(w) ? w.replace(/(이랑|하고|이와|와|과|랑|이|은|는|가)$/, '') : w);

/** 답 하나가 이 길이(글자)까지면 이름만 적은 답일 수 있음 */
const NAME_LIST_MAX_LEN = 40;
/** 물건 이름을 묻는 칸에서, 명단에 없는 이름 꼴이 이만큼이면 확인 필요 */
const NAMELIKE_LIMIT = 0.3;

/** 표에서 찾은 학생 이름(이름 칸·학번 이름 칸·학생 자신의 이름을 묻는 확인 필요 칸) */
function rosterNames(table: SheetTable, columns: ColumnInfo[]): Set<string> {
  const names = new Set<string>();
  for (const c of columns) {
    if (c.role !== 'name' && c.role !== 'idName' && !(c.role === 'unsure' && nameOwner(c.title) === 'self')) continue;
    for (const r of table.rows) {
      const v = (r[c.col] ?? '').trim();
      if (!looksIdentity(v)) continue;
      const { name } = splitIdName(v);
      if ([...name].length >= 2) names.add(name);
    }
  }
  return names;
}

/** 「이름」을 묻는 칸의 답에 학생 이름이 들어 있는지. 애매하면 true(확인 필요로 둠) */
function holdsNames(values: string[], owner: NameOwner, roster: Set<string>): boolean {
  if (owner === 'self' || owner === 'other') return true;
  const xs = nonEmpty(values);
  if (xs.length === 0) return false;
  // 이름을 아는 학생이 응답의 절반이 안 되면 명단으로 가릴 수 없으므로 이름 꼴이 하나만 있어도 확인
  const strict = owner === 'unknown' || roster.size * 2 < xs.length;
  const counts = new Map<string, number>();
  for (const x of xs) counts.set(x, (counts.get(x) ?? 0) + 1);
  let suspects = 0;
  for (const x of xs) {
    const m = ID_NAME_RE.exec(x);
    // 「1592 임진왜란」은 두고 「10201 홍길동」「1201 홍길동」은 이름
    if (m && ((m[1] ?? m[4]!).length > 4 || namelike(m[2] ?? m[3]!))) return true;
    if (/\d+\s*(학년|반|번)/.test(x) && [...x].length <= 20 && namelike(splitIdName(x).name)) return true;
    if ([...x].length > NAME_LIST_MAX_LEN) continue;
    const ws = words(x);
    const isRoster = (w: string) => roster.has(w) || roster.has(bare(w));
    const isName = (w: string) => isRoster(w) || namelike(w) || namelike(bare(w));
    const all = ws.length > 0 && ws.every(isName);
    if (all && ws.some(isRoster)) return true;
    if (strict && ws.some(isRoster)) return true;
    if (all && ws.length > 1) return true;
    // 명단에 없고 여러 학생이 똑같이 쓴 말(「방정식」)은 이름으로 보지 않음
    if (all && (strict || counts.get(x) === 1)) suspects++;
  }
  if (strict ? suspects > 0 : suspects / xs.length >= NAMELIKE_LIMIT) return true;
  return owner === 'unknown' && ratio(xs, (v) => NAME_ONLY_RE.test(v)) >= 0.5;
}

/** 이 칸을 문항으로 바꾸면 학생 이름이 AI에 나갈 수 있는지(제목에 학번·이름이 있는 칸만 봄) */
export function mayHoldNames(table: SheetTable, columns: ColumnInfo[], col: number): boolean {
  const c = columns.find((x) => x.col === col);
  if (!c || !/학번|이름|성명/.test(c.title)) return false;
  return holdsNames(table.rows.map((r) => r[col] ?? ''), nameOwner(c.title), rosterNames(table, columns));
}

/** 학년·반·번호가 따로 있는 칸 */
function rosterRole(header: string, values: string[], rosterCols: boolean): IdentityGuess | null {
  const h = cleanTitle(header).replace(/\s+/g, '');
  const conf = (r: number): Confidence => (r >= HIGH_CONFIDENCE_RATIO ? 'high' : 'low');
  if (/^(학년)$/.test(h)) {
    const r = ratio(values, smallInt(6));
    return r >= IDENTITY_RATIO ? { role: 'grade', confidence: conf(r) } : { role: 'unsure', confidence: 'low' };
  }
  if (/^(반|학급|학반)$/.test(h)) {
    const r = ratio(values, smallInt(30));
    return r >= IDENTITY_RATIO ? { role: 'class', confidence: conf(r) } : { role: 'unsure', confidence: 'low' };
  }
  if (/^(번호|번|출석번호|학생번호)$/.test(h) && (rosterCols || h !== '번호')) {
    const r = ratio(values, smallInt(60));
    return r >= IDENTITY_RATIO ? { role: 'number', confidence: conf(r) } : { role: 'unsure', confidence: 'low' };
  }
  return null;
}

function isShortQuestion(values: string[]): boolean {
  const xs = nonEmpty(values);
  if (xs.length === 0) return false;
  return ratio(xs, (v) => [...v].length <= SHORT_ANSWER_MAX_LEN) >= SHORT_ANSWER_RATIO;
}

/** 객관식(보기에서 고르는) 문항: 서로 다른 답이 몇 개뿐이고 되풀이됨. 여러 개 고르기(「가, 나」)도 봄 */
export function isChoiceColumn(values: string[]): boolean {
  const xs = nonEmpty(values);
  if (xs.length < CHOICE.minAnswers) return false;
  if (xs.some((v) => [...v].length > CHOICE.maxLen * 3)) return false;
  const strictLimit = Math.max(2, Math.min(CHOICE.maxOptions, Math.floor(xs.length * 0.6)));
  const looseLimit = Math.max(4, Math.min(CHOICE.maxOptions, Math.ceil(xs.length * 0.7)));
  const distinct = new Set(xs);
  const counts = new Map<string, number>();
  for (const x of xs) counts.set(x, (counts.get(x) ?? 0) + 1);
  const repeatedOption = [...counts.entries()].some(([k, n]) => n >= 2 && !/^(없음|해당\s?없음|-+)$/.test(k));
  if (
    xs.every((v) => [...v].length <= CHOICE.maxLen) &&
    distinct.size >= 2 &&
    distinct.size < xs.length &&
    (distinct.size <= strictLimit || (distinct.size <= looseLimit && repeatedOption))
  ) {
    return true;
  }
  if (xs.some((v) => /,\s/.test(v))) {
    const tokens = xs.flatMap((v) => v.split(/\s*,\s+/)).filter((t) => t !== '');
    const td = new Set(tokens);
    const tCounts = new Map<string, number>();
    for (const tk of tokens) tCounts.set(tk, (tCounts.get(tk) ?? 0) + 1);
    const repeatedToken = [...tCounts.entries()].some(([k, n]) => n >= 2 && !/^(없음|해당\s?없음|-+)$/.test(k));
    if (
      tokens.every((t) => [...t].length <= CHOICE.maxLen) &&
      td.size <= CHOICE.maxOptions + 3 &&
      td.size < tokens.length &&
      (td.size <= tokens.length * 0.5 || (td.size <= Math.ceil(tokens.length * 0.7) && repeatedToken))
    ) {
      return true;
    }
  }
  return false;
}

/** 문항 칸의 확신: 제목이 비었거나, 짧은 제목에 숫자·이름 같은 값이 많으면 낮음 */
function questionConfidence(header: string, values: string[]): Confidence {
  const h = cleanTitle(header);
  if (h === '') return 'low';
  const xs = nonEmpty(values);
  if (xs.length === 0) return 'high';
  // 「아니오」「보통」 같은 짧은 답은 이름으로 세지 않음: 이름만 있는 값은 흔한 성으로 시작할 때만
  const idish = ratio(xs, (v) => (NAME_ONLY_RE.test(v) ? SURNAMES.has(v.trim()[0]!) : looksIdentity(v)));
  const numeric = ratio(xs, isInt);
  if (idish >= 0.3) return 'low';
  if ([...h].length <= 4 && !/[?？]$/.test(h) && numeric >= 0.8) return 'low';
  if (ratio(xs, (v) => DATETIME_VALUE.test(v) || EMAIL_VALUE.test(v)) >= 0.3) return 'low';
  return 'high';
}

/**
 * 칸마다 역할·확신을 정함(번호는 아직). 코드 판별만.
 * knownQuestions: 이 앱에서 만든 설문의 문항 제목. 낯선 물건 이름을 물어도 문항인 줄 앎
 */
export function classifyColumns(table: SheetTable, knownQuestions: readonly string[] = []): ColumnInfo[] {
  const known = new Set(knownQuestions.map(cleanTitle));
  /** 사람 이름이 아닌 「이름」을 묻는 칸: 학생 이름을 다 찾은 뒤에 문항인지 정함 */
  const askThing = new Map<ColumnInfo, NameOwner>();
  const colValues = (c: number) => table.rows.map((r) => r[c] ?? '');
  const titles = table.headers.map((h) => cleanTitle(h).replace(/\s+/g, ''));
  // 학년·반 칸이 있으면 「번호」는 출석 번호
  const rosterCols = titles.some((t) => /^(학년|반|학급|학반)$/.test(t));
  const columns: ColumnInfo[] = [];
  let identitySeen = false;

  table.headers.forEach((header, col) => {
    const values = colValues(col);
    const title = cleanTitle(header);
    const roster = rosterRole(header, values, rosterCols);
    const meta = roster ? null : metaGuess(header, values, rosterCols);
    if (meta) {
      columns.push({ col, header, title, role: 'meta', metaKind: meta.kind, confidence: meta.confidence, source: 'code' });
      return;
    }
    if (roster) {
      columns.push({ col, header, title, role: roster.role, confidence: roster.confidence, source: 'code' });
      if (roster.role !== 'unsure') identitySeen = true;
      return;
    }
    if (/이름|성명/.test(title)) {
      const owner = nameOwner(title, known.has(title));
      if (owner !== 'self') {
        const c: ColumnInfo = { col, header, title, role: 'unsure', confidence: 'low', source: 'code' };
        columns.push(c);
        if (owner !== 'other') askThing.set(c, owner);
        return;
      }
    }
    const idg = identityGuess(header, values, identitySeen);
    if (idg) {
      columns.push({ col, header, title, role: idg.role, confidence: idg.confidence, source: 'code' });
      if (idg.role !== 'unsure') identitySeen = true;
      return;
    }
    columns.push({
      col,
      header,
      title,
      role: 'question',
      choice: isChoiceColumn(values),
      confidence: questionConfidence(header, values),
      source: 'code',
    });
  });

  const roster = askThing.size ? rosterNames(table, columns) : new Set<string>();
  for (const [c, owner] of askThing) {
    const values = colValues(c.col);
    if (holdsNames(values, owner, roster)) continue;
    c.role = 'question';
    c.choice = isChoiceColumn(values);
    // 물건 이름을 묻는 칸의 짧은 답은 위에서 이미 이름인지 봤으므로 다시 묻지 않음
    c.confidence = owner === 'thing' ? 'high' : questionConfidence(c.header, values);
  }

  // 학번·이름 칸이 없으면 메타 칸(이메일·참여자)도 학생을 가릴 단서이므로 확인 대상
  const hasIdentity = columns.some((c) => c.role === 'idName' || c.role === 'id' || c.role === 'name' || (c.role === 'number' && columns.some((x) => x.role === 'class')));
  if (!hasIdentity) {
    for (const c of columns) if (c.role === 'meta' && (c.metaKind === 'email' || c.metaKind === 'participant')) c.confidence = 'low';
  }
  return columns;
}

/** 「1. 좋았던 점」「2) …」처럼 제목 앞 번호 */
function titleNo(title: string): number | null {
  const m = /^\s*(\d{1,2})\s*[.)]\s*\S/.exec(title);
  return m ? Number(m[1]) : null;
}

/**
 * 문항 번호 매기기: 메타 칸을 뺀 칸에 1부터 차례로.
 * 단, 학생 칸 뒤 문항들의 제목이 모두 「1.」「2.」처럼 번호로 시작하고 차례대로 커지면 그 번호를 씀.
 * 그 앞 칸은 첫 번호 앞자리를 받고, 자리가 모자라면 학생 칸(학번·이름·확인 필요)만 번호 없이 둠.
 * 앞 칸에 문항이 섞여 자리가 모자라면 차례 번호로 돌아감.
 */
function numberColumns(columns: ColumnInfo[]): void {
  const numbered = columns.filter((c) => c.role !== 'meta');
  numbered.forEach((c, i) => (c.no = i + 1));
  const firstPrefixed = numbered.findIndex((c) => titleNo(c.title) !== null);
  if (firstPrefixed < 0) return;
  const tail = numbered.slice(firstPrefixed);
  const nos = tail.map((c) => titleNo(c.title));
  if (tail.length < 2 || nos.some((n) => n === null)) return;
  if (!nos.every((n, i) => i === 0 || n! > nos[i - 1]!)) return;
  const first = nos[0]!;
  const lead = numbered.slice(0, firstPrefixed);
  if (lead.length >= first && lead.some((c) => c.role === 'question' || c.role === 'exclude')) return;
  tail.forEach((c, i) => (c.no = nos[i]!));
  lead.forEach((c, i) => {
    if (lead.length < first) c.no = first - lead.length + i;
    else delete c.no;
  });
}

function emailId(v: string): string {
  const local = v.trim().split('@')[0] ?? '';
  return /\d{4,8}/.exec(local)?.[0] ?? '';
}

function toUtcMs(y: number, mo: number, d: number, hStr?: string, mStr?: string, sStr?: string, ampm?: string): number | null {
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  let h = hStr !== undefined ? Number(hStr) : 0;
  const mi = mStr !== undefined ? Number(mStr) : 0;
  const se = sStr !== undefined ? Number(sStr) : 0;
  if (mi > 59 || se > 59) return null;
  if (ampm) {
    const up = ampm.toUpperCase();
    if (h > 12) return null;
    if (up === '오전' || up === 'AM') h = h === 12 ? 0 : h;
    else if (up === '오후' || up === 'PM') h = h === 12 ? 12 : h + 12;
  } else if (h > 23) {
    return null;
  }
  return Date.UTC(y, mo - 1, d, h, mi, se);
}

/** 설문 응답일시 글자 → 비교용 숫자(ms). 해석 못 하면 null */
export function parseTimestampMs(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  const ymd = /^(\d{4})[-./]\s*(\d{1,2})[-./]\s*(\d{1,2})\.?(?:\s+(오전|오후|AM|PM)?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?/i.exec(s);
  if (ymd) return toUtcMs(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]), ymd[5], ymd[6], ymd[7], ymd[4] || ymd[8]);
  const mdy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(오전|오후|AM|PM)?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?/i.exec(s);
  if (mdy) return toUtcMs(Number(mdy[3]), Number(mdy[1]), Number(mdy[2]), mdy[5], mdy[6], mdy[7], mdy[4] || mdy[8]);
  return null;
}

/** 같은 학번 묶음에서 마지막에 낸 응답의 줄 번호(응답일시를 모두 읽을 수 있으면 가장 늦은 시각, 아니면 표의 마지막 줄) */
function pickLatestRow(candidates: StudentResponse[], table: SheetTable, tsCol?: ColumnInfo): number {
  if (tsCol) {
    const times = candidates.map((c) => parseTimestampMs(table.rows[c.row]?.[tsCol.col] ?? ''));
    if (times.every((t): t is number => t !== null)) {
      let best = 0;
      for (let i = 1; i < candidates.length; i++) {
        if (times[i]! > times[best]! || (times[i] === times[best] && candidates[i]!.row > candidates[best]!.row)) best = i;
      }
      return candidates[best]!.row;
    }
  }
  return candidates[candidates.length - 1]!.row;
}

/** 칸 역할이 정해진 뒤: 문항 번호, 문항 목록, 학생별 답(같은 학번이 둘 이상이면 고른 한 줄만) */
export function buildSurvey(table: SheetTable, cols: ColumnInfo[], dupPicks?: Record<string, number>): DetectedSurvey {
  const columns = cols.map((c) => ({ ...c }));
  numberColumns(columns);
  const colValues = (c: number) => table.rows.map((r) => r[c] ?? '');

  const questions: Question[] = columns
    .filter((c) => c.role === 'question')
    .map((c) => {
      const q: Question = { no: c.no!, col: c.col, title: c.title, short: isShortQuestion(colValues(c.col)) };
      if (c.choice) q.choice = true;
      return q;
    });

  const find = (role: ColumnRole) => columns.find((c) => c.role === role);
  const idNameCol = find('idName');
  const idCol = find('id');
  const nameCol = find('name');
  const gradeCol = find('grade');
  const classCol = find('class');
  const numberCol = find('number');
  const rosterOk = !!classCol && !!numberCol;
  const missingIdentity = !idNameCol && !idCol && !nameCol && !rosterOk;
  // 확인 필요 칸: 학번·이름 칸을 못 찾았을 때만 거기서 학번·이름을 꺼내 가리기 명단에 씀
  const unsureCol = missingIdentity ? find('unsure') : undefined;
  // 이메일만 있으면 앞부분 숫자를 학번 후보로
  const emailCol = missingIdentity ? columns.find((c) => c.role === 'meta' && c.metaKind === 'email') : undefined;

  const allStudents: StudentResponse[] = [];
  table.rows.forEach((r, row) => {
    let studentId = '';
    let name = '';
    if (idNameCol) ({ studentId, name } = splitIdName(r[idNameCol.col] ?? ''));
    else if (unsureCol) {
      const v = r[unsureCol.col] ?? '';
      if (looksIdentity(v)) ({ studentId, name } = splitIdName(v));
    }
    if (rosterOk) {
      const composed = composeStudentId(gradeCol ? r[gradeCol.col] ?? '' : '', r[classCol!.col] ?? '', r[numberCol!.col] ?? '');
      studentId = composed || studentId;
    }
    if (idCol) studentId = (ID_RE.exec(r[idCol.col] ?? '')?.[0] ?? (r[idCol.col] ?? '').trim()) || studentId;
    if (nameCol) name = (r[nameCol.col] ?? '').trim() || name;
    if (!studentId && emailCol) studentId = emailId(r[emailCol.col] ?? '');
    const answers: Record<number, string> = {};
    for (const q of questions) answers[q.no] = (r[q.col] ?? '').trim();
    const empty = !studentId && !name && Object.values(answers).every((a) => a === '');
    if (!empty) allStudents.push({ row, studentId, name, answers });
  });

  // 같은 학번이 둘 이상인 묶음(학번 칸이 확인됐고 숫자가 든 학번만. 이름만 있거나 애매하면 그대로 둠)
  const duplicates: DuplicateGroup[] = [];
  const pickedById = new Map<string, number>();
  if (!missingIdentity) {
    const byId = new Map<string, StudentResponse[]>();
    for (const s of allStudents) {
      const id = s.studentId.trim();
      if (!id || !/\d/.test(id)) continue;
      const g = byId.get(id);
      if (g) g.push(s);
      else byId.set(id, [s]);
    }
    const tsCol = columns.find((c) => c.role === 'meta' && c.metaKind === 'timestamp');
    for (const [studentId, candidates] of byId) {
      if (candidates.length < 2) continue;
      const latestRow = pickLatestRow(candidates, table, tsCol);
      const wanted = dupPicks?.[studentId];
      const pickedRow = wanted !== undefined && candidates.some((c) => c.row === wanted) ? wanted : latestRow;
      duplicates.push({ studentId, candidates, pickedRow, latestRow });
      pickedById.set(studentId, pickedRow);
    }
  }

  const students = duplicates.length
    ? allStudents.filter((s) => {
        const picked = pickedById.get(s.studentId.trim());
        return picked === undefined || picked === s.row;
      })
    : allStudents;

  return {
    columns,
    questions,
    students,
    ...(duplicates.length ? { duplicates } : {}),
    missingIdentity,
    unsureCols: columns.filter((c) => c.role === 'unsure').map((c) => c.col),
    lowConfidenceCols: columns.filter((c) => c.confidence === 'low').map((c) => c.col),
    studentsWithoutId: students.filter((s) => !s.studentId).length,
  };
}

/** 시트 표 → 칸 역할(확신 포함), 문항(원래 번호 유지), 학생별 답 */
export function detectSurvey(
  table: SheetTable,
  dupPicks?: Record<string, number>,
  knownQuestions?: readonly string[],
): DetectedSurvey {
  return buildSurvey(table, classifyColumns(table, knownQuestions), dupPicks);
}
