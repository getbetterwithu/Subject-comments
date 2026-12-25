import { maskNames, nameStem, type NameDecision, type Student } from '../privacy/maskNames';
import { isUsualName } from '../privacy/nameLike';
import { isItemId, isMemoId } from '../privacy/prepare';
import { checkWords } from './checkWords';
import { isCompetency } from './competencies';
import { charCount, flat, niceBytes, splitSentences, words } from './text';
import type { Finding } from './types';
import { WORD_RULES } from './wordRules';

export type DraftRole = 'strength1' | 'strength2' | 'change' | 'potential';

export interface DraftSentence {
  role: DraftRole;
  text: string;
  sources: string[];
  evidence: { source: string; quote: string }[];
}

/** 초안 AI가 돌려주는 모양 */
export interface Draft {
  status: 'ok' | 'insufficient' | 'blocked';
  competencies: string[];
  sentences: DraftSentence[];
  missing: string[];
  conflicts: { memo: string; item: string; dropped: string }[];
  blocked: { source: string; reason: string }[];
  notes: string[];
}

export interface DraftContext {
  /** AI에 실제로 보낸 글(이름을 지운 뒤). prepareForAi의 send.sources */
  sources: readonly { id: string; text: string }[];
  /** 이번 글에 쓸 수 있는 바이트와 목표 최대 글자. yearBudget의 결과 */
  remainingBytes: number;
  targetMax: number;
  roster: readonly Student[];
  selfId: string;
  schoolWords?: readonly string[];
  nameDecisions?: readonly NameDecision[];
  /** 판정표처럼 이름이 없다고 확인된 글. 여기 있는 말은 이름으로 보지 않음 */
  vocabulary?: string;
}

const ROLE_WORDS = /strength\s?\d?|change|potential|insufficient|blocked|missing|status|notes|conflicts|evidence|sources|(?<![A-Za-z])[qM]\d+/gi;

export const draftText = (draft: Pick<Draft, 'sentences'>): string => draft.sentences.map((s) => s.text.trim()).join(' ');

/** 「하고 싶은 자리가 겹쳐」의 「싶은」은 무엇을 꾸미는 말이라 목표가 아님 */
const GOAL = new RegExp(`(?:${WORD_RULES.find((r) => r.id === 'W13')!.pattern.source})(?<!싶은(?=\\s*(?:자리|역할|것|일|말|책|활동|주제|방법|의견|사람|친구)))`);
const GOAL_ENDING = new RegExp(`(?:${GOAL.source})(?:\\s*함)?[^가-힣A-Za-z0-9]*$`);

// C04: 앞과 뒤가 함께 있으면 나아진 변화로 봄
const BEFORE = /처음|전에는|이전|예전|원래|학기\s*초|1학기/;
const AFTER = /이후|2학기|점점|점차|차츰|이제|나중|그\s*뒤|\d+월부터|바꿈|바꾸|바뀌|고침|고치|나아|줄었|줄어|늘었|하게\s*됨/;
/** 달라진 일이 있어도 학생에게 불리하게 읽히는 말: 다툼, 감정을 낮추는 말, 금액 */
const HARSH = /짜증|(?<![가-힣])화(?:를|가)?\s*(?:내|냈|냄|났|나서)|다투(?!지\s*않)|다퉜|다툼|싸우(?!지\s*않)|싸웠|싸움|\d[\d,]*\s*원(?![가-힣])|(?<![가-힣])(?:천|만)\s*원(?![가-힣])/g;
/** 단점 문장에 붙은 횟수 */
const OFTEN = /(?<![가-힣])(?:자주|매번|번번이|툭하면|여러\s*번|몇\s*번)|\d+\s*번(?!째)/g;
/** W03에 나중에 보탠 말(지각·까먹음·깜빡함·잊어버림). 「친구가 깜빡한 준비물」처럼 학생 단점이 아닐 때가 많아 확인(warn)으로만 알리고 C04로 막지 않음 */
const SOFT_FLAW = /지각|까먹|깜빡|잊어버/;
const HARSH_REASON = '학생에게 불리하게 읽힐 수 있는 말입니다. 횟수·금액·다툼·감정을 낮추는 말은 빼고, 달라진 뒤의 행동을 남겨 주세요.';

