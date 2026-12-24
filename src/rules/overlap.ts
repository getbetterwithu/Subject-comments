import { sentenceSpans } from './check';

// 어절(띄어쓰기 단위) 기준 비교: 두 글이 얼마나 비슷한지, 여러 학생 초안 사이에 겹치는 구절.
// 과목·동아리 모두에 씀. AI 없이 코드만으로 계산.

/** 어절 목록. 앞뒤 문장부호를 떼고 빈 것은 버림. */
export function words(text: string): string[] {
  return text
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter(Boolean);
}

/**
 * 두 글의 어절 기준 비슷함(0~1). 겹치는 어절 수(중복 포함) × 2 ÷ 두 글 어절 수 합.
 * 1이면 어절 구성이 같고, 0이면 같은 어절이 하나도 없음. 둘 다 비면 1.
 */
export function wordSimilarity(a: string, b: string): number {
  const wa = words(a);
  const wb = words(b);
  if (!wa.length && !wb.length) return 1;
  if (!wa.length || !wb.length) return 0;
  const count = new Map<string, number>();
  for (const w of wa) count.set(w, (count.get(w) ?? 0) + 1);
  let common = 0;
  for (const w of wb) {
    const c = count.get(w) ?? 0;
    if (c > 0) {
      common++;
      count.set(w, c - 1);
    }
  }
  return (2 * common) / (wa.length + wb.length);
}

export interface OverlapDoc {
  id: string;
  text: string;
}

export interface Overlap {
  /** 겹치는 구절(어절을 띄어 이음). */
  phrase: string;
  /** 이 구절이 나온 글 id(입력 순서). 2개 이상. */
  ids: string[];
}

export interface OverlapOptions {
  /** 몇 어절 이상 이어서 같아야 겹침으로 보나. 기본 4. */
  minWords?: number;
  /** 몇 개 글에 나와야 겹침으로 보나. 기본 2. */
  minDocs?: number;
  /**
   * 겹침으로 세지 않을 정해진 문구(선생님이 정한 수업 활동 이름, 설문 문항·보기 글).
   * 같은 수업을 들은 학생의 초안에 같은 활동 이름이 나오는 것은 당연하므로,
   * 이 문구 안에 통째로 들어가는 조각은 겹침에서 뺌. 초안이 활동 이름 끝말을 바꿔 쓰거나
   * (「요약하기」→「요약하는」, 「글」→「글을」) 뒤에 「활동에서」를 붙인 것도 같은 문구로 봄.
   */
  ignore?: readonly string[];
}

/** 낱말 뒤에 붙어 낱말을 바꾸지 않는 조사·어미(「글」→「글을」, 「요약」→「요약하는」) */
const TAIL_ADD = new Set(['을', '를', '이', '가', '은', '는', '의', '에', '에서', '에서는', '에서도', '와', '과', '로', '으로', '도', '만', '하기', '하는', '하며', '하고', '하여', '한', '함', '해']);
/** 끝말을 바꿀 때 바뀐 끝이 조사·어미로 시작하는지 볼 첫 글자(「요약하기」↔「요약하는」·「요약하며」) */
const TAIL_HEAD = new Set([...'기는며고여해한하을를이가은의에와과로도만음함던게서']);

/**
 * 같은 낱말의 다른 꼴로 볼 만한지. 앞이 같고 바뀐 끝이 조사·어미일 때만 같게 봄.
 * 「글」·「글을」(조사가 붙음), 「요약하기」·「요약하는」(어미만 바뀜)은 같고, 「비」·「비율」, 「과학실」·「과학자」는 다름
 */
export function looseSame(a: string, b: string): boolean {
  if (a === b) return true;
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  if (p < 1) return false;
  const ta = a.slice(p);
  const tb = b.slice(p);
  // 한쪽이 다른 쪽에 조사·어미를 붙인 꼴
  if (!ta || !tb) return TAIL_ADD.has(ta || tb);
  // 둘 다 끝이 바뀜: 줄기가 두 글자 이상 같고, 바뀐 끝이 짧은 조사·어미
  return p >= 2 && ta.length <= 3 && tb.length <= 3 && TAIL_HEAD.has(ta[0]!) && TAIL_HEAD.has(tb[0]!);
}

/**
 * 글에서 정해진 문구 하나와 맞는 구간들 [시작, 끝) (끝 어절 다음 번호).
 * 문구와 2어절 이상 이어서 맞아야 하고(가운데 어절은 똑같아야 함, 처음과 끝 어절만 끝말이 달라도 됨),
 * 그 가운데 하나는 똑같아야 함. 바로 뒤의 「활동…」 어절도 문구에 붙은 말로 보아 구간에 넣음.
 * 48-11: 바로 뒤에 오는 정해진 맺음말(「보고서를 제출함」, 「발표함」, 「에 참여함」 꼴)도 활동 이름을 맺는 말로 보아 구간에 넣음
 * (활동 이름을 거의 그대로 써야 통과하는데 그 이름과 맺는 말을 겹침으로 지적하던 것).
 * 코덱스 검토: 「설명자료를 작성함」처럼 뜻이 있는 서술은 맺음말이 아니므로 넣지 않음
 * 구간은 문구 하나에서 나온 것만 하나로 침(여러 문구 조각을 이어 붙여 넓히지 않음)
 */
