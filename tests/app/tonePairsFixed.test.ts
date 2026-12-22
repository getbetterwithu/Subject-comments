// 표현 정하기 고정 쌍(말투 차이 10가지 공통 틀 × 14과목 + 공통) 자료 검사. AI를 부르지 않음.
import { describe, expect, it } from 'vitest';
import { AXIS_COUNTS, parseAxis, tonePairProblems } from '../../src/ai/tasks';
import { hasBanned, plainWords } from '../../src/rules/bannedWords';
import { sentenceLength } from '../../src/rules/toneMatch';
import { diffWords } from '../../src/app/toneFlow';
import { FIXED_COMMON, FIXED_SUBJECTS, TONE_FRAMES, fixedSubjectOf, fixedTonePairs } from '../../src/app/tonePairsFixed';

const SUBJECTS = ['과학', '국어', '수학', '영어', '사회', '역사', '도덕', '음악', '미술', '체육', '기술가정', '정보', '진로', '한문'];
const SETS = [['공통', FIXED_COMMON] as const, ...Object.entries(FIXED_SUBJECTS)];
const ROWS = SETS.flatMap(([name, rows]) => rows.map((r, i) => ({ name, frame: TONE_FRAMES[i]!, first: r[0], second: r[1] })));

/** 두 보기의 길이 차 기준(공백 포함, 끝 마침표 제외): 4자 안. 꾸미는 말을 넣는 틀만 넣은 말 두 개만큼인 8자 안 */
const MAX_GAP = 4;
const MAX_GAP_MODIFIER = 8;
/** 문장에 쓸 수 있는 글자: 한글, 빈칸, 쉼표, 마침표(숫자, 영문, 가운뎃점, 따옴표, 괄호 없음) */
const ALLOWED = /^[가-힣 ,.]+$/;
/** AI가 쓴 티가 나는 말 */
const AI_WORDS = /탁월|돋보|뛰어남|우수함|훌륭|함양|를 통해|을 통해|통하여|역량을 기름|인상적임|엿보임|귀감|모범|적극적|다양한/;
const nominal = (s: string): boolean => {
  const last = s.trim().replace(/\.$/, '').slice(-1);
  return /[가-힣]/.test(last) && (last.charCodeAt(0) - 0xac00) % 28 === 16;
};

