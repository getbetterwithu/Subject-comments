/** 표현 월드컵의 순수 계산: 가상 학생 3명 × 역량마다 문장 하나, 두 표현 중 고르기·다듬기·이전 */
import type { VirtualStudent, Work } from '../../types';

/** 「이전」으로 되돌릴 때 쓰는 한 시점 */
export interface ExprSnap {
  si: number;
  step: number;
  picks: string[][];
  pair: [string, string] | null;
  rejected: string[];
  requests: string[];
  refines: number;
}

/** w.expr.play에 그대로 저장되는 진행 상태(JSON) */
export interface ExprPlay extends ExprSnap {
  /** 역량 순서가 바뀌면 처음부터 */
  orderKey: string;
  hist: ExprSnap[];
  done: boolean;
}

/** 확정한 역량 순서(이름, 1위부터) */
export function compOrder(w: Work): string[] {
  const c = w.cup;
  if (!c?.order) return [];
  return c.order.map((i) => c.candidates[i]?.name).filter((n): n is string => !!n);
}

export const orderKeyOf = (order: string[]): string => order.join('\u0001');

export function newPlay(order: string[], students: VirtualStudent[]): ExprPlay {
  return {
    orderKey: orderKeyOf(order),
    si: 0,
    step: 0,
    picks: students.map(() => []),
    pair: null,
    rejected: [],
    requests: [],
    refines: 0,
    hist: [],
    done: false,
  };
}

/** 저장된 play가 쓸 만한 모양인지(JSON 올리기 등에 대비) */
export function asPlay(v: unknown, order: string[], students: VirtualStudent[]): ExprPlay | null {
  const p = v as ExprPlay | null;
  if (!p || typeof p !== 'object' || p.orderKey !== orderKeyOf(order)) return null;
  if (!Array.isArray(p.picks) || p.picks.length !== students.length || !Array.isArray(p.hist)) return null;
  return p;
}

/** 한 가상 학생이 쓸 역량(역량 순서대로). 순서에 없는 이름은 뒤에 */
export function studentComps(s: VirtualStudent, order: string[]): string[] {
  const rank = (c: string) => {
    const i = order.indexOf(c);
    return i < 0 ? order.length : i;
  };
  return [...s.comps].sort((a, b) => rank(a) - rank(b));
}

/** 지금 고를 문장의 대상. 다 끝났으면 null */
export function current(p: ExprPlay, students: VirtualStudent[], order: string[]):
  | { si: number; step: number; comp: string; total: number; student: VirtualStudent }
  | null {
  if (p.done) return null;
  const student = students[p.si];
  if (!student) return null;
  const comps = studentComps(student, order);
  const comp = comps[p.step];
  if (!comp) return null;
  return { si: p.si, step: p.step, comp, total: comps.length, student };
}

/** 지금까지 고른 문장(학생 순서 → 문장 순서) */
export const allPicks = (p: ExprPlay): string[] => p.picks.flat();

const snap = (p: ExprPlay): ExprSnap =>
  JSON.parse(
    JSON.stringify({ si: p.si, step: p.step, picks: p.picks, pair: p.pair, rejected: p.rejected, requests: p.requests, refines: p.refines }),
  ) as ExprSnap;

/** AI가 낸 두 표현을 받음. 떨어진 표현이 다시 오면 null(받지 않음) */
export function acceptPair(p: ExprPlay, pair: [string, string]): ExprPlay | null {
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
  const out = new Set(p.rejected.map(norm));
  if (pair.some((t) => out.has(norm(t))) || norm(pair[0]) === norm(pair[1])) return null;
  return { ...p, pair };
}

/** 「이 문장으로 할게요」: 고른 문장을 모으고 다른 쪽은 떨어뜨린 뒤 다음 문장(또는 다음 학생)으로 */
export function choose(p: ExprPlay, students: VirtualStudent[], order: string[], k: 0 | 1): ExprPlay {
  const cur = current(p, students, order);
  if (!cur || !p.pair) return p;
  const text = p.pair[k];
  const other = p.pair[1 - k]!;
  const picks = p.picks.map((a, i) => (i === p.si ? [...a, text] : [...a]));
  let si = p.si;
  let step = p.step + 1;
  let done = false;
  if (step >= cur.total) {
    si += 1;
    step = 0;
    if (si >= students.length) {
      done = true;
      si = students.length - 1;
      step = cur.total - 1;
    }
  }
  return {
    ...p,
    hist: [...p.hist, snap(p)],
    picks,
    si,
    step,
    pair: null,
    rejected: [...p.rejected, other],
    refines: 0,
    done,
  };
}

/** 「다듬기」: 두 표현을 모두 떨어뜨리고(다시 나오지 않음) 요청을 모음. AI에는 base·request를 보냄 */
export function refine(p: ExprPlay, k: 0 | 1, request: string): { play: ExprPlay; base: string; request: string } {
  const base = p.pair?.[k] ?? '';
  const req = request.trim();
  return {
    base,
    request: req,
    play: {
      ...p,
      hist: [...p.hist, snap(p)],
      pair: null,
      rejected: [...p.rejected, ...(p.pair ?? [])],
      requests: req ? [...p.requests, req] : p.requests,
      refines: p.refines + 1,
    },
  };
}

/** 「이전」 */
export function undo(p: ExprPlay): ExprPlay {
  const prev = p.hist[p.hist.length - 1];
  if (!prev) return p;
  return { ...p, ...prev, hist: p.hist.slice(0, -1), done: false };
}
