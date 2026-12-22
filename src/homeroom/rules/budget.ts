import { niceBytes } from './text';

/** 학년 한도(중·고등학교 300자). 학기를 나눠 적어도 두 학기를 합쳐 셈 */
export const DEFAULT_YEAR_LIMIT_BYTES = 900;
export const DEFAULT_TARGET_CHARS = 300;
/** 이보다 적게 남으면 초안을 만들지 않음(시작값) */
export const MIN_DRAFT_BYTES = 150;

/** 이미 적은 다른 학기 글. 담임이 「없음」도 직접 고르게 하려고 빈칸(unknown)과 없음(none)을 나눔 */
export type ExistingText = { kind: 'unknown' } | { kind: 'none' } | { kind: 'text'; text: string };

export interface BudgetInput {
  existing: ExistingText;
  yearLimitBytes?: number;
  /** 목표 최대 글자(공백 포함) */
  targetChars?: number;
  /** 이번 글 앞에 붙일 학기 표시. 예: 「(2학기) 」 */
  label?: string;
}

export type Budget =
  | { ok: true; remainingBytes: number; targetMin: number; targetMax: number }
  | { ok: false; reason: 'existing-unknown' | 'too-little-left'; remainingBytes: number | null };

/** 남은 바이트 = 학년 한도 - 이미 적은 글 - 이을 때 넣는 줄바꿈 1 - 이번 글 앞의 학기 표시 */
export function yearBudget(input: BudgetInput): Budget {
  const limit = input.yearLimitBytes ?? DEFAULT_YEAR_LIMIT_BYTES;
  const target = input.targetChars ?? DEFAULT_TARGET_CHARS;
  if (!Number.isInteger(limit) || limit <= 0) throw new RangeError('학년 한도는 1 이상의 정수여야 함');
  if (!Number.isInteger(target) || target <= 0) throw new RangeError('목표 글자는 1 이상의 정수여야 함');
  const { existing } = input;
  if (existing.kind === 'unknown' || (existing.kind === 'text' && !existing.text.trim())) {
    return { ok: false, reason: 'existing-unknown', remainingBytes: null };
  }
  const used = existing.kind === 'text' ? niceBytes(existing.text) + 1 : 0;
  const remainingBytes = Math.max(0, limit - used - niceBytes(input.label ?? ''));
  if (remainingBytes < MIN_DRAFT_BYTES) return { ok: false, reason: 'too-little-left', remainingBytes };
  const targetMax = Math.min(target, Math.floor(remainingBytes / 3));
  return { ok: true, remainingBytes, targetMin: Math.floor((targetMax * 4) / 5), targetMax };
}
