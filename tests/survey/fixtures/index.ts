// 합성 설문 모음. 학생 이름·학번·이메일은 모두 지어낸 것.
// 각 설문 도구가 내보내는 모양(제목 줄 위치, 메타 칸, 학생 칸)을 흉내 냄. 시험에서 파일 바이트로 만들어 parseSurveyFile부터 거침.
import * as XLSX from 'xlsx';

export type Cell = string | number | Date;

export interface FixtureSheet {
  name: string;
  rows: Cell[][];
}

export interface FixtureExpect {
  /** 고를 시트 이름(여러 시트일 때) */
  sheet?: string;
  /** 제목 줄이 있던 줄(0부터) */
  headerRow?: number;
  /** 메타로 볼 칸 제목 */
  meta: string[];
  /** 학생 칸 제목 → 역할. 비었으면 학생 칸 없음 */
  identity: Record<string, 'idName' | 'id' | 'name' | 'grade' | 'class' | 'number'>;
  /** 학번·이름 칸을 못 찾아 「확인 필요」로 남아야 하는 설문 */
  missingIdentity?: boolean;
  /** 문항 번호(설문 원래 번호) */
  questionNos: number[];
  /** 객관식으로 표시될 문항 번호 */
  choiceNos?: number[];
  /** 첫 학생의 학번·이름 */
  first?: { studentId: string; name: string };
  /** 학생 수 */
  students: number;
}

export interface Fixture {
  id: string;
  label: string;
  format: 'xlsx' | 'csv-utf8' | 'csv-euckr';
  sheets: FixtureSheet[];
  expect: FixtureExpect;
}

const d = (day: number, h: number, m: number) => new Date(2026, 11, day, h, m, 0);

/** 지어낸 학생 */
const P = [
  ['10201', '김가나'],
  ['10202', '이다라'],
  ['10203', '박마바'],
  ['10204', '최사아'],
  ['10205', '정자차'],
  ['10206', '강카타'],
] as const;

const LONG = [
  '산과 염기 실험에서 지시약 색이 바뀌는 것을 직접 보고 pH 개념을 이해하게 되었다.',
  '모둠 발표를 준비하면서 자료를 찾고 정리하는 역할을 맡아 끝까지 책임졌다.',
  '처음에는 어려웠지만 친구들과 토론하며 이유를 설명하는 연습을 많이 했다.',
  '탐구 보고서를 쓰며 변인을 통제하는 방법을 알게 되어 다음 실험이 기대된다.',
  '전기 회로를 직접 꾸며 보며 저항과 전류의 관계를 그래프로 나타내 보았다.',
  '수업 시간에 질문을 많이 하려고 노력했고 그 덕분에 개념이 더 분명해졌다.',
];

