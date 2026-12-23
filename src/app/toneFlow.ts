/** 문장 고르기 → 말투 확인의 계산과 AI 실행(화면과 떨어져 있어 시험하기 쉬움) */
import type { Tab, ToneWork, Work } from '../types';
import { addToneRequest, isToneAxisId, readToneDecision, type ToneAxisId, type TonePair, type TonePick } from '../ai/tasks';
import { toneAi } from './ai';
import { FIXED_SEED, defaultTonePairs } from './tonePairsFixed';
import { state, update } from './store';
import { isBusy, setBusy } from './ui';
import { aiQuestions, aiStudents, maskTexts, toneSamplesForAi } from './workLogic';
import { ACTIVITY_PRESET_DATA, CLUB_ACTIVITY_PRESET_DATA } from './activityPresets';

export const PAIRS_BUSY = 'pairs.make';
export const TONE_BUSY = 'toneCheck.decide';

/** 화면에 보일 마지막 오류 한 줄(다시 하면 지움) */
export const toneError = { pairs: '', tone: '' };

/** 문제에 쓸 소재: 반 전체 응답(가린 글)에서 알맞은 길이의 것을 고르게 뽑음 */
export function toneMaterials(w: Work, seed: number, max = 16): string[] {
  const all = [...aiStudents(w).values()].flatMap((s) => Object.values(s.answers))
    .map((x) => x.replace(/\s+/g, ' ').trim())
    .filter((x) => [...x].length >= 15);
  const uniq = [...new Set(all)];
  if (uniq.length <= max) return uniq;
  const step = uniq.length / max;
  return Array.from({ length: max }, (_, i) => uniq[(Math.floor(i * step) + seed) % uniq.length]!);
}

/**
 * 첫 미리보기에 담을 사실: 올린 응답 가운데 한 학생의 답(가린 글) 1~3개.
 * 280: 자료 없이 「흔한 활동」을 지어내 중1 수학에 이차함수·판별식이 나오던 것. 응답이 있으면 그 수업에서 실제로 한 내용으로 씀.
 * 미리보기 분량(220자)에 담을 수 있게 답을 합쳐 maxChars까지만, 답이 가장 많은 학생(같으면 더 긴 쪽)을 고름. 응답이 없으면 빈 목록
 */
export function previewMaterial(w: Work, maxChars = 260): string[] {
  let best: string[] = [];
  let bestLen = 0;
  for (const s of aiStudents(w).values()) {
    const answers = [...new Set(Object.values(s.answers).map((x) => x.replace(/\s+/g, ' ').trim()))]
      .filter((x) => [...x].length >= 15 && [...x].length <= 200);
    const picked: string[] = [];
    let len = 0;
    for (const a of answers) {
      const n = [...a].length;
      if (len + n > maxChars) continue;
      picked.push(a);
      len += n;
      if (picked.length >= 3) break;
    }
    if (picked.length > best.length || (picked.length === best.length && len > bestLen)) {
      best = picked;
      bestLen = len;
    }
  }
  return best;
}

/** 담을 사실이 없을 때 미리보기가 고를 수업 활동: 선생님이 넣은 활동 가운데 기본 목록(발표, 보고서 제출 같은 수단)이 아닌 것 */
export function previewActivities(t: Tab, w: Work): string[] {
  const preset = new Set((t === 'club' ? CLUB_ACTIVITY_PRESET_DATA : ACTIVITY_PRESET_DATA).map((p) => p.name));
  return (w.activities ?? []).filter((a) => a.trim() && !preset.has(a));
}

export const isPairPicked = (p: TonePick | undefined): boolean =>
  !!p && (p.picked === 'a' || p.picked === 'b' || (p.picked === 'own' && !!p.text?.trim()));

export const allPicked = (tw: ToneWork | undefined): boolean =>
  !!tw && tw.pairs.length === 10 && new Set(tw.pairs.map((p) => p.no)).size === 10 &&
  tw.pairs.every((p) => isPairPicked(tw.picks.find((x) => x.no === p.no)));

