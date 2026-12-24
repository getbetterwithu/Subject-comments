// 체크된 수업 활동이 초안 문장에 쓰였는지(접수 7-5). 초안 작업의 다시 쓰기 사유와 작업 표의 자동 수정 순환이 함께 씀.

import { eulReul } from './bannedWords';

const SUBJECT_RE = /^(?:국어|영어|수학|과학|통합과학|사회|통합사회|역사|한국사|도덕|음악|미술|체육|정보|기술|가정|기술가정|한문)$/;
/** 활동 이름의 뜻을 가르지 않는 뒷말 */
const SETTING_RE = /^(?:수업|활동|시간|학습)$/;

/** 「기」로 끝나지만 동사가 아닌 이름 */
const NOUN_GI_RE = /(?:일|경|연|악|전|용|위|이야|후|평|필|읽을거리|분위)기$/;

/** 활동 이름의 낱말. 과목 이름과 「수업」 같은 뒷말은 뺌(「과학 토의」 → 토의, 「토론 수업」 → 토론) */
function nameWords(activity: string): string[] {
  const words = activity.trim().split(/\s+/).filter(Boolean);
  while (words.length > 1 && SETTING_RE.test(words[words.length - 1]!)) words.pop();
  while (words.length > 1 && SUBJECT_RE.test(words[0]!)) words.shift();
  return words;
}

/** 활동 이름에서 문장에 꼭 나와야 할 말 모두. 「~하기」는 동사 줄기로 보되, 한 글자 줄기 하나만 남으면(「듣기」 → 「듣」) 보통 말과 섞이므로 이름 그대로 봄 */
function activityKeys(activity: string): string[] {
  const words = nameWords(activity);
  if (words.length > 1 && /^(?:제출|작성)$/.test(words[words.length - 1]!)) words.pop();
  return words.map((w, i) => {
    const noun = w.replace(/(?:에게|께|한테|으로)$/, '');
    if (i < words.length - 1 || !/기$/.test(w) || NOUN_GI_RE.test(w)) return noun;
    const stem = w.replace(/하기$/, '').replace(/기$/, '');
    return words.length === 1 && stem.length < 2 ? w : stem;
  }).filter(Boolean);
}

/** 여러 말로 된 활동(「친구에게 설명하기」「문제 만들기」)은 한 문장 안에서 앞 말 뒤 이 글자 수 안에 다음 말이 있어야 쓰인 것으로 봄 */
const KEY_GAP = 20;

/**
 * 이 활동이 글에 쓰였는가(띄어쓰기와 조사 차이는 봐줌).
 * 4회차: 「환경 문제를 … 만들어」「친구들과 실험하고 … 설명함」처럼 말이 떨어져 있으면 쓰인 것으로 보지 않음(한 문장, KEY_GAP 안, 순서대로)
 */
