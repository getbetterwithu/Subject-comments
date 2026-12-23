/**
 * 1단계 검수(코드 검사): 바이트, 명사형 어미, 특수문자·문단 번호, 금지어.
 * 근거는 2026 고등학교 학교생활기록부 기재요령.
 */

export type IssueKind = 'bytes' | 'ending' | 'symbol' | 'numbering' | 'banned' | 'custom';

export interface CheckIssue {
  kind: IssueKind;
  /** 글 안 위치(시작 포함, 끝 미포함, UTF-16 위치) */
  start: number;
  end: number;
  /** 걸린 글 */
  text: string;
  /** 금지어 갈래(대회·수상, 공인어학시험 …) */
  category?: string;
  /** 기재요령 근거 한 줄 */
  rule: string;
}

export const RULES = {
  bytes: '교육정보시스템 입력 단위는 Byte: 한글 1자 3Byte, 영문·숫자 1자 1Byte, 엔터 1Byte.',
  ending: '특기사항 등 서술형 문장은 명사형 어미로 종결한다.',
  symbol: '서술형 항목 입력 시 특수문자, 문단구분 기호(번호) 입력은 지양한다.',
  ratioColon: '서술형 항목 입력 시 비율 쌍점(:) 등 특수문자 입력은 지양하고 「대」 등 한글 서술을 사용한다(기재요령 3-2).',
  contest: '교과·비교과 관련 교내·외 대회 참여 사실과 그 성적 및 수상 실적은 기재 불가.',
  award: '교외 기관·단체(장) 등에게 수상한 교외상(표창장, 감사장, 공로상 등) 기재 불가.',
  langTest: '공인어학시험 참여 사실이나 그 성적 기재 불가.',
  certTest: '교내·외 인증시험 참여 사실이나 그 성적 기재 불가.',
  mock: '모의고사·전국연합학력평가 성적 및 관련 교내 수상실적 기재 불가.',
  paper: '논문을 학회지 등에 투고·등재하거나 학회 등에서 발표한 사실 기재 불가.',
  book: '도서출간 사실 기재 불가.',
  patent: '지식재산권(특허, 실용신안, 상표, 디자인 등) 출원 또는 등록 사실 기재 불가.',
  abroad: '어학연수, 봉사활동 등 해외 활동실적 및 관련 내용 기재 불가.',
  scholarship: '장학생·장학금 관련 내용 기재 불가.',
  university: '구체적인 특정 대학명 기재 불가.',
  company: '구체적인 상호명 기재 불가.',
  license: '자격증 명칭 및 취득 사실은 「자격증 취득 및 국가직무능력표준 이수상황」 외 항목에 입력 불가.',
  school: '학교명, 재단명, 학교 축제명, 학교 별칭 등 학교를 알 수 있는 내용은 기재 불가.',
} as const;

// ───────── 바이트 ─────────

/** 한 글자의 나이스 바이트: 줄바꿈·영문·숫자·ASCII 1, 그 밖(한글 등) 3 */
export function charBytes(ch: string): number {
  const code = ch.codePointAt(0) ?? 0;
  return code < 0x80 ? 1 : 3;
}

/** 나이스 바이트. \r\n은 줄바꿈 하나(1Byte)로 셈 */
export function niceBytes(text: string): number {
  let n = 0;
  for (const ch of text.replace(/\r\n?/g, '\n')) n += charBytes(ch);
  return n;
}

export const BYTE_LIMIT = {
  subject: 1500,
  club: 1500,
  /** 공통과목·통년 과목: 1·2학기 합쳐 1,500 */
  commonSubjectTotal: 1500,
  /** 공통과목·통년 과목에서 1학기 세특을 넣지 않았을 때 한 학기 한도(1,500의 절반) */
  commonSubjectHalf: 750,
  /** 280: 중학교 과목 세특 한 학기 */
  middleSubject: 750,
} as const;

export type RecordKind = 'subject' | 'commonSubject' | 'club' | 'middleSubject';