/** 활동 이름 바로 뒤에서 그 이름을 맺는 말(48-11, 코덱스 검토로 정해진 꼴만) */
const VERB_END = '(?:함|하고|하여|해|했|하였|하며|한)(?![가-힣])';
/** 맺는 동사 한 어절: 「발표함」 「제출하고」 「참여함」 */
const TAIL_VERB_RE = new RegExp(`^(?:발표|제출|참여|수행|작성)${VERB_END}`);
/** 맺는 이름말 + 동사 두 어절: 「보고서를 제출함」 「결과를 발표함」 */
const TAIL_NOUN_RE = /^(?:보고서|결과|소감문|발표)[을를]?$/;
const TAIL_NOUN_VERB_RE = new RegExp(`^(?:제출|작성|발표)${VERB_END}`);

/** e번 어절부터 활동 이름을 맺는 말로 볼 어절 수(0~2) */
function tailWords(ws: readonly string[], e: number): number {
  const a = ws[e];
  if (a === undefined) return 0;
  if (/^활동/.test(a)) return 1 + (ws[e + 1] !== undefined && TAIL_VERB_RE.test(ws[e + 1]!) ? 1 : 0);
  if (TAIL_VERB_RE.test(a)) return 1;
  if (TAIL_NOUN_RE.test(a) && ws[e + 1] !== undefined && TAIL_NOUN_VERB_RE.test(ws[e + 1]!)) return 2;
  return 0;
}

export function coveredRanges(ws: readonly string[], phrases: readonly (readonly string[])[]): [number, number][] {
  const out: [number, number][] = [];
  if (!phrases.length) return out;
  for (let i = 0; i < ws.length; i++) {
    for (const p of phrases) {
      for (let k = 0; k < p.length; k++) {
        if (!looseSame(ws[i]!, p[k]!)) continue;
        let t = 0;
        let exact = 0;
        while (i + t < ws.length && k + t < p.length) {
          const a = ws[i + t]!;
          const b = p[k + t]!;
          if (a === b) {
            exact++;
            t++;
            continue;
          }
          if (looseSame(a, b)) {
            t++;
            // 처음 어절은 끝말이 달라도 이어 가고, 그 뒤에서 다르면 거기서 끝(끝 어절)
            if (t > 1) break;
            continue;
          }
          break;
        }
        if (t < 2 || exact < 1) continue;
        const e = i + t + tailWords(ws, i + t);
        out.push([i, e]);
      }
    }
  }
  return out;
}

/** 글의 어절마다 정해진 문구 구간 안에 드는지 표시(coveredRanges를 어절 단위로 편 것) */
export function coveredWords(ws: readonly string[], phrases: readonly (readonly string[])[]): boolean[] {
  const covered = ws.map(() => false);
  for (const [a, b] of coveredRanges(ws, phrases)) for (let x = a; x < b; x++) covered[x] = true;
  return covered;
}

export const DEFAULT_OVERLAP_MIN_WORDS = 4;

/**
 * 여러 학생 초안 사이에서 겹치는 구절을 찾음.
 * 어절 n-그램(n = minWords)을 글마다 모아 여러 글에 나온 것을 고르고,
 * 한 글 안에서 이어지는(같은 글 묶음에 나온) n-그램은 하나의 긴 구절로 합침.
 * 결과는 나온 글 수가 많은 순, 같으면 구절이 긴 순.
 */
