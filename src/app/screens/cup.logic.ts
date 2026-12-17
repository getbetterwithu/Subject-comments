/** 역량 월드컵의 순수 계산: AI 입력 만들기, 대진 진행, 순위 */
import type { Work, Competency } from '../../types';
import type { AiQuestion, AiStudent } from '../ai';
import { maskSurvey } from '../../survey';

/** 설문 → AI에 보낼 문항·학생(쓸 문항만, 스위치에 따라 이름 가림) */
export function aiInputs(w: Work): { questions: AiQuestion[]; students: AiStudent[] } {
  const sv = w.survey;
  if (!sv) return { questions: [], students: [] };
  const use = new Set(sv.useQuestions);
  const questions = sv.detected.questions.filter((q) => use.has(q.no)).map((q) => ({ no: q.no, title: q.title }));
  const m = maskSurvey(sv.detected, { identity: w.mask, bodyNames: w.mask });
  const students = m.students.map((s) => {
    const answers: Record<number, string> = {};
    for (const q of questions) answers[q.no] = s.answers[q.no] ?? '';
    return { label: s.label, answers };
  });
  return { questions, students };
}

/* ───── 대진 ───── */

export interface Bracket {
  n: number;
  round: number;
  pool: number[];
  next: number[];
  beatenBy: Record<number, number>;
  out: Record<number, number>;
  sf: number[];
  third: number | null;
  fourth: number | null;
  champ: number | null;
  runner: number | null;
  phase: 'main' | 'third';
  done: boolean;
  /** 부전승을 받은 후보(한 후보에 몰리지 않게). 예전 저장본에는 없음 */
  byes?: number[];
}

export interface Play {
  b: Bracket;
  candidateKey?: string;
  /** 이전으로 되돌릴 대진(JSON) */
  hist: string[];
}

export const ROUND_NAME: Record<number, string> = { 4: '준결승', 2: '결승' };

export function bracketSize(count: number): number {
  return Math.max(0, Math.floor(count));
}

export function candidateKey(candidates: Competency[]): string {
  return JSON.stringify(candidates.map((c) => ({ id: 'id' in c ? c.id : null, name: c.name })));
}

export function newPlay(count: number, candidates?: Competency[]): Play {
  const n = bracketSize(count);
  return {
    b: {
      n,
      round: n,
      pool: Array.from({ length: n }, (_, i) => i),
      next: [],
      beatenBy: {},
      out: {},
      sf: [],
      third: null,
      fourth: null,
      champ: n === 1 ? 0 : null,
      runner: null,
      phase: 'main',
      done: n <= 1,
    },
    candidateKey: candidates ? candidateKey(candidates) : undefined,
    hist: [],
  };
}

export function curPair(b: Bracket): [number, number] {
  return b.phase === 'third' ? [b.sf[0]!, b.sf[1]!] : [b.pool[0]!, b.pool[1]!];
}

/** 대결 수: 본선 n-1 + 실제로 4강을 거치는 경우의 3·4위전 */
export function totalMatches(n: number): number {
  let round = n;
  let third = false;
  while (round > 2) {
    if (round === 4) third = true;
    round = Math.ceil(round / 2);
  }
  return Math.max(0, n - 1) + Number(third);
}

export function matchesLeft(b: Bracket): number {
  return totalMatches(b.n) - Object.keys(b.out).length - (b.third !== null ? 1 : 0);
}

/** 현재 홀수 본선 라운드에서 부전승으로 올라가는 후보 번호(없으면 null) */
export function roundByeIndex(b: Bracket): number | null {
  if (b.done || b.phase !== 'main') return null;
  if (b.round % 2 === 1 && b.pool.length % 2 === 1 && b.pool.length >= 3) {
    return b.pool[b.pool.length - 1] ?? null;
  }
  return null;
}

