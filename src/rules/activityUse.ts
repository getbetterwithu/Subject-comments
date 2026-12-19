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

/** 이 활동이 글에 쓰였는가(띄어쓰기와 조사 차이는 봐줌) */
export function activityUsed(text: string, activity: string): boolean {
  const body = text.replace(/\s+/g, '');
  const keys = activityKeys(activity);
  return keys.length > 0 && keys.every((k) => body.includes(k.replace(/\s+/g, '')));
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

/** 7-9 결정: 목표 분량을 이 배수보다 넘으면 「크게 넘음」으로 보고 다시 쓰게 함 */
export const OVERSIZE_RATIO = 1.3;

/** 분량이 목표를 크게 넘었으면 사유 한 줄, 아니면 null */
export function oversizeReason(bytes: number, targetBytes: number): string | null {
  if (!targetBytes || bytes <= targetBytes * OVERSIZE_RATIO) return null;
  return `분량이 목표(${targetBytes}바이트)를 크게 넘음(${bytes}바이트) — 목표에 맞게 줄일 것`;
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
