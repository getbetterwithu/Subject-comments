import { describe, expect, it } from 'vitest';
import { choose, curPair, matchesLeft, newPlay, ranking, undo, validOrder, rankedNames } from '../src/app/screens/cup.logic';

describe('candidate tournament', () => {
  for (const count of [1, 2, 3, 5, 9, 15, 17, 33]) {
    it(`preserves and ranks all ${count} candidates with byes`, () => {
      let play = newPlay(count);
      expect(play.b.n).toBe(count);
      if (count > 1) {
        const [winner, loser] = curPair(play.b);
        const next = choose(play, winner, loser);
        expect(ranking(undo(next).b)).toEqual([]);
        play = next;
      }
      while (!play.b.done) {
        const [winner, loser] = curPair(play.b);
        expect(winner).not.toBe(loser);
        const before = matchesLeft(play.b);
        play = choose(play, loser, winner);
        expect(matchesLeft(play.b)).toBe(before - 1);
      }
      expect(matchesLeft(play.b)).toBe(0);
      const order = ranking(play.b);
      expect(order).toHaveLength(count);
      expect(new Set(order).size).toBe(count);
      expect(order.every((i) => i >= 0 && i < count)).toBe(true);
    });
  }

  it('rejects missing, repeated, and out-of-range saved ranks', () => {
    const candidates = ['A', 'B'].map((name) => ({ name, core: '', example: '' }));
    expect(validOrder(candidates, [1, 0])).toEqual([1, 0]);
    expect(validOrder(candidates, [0])).toBeNull();
    expect(validOrder(candidates, [0, 0])).toBeNull();
    expect(validOrder(candidates, [0, 2])).toBeNull();
  });
});

it.each([1, 3, 7])('순위와 후보 번호를 함께 보존하고 교체를 감지함 %i', (n) => {
  const candidates = Array.from({ length: n }, (_, i) => ({ id: i + 1, name: '역량' + i, core: '', example: '' }));
  const order = candidates.map((_, i) => i).reverse();
  const play = newPlay(n, candidates);
  expect(validOrder(candidates, order, play)).toEqual(order);
  expect(rankedNames(candidates, order)[0]).toBe(n + ': 역량' + (n - 1));
  expect(validOrder(candidates, order, null)).toBeNull();
  candidates[0]!.name = '교체';
  expect(validOrder(candidates, order, play)).toBeNull();
});
