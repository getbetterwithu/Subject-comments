/** 역량 순서 정하기의 순수 계산: 한 목록에서 옮기기, 「쓰지 않음」, 저장·내보내기 */
import type { Competency } from '../../types';
import { rankedNames } from './cup.logic';

/** 두 화면(작업 표·내보내기)이 같이 쓰는 확인 안내 */
export const CHECK_NOTICE = '학생이 응답한 교과 지식은 부정확할 수 있으므로 내용을 꼭 확인하고 필요하면 정정해 주세요.';

/**
 * order: 후보 위치 전체(0..n-1)를 한 번씩, 쓰는 역량이 앞.
 * used: 앞에서부터 몇 개가 순위에 드는지(나머지는 「쓰지 않음」). 1 이상 n 이하.
 */
export interface Rank {
  order: number[];
  used: number;
}

const isPerm = (a: unknown, n: number): a is number[] =>
  Array.isArray(a) && a.length === n && new Set(a).size === n && a.every((i) => Number.isInteger(i) && i >= 0 && i < n);

/**
 * 처음 순서. 옛 대결 순서(legacy)가 후보 전체를 담고 있으면 그대로,
 * 아니면 응답에 나온 횟수(counts, 후보 위치별)가 많은 순(같으면 받은 순서), 횟수가 없으면 받은 순서.
 */
export function initialRank(n: number, counts?: readonly number[] | null, legacy?: unknown): Rank {
  const size = Math.max(0, Math.floor(n));
  if (size > 0 && isPerm(legacy, size)) return { order: [...legacy], used: size };
  const order = Array.from({ length: size }, (_, i) => i);
  if (counts && counts.length === size) order.sort((a, b) => (counts[b] ?? 0) - (counts[a] ?? 0) || a - b);
  return { order, used: size };
}

function inRange(r: Rank, i: number): boolean {
  return Number.isInteger(i) && i >= 0 && i < r.order.length;
}

/** 자리 from의 역량을 자리 to로 옮김(선을 넘지 않음). 잘못된 자리면 그대로 */
export function moveTo(r: Rank, from: number, to: number): Rank {
  if (!inRange(r, from) || !inRange(r, to) || from === to) return r;
  const ranked = from < r.used;
  const lo = ranked ? 0 : r.used;
  const hi = ranked ? r.used - 1 : r.order.length - 1;
  const dest = Math.min(hi, Math.max(lo, to));
  if (dest === from) return r;
  const order = r.order.slice();
  const [x] = order.splice(from, 1);
  order.splice(dest, 0, x!);
  return { order, used: r.used };
}

/**
 * 끌어서 놓기. slot은 놓은 뒤 목록에서의 자리, belowLine은 기준선 아래에 놓았는지.
 * 선을 넘기면 skip·useAgain으로 옮긴 뒤 같은 쪽 안에서 자리를 맞춤(마지막 하나는 선 아래로 못 내림)
 */
export function dropAt(r: Rank, from: number, slot: number, belowLine: boolean): Rank {
  if (!inRange(r, from)) return r;
  let cur = r;
  let at = from;
  if (from < r.used && belowLine) {
    const s = skip(r, from);
    if (s !== r) { cur = s; at = r.used - 1; }
  } else if (from >= r.used && !belowLine) {
    cur = useAgain(r, from);
    at = r.used;
  }
  return moveTo(cur, at, slot);
}

export const moveUp = (r: Rank, at: number): Rank => moveTo(r, at, at - 1);
export const moveDown = (r: Rank, at: number): Rank => moveTo(r, at, at + 1);

/** 맨 위로. 「쓰지 않음」에 있던 역량이면 순위에 올려 1위로 */
export function moveTop(r: Rank, at: number): Rank {
  if (!inRange(r, at)) return r;
  return at < r.used ? moveTo(r, at, 0) : moveTo(useAgain(r, at), r.used, 0);
}

/** 순위에서 빼서 「쓰지 않음」의 맨 위로. 마지막 하나는 뺄 수 없음 */
export function skip(r: Rank, at: number): Rank {
  if (!inRange(r, at) || at >= r.used || r.used <= 1) return r;
  const order = r.order.slice();
  const [x] = order.splice(at, 1);
  order.splice(r.used - 1, 0, x!);
  return { order, used: r.used - 1 };
}

/** 「쓰지 않음」에서 순위의 맨 아래로 되돌림 */
export function useAgain(r: Rank, at: number): Rank {
  if (!inRange(r, at) || at < r.used) return r;
  const order = r.order.slice();
  const [x] = order.splice(at, 1);
  order.splice(r.used, 0, x!);
  return { order, used: r.used + 1 };
}

/** 순위에 드는 후보 위치(1위부터) */
export const rankedIndexes = (r: Rank): number[] => r.order.slice(0, r.used);

/** 저장본에 담을 순서: 후보 전체를 담아 지금 cup 저장 검사(validOrder)를 그대로 통과함 */
export const savedOrder = (r: Rank): number[] => [...r.order];

/**
 * 저장된 순서와 순위에 드는 수(used)로 되살림. 순서가 후보 전체가 아니면 null.
 * used가 없거나 범위를 벗어나면 전부 순위에 든 것으로 봄.
 */
export function restoreRank(n: number, order: unknown, used?: unknown): Rank | null {
  if (!isPerm(order, n) || n < 1) return null;
  const u = typeof used === 'number' && Number.isInteger(used) && used >= 1 && used <= n ? used : n;
  return { order: [...order], used: u };
}

/** 초안 작업이 받는 이름 목록(cup.logic.ts의 rankedNames와 같은 모양). 「쓰지 않음」은 빠짐 */
export function rankedNamesOf(candidates: Competency[], r: Rank): string[] {
  return rankedNames(candidates, rankedIndexes(r));
}