/** 말투를 정할 때 쓴 것들의 표시. 하나라도 바뀌면 값이 달라짐 */
export function decideKey(w: Work): string {
  const tw = w.pairs;
  if (!tw) return '';
  const picks = [...tw.picks].sort((a, b) => a.no - b.no).map((p) => (p.picked === 'own' ? `${p.no}own:${p.text ?? ''}` : `${p.no}${p.picked}`));
  const src = JSON.stringify([picks, tw.pairs.map((p) => p.a), tw.requests, w.tone.samples.filter((x) => x.trim())]);
  let h = 5381;
  for (let i = 0; i < src.length; i++) h = ((h * 33) ^ src.charCodeAt(i)) >>> 0;
  return `${src.length}-${h.toString(36)}`;
}

/** 정한 뒤에 고른 것·고친 말·예전 세특이 바뀌었는지 */
export const toneStale = (w: Work): boolean => !!w.pairs?.decision && w.pairs.decidedKey !== decideKey(w);

function setPairs(w: Work, pairs: TonePair[], seed: number): void {
  const old = w.pairs;
  // 고친 말과 이미 확정한 말투는 새 문제를 받아도 남음
  w.pairs = {
    pairs, seed, picks: [], requests: old?.requests ?? [], decision: old?.decision ?? null, decidedKey: old?.decidedKey ?? '',
    preview: old?.preview ?? '', confirmed: old?.confirmed ?? false, ...(old?.applied ? { applied: old.applied } : {}),
  };
}

/** 「새 문제 받기」: AI가 만든 10문제로 바꿈. AI를 한 번, 많이 어긋나면 두 번 부름 */
export async function makePairs(t: Tab, redraw: () => void): Promise<void> {
  if (isBusy(PAIRS_BUSY) || isBusy(TONE_BUSY)) return;
  const w = state().works[t];
  const seed = (w.pairs?.seed ?? 0) + 1;
  setBusy(PAIRS_BUSY, true);
  toneError.pairs = '';
  redraw();
  try {
    const pairs = await toneAi().tonePairs({ kind: t, questions: aiQuestions(w), materials: toneMaterials(w, seed), seed });
    // 기다리는 동안 다른 작업을 열었으면 버림
    if (state().works[t] === w) update(() => setPairs(w, pairs, seed));
  } catch (e) {
    toneError.pairs = (e as Error).message;
  } finally {
    setBusy(PAIRS_BUSY, false);
    redraw();
  }
}

/** 문장 고르기 전의 방식으로 표현을 정해 둔 옛 작업인가. 이런 작업에는 고정 문제를 저절로 넣지 않음(단계 표시가 바뀌므로) */
export const hasOldTone = (w: Work): boolean => !w.pairs && (!!w.expr || !!w.styleGuide.trim() || !!w.tone.skipped);

const fixedFor = (t: Tab, w: Work): TonePair[] => defaultTonePairs(w.survey?.title ?? '', t === 'club');

/**
 * 화면에 들어오면 바로: 과목의 고정 10문제를 넣음(AI를 부르지 않음). 넣었거나 바꿨으면 true.
 * - 문제가 없을 때만 넣음. 받은 문제, 고른 것, 정한 표현은 건드리지 않음.
 * - 아직 하나도 고르지 않은 고정 문제는 과목 이름이 바뀌면 그 과목의 것으로 바꿈.
 */
export function ensureFixedPairs(t: Tab): boolean {
  const w = state().works[t];
  const tw = w.pairs;
  if (!tw) {
    if (hasOldTone(w)) return false;
    update(() => setPairs(w, fixedFor(t, w), FIXED_SEED));
    return true;
  }
  if (tw.seed !== FIXED_SEED || tw.picks.length || tw.decision || isBusy(PAIRS_BUSY)) return false;
  const next = fixedFor(t, w);
  if (next.length === tw.pairs.length && next.every((p, i) => p.a === tw.pairs[i]!.a && p.b === tw.pairs[i]!.b && JSON.stringify(p.aSides ?? null) === JSON.stringify(tw.pairs[i]!.aSides ?? null))) return false;
  update(() => void (tw.pairs = next));
  return true;
}