/** 답의 모든 문장이 단점으로 끝나고 달라진 일이 없는지(「칠판 지우기 가끔 까먹음」). 이런 답만으로는 초안 문장을 쓰기 어려움 */
export function flawOnly(text: string): boolean {
  const t = flat(text);
  if (BEFORE.test(t) && AFTER.test(t)) return false;
  const parts = splitSentences(t);
  return parts.length > 0 && parts.every((part) => {
    const end = part.replace(/[^가-힣A-Za-z0-9]+$/, '');
    return checkWords(end, { stage: 'input' }).some((f) => f.rule === 'W03' && end.length - f.end <= 2);
  });
}

/** 결과를 말하는 끝(「먹게 됨」 「친해짐」). 앞 말뿌리가 근거에 없으면 보태 쓴 결과일 수 있음 */
const RESULT = /(?<![가-힣])([가-힣]{1,6}?)(?:하게\s*됨|게\s*됨|게\s*되었음|해짐|아짐|어짐|여짐|워짐)(?![가-힣])/g;
function resultsNotIn(text: string, source: string): string[] {
  const src = source.replace(/\s+/g, '');
  return [...text.matchAll(RESULT)].filter((m) => !src.includes(m[1]!)).map((m) => m[0]);
}

/** 반 전체 답에 흔히 나오는 말. 다른 칸에도 있다는 것만으로 섞였다고 보지 않음 */
const CLASS_COMMON = /^(?:학급|학교|교실|친구|선생|수업|시간|우리|같이|함께|서로|먼저|다시|다른|모든|모두|매일|아침|점심|찾아|찾고|챙기|챙겨|챙김|도와|도움|준비|정리|활동|모둠|맡은|맡아|맡고|역할|자기|자신|열심|끝까|두고|빠뜨|잊지|잊어|그대)/;

/** 짧은 글 주의(W10) 문구. 서버가 검사로 뺀 답이 있으면 문구를 바꿈 */
export const W10_SHORT = '쓸 장면이 적어 글이 짧습니다. 기억나는 장면을 메모로 보태면 더 씁니다. 짧은 글도 내보낼 수 있습니다.';
const W10_SPREAD = '역량이 한 가지에 몰렸거나 네 가지 이상으로 흩어졌습니다. 글을 읽고 그대로 둘지 정해 주세요.';

const SYMBOL = /[←-⇿①-⓿■-➿⬀-⯿㈀-㋿※•‣⁃♩-♯]|\p{Extended_Pictographic}/gu;
const NUMBERING = /^[ \t]*(?:\(?\d{1,2}[.)](?!\d)|[가-하][.)]|\([가-하]\)|[ㄱ-ㅎ][.)]|[ⅠⅡⅢⅣⅤ]+[.)]|[-*+]\s)/gm;

const CERTAIN_ABILITY = /힘이\s*있음|수\s*있음|능력|역량|자질|잠재력/;
/** 아직 일어나지 않은 결과. 근거에 있을 수 없으므로 어느 자리에서든 막음 */
const FORECAST = /[가-힣]\s*것(?:임|으로\s*(?:보임|기대|예상|생각|전망))|도움이\s*(?:될|되리)|기대(?:됨|를\s*모음)|예상됨|전망됨|(?:이어\s*(?:간|가)|계속\s*한|계속\s*하|노력\s*한|이어진|이어지)(?:다면|면)(?![가-힣])/;
/** 「볼 것임」의 「볼」처럼 앞일을 말하는 받침 ㄹ. 「만든 것임」은 지난 일이므로 뺌 */
function isForecast(text: string): boolean {
  const re = new RegExp(FORECAST.source, 'g');
  return [...text.matchAll(re)].some((m) => !/^[가-힣]\s*것/.test(m[0]) || (m[0].charCodeAt(0) - 0xac00) % 28 === 8);
}