/** 한도. 합산 과목(통년·공통과목)은 1학기 세특과 상관없이 한 학기 최대 750. 1학기 글이 있으면 min(750, 1,500 − 1학기 바이트)(0 아래로는 안 내려감), 없으면 750 */
export function byteLimit(kind: RecordKind, firstSemesterText = ''): number {
  if (kind === 'commonSubject') {
    if (!firstSemesterText.trim()) return BYTE_LIMIT.commonSubjectHalf;
    return Math.max(0, Math.min(BYTE_LIMIT.commonSubjectHalf, BYTE_LIMIT.commonSubjectTotal - niceBytes(firstSemesterText)));
  }
  if (kind === 'middleSubject') return BYTE_LIMIT.middleSubject;
  return kind === 'club' ? BYTE_LIMIT.club : BYTE_LIMIT.subject;
}

/** 280b 소유자 결정: 과목 세특은 기준 분량의 ±10%가 맞는 범위(중학교 한 학기 675~825, 고등학교 1,350~1,650). 넘으면 줄이는 선 */
export const BYTE_TOLERANCE = 0.1;
export function toleratedMax(base: number): number {
  return Math.floor(base * (1 + BYTE_TOLERANCE) + 1e-9);
}
export function toleratedMin(base: number): number {
  return Math.ceil(base * (1 - BYTE_TOLERANCE) - 1e-9);
}

function byteIssue(text: string, limit: number): CheckIssue | null {
  let n = 0;
  let i = 0;
  for (const ch of text) {
    n += ch === '\r' ? 0 : charBytes(ch);
    if (n > limit) {
      return {
        kind: 'bytes',
        start: i,
        end: text.length,
        text: text.slice(i),
        rule: `${RULES.bytes} 한도 ${limit.toLocaleString('en-US')}Byte, 현재 ${niceBytes(text).toLocaleString('en-US')}Byte.`,
      };
    }
    i += ch.length;
  }
  return null;
}

// ───────── 명사형 어미 ─────────

/** 마지막 음절 받침이 ㅁ(또는 ㄻ)인지: ~함, ~임, ~음, ~됨, ~봄, ~냄, ~느낌, ~이끎 */
function endsWithNominal(word: string): boolean {
  const last = word.slice(-1);
  const code = last.charCodeAt(0) - 0xac00;
  if (code < 0 || code > 11171) return false;
  const jong = code % 28;
  return jong === 16 || jong === 10; // ㅁ, ㄻ
}

/** 문장 끝으로 볼 자리(마침표·물음표·느낌표 또는 줄 끝). 소수점·약어 마침표는 뺌 */
export function sentenceSpans(text: string): { start: number; end: number }[] {
  const spans: { start: number; end: number }[] = [];
  let start = 0;
  // 작은따옴표로 묶은 제목 안의 물음표에서는 문장을 끊지 않음
  const quoted = [...text.matchAll(/‘[^‘’\n]*’/g)].map((m) => [m.index!, m.index! + m[0].length] as const);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted.some(([a, b]) => i > a && i < b)) continue;
    const isEnd =
      ch === '\n' ||
      ((ch === '.' || ch === '?' || ch === '!') &&
        !(/\d/.test(text[i - 1] ?? '') && /\d/.test(text[i + 1] ?? '')) && // 3.14
        !/[A-Za-z]/.test(text[i + 1] ?? ''));
    if (isEnd) {
      spans.push({ start, end: i });
      start = i + 1;
    }
  }
  if (start < text.length) spans.push({ start, end: text.length });
  return spans;
}

function endingIssues(text: string): CheckIssue[] {
  const out: CheckIssue[] = [];
  for (const { start, end } of sentenceSpans(text)) {
    const body = text.slice(start, end);
    // 끝의 닫는 괄호·따옴표·공백은 건너뜀
    const m = /([가-힣A-Za-z0-9]+)[\s)\]'"’”」』]*$/.exec(body);
    if (!m) continue;
    const word = m[1];
    if (!/[가-힣]$/.test(word)) continue; // 영문·숫자로 끝나면 따지지 않음
    if (endsWithNominal(word)) continue;
    const wStart = start + m.index;
    out.push({ kind: 'ending', start: wStart, end: wStart + word.length, text: word, rule: RULES.ending });
  }
  return out;
}

