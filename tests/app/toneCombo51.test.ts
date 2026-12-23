import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import '../../src/app/screens/pairs';
import {
  TONE_AXES, answeredPairs, codeReadings, finalizeToneDecision, oppositeSide, ownToneSamples,
  tallyReadings, toneDecisionTask, type ToneAxisId, type TonePair, type TonePick,
} from '../../src/ai/tasks';
import { hasBanned } from '../../src/rules/bannedWords';
import { COMBO_DATA, COMBO_ROUNDS, COMBO_SUBJECTS, comboTonePairs, defaultTonePairs } from '../../src/app/tonePairsFixed';
import { allPicked, decideKey, diffWords, readToneWork } from '../../src/app/toneFlow';
import { mountShell, show } from '../../src/app/router';
import { clearAll, emptyState, replaceState, update, work } from '../../src/app/store';
import { setMock } from '../../src/app/ai';

describe('접수51 3축 묶음 조합표와 자료', () => {
  it('10판 조합은 판마다 서로 다른 3축이고, 6개 축이 모두 정확히 5번씩 나옴', () => {
    expect(COMBO_DATA.axes).toEqual(['ending', 'join', 'opening', 'focus', 'wording', 'modifier']);
    expect(COMBO_ROUNDS).toHaveLength(10);
    const counts = new Map<string, number>();
    for (const round of COMBO_ROUNDS) {
      expect(round).toHaveLength(3);
      expect(new Set(round).size).toBe(3);
      for (const axis of round) counts.set(axis, (counts.get(axis) ?? 0) + 1);
    }
    expect(Object.fromEntries(counts)).toEqual({
      ending: 5, join: 5, opening: 5, focus: 5, wording: 5, modifier: 5,
    });
  });

  it('14과목 모두 판마다 금지어가 없고, 좌우 모두 다른 부분 강조가 있으며 좌우가 섞일 때 aSides도 반대로 뒤집힘', () => {
    const subjects = Object.keys(COMBO_SUBJECTS);
    expect(subjects).toHaveLength(14);
    for (const [subj, rows] of Object.entries(COMBO_SUBJECTS)) {
      expect(rows, subj).toHaveLength(10);
      for (const r of rows) {
        const expected = COMBO_ROUNDS[r.round - 1]!;
        expect(Object.keys(r.aSides).sort(), `${subj} ${r.round}`).toEqual([...expected].sort());
        expect(hasBanned(r.a), `${subj} ${r.round} a`).toBe(false);
        expect(hasBanned(r.b), `${subj} ${r.round} b`).toBe(false);
        const [da, db] = diffWords(r.a, r.b);
        expect(da.some((x) => x.diff), `${subj} ${r.round} left`).toBe(true);
        expect(db.some((x) => x.diff), `${subj} ${r.round} right`).toBe(true);
      }
      const pairs = comboTonePairs(subj)!;
      expect(pairs).toHaveLength(10);
      // 좌우가 최소 한 번 이상 서로 바뀜
      const sameAsRaw = pairs.filter((p, i) => p.a === rows[i]!.a).length;
      expect(sameAsRaw).toBeGreaterThan(0);
      expect(sameAsRaw).toBeLessThan(10);
      // 뒤집힌 판의 aSides가 원본의 반대쪽인지 확인
      pairs.forEach((p, i) => {
        const raw = rows[i]!;
        const swapped = p.a === raw.b && p.b === raw.a;
        for (const [axis, rawSide] of Object.entries(raw.aSides) as [ToneAxisId, string][]) {
          expect(p.aSides?.[axis], `${subj} ${raw.round} ${axis}`).toBe(swapped ? oppositeSide(axis, rawSide) : rawSide);
        }
      });
    }
  });
});