/** 옛 작업에서 「고정 문제로 고르기」를 눌렀을 때: 과목의 고정 10문제로(AI를 부르지 않음) */
export function takeReadyPairs(t: Tab): void {
  const w = state().works[t];
  toneError.pairs = '';
  update(() => setPairs(w, fixedFor(t, w), FIXED_SEED));
}

export function pickPair(w: Work, no: number, picked: TonePick['picked'], text?: string): void {
  update(() => {
    const tw = w.pairs;
    if (!tw) return;
    const entry: TonePick = picked === 'own' ? { no, picked, text: (text ?? '').trim() } : { no, picked };
    tw.picks = [...tw.picks.filter((p) => p.no !== no), entry].sort((a, b) => a.no - b.no);
  });
}

/** 말투를 정하고 그 말투로 짧은 글을 씀. AI를 두 번 부름(형식이 틀리면 각각 한 번 더) */
export async function decideTone(t: Tab, redraw: () => void): Promise<void> {
  const w = state().works[t];
  if (isBusy(TONE_BUSY) || isBusy(PAIRS_BUSY) || !allPicked(w.pairs)) return;
  setBusy(TONE_BUSY, true);
  toneError.tone = '';
  redraw();
  try {
    const tw = w.pairs!;
    const key = decideKey(w);
    const requests = [...tw.requests];
    const before = tw.preview;
    const decision = await toneAi().toneDecide({
      kind: t, pairs: tw.pairs, picks: [...tw.picks], pastWritings: toneSamplesForAi(w), requests: maskTexts(w, requests).texts,
    });
    if (state().works[t] !== w || !w.pairs) return;
    update(() => void Object.assign(w.pairs!, { decision: { ...decision, requests }, decidedKey: key, preview: '', confirmed: false }));
    redraw();
    // 앞 글이 있으면 같은 내용으로(말투만 비교), 없으면 올린 응답 한 학생의 답으로
    await writePreview(t, w, before ? [before] : previewMaterial(w));
  } catch (e) {
    toneError.tone = (e as Error).message;
  } finally {
    setBusy(TONE_BUSY, false);
    redraw();
  }
}

/** 짧은 글 쓰기. 앞 글이 있으면 같은 내용으로 써서 말투만 비교할 수 있게 함 */
async function writePreview(t: Tab, w: Work, material: string[]): Promise<void> {
  const d = w.pairs?.decision;
  if (!d) return;
  const all = [...d.requests, ...d.rules.map((r) => r.rule), ...d.samples.map((s) => s.text), ...d.rejected.map((s) => s.text)];
  const masked = maskTexts(w, all).texts;
  let i = 0;
  const next = (): string => masked[i++]!;
  const tone = {
    ...d,
    requests: d.requests.map(next),
    rules: d.rules.map((r) => ({ ...r, rule: next() })),
    samples: d.samples.map((s) => ({ ...s, text: next() })),
    rejected: d.rejected.map((s) => ({ ...s, text: next() })),
  };
  const acts = material.length ? [] : previewActivities(t, w);
  const text = await toneAi().tonePreview({ kind: t, tone, material: maskTexts(w, material).texts, ...(acts.length ? { activities: maskTexts(w, acts).texts } : {}) });
  if (state().works[t] === w && w.pairs?.decision === d) update(() => void (w.pairs!.preview = text));
}

/** 말투는 정했는데 짧은 글을 받지 못했을 때 글만 다시. AI를 한 번 부름 */
export async function retryPreview(t: Tab, redraw: () => void): Promise<void> {
  const w = state().works[t];
  if (isBusy(TONE_BUSY) || !w.pairs?.decision) return;
  setBusy(TONE_BUSY, true);
  toneError.tone = '';
  redraw();
  try {
    await writePreview(t, w, previewMaterial(w));
  } catch (e) {
    toneError.tone = (e as Error).message;
  } finally {
    setBusy(TONE_BUSY, false);
    redraw();
  }
}