// ───────── 특수문자·문단 번호 ─────────

/**
 * 허용: 한글·영문·숫자·공백, 일반 문장부호 . , · ' " ‘ ’ “ ” ( ) [ ] - ~ : ; / ? ! % & + = 「 」 『 』 … ㆍ
 * 걸림: 동그라미 숫자, 화살표, 도형, 별, 하트, ※, •, 이모지 등
 */
const SYMBOL_RE =
  /[①-⓿❶-➓←-⇿■-◿☀-➿⬀-⯿※•‣⁃㈀-㋿♩-♯]|\p{Extended_Pictographic}/gu;

/** 줄 머리 번호: 1. 1) (1) 가. 가) - * • ㄱ. Ⅰ. */
const NUMBERING_RE = /^[ \t]*(?:\(?\d{1,2}(?:\.(?!\d)|\))|\(\d{1,2}\)|[가-하][.)]|\([가-하]\)|[ㄱ-ㅎ][.)]|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩⅰⅱⅲⅳⅴ]+[.)]?|[-*+•▪▸]\s)/gmu;

const URL_RE = /[A-Za-z][A-Za-z0-9+.-]*:\/\/\S+/g;
const TIME_PREFIX_RE = /(?:오전|오후|아침|새벽|낮|저녁|밤|시각|AM|PM|am|pm)\s*$/;
const RATIO_FOLLOW_RE = /^\s*(?:비율|비(?![가-힣])|대응|로(?![가-힣])|으로(?![가-힣]))/;

/** 비율 쌍점(\d+:\d+) 위치 찾기(시각 표현 및 URL 제외) */
export function findRatioColons(text: string): { start: number; end: number; text: string }[] {
  const urlRanges = [...text.matchAll(URL_RE)].map((m) => [m.index!, m.index! + m[0].length] as const);
  const inUrl = (pos: number): boolean => urlRanges.some(([s, e]) => pos >= s && pos < e);
  const out: { start: number; end: number; text: string }[] = [];
  for (const m of text.matchAll(/\b\d+:\d+(?::\d+)?\b/g)) {
    const start = m.index!;
    const raw = m[0];
    const end = start + raw.length;
    if (inUrl(start)) continue;
    const parts = raw.split(':');
    // 10:00:00 형태의 시:분:초 시각 표현 제외(1:2:3 같은 3항 비율은 잡음)
    if (parts.length === 3) {
      if (Number(parts[0]) <= 23 && /^[0-5]\d$/.test(parts[1]!) && /^[0-5]\d$/.test(parts[2]!)) continue;
      out.push({ start, end, text: raw });
      continue;
    }
    const [hStr, mStr] = parts as [string, string];
    const h = Number(hStr);
    const before = text.slice(Math.max(0, start - 8), start);
    const after = text.slice(end, Math.min(text.length, end + 8));
    const isTwoDigitMin = /^[0-5]\d$/.test(mStr);
    const isTime =
      isTwoDigitMin &&
      h <= 23 &&
      !RATIO_FOLLOW_RE.test(after) &&
      (TIME_PREFIX_RE.test(before) ||
        /^0\d$/.test(hStr) ||
        mStr === '00' ||
        h >= 13 ||
        /^\s*(?:분|부터|까지|쯤|경|[~\-–]\s*\d{1,2}:[0-5]\d)/.test(after));
    if (isTime) continue;
    out.push({ start, end, text: raw });
  }
  return out;
}

function symbolIssues(text: string): CheckIssue[] {
  const out: CheckIssue[] = [];
  for (const m of text.matchAll(SYMBOL_RE)) {
    out.push({ kind: 'symbol', start: m.index!, end: m.index! + m[0].length, text: m[0], rule: RULES.symbol });
  }
  for (const r of findRatioColons(text)) {
    out.push({ kind: 'symbol', start: r.start, end: r.end, text: r.text, rule: RULES.ratioColon });
  }
  for (const m of text.matchAll(NUMBERING_RE)) {
    const s = m.index! + (m[0].length - m[0].trimStart().length);
    const t = m[0].trim();
    out.push({ kind: 'numbering', start: s, end: s + t.length, text: t, rule: RULES.symbol });
  }
  return out;
}

