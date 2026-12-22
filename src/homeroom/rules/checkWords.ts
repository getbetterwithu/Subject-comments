import type { Finding } from './types';
import { WORD_RULES, type WordRule } from './wordRules';

/**
 * input: AI에 보내기 전(학생 응답·교사 메모). 말투(B12)와 글 다듬기(W05·W12)는 보지 않음.
 * draft: 초안이 나온 뒤. 학교 활동 확인(W09)은 보내기 전에 끝난 일이라 보지 않음.
 */
export type WordStage = 'input' | 'draft';

const SKIP: Record<WordStage, readonly string[]> = {
  input: ['B12', 'W05', 'W12'],
  draft: ['W09'],
};

export interface CheckWordsOptions {
  stage: WordStage;
  /** 담임이 넣은 학교 이름·줄임말·축제 이름·별칭·강사 이름. B06으로 막음 */
  schoolWords?: readonly string[];
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function customRule(list: readonly string[] | undefined): WordRule | null {
  const xs = [...new Set((list ?? []).map((w) => w.trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!xs.length) return null;
  // 낱말 사이의 띄어쓰기 차이는 같은 말로 봄
  const source = xs.map((w) => w.split(/\s+/).map(escapeRe).join('\\s*')).join('|');
  return {
    id: 'B06',
    level: 'block',
    reason: '담임이 넣은 학교 관련 이름입니다.',
    basis: '기재요령 유의사항 3-타, 4',
    pattern: new RegExp(source, 'g'),
  };
}

/** 낱말 규칙 검사. 같은 규칙이 겹쳐 걸리면 하나로 합침. 결과는 위치 순 */
export function checkWords(text: string, opts: CheckWordsOptions): Finding[] {
  const custom = customRule(opts.schoolWords);
  const rules = WORD_RULES.filter((r) => !SKIP[opts.stage].includes(r.id));
  const raw: Finding[] = [];
  for (const r of custom ? [...rules, custom] : rules) {
    for (const m of text.matchAll(r.pattern)) {
      raw.push({ rule: r.id, level: r.level, reason: r.reason, basis: r.basis, text: m[0], start: m.index, end: m.index + m[0].length });
    }
  }
  raw.sort((a, b) => a.start - b.start || b.end - a.end || a.rule.localeCompare(b.rule));
  const out: Finding[] = [];
  for (const f of raw) {
    const prev = out.findLast((x) => x.rule === f.rule);
    if (prev && f.start < prev.end) {
      prev.end = Math.max(prev.end, f.end);
      prev.text = text.slice(prev.start, prev.end);
    } else out.push({ ...f });
  }
  return out;
}