export function findOverlaps(docs: OverlapDoc[], opts: OverlapOptions = {}): Overlap[] {
  const n = Math.max(1, opts.minWords ?? DEFAULT_OVERLAP_MIN_WORDS);
  const minDocs = Math.max(2, opts.minDocs ?? 2);
  const tokens = docs.map((d) => words(d.text));
  const fixed = (opts.ignore ?? []).map((t) => words(t)).filter((p) => p.length >= 2);
  const covers = tokens.map((ws) => coveredRanges(ws, fixed));
  /** [i, i+n) 조각이 문구 하나의 구간 안에 통째로 드는가 */
  const inside = (ranges: [number, number][], i: number): boolean => ranges.some(([a, b]) => a <= i && i + n <= b);

  // n-그램 → 나온 글 번호들(정해진 문구 안에 통째로 드는 조각은 셈에 넣지 않음)
  const where = new Map<string, Set<number>>();
  tokens.forEach((ws, di) => {
    const cov = covers[di]!;
    for (let i = 0; i + n <= ws.length; i++) {
      if (fixed.length && inside(cov, i)) continue;
      const key = ws.slice(i, i + n).join(' ');
      let set = where.get(key);
      if (!set) where.set(key, (set = new Set()));
      set.add(di);
    }
  });

  const found = new Map<string, Set<number>>();
  tokens.forEach((ws, di) => {
    let i = 0;
    while (i + n <= ws.length) {
      const set = where.get(ws.slice(i, i + n).join(' '));
      // 이 글에서는 정해진 문구 안이라 빠진 조각이면 건너뜀
      if (!set || !set.has(di) || set.size < minDocs) {
        i++;
        continue;
      }
      // 같은 글 묶음이 이어지는 동안 늘림
      const sig = [...set].sort((x, y) => x - y).join(',');
      let j = i;
      while (j + 1 + n <= ws.length) {
        const next = where.get(ws.slice(j + 1, j + 1 + n).join(' '));
        if (!next || !next.has(di) || [...next].sort((x, y) => x - y).join(',') !== sig) break;
        j++;
      }
      const phrase = ws.slice(i, j + n).join(' ');
      const prev = found.get(phrase);
      found.set(phrase, prev ? new Set([...prev, ...set]) : new Set(set));
      i = j + 1;
    }
  });

  // 더 긴 구절에 통째로 들어 있고 같은 글 묶음이면 짧은 것은 뺌
  const list = [...found.entries()].map(([phrase, set]) => ({ phrase, set }));
  const kept = list.filter(
    (a) => !list.some((b) => b !== a && b.phrase.length > a.phrase.length && ` ${b.phrase} `.includes(` ${a.phrase} `) && [...a.set].every((x) => b.set.has(x))),
  );
  return kept
    .map(({ phrase, set }) => ({ phrase, ids: [...set].sort((x, y) => x - y).map((i) => docs[i]!.id) }))
    .sort((a, b) => b.ids.length - a.ids.length || b.phrase.length - a.phrase.length);
}

/** 한 글에 대해: 이 글과 다른 글이 겹치는 구절만. */
export function overlapsFor(id: string, docs: OverlapDoc[], opts: OverlapOptions = {}): Overlap[] {
  return findOverlaps(docs, opts).filter((o) => o.ids.includes(id));
}

/**
 * 한 학생 글에 붙은 겹침 구절 가운데 글 안에서 서로 이어지거나 겹친 것은 한 건으로 합침.
 * 합친 구절은 글에 나온 어절 그대로, 나온 글 id는 모두 모음. 글에서 찾지 못한 구절은 그대로 둠.
 */
export function mergeOverlapsIn(text: string, list: readonly Overlap[]): Overlap[] {
  if (list.length < 2) return [...list];
  const ws = words(text);
  const spans: { s: number; e: number; ids: Set<string> }[] = [];
  const rest: Overlap[] = [];
  for (const o of list) {
    const p = o.phrase.split(' ');
    let hit = false;
    for (let i = 0; i + p.length <= ws.length; i++) {
      if (p.every((w, k) => ws[i + k] === w)) {
        spans.push({ s: i, e: i + p.length - 1, ids: new Set(o.ids) });
        hit = true;
      }
    }
    if (!hit) rest.push(o);
  }
  spans.sort((a, b) => a.s - b.s || a.e - b.e);
  const merged: { s: number; e: number; ids: Set<string> }[] = [];
  for (const sp of spans) {
    const last = merged[merged.length - 1];
    if (last && sp.s <= last.e + 1) {
      last.e = Math.max(last.e, sp.e);
      sp.ids.forEach((x) => last.ids.add(x));
    } else merged.push({ s: sp.s, e: sp.e, ids: new Set(sp.ids) });
  }
  const out = new Map<string, Set<string>>();
  for (const m of merged) {
    const phrase = ws.slice(m.s, m.e + 1).join(' ');
    const prev = out.get(phrase);
    out.set(phrase, prev ? new Set([...prev, ...m.ids]) : m.ids);
  }
  return [
    ...[...out.entries()].map(([phrase, ids]) => ({ phrase, ids: [...ids].sort((a, b) => Number(a) - Number(b) || a.localeCompare(b)) })),
    ...rest,
  ];
}

// ───────── 반 전체 띄어쓰기 불일치 탐지 (C3) ─────────

/** 4자 이상 복합어 표준 표기 사전(공백 제거 키 → 표준 표기) */
export const STANDARD_COMPOUND_SPACING: Record<string, string> = {
  생물다양성: '생물다양성',
  지구온난화: '지구온난화',
  온실효과: '온실효과',
  중화반응: '중화반응',
  산화환원: '산화환원',
  전기에너지: '전기에너지',
  화석연료: '화석연료',
  기후변화: '기후변화',
  멸종위기: '멸종위기',
  먹이사슬: '먹이사슬',
  먹이그물: '먹이그물',
  이상기후: '이상기후',
  이어가며: '이어가며',
  온실가스: '온실가스',
  열에너지: '열에너지',
  빛에너지: '빛에너지',
  화학에너지: '화학에너지',
  태양에너지: '태양에너지',
  운동에너지: '운동에너지',
  위치에너지: '위치에너지',
  신재생에너지: '신재생에너지',
  기후위기: '기후위기',
  이산화탄소: '이산화탄소',
  일상생활: '일상생활',
};

