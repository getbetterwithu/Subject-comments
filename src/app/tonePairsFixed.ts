/** 표현 정하기의 고정 10문제: 말투 차이 10가지 공통 틀에 과목 소재만 바꿔 넣은 문장 쌍(AI를 부르지 않음) */
import { TONE_AXES, encodeAxis, type ToneAxisId, type TonePair } from '../ai/tasks';
import data from './data/tonePairs.fixed.json';

/** 말투 차이 하나. axis는 고른 결과를 세는 코드의 축, aSide는 왼쪽(a)에 놓을 쪽(0: 첫째 쪽, 1: 둘째 쪽) */
export interface ToneFrame { no: number; axis: ToneAxisId; aSide: 0 | 1; name: string; desc: string }

/** [축의 첫째 쪽 문장, 둘째 쪽 문장] */
export type FixedPair = readonly [string, string];

export const TONE_FRAMES = data.frames as readonly ToneFrame[];
export const FIXED_COMMON = data.common as unknown as readonly FixedPair[];
export const FIXED_SUBJECTS = data.subjects as unknown as Readonly<Record<string, readonly FixedPair[]>>;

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

/** 그 과목의 고정 10문제. 동아리이거나 과목이 목록에 없으면 과목 소재가 없는 공통 쌍 */
export function fixedTonePairs(title: string, club = false): TonePair[] {
  const subject = club ? null : fixedSubjectOf(title);
  const rows = (subject && FIXED_SUBJECTS[subject]) || FIXED_COMMON;
  return TONE_FRAMES.map((f, i): TonePair => {
    const sides = TONE_AXES[f.axis].sides;
    const b = f.aSide ? 0 : 1;
    return { no: f.no, axis: encodeAxis(f.axis, sides[f.aSide].id, sides[b].id), a: rows[i]![f.aSide], b: rows[i]![b] };
  });
}