/** 「조별 과제」처럼 한 일이 적혀 있지 않은 답. 풀이말이 하나도 없는 짧은 이름씨 묶음만 봄 */
export function isBareAnswer(text: string): boolean {
  const t = flat(text).replace(/[.?!]+$/, '');
  return !!t && words(t).length <= 3 && !splitSentences(t).some(endsWithNominal) && !/[다요]$|(?:해결|참여|활동)$/.test(t);
}

/** 받침을 뗀 글. 「지우는」과 「지움」을 같은 말로 보려는 것 */
const open = (text: string): string =>
  Array.from(text.replace(/\s+/g, ''))
    .map((c) => {
      const code = c.charCodeAt(0) - 0xac00;
      return code >= 0 && code <= 11171 ? String.fromCharCode(0xac00 + code - (code % 28)) : c;
    })
    .join('');

/** 받은 JSON이 약속한 모양인지. 비어 있으면 Draft로 써도 됨. checkDraft보다 먼저 볼 것 */
export function draftShapeErrors(value: unknown): string[] {
  const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (!obj(value)) return ['JSON 객체가 아님'];
  const out: string[] = [];
  const isText = (v: unknown): boolean => typeof v === 'string';
  const list = (at: string, v: unknown, ok: (x: unknown) => boolean): void => {
    if (!Array.isArray(v)) out.push(`${at}: 배열이 아님`);
    else if (!v.every(ok)) out.push(`${at}: 항목 모양이 다름`);
  };
  const withTexts = (...keys: string[]) => (v: unknown): boolean => obj(v) && keys.every((k) => isText(v[k]));
  if (!['ok', 'insufficient', 'blocked'].includes(value.status as string)) out.push('status: 정해진 값이 아님');
  for (const k of ['competencies', 'missing', 'notes']) list(k, value[k], isText);
  list('conflicts', value.conflicts, withTexts('memo', 'item', 'dropped'));
  list('blocked', value.blocked, withTexts('source', 'reason'));
  list('sentences', value.sentences, obj);
  if (Array.isArray(value.sentences)) {
    value.sentences.filter(obj).forEach((s, i) => {
      if (!['strength1', 'strength2', 'change', 'potential'].includes(s.role as string)) out.push(`sentences[${i}].role: 정해진 값이 아님`);
      if (!isText(s.text)) out.push(`sentences[${i}].text: 글이 아님`);
      list(`sentences[${i}].sources`, s.sources, isText);
      list(`sentences[${i}].evidence`, s.evidence, withTexts('source', 'quote'));
    });
  }
  return out;
}

const POTENTIAL_COMMON = /^(?:1학|2학|한해|학기|동안|이후|처음|나중|뒤에|스스|직접|함께|이어|계속)/;
/** 근거에 없는 어절. 앞 두 글자로 비교하므로 말끝이나 조사가 달라도 같은 말로 봄 */
function wordsNotIn(text: string, source: string): string[] {
  const src = source.replace(/\s+/g, '');
  return words(text).filter((w) => w.length >= 3 && !POTENTIAL_COMMON.test(w) && !src.includes(w.slice(0, 2)));
}

const BASIS_EVIDENCE = '기재요령 유의사항 5(직접 관찰·평가, 허위·과장 금지)';
const BASIS_OBSERVED = '기재요령 처리요령(직접 관찰·평가한 내용)';
const BASIS_STYLE = '기재요령 서술형 항목 입력 유의사항';
const BASIS_MEMO = '운영 규칙(메모 우선)';

function endsWithNominal(sentence: string): boolean {
  const last = sentence.replace(/[\s)\]'"’”」』]+$/, '').slice(-1);
  const code = last.charCodeAt(0) - 0xac00;
  if (!(code >= 0 && code <= 11171)) return /[A-Za-z0-9]/.test(last);
  return code % 28 === 16 || code % 28 === 10; // 받침 ㅁ, ㄻ
}

/** a와 b에 두 어절 이상 이어서 같이 나오는 구절. except에도 있는 구절은 빼고 봄 */
function sharedPhrase(a: string, b: string, except: string): string | null {
  const wa = words(a);
  const inB = ` ${words(b).join(' ')} `;
  const allowed = ` ${words(except).join(' ')} `;
  for (let i = 0; i + 2 <= wa.length; i++) {
    const p = ` ${wa.slice(i, i + 2).join(' ')} `;
    if (inB.includes(p) && !allowed.includes(p)) return p.trim();
  }
  return null;
}