export function activityUsed(text: string, activity: string): boolean {
  const keys = activityKeys(activity).map((k) => k.replace(/\s+/g, ''));
  if (!keys.length) return false;
  // 48-11: 「~기」에서 온 동사 줄기는 바뀐 꼴도 봄(만들기 → 만드는·만든·만들어)
  const verbs = verbKeys(activity, keys);
  const sentences = text.split(/(?<=[.?!])\s+/);
  return sentences.some((raw) => {
    const s = raw.replace(/\s+/g, '');
    // 글자마다 그 낱말의 첫머리에서 몇 번째인지. 「출발 표시」의 「발표」는 낱말 가운데서 시작하므로 활동이 아님(「모둠발표」처럼 앞말이 붙은 이름은 맞음)
    const inWord = raw.split(/\s+/).flatMap((w) => [...Array(w.length).keys()].map((k) => ({ from: k, left: w.length - k })));
    const starts = (at: number, len: number): boolean => { const p = inWord[at]!; return p.from === 0 || /[^가-힣]/.test(s[at - 1]!) || (p.from >= 2 && p.left >= len); };
    const find = (k: string, from: number): number => {
      let at = s.indexOf(k, from);
      while (at >= 0 && !starts(at, k.length)) at = s.indexOf(k, at + 1);
      return at;
    };
    const findRe = (re: RegExp, from: number): { at: number; len: number } | null => {
      const g = new RegExp(re.source, 'g');
      g.lastIndex = from;
      for (let m = g.exec(s); m; m = g.exec(s)) {
        if (starts(m.index, m[0].length)) return { at: m.index, len: m[0].length };
        g.lastIndex = m.index + 1;
      }
      return null;
    };
    const walk = (i: number, from: number): boolean => {
      if (i === keys.length) return true;
      // 동사 줄기는 명사형 끝맺음도 봄(「만들」 → 「만듦」, 「하」 → 「함」)
      const hits = [keys[i]!, nominal(keys[i]!)].map((k) => ({ len: k.length, at: find(k, from) })).filter((x) => x.at >= 0);
      const bent = verbs[i] ? findRe(verbs[i]!, from) : null;
      if (bent) hits.push(bent);
      const hit = hits.sort((a, b) => a.at - b.at)[0];
      if (!hit || (i > 0 && hit.at - from > KEY_GAP)) return false;
      return walk(i + 1, hit.at + hit.len);
    };
    // 앞 말이 한 문장에 여러 번 나오면 하나씩 봄(「속상해하는 친구를 격려하고 … 친구에게 설명함」)
    const heads = [...new Set([keys[0]!, nominal(keys[0]!)])];
    const headRe = verbs[0] ? new RegExp(`^(?:${verbs[0].source})`) : null;
    for (let at = 0; at < s.length; at++) {
      const head = heads.find((k) => s.startsWith(k, at) && starts(at, k.length));
      const bent = !head && headRe ? headRe.exec(s.slice(at))?.[0] : undefined;
      const len = head?.length ?? (bent && starts(at, bent.length) ? bent.length : 0);
      if (len && walk(1, at + len)) return true;
    }
    return false;
  });
}

/** 48-11: 활동 이름의 「~기」에서 온 동사 줄기(두 글자 이상)마다 바뀐 꼴을 찾는 식. 아니면 null */
function verbKeys(activity: string, keys: readonly string[]): (RegExp | null)[] {
  const words = nameWords(activity);
  const last = words[words.length - 1] ?? '';
  const fromGi = /기$/.test(last) && !NOUN_GI_RE.test(last) && !/하기$/.test(last);
  return keys.map((k, i) => (fromGi && i === keys.length - 1 && k.length >= 2 && k !== last ? verbRe(k) : null));
}

/** 마지막 글자에 ㅁ 받침을 붙인 명사형(받침 없음 → ㅁ, ㄹ → ㄻ). 바꿀 수 없으면 그대로 */
function nominal(stem: string): string {
  const last = stem.charCodeAt(stem.length - 1) - 0xac00;
  if (last < 0 || last > 11171) return stem;
  const jong = last % 28;
  const next = jong === 0 ? 16 : jong === 8 ? 10 : -1;
  return next < 0 ? stem : stem.slice(0, -1) + String.fromCharCode(0xac00 + last - jong + next);
}

/** 체크된 활동 가운데 글에 쓰인 것(목록 순서) */
export function usedActivities(text: string, activities: readonly string[]): string[] {
  return activities.map((a) => a.trim()).filter((a) => a && activityUsed(text, a));
}

/*
 * ───── 소유자 결정(2026-12-21): 체크된 활동을 어느 내용에 붙일 수 있는가 ─────
 * - 방식이 정해진 활동(역할극, 모둠 조사)은 학생 답이 그 활동에서 한 일임을 보여 줄 때만, 그 답의 내용에만.
 * - 주제가 정해지지 않은 활동(발표, 보고서 제출)은 답에 없어도 한 편에 한 번까지. 답에 다른 주제로 했다고 쓰여 있으면 그 답의 내용에만.
 */
const OPEN_RE = /^(?:발표|보고서(?: 제출)?)$/;