/** 말로 고치기: 고친 말을 쌓고 다시 정함. 받지 못해도 고친 말은 남음 */
export async function correctTone(t: Tab, text: string, redraw: () => void): Promise<void> {
  const w = state().works[t];
  if (isBusy(TONE_BUSY) || !text.trim() || !w.pairs) return;
  update(() => void (w.pairs!.requests = addToneRequest(w.pairs!.requests, text)));
  await decideTone(t, redraw);
}

export function dropToneRequest(w: Work, i: number): void {
  update(() => {
    if (w.pairs) w.pairs.requests = w.pairs.requests.filter((_, j) => j !== i);
  });
}

/** 「이대로 쓰기」: 이제부터 쓰는 초안은 모두 이 말투를 따름 */
export function confirmTone(w: Work): boolean {
  if (!w.pairs?.decision || toneStale(w)) return false;
  update(() => {
    w.pairs!.confirmed = true;
    w.pairs!.applied = w.pairs!.decision!;
  });
  return true;
}

/** 저장본에서 읽을 때(store가 부름). 모양이 다르면 undefined */
export function readToneWork(v: unknown): ToneWork | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Partial<Record<keyof ToneWork, unknown>>;
  if (!Array.isArray(o.pairs)) return undefined;
  const pairs = (o.pairs as (Partial<TonePair> | null)[]).flatMap((p): TonePair[] => {
    if (!p || !Number.isInteger(p.no) || typeof p.axis !== 'string' || typeof p.a !== 'string' || typeof p.b !== 'string' || !p.a || !p.b) return [];
    const aSides: Partial<Record<ToneAxisId, string>> = {};
    if (p.aSides && typeof p.aSides === 'object') {
      for (const [k, val] of Object.entries(p.aSides)) if (isToneAxisId(k) && typeof val === 'string') aSides[k] = val;
    }
    return [{ no: p.no!, axis: p.axis, a: p.a, b: p.b, ...(Object.keys(aSides).length ? { aSides } : {}) }];
  });
  if (!pairs.length) return undefined;
  const nos = new Set(pairs.map((p) => p.no));
  const picks = new Map<number, TonePick>();
  for (const p of (Array.isArray(o.picks) ? o.picks : []) as (Partial<TonePick> | null)[]) {
    if (!p || !nos.has(p.no!)) continue;
    if (p.picked === 'a' || p.picked === 'b') picks.set(p.no!, { no: p.no!, picked: p.picked });
    else if (p.picked === 'own' && typeof p.text === 'string' && p.text.trim()) picks.set(p.no!, { no: p.no!, picked: 'own', text: p.text.trim() });
  }
  const decision = readToneDecision(o.decision);
  const applied = readToneDecision(o.applied);
  return {
    pairs,
    seed: Number.isInteger(o.seed) ? (o.seed as number) : 1,
    picks: [...picks.values()],
    requests: Array.isArray(o.requests) ? o.requests.filter((x): x is string => typeof x === 'string' && !!x.trim()) : [],
    decision,
    decidedKey: typeof o.decidedKey === 'string' ? o.decidedKey : '',
    preview: typeof o.preview === 'string' ? o.preview : '',
    confirmed: o.confirmed === true && !!decision && !!applied,
    ...(applied ? { applied } : {}),
  };
}

export interface WordPart { text: string; diff: boolean }