/** w가 이김. 지금 대결이 아니면 그대로 */
export function choose(p: Play, w: number, l: number): Play {
  const b = p.b;
  if (b.done) return p;
  const [x, y] = curPair(b);
  if (!((w === x && l === y) || (w === y && l === x))) return p;
  const hist = [...p.hist, JSON.stringify(b)];
  const nb: Bracket = JSON.parse(JSON.stringify(b));
  if (nb.phase === 'third') {
    nb.third = w;
    nb.fourth = l;
    nb.phase = 'main';
    return { ...p, b: nb, hist };
  }
  nb.beatenBy[l] = w;
  nb.out[l] = nb.round;
  if (nb.round === 4) nb.sf.push(l);
  nb.next.push(w);
  nb.pool = nb.pool.slice(2);
  if (nb.pool.length === 1) {
    nb.next.push(nb.pool[0]!);
    nb.byes = [...(nb.byes ?? []), nb.pool[0]!];
    nb.pool = [];
  }
  if (nb.pool.length === 0) {
    if (nb.round === 2) {
      nb.champ = w;
      nb.runner = l;
      nb.done = true;
      return { ...p, b: nb, hist };
    }
    nb.pool = spreadBye(nb.next, nb.byes ?? []);
    nb.next = [];
    nb.round = nb.pool.length;
    if (nb.round === 2 && nb.third === null && nb.sf.length === 2) nb.phase = 'third';
  }
  return { ...p, b: nb, hist };
}

/**
 * 홀수 라운드면 맨 끝 자리(부전승)에 아직 부전승을 받지 않은 후보를 둔다(뒤에서부터 찾음).
 * 모두 받았으면 그대로 둔다. 짝수면 그대로.
 */
export function spreadBye(pool: number[], byes: readonly number[]): number[] {
  if (pool.length % 2 === 0 || pool.length < 3) return pool;
  const had = new Set(byes);
  for (let i = pool.length - 1; i >= 0; i--) {
    if (!had.has(pool[i]!)) {
      const out = pool.slice();
      const [x] = out.splice(i, 1);
      out.push(x!);
      return out;
    }
  }
  return pool;
}

export function undo(p: Play): Play {
  if (!p.hist.length) return p;
  const hist = p.hist.slice(0, -1);
  return { ...p, b: JSON.parse(p.hist[p.hist.length - 1]!) as Bracket, hist };
}

/** 최종 순서(후보 위치를 1위부터). 같은 라운드 탈락은 더 높은 순위에게 진 후보가 앞 */
export function ranking(b: Bracket): number[] {
  if (!b.done) return [];
  const r = [b.champ, b.runner, b.third, b.fourth].filter((x): x is number => x !== null);
  const pos = (i: number): number => r.indexOf(i);
  const rounds = [...new Set(Object.values(b.out))].sort((a, c) => a - c);
  for (const rd of rounds) {
    const grp = Object.keys(b.out)
      .map(Number)
      .filter((i) => b.out[i] === rd && !r.includes(i))
      .sort((x, y) => pos(b.beatenBy[x]!) - pos(b.beatenBy[y]!));
    r.push(...grp);
  }
  return r;
}

/**
 * 저장된 대진을 이 후보 목록에 쓸 수 있으면 돌려줌(아니면 null).
 * 예전 저장본(candidateKey 없음, b·hist만)은 후보 수가 대진 크기와 같으면 받아 주고 candidateKey를 채움.
 */
export function acceptPlay(candidates: Competency[], play: unknown): Play | null {
  if (!play || typeof play !== 'object') return null;
  const p = play as Partial<Play>;
  if (!p.b || typeof p.b !== 'object' || !Array.isArray(p.hist)) return null;
  const key = candidateKey(candidates);
  if (p.candidateKey === key) return p as Play;
  if (p.candidateKey === undefined && p.b.n === candidates.length) return { ...(p as Play), candidateKey: key };
  return null;
}

/** 저장본이나 후보 교체 뒤의 낡은 순위는 사용하지 않는다. */
export function validOrder(candidates: Competency[], order: number[] | null, play?: unknown): number[] | null {
  const ids = candidates.map((c) => 'id' in c ? c.id : undefined);
  if (ids.some((id) => id !== undefined) && (!play || new Set(ids).size !== ids.length ||
    ids.some((id) => typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1 || id > ids.length))) return null;
  if (play && !acceptPlay(candidates, play)) return null;
  if (!candidates.length || !Array.isArray(order) || order.length !== candidates.length || new Set(order).size !== candidates.length) return null;
  if (order.some((i) => !Number.isInteger(i) || i < 0 || i >= candidates.length)) return null;
  return order;
}

export function rankedNames(candidates: Competency[], order: number[]): string[] {
  return order.map((i) => {
    const candidate = candidates[i]!;
    return 'id' in candidate && typeof candidate.id === 'number' ? `${candidate.id}: ${candidate.name}` : candidate.name;
  });
}
