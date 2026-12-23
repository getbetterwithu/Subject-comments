/** 표현 정하기의 고정 10문제: 말투 차이 10가지 공통 틀 및 새 3축 묶음 10판(접수51, AI를 부르지 않음) */
import { TONE_AXES, encodeAxis, oppositeSide, type ToneAxisId, type TonePair } from '../ai/tasks';
import data from './data/tonePairs.fixed.json';
import comboData from './data/tonePairs.combo.json';

/** 말투 차이 하나. axis는 고른 결과를 세는 코드의 축, aSide는 왼쪽(a)에 놓을 쪽(0: 첫째 쪽, 1: 둘째 쪽) */
export interface ToneFrame { no: number; axis: ToneAxisId; aSide: 0 | 1; name: string; desc: string }

/** [축의 첫째 쪽 문장, 둘째 쪽 문장] */
export type FixedPair = readonly [string, string];

/** 3축 묶음 1판 자료(접수51) */
export interface ComboRoundRow {
  round: number;
  a: string;
  b: string;
  aSides: Partial<Record<ToneAxisId, string>>;
}

export interface ComboPairsData {
  axes: ToneAxisId[];
  rounds: ToneAxisId[][];
  subjects: Record<string, ComboRoundRow[]>;
}

export const TONE_FRAMES = data.frames as readonly ToneFrame[];
export const FIXED_COMMON = data.common as unknown as readonly FixedPair[];
export const FIXED_SUBJECTS = data.subjects as unknown as Readonly<Record<string, readonly FixedPair[]>>;
export const COMBO_DATA = comboData as unknown as ComboPairsData;
export const COMBO_ROUNDS = COMBO_DATA.rounds;
export const COMBO_SUBJECTS = COMBO_DATA.subjects;

/** 고정 문제의 씨앗. AI가 만든 문제는 1부터 */
export const FIXED_SEED = 0;

/** 과목 이름에 이 말이 있으면 그 과목의 쌍을 씀. 위에서부터 먼저 맞는 것(좁은 말이 넓은 말보다 앞) */
const SUBJECT_WORDS: readonly (readonly [string, readonly string[]])[] = [
  ['기술가정', ['기술가정', '기술', '가정', '기가']],
  ['정보', ['정보', '코딩', '프로그래밍', '인공지능']],
  ['수학', ['수학', '대수', '미적분', '기하', '확률과통계']],
  ['한문', ['한문']],
  ['영어', ['영어']],
  ['국어', ['국어', '문학', '독서', '화법', '작문', '언어와매체', '문법']],
  ['역사', ['역사', '한국사', '세계사', '동아시아사']],
  ['도덕', ['도덕', '윤리']],
  ['사회', ['사회', '지리', '경제', '정치', '법과']],
  ['과학', ['과학', '물리', '화학', '생명', '지구', '생물']],
  ['음악', ['음악']],
  ['미술', ['미술']],
  ['체육', ['체육', '스포츠', '운동과건강']],
  ['진로', ['진로']],
];

/** 과목 이름에서 고정 쌍이 있는 과목을 찾음. 목록에 없으면 null(공통 쌍을 씀) */
export function fixedSubjectOf(title: string): string | null {
  const t = title.replace(/[\s·ㆍ・･.,/()\-_]+/g, '');
  if (!t) return null;
  return SUBJECT_WORDS.find(([, words]) => words.some((x) => t.includes(x)))?.[0] ?? null;
}

/** 3축 묶음 1판의 좌우를 섞어 TonePair로 변환 */
function comboRowToPair(row: ComboRoundRow, swap: boolean): TonePair {
  if (!swap) {
    return {
      no: row.round,
      axis: `combo|${Object.keys(row.aSides).join('+')}`,
      a: row.a,
      b: row.b,
      aSides: { ...row.aSides },
    };
  }
  const flipped: Partial<Record<ToneAxisId, string>> = {};
  for (const [k, v] of Object.entries(row.aSides) as [ToneAxisId, string][]) {
    flipped[k] = oppositeSide(k, v) ?? v;
  }
  return {
    no: row.round,
    axis: `combo|${Object.keys(flipped).join('+')}`,
    a: row.b,
    b: row.a,
    aSides: flipped,
  };
}

/** 과목에 맞는 새 3축 묶음 10판(접수51). 판마다 결정적 규칙으로 좌우를 섞음. 해당 과목이 없으면 null */
export function comboTonePairs(title: string, club = false, swapSeed?: number): TonePair[] | null {
  const subject = club ? null : fixedSubjectOf(title);
  const key = subject && COMBO_SUBJECTS[subject] ? subject : (!subject && COMBO_SUBJECTS['공통'] ? '공통' : null);
  const rows = key ? COMBO_SUBJECTS[key] : null;
  if (!rows?.length) return null;
  const seed = swapSeed ?? [...(title || 'common')].reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0, 7);
  return rows.map((row, i) => comboRowToPair(row, ((seed + i * 7 + (row.round >> 1)) & 1) === 1));
}

/** 그 과목의 예전 고정 10문제(단일 축). 동아리이거나 과목이 목록에 없으면 공통 쌍 */
export function fixedTonePairs(title: string, club = false): TonePair[] {
  const subject = club ? null : fixedSubjectOf(title);
  const rows = (subject && FIXED_SUBJECTS[subject]) || FIXED_COMMON;
  return TONE_FRAMES.map((f, i): TonePair => {
    const sides = TONE_AXES[f.axis].sides;
    const b = f.aSide ? 0 : 1;
    return { no: f.no, axis: encodeAxis(f.axis, sides[f.aSide].id, sides[b].id), a: rows[i]![f.aSide], b: rows[i]![b] };
  });
}

/** 화면 기본 10문제: 새 3축 묶음 자료가 있는 과목은 묶음 방식으로, 없으면 예전 고정 쌍으로 */
export function defaultTonePairs(title: string, club = false): TonePair[] {
  return comboTonePairs(title, club) ?? fixedTonePairs(title, club);
}
