import type { ClassFinding } from './classCheck';
import type { Finding } from './types';

export interface ExportCandidate {
  id: string;
  /** 지금 글 */
  text: string;
  /** 담임이 「읽고 확인함」을 누른 때의 글. 그 뒤 글이 바뀌면 확인이 풀림 */
  confirmedText: string | null;
  /** 지금 글로 다시 검사한 결과 */
  findings: readonly Finding[];
  /** 「잘못 걸림」을 누른 것(dismissKey). 한 건씩만 받음 */
  dismissed?: readonly string[];
}

export interface ExportDecision {
  id: string;
  ok: boolean;
  reasons: ('not-confirmed' | 'blocked' | 'same-sentence')[];
}

/** 글이 바뀌면 열쇠도 달라져 「잘못 걸림」이 저절로 풀림 */
export const dismissKey = (f: Finding, text: string): string => JSON.stringify([f.rule, f.sentence ?? null, f.start, f.end, f.text, text]);

/** 가족 직업, 학교폭력, 병, 가정 사정, 상담은 글을 고쳐야만 풀림 */
const NEVER_DISMISS = new Set(['B05', 'B07', 'B08', 'B09', 'B10']);

/** 나머지 낱말 규칙만 뜻이 다른 때가 있어 「잘못 걸림」을 받음. 분량·근거·이름 같은 판정은 고쳐야 풀림 */
export const canDismiss = (f: Finding): boolean => /^B\d\d$/.test(f.rule) && !NEVER_DISMISS.has(f.rule);

/** 「잘못 걸림」을 누르지 않아 아직 막는 것 */
export const blockersOf = (c: Pick<ExportCandidate, 'text' | 'findings' | 'dismissed'>): Finding[] => {
  const dismissed = new Set(c.dismissed ?? []);
  return c.findings.filter((f) => f.level === 'block' && !(canDismiss(f) && dismissed.has(dismissKey(f, c.text))));
};

/** C07과 내보내기 직전 판정. 학생마다 따로 정함 */
export function decideExport(candidates: readonly ExportCandidate[], classFindings: readonly ClassFinding[]): ExportDecision[] {
  const same = new Set(classFindings.filter((f) => f.level === 'block').flatMap((f) => f.ids));
  return candidates.map((c) => {
    const reasons: ExportDecision['reasons'] = [];
    if (!c.text.trim() || c.confirmedText !== c.text) reasons.push('not-confirmed');
    if (blockersOf(c).length) reasons.push('blocked');
    if (same.has(c.id)) reasons.push('same-sentence');
    return { id: c.id, ok: !reasons.length, reasons };
  });
}