export interface AnsweredQuestion { no: number; title: string; answer: string; choice?: boolean }
/** 활동이 드러난 문항 번호와, 그 말이 나온 답 구절(문항 글에만 나왔으면 빈 문자열) */
export interface ActivityGround { nos: number[]; quote: string; /** 답에는 없지만 어울리는 내용 하나에 붙여도 되는 활동 */ open?: boolean }

/** 이름의 낱말만으로는 답과 맞지 않는 활동 */
const GROUND_RE: Record<string, RegExp> = {
  '보고서 제출': /보고서/,
  '교사에게 설명하기': /(?:선생님|교사|쌤)[^.!?\n]{0,20}(?:설명|알려|말씀|말했)/,
  '친구에게 설명하기': /(?:친구|짝|모둠원)[^.!?\n]{0,20}(?:설명|알려|가르)/,
};
/** 「발표는 못 했어요」처럼 하지 않은 일 */
const NOT_DONE_RE = /[가-힣]+\s*(?:못|안)\s*(?:했|함|하)[가-힣]*/g;
/** 여러 활동을 늘어놓은 문항 글(「발표나 토론에서」)은 무엇을 했는지 알려 주지 않음 */
const LISTED_RE = /[가-힣]이나\s|[가-힣](?<![하만])나\s|(?:또는|혹은)\s|·|\s등/;

/** 동사 줄기가 문장에서 바뀐 꼴도 봄(만들 → 만든, 그리 → 그려, 쓰 → 썼) */
function verbRe(stem: string): RegExp {
  const code = stem.charCodeAt(stem.length - 1) - 0xac00;
  const jong = code % 28;
  const head = stem.slice(0, -1);
  if (code < 0 || code > 11171 || (jong !== 0 && jong !== 8)) return new RegExp(stem);
  const cho = Math.floor(code / 588);
  const jung = Math.floor((code % 588) / 28);
  // 모음마다 바뀌는 꼴: ㅣ→ㅕ, ㅜ→ㅝ, ㅗ→ㅘ, ㅡ→ㅓ·ㅏ
  const vowels = jong === 8 ? [jung] : [jung, ...({ 20: [6], 13: [14], 8: [9], 18: [4, 0] } as Record<number, number[]>)[jung] ?? []];
  return new RegExp(head + '[' + vowels.map((v) => `${String.fromCharCode(0xac00 + cho * 588 + v * 28)}-${String.fromCharCode(0xac00 + cho * 588 + v * 28 + 27)}`).join('') + ']');
}