describe('말투 차이 10가지 공통 틀', () => {
  it('열 가지이고 번호·이름·설명이 있으며 이름이 겹치지 않음', () => {
    expect(TONE_FRAMES.map((f) => f.no)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(new Set(TONE_FRAMES.map((f) => f.name)).size).toBe(10);
    for (const f of TONE_FRAMES) expect(f.name && f.desc.length >= 10).toBeTruthy();
  });

  it('고른 결과를 세는 축과 맞음: 네 축은 두 번, 두 축은 한 번 묻고, 같은 축은 다섯 문제 떨어져 좌우를 바꿔 놓음', () => {
    const count = new Map<string, number>();
    for (const f of TONE_FRAMES) count.set(f.axis, (count.get(f.axis) ?? 0) + 1);
    expect(Object.fromEntries(count)).toEqual(AXIS_COUNTS);
    for (const f of TONE_FRAMES.slice(0, 5)) {
      const twin = TONE_FRAMES.find((x) => x.axis === f.axis && x.no !== f.no);
      if (!twin) continue;
      expect(twin.no - f.no).toBe(5);
      expect(twin.aSide).not.toBe(f.aSide);
    }
  });
});

describe('고정 문장 쌍 자료', () => {
  it('14과목과 공통에 10쌍씩 모두 있음', () => {
    expect(Object.keys(FIXED_SUBJECTS).sort()).toEqual([...SUBJECTS].sort());
    for (const [name, rows] of SETS) expect(rows, name).toHaveLength(10);
    expect(ROWS).toHaveLength(150);
    for (const r of ROWS) expect(r.first && r.second && r.first !== r.second, `${r.name} ${r.frame.no}`).toBeTruthy();
    expect(new Set(ROWS.flatMap((r) => [r.first, r.second])).size).toBe(300);
  });

  it('두 보기의 길이가 거의 같음(4자 안, 꾸미는 말 틀은 8자 안)', () => {
    for (const r of ROWS) {
      const gap = Math.abs(sentenceLength(r.first) - sentenceLength(r.second));
      expect(gap, `${r.name} ${r.frame.no}: ${r.first} / ${r.second}`).toBeLessThanOrEqual(r.frame.axis === 'modifier' ? MAX_GAP_MODIFIER : MAX_GAP);
    }
  });

  it('금지어, 금지 문자, AI 티 나는 말이 없고 숫자를 지어내지 않음', () => {
    for (const r of ROWS) {
      for (const s of [r.first, r.second]) {
        expect(s, `${r.name} ${r.frame.no}`).toMatch(ALLOWED);
        expect(hasBanned(s), s).toBe(false);
        expect(s).not.toMatch(AI_WORDS);
        expect(plainWords(s)).toBe(s);
        expect(s.endsWith('.') && !s.includes('  ')).toBe(true);
      }
    }
  });

  it('모든 문장이 명사형 어미로 끝남', () => {
    for (const r of ROWS) {
      for (const part of [r.first, r.second].flatMap((s) => s.split(/(?<=\.)\s+/))) expect(nominal(part), part).toBe(true);
    }
  });

  it('쌍마다 그 틀의 한 가지만 다름(AI가 만든 쌍과 같은 검사를 통과)', () => {
    for (const r of ROWS) {
      const mode = r.name === '공통' ? 'club' : 'subject';
      expect(tonePairProblems(r.frame.axis, r.first, r.second, { mode, subjectName: r.name }), `${r.name} ${r.frame.no}`).toEqual([]);
    }
  });

  it('다른 부분 표시에 색이 칠해질 곳이 두 보기 모두에 있음', () => {
    for (const r of ROWS) {
      const [a, b] = diffWords(r.first, r.second);
      expect(a.some((p) => p.diff) || b.some((p) => p.diff), `${r.name} ${r.frame.no}`).toBe(true);
    }
  });
});

describe('과목 찾기와 10문제 만들기', () => {
  it('과목 이름에서 과목을 찾고, 목록에 없으면 공통', () => {
    const cases: [string, string | null][] = [
      ['과학', '과학'], ['통합과학', '과학'], ['2학년 과학', '과학'], ['국어', '국어'], ['수학', '수학'], ['영어', '영어'],
      ['사회', '사회'], ['통합사회', '사회'], ['역사', '역사'], ['한국사', '역사'], ['도덕', '도덕'], ['음악', '음악'], ['미술', '미술'],
      ['체육', '체육'], ['기술·가정', '기술가정'], ['기술가정', '기술가정'], ['정보', '정보'], ['진로', '진로'], ['진로와 직업', '진로'], ['한문', '한문'],
      ['철학', null], ['', null], ['과목', null],
    ];
    for (const [title, want] of cases) expect(fixedSubjectOf(title), title).toBe(want);
    for (const s of SUBJECTS) expect(fixedSubjectOf(s)).toBe(s);
  });

  it('10문제는 번호 1~10, 축 표시는 코드가 읽을 수 있는 꼴, 좌우는 틀이 정한 자리', () => {
    for (const title of [...SUBJECTS, '']) {
      const pairs = fixedTonePairs(title);
      expect(pairs.map((p) => p.no)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      const rows = title ? FIXED_SUBJECTS[title]! : FIXED_COMMON;
      pairs.forEach((p, i) => {
        const f = TONE_FRAMES[i]!;
        expect(parseAxis(p.axis)?.axis).toBe(f.axis);
        expect([p.a, p.b]).toEqual(f.aSide ? [rows[i]![1], rows[i]![0]] : [rows[i]![0], rows[i]![1]]);
      });
    }
    expect(fixedTonePairs('수학')[0]!.a).not.toBe(fixedTonePairs('과학')[0]!.a);
  });
});
