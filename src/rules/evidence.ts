// 근거 인용 검사(A7): 초안 문장마다 AI가 댄 근거 구절(evidence)이 학생 응답 원문에 정말 있는지 보고,
// 응답에 없는 정도어(크게·깊이·충분히 …)가 문장에 들어갔는지 본다. 순수 함수만 있다.
//
// 맥락 조건(절대 규칙 아님)
// - evidence는 그 문장의 questionNos 응답 원문 중 하나에 글자 그대로 있어야 한다. 공백 정리(여러 칸 → 한 칸, 앞뒤 공백)만 허용한다.
// - 정도어는 금지어가 아니다. 근거 응답에 같은 정도의 표현이 없을 때만 걸린다.
// - 걸린 문장은 사유를 붙여 다시 쓰게 하고(level 'fix'), 다시 써도 남으면 경고로 담는다(호출하는 쪽의 몫).
// - evidence가 없는 예전 데이터는 읽어도 깨지지 않는다(필드는 선택). 다만 새로 만든 초안이면 비어 있음을 알린다.

export interface EvidenceSentence {
  text: string;
  questionNos: number[];
  /** 응답 구절 원문 인용. 예전 데이터에는 없음. */
  evidence?: string;
}

export interface EvidenceAnswer {
  no: number;
  text: string;
}

export type EvidenceKind = 'evidence-missing' | 'evidence-mismatch' | 'degree-word' | 'thin-evidence';

export interface EvidenceFinding {
  /** 1부터 센 문장 번호 */
  sentence: number;
  kind: EvidenceKind;
  /** fix: 다시 쓰게 함 / note: 기록만 */
  level: 'fix' | 'note';
  message: string;
}

/** 인용 앞뒤의 따옴표·괄호는 인용 부호이므로 벗김. */
const PAIRS: readonly [string, string][] = [['「', '」'], ['『', '』'], ['"', '"'], ["'", "'"], ['‘', '’'], ['“', '”'], ['(', ')'], ['[', ']']];

/** 앞뒤가 짝이 맞는 인용 부호만 벗김(「전류(I)」의 끝 괄호처럼 한쪽만 있는 것은 두기). */
function unwrap(s: string): string {
  let t = s;
  for (let changed = true; changed && t.length >= 2;) {
    changed = false;
    for (const [o, c] of PAIRS) {
      if (t.startsWith(o) && t.endsWith(c) && t.length >= o.length + c.length) {
        t = t.slice(o.length, t.length - c.length).trim();
        changed = true;
      }
    }
  }
  return t;
}

/** 공백 정리: 여러 공백 → 한 칸, 앞뒤 공백·인용 부호 제거. */
export function normalizeQuote(s: string): string {
  return unwrap(s.replace(/\s+/g, ' ').trim());
}

const flat = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** evidence가 이 응답들 중 하나에 글자 그대로(공백 정리만) 들어 있는가. */
export function quoteInAnswers(evidence: string, answers: readonly EvidenceAnswer[]): boolean {
  const q = normalizeQuote(evidence);
  if (!q) return false;
  // 짧은 인용은 어느 응답에나 들어갈 수 있어 근거로 보지 않음. 단 응답 전체가 짧아(예: 「산화」) 응답 전체를 그대로 옮긴 경우는 허용
  if (Array.from(q).length < MIN_QUOTE_CHARS) return answers.some((a) => normalizeQuote(a.text) === q);
  return answers.some((a) => flat(a.text).includes(q));
}

/** 이보다 짧은 인용은 어느 응답에나 들어갈 수 있어 근거로 보지 않음. */
export const MIN_QUOTE_CHARS = 3;

const answersOf = (s: EvidenceSentence, answers: readonly EvidenceAnswer[]): EvidenceAnswer[] =>
  answers.filter((a) => s.questionNos.includes(a.no));

/** 인용이 응답 전체를 거의 통째로 옮긴 길이면 근거를 가려내는 일을 하지 않은 것(경고만). */
export const MAX_QUOTE_CHARS = 60;

export function checkEvidence(sentences: readonly EvidenceSentence[], answers: readonly EvidenceAnswer[]): EvidenceFinding[] {
  const out: EvidenceFinding[] = [];
  sentences.forEach((s, i) => {
    const n = i + 1;
    const ev = (s.evidence ?? '').trim();
    if (!ev) {
      out.push({ sentence: n, kind: 'evidence-missing', level: 'fix', message: `문장 ${n}: 근거 인용 없음 — evidence에 이 문장의 근거가 된 응답 구절을 원문 그대로 적을 것` });
      return;
    }
    const mine = answersOf(s, answers);
    if (!quoteInAnswers(ev, mine)) {
      const nos = s.questionNos.length ? `문항 ${s.questionNos.join(', ')}` : '근거 문항';
      out.push({ sentence: n, kind: 'evidence-mismatch', level: 'fix', message: `문장 ${n}: 근거 인용이 ${nos} 응답 원문에 없음(「${ev.slice(0, 30)}」) — 응답에 있는 구절만 인용하고, 없으면 이 문장의 내용을 응답에 있는 만큼으로 고칠 것` });
      return;
    }
    if (Array.from(normalizeQuote(ev)).length > MAX_QUOTE_CHARS) {
      out.push({ sentence: n, kind: 'thin-evidence', level: 'note', message: `문장 ${n}: 근거 인용이 ${MAX_QUOTE_CHARS}자를 넘음(20자 안팎으로 핵심 구절만 따올 것)` });
    }
  });
  return out;
}