// ───────── 금지어 ─────────

interface BannedPattern {
  category: string;
  re: RegExp;
  rule: string;
}

const UNIVERSITIES = [
  '서울대', '연세대', '고려대', '카이스트', 'KAIST', '포스텍', 'POSTECH', '포항공대', '유니스트', 'UNIST', '디지스트', 'DGIST', '지스트', 'GIST',
  '성균관대', '한양대', '서강대', '이화여대', '중앙대', '경희대', '한국외대', '외대', '서울시립대', '시립대', '건국대', '동국대', '홍익대',
  '숙명여대', '국민대', '숭실대', '세종대', '단국대', '인하대', '아주대', '부산대', '경북대', '전남대', '전북대', '충남대', '충북대',
  '강원대', '경상대', '제주대', '한국교원대', '서울교대', '교대', '한예종', '한국예술종합학교', '과기원',
  'MIT', '하버드', 'Harvard', '스탠퍼드', '스탠포드', 'Stanford', '옥스퍼드', 'Oxford', '케임브리지', 'Cambridge', '예일', 'Yale', '프린스턴',
];

const COMPANIES = [
  '삼성', '엘지', 'LG', '현대자동차', '현대차', 'SK하이닉스', 'SK텔레콤', '네이버', 'NAVER', '카카오', '구글', 'Google', '애플', 'Apple',
  '마이크로소프트', 'Microsoft', '테슬라', 'Tesla', '엔비디아', 'NVIDIA', '아마존', 'Amazon', '메타', '오픈AI', 'OpenAI', '넷플릭스',
  '유튜브', 'YouTube', '인스타그램', '틱톡', '쿠팡', '배달의민족', '스타벅스', '맥도날드', '포스코', '한화', '롯데', '신세계', 'CJ',
];

function wordList(words: string[]): string {
  return [...words].sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
}

/** 한글 단어가 더 긴 말의 일부로 오는 오탐을 막는 앞 경계(영문은 영문 경계) */
const KB = '(?<![가-힣A-Za-z])';

const BANNED: BannedPattern[] = [
  { category: '대회·수상', re: /대회(?!의실)/g, rule: RULES.contest },
  // 「수상한」「수상하게」「수상쩍」(의심스러움), 「수상 스키」「수상 생물」(물 위) 제외
  { category: '대회·수상', re: /(?<![가-힣])수상(?!한|하게|하다|쩍|스럽|\s?(?:스키|생물|식물|레저|구조|가옥|택시|비행|안전))|입상|우승|준우승|금상|은상|동상(?!이몽)|장려상|최우수상|우수상|표창장|감사장|공로상/g, rule: RULES.award },
  {
    category: '공인어학시험',
    re: new RegExp(
      `${KB}(?:TOEIC|TOEFL|TEPS|HSK|JPT|JLPT|DELF|DALF|TESTDAF|TestDaF|DSH|DSD|TORFL|DELE|IELTS|OPIc|토익|토플|텝스|아이엘츠|오픽)(?![A-Za-z])|${KB}ZD(?![A-Za-z])|상공회의소한자시험|한자능력검정|실용한자|한자급수자격검정|상무한검|한자급수인증시험|한자자격검정`,
      'g',
    ),
    rule: RULES.langTest,
  },
  { category: '인증시험', re: /인증\s?시험|능력\s?검정\s?시험|한국사능력검정|컴퓨터활용능력|ITQ|MOS(?![A-Za-z])|급수\s?시험/g, rule: RULES.certTest },
  { category: '모의고사', re: /모의고사|모의\s?평가|전국연합학력평가|학력평가|학평(?![가-힣])/g, rule: RULES.mock },
  // 「논문」은 소논문 포함 걸림. 「학회」는 「학회장」(학급 회장 줄임말 아님) 등 드묾
  { category: '논문·학회', re: /논문|학회(?!장)|학술지|학회지/g, rule: RULES.paper },
  { category: '출간', re: /출간|도서\s?출판|책을\s?(출판|펴냄|펴낸|발간)|발간한\s?책/g, rule: RULES.book },
  { category: '지식재산권', re: /특허|실용신안|상표\s?(출원|등록)|디자인\s?(출원|등록)/g, rule: RULES.patent },
  { category: '해외', re: /해외|어학\s?연수|교환\s?학생|유학/g, rule: RULES.abroad },
  { category: '장학', re: /장학(?!사|관)/g, rule: RULES.scholarship },
  { category: '자격증', re: /자격증|자격\s?취득/g, rule: RULES.license },
  {
    category: '대학명',
    re: new RegExp(`[가-힣A-Za-z]{2,}대학교|[가-힣]{2,}대학(?=[\\s을를에의와과은는이가로]|$)(?<!(?:대학|명문|지방|국립|사립|일반|전문|해외|외국|희망|목표|원하는|좋은|여러|각)\\s?대학)|${KB}(?:${wordList(UNIVERSITIES)})(?![가-힣A-Za-z])`, 'g'),
    rule: RULES.university,
  },
  {
    category: '상호명',
    re: new RegExp(`주식회사|㈜|\\(주\\)|[A-Za-z]+\\s(?:Inc|Corp|Co|Ltd)\\.?|${KB}(?:${wordList(COMPANIES.filter((c) => c !== '아마존'))}|아마존(?!\\s?(?:강|유역|지역|열대|우림|밀림|분지|일대)))(?![A-Za-z])`, 'g'),
    rule: RULES.company,
  },
];