export const FIXTURES: Fixture[] = [
  {
    id: 'google',
    label: '구글 설문지(타임스탬프·이메일 주소, 학번·이름 따로, 객관식 1개)',
    format: 'xlsx',
    sheets: [
      {
        name: '설문지 응답 시트1',
        rows: [
          ['타임스탬프', '이메일 주소', '학번', '이름', '이번 학기 수업에서 가장 기억에 남는 활동은?', '그 활동에서 맡은 역할과 한 일', '수업 난이도'],
          ...P.map(([id, n], i) => [d(7, 13, i), `s${id}@example.school`, id, n, LONG[i], LONG[(i + 1) % 6], ['적당함', '어려움', '적당함', '쉬움', '적당함', '어려움'][i]]),
        ],
      },
    ],
    expect: {
      meta: ['타임스탬프', '이메일 주소'],
      identity: { 학번: 'id', 이름: 'name' },
      questionNos: [3, 4, 5],
      choiceNos: [5],
      first: { studentId: '10201', name: '김가나' },
      students: 6,
    },
  },
  {
    id: 'google-en',
    label: '구글 설문지 영어 화면(Timestamp 「12/7/2026 13:00:00」, Email Address)',
    format: 'csv-utf8',
    sheets: [
      {
        name: 'Sheet1',
        rows: [
          ['Timestamp', 'Email Address', '학번 이름', '수업 소감', '아쉬운 점'],
          ...P.slice(0, 4).map(([id, n], i) => [`12/7/2026 13:0${i}:00`, `s${id}@example.school`, `${id} ${n}`, LONG[i], LONG[5 - i]]),
        ],
      },
    ],
    expect: {
      meta: ['Timestamp', 'Email Address'],
      identity: { '학번 이름': 'idName' },
      questionNos: [2, 3],
      first: { studentId: '10201', name: '김가나' },
      students: 4,
    },
  },
  {
    id: 'naver',
    label: '네이버 폼(맨 위 설문 제목 줄 + 빈 줄, 번호·응답일시·응답자)',
    format: 'xlsx',
    sheets: [
      {
        name: '응답',
        rows: [
          ['2026 2학기 과학 수업 돌아보기 응답 결과'],
          [],
          ['번호', '응답일시', '응답자', '학번과 이름을 적어 주세요', '실험에서 배운 점', '더 알고 싶은 것'],
          ...P.slice(0, 5).map(([id, n], i) => [i + 1, `2026.12.07 13:0${i}`, `user${i + 7}`, `${id} ${n}`, LONG[i], LONG[(i + 2) % 6]]),
        ],
      },
    ],
    expect: {
      headerRow: 2,
      meta: ['번호', '응답일시', '응답자'],
      identity: { '학번과 이름을 적어 주세요': 'idName' },
      questionNos: [2, 3],
      first: { studentId: '10201', name: '김가나' },
      students: 5,
    },
  },
  {
    id: 'riro',
    label: '리로스쿨(제목·출력일 줄, 학년·반·번호·이름 따로, 제출일시)',
    format: 'xlsx',
    sheets: [
      {
        name: 'Sheet1',
        rows: [
          ['동아리 활동 돌아보기 설문 결과'],
          ['출력일', '2026-12-10'],
          [],
          ['학년', '반', '번호', '이름', '제출일시', '동아리에서 맡은 역할', '활동하며 달라진 점', '후배에게 하고 싶은 말'],
          ...P.map(([, n], i) => [2, 3, i + 11, n, `2026-12-09 10:${String(i).padStart(2, '0')}`, LONG[i], LONG[(i + 3) % 6], LONG[(i + 5) % 6]]),
        ],
      },
    ],
    expect: {
      headerRow: 3,
      meta: ['제출일시'],
      identity: { 학년: 'grade', 반: 'class', 번호: 'number', 이름: 'name' },
      questionNos: [5, 6, 7],
      first: { studentId: '20311', name: '김가나' },
      students: 6,
    },
  },
  {
    id: 'kakao',
    label: '카카오톡 톡파일 설문(응답일시·참여자, 「(*)」 붙은 제목)',
    format: 'xlsx',
    sheets: [
      {
        name: '응답 결과',
        rows: [
          ['응답일시', '참여자', '자신의 학번과 이름을 작성해주세요.(*)', '가장 기억에 남는 활동(*)', '2번 활동에서 맡은 임무(*)', '스스로 성장한 점(*)'],
          ...P.map(([id, n], i) => [`2026-12-0${i + 1} 10:00`, `참여자${i + 1}`, i === 2 ? `${id}${n}` : `${id} ${n}`, LONG[i], LONG[(i + 1) % 6], LONG[(i + 4) % 6]]),
        ],
      },
    ],
    expect: {
      meta: ['응답일시', '참여자'],
      identity: { '자신의 학번과 이름을 작성해주세요.': 'idName' },
      questionNos: [2, 3, 4],
      first: { studentId: '10201', name: '김가나' },
      students: 6,
    },
  },
  {
    id: 'title-rows-csv',
    label: 'CSV(UTF-8 BOM), 맨 위 제목 줄·빈 줄·쉼표만 있는 줄',
    format: 'csv-utf8',
    sheets: [
      {
        name: 'Sheet1',
        rows: [
          ['3학년 진로 설문'],
          [],
          ['', '', ''],
          ['학번 이름', '진로 희망', '그렇게 정한 이유'],
          ['30101 김가나', '환경 공학자', LONG[0]],
          ['30102 이다라', '과학 교사', LONG[1]],
          ['30103 박마바', '아직 고민 중', LONG[2]],
        ],
      },
    ],
    expect: {
      meta: [],
      identity: { '학번 이름': 'idName' },
      questionNos: [2, 3],
      first: { studentId: '30101', name: '김가나' },
      students: 3,
    },
  },
  {
    id: 'multi-sheet',
    label: '여러 시트(앞에 요약 시트, 뒤에 메모 시트) — 응답 시트를 골라야 함',
    format: 'xlsx',
    sheets: [
      {
        name: '요약',
        rows: [
          ['문항', '응답 수', '평균 글자 수'],
          ['좋았던 점', 6, 42],
          ['아쉬운 점', 6, 30],
        ],
      },
      {
        name: '응답',
        rows: [
          ['응답일시', '학번 이름', '좋았던 점', '아쉬운 점'],
          ...P.map(([id, n], i) => [`2026-12-08 09:0${i}`, `${id} ${n}`, LONG[i], LONG[(i + 1) % 6]]),
        ],
      },
      { name: '메모', rows: [['담당 교사 확인용']] },
    ],
    expect: {
      sheet: '응답',
      meta: ['응답일시'],
      identity: { '학번 이름': 'idName' },
      questionNos: [2, 3],
      first: { studentId: '10201', name: '김가나' },
      students: 6,
    },
  },
  {
    id: 'email-only',
    label: '이메일만 있고 학번·이름 칸이 없음 → 「확인 필요」',
    format: 'xlsx',
    sheets: [
      {
        name: '설문지 응답 시트1',
        rows: [
          ['타임스탬프', '이메일 주소', '수업 소감', '더 해 보고 싶은 활동'],
          ...P.slice(0, 4).map(([id], i) => [d(8, 9, i), `s${id}@example.school`, LONG[i], LONG[(i + 2) % 6]]),
        ],
      },
    ],
    expect: {
      meta: ['타임스탬프', '이메일 주소'],
      identity: {},
      missingIdentity: true,
      questionNos: [1, 2],
      first: { studentId: '10201', name: '' },
      students: 4,
    },
  },
  {
    id: 'choice-mixed',
    label: '객관식 칸이 섞임(만족도, 여러 개 고르기, 1~5 척도)',
    format: 'xlsx',
    sheets: [
      {
        name: '응답',
        rows: [
          ['응답일시', '학번 이름', '수업 만족도', '좋았던 단원(여러 개 고르기)', '그 단원이 좋았던 이유', '실험 참여 정도(1~5)'],
          ...P.map(([id, n], i) => [
            `2026-12-0${i + 1} 11:00`,
            `${id} ${n}`,
            ['매우 만족', '만족', '보통', '만족', '매우 만족', '만족'][i],
            ['물질의 규칙성, 에너지', '에너지', '물질의 규칙성, 생명 시스템', '생명 시스템, 에너지', '에너지', '물질의 규칙성'][i],
            LONG[i],
            ['5', '4', '3', '4', '5', '4'][i],
          ]),
        ],
      },
    ],
    expect: {
      meta: ['응답일시'],
      identity: { '학번 이름': 'idName' },
      questionNos: [2, 3, 4, 5],
      choiceNos: [2, 3, 5],
      first: { studentId: '10201', name: '김가나' },
      students: 6,
    },
  },
  {
    id: 'few-questions',
    label: '문항이 2개뿐',
    format: 'xlsx',
    sheets: [
      {
        name: 'Sheet1',
        rows: [
          ['응답일시', '학번 이름', '좋았던 점', '아쉬운 점'],
          ...P.slice(0, 3).map(([id, n], i) => [`2026-12-0${i + 1} 11:00`, `${id} ${n}`, LONG[i], '없음']),
        ],
      },
    ],
    expect: {
      meta: ['응답일시'],
      identity: { '학번 이름': 'idName' },
      questionNos: [2, 3],
      first: { studentId: '10201', name: '김가나' },
      students: 3,
    },
  },
  {
    id: 'csv-euckr',
    label: 'CSV(EUC-KR, 엑셀에서 저장한 한글 CSV), 학번·성명 따로',
    format: 'csv-euckr',
    sheets: [
      {
        name: 'Sheet1',
        rows: [
          ['응답일시', '학번', '성명', '수업 소감'],
          ...P.slice(0, 4).map(([id, n], i) => [`2026-12-07 10:0${i}`, id, n, LONG[i]]),
        ],
      },
    ],
    expect: {
      meta: ['응답일시'],
      identity: { 학번: 'id', 성명: 'name' },
      questionNos: [3],
      first: { studentId: '10201', name: '김가나' },
      students: 4,
    },
  },
  {
    id: 'prefixed-room',
    label: '문항 제목에 「2.」「3.」 번호가 있고 앞에 학번·이름 칸 하나',
    format: 'xlsx',
    sheets: [
      {
        name: 'Sheet1',
        rows: [
          ['응답일시', '학번 이름', '2. 이번 프로젝트에서 맡은 일', '3. 2번 일을 하며 배운 점'],
          ...P.slice(0, 3).map(([id, n], i) => [`2026-12-0${i + 1} 11:00`, `${id} ${n}`, LONG[i], LONG[i + 3]]),
        ],
      },
    ],
    expect: {
      meta: ['응답일시'],
      identity: { '학번 이름': 'idName' },
      questionNos: [2, 3],
      first: { studentId: '10201', name: '김가나' },
      students: 3,
    },
  },
  {
    id: 'prefixed-roster',
    label: '반·번호·이름 따로(학년 없음) 뒤 「1.」「2.」 문항',
    format: 'xlsx',
    sheets: [
      {
        name: 'Sheet1',
        rows: [
          ['반', '번호', '이름', '1. 이번 프로젝트에서 맡은 일', '2. 1번 일을 하며 배운 점'],
          ...P.slice(0, 3).map(([, n], i) => [3, i + 15, n, LONG[i], LONG[i + 3]]),
        ],
      },
    ],
    expect: {
      meta: [],
      identity: { 반: 'class', 번호: 'number', 이름: 'name' },
      questionNos: [1, 2],
      first: { studentId: '0315', name: '김가나' },
      students: 3,
    },
  },
  {
    id: 'unclear-header',
    label: '제목이 「누구」이고 이름만 적힌 칸 → 학번·이름 칸으로 확정하지 않고 확신 낮음',
    format: 'xlsx',
    sheets: [
      {
        name: 'Sheet1',
        rows: [
          ['응답일시', '누구', '오늘 실험에서 알게 된 점'],
          ...P.slice(0, 4).map(([, n], i) => [`2026-12-0${i + 1} 11:00`, n, LONG[i]]),
        ],
      },
    ],
    expect: {
      meta: ['응답일시'],
      identity: {},
      missingIdentity: true,
      questionNos: [1, 2],
      students: 4,
    },
  },
];

