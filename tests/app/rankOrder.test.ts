import { describe, it, expect } from 'vitest';
import {
  initialRank, moveTo, moveUp, moveDown, moveTop, skip, useAgain, dropAt, savedOrder, restoreRank, rankedNamesOf, CHECK_NOTICE,
} from '../../src/app/screens/rank.logic';
import { validOrder, rankedNames } from '../../src/app/screens/cup.logic';

const cands = ['가', '나', '다', '라'].map((name, i) => ({ id: i + 1, name, core: '', example: '' }));

describe('역량 순서 계산', () => {
  it('처음 순서: 횟수 많은 순, 같으면 받은 순서, 횟수 없으면 받은 순서', () => {
    expect(initialRank(4, [1, 3, 3, 0]).order).toEqual([1, 2, 0, 3]);
    expect(initialRank(3).order).toEqual([0, 1, 2]);
  });

  it('옛 대결 순서가 전체를 담으면 처음 순서로 가져옴, 아니면 무시', () => {
    expect(initialRank(4, [9, 0, 0, 0], [2, 0, 3, 1]).order).toEqual([2, 0, 3, 1]);
    expect(initialRank(4, null, [2, 0]).order).toEqual([0, 1, 2, 3]);
  });

  it('옮기기는 원본을 바꾸지 않음', () => {
    const r = initialRank(4);
    expect(moveTo(r, 0, 2).order).toEqual([1, 2, 0, 3]);
    expect(moveDown(r, 0).order).toEqual([1, 0, 2, 3]);
    expect(moveUp(r, 3).order).toEqual([0, 1, 3, 2]);
    expect(moveTop(r, 2).order).toEqual([2, 0, 1, 3]);
    expect(r.order).toEqual([0, 1, 2, 3]);
    expect(moveUp(r, 0)).toBe(r);
    expect(moveTo(r, 0, 9)).toBe(r);
  });

  it('쓰지 않음: 선 아래로 내리고 다시 올리며, 마지막 하나는 내릴 수 없고, 선을 넘어 끌리지 않음', () => {
    let r = initialRank(3);
    r = skip(r, 0);
    expect(r).toEqual({ order: [1, 2, 0], used: 2 });
    expect(moveDown(r, 1)).toBe(r);
    expect(moveTo(r, 0, 2)).toEqual({ order: [2, 1, 0], used: 2 });
    r = skip(r, 0);
    expect(r.used).toBe(1);
    expect(skip(r, 0)).toBe(r);
    expect(useAgain(r, 1)).toEqual({ order: [2, 1, 0], used: 2 });
    expect(moveTop(r, 2).order).toEqual([0, 2, 1]);
  });

  it('저장본은 후보 전체를 담아 validOrder를 통과하고, 되살리면 같은 상태', () => {
    const r = skip(initialRank(4), 1);
    const saved = savedOrder(r);
    expect(validOrder(cands, saved, { b: { n: 4 }, hist: [], candidateKey: undefined })).toEqual(saved);
    expect(validOrder(cands, saved.slice(0, r.used), { b: { n: 4 }, hist: [] })).toBeNull();
    expect(restoreRank(4, saved, r.used)).toEqual(r);
    expect(restoreRank(4, saved)?.used).toBe(4);
    expect(restoreRank(4, [0, 1])).toBeNull();
  });

  it('내보내기는 쓰지 않음을 빼고 rankedNames와 같은 모양', () => {
    const r = skip(moveTop(initialRank(4), 2), 3);
    expect(rankedNamesOf(cands, r)).toEqual(rankedNames(cands, [2, 0, 1]));
    expect(rankedNamesOf(cands, r)).toEqual(['3: 다', '1: 가', '2: 나']);
  });

  it('끌어서 놓기: 선을 넘기면 쓰지 않음·다시 쓰기로 옮기고, 마지막 하나는 선 아래로 못 내림', () => {
    const r = initialRank(4);
    expect(dropAt(r, 0, 3, true)).toEqual({ order: [1, 2, 3, 0], used: 3 });
    expect(dropAt(r, 0, 2, false)).toEqual({ order: [1, 2, 0, 3], used: 4 });
    const s = skip(skip(r, 3), 2);
    expect(s).toEqual({ order: [0, 1, 2, 3], used: 2 });
    expect(dropAt(s, 3, 0, false)).toEqual({ order: [3, 0, 1, 2], used: 3 });
    expect(dropAt(s, 2, 3, true)).toEqual({ order: [0, 1, 3, 2], used: 2 });
    const one = { order: [0, 1], used: 1 };
    expect(dropAt(one, 0, 1, true)).toBe(one);
    expect(dropAt(r, 9, 0, false)).toBe(r);
  });

  it('확인 안내 문구', () => {
    expect(CHECK_NOTICE).toContain('꼭 확인하고 필요하면 정정해 주세요');
  });
});
