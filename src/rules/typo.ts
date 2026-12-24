/**
 * 학생 응답의 확실한 오타·맞춤법 전처리 및 한 초안 안 용어 표기 통일 검사(4-38).
 * 확실하지 않거나 문맥에 따라 뜻이 달라지는 말(예: 단독 「살림」)은 고치지 않는다.
 */
import { blankQuotes, findSpacingInconsistencies, STANDARD_COMPOUND_SPACING } from './overlap';

export interface TypoFix {
  from: string;
  to: string;
  questionNo: number;
}

interface TypoRule {
  /** 확실한 오타 패턴(전역) */
  re: RegExp;
  /** 치환 결과 */
  to: string;
}

/**
 * 100% 확실한 오타·맞춤법 사전(문맥 한정 복합어 우선). 남긴 항목은 모두 고치기 전 글이 사전에 없는 말(비단어)이거나
 * 그 조합으로는 뜻이 성립하지 않는 경우만이다(효관·온난와·다양선·광합선·탄쇼·평현·변와·라리냐·할께·안됀·몇일은 비단어).
 * 실재 단어가 되는 항목(유동·화원·반음·전한·연로·위가·금새·않되, 「살림」+파괴/보호/자원)은 맞는 글을 망칠 수 있어 넣지 않는다.
 * 단독으로 쓰면 뜻이 달라질 수 있는 말(예: 「살림」)은 반드시 뒷말과 묶어서만 고친다.
 */
export const RESPONSE_TYPO_RULES: readonly TypoRule[] = [
  // 산림 관련(단독 「살림」은 생활/가사 뜻이므로 건드리지 않음)
  // 비단어 조합: 「살림」+「벌채」(살림을 벌채할 수 없음) → 산림
  { re: /살림\s*벌채/g, to: '산림 벌채' },
  { re: /살림\s*훼손/g, to: '산림 훼손' },
  { re: /살림\s*생태/g, to: '산림 생태' },
  { re: /살림\s*화재/g, to: '산림 화재' },
  // 교과 핵심 용어 확실한 오타
  // 비단어: 「엘리뇨」는 사전에 없는 표기(표준 엘니뇨)
  { re: /엘리뇨/g, to: '엘니뇨' },
  { re: /라리냐/g, to: '라니냐' },
  { re: /온실\s*효관/g, to: '온실 효과' },
  { re: /지구\s*온난와/g, to: '지구 온난화' },
  { re: /생물\s*다양선/g, to: '생물 다양성' },
  { re: /광합선/g, to: '광합성' },
  { re: /이산화\s*탄쇼/g, to: '이산화 탄소' },
  { re: /복사\s*평현/g, to: '복사 평형' },
  { re: /생태계\s*평현/g, to: '생태계 평형' },
  { re: /기후\s*변와/g, to: '기후 변화' },
  // 일반 한글 확실한 오타
  // 비단어: 「역활」은 사전에 없음(역할)
  { re: /(?<![가-힣])역활/g, to: '역할' },
  { re: /(?<![가-힣])몇일(?=$|[^가-힣]|간|동안|째|뒤|후|전|만에)/g, to: '며칠' },
  { re: /(?<![가-힣])할께(?=$|[^가-힣]|요)/g, to: '할게' },
  { re: /(?<![가-힣])안됀(?=[다다고며]|$)/g, to: '안 된' },
];

/** 한 문항 응답에서 확실한 오타만 고치고, 바꾼 목록을 함께 돌려준다. */
export function fixTextTypos(text: string, questionNo: number): { text: string; fixes: TypoFix[] } {
  let out = text;
  const fixes: TypoFix[] = [];
  for (const rule of RESPONSE_TYPO_RULES) {
    rule.re.lastIndex = 0;
    out = out.replace(rule.re, (matched) => {
      if (matched === rule.to) return matched;
      fixes.push({ from: matched, to: rule.to, questionNo });
      return rule.to;
    });
  }
  return { text: out, fixes };
}

/** 학생 한 명의 문항별 응답에서 확실한 오타를 교정한다(원본 객체는 바꾸지 않음). */
export function fixResponseTypos(answers: Record<number, string>): { answers: Record<number, string>; fixes: TypoFix[] } {
  const next: Record<number, string> = {};
  const fixes: TypoFix[] = [];
  for (const [k, v] of Object.entries(answers)) {
    const no = Number(k);
    const res = fixTextTypos(v, no);
    next[no] = res.text;
    fixes.push(...res.fixes);
  }
  return { answers: next, fixes };
}

/** 한 초안 안에서 섞어 쓰면 안 되는 같은 뜻 이표기 쌍 */
export const VARIANT_TERM_PAIRS: readonly (readonly [string, string])[] = [
  ['산림', '삼림'],
];

export interface TermInconsistency {
  terms: string[];
  reason: string;
}

/**
 * 한 학생·한 초안 안에서 같은 용어의 표기가 섞여 있는지 검사(4-38).
 * 1) 이표기 쌍(예: 산림 / 삼림) 공존
 * 2) 같은 4자 이상 복합어의 띄어쓰기 혼용(예: 온실효과 / 온실 효과)
 */
export function findIntraDraftTermInconsistencies(raw: string): TermInconsistency[] {
  const out: TermInconsistency[] = [];
  // 48-11: 따옴표 안(띄어쓰기·표기 예로 든 말)은 보지 않음
  const text = blankQuotes(raw);
  for (const [a, b] of VARIANT_TERM_PAIRS) {
    const reA = new RegExp(`(?<![가-힣])${a}`);
    const reB = new RegExp(`(?<![가-힣])${b}`);
    if (reA.test(text) && reB.test(text)) {
      out.push({
        terms: [a, b],
        reason: `한 초안 안에 같은 용어 표기(${a} / ${b})가 섞여 있어 통일이 필요함.`,
      });
    }
  }
  // 표준 복합어 사전: 조사가 달라도(온실효과를 / 온실 효과의) 붙여쓰기·띄어쓰기 혼용을 잡음
  const seenCompact = new Set<string>();
  for (const [compact, canonical] of Object.entries(STANDARD_COMPOUND_SPACING)) {
    if ([...compact].length < 4) continue;
    const re = new RegExp([...compact].join('[ \t]*'), 'g');
    const forms = new Set<string>();
    for (const m of text.matchAll(re)) forms.add(m[0].replace(/[ 	]+/g, ' '));
    if (forms.size >= 2) {
      seenCompact.add(compact);
      out.push({
        terms: [...forms],
        reason: `한 초안 안에 같은 용어 띄어쓰기(${[...forms].join(' / ')})가 섞여 있음 (표준: ${canonical}).`,
      });
    }
  }
  const spacing = findSpacingInconsistencies([{ id: 'single', text }]).filter((sp) => !seenCompact.has(sp.compact));
  for (const sp of spacing) {
    const forms = sp.forms.map((f) => f.form);
    const suggestion = sp.mode === 'standard' ? ` (표준: ${sp.canonical})` : '';
    out.push({
      terms: forms,
      reason: `한 초안 안에 같은 용어 띄어쓰기(${forms.join(' / ')})가 섞여 있음${suggestion}.`,
    });
  }
  return out;
}