export interface SpacingReplacement {
  id: string;
  before: string;
  after: string;
  start: number;
  end: number;
}

export interface SpacingFormEntry {
  form: string;
  ids: string[];
  count: number;
}

export type SpacingInconsistency =
  | {
      compact: string;
      mode: 'standard';
      canonical: string;
      forms: SpacingFormEntry[];
      replacements: SpacingReplacement[];
    }
  | {
      compact: string;
      mode: 'teacher-review';
      majority: string;
      forms: SpacingFormEntry[];
    };

const PARTICLES_2 = [
  '에서는', '에서도', '으로는', '으로도', '에게서', '로부터', '까지는', '까지도', '부터는',
  '에서', '으로', '에게', '한테', '까지', '부터', '처럼', '만큼', '보다', '마저', '조차',
  '이나', '라도', '와는', '과는', '과의', '와의',
];
const PARTICLES_1 = ['은', '는', '이', '가', '을', '를', '에', '의', '로', '와', '과', '도', '만'];
const STANDARD_NO_STRIP_1 = new Set(['과', '도', '로', '의', '가', '이']);

interface HangulTok {
  text: string;
  start: number;
  end: number;
}

interface SpacingOcc {
  id: string;
  form: string;
  compact: string;
  start: number;
  end: number;
  trimmed: boolean;
}

/** 48-11: 따옴표·낫표 안의 글을 같은 길이의 빈칸으로 바꿈(자리 번호는 그대로) */
export function blankQuotes(text: string): string {
  return text.replace(/「[^」]*」|『[^』]*』|“[^”]*”|‘[^’]*’|"[^"\n]*"|'[^'\n]*'/g, (m) => m[0] + ' '.repeat(m.length - 2) + m[m.length - 1]);
}

function hangulSegments(text: string): HangulTok[][] {
  const segs: HangulTok[][] = [];
  for (const seg of text.matchAll(/[가-힣]+(?:[ \t]+[가-힣]+)*/g)) {
    const base = seg.index!;
    const toks: HangulTok[] = [];
    for (const w of seg[0].matchAll(/[가-힣]+/g)) {
      toks.push({ text: w[0], start: base + w.index!, end: base + w.index! + w[0].length });
    }
    if (toks.length) segs.push(toks);
  }
  return segs;
}

function stemVariants(phrase: string, lastWord: string, endOffset: number, multiWord: boolean): { form: string; end: number; trimmed: boolean }[] {
  const out: { form: string; end: number; trimmed: boolean }[] = [{ form: phrase, end: endOffset, trimmed: false }];
  const unstrippedCompact = phrase.replace(/\s+/g, '');
  const minRemain = multiWord ? 1 : 2;
  for (const p of PARTICLES_2) {
    if (lastWord.endsWith(p) && lastWord.length - p.length >= minRemain) {
      out.push({ form: phrase.slice(0, -p.length), end: endOffset - p.length, trimmed: true });
      return out;
    }
  }
  for (const p of PARTICLES_1) {
    if (lastWord.endsWith(p) && lastWord.length - 1 >= minRemain) {
      if (STANDARD_COMPOUND_SPACING[unstrippedCompact] && STANDARD_NO_STRIP_1.has(p)) continue;
      out.push({ form: phrase.slice(0, -1), end: endOffset - 1, trimmed: true });
      break;
    }
  }
  return out;
}

/**
 * 반 전체 초안에서 공백 제거 시 같은 4자 이상 복합어가 붙여쓰기·띄어쓰기 2종 이상 섞여 쓰인 항목을 탐지.
 * 표준 사전에 있으면 standard(통일 치환 정보), 없으면 teacher-review(반 내 다수 표기·각 표기 분포).
 */
