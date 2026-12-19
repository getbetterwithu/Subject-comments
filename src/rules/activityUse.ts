// 체크된 수업 활동이 초안 문장에 쓰였는지(접수 7-5). 초안 작업의 다시 쓰기 사유와 작업 표의 자동 수정 순환이 함께 씀.

/** 활동 이름에서 문장에 꼭 나와야 할 말(앞 낱말, 「~하기」로 끝나면 그 동사 줄기도) */
function activityKeys(activity: string): string[] {
  const words = activity.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const stem = (w: string): string => w.replace(/하기$/, '').replace(/기$/, '').replace(/(?:에게|께|한테)$/, '');
  const keys = [stem(words[0]!)];
  const last = words[words.length - 1]!;
  if (words.length > 1 && /기$/.test(last)) keys.push(stem(last));
  return keys.filter((k) => k.length > 0);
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
  const sentences = text.split(/(?<=[.?!])\s+/).map((x) => x.replace(/\s+/g, ''));
  return sentences.some((s) => {
    let from = 0;
    for (let i = 0; i < keys.length; i++) {
      // 동사 줄기는 명사형 끝맺음도 봄(「만들」 → 「만듦」, 「하」 → 「함」)
      const hits = [keys[i]!, nominal(keys[i]!)].map((k) => ({ k, at: s.indexOf(k, from) })).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at);
      const hit = hits[0];
      if (!hit || (i > 0 && hit.at - from > KEY_GAP)) return false;
      from = hit.at + hit.k.length;
    }
    return true;
  });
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

/** 한 초안에 담을 활동 수(소유자 기본값: 응답과 이어지는 1~2개) */
export const MAX_ACTIVITIES_PER_DRAFT = 2;

/** 체크된 활동이 있는데 하나도 쓰이지 않았으면 그 사유 한 줄. 쓰였거나 체크된 활동이 없으면 null */
export function activityMissingReason(text: string, activities: readonly string[]): string | null {
  const acts = activities.map((a) => a.trim()).filter(Boolean);
  if (!acts.length || !text.trim()) return null;
  if (usedActivities(text, acts).length) return null;
  return `참여한 활동(${acts.join(', ')})이 문장에 하나도 쓰이지 않음`;
}

/** 4회차 소유자 결정: 목표 분량 대비 ±10%를 벗어나면 다시 씀(목표 750이면 675~825) */
export const SIZE_TOLERANCE = 0.1;

/** 목표 분량의 허용 범위(바이트, 하한은 올림·상한은 내림) */
export function sizeRange(targetBytes: number): { min: number; max: number } {
  return { min: Math.ceil(targetBytes * (1 - SIZE_TOLERANCE)), max: Math.floor(targetBytes * (1 + SIZE_TOLERANCE)) };
}

/** 분량이 허용 범위를 벗어났으면 사유 한 줄, 아니면 null */
export function sizeReason(bytes: number, targetBytes: number): string | null {
  if (!targetBytes) return null;
  const { min, max } = sizeRange(targetBytes);
  if (bytes > max) return `분량 초과(${bytes}바이트, 목표 ${targetBytes}·허용 ${min}~${max}) — 응답 내용은 그대로 두고 겹치는 말을 줄일 것`;
  if (bytes < min) return `분량 부족(${bytes}바이트, 목표 ${targetBytes}·허용 ${min}~${max}) — 응답에 있는 내용으로만 늘리고, 응답이 모자라면 지어내지 말 것`;
  return null;
}

/**
 * 분량을 다시 쓰게 할 것인가: 넘칠 때는 늘 그렇고, 모자랄 때는 학생 응답 전체(바이트)가 목표 이상일 때만.
 * 응답이 목표보다 적으면 늘릴 재료가 없으므로 지어내지 않게 다시 쓰지 않고 선생님 확인(분량)으로만 남김
 */
export function sizeFixable(bytes: number, targetBytes: number, materialBytes: number): boolean {
  if (!sizeReason(bytes, targetBytes)) return false;
  return bytes > sizeRange(targetBytes).max || materialBytes >= targetBytes;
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
}

export function planMeans(checked: readonly string[], row: number, top: boolean): MeansPlan {
  const first = RANK1.filter((a) => has(checked, a));
  // 학생마다 섞이게: 줄 번호가 홀수면 뒤의 것을 먼저 고려
  if (first.length === 2 && row % 2 === 1) first.reverse();
  return { first, second: RANK2.filter((a) => has(checked, a)), third: top ? RANK3.filter((a) => has(checked, a)) : [], top };
}

/** 수단 순위 위반(block: 다시 씀)과 경고(warn: 기록·선생님 확인) */
export function meansProblems(text: string, checked: readonly string[], top: boolean): { block: string[]; warn: string[] } {
  const block: string[] = [];
  const warn: string[] = [];
  const used = usedActivities(text, checked);
  const u1 = RANK1.filter((a) => used.includes(a));
  const u2 = RANK2.filter((a) => used.includes(a));
  const u3 = RANK3.filter((a) => used.includes(a));
  if (u1.length > 1) block.push(`1순위 수단 중복(${u1.join(', ')}) — 보고서 제출과 발표 중 하나만 쓸 것`);
  if (u2.length > 1) block.push(`2순위 수단 중복(${u2.join(', ')}) — 교사에게 설명하기와 친구에게 설명하기 중 하나만 쓸 것`);
  if (u3.length && !top) block.push(`3순위 수단(${u3.join(', ')})은 응답이 아주 알찬 학생에게만 — 이 학생은 빼고 쓸 것`);
  if (!u1.length && RANK1.some((a) => has(checked, a))) warn.push('1순위 수단(보고서 제출·발표) 누락');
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
  if (plan.first.length) lines.push(`- 1순위(정확히 하나): ${plan.first.join(', ')}${plan.first.length > 1 ? ` 중 하나. 내용에 맞으면 「${plan.first[0]}」를 먼저 고려` : ''}`);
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
