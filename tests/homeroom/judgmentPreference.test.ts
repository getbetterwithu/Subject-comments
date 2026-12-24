import { describe, expect, it } from 'vitest';
import { DEFAULTS, KNOWLEDGE } from '../../src/homeroom/ai/knowledge';
import { writerTone } from '../../src/homeroom/ai/tone';
import { newClass, restyleOf, styleBasisOf, type SavedDraft } from '../../src/homeroom/server/model';
import { writerMessage } from '../../src/homeroom/verify/messages';
import type { SkeletonRow } from '../../src/homeroom';

const tone = (front: number) => ({
  confirmed: true,
  sample: '맡은 일을 끝까지 마무리함.',
  picks: Object.fromEntries(DEFAULTS.tonePairs.map((p, i) => [p.id, p.a.judgmentPos === (i < front ? 'front' : 'back') ? 'a' : 'b'] as const)),
});

const rows: SkeletonRow[] = ['성실·책임', '자기주도', '배려·공감'].map((competency) => ({ competency, strength: 'repeated', facts: [] }));
const places = (front?: number, offered?: string[]) => writerMessage(
  { sources: [], request: '' },
  { grade: 1, ...(front === undefined ? {} : writerTone(tone(front), [])) },
  rows,
  KNOWLEDGE.guides,
  offered ? () => offered : undefined,
).split('\n').filter((line) => line.trim().startsWith('자리:'));

describe('확정한 표현에 따른 판단 자리', () => {
  it('앞쪽 7표면 판단을 앞에 둠', () => {
    expect(places(7)).toHaveLength(3);
    expect(places(7).every((line) => line.includes('앞에 두고'))).toBe(true);
  });

  it('뒤쪽 7표라도 세 번째 연속 보임을 피함', () => {
    const lines = places(3);
    expect(lines.slice(0, 2).every((line) => line.includes('행동을 앞에'))).toBe(true);
    expect(lines[2]).toContain('앞에 두고');
  });

  it('5대5 또는 선호 문구가 없으면 기존 규칙을 적용함', () => {
    expect(places(5)).toEqual(places());
    expect(places(7, ['맡은 일을 꾸준히 하는 모습을 꾸준히 보임'])).toEqual(places(undefined, ['맡은 일을 꾸준히 하는 모습을 꾸준히 보임']));
    expect(writerTone({ ...tone(7), confirmed: false }, [])).toEqual({});
  });

  it('본보기 글이 같아도 선호가 바뀌면 기존 초안에 바뀐 기준을 표시함', () => {
    const c = newClass('c1', { level: 'ms', grade: 2, semester: '2학기', classNo: '1', charLimit: 300, hasPrevTerm: 'none' });
    c.tone = tone(7);
    const draft = { styleBasis: styleBasisOf(c) } as SavedDraft;
    const student = { ...c.students[0]!, draft };
    expect(restyleOf(student, 'ok', styleBasisOf(c))).toBeNull();
    c.tone = tone(3);
    expect(restyleOf(student, 'ok', styleBasisOf(c))).toBe('stale');
  });
});