export function findSpacingInconsistencies(docs: OverlapDoc[]): SpacingInconsistency[] {
  const byCompact = new Map<string, SpacingOcc[]>();

  for (const doc of docs) {
    const seenSpan = new Set<string>();
    // 48-11: 따옴표 안(띄어쓰기 예로 든 말)은 띄어쓰기 검사에서 뺌
    for (const toks of hangulSegments(blankQuotes(doc.text))) {
      for (let i = 0; i < toks.length; i++) {
        for (let j = i; j < Math.min(toks.length, i + 4); j++) {
          const slice = toks.slice(i, j + 1);
          const rawForm = slice.map((t) => t.text).join(' ');
          const rawCompact = rawForm.replace(/\s+/g, '');
          if (rawCompact.length < 4) continue;
          const start = toks[i]!.start;
          const end = toks[j]!.end;
          for (const v of stemVariants(rawForm, toks[j]!.text, end, j > i)) {
            const compact = v.form.replace(/\s+/g, '');
            if (compact.length < 4) continue;
            const spanKey = `${compact}:${start}:${v.end}`;
            if (seenSpan.has(spanKey)) continue;
            seenSpan.add(spanKey);
            let list = byCompact.get(compact);
            if (!list) byCompact.set(compact, (list = []));
            list.push({ id: doc.id, form: v.form, compact, start, end: v.end, trimmed: v.trimmed });
          }
        }
      }
    }
  }

  interface CandidateGroup {
    compact: string;
    occs: SpacingOcc[];
    forms: SpacingFormEntry[];
  }

  const rawGroups: CandidateGroup[] = [];
  for (const [compact, occs] of byCompact) {
    const formMap = new Map<string, { ids: Set<string>; count: number }>();
    for (const o of occs) {
      let entry = formMap.get(o.form);
      if (!entry) formMap.set(o.form, (entry = { ids: new Set(), count: 0 }));
      entry.ids.add(o.id);
      entry.count++;
    }
    if (formMap.size < 2) continue;

    // 모든 표기가 같은 앞/뒤 어절(공백 경계)을 공유하면 불필요한 확장 구이므로 제외
    const keys = [...formMap.keys()];
    const firstSpaceTokens = keys.map((f) => {
      const sp = f.indexOf(' ');
      return sp >= 0 ? f.slice(0, sp + 1) : '';
    });
    if (firstSpaceTokens[0] && firstSpaceTokens.every((t) => t === firstSpaceTokens[0])) continue;
    const lastSpaceTokens = keys.map((f) => {
      const sp = f.lastIndexOf(' ');
      return sp >= 0 ? f.slice(sp) : '';
    });
    if (lastSpaceTokens[0] && lastSpaceTokens.every((t) => t === lastSpaceTokens[0])) continue;

    const forms: SpacingFormEntry[] = [...formMap.entries()]
      .map(([form, v]) => ({ form, ids: [...v.ids], count: v.count }))
      .sort((a, b) => b.count - a.count || b.ids.length - a.ids.length || a.form.length - b.form.length || a.form.localeCompare(b.form));
    rawGroups.push({ compact, occs, forms });
  }

  // 사전 용어 또는 조사 제거 기본형과 조사 붙은 형이 동시에 잡히면 기본형 우선
  const PARTICLE_TAIL_ONLY = new Set([...PARTICLES_2, '은', '는', '을', '를', '에', '의']);
  const withoutParticleDuplicates = rawGroups.filter((longer) => {
    for (const shorter of rawGroups) {
      if (shorter === longer || !longer.compact.startsWith(shorter.compact)) continue;
      const tail = longer.compact.slice(shorter.compact.length);
      const isBasePreferred =
        !!STANDARD_COMPOUND_SPACING[shorter.compact] ||
        (PARTICLE_TAIL_ONLY.has(tail) && shorter.occs.length >= longer.occs.length);
      if (
        isBasePreferred &&
        longer.occs.every((lo) => shorter.occs.some((so) => so.id === lo.id && so.start === lo.start))
      ) {
        return false;
      }
    }
    return true;
  });

  // 끝 1글자가 명사 어말인데 조사처럼 잘려 생긴 그림자 그룹 제거(예: 「과학실험결과」와 함께 생긴 「과학실험결」)
  withoutParticleDuplicates.sort((a, b) => b.compact.length - a.compact.length);
  const kept: CandidateGroup[] = [];
  for (const g of withoutParticleDuplicates) {
    const allTrimmed = g.occs.every((o) => o.trimmed);
    const shadowed =
      !STANDARD_COMPOUND_SPACING[g.compact] &&
      allTrimmed &&
      kept.some(
        (longer) =>
          longer.compact.startsWith(g.compact) &&
          longer.occs.every((lo) => !lo.trimmed) &&
          longer.forms.length >= g.forms.length &&
          g.occs.every((o) => longer.occs.some((lo) => lo.id === o.id && lo.start === o.start)),
      );
    if (!shadowed) kept.push(g);
  }

  const out: SpacingInconsistency[] = kept.map((g) => {
    const canonical = STANDARD_COMPOUND_SPACING[g.compact];
    if (canonical) {
      const replacements: SpacingReplacement[] = g.occs
        .filter((o) => o.form !== canonical)
        .map((o) => ({ id: o.id, before: o.form, after: canonical, start: o.start, end: o.end }));
      return { compact: g.compact, mode: 'standard', canonical, forms: g.forms, replacements };
    }
    return { compact: g.compact, mode: 'teacher-review', majority: g.forms[0]!.form, forms: g.forms };
  });

  return out.sort((a, b) => {
    if (a.mode !== b.mode) return a.mode === 'standard' ? -1 : 1;
    const sum = (x: SpacingInconsistency) => x.forms.reduce((s, f) => s + f.count, 0);
    return sum(b) - sum(a) || a.compact.localeCompare(b.compact);
  });
}

// ───────── 반 전체 개념 충돌 탐지 (C2) ─────────

export const CONTRASTING_CONCEPT_GROUPS: readonly (readonly string[])[] = [
  ['생산자', '소비자', '분해자'],
  ['산화', '환원'],
  ['산성', '염기성', '중성'],
  ['생물적 요소', '비생물적 요소'],
  ['발열', '흡열'],
];

