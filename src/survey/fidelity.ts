import type { Question } from './types';

export type FidelityLevel = '충실' | '보통' | '부족';

/** 충실도 기준값. 부족이면 초안을 만들지 않음 */
export const FIDELITY = {
  /** 이 글자 수보다 짧은 서술형 답은 「짧은 답」 */
  shortLen: 10,
  /** 쓸 만한 답(빈 답·없음류·의미 없는 답·반복을 뺀 것)의 비율이 이보다 낮으면 부족 */
  minUsefulRatio: 0.5,
  /** 쓸 만한 답 글자 수 합이 이보다 적으면 부족(문항이 적으면 문항 수 × minCharsPerQuestion까지 낮춤) */
  minUsefulChars: 150,
  minCharsPerQuestion: 30,
  /** 고르는 문항을 뺀 직접 쓴 답 가운데 이 글자 수 이상인 쓸 만한 답이 */
  writtenLen: 15,
  /** 이만큼 있으면 위 기준에 못 미쳐도 부족으로 보지 않음(짧아도 두세 문장은 쓸 수 있음) */
  minWritten: 2,
  /** 충실: 쓸 만한 답 비율이 이 이상이고 */
  goodUsefulRatio: 0.8,
  /** 충실: 쓸 만한 답 평균 글자 수가 이 이상 */
  goodAvgLen: 40,
} as const;

/** 부족이면 초안을 만들지 않음 */
export const SKIP_DRAFT_LEVEL: FidelityLevel = '부족';

/** 「없음·모름·-·없어요」류 */
const NONE_RE =
  /^(없음|없습니다|없어요|없다|없어|없슴|없읍니다|없는\s?것\s?같(아요|습니다|다)|딱히\s?없(음|어요|습니다|다)?|별로\s?없(음|어요|습니다|다)?|모름|모르겠(음|어요|습니다|다)|몰라요?|몰?루|글쎄(요)?|기억\s?(안\s?남|이\s?안\s?나요|안\s?나요|안\s?납니다)|해당\s?없음|무|x|X|o|O|n\/a|na|none|-+|\.+|\?+|ㅇ+|ㄴ+|…+)$/;

export interface AnswerFlag {
  no: number;
  kind: '빈 답' | '없음류' | '짧은 답' | '의미 없는 답' | '문항 무관 답' | '반복';
}

export interface FidelityResult {
  level: FidelityLevel;
  /** 서술형 문항 수(짧은 답 문항 제외) */
  total: number;
  /** 쓸 만한 답 수 */
  useful: number;
  usefulChars: number;
  flags: AnswerFlag[];
}

function norm(s: string): string {
  return s.replace(/[\s.,!?~^♥♡]+/g, '').toLowerCase();
}

/** 자모만, 같은 글자 반복, 문장부호만 같은 답 */
export function isMeaningless(answer: string): boolean {
  const a = answer.replace(/\s+/g, '');
  if (a === '') return true;
  if (/^[ㄱ-ㅎㅏ-ㅣ\p{P}\p{S}\d]+$/u.test(a)) return true;
  const chars = [...a];
  const counts = new Map<string, number>();
  for (const c of chars) counts.set(c, (counts.get(c) ?? 0) + 1);
  const top = Math.max(...counts.values());
  if (chars.length >= 4 && top / chars.length >= 0.7) return true;
  return false;
}

/** 「그냥」「아무거나」류, 문항 제목을 그대로 옮긴 답 */
const OFFTOPIC_RE = /^(그냥|그냥요|아무거나|아무\s?거나|대충|몰라\s?그냥|ㅋ+|ㅎ+|노코멘트|비밀|패스|pass|skip)$/i;

export function isOffTopic(answer: string, title: string): boolean {
  const a = answer.trim().replace(/[.!~]+$/, '');
  if (OFFTOPIC_RE.test(a)) return true;
  const n = norm(a);
  return n.length >= 6 && norm(title).includes(n);
}

export function isNoneLike(answer: string): boolean {
  return NONE_RE.test(answer.trim().replace(/[.!~]+$/, '').trim());
}

/**
 * 한 학생의 응답 충실도.
 * 짧은 답 문항(예·아니오 등)은 세지 않음. 같은 답을 여러 문항에 되풀이하면 두 번째부터 「반복」.
 */
export function assessFidelity(answers: Record<number, string>, questions: Question[]): FidelityResult {
  const flags: AnswerFlag[] = [];
  const seen = new Set<string>();
  let total = 0;
  let useful = 0;
  let usefulChars = 0;
  let written = 0;
  let writeTotal = 0;
  let writtenUseful = 0;
  for (const q of questions) {
    if (q.short) continue;
    total += 1;
    if (!q.choice) writeTotal += 1;
    const a = (answers[q.no] ?? '').trim();
    if (a === '') {
      flags.push({ no: q.no, kind: '빈 답' });
      continue;
    }
    if (isNoneLike(a)) {
      flags.push({ no: q.no, kind: '없음류' });
      continue;
    }
    if (isMeaningless(a)) {
      flags.push({ no: q.no, kind: '의미 없는 답' });
      continue;
    }
    if (isOffTopic(a, q.title)) {
      flags.push({ no: q.no, kind: '문항 무관 답' });
      continue;
    }
    const n = norm(a);
    if (n.length >= 2 && seen.has(n)) {
      flags.push({ no: q.no, kind: '반복' });
      continue;
    }
    seen.add(n);
    const len = [...a.replace(/\s+/g, ' ')].length;
    if (len < FIDELITY.shortLen) flags.push({ no: q.no, kind: '짧은 답' });
    // 짧은 답도 내용은 있으므로 쓸 만한 답으로 셈(글자 수로 걸러짐)
    useful += 1;
    usefulChars += len;
    if (!q.choice) {
      writtenUseful += 1;
      if (len >= FIDELITY.writtenLen) written += 1;
    }
  }

  let level: FidelityLevel = '보통';
  const usefulRatio = total ? useful / total : 0;
  const avg = useful ? usefulChars / useful : 0;
  const shortCount = flags.filter((f) => f.kind === '짧은 답').length;
  // 쓰기 문항이 하나뿐인 설문은 직접 쓴 답이 하나만 있어도(written < 2라도) 초안 단계로 넘김
  const singleWriteOk = writeTotal === 1 && writtenUseful >= 1;
  if (total === 0 || (!singleWriteOk && written < FIDELITY.minWritten
    && (usefulRatio < FIDELITY.minUsefulRatio || usefulChars < Math.min(FIDELITY.minUsefulChars, FIDELITY.minCharsPerQuestion * total)))) {
    level = '부족';
  } else if (usefulRatio >= FIDELITY.goodUsefulRatio && avg >= FIDELITY.goodAvgLen && shortCount / total < 0.3) {
    level = '충실';
  }
  return { level, total, useful, usefulChars, flags };
}

export function shouldSkipDraft(r: FidelityResult): boolean {
  return r.level === SKIP_DRAFT_LEVEL;
}
