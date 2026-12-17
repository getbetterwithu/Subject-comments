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
  return text
    .split(/\r?\n+|(?<=[.!?。])\s+/)
    .map((s) => s.trim())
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
  // 부동소수점 오차를 피하려고 정수로 견줌(15% = 100분의 15)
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
