/**
 * 접수45: 초안에서 자주 틀리는 표기(사이시옷 등). 모델 시험에서 「대표값」이 여러 초안에 나옴(표준 「대푯값」).
 * 고치기 전 글이 사전에 없는 말(비표준 표기)인 것만 넣는다. 고쳐도 뜻이 바뀌지 않으므로 초안에서는 바로 고치고, 검사에서는 경고로 보인다.
 */

export interface SpellingRule {
  wrong: string;
  right: string;
}

/** 수학·과학 용어의 사이시옷과 흔한 비표준 표기. 앞뒤에 한글이 붙어도 그 낱말 자리만 바꿈(예: 「대표값을」 → 「대푯값을」) */
export const SPELLING_RULES: readonly SpellingRule[] = [
  { wrong: '대표값', right: '대푯값' },
  { wrong: '최대값', right: '최댓값' },
  { wrong: '최소값', right: '최솟값' },
  { wrong: '절대값', right: '절댓값' },
  { wrong: '근사값', right: '근삿값' },
  { wrong: '기대값', right: '기댓값' },
  { wrong: '극대값', right: '극댓값' },
  { wrong: '극소값', right: '극솟값' },
  { wrong: '함수값', right: '함숫값' },
  { wrong: '갯수', right: '개수' },
  { wrong: '촛점', right: '초점' },
];

export interface SpellingIssue extends SpellingRule {
  index: number;
}

/** 글에서 찾은 비표준 표기(앞에서부터) */
export function spellingIssues(text: string): SpellingIssue[] {
  const out: SpellingIssue[] = [];
  for (const r of SPELLING_RULES) {
    let i = text.indexOf(r.wrong);
    while (i >= 0) {
      out.push({ ...r, index: i });
      i = text.indexOf(r.wrong, i + r.wrong.length);
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

/** 비표준 표기를 표준 표기로 바꾼 글 */
export function fixSpelling(text: string): string {
  let t = text;
  for (const r of SPELLING_RULES) t = t.split(r.wrong).join(r.right);
  return t;
}