describe('접수51 3축 집계(5:0 / 4:1 / 3:2)와 직접 쓰기 제외', () => {
  const makePair = (no: number, axes: ToneAxisId[], aSides: Partial<Record<ToneAxisId, string>>): TonePair => ({
    no, axis: `combo|${axes.join('+')}`, a: `${no}번 A문장.`, b: `${no}번 B문장.`, aSides,
  });

  it('5:0은 agree(high), 4:1은 lean(medium), 3:2는 split(약함·정하지 않음)으로 나뉨', () => {
    const pairs = COMBO_ROUNDS.map((axes, i) => {
      const aSides: Partial<Record<ToneAxisId, string>> = {};
      for (const ax of axes) aSides[ax] = TONE_AXES[ax].sides[0].id;
      return makePair(i + 1, axes, aSides);
    });
    // ending(1,3,5,7,9): 모두 a → 5:0
    // join(1,4,5,8,10): 1,4,5,8은 a, 10은 b → 4:1
    // opening(1,4,6,7,10): 1,4,7은 a, 6,10은 b → 3:2
    const picks: TonePick[] = [
      { no: 1, picked: 'a' }, { no: 2, picked: 'a' }, { no: 3, picked: 'a' }, { no: 4, picked: 'a' }, { no: 5, picked: 'a' },
      { no: 6, picked: 'b' }, { no: 7, picked: 'a' }, { no: 8, picked: 'a' }, { no: 9, picked: 'a' }, { no: 10, picked: 'b' },
    ];
    const tallies = new Map(tallyReadings(codeReadings(pairs, picks)).map((t) => [t.axis, t]));
    expect(tallies.get('ending')?.result).toBe('agree');
    expect(tallies.get('join')?.result).toBe('lean');
    expect(tallies.get('opening')?.result).toBe('split');
    expect(tallies.get('opening')?.winner).toBeUndefined();

    const { decision } = finalizeToneDecision({ mode: 'subject', subjectName: '과학', pairs, picks }, null);
    expect(decision.rules.find((r) => r.axis === 'ending')?.confidence).toBe('high');
    expect(decision.rules.find((r) => r.axis === 'join')?.confidence).toBe('medium');
    expect(decision.rules.some((r) => r.axis === 'opening')).toBe(false);
    expect(decision.undecided.some((u) => u.axis === 'opening')).toBe(true);
  });

  it('직접 쓰기(own) 판은 집계에서 빠지고 말투 예시(samples)로 넘어감', () => {
    const pairs = comboTonePairs('과학')!;
    const customText = '자료의 차이를 살펴 직접 정리하는 태도를 보임.';
    const picks: TonePick[] = pairs.map((p) => (p.no === 1 ? { no: 1, picked: 'own', text: customText } : { no: p.no, picked: 'a' }));

    expect(answeredPairs(pairs, picks).some((p) => p.no === 1)).toBe(false);
    expect(codeReadings(pairs, picks).some((r) => r.no === 1)).toBe(false);
    expect(ownToneSamples(picks)).toEqual([{ no: 1, text: customText }]);

    const built = toneDecisionTask.build({ mode: 'subject', subjectName: '과학', pairs, picks });
    expect(built.user).toContain('선생님이 직접 쓴 문장');
    expect(built.user).toContain(customText);

    const { decision } = finalizeToneDecision({ mode: 'subject', subjectName: '과학', pairs, picks }, null);
    expect(decision.samples.find((s) => s.no === 1)?.text).toBe(customText);
    expect(decision.rejected.some((s) => s.no === 1)).toBe(false);

    // ending은 1번이 빠져 4판만 집계됨
    const endingNos = tallyReadings(codeReadings(pairs, picks)).find((t) => t.axis === 'ending')?.nos ?? [];
    expect(endingNos).not.toContain(1);
    expect(endingNos).toHaveLength(4);
  });

  it('allPicked와 readToneWork는 aSides와 직접 쓰기(own)를 보존하고 빈 직접 쓰기는 미완료로 봄', () => {
    const pairs = defaultTonePairs('과학');
    const saved = readToneWork({
      pairs, seed: 0, picks: [{ no: 1, picked: 'own', text: '직접 쓴 문장.' }, { no: 2, picked: 'own', text: '   ' }],
      requests: [], decision: null, decidedKey: '', preview: '', confirmed: false,
    })!;
    expect(saved.pairs[0]!.aSides).toEqual(pairs[0]!.aSides);
    expect(saved.picks).toEqual([{ no: 1, picked: 'own', text: '직접 쓴 문장.' }]);

    const allDone = { ...saved, picks: pairs.map((p) => (p.no === 1 ? { no: 1, picked: 'own' as const, text: '직접 쓴 문장.' } : { no: p.no, picked: 'a' as const })) };
    expect(allPicked(allDone)).toBe(true);
    expect(allPicked({ ...allDone, picks: allDone.picks.map((x) => (x.no === 1 ? { no: 1, picked: 'own' as const, text: '  ' } : x)) })).toBe(false);

    const w1 = { ...emptyState().works.subj, pairs: allDone };
    const w2 = { ...emptyState().works.subj, pairs: { ...allDone, picks: allDone.picks.map((x) => (x.no === 1 ? { no: 1, picked: 'own' as const, text: '다른 문장.' } : x)) } };
    expect(decideKey(w1)).not.toBe(decideKey(w2));
    expect(oppositeSide('ending', 'act')).toBe('shown');
  });
});

describe('접수51 문장 고르기 화면', () => {
  beforeEach(async () => {
    await clearAll();
    replaceState(emptyState());
    setMock(true);
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.querySelector('#app')!);
  });

  it('새 안내 문구와 직접 쓰기 단추를 보이고, 저장하면 집계 제외로 표시됨', () => {
    update((w) => {
      w.survey = { fileName: 's.csv', title: '과학', table: { sheetName: 's', sheetNames: ['s'], headers: [], rows: [] }, detected: { columns: [], questions: [], students: [], missingIdentity: false }, useQuestions: [], common: false, firstSemester: '' };
      w.cup = { candidates: [{ name: '탐구', core: '', example: '' }], play: null, order: [0] };
    });
    show('pairs');
    expect(document.querySelector('#pairsSampleNote')?.textContent).toContain('빠르게 읽고 덜 어색한 쪽을 고르세요. 정답은 없습니다.');
    const ownBtn = document.querySelector<HTMLButtonElement>('[data-act="own"][data-no="1"]')!;
    expect(ownBtn.textContent).toContain('둘 다 어색해요 · 직접 쓰기');
    ownBtn.click();
    const ta = document.querySelector<HTMLTextAreaElement>('textarea[data-own="1"]')!;
    ta.value = '실험 결과를 표로 정리해 비교함.';
    document.querySelector<HTMLButtonElement>('[data-own-save="1"]')!.click();
    expect(work().pairs!.picks).toEqual([{ no: 1, picked: 'own', text: '실험 결과를 표로 정리해 비교함.' }]);
    expect(document.body.textContent).toContain('직접 쓴 문장');
    expect(document.querySelector('.pr-no')?.textContent).toContain('1 / 10');
    expect(document.querySelector('.pr-no')?.textContent).not.toContain('문제');
    expect(document.querySelector('.pr-no')?.textContent).not.toContain('집계');
    expect(document.querySelector('[data-act="fresh"]')).toBeNull();
    expect(document.querySelector('.pr-bar-note')?.textContent).not.toContain('새 문제 받기');
    expect(document.querySelector('[data-left]')?.textContent).toBe('9개 남았습니다');
  });
});
