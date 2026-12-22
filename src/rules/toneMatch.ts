// 말투 측정(B2·B3): 선생님이 고른 샘플 문장에서 문장 길이와 끝맺음 분포를 재고, 초안이 샘플에서 얼마나 벗어났는지 본다.
// 순수 함수만 있다(AI·화면 없음). 결과는 경고 수준이다: 막지 않고, 다시 쓰기 사유로 쓰되 끝내 남으면 경고로 담는다.
//
// 맥락 조건(절대 규칙 아님)
// - 샘플이 3개 미만이면 재지 않는다(분포라고 부를 수 없음).
// - 주 기준: 샘플에 없는 끝맺음으로 끝나는 초안 문장의 비율이 15% 이하.
// - 보조 기준: 초안 문장 길이 중앙값이 샘플 중앙값의 ±25% 안. 길이만으로는 합격으로 보지 않고, 어긋나도 경고만 한다.
// - 「느낌」 같은 낱말을 금지어로 막지 않는다. 샘플에 그렇게 끝난 문장이 있으면 그 끝맺음도 분포에 들어간다.

/** 샘플이 이 개수보다 적으면 측정하지 않음. */
export const MIN_TONE_SAMPLES = 3;
/** 샘플에 없는 끝맺음 비율 상한(이 값 이하면 통과). */
export const MAX_UNSEEN_ENDING_RATIO = 0.15;
/** 문장 길이 중앙값이 샘플 중앙값에서 벗어나도 되는 비율(보조). */
export const LENGTH_TOLERANCE = 0.25;

/** 문장을 마침표·물음표·느낌표 뒤 공백, 줄바꿈에서 자른다. 숫자 속 마침표(3.5)는 자르지 않는다. */
export function splitSentences(text: string): string[] {
  // 따옴표로 묶은 제목 안의 물음표(‘왜 쓰는가? 나의 기록’)에서는 자르지 않음
  const held = text.replace(/‘[^‘’\n]*’/g, (q) => q.replace(/ /g, '\uE000'));
  return held
    .split(/\r?\n+|(?<=[.!?。])\s+/)
    .map((s) => s.replace(/\uE000/g, ' ').trim())
    .filter(Boolean);
}