export interface ConceptConflictEntry {
  id: string;
  term: string;
  sentence: string;
}

export interface ConceptConflict {
  level: 'warn';
  subject: string;
  group: string[];
  entries: ConceptConflictEntry[];
  reason: string;
}

const TERM_PATTERNS: Record<string, RegExp> = {
  '비생물적 요소': /(?<![가-힣])비생물적\s*요소/g,
  '생물적 요소': /(?<![가-힣])생물적\s*요소/g,
  생산자: /(?<![가-힣])생산자(?=$|[^가-힣]|들|역할|은|는|이|가|을|를|에|의|로|와|과|도|임|이다|인)/g,
  소비자: /(?<![가-힣])소비자(?=$|[^가-힣]|들|역할|은|는|이|가|을|를|에|의|로|와|과|도|임|이다|인)/g,
  분해자: /(?<![가-힣])분해자(?=$|[^가-힣]|들|역할|은|는|이|가|을|를|에|의|로|와|과|도|임|이다|인)/g,
  산화: /(?<![가-힣])산화(?=$|[^가-힣]|되|하|반응|과정|현상|작용|수|제|물|은|는|이|가|을|를|에|의|로|와|과|도|임|이다|됨|함|했|였)/g,
  환원: /(?<![가-힣])환원(?=$|[^가-힣]|되|하|반응|과정|현상|작용|제|은|는|이|가|을|를|에|의|로|와|과|도|임|이다|됨|함|했|였)/g,
  산성: /(?<![가-힣])산성(?=$|[^가-힣]|비|화|토양|용액|물질|수용액|은|는|이|가|을|를|에|의|으로|로|와|과|도|임|이다|인)/g,
  염기성: /(?<![가-힣])염기성(?=$|[^가-힣]|용액|물질|수용액|은|는|이|가|을|를|에|의|으로|로|와|과|도|임|이다|인)/g,
  중성: /(?<![가-힣])중성(?=$|[^가-힣]|용액|물질|수용액|상태|은|는|이|가|을|를|에|의|으로|로|와|과|도|임|이다|인)(?![자화])/g,
  발열: /(?<![가-힣])발열(?=$|[^가-힣]|반응|과정|현상|은|는|이|가|을|를|에|의|으로|로|와|과|도|임|이다|인)/g,
  흡열: /(?<![가-힣])흡열(?=$|[^가-힣]|반응|과정|현상|은|는|이|가|을|를|에|의|으로|로|와|과|도|임|이다|인)/g,
};

const SUBJECT_STOPWORDS = new Set([
  '이', '그', '저', '것', '수', '점', '내용', '개념', '원리', '현상', '과정', '결과', '반응',
  '실험', '수업', '활동', '탐구', '생태계', '물질', '용액', '수용액', '역할', '변화', '차이',
  '특징', '예', '경우', '모두', '서로', '자신', '학생', '처음', '이후', '단계', '부분', '측면',
  '상태', '방식', '방법', '사례', '종류', '가지', '일부', '전체', '정도', '기준', '조건',
  '이유', '문제', '해결', '이해', '정리', '설명', '발표', '관찰', '분석', '비교',
]);

const CLAUSE_SPLIT_RE = /(?:,|;|·|이고\s|이며\s|지만\s|으나\s|는데\s|면서\s)/g;

function extractSubjectFromText(text: string): string | null {
  const hits: { stem: string; priority: number }[] = [];
  for (const m of text.matchAll(/([가-힣]{1,12})(은|는|이|가|을|를|의)(?=\s|$|[^가-힣])/g)) {
    const stem = m[1]!;
    const p = m[2]!;
    if (SUBJECT_STOPWORDS.has(stem)) continue;
    // 동사·형용사 활용형(예: 변하는, 있는, 되는) 제외
    if (/[하되있없지]는$|되[는이]$|하[는이]$/.test(m[0])) continue;
    const priority = p === '의' ? 1 : 2;
    hits.push({ stem, priority });
  }
  if (!hits.length) return null;
  // 주격·목적격(은/는/이/가/을/를) 우선, 같으면 술어에 가장 가까운 명사
  for (let i = hits.length - 1; i >= 0; i--) {
    if (hits[i]!.priority === 2) return hits[i]!.stem;
  }
  return hits[hits.length - 1]!.stem;
}

function extractClauseSubject(sent: string, termStart: number): string | null {
  const before = sent.slice(0, termStart);
  let lastBound = 0;
  for (const m of before.matchAll(CLAUSE_SPLIT_RE)) {
    lastBound = m.index! + m[0].length;
  }
  const clause = before.slice(lastBound);
  // 현재 절에 주어가 없으면 앞 절(문장 전체 주어)을 이어받음
  return extractSubjectFromText(clause) ?? extractSubjectFromText(before);
}