// ───────────── 파일 바이트 만들기 ─────────────

function csvCell(v: Cell): string {
  const s = v instanceof Date ? v.toISOString() : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(rows: Cell[][]): string {
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

let eucKrMap: Map<string, number[]> | null = null;
/** EUC-KR(CP949) 바꿈 표: 내장 TextDecoder로 두 바이트 글자를 모두 풀어 거꾸로 만듦 */
function eucKrEncode(text: string): Uint8Array {
  if (!eucKrMap) {
    eucKrMap = new Map();
    const dec = new TextDecoder('euc-kr');
    for (let a = 0x81; a <= 0xfe; a++) {
      for (let b = 0x41; b <= 0xfe; b++) {
        const ch = dec.decode(new Uint8Array([a, b]));
        if (ch.length === 1 && ch !== '�' && !eucKrMap.has(ch)) eucKrMap.set(ch, [a, b]);
      }
    }
  }
  const out: number[] = [];
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (code < 0x80) out.push(code);
    else {
      const bytes = eucKrMap.get(ch);
      if (!bytes) throw new Error(`EUC-KR로 바꿀 수 없는 글자: ${ch}`);
      out.push(...bytes);
    }
  }
  return new Uint8Array(out);
}

const toBuf = (u: Uint8Array): ArrayBuffer => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

/** 합성 설문 → 파일 바이트(xlsx 또는 CSV) */
export function fixtureFile(f: Fixture): ArrayBuffer {
  if (f.format === 'xlsx') {
    const wb = XLSX.utils.book_new();
    for (const s of f.sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s.rows, { cellDates: true }), s.name);
    return XLSX.write(wb, { type: 'array', bookType: 'xlsx', cellDates: true }) as ArrayBuffer;
  }
  const csv = toCsv(f.sheets[0].rows);
  if (f.format === 'csv-utf8') return toBuf(new TextEncoder().encode(`﻿${csv}`));
  return toBuf(eucKrEncode(csv));
}

/** 이 설문에 들어 있는 학생 이름·학번·이메일(가림 시험용) */
export function fixtureSecrets(f: Fixture): string[] {
  const out = new Set<string>();
  for (const s of f.sheets) {
    for (const r of s.rows) {
      for (const c of r) {
        const v = String(c);
        for (const [id, n] of P) {
          if (v.includes(n)) out.add(n);
          if (v.includes(id)) out.add(id);
        }
        if (/@/.test(v)) out.add(v);
      }
    }
  }
  return [...out];
}