export interface CustomBanned {
  /** 학교명, 학교 축제명, 학교 별칭 등 사용자가 넣은 말 */
  words: string[];
  category?: string;
  rule?: string;
}

function bannedIssues(text: string, custom: CustomBanned[]): CheckIssue[] {
  const out: CheckIssue[] = [];
  for (const p of BANNED) {
    for (const m of text.matchAll(p.re)) {
      out.push({ kind: 'banned', start: m.index!, end: m.index! + m[0].length, text: m[0], category: p.category, rule: p.rule });
    }
  }
  for (const c of custom) {
    const words = c.words.map((w) => w.trim()).filter(Boolean);
    if (!words.length) continue;
    const re = new RegExp(wordList(words), 'g');
    for (const m of text.matchAll(re)) {
      out.push({
        kind: 'custom',
        start: m.index!,
        end: m.index! + m[0].length,
        text: m[0],
        category: c.category ?? '학교명·축제명',
        rule: c.rule ?? RULES.school,
      });
    }
  }
  // 겹치는 금지어는 긴 것 하나만
  out.sort((a, b) => a.start - b.start || b.end - a.end);
  const kept: CheckIssue[] = [];
  for (const i of out) {
    const last = kept[kept.length - 1];
    if (last && i.start < last.end) continue;
    kept.push(i);
  }
  return kept;
}

// ───────── 전체 ─────────

export interface CheckOptions {
  kind: RecordKind;
  /** 공통과목일 때 1학기 세특 */
  firstSemesterText?: string;
  /** 한도를 직접 정할 때(지정하면 kind 계산보다 우선) */
  limit?: number;
  /** 학교명·학교 축제명 등 사용자 설정 목록 */
  custom?: CustomBanned[];
}

export interface CheckResult {
  bytes: number;
  limit: number;
  issues: CheckIssue[];
}

/** 1단계 검수. 문제는 위치 순으로 */
export function checkText(text: string, opts: CheckOptions): CheckResult {
  const limit = opts.limit ?? byteLimit(opts.kind, opts.firstSemesterText);
  const issues: CheckIssue[] = [];
  const b = byteIssue(text, limit);
  if (b) issues.push(b);
  issues.push(...endingIssues(text), ...symbolIssues(text), ...bannedIssues(text, opts.custom ?? []));
  issues.sort((a, b2) => a.start - b2.start || a.end - b2.end);
  return { bytes: niceBytes(text), limit, issues };
}