function isPairedOrNegatedTerm(sent: string, term: string, start: number, end: number, group: readonly string[]): boolean {
  const after = sent.slice(end);
  const before = sent.slice(Math.max(0, start - 16), start);
  // 「~가 아니라」「~로 착각/오해」「~일 것이라고 생각했으나」「~로 생각해 … 어려움을 느낌」처럼 부정·오개념 회상 문맥 제외
  if (
    /^(?:[가-힣]{0,3}\s*)(?:아니라|아님|아니며|일\s*(?:것이라고|거라고)\s*(?:생각|여겼|알았)|(?:으로|로|라고)\s*(?:착각|오해|혼동|잘못|알았|여겼|생각했|생각해\s+[^.]*(?:어려움|혼동|오개념|잘못)))/.test(
      after,
    )
  ) {
    return true;
  }
  const others = group.filter((t) => t !== term);
  for (const other of others) {
    const oEsc = other.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // 「산화환원」「산화와 환원」「생산자, 소비자」「산성·염기성」 같은 병렬 나열 제외
    if (new RegExp(`^(?:[은는이가을를에의]|와|과|및|또는|·|,|/|\\s*대)?\\s*(?:[가-힣]{1,4}\\s+)?${oEsc}`).test(after)) {
      return true;
    }
    if (new RegExp(`${oEsc}(?:[가-힣]{0,3}\\s*)?(?:와|과|및|또는|·|,|/|\\s*대)?\\s*$`).test(before)) {
      return true;
    }
  }
  return false;
}

/**
 * 반 전체 초안에서 같은 핵심 대상어가 대립 분류어 그룹의 서로 다른 분류어와 결합해 충돌하는 경우를 탐지(warn만, 자동 수정 금지).
 */
export function findConceptConflicts(docs: OverlapDoc[]): ConceptConflict[] {
  const buckets = new Map<string, { group: readonly string[]; subject: string; entries: ConceptConflictEntry[] }>();

  for (const doc of docs) {
    for (const { start: sStart, end: sEnd } of sentenceSpans(doc.text)) {
      const sent = doc.text.slice(sStart, sEnd).trim();
      if (!sent) continue;
      for (let gi = 0; gi < CONTRASTING_CONCEPT_GROUPS.length; gi++) {
        const group = CONTRASTING_CONCEPT_GROUPS[gi]!;
        const orderedTerms = [...group].sort((a, b) => b.length - a.length);
        const claimedRanges: [number, number][] = [];
        for (const term of orderedTerms) {
          const re = TERM_PATTERNS[term];
          if (!re) continue;
          re.lastIndex = 0;
          for (const m of sent.matchAll(re)) {
            const mStart = m.index!;
            const mEnd = mStart + m[0].length;
            if (claimedRanges.some(([cs, ce]) => mStart < ce && mEnd > cs)) continue;
            claimedRanges.push([mStart, mEnd]);
            if (isPairedOrNegatedTerm(sent, term, mStart, mEnd, group)) continue;
            const subject = extractClauseSubject(sent, mStart);
            if (!subject) continue;
            const key = `${gi}:${subject}`;
            let b = buckets.get(key);
            if (!b) buckets.set(key, (b = { group, subject, entries: [] }));
            b.entries.push({ id: doc.id, term, sentence: sent });
          }
        }
      }
    }
  }

  const out: ConceptConflict[] = [];
  for (const b of buckets.values()) {
    const terms = [...new Set(b.entries.map((e) => e.term))];
    const docIds = new Set(b.entries.map((e) => e.id));
    const sents = new Set(b.entries.map((e) => e.sentence));
    if (terms.length >= 2 && (docIds.size >= 2 || sents.size >= 2)) {
      out.push({
        level: 'warn',
        subject: b.subject,
        group: [...b.group],
        entries: b.entries,
        reason: `「${b.subject}」에 대해 서로 다른 분류(${terms.join('·')})가 함께 나타나 교사 확인이 필요함.`,
      });
    }
  }
  return out.sort((a, b) => b.entries.length - a.entries.length || a.subject.localeCompare(b.subject));
}

// ───────── 학생 간 같은 틀(문장 구조) 반복 탐지 (AI 티 장부) ─────────

export interface TemplateRepeat {
  level: 'warn';
  pattern: string;
  ids: string[];
  reason: string;
}

const FRAME_DIFF_THEN_AFTER = /(?:처음에는?|초반에는?)[^.!?]*?(?:어렵|어려워|헷갈|혼동)[^.!?]*[.!?]\s*(?:이후|그\s*뒤|나중에|점차)[^.!?]*?(?:이해함|파악함|정리함|알게\s*됨)/;

function endingSignature(text: string): string {
  const sents = sentenceSpans(text)
    .map(({ start, end }) => text.slice(start, end).trim())
    .filter(Boolean);
  if (sents.length < 3) return '';
  return sents
    .map((s) => {
      const ws = words(s);
      return ws[ws.length - 1] ?? '';
    })
    .filter(Boolean)
    .join(' → ');
}