/** 정도어: 문장에서 찾는 모양, 응답에서 같은 정도로 보는 모양. */
export const DEGREE_WORDS: readonly { label: string; inText: RegExp; inAnswer: RegExp }[] = [
  { label: '크게', inText: /크게|대폭|크나큰/, inAnswer: /크게|큰|많이|훨씬|대폭|엄청/ },
  { label: '깊이', inText: /깊이|깊게|깊은/, inAnswer: /깊/ },
  { label: '충분히', inText: /충분히|충분한/, inAnswer: /충분|넉넉|완전히|제대로/ },
  { label: '능숙하게', inText: /능숙|능란|숙련/, inAnswer: /능숙|숙련|익숙|자유자재|잘\s?(다루|활용|사용|했)/ },
  { label: '적극적으로', inText: /적극|능동적|주도적/, inAnswer: /적극|열심|능동|주도|먼저\s?(나서|손|말|발표)|자진|스스로/ },
  { label: '탁월', inText: /탁월|뛰어(남|난|나게)|우수|훌륭|월등|출중/, inAnswer: /탁월|뛰어|우수|훌륭|월등|최고|가장 잘/ },
  { label: '매우', inText: /매우|아주|굉장히|상당히|무척|몹시/, inAnswer: /매우|아주|굉장히|상당히|무척|몹시|엄청|너무|진짜|정말/ },
  { label: '철저히', inText: /완벽|철저|빈틈없/, inAnswer: /완벽|철저|빈틈|꼼꼼/ },
  { label: '꾸준히', inText: /꾸준|성실히|성실하게|끊임없이/, inAnswer: /꾸준|성실|열심|계속|매일|날마다|매주|매번|일주일|하루|번씩|끊임없/ },
  { label: '폭넓게', inText: /폭넓|광범위/, inAnswer: /폭넓|넓|다양|여러/ },
];

/**
 * 문장에 쓴 정도어 중 근거 응답에 같은 정도 표현이 없는 것만 알림. 정도어 자체는 막지 않음.
 * 48-11: 선생님이 정한 활동 이름 안의 말(「아주 작은 세계 탐구」의 「아주」)은 정도어로 보지 않음
 */
export function checkDegreeWords(sentences: readonly EvidenceSentence[], answers: readonly EvidenceAnswer[], activities: readonly string[] = []): EvidenceFinding[] {
  const out: EvidenceFinding[] = [];
  sentences.forEach((s, i) => {
    const n = i + 1;
    const mine = answersOf(s, answers).map((a) => a.text).join(' ');
    const text = blankActivityNames(s.text, activities);
    for (const d of DEGREE_WORDS) {
      const hit = text.match(d.inText);
      if (hit && !d.inAnswer.test(mine)) {
        out.push({ sentence: n, kind: 'degree-word', level: 'fix', message: `문장 ${n}: 정도어 「${hit[0]}」 — 근거 응답에 같은 정도의 표현이 없음. 응답이 말한 크기만큼으로 고칠 것` });
      }
    }
  });
  return out;
}

/** 짧은 응답에 비해 문장이 긴 경우를 알림(부풀림 의심, 기록만). */
export function checkLengthAgainstAnswers(sentences: readonly EvidenceSentence[], answers: readonly EvidenceAnswer[]): EvidenceFinding[] {
  const out: EvidenceFinding[] = [];
  sentences.forEach((s, i) => {
    const mine = answersOf(s, answers);
    const src = mine.reduce((sum, a) => sum + Array.from(flat(a.text)).length, 0);
    const len = Array.from(flat(s.text)).length;
    if (mine.length && len >= 30 && len > src * 4) {
      out.push({ sentence: i + 1, kind: 'thin-evidence', level: 'note', message: `문장 ${i + 1}: 근거 응답(${src}자)에 비해 문장(${len}자)이 훨씬 김 — 응답보다 부풀렸는지 확인` });
    }
  });
  return out;
}

/** 근거 인용·정도어·길이 비교를 한 번에. activities: 선생님이 정한 활동 이름(정도어 검사에서 뺌) */
export function evidenceFindings(sentences: readonly EvidenceSentence[], answers: readonly EvidenceAnswer[], activities: readonly string[] = []): EvidenceFinding[] {
  return [...checkEvidence(sentences, answers), ...checkDegreeWords(sentences, answers, activities), ...checkLengthAgainstAnswers(sentences, answers)];
}

/** 48-11: 글에서 활동 이름(띄어쓰기 차이는 봐줌)을 같은 길이의 빈칸으로 바꿈 */
export function blankActivityNames(text: string, activities: readonly string[]): string {
  let out = text;
  for (const a of [...activities].map((x) => x.trim()).filter((x) => x.length >= 2).sort((x, y) => y.length - x.length)) {
    const re = new RegExp([...a.replace(/\s+/g, '')].map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*'), 'g');
    out = out.replace(re, (m) => ' '.repeat(m.length));
  }
  return out;
}
