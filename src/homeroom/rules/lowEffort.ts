import { isBareAnswer } from './draft';
import { charCount, flat, words } from './text';

// 무성의한 답 판정(규칙). 답을 지우지 않고, 화면에서 아래로 내리고 기본 선택에서 빼는 데 씀.
// 문항과 관계없는 답이나 장난은 규칙으로 잡기 어려워 AI가 한 번 더 봄(src/verify/lowEffortJudge.ts).

export interface LowEffortContext {
  /** 이 칸의 문항 */
  question: string;
  /** 같은 학생의 다른 칸 답 */
  others: readonly string[];
}

/** 글자와 숫자만 남긴 꼴. 띄어쓰기·문장부호 차이는 같은 답으로 봄 */
const bare = (text: string): string => text.replace(/[^\p{L}\p{N}]/gu, '');

/** 「ㅋㅋ」 「ㅇㅇ」 「ㅠㅠ」처럼 낱자만 있는 답 */
const JAMO_ONLY = /^[ㄱ-ㅎㅏ-ㅣ]+$/;
/** 「없음」 「모름」 「기억 안 남」 「생각 안 남」 */
const NONE = /없(?:음|어요?|습니다|다|는\s?것\s?같)|모르|모름|기억\s*(?:이|나지|안)|생각\s*(?:이\s*)?안|잘\s*모|딱히|글쎄|노코멘트/;
/** 장면 없이 마음이나 평가만 적은 빈말: 「열심히 했다」 「최선을 다함」 「재밌었다」 */
const EMPTY_WORDS =
  /^(?:(?:그냥|정말|진짜|너무|매우|아주|많이|항상|늘|나름|나름대로|모든\s?일을|모든\s?것을|모두|다)\s*)*(?:열심히\s*(?:했|함|하였|합니다|하려고|참여|노력)|최선을\s*다(?:했|함|하였|합니다)|잘\s*(?:했|함|하였|지냈|지냄)|(?:재미|재밌|재미있|즐겁|즐거웠|좋|뿌듯|보람)(?:었|았|웠|있었|찼)|노력(?:했|함|하였)|성실(?:히|하게)\s*(?:했|함|하였|생활))/;

/**
 * 쓸 장면이 아예 없는 답(빈칸, 낱자, 없음·모름, 「그냥 열심히 함」 같은 빈말). lowEffortOf보다 좁음:
 * 「문단속 담당」처럼 짧아도 한 일이 있는 답은 남김. 기본 선택과 역량별 응답 수가 같은 기준을 씀
 */
export function isEmptyAnswer(text: string): boolean {
  const t = flat(text);
  const b = bare(t);
  if (!b) return true;
  if (JAMO_ONLY.test(b) || (b.length >= 2 && new Set(b).size === 1)) return true;
  if (b.length >= 4 && /^(.{1,2})\1+$/u.test(b)) return true;
  if (charCount(t) < 20 && NONE.test(t)) return true;
  const empty = EMPTY_WORDS.exec(t);
  return !!empty && charCount(bare(t.slice(empty[0].length))) <= 6;
}

/** 빈말 앞에 붙은 활동 이름 한두 낱말(「청소」 「모둠 활동」 「역할을」). 「도와서」처럼 이어 주는 말끝은 장면일 수 있어 뺌 */
const TOPIC = /^[가-힣]{1,4}(?<![고서며면니게는던])\s+/;

/**
 * 활동 이름에 빈말만 붙은 답(「청소 열심히 함」 「모둠 활동 잘 했음」). 한 일이 드러나지 않아 초안 문장을 쓰기 어려움.
 * isEmptyAnswer와 달리 기본 선택에서 빼지 않음. 「초안이 짧거나 안 나올 수 있음」을 미리 알리는 데만 씀
 */
export function isVagueAnswer(text: string): boolean {
  let rest = flat(text);
  for (let k = 0; k < 2; k++) {
    const topic = TOPIC.exec(rest);
    if (!topic) return false;
    rest = rest.slice(topic[0].length);
    const empty = EMPTY_WORDS.exec(rest);
    if (empty && charCount(bare(rest.slice(empty[0].length))) <= 6) return true;
  }
  return false;
}

/**
 * 무성의한 답인지(규칙). ctx.others는 같은 학생의 다른 칸 답.
 * 잡는 것: 빈칸, 낱자·같은 글자 되풀이, 한두 낱말, 문항을 그대로 베낀 답, 다른 칸과 똑같은 답, 「열심히 했다」 같은 빈말, 없음·모름.
 */
export function lowEffortOf(text: string, ctx: LowEffortContext): boolean {
  const t = flat(text);
  const b = bare(t);
  if (!b) return true;
  // 낱자만, 또는 같은 글자를 되풀이함(「ㅋㅋㅋ」 「아아아아」 「...」)
  if (JAMO_ONLY.test(b) || (b.length >= 2 && new Set(b).size === 1)) return true;
  // 같은 두 글자 되풀이(「하하하하」 「ㅋㅎㅋㅎ」)
  if (b.length >= 4 && /^(.{1,2})\1+$/u.test(b)) return true;
  // 한두 낱말(「청소」 「발표 준비」)
  if (words(t).length <= 2 && charCount(b) <= 6) return true;
  // 문항을 그대로 베낌
  const q = bare(ctx.question);
  if (q && charCount(b) >= 4 && (q.includes(b) || (b.includes(q) && charCount(b) - charCount(q) <= 3))) return true;
  // 다른 칸에 똑같은 답을 복사함
  if (ctx.others.some((o) => bare(o) === b)) return true;
  // 없음·모름, 장면 없는 빈말
  if (charCount(t) < 20 && NONE.test(t)) return true;
  const empty = EMPTY_WORDS.exec(t);
  // 빈말 뒤에 끝말만 붙음(「열심히 했던 것 같아요」). 「열심히 노력해서 반장 역할을 함」처럼 뒤에 장면이 오면 빈말이 아님
  if (empty && charCount(bare(t.slice(empty[0].length))) <= 6) return true;
  return isBareAnswer(t) && charCount(t) < 10;
}

export interface StudentAnswer {
  question: string;
  text: string;
}

/** 쓸 만한 답이 이보다 적으면 근거 부족 */
export const THIN_MIN_ANSWERS = 2;
/** 쓸 만한 답의 글자 수(공백 포함) 합이 이보다 적으면 근거 부족 */
export const THIN_MIN_CHARS = 40;

/**
 * 쓸 답이 거의 없는 학생인지(「근거 부족」).
 * 기준: 무성의하지 않은 답이 THIN_MIN_ANSWERS(2)칸보다 적거나, 그런 답의 글자 수 합이 THIN_MIN_CHARS(40)자보다 적음.
 * low를 주면(AI 판정까지 더한 칸 번호) 그 칸도 무성의한 답으로 셈.
 */
export function thinStudent(answers: readonly StudentAnswer[], low: ReadonlySet<number> = new Set()): boolean {
  const usable = answers.filter((a, i) => {
    if (low.has(i)) return false;
    const others = answers.filter((_, j) => j !== i).map((o) => o.text);
    return !lowEffortOf(a.text, { question: a.question, others });
  });
  const chars = usable.reduce((n, a) => n + charCount(flat(a.text)), 0);
  return usable.length < THIN_MIN_ANSWERS || chars < THIN_MIN_CHARS;
}
