/** 표현 월드컵의 순수 계산: 가상 학생 3명 × 역량마다 문장 하나, 두 표현 중 고르기·다듬기·이전 */
import type { VirtualStudent, Work } from '../../types';
import type { ChoiceStep } from '../ai';
import { validOrder } from './cup.logic';
import { restoreRank, rankedNamesOf } from './rank.logic';

/** 「이전」으로 되돌릴 때 쓰는 한 시점 */
export interface ExprSnap {
  si: number;
  step: number;
  picks: string[][];
  pair: [string, string] | null;
  rejected: string[];
  /** 지금까지 받은 요청 전부(오래된 것 → 최신). 끝의 sentReqs.length개가 지금 문장의 요청 */
  requests: string[];
  /** 지금 문장에 한 요청(오래된 것 → 최신). 다음 문장으로 넘어가면 비움 */
  sentReqs: string[];
  /** 지금 문장에서 고른 표현 이력. 다음 문장으로 넘어가면 비움 */
  trail: ChoiceStep[];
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
  if (!c) return [];
  const order = validOrder(c.candidates, c.order, c.play);
  const r = order && restoreRank(c.candidates.length, order, c.used);
  return r ? rankedNamesOf(c.candidates, r) : [];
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
    sentReqs: [],
    trail: [],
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
  // 예전 저장본에는 문장별 요청·고른 이력이 없음. 예전에 들어간 이미지·링크 꼴 요청은 걸러 냄
  const reqs = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map(cleanRequest).filter(Boolean) : [];
  const fill = <T extends ExprSnap>(s: T): T => ({
    ...s,
    requests: reqs(s.requests),
    sentReqs: reqs(s.sentReqs),
    trail: Array.isArray(s.trail) ? s.trail : [],
  });
  return { ...fill(p), hist: p.hist.map(fill) };
}

/**
 * 요청 글 다듬기: 이미지·링크 꼴(「![…](…)」「[Image](…」, http…, www.…)은 빼고 남은 말만.
 * 남은 말이 없으면 빈 글(요청으로 넣지 않음)
 */
export function cleanRequest(text: string): string {
  const t = text
    .replace(/!?\[[^\]\n]*\]\([^)\s]*\)?/g, ' ')
    .replace(/\b(?:https?:\/\/|www\.)\S*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return /[\p{L}\p{N}]/u.test(t) ? t : '';
}

/**
 * 요청 하나 지우기. which가 'global'이면 앞에서 이어진 요청의 idx번째, 'sent'면 지금 문장 요청의 idx번째.
 * 지운 요청은 앞으로 AI에 보내지 않음: 고른 이력에 붙은 같은 요청, 「이전」용 지난 시점(hist)에 남은 같은 요청도 함께 뺌
 * (되돌려도 지운 요청이 살아나지 않게)
 */
export function removeRequest(p: ExprPlay, which: 'global' | 'sent', idx: number): ExprPlay {
  const g = p.requests.length - p.sentReqs.length;
  const at = which === 'global' ? idx : g + idx;
  if (!Number.isInteger(idx) || idx < 0 || (which === 'global' ? idx >= g : idx >= p.sentReqs.length)) return p;
  const text = p.requests[at];
  const strip = (trail: ChoiceStep[]): ChoiceStep[] =>
    trail.map((st) => {
      if (st.request !== text) return st;
      const { request: _drop, ...rest } = st;
      return rest;
    });
  const sentReqs = which === 'sent' ? p.sentReqs.filter((_, i) => i !== idx) : [...p.sentReqs];
  const hist = p.hist.map((h) => ({
    ...h,
    requests: h.requests.filter((r) => r !== text),
    sentReqs: h.sentReqs.filter((r) => r !== text),
    trail: strip(h.trail),
  }));
  return { ...p, requests: p.requests.filter((_, i) => i !== at), sentReqs, trail: strip(p.trail), hist };
}

/**
 * 다듬기가 실패했을 때: 다듬기 전 표현 쌍·떨어진 표현·고른 이력을 그대로 되살리고, 요청만 다듬기 뒤 것으로 둠
 * (표현은 다시 고를 수 있고, 요청은 ✕로 줄인 뒤 다시 다듬을 수 있음)
 */
export function keepPairAfterFail(before: ExprPlay, after: ExprPlay): ExprPlay {
  return { ...before, requests: [...after.requests], sentReqs: [...after.sentReqs] };
}

/** 지금 문장보다 앞에서 받아 이어지는 요청 */
export const globalRequests = (p: ExprPlay): string[] => p.requests.slice(0, p.requests.length - p.sentReqs.length);

/** 지금 가상 학생보다 앞 학생들에게서 고른 문장 */
export const carriedPicks = (p: ExprPlay): string[] => p.picks.slice(0, p.si).flat();

/** 지금 가상 학생에서 고른 문장 */
export const ownPicks = (p: ExprPlay): string[] => [...(p.picks[p.si] ?? [])];

/** 한 가상 학생이 쓸 역량(역량 순서대로). 순서에 없는 이름은 뒤에 */
export function studentComps(s: VirtualStudent, order: string[]): string[] {
  const rank = (c: string) => {
    const i = order.findIndex((entry) => entry === c || entry.endsWith(`: ${c}`));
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
    JSON.stringify({
      si: p.si, step: p.step, picks: p.picks, pair: p.pair, rejected: p.rejected,
      requests: p.requests, sentReqs: p.sentReqs, trail: p.trail, refines: p.refines,
    }),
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
    sentReqs: [],
    trail: [],
    refines: 0,
    done,
  };
}

/**
 * 「다듬기」: 두 표현을 모두 떨어뜨리고(다시 나오지 않음) 요청을 모음. 고른 쪽은 고른 이력에 남김.
 * AI에는 base와 이 문장의 요청 전부(sentReqs), 앞에서 이어진 요청(globalRequests)을 보냄.
 */
export function refine(p: ExprPlay, k: 0 | 1, request: string): { play: ExprPlay; base: string; request: string } {
  const base = p.pair?.[k] ?? '';
  const req = cleanRequest(request);
  const step: ChoiceStep = { chosen: base, notChosen: p.pair ? [p.pair[1 - k]!] : [] };
  const made = p.sentReqs[p.sentReqs.length - 1];
  if (p.refines > 0 && made) step.request = made;
  return {
    base,
    request: req,
    play: {
      ...p,
      hist: [...p.hist, snap(p)],
      pair: null,
      rejected: [...p.rejected, ...(p.pair ?? [])],
      requests: req ? [...p.requests, req] : p.requests,
      sentReqs: req ? [...p.sentReqs, req] : p.sentReqs,
      trail: base ? [...p.trail, step] : p.trail,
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