const TRAILING = /[\s.!?。…'"’”」』)\]]+$/;

const stripEnd = (s: string): string => s.trim().replace(TRAILING, '');

/** 문장 길이(글자 수, 공백 포함, 끝 마침표 제외). */
export const sentenceLength = (s: string): number => Array.from(stripEnd(s)).length;

// 「함·됨·남·냄…」처럼 앞 낱말과 관계없이 쓰이는 명사형 어미 음절은 한 음절로 센다(이해함·정리함 → 함).
// 나머지(보임·했음·느낌 …)는 마지막 두 음절로 센다.
const ONE_SYLLABLE = new Set('함됨남냄봄줌옴짐감둠');
const isHangul = (c: string): boolean => /[가-힣]/.test(c);

/** 마지막 어절의 끝 1~2음절. 한글이 아니면 「기타」. */
export function endingKey(sentence: string): string {
  const words = stripEnd(sentence).split(/\s+/).filter(Boolean);
  const last = Array.from(words[words.length - 1] ?? '');
  if (!last.length) return '기타';
  const tail = last[last.length - 1]!;
  if (!isHangul(tail)) return '기타';
  if (ONE_SYLLABLE.has(tail) || last.length === 1) return tail;
  const prev = last[last.length - 2]!;
  return isHangul(prev) ? prev + tail : tail;
}

export function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export interface ToneProfile {
  /** 넘겨받은 샘플 개수 */
  sampleCount: number;
  /** 샘플을 문장으로 자른 개수 */
  sentenceCount: number;
  meanLength: number;
  medianLength: number;
  /** 많이 나온 순 */
  endings: { key: string; count: number; ratio: number }[];
}

/** 샘플에서 길이와 끝맺음 분포를 잼. 샘플이 3개 미만이거나 문장이 없으면 null(측정 안 함). */
export function measureTone(samples: readonly string[]): ToneProfile | null {
  const clean = samples.map((s) => s.trim()).filter(Boolean);
  if (clean.length < MIN_TONE_SAMPLES) return null;
  const sentences = clean.flatMap(splitSentences);
  if (!sentences.length) return null;
  const lens = sentences.map(sentenceLength);
  const counts = new Map<string, number>();
  for (const s of sentences) counts.set(endingKey(s), (counts.get(endingKey(s)) ?? 0) + 1);
  const endings = [...counts.entries()]
    .map(([key, count]) => ({ key, count, ratio: count / sentences.length }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key, 'ko'));
  return {
    sampleCount: clean.length,
    sentenceCount: sentences.length,
    meanLength: lens.reduce((a, b) => a + b, 0) / lens.length,
    medianLength: median(lens),
    endings,
  };
}

export interface ToneCheck {
  /** 샘플이 모자라 재지 않았으면 false(이때 나머지 값은 비어 있음). */
  measured: boolean;
  /** 샘플에 없는 끝맺음으로 끝난 초안 문장(1부터 센 번호) */
  unseen: { sentence: number; key: string }[];
  unseenRatio: number;
  /** 주 기준 통과 여부 */
  endingOk: boolean;
  draftMedianLength: number;
  /** 초안 중앙값 / 샘플 중앙값 */
  lengthRatio: number;
  /** 보조 기준(±25%) 통과 여부 */
  lengthOk: boolean;
  /** 다시 쓰기 사유(끝맺음 주 기준) */
  fix: string[];
  /** 기록만 하는 경고(길이 보조 기준) */
  note: string[];
}

const NOT_MEASURED: ToneCheck = {
  measured: false, unseen: [], unseenRatio: 0, endingOk: true, draftMedianLength: 0, lengthRatio: 1, lengthOk: true, fix: [], note: [],
};

/** 초안 문장들이 샘플 말투에서 얼마나 벗어났는지 판정. 샘플 3개 미만이면 측정 안 함. */
export function compareTone(samples: readonly string[], draftSentences: readonly string[]): ToneCheck {
  const profile = measureTone(samples);
  const draft = draftSentences.map((s) => s.trim()).filter(Boolean);
  if (!profile || !draft.length) return NOT_MEASURED;
  const seen = new Set(profile.endings.map((e) => e.key));
  const unseen: ToneCheck['unseen'] = [];
  draft.forEach((s, i) => {
    const key = endingKey(s);
    if (!seen.has(key)) unseen.push({ sentence: i + 1, key });
  });
  const unseenRatio = unseen.length / draft.length;
  // 부동소수점 오차를 피하려고 정수로 비교함(15% = 100분의 15)
  const endingOk = unseen.length * 100 <= Math.round(MAX_UNSEEN_ENDING_RATIO * 100) * draft.length;
  const draftMedianLength = median(draft.map(sentenceLength));
  const lengthRatio = profile.medianLength > 0 ? draftMedianLength / profile.medianLength : 1;
  const lengthOk = Math.abs(lengthRatio - 1) <= LENGTH_TOLERANCE + 1e-9;

  const top = profile.endings.slice(0, 4).map((e) => `「${e.key}」`).join(', ');
  const fix = endingOk
    ? []
    : unseen.map((u) => `문장 ${u.sentence}: 샘플에 없는 끝맺음 「${u.key}」 (샘플 끝맺음: ${top} 등)`);
  const note = lengthOk
    ? []
    : [`문장 길이 중앙값 ${Math.round(draftMedianLength)}자가 샘플 중앙값 ${Math.round(profile.medianLength)}자에서 ±${LENGTH_TOLERANCE * 100}%를 벗어남(보조 기준)`];
  return { measured: true, unseen, unseenRatio, endingOk, draftMedianLength, lengthRatio, lengthOk, fix, note };
}

/** 초안 프롬프트에 넣을 측정값 설명. 측정하지 않았으면 빈 문자열. */
export function renderToneProfile(profile: ToneProfile | null): string {
  if (!profile) return '';
  const lo = Math.round(profile.medianLength * (1 - LENGTH_TOLERANCE));
  const hi = Math.round(profile.medianLength * (1 + LENGTH_TOLERANCE));
  const ends = profile.endings.map((e) => `「${e.key}」 ${Math.round(e.ratio * 100)}%(${e.count}문장)`).join(', ');
  return [
    `샘플 ${profile.sampleCount}개(문장 ${profile.sentenceCount}개)를 코드가 잰 값이다.`,
    `- 문장 길이: 평균 ${Math.round(profile.meanLength)}자, 중앙값 ${Math.round(profile.medianLength)}자. 초안 문장 길이의 중앙값이 ${lo}~${hi}자 안에 들면 가깝다(보조 기준).`,
    `- 끝맺음 분포: ${ends}`,
    `- 초안 문장은 샘플에 나온 끝맺음으로 끝낸다. 샘플에 없는 끝맺음으로 끝나는 문장은 전체의 15% 이하여야 한다.`,
  ].join('\n');
}

// ───────── 결정한 말투와 비교하기(접수19) ─────────
// 10문제에서 정해진 것 가운데 코드로 잴 수 있는 것만 본다: 끝맺음 갈래, 잇기·나누기, 역량을 말로 밝히는지, 꾸미는 말.
// 어순(활동 먼저·배운 점 먼저)과 낱말 수준(쉬운 말·교과 용어)은 코드로 믿을 만하게 잴 수 없어 재지 않는다.

/** act: 한 일로 맺음(~을 설명함) / shown: 드러난 모습으로 맺음(~하는 모습이 돋보임) */
export type EndingClass = 'act' | 'shown';

const SHOWN_ENDING_RE =
  /(?:보임|드러남|드러냄|돋보임|나타남|엿보임|두드러짐|인상적임|뚜렷함|분명함|뛰어남|우수함|탁월함|훌륭함|갖춤|지님|역량이\s*있음|능력이\s*있음|힘이\s*있음|태도가\s*있음|강점이\s*있음|눈이\s*있음)$/;

export const endingClass = (sentence: string): EndingClass => (SHOWN_ENDING_RE.test(stripEnd(sentence)) ? 'shown' : 'act');

/** 역량·태도를 이름으로 밝힌 말(「자료 해석력」「조정 능력」). 중력·마찰력 같은 교과 용어는 세지 않게 목록으로 둠 */
const NAMED_TRAIT_RE =
  /(?:사고|탐구|해석|분석|표현|소통|이해|추론|창의|실행|설계|해결|관찰|판단|통찰|문해|집중|협업|기획|조정|활용|응용|적용)력(?=$|[\s,.을를이가으과와])|(?:능력|역량|태도|자세|자질|안목|면모|감각|책임감|끈기|성실성|주도성|창의성)(?=$|[\s,.을를이가으과와])|(?:하는|내는|보는|읽는|쓰는|잇는|찾는|푸는)\s+힘(?=$|[\s,.을를이가])/;

export const namesTrait = (sentence: string): boolean => NAMED_TRAIT_RE.test(sentence);

const MODIFIER_RE =
  /(?:^|\s)(?:차근차근|꼼꼼히|꼼꼼하게|세심하게|세밀하게|구체적으로|체계적으로|논리적으로|적극적으로|주도적으로|능동적으로|자발적으로|성실히|성실하게|열심히|끈기\s*있게|끝까지|깊이|깊이\s*있게|충실히|충실하게|알차게|또렷하게|명확하게|분명하게|정확하게|정성껏|스스로|자세히|자세하게|면밀히|면밀하게|신중하게|매우|크게|훌륭하게|능숙하게|효과적으로|창의적으로|비판적으로|조리\s*있게|짜임새\s*있게|촘촘히|촘촘하게|찬찬히|풍부하게|설득력\s*있게)(?=\s)/g;

/** 꾸미는 말(어떻게 했는지 붙이는 부사어) 수 */
export const countModifiers = (sentence: string): number => (sentence.match(MODIFIER_RE) ?? []).length;

/** 코드가 재는 말투 목표. 정하지 않은 칸은 비워 둠(비면 재지 않음) */
export interface ToneTargets {
  ending?: EndingClass;
  join?: 'joined' | 'split';
  focus?: 'act' | 'named';
  modifier?: 'plain' | 'rich';
}

/** 「나누기」를 고른 선생님의 초안에서 한 문장이 이보다 길면 둘로 나누게 함(공백 포함) */
export const SPLIT_SENTENCE_MAX_CHARS = 80;
/** 「잇기」를 고른 선생님의 초안에서 문장 길이 중앙값이 이보다 짧으면 잇게 함 */
export const JOINED_MEDIAN_MIN_CHARS = 58;

/** 초안 문장이 정한 말투에서 어긋난 곳. fix는 다시 쓸 이유, note는 기록만 */
export function compareToneTargets(targets: ToneTargets, draftSentences: readonly string[]): { fix: string[]; note: string[] } {
  const fix: string[] = [];
  const note: string[] = [];
  const ss = draftSentences.map((s) => s.trim()).filter(Boolean);
  if (!ss.length) return { fix, note };
  const at = (test: (s: string) => boolean): number[] => ss.flatMap((s, i) => (test(s) ? [i + 1] : []));

  if (targets.ending) {
    const shown = at((s) => endingClass(s) === 'shown');
    if (targets.ending === 'act') {
      // 세 문장 이상이면 한 문장은 봐줌(드러난 특성을 쓰는 자리)
      const allowed = ss.length >= 3 ? 1 : 0;
      for (const n of shown.slice(allowed)) fix.push(`문장 ${n}: 「드러남·보임」류로 맺음 — 이 선생님은 판단을 앞에 두고 한 일로 맺는 쪽을 고름. 판단은 문장 앞으로 옮기고 응답에 있는 한 일로 맺을 것`);
    } else {
      const need = Math.max(1, Math.floor(ss.length / 2));
      const act = at((s) => endingClass(s) === 'act');
      const lack = Math.max(0, need - shown.length);
      for (const n of lack ? act.slice(-lack) : []) {
        fix.push(`문장 ${n}: 한 일로만 맺음 — 이 선생님은 한 일 뒤에 판단으로 맺는 쪽을 고름. 이 문장의 판단을 끝으로 옮겨 「~하는 점이 뚜렷함」, 「~하는 탐구력을 보임」, 「~에 강점을 지님」처럼 맺을 것(「모습」에 기대지 않기)`);
      }
    }
  }
  if (targets.join === 'split') {
    for (const n of at((s) => sentenceLength(s) > SPLIT_SENTENCE_MAX_CHARS)) {
      fix.push(`문장 ${n}: ${sentenceLength(ss[n - 1]!)}자로 김 — 이 선생님은 나누어 쓰는 쪽을 고름. 이 문장은 둘로 나눌 것`);
    }
  } else if (targets.join === 'joined' && ss.length >= 2) {
    const m = median(ss.map(sentenceLength));
    if (m < JOINED_MEDIAN_MIN_CHARS) {
      const short = ss.map((s, i) => ({ n: i + 1, len: sentenceLength(s) })).sort((a, b) => a.len - b.len)[0]!;
      fix.push(`문장 ${short.n}: 문장이 짧게 끊김(중앙값 ${Math.round(m)}자) — 이 선생님은 한 문장으로 잇는 쪽을 고름. 앞뒤 문장과 이을 것`);
    }
  }
  if (targets.focus) {
    const named = at(namesTrait);
    if (targets.focus === 'act') {
      const allowed = ss.length >= 3 ? 1 : 0;
      for (const n of named.slice(allowed)) fix.push(`문장 ${n}: 역량·태도를 이름으로 밝힘 — 이 선생님은 역량을 모습으로 풀어 쓰는 쪽을 고름. 판단은 남기고 역량 이름만 어떤 모습이었는지로 바꿀 것`);
    } else if (!named.length) {
      fix.push(`문장 ${ss.length}: 역량을 이름으로 밝힌 문장이 하나도 없음 — 이 선생님은 드러난 역량을 이름으로 밝히는 쪽을 고름. 판단에 역량 이름을 넣되 응답이 뒷받침하는 만큼만 밝힐 것`);
    }
  }
  if (targets.modifier) {
    const total = ss.reduce((a, s) => a + countModifiers(s), 0);
    if (targets.modifier === 'plain' && total > 1) {
      for (const n of at((s) => countModifiers(s) > 0)) fix.push(`문장 ${n}: 꾸미는 말이 있음 — 이 선생님은 담백한 쪽을 고름. 꾸미는 말을 뺄 것`);
    } else if (targets.modifier === 'rich' && total === 0) {
      // 응답에 없는 정도를 지어내게 할 수 있어 다시 쓰게 하지 않음
      note.push('꾸미는 말이 하나도 없음(이 선생님은 꾸미는 말이 있는 쪽을 고름)');
    }
  }
  return { fix, note };
}