/** 이음말로 끝나는 어절(「읽으며」, 「판단하여」). 짧은 말(「하고」)은 어디에나 나와 뺌 */
const LINK_WORD = /^[가-힣]{2,}(?:며|여|해|고|서|자|으나)$|^(?:근거로|바탕으로|통해|통하여|따라|위해)$/;
/** 반에서 이 비율 넘게 나와야 되풀이로 봄 */
const FRAME_SHARE = 0.3;

/** 한 문장의 틀: 이음말과 끝말의 짝(「판단하며 … 듦」). 사이에 든 내용은 보지 않음 */
function frames(sentence: string): string[] {
  const ws = words(sentence);
  const last = ws[ws.length - 1];
  if (!last || ws.length < 4) return [];
  return [...new Set(ws.slice(0, -1).filter((w) => LINK_WORD.test(w) && !/에서$/.test(w)).map((w) => `${w} … ${last}`))];
}

/** 첫 문장·끝 문장·글 전체에서 내용만 다르고 틀이 같은 문장. findOverlaps는 이어진 어절만 보므로 이것을 놓침 */
function frameRepeats(docs: OverlapDoc[], minDocs: number): TemplateRepeat[] {
  const need = Math.max(minDocs, Math.ceil(docs.length * FRAME_SHARE));
  interface Hit { ids: Set<string>; first: number; last: number; at: string[]; texts: Set<string> }
  const where = new Map<string, Hit>();
  for (const doc of docs) {
    const ss = sentenceSpans(doc.text).map(({ start, end }) => doc.text.slice(start, end).trim()).filter(Boolean);
    ss.forEach((s, i) => {
      for (const f of frames(s)) {
        const w: Hit = where.get(f) ?? { ids: new Set(), first: 0, last: 0, at: [], texts: new Set() };
        if (!w.ids.has(doc.id)) {
          w.ids.add(doc.id);
          w.at.push(`${doc.id}:${i}`);
          w.texts.add(words(s).join(' '));
          if (i === 0) w.first++;
          if (i === ss.length - 1) w.last++;
        }
        where.set(f, w);
      }
    });
  }
  // 같은 자리의 틀은 하나로 합침(「판단하며 … 듦」 + 「근거로 … 듦」 → 「판단하며 … 근거로 … 듦」)
  const merged = new Map<string, [string, Hit]>();
  for (const [f, w] of where) {
    // 글자까지 같은 문장은 findOverlaps가 이미 알리므로 서로 다른 문장만 셈
    if (w.texts.size < need) continue;
    const [link, last] = f.split(' … ') as [string, string];
    const key = `${last}|${w.at.join()}`;
    const had = merged.get(key);
    merged.set(key, had ? [had[0].replace(/[^…]*$/, ` ${link} … ${last}`), had[1]] : [f, w]);
  }
  return [...merged.values()].map(([f, w]) => {
    const n = w.ids.size;
    const at = w.first === n ? '첫 문장에서 ' : w.last === n ? '끝 문장에서 ' : '';
    return { level: 'warn' as const, pattern: `「${f}」`, ids: [...w.ids], reason: `${n}명의 초안이 ${at}「${f}」 틀을 되풀이함.` };
  });
}

/**
 * 여러 학생 초안 사이에서 같은 문장 틀(「처음에는 X를 어렵게 느낌. 이후 이해함.」 또는 3문장 이상 동일한 어미 배열)이
 * 반복되는 묶음을 경고(warn)로 탐지한다.
 */
export function findTemplateRepeats(docs: OverlapDoc[], minDocs = 3): TemplateRepeat[] {
  const out: TemplateRepeat[] = [];
  const diffFrameIds: string[] = [];
  const byEndingSig = new Map<string, string[]>();

  for (const doc of docs) {
    if (FRAME_DIFF_THEN_AFTER.test(doc.text)) diffFrameIds.push(doc.id);
    const sig = endingSignature(doc.text);
    if (sig) {
      const list = byEndingSig.get(sig) ?? [];
      list.push(doc.id);
      byEndingSig.set(sig, list);
    }
  }

  if (diffFrameIds.length >= minDocs) {
    out.push({
      level: 'warn',
      pattern: '처음에는 ~ 어려움 → 이후 ~ 이해/정리',
      ids: diffFrameIds,
      reason: `${diffFrameIds.length}명의 초안이 「처음에는 어려움 → 이후 이해」 같은 틀로 반복됨.`,
    });
  }

  for (const [sig, ids] of byEndingSig) {
    // 글자까지 같은 글은 findOverlaps가 이미 알리므로 서로 다른 글이 그만큼 있을 때만
    if (new Set(docs.filter((d) => ids.includes(d.id)).map((d) => d.text.trim())).size >= minDocs) {
      out.push({
        level: 'warn',
        pattern: `어미 배열(${sig})`,
        ids,
        reason: `${ids.length}명의 초안이 같은 문장 끝맺음 순서(${sig})를 반복함.`,
      });
    }
  }

  out.push(...frameRepeats(docs, minDocs));
  return out.sort((a, b) => b.ids.length - a.ids.length || a.pattern.localeCompare(b.pattern));
}