const trimEndPunct = (w: string): string => w.replace(/[.,!?~·"'\u2018\u2019\u201C\u201D()]+$/u, '');

function sameStem(u: string, v: string): { match: boolean; exact: boolean } {
  const su = trimEndPunct(u);
  const sv = trimEndPunct(v);
  if (!su || !sv) return { match: false, exact: false };
  if (su === sv) return { match: true, exact: true };
  if (Math.min(su.length, sv.length) >= 2 && su.slice(0, 2) === sv.slice(0, 2) && Math.abs(su.length - sv.length) <= 2) {
    return { match: true, exact: false };
  }
  return { match: false, exact: false };
}

function alignSlice(u: string[], v: string[]): { matches: number; exact: number } {
  const dp = Array.from({ length: u.length + 1 }, () => new Array<number>(v.length + 1).fill(0));
  const ex = Array.from({ length: u.length + 1 }, () => new Array<number>(v.length + 1).fill(0));
  for (let i = u.length - 1; i >= 0; i--) {
    for (let j = v.length - 1; j >= 0; j--) {
      const s = sameStem(u[i]!, v[j]!);
      if (s.match) {
        dp[i]![j] = dp[i + 1]![j + 1]! + 1;
        ex[i]![j] = ex[i + 1]![j + 1]! + (s.exact ? 1 : 0);
      } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
        dp[i]![j] = dp[i + 1]![j]!;
        ex[i]![j] = ex[i + 1]![j]!;
      } else {
        dp[i]![j] = dp[i]![j + 1]!;
        ex[i]![j] = ex[i]![j + 1]!;
      }
    }
  }
  return { matches: dp[0]![0]!, exact: ex[0]![0]! };
}

/** 어순만 바뀐 쌍이면 조각 대신 앞으로 온 덩어리 하나만 표시함 */
function reorderedChunkDiff(x: string[], y: string[]): [WordPart[], WordPart[]] | null {
  let p = 0;
  const minLen = Math.min(x.length, y.length);
  while (p < minLen && x[p] === y[p]) p++;
  let s = 0;
  while (p + s < minLen && x[x.length - 1 - s] === y[y.length - 1 - s]) s++;
  const mx = x.slice(p, x.length - s);
  const my = y.slice(p, y.length - s);
  if (mx.length < 2 || my.length < 2) return null;

  let best: { sx: number; sy: number; score: number } | null = null;
  for (let sx = 1; sx < mx.length; sx++) {
    for (let sy = 1; sy < my.length; sy++) {
      const bx = mx.slice(sx);
      const by = my.slice(0, sy);
      const ax = mx.slice(0, sx);
      const ay = my.slice(sy);
      if (Math.abs(bx.length - by.length) > 1 || Math.abs(ax.length - ay.length) > 1) continue;
      const b = alignSlice(bx, by);
      const a = alignSlice(ax, ay);
      if (b.matches < Math.max(1, Math.min(bx.length, by.length) - (bx.length > 2 ? 1 : 0))) continue;
      if (a.matches < Math.max(1, Math.min(ax.length, ay.length) - (ax.length > 2 ? 1 : 0))) continue;
      const total = a.matches + b.matches;
      const exactTotal = a.exact + b.exact;
      if (total < Math.ceil(Math.max(mx.length, my.length) * 0.7)) continue;
      if (exactTotal < Math.ceil(Math.min(mx.length, my.length) * 0.5)) continue;
      const score = total * 10 + exactTotal;
      if (!best || score > best.score) best = { sx, sy, score };
    }
  }
  if (!best) return null;

  const ra = x.map((text, idx) => ({ text, diff: idx >= p + best!.sx && idx < x.length - s }));
  const rb = y.map((text, idx) => ({ text, diff: idx >= p && idx < p + best!.sy }));
  return [ra, rb];
}

/** 두 문장에서 서로 다른 어절. 같은 어절은 가장 길게 맞는 차례로 짝지음 */
export function diffWords(a: string, b: string): [WordPart[], WordPart[]] {
  const x = a.split(/\s+/).filter(Boolean);
  const y = b.split(/\s+/).filter(Boolean);
  const reordered = reorderedChunkDiff(x, y);
  if (reordered) return reordered;
  const L = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0));
  for (let i = x.length - 1; i >= 0; i--) {
    for (let j = y.length - 1; j >= 0; j--) L[i]![j] = x[i] === y[j] ? L[i + 1]![j + 1]! + 1 : Math.max(L[i + 1]![j]!, L[i]![j + 1]!);
  }
  const ra = x.map((text) => ({ text, diff: true }));
  const rb = y.map((text) => ({ text, diff: true }));
  for (let i = 0, j = 0; i < x.length && j < y.length; ) {
    if (x[i] === y[j]) {
      ra[i++]!.diff = false;
      rb[j++]!.diff = false;
    } else if (L[i + 1]![j]! >= L[i]![j + 1]!) i++;
    else j++;
  }
  return [ra, rb];
}
