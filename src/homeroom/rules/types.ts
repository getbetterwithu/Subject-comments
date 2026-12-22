/** 막음(block): 고치기 전에는 다음 단계로 못 감. 주의(warn): 표시만 함. */
export type Level = 'block' | 'warn';

export interface Finding {
  /** 규칙 번호(B01, W03, C02 …) */
  rule: string;
  level: Level;
  /** 담임에게 보일 이유 한 줄 */
  reason: string;
  /** 근거. 「운영 규칙」은 기재요령에 바로 금지한 문장이 없어 이 도구가 정한 것 */
  basis: string;
  /** 걸린 말. 개인정보일 수 있으므로 기록 파일이나 오류 보고에 남기지 않음 */
  text: string;
  /** 검사한 글 안의 위치(UTF-16, 끝 미포함). 글 전체에 대한 판정이면 0과 글 길이 */
  start: number;
  end: number;
  /** 초안 문장 번호(0부터). 문장과 이어지지 않으면 없음 */
  sentence?: number;
}

/** 기록에 남겨도 되는 모양: 규칙 번호와 건수만 */
export function countByRule(findings: readonly Finding[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of findings) out[f.rule] = (out[f.rule] ?? 0) + 1;
  return out;
}

export const hasBlock = (findings: readonly Finding[]): boolean => findings.some((f) => f.level === 'block');