function groundTest(activity: string): (text: string) => boolean {
  const own = GROUND_RE[activity.trim()];
  if (own) return (t) => own.test(t);
  // 이름이 길면 뜻을 가르는 끝 두 낱말만 봄(「1학기 환경 캠페인 기획」)
  const words = nameWords(activity).slice(-2);
  const res = words.map((w) => {
    if (/^글쓰기$/.test(w)) return /글을?(?:쓰|쓴|쓸|써|썼|씀)/;
    if (/하기$/.test(w)) return new RegExp(w.replace(/하기$/, ''));
    if (/기$/.test(w) && w.length > 1 && !NOUN_GI_RE.test(w)) return verbRe(w.slice(0, -1));
    // 이름은 낱말 첫머리에서만 봄(「한 일기」처럼 띄어 쓴 말이 붙어 보이지 않게). 「일기예보」는 일기가 아님
    const noun = w.replace(/(?:에게|께|한테|으로)$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?<![가-힣])(?:${words.filter((x) => x !== w).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') || '(?!)'})?${noun}${noun === '일기' ? '(?!예보|도)' : ''}`);
  });
  return (t) => res.length > 0 && res.every((re) => re.test(t) || (!re.source.startsWith('(?<!') && re.test(t.replace(/\s+/g, ''))));
}

/** 접은 설문(활동 이름 하나를 고르고 그 활동을 씀)과 단원 설문(하나 또는 최대 2개 고르기)의 고르기 제목 */
const MEMORABLE_CHOICE_RE = /가장 기억에 남는 활동(?:은 무엇인가요|을\s*(?:2개까지|한\s*개)\s*골라\s*주세요)/;
/** 활동 이름을 고르는 문항(접은 설문, 단원 3칸 설문). 기타 칸에 쓴 글 때문에 고르기로 잡히지 않았어도 제목으로 알아봄 */
export const isPick = (q: Pick<AnsweredQuestion, 'title' | 'choice'>): boolean => !!q.choice || MEMORABLE_CHOICE_RE.test(q.title);
/** 예전 하나만 고르기 단원 설문 제목(쉼표가 활동 이름 안에 있을 수 있어 쪼개지 않음) */
const UNIT_PICK_SINGLE_RE = /단원에서 가장 기억에 남는 활동은 무엇인가요/;
/** 단원 3칸 설문의 고르기 제목(예전 하나 고르기 + 접수44 최대 2개 고르기) */
const UNIT_PICK_TITLE_RE = /단원에서 가장 기억에 남는 활동(?:은 무엇인가요|을\s*(?:2개까지|한\s*개)\s*골라\s*주세요)/;

/**
 * 체크박스 응답(구글 설문이 「활동A, 활동B」처럼 쉼표로 이어 줌)을 활동 이름 배열로 나눔.
 * 활동 이름이나 기타 글 안에 쉼표가 있을 수 있으므로 knownOptions(알려진 보기 이름)와 가장 긴 일치를 우선함.
 */
export function splitPickedActivities(raw: string, knownOptions: readonly string[] = []): string[] {
  const s = raw.trim();
  if (!s) return [];
  const opts = [...new Set(knownOptions.map((o) => o.trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
  const out: string[] = [];
  const push = (v: string): void => {
    const t = v.trim();
    if (t && !out.includes(t)) out.push(t);
  };
  if (!opts.length) {
    if (!s.includes(',')) return [s];
    for (const part of s.split(/,\s*/)) push(part);
    return out;
  }
  const matchAt = (pos: number): string | null => {
    for (const o of opts) {
      if (!s.startsWith(o, pos)) continue;
      const end = pos + o.length;
      if (end === s.length || /^,\s*/.test(s.slice(end))) return o;
    }
    return null;
  };
  let i = 0;
  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i]!)) i++;
    if (i >= s.length) break;
    const hit = matchAt(i);
    if (hit) {
      push(hit);
      i += hit.length;
      const sep = /^,\s*/.exec(s.slice(i));
      i += sep ? sep[0].length : 0;
      continue;
    }
    // 알려진 보기로 시작하지 않으면 기타 글로 봄. 뒤에 알려진 보기가 ", <보기>"로 이어질 때만 거기서 끊음
    let cut = s.length;
    let nextPos = s.length;
    for (let j = i; j < s.length; j++) {
      if (s[j] !== ',') continue;
      let k = j + 1;
      while (k < s.length && /\s/.test(s[k]!)) k++;
      if (matchAt(k)) {
        cut = j;
        nextPos = k;
        break;
      }
    }
    push(s.slice(i, cut));
    i = nextPos;
  }
  return out;
}

/** 한 고르기 문항 답을 활동 배열로 읽음. 예전 하나만 고르기 문항은 쉼표가 있어도 통째로 둠 */
function pickedFromAnswer(q: Pick<AnsweredQuestion, 'title' | 'answer'>, knownOptions: readonly string[] = []): string[] {
  const a = q.answer.trim();
  if (!a) return [];
  if (UNIT_PICK_SINGLE_RE.test(q.title)) return [a];
  return splitPickedActivities(a, knownOptions);
}

/**
 * 단원 3칸 설문에서 학생이 고른 활동(체크박스 1~2개, 기타 칸에 쓴 글은 쓴 그대로). 이 학생의 수업 활동으로 초안 근거에 넘김.
 * 활동 이름 안에 쉼표가 있어도 knownOptions로 먼저 맞춰 깨지지 않게 함. 빈 답, 해당 없음은 뺌
 */
export function chosenActivities(answered: readonly AnsweredQuestion[], knownOptions: readonly string[] = []): string[] {
  const out: string[] = [];
  for (const q of answered) {
    if (!UNIT_PICK_TITLE_RE.test(q.title)) continue;
    for (const a of pickedFromAnswer(q, knownOptions)) {
      if (!a || /^해당\s*없음$/.test(a) || out.includes(a)) continue;
      out.push(a);
    }
  }
  return out;
}

/** 고르기 답에 이 활동 이름이 들어 있으면, 바로 뒤의 쓴 글이 그 활동의 근거. 없으면 null */
function chosenGround(activity: string, answered: readonly AnsweredQuestion[], knownOptions: readonly string[] = []): ActivityGround | null {
  const name = activity.trim();
  if (!name) return null;
  for (let i = 0; i < answered.length; i++) {
    const q = answered[i]!;
    if (!isPick(q)) continue;
    const picks = UNIT_PICK_TITLE_RE.test(q.title) ? pickedFromAnswer(q, [name, ...knownOptions]) : [q.answer.trim()];
    if (!picks.includes(name)) continue;
    const next = answered[i + 1];
    const write = next && !isPick(next) && !next.choice ? next : undefined;
    return { nos: write ? [q.no, write.no] : [q.no], quote: write?.answer.trim() ?? '' };
  }
  return null;
}

/** 학생 답(과 그 문항)이 이 활동에서 한 일임을 보여 주는가. 보기 문항과 바로 뒤의 쓰는 문항은 한 묶음으로 봄. 아니면 null */
export function activityGround(activity: string, answered: readonly AnsweredQuestion[], knownOptions: readonly string[] = []): ActivityGround | null {
  const chosen = chosenGround(activity, answered, knownOptions);
  if (chosen) return chosen;
  const test = groundTest(activity);
  const nos: number[] = [];
  let quote = '';
  for (let i = 0; i < answered.length; i++) {
    const q = answered[i]!;
    const next = answered[i + 1];
    // 고르기(기타에 직접 써서 고르기 표시가 빠진 활동 고르기 포함)와 바로 뒤의 쓰기는 한 묶음
    const unit = isPick(q) && next && !isPick(next) ? [q, next] : [q];
    // 활동 이름을 고르는 문항은 고른 활동에만 붙임. 다른 활동이 그 이름·쓴 글에 스쳐 붙지 않게 함
    if (MEMORABLE_CHOICE_RE.test(q.title)) {
      i += unit.length - 1;
      continue;
    }
    const done = unit.map((u) => u.answer.replace(NOT_DONE_RE, ' '));
    const titles = unit.map((u) => u.title).filter((t) => !LISTED_RE.test(t));
    if (done.some((a) => a.trim()) && test([...titles, ...done].join('\n'))) {
      nos.push(...unit.map((u) => u.no));
      quote ||= done.flatMap((a) => a.split(/[,\n]|(?<=[.!?])\s/)).find((x) => test(x))?.trim() ?? '';
    }
    i += unit.length - 1;
  }
  if (nos.length) return { nos, quote };
  // 하지 않았다고 쓴 활동은 붙이지 않음
  if (!OPEN_RE.test(activity.trim()) || answered.some((q) => test(q.answer))) return null;
  return { nos: answered.filter((q) => q.answer.trim()).map((q) => q.no), quote: '', open: true };
}

export const groundedActivities = (activities: readonly string[], answered: readonly AnsweredQuestion[], knownOptions: readonly string[] = []): string[] =>
  activities.filter((a) => activityGround(a, answered, knownOptions));

/**
 * 접수42·43 남은 위험 1(공격대장 결정 (가), 2026-12-23): 학생 답에 근거가 없는 발표·보고서 제출(open)은 「쓸 수 있음」일 뿐 「꼭 하나」가 아님.
 * 활동을 모두 켠 뒤로, 활동 이야기가 없는 학생 글에도 이것들이 억지로 들어가지 않게 함(단계 쓰기와 같은 규칙). 넣을 때는 한 편에 한 번까지(2026-12-21 결정 그대로)
 */
export const optionalOpenActivities = (activities: readonly string[], answered: readonly AnsweredQuestion[]): string[] =>
  activities.filter((a) => activityGround(a, answered, activities)?.open);

/** 꼭 써야 하는 활동: 넘긴 활동에서 「쓸 수 있음」만인 것을 뺀 것 */
export const requiredActivities = (activities: readonly string[], optional: readonly string[] = []): string[] =>
  activities.filter((a) => !optional.includes(a.trim()));

/** 한 초안에 담을 활동 수(소유자 기본값: 응답과 이어지는 1~2개) */
export const MAX_ACTIVITIES_PER_DRAFT = 2;

/** 체크된 활동이 있는데 하나도 쓰이지 않았으면 그 사유 한 줄. 쓰였거나 체크된 활동이 없으면 null */
export function activityMissingReason(text: string, activities: readonly string[]): string | null {
  const acts = activities.map((a) => a.trim()).filter(Boolean);
  if (!acts.length || !text.trim()) return null;
  if (usedActivities(text, acts).length) return null;
  return `참여한 활동(${acts.join(', ')})이 문장에 하나도 쓰이지 않음`;
}

/** 4회차 소유자 결정: 목표 분량 대비 -10%를 밑돌거나 나이스 한도를 넘으면 다시 씀(목표 750이면 675~750). 앱의 과목 세특은 상한을 목표의 +10%로 넘겨 ±10%(한 학기 675~825, 1·2학기 합산 1,350~1,650) */
export const SIZE_TOLERANCE = 0.1;

/**
 * 목표 분량의 허용 범위(바이트, 하한은 올림·상한은 내림).
 * 268a #3: 상한은 그 과목의 나이스 한도(limitBytes)를 넘지 않음. 한도를 주지 않으면 목표가 곧 한도(1·2학기 합산 1,500, 한 학기 750)
 */
export function sizeRange(targetBytes: number, limitBytes: number = targetBytes): { min: number; max: number } {
  const max = Math.min(Math.floor(targetBytes * (1 + SIZE_TOLERANCE)), limitBytes > 0 ? limitBytes : targetBytes);
  return { min: Math.min(Math.ceil(targetBytes * (1 - SIZE_TOLERANCE)), max), max };
}

/** 분량이 허용 범위를 벗어났으면 사유 한 줄, 아니면 null */
export function sizeReason(bytes: number, targetBytes: number, limitBytes?: number): string | null {
  if (!targetBytes) return null;
  const { min, max } = sizeRange(targetBytes, limitBytes);
  if (bytes > max) return `분량 초과(${bytes}바이트, 목표 ${targetBytes}·허용 ${min}~${max}) — 응답 내용은 그대로 두고 겹치는 말을 줄일 것`;
  if (bytes < min) return `분량 부족(${bytes}바이트, 목표 ${targetBytes}·허용 ${min}~${max}) — 응답에 있는 내용으로만 늘리고, 응답이 모자라면 지어내지 말 것`;
  return null;
}

/**
 * 분량을 다시 쓰게 할 것인가: 넘칠 때는 늘 그렇고, 모자랄 때는 학생 응답 전체(바이트)가 목표 이상일 때만.
 * 응답이 목표보다 적으면 늘릴 재료가 없으므로 지어내지 않게 다시 쓰지 않고 선생님 확인(분량)으로만 남김
 */
export function sizeFixable(bytes: number, targetBytes: number, materialBytes: number, limitBytes?: number): boolean {
  if (!sizeReason(bytes, targetBytes, limitBytes)) return false;
  return bytes > sizeRange(targetBytes, limitBytes).max || materialBytes >= targetBytes;
}

/* ───── 4회차 소유자 결정: 수단(활동) 순위 ───── */

/** 1순위: 둘 중 정확히 하나 */
export const RANK1 = ['보고서 제출', '발표'] as const;
/** 2순위: 둘 중 정확히 하나(어려운 내용은 교사에게, 친숙·쉬운 내용은 친구에게) */
export const RANK2 = ['교사에게 설명하기', '친구에게 설명하기'] as const;
/** 3순위: 응답이 아주 알찬 학생(반 상위권)만 하나 더 */
export const RANK3 = ['문제 만들기'] as const;

/**
 * 「어려운 내용」으로 보는 개념(통합과학 중심 기준 목록, 다른 과목은 늘려 씀).
 * 2순위 수단을 쓴 문장에 이 말이 있으면 교사에게, 없으면 친구에게 설명하기가 맞는 선택
 */
export const HARD_CONCEPTS = [
  '산화', '환원', '전자', '전자기', '유도 전류', '발전기', '엘니뇨', '라니냐', '대기 대순환', '표층 순환', '열수지', '복사 평형',
  '지질시대', '대멸종', '자연선택', '판 구조', '에너지 전환', '효율', '온실 효과', '탄소 순환', '물질 순환', '생태 피라미드', '생태피라미드',
] as const;

/** 응답 알참 점수: 짧은 답 문항을 뺀 응답마다 공백 뺀 글자 수(한 응답 최대 150자)를 더함 */
export const RICH_CAP = 150;
/** 상위권: 반에서 점수 상위 이 비율 안(올림) */
export const TOP_RATIO = 0.2;
/** 상위권 최저 점수(반 전체가 얇을 때 상위권이 생기지 않게) */
export const TOP_MIN_SCORE = 600;

export function richnessScore(answers: readonly string[]): number {
  return answers.reduce((n, a) => n + Math.min([...a.replace(/\s+/g, '')].length, RICH_CAP), 0);
}

/** 반 안 점수 목록에서 이 점수가 상위권인가 */
export function isTopRich(score: number, classScores: readonly number[]): boolean {
  if (score < TOP_MIN_SCORE || !classScores.length) return false;
  const sorted = [...classScores].sort((a, b) => b - a);
  const cut = sorted[Math.max(0, Math.ceil(sorted.length * TOP_RATIO) - 1)]!;
  return score >= cut;
}

const has = (list: readonly string[], a: string): boolean => list.includes(a);

/** 이 학생에게 줄 수단 계획(체크된 것만): 1순위 후보(앞이 먼저 고려), 2순위 후보, 3순위 허용 여부 */
export interface MeansPlan {
  first: string[];
  second: string[];
  third: string[];
  top: boolean;
  /** 학생 답에 근거가 없어 「쓸 수 있음」만인 활동(발표·보고서 제출). 없으면 모두 꼭 쓸 것으로 봄(예전 저장본·스킬) */
  optional?: string[];
}

export function planMeans(checked: readonly string[], row: number, top: boolean, optional: readonly string[] = []): MeansPlan {
  const first = RANK1.filter((a) => has(checked, a));
  // 학생마다 섞이게: 줄 번호가 홀수면 뒤의 것을 먼저 고려
  if (first.length === 2 && row % 2 === 1) first.reverse();
  const opt = checked.filter((a) => optional.includes(a));
  return { first, second: RANK2.filter((a) => has(checked, a)), third: top ? RANK3.filter((a) => has(checked, a)) : [], top, ...(opt.length ? { optional: opt } : {}) };
}

/** 이 순위의 수단이 모두 「쓸 수 있음」만인가(그러면 그 순위는 0개도 됨) */
const allOptional = (list: readonly string[], optional: readonly string[] = []): boolean => list.length > 0 && list.every((a) => optional.includes(a));

/** 수단 순위 위반(block: 다시 씀)과 경고(warn: 기록·선생님 확인) */
export function meansProblems(text: string, checked: readonly string[], top: boolean, optional: readonly string[] = []): { block: string[]; warn: string[] } {
  const block: string[] = [];
  const warn: string[] = [];
  const used = usedActivities(text, checked);
  const u1 = RANK1.filter((a) => used.includes(a));
  const u2 = RANK2.filter((a) => used.includes(a));
  const u3 = RANK3.filter((a) => used.includes(a));
  if (u1.length > 1) block.push(`1순위 수단 중복(${u1.join(', ')}) — 보고서 제출과 발표 중 하나만 쓸 것`);
  if (u2.length > 1) block.push(`2순위 수단 중복(${u2.join(', ')}) — 교사에게 설명하기와 친구에게 설명하기 중 하나만 쓸 것`);
  if (u3.length && !top) block.push(`3순위 수단(${u3.join(', ')})은 응답이 아주 알찬 학생에게만 — 이 학생은 빼고 쓸 것`);
  if (!u1.length && RANK1.some((a) => has(checked, a)) && !allOptional(RANK1.filter((a) => has(checked, a)), optional)) warn.push('1순위 수단(보고서 제출·발표) 누락');
  if (!u2.length && RANK2.some((a) => has(checked, a))) warn.push('2순위 수단(교사에게·친구에게 설명하기) 누락');
  if (u2.length === 1) {
    const s = text.split(/(?<=[.?!])\s+/).find((x) => activityUsed(x, u2[0]!)) ?? '';
    const hard = HARD_CONCEPTS.some((c) => s.replace(/\s+/g, '').includes(c.replace(/\s+/g, '')));
    if (hard && u2[0] === '친구에게 설명하기') warn.push('2순위 선택 확인: 어려운 개념을 친구에게 설명함 — 교사에게 설명하기가 맞는지');
    if (!hard && u2[0] === '교사에게 설명하기') warn.push('2순위 선택 확인: 친숙한 내용을 교사에게 설명함 — 친구에게 설명하기가 맞는지');
  }
  return { block, warn };
}

/** 지시문에 넣을 수단 계획 문장(체크된 것만) */
export function renderMeansPlan(plan: MeansPlan): string {
  const lines: string[] = [];
  if (plan.first.length && allOptional(plan.first, plan.optional)) {
    lines.push(`- 1순위(쓰지 않아도 됨): ${plan.first.join(', ')} — 학생 답에 이 활동 이야기가 없으므로 어울리는 내용이 있을 때만 한 편에 한 번 쓰고, 없으면 쓰지 않음${plan.first.length > 1 ? '. 쓸 때도 하나만' : ''}`);
  } else if (plan.first.length) lines.push(`- 1순위(정확히 하나): ${plan.first.join(', ')}${plan.first.length > 1 ? ` 중 하나. 내용에 맞으면 「${plan.first[0]}」${eulReul(plan.first[0]!)} 먼저 고려` : ''}`);
  if (plan.second.length) lines.push(`- 2순위(정확히 하나): ${plan.second.join(', ')}${plan.second.length > 1 ? ' 중 하나. 그 문장이 어려운 개념(예: 산화 환원, 전자기 유도, 엘니뇨, 지질시대)이면 교사에게 설명하기, 생활 사례·친숙한 내용이면 친구에게 설명하기' : ''}`);
  lines.push(plan.third.length ? `- 3순위(하나 더 써도 됨): ${plan.third.join(', ')} — 이 학생은 응답이 알차서 허용` : '- 3순위(문제 만들기)는 이 학생에게 쓰지 않음');
  return lines.join('\n');
}

/**
 * 7-9(다): 학생마다 수단이 고르게 섞이도록 체크된 활동 목록을 학생 줄 번호만큼 돌려서 AI에 보냄(목록 앞쪽을 먼저 고려하게 함).
 * 어떤 활동을 쓰는지는 여전히 내용에 맞춰 AI가 고름
 */
export function rotateActivities(activities: readonly string[], seed: number): string[] {
  const n = activities.length;
  if (n < 2) return [...activities];
  const k = ((seed % n) + n) % n;
  return [...activities.slice(k), ...activities.slice(0, k)];
}