/** 인용이 든 문장이 목표·희망으로 끝나는지. 「사서가 되고 싶어 도서관을 견학함」은 한 행동이 있으므로 목표로 보지 않음 */
export function quoteIsGoal(source: string, quote: string): boolean {
  if (GOAL_ENDING.test(quote)) return true;
  const q = flat(quote).replace(/[.?!]+$/, '');
  const holders = splitSentences(source).filter((s) => flat(s).includes(q));
  return holders.length > 0 && holders.every((s) => GOAL_ENDING.test(s));
}

/**
 * 초안 한 편 검사(B, W, C01~C04, C06, C09~C11).
 * 인용한 글자가 근거에 있는지만 보므로 문장이 덧붙인 내용은 놓칠 수 있음. 담임 확인을 대신하지 않음.
 * status가 ok가 아니면 문장이 없으므로 이름(C06)만 봄.
 */
export function checkDraft(draft: Draft, ctx: DraftContext): Finding[] {
  const out: Finding[] = [];
  const source = new Map(ctx.sources.map((s) => [s.id, s.text]));
  const put = (rule: string, level: Finding['level'], reason: string, basis: string, text: string, sentence?: number): void => {
    out.push({ rule, level, reason, basis, text, start: 0, end: text.length, ...(sentence === undefined ? {} : { sentence }) });
  };

  /** 48-10: 후보가 사람을 부르는 자리에 쓰였는지(앞에 「친구」「선배」 등, 뒤에 「에게」「한테」「랑」「선배」「씨」 「와 함께」 등) */
  const calledAsPerson = (text: string, start: number, stem: string): boolean => {
    const before = text.slice(Math.max(0, start - 6), start);
    const after = text.slice(start + stem.length);
    return /(?:친구|짝꿍|짝|선배|후배|동생|언니|오빠|형|누나|반장)\s*$/.test(before)
      || /^이?(?:에게|한테|께|이랑|랑|아(?![가-힣])|야(?![가-힣])|네(?![가-힣]))/.test(after)
      || /^\s*(?:선배|후배|형|누나|언니|오빠|쌤|씨|선생님|님|옆|쪽)/.test(after)
      || /^(?:이랑|랑|와|과|하고|이하고)\s*(?:함께|같이)/.test(after);
  };
  // C06: 글이 들어가는 모든 칸에서 이름을 다시 찾음
  const fields: { text: string; sentence?: number }[] = [
    ...draft.sentences.flatMap((s, i) => [{ text: s.text, sentence: i }, ...s.evidence.map((e) => ({ text: e.quote, sentence: i }))]),
    ...[...draft.conflicts.map((c) => c.dropped), ...draft.blocked.map((b) => b.reason), ...draft.notes, ...draft.missing, ...draft.competencies].map(
      (text) => ({ text }),
    ),
  ];
  const notNames = new Set((ctx.nameDecisions ?? []).filter((d) => d.action === 'not-name').map((d) => nameStem(d.text)));
  // 초안에서는 평범한 낱말까지 이름으로 짐작해 찾음(guess). 근거와 판정표에 있는 말은 AI가 지어낸 이름이 아님
  // 근거에서 참고로 보인 성+이름 후보를 담임이 그대로 둔 것은 확인을 빠져나간 이름일 수 있으므로 그대로 막음
  const doubted = new Set(ctx.sources.flatMap((s) => maskNames(s.text, { roster: ctx.roster, selfId: ctx.selfId, decisions: ctx.nameDecisions }).suspects.map((x) => nameStem(s.text.slice(x.start, x.end)))));
  const sourceKnown = open(ctx.sources.map((s) => s.text).join('|'));
  const vocabKnown = open(ctx.vocabulary ?? '');
  /**
   * 명단 밖 이름(「태윤이랑」, 「연두와」 등)은 기본 가림에서 빠져 근거에 남아 나갈 수 있음.
   * 근거에서도 짐작에 걸린 말이면 흔한 두 글자 여부와 관계없이 초안 문장에서는 C06으로 막고, 오탐은 「이름 아님」 결정으로 품.
   */
  const guessed = new Set(ctx.sources.flatMap((s) => maskNames(s.text, { roster: ctx.roster, selfId: ctx.selfId, decisions: ctx.nameDecisions, guess: true }).suspects.map((x) => nameStem(s.text.slice(x.start, x.end)))));
  const guessedInSource = (stem: string): boolean => {
    const given = stem.length === 3 && stem.endsWith('이') ? stem.slice(0, 2) : stem;
    return guessed.has(stem) || (given.length === 2 && guessed.has(given));
  };
  for (const f of fields) {
    // missing과 notes에 적는 자리 이름(potential 등)은 사람 이름이 아님
    const text = f.sentence === undefined ? f.text.replace(ROLE_WORDS, (w) => ' '.repeat(w.length)) : f.text;
    const m = maskNames(text, { roster: ctx.roster, selfId: ctx.selfId, decisions: ctx.nameDecisions, guess: true });
    // 48-10: 짐작 없이도 가려지는 것(명단 이름, 별명, 명단 밖 학번)은 확실한 이름
    const strict = maskNames(text, { roster: ctx.roster, selfId: ctx.selfId, decisions: ctx.nameDecisions }).masks;
    const quote = f.sentence !== undefined && !draft.sentences[f.sentence]!.text.includes(f.text);
    for (const x of [...m.masks, ...m.suspects]) {
      const sure = m.masks.includes(x as (typeof m.masks)[number]) || strict.some((k) => x.start < k.end && k.start < x.end);
      const said = f.text.slice(x.start, x.end);
      const stem = nameStem(said);
      const inSentence = f.sentence !== undefined && !quote;
      const inVocab = vocabKnown.includes(open(said)) || (stem.length >= 2 && vocabKnown.includes(open(stem)));
      const inSource = sourceKnown.includes(open(said)) || (stem.length >= 2 && sourceKnown.includes(open(stem)));
      if (!sure && (notNames.has(stem) || (!doubted.has(stem) && !(inSentence && guessedInSource(stem)) && (inVocab || inSource)))) continue;
      // 48-10(코덱스 검토): 막는 것은 명단 실명·별명·학번(sure), 근거에서 이름 꼴로 보였는데 담임이 정하지 않은 말(doubted),
      // 근거·명단에 없는 처음 나온 말 가운데 이름 글자 짝으로 된 말(「태윤과」)과 사람을 부르는 자리에 쓰인 말(「친구 연두와」 「연두에게」 「연두 선배」).
      // 근거에 있는 짐작과, 사람 자리가 아닌데 조사 꼴로만 걸린 말(「세로와」 「표준어와」)은 흔한 낱말일 수 있으므로 주의(warn)로 담임 확인에 올림
      const block = sure || doubted.has(stem) || (!inSource && (isUsualName(stem) || calledAsPerson(f.text, x.start, stem)));
      out.push({
        rule: 'C06',
        level: block ? 'block' : 'warn',
        reason: block ? '사람 이름으로 보입니다.' : '사람 이름인지 확인이 필요합니다.',
        basis: '운영 규칙(개인정보)',
        text: f.text.slice(x.start, x.end),
        start: x.start,
        end: x.end,
        ...(f.sentence === undefined ? {} : { sentence: f.sentence }),
      });
    }
  }
  if (draft.status !== 'ok') return out;

  const whole = draftText(draft);
  if (!whole.trim()) put('C02', 'block', '초안에 문장이 없습니다.', BASIS_EVIDENCE, '');

  const bytes = niceBytes(whole);
  if (bytes > ctx.remainingBytes) {
    put('C01', 'block', `남은 분량 ${ctx.remainingBytes}바이트를 ${bytes - ctx.remainingBytes}바이트 넘었습니다.`, '기재요령 최대 글자 수(학년 단위)', whole);
  }
  for (const c of draft.competencies) {
    if (!isCompetency(c)) put('C11', 'block', '정해진 역량 이름이 아닙니다.', '운영 규칙', c);
  }
  const kinds = new Set(draft.competencies).size;
  if (charCount(whole) < ctx.targetMax / 2) put('W10', 'warn', W10_SHORT, '운영 규칙', whole);
  else if (kinds < 2 || kinds > 3) put('W10', 'warn', W10_SPREAD, '운영 규칙', whole);

  draft.sentences.forEach((s, i) => {
    const mine = s.sources.map((id) => source.get(id) ?? '').join('\n');

    // C02: 보낸 번호인지, 근거마다 인용이 있는지, 인용이 보낸 글에 있는지
    if (!s.sources.length) put('C02', 'block', '근거 번호가 없습니다.', BASIS_EVIDENCE, s.text, i);
    for (const id of new Set([...s.sources, ...s.evidence.map((e) => e.source)])) {
      if (!source.has(id)) put('C02', 'block', '보내지 않은 근거 번호입니다.', BASIS_EVIDENCE, id, i);
      else if (!s.sources.includes(id)) put('C02', 'block', '인용의 근거 번호가 문장의 근거 목록에 없습니다.', BASIS_EVIDENCE, id, i);
      else if (!s.evidence.some((e) => e.source === id)) put('C02', 'block', '근거 인용이 없습니다.', BASIS_EVIDENCE, id, i);
    }
    for (const e of s.evidence) {
      const src = source.get(e.source);
      if (src === undefined) continue;
      const q = flat(e.quote);
      if (!q || !flat(src).includes(q) || (charCount(q) < 3 && q !== flat(src))) {
        put('C02', 'block', '인용한 말이 근거에 없거나 너무 짧습니다.', BASIS_EVIDENCE, e.quote, i);
      }
    }

    if (s.sources.length && s.sources.every((id) => source.has(id) && isBareAnswer(source.get(id)!))) {
      put('C02', 'block', '근거에 한 일이 적혀 있지 않습니다. 문장을 빼거나 메모로 장면을 보태 주세요.', BASIS_EVIDENCE, s.text, i);
    }

    // 「게시판」에 다른 칸의 「학급」을 붙이는 것처럼 근거로 적지 않은 칸의 말이 섞였는지
    const rest = new Set(ctx.sources.filter((x) => !s.sources.includes(x.id)).flatMap((x) => words(x.text).map((w) => w.slice(0, 2))));
    const mineFlat = mine.replace(/\s+/g, '');
    const mixed = words(s.text).filter((w) => w.length >= 2 && !/^.[은는이가을를의에도로과와]$/.test(w) && !POTENTIAL_COMMON.test(w) && !CLASS_COMMON.test(w) && !mineFlat.includes(w.slice(0, 2)) && rest.has(w.slice(0, 2)));
    if (mixed.length) {
      put('C02', 'warn', `${i + 1}번째 문장의 ${mixed.map((w) => `「${w}」`).join(', ')}: 이 문장의 근거가 아닌 다른 답에 있는 말입니다. 맞지 않으면 글을 고치거나 「근거 다시 고르기」에서 그 답을 골라 주세요.`, BASIS_EVIDENCE, s.text, i);
    }

    // B, W와 C04(단점). W13은 아래 C10이 맡음
    const found = checkWords(s.text, { stage: 'draft', schoolWords: ctx.schoolWords });
    for (const f of found) {
      if (f.rule === 'W13' || (f.rule === 'W04' && mine.includes(f.text))) continue;
      const weak = f.rule === 'W03' && !SOFT_FLAW.test(f.text) && !s.sources.some(isMemoId) && !(BEFORE.test(mine) && AFTER.test(mine));
      out.push({ ...f, ...(weak ? { rule: 'C04', level: 'block', reason: '담임 메모나 나아진 변화가 없는 단점입니다.' } : {}), sentence: i });
    }
    // 달라진 일이 있어 통과한 단점이라도 다툼·감정 낮춤말·금액, 단점에 붙은 횟수는 확인(warn)으로 알림. 변화 자체는 끈기·성장의 근거라 막지 않음
    const harsh = [...s.text.matchAll(HARSH), ...(found.some((f) => f.rule === 'W03') ? [...s.text.matchAll(OFTEN)] : [])];
    for (const m of harsh) out.push({ rule: 'C04', level: 'warn', reason: HARSH_REASON, basis: BASIS_EVIDENCE, text: m[0], start: m.index, end: m.index + m[0].length, sentence: i });

    // C10 (옛 반 q12 목표 문항 보호 포함)
    const quotes = s.evidence.filter((e) => source.has(e.source));
    const goalOnly =
      (s.sources.length > 0 && s.sources.every((id) => id === 'q12')) ||
      (quotes.length > 0 && quotes.every((e) => e.source === 'q12' || quoteIsGoal(source.get(e.source)!, e.quote)));
    if (goalOnly || GOAL.test(s.text)) put('C10', 'block', '목표나 희망은 아직 하지 않은 일이라 문장으로 쓰지 않습니다.', BASIS_OBSERVED, s.text, i);

    // C09
    for (const part of splitSentences(s.text)) {
      if (!endsWithNominal(part)) put('C09', 'block', '문장을 「~함」, 「~임」처럼 맺어 주세요.', BASIS_STYLE, part, i);
    }
    for (const re of [SYMBOL, NUMBERING]) {
      for (const m of s.text.matchAll(re)) put('C09', 'block', '특수문자나 문단 번호를 빼 주세요.', BASIS_STYLE, m[0].trim(), i);
    }

    // 앞날의 결과는 근거가 없으므로 C02. 발전 가능성은 근거에 적힌 결과만 씀
    if (isForecast(s.text)) {
      put('C02', 'block', '아직 일어나지 않은 결과입니다. 근거에 적힌 결과만 쓰거나 문장을 빼 주세요.', BASIS_EVIDENCE, s.text, i);
    }
    // 결과 끝(「~하게 됨」 「~해짐」)은 길이와 자리에 관계없이 근거에 있는지 봄
    for (const r of resultsNotIn(s.text, mine)) {
      put('W14', 'warn', `${i + 1}번째 문장의 결과가 답에 적혀 있는지 확인해 주세요. 답에 없으면 한 일까지만 써 주세요.`, '기재요령 유의사항 5-가', r, i);
    }
    if (s.role === 'potential') {
      if (CERTAIN_ABILITY.test(s.text)) put('W14', 'warn', '근거에 없는 능력을 단정하는지 확인해 주세요.', '기재요령 유의사항 5-가', s.text, i);
      const extra = wordsNotIn(s.text, mine);
      if (extra.length) put('W14', 'warn', `근거에 없는 말이 있는지 확인해 주세요: ${extra.join(', ')}`, '기재요령 유의사항 5-가', s.text, i);
    }
  });

  // C03: 버렸다고 한 응답 부분이 문장이나 인용에 남아 있는지
  for (const c of draft.conflicts) {
    const item = source.get(c.item);
    const dropped = flat(c.dropped);
    if (!isMemoId(c.memo) || !source.has(c.memo) || !isItemId(c.item) || item === undefined || !dropped || !flat(item).includes(dropped)) {
      put('C03', 'warn', '메모와 어긋난 부분을 확인할 수 없습니다. 메모와 초안을 비교해 봐 주세요.', BASIS_MEMO, c.dropped);
      continue;
    }
    // 메모나 다른 근거에도 있는 말은 버린 말로 보지 않음
    const others = ctx.sources.filter((x) => x.id !== c.item).map((x) => x.text).join(' | ');
    draft.sentences.forEach((s, i) => {
      const quoted = s.evidence.some((e) => {
        const q = flat(e.quote);
        return e.source === c.item && !!q && (dropped.includes(q) || q.includes(dropped));
      });
      const phrase = sharedPhrase(dropped, s.text, others);
      if (quoted || phrase) put('C03', 'block', '메모와 어긋나 버린 응답이 문장에 남아 있습니다.', BASIS_MEMO, phrase ?? c.dropped, i);
    });
  }
  return out;
}
