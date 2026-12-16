/** 역량 월드컵의 순수 계산: AI 입력 만들기, 대진 진행, 순위 */
import type { Work } from '../../types';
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
}

export interface Play {
  b: Bracket;
  /** 이전으로 되돌릴 대진(JSON) */
  hist: string[];
}

export const ROUND_NAME: Record<number, string> = { 16: '16강', 8: '8강', 4: '준결승', 2: '결승' };

/** 2의 거듭제곱으로 맞춘 후보 수(최대 16) */
export function bracketSize(count: number): number {
  let n = 16;
  while (n > count && n > 2) n /= 2;
  return Math.min(n, count);
}

export function newPlay(count: number): Play {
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
      champ: null,
      runner: null,
      phase: 'main',
      done: false,
    },
    hist: [],
  };
}

export function curPair(b: Bracket): [number, number] {
  return b.phase === 'third' ? [b.sf[0]!, b.sf[1]!] : [b.pool[0]!, b.pool[1]!];
}

/** 대결 수: 본선 n-1 + 3·4위전 1(4강 이상일 때) */
export function totalMatches(n: number): number {
  return n - 1 + (n >= 4 ? 1 : 0);
}

export function matchesLeft(b: Bracket): number {
  return totalMatches(b.n) - Object.keys(b.out).length - (b.third !== null ? 1 : 0);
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
    return { b: nb, hist };
  }
  nb.beatenBy[l] = w;
  nb.out[l] = nb.round;
  if (nb.round === 4) nb.sf.push(l);
  nb.next.push(w);
  nb.pool = nb.pool.slice(2);
  if (nb.pool.length === 0) {
    if (nb.round === 2) {
      nb.champ = w;
      nb.runner = l;
      nb.done = true;
      return { b: nb, hist };
    }
    nb.pool = nb.next;
    nb.next = [];
    nb.round = nb.pool.length;
    if (nb.round === 2 && nb.third === null && nb.sf.length === 2) nb.phase = 'third';
  }
  return { b: nb, hist };
}

export function undo(p: Play): Play {
  if (!p.hist.length) return p;
  const hist = p.hist.slice(0, -1);
  return { b: JSON.parse(p.hist[p.hist.length - 1]!) as Bracket, hist };
}

/** 최종 순서(후보 위치를 1위부터). 같은 라운드 탈락은 더 높은 순위에게 진 후보가 앞 */
export function ranking(b: Bracket): number[] {
  const r = [b.champ, b.runner, b.third, b.fourth].filter((x): x is number => x !== null);
  const pos = (i: number): number => r.indexOf(i);
  for (const rd of [8, 16]) {
    const grp = Object.keys(b.out)
      .map(Number)
      .filter((i) => b.out[i] === rd)
      .sort((x, y) => pos(b.beatenBy[x]!) - pos(b.beatenBy[y]!));
    r.push(...grp);
  }
  return r;
}
