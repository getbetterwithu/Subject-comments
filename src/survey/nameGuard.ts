/**
 * AI가 쓴 글에 남은 사람 이름 찾기(명단 대조).
 * 가림을 되돌린 뒤나 가림을 끈 채로 받은 초안에 이 학생이 아닌 사람의 이름이 있으면 받지 않으려고 씀.
 * - 가림 이름표(「학생 B」「인물1」)가 그대로 남은 것
 * - 명단의 다른 학생 이름(성명 전체, 조사·호칭이 붙은 성 뗀 이름)
 * - 명단 밖 이름: 「○○ 선생님」「○○ 선배」 꼴, 이 학생 응답에서 친구처럼 불린 성명(「김도윤이랑」).
 *   보통명사+조사(「문장이랑」「이음새하고」)는 성명으로 보지 않음(264)
 * - 268a: 짐작으로 만든 두 글자 후보(「이」를 뗀 것, 명단 밖에서 성을 뗀 것)는 글에서 사람 자리에 쓰였을 때만
 *   (뒤에 이가·가·와 함께·랑·하고·에게·한테·씨·님·선생님 같은 사람 표지) 이름으로 보고, 흔한 보통명사는 거름.
 *   명단 안 이름과 성+이름 세 글자는 그대로 엄하게 봄
 * - 48-10: findNameLeaks는 확실한 것만 돌려주어 문장을 빼거나 받지 않게 함. 응답에서 조사만 붙어 불린 세 글자 가운데
 *   흔한 성으로 시작하지 않고 이름 글자 짝도 아닌 말(「표준어하고」의 「표준어」)은 애매하므로 findNameDoubts로 따로 돌려주어
 *   글은 그대로 두고 선생님 확인으로 올림. 나머지 경로(명단 이름, 이름표, 호칭 꼴, 사람 자리의 두 글자)는 전처럼 엄하게 봄
 */
import type { DetectedSurvey } from './types';
import { COMMON_NOUNS, escapeRe, hasBatchim, honorificNames, stripTrailingI } from './mask';
import { isUsualName } from '../homeroom/privacy/nameLike';

export { COMMON_NOUNS };

export type LeakKind = 'label' | 'roster' | 'outside';

export interface NameLeak {
  /** 글에서 찾은 말 */
  text: string;
  kind: LeakKind;
  /** 48-10: 사람 이름이 확실한가. 아니면 빼지 않고 선생님 확인으로 올림 */
  sure: boolean;
}

/** 흔한 낱말과 같은 이름. 성 뗀 이름만으로는 잡지 않음(「하늘을」「바다와」) */
const COMMON_WORD_NAMES = new Set(
  (
    '가람 가온 가을 겨울 고은 구슬 기대 나라 나래 누리 다운 다정 도움 마루 미리 미소 바다 바른 보람 보배 사랑 새벽 소리 소망 소원 ' +
    '수지 슬기 시원 아름 여름 여유 영재 우리 우주 유리 유지 은하 은혜 이슬 자유 재미 정성 정의 주연 지도 지우 지원 지혜 진리 진실 ' +
    '진주 차분 하나 하늘 하루 한결 한별 해결 행복 화해 희망'
  ).split(/\s+/),
);

/** 흔한 성(한 글자) */
const SURNAMES = new Set(
  (
    '김 이 박 최 정 강 조 윤 장 임 한 오 서 신 권 황 안 송 전 홍 유 고 문 양 손 배 백 허 남 심 노 하 곽 성 차 주 우 구 민 류 나 ' +
    '진 지 엄 채 원 천 방 공 현 함 변 염 여 추 도 소 석 선 설 마 길 연 위 표 명 기 반 왕 금 옥 육 인 맹 제 모 탁 국 어 은 편 용'
  ).split(/\s+/),
);

/** 48-10: 가장 흔한 성. 조사만 붙은 세 글자가 이 글자로 시작하면 사람 이름으로 봄 */
const TOP_SURNAMES = new Set('김이박최정강조윤장임한오서신권황안송류홍전고문양손배백허유남심노하곽성차주우구민진지엄채원천방공현함변'.split(''));

/** 응답에서 친구를 부를 때 성명 뒤에 붙는 말 */
const FRIEND_TAIL = '이랑|랑|한테|에게|이가|이는|이와|이하고|하고|이네|이도|이를|이의|선배|후배|쌤|친구|이 ?형|이 ?누나|이 ?언니|이 ?오빠';
/** 사람에게만 붙는 꼬리(호칭). 이것이 붙으면 아래 꼴 예외를 타지 않고 사람 이름으로 봄 */
const PERSON_TAIL = new RegExp('^(?:선배|후배|쌤|친구|씨|이 ?형|이 ?누나|이 ?언니|이 ?오빠|형|누나|언니|오빠)');

/**
 * 268a: 글에서 두 글자 후보 뒤에 오면 사람 자리로 보는 표지(받침 있음/없음).
 * 268e: 받침 뒤 은·을·의·도, 받침 없는 뒤 는·를·의·도도 사람 자리로 봄(「김준은」「지민의」). 보통명사는 COMMON_NOUNS로 거름
 */
const PERSON_MARK_BATCHIM = '이(?:가|랑|와|하고|에게|한테|는|도|를|의|네)|과 함께|에게|한테|하고|[은을의도](?![가-힣])|이?\\s?(?:선생님|선배|후배|쌤|씨|님)';
const PERSON_MARK_OPEN = '가|랑|와 함께|하고|에게|한테|[는를의도](?![가-힣])|\\s?(?:선생님|선배|후배|쌤|씨|님)';

/** 268a: 짐작으로 만든 두 글자 후보가 글에서 사람 자리에 쓰였는가(흔한 보통명사면 아님) */
export function usedAsPerson(text: string, cand: string): boolean {
  if (cand.length !== 2 || COMMON_NOUNS.has(cand) || COMMON_WORD_NAMES.has(cand)) return false;
  const mark = hasBatchim(cand.slice(-1)) ? PERSON_MARK_BATCHIM : PERSON_MARK_OPEN;
  return new RegExp(`(?<![가-힣])${escapeRe(cand)}(?=${mark})`).test(text);
}

const LABEL_RE = /(?<![가-힣])(?:학생 [A-Z]{1,2}|인물\d+)(?![A-Za-z0-9])/g;

export interface LeakOptions {
  /** 이 글의 주인(detected.students의 row). 주인 이름은 다른 사람 이름으로 보지 않음 */
  selfRow?: number | null;
  /** 명단 밖 이름을 찾을 때 볼 원래 응답(보통 이 학생의 답) */
  sourceTexts?: readonly string[];
  /** 48-10: 선생님이 「보통 낱말」로 확인한 말. 애매한 이름 후보로 보지 않음 */
  plainWords?: readonly string[];
}

/** 글에서 이 학생이 아닌 사람의 이름이 확실한 말(문장을 빼거나 글을 받지 않을 때 씀) */
export function findNameLeaks(text: string, survey: DetectedSurvey | null | undefined, opts: LeakOptions = {}): NameLeak[] {
  return scanNames(text, survey, opts).filter((x) => x.sure);
}

/** 48-10: 사람 이름인지 애매한 말(글은 그대로 두고 선생님 확인으로 올림). 확실한 말과 겹치는 것은 뺌 */
export function findNameDoubts(text: string, survey: DetectedSurvey | null | undefined, opts: LeakOptions = {}): NameLeak[] {
  const all = scanNames(text, survey, opts);
  const sure = all.filter((x) => x.sure);
  return all.filter((x) => !x.sure && !sure.some((y) => y.text.includes(x.text) || x.text.includes(y.text)));
}

function scanNames(text: string, survey: DetectedSurvey | null | undefined, opts: LeakOptions): NameLeak[] {
  const out: NameLeak[] = [];
  const put = (t: string, kind: LeakKind, sure = true): void => {
    const had = out.find((x) => x.text === t);
    if (had) had.sure ||= sure;
    else if (t) out.push({ text: t, kind, sure });
  };
  if (!text.trim()) return out;

  for (const m of text.matchAll(LABEL_RE)) put(m[0], 'label');

  const students = survey?.students ?? [];
  const self = students.find((s) => s.row === opts.selfRow);
  const selfName = self?.name.trim() ?? '';
  const selfGiven = selfName.length >= 3 ? selfName.slice(-2) : selfName;
  // 이 학생과 같은 이름(동명이인)은 구별할 수 없으므로 보지 않음
  const others = students
    .map((s) => s.name.trim())
    .filter((n) => n.length >= 2 && n !== selfName);
  const rosterNames = new Set(students.map((s) => s.name.trim()).filter(Boolean));

  /** 264g #3: 성 뗀 두 글자 이름(조사·호칭이 붙은 꼴) 검사 — 명단 안·밖 공통 */
  const checkGiven = (given: string, kind: LeakKind): void => {
    if (given.length !== 2 || given === selfGiven || COMMON_WORD_NAMES.has(given)) return;
    // 268a: 명단 밖에서 성을 떼어 만든 두 글자는 짐작 후보라 사람 자리에 쓰였을 때만
    if (kind === 'outside') {
      if (usedAsPerson(text, given)) put(given, kind);
      return;
    }
    const tail = hasBatchim(given.slice(-1))
      ? '이(?:가|는|랑|와|의|도|를|에게|한테|하고|네)|아(?![가-힣])|\\s?(?:선배|후배|쌤|씨)'
      : '랑|한테|에게|하고|네(?![가-힣])|야(?![가-힣])|\\s?(?:선배|후배|쌤|씨)';
    const m = new RegExp(`(?<![가-힣])${escapeRe(given)}(?=${tail})`).exec(text);
    if (m) put(m[0], kind);
  };

  for (const name of new Set(others)) {
    if (selfName && selfName.includes(name)) continue;
    // 성명 전체: 세 글자 이상은 어디서나, 두 글자는 조사·호칭이 붙을 때만
    const fullRe =
      name.length >= 3
        ? new RegExp(`(?<![가-힣])${escapeRe(name)}`)
        : new RegExp(`(?<![가-힣])${escapeRe(name)}(?=${hasBatchim(name.slice(-1)) ? '이(?:가|는|랑|와|의|에게|한테)|아(?![가-힣])' : '가|는|랑|와|의|에게|한테|야(?![가-힣])'}|\\s?(?:선배|후배|쌤|씨))`);
    if (fullRe.test(text)) {
      put(name, 'roster');
      continue;
    }
    if (name.length < 3) continue;
    checkGiven(name.slice(-2), 'roster');
  }

  // 명단 밖: 「○○ 선생님」 꼴(264g #1: 둘째 받침 + 「이」는 「이」를 뗀 두 글자로 바꿔 계속 검사)
  for (const raw of honorificNames(text)) {
    const n = rosterNames.has(raw) ? raw : stripTrailingI(raw);
    if (n === selfName || n === selfGiven) continue;
    const kind: LeakKind = rosterNames.has(raw) || rosterNames.has(n) ? 'roster' : 'outside';
    // 268a: 「이」를 떼어 만든 명단 밖 후보와 명단 밖 두 글자는 사람 자리에 쓰였을 때만(「대상이 선생님」의 「대상」은 보통명사라 거름)
    if (kind === 'outside' && n.length === 2 && !usedAsPerson(text, n)) continue;
    put(n, kind);
    if (n.length >= 3) checkGiven(n.slice(-2), kind);
  }

  // 명단 밖: 응답에서 친구처럼 불린 성명(과 성 뗀 두 글자)이 글에 옮겨진 것
  const src = (opts.sourceTexts ?? []).join('\n');
  if (src) {
    const re = new RegExp(`(?<![가-힣])([가-힣]{3})(?=${FRIEND_TAIL})`, 'g');
    for (const m of src.matchAll(re)) {
      const tok = m[1]!;
      if (!SURNAMES.has(tok[0]!) || tok === selfName || rosterNames.has(tok) || COMMON_NOUNS.has(tok)) continue;
      const tail = src.slice(m.index! + 3, m.index! + 6);
      // 264g #1: 사람 호칭(선배·친구·형 등)이 없으면 「이」를 뗀 두 글자 후보로 바꿔 계속 검사
      const called = PERSON_TAIL.test(tail);
      const base = called ? tok : stripTrailingI(tok);
      if (base === selfName || base === selfGiven) continue;
      // 268a: 성명 세 글자는 어디서나, 「이」를 떼어 만든 두 글자(「문장이랑」→「문장」)는 사람 자리에 쓰였을 때만
      // 48-10: 조사만 붙어 불린 세 글자(「표준어하고」)는 첫 글자가 흔한 성이 아니고 이름 글자 짝도 아니면 애매함(선생님 확인).
      // 사람 호칭과 함께 불렸거나(「○○ 선배」) 흔한 성(김·이·박…)으로 시작하거나 이름 글자로 된 말(「김도윤이랑」)은 그대로 확실함
      const sure = base.length < 3 || called || TOP_SURNAMES.has(base[0]!) || isUsualName(base);
      if (!sure && opts.plainWords?.includes(base)) continue;
      if (base.length === 2 ? usedAsPerson(text, base) : new RegExp(`(?<![가-힣])${escapeRe(base)}`).test(text)) put(base, 'outside', sure);
      if (base.length >= 3) checkGiven(base.slice(-2), 'outside');
    }
  }
  return out;
}

/**
 * 48-10(코덱스 검토): 원래 응답에서 사람 이름인지 애매한 세 글자(조사만 붙어 불렸고, 흔한 성으로 시작하지 않고 이름 글자 짝도 아닌 말).
 * 응답에 나온 순서대로 중복 없이. 가림표 번호를 응답만으로 정하므로, 가린 글에서도 같은 표로 되돌릴 수 있음
 */
function doubtWordsOf(survey: DetectedSurvey | null | undefined, opts: LeakOptions): string[] {
  const src = (opts.sourceTexts ?? []).join('\n');
  if (!src) return [];
  const students = survey?.students ?? [];
  const selfName = students.find((s) => s.row === opts.selfRow)?.name.trim() ?? '';
  const rosterNames = new Set(students.map((s) => s.name.trim()).filter(Boolean));
  const out: string[] = [];
  const re = new RegExp(`(?<![가-힣])([가-힣]{3})(?=${FRIEND_TAIL})`, 'g');
  for (const m of src.matchAll(re)) {
    const tok = m[1]!;
    if (!SURNAMES.has(tok[0]!) || tok === selfName || rosterNames.has(tok) || COMMON_NOUNS.has(tok)) continue;
    if (PERSON_TAIL.test(src.slice(m.index! + 3, m.index! + 6))) continue;
    const base = stripTrailingI(tok);
    if (base.length < 3 || base === selfName || TOP_SURNAMES.has(base[0]!) || isUsualName(base)) continue;
    if (!out.includes(base)) out.push(base);
  }
  return out;
}

/** 48-10: 애매한 이름 후보와 그 가림표(첫 글자 + ○, 같은 꼴이 또 있으면 번호). 선생님이 확인한 말도 표에는 남김(번호가 바뀌지 않게) */
export function doubtMasks(survey: DetectedSurvey | null | undefined, opts: LeakOptions = {}): { mask: string; word: string; plain: boolean }[] {
  const seen = new Map<string, number>();
  return doubtWordsOf(survey, opts).map((word) => {
    const head = `${word[0]}${'○'.repeat([...word].length - 1)}`;
    const n = (seen.get(head) ?? 0) + 1;
    seen.set(head, n);
    return { mask: n > 1 ? `${head}${n}` : head, word, plain: !!opts.plainWords?.includes(word) };
  });
}

/** 48-10: 선생님이 확인하기 전까지 애매한 이름 후보를 가림표로 바꾼 글(문장은 빼지 않음) */
export function maskDoubtWords(text: string, survey: DetectedSurvey | null | undefined, opts: LeakOptions = {}): string {
  if (!text) return text;
  return doubtMasks(survey, opts)
    .filter((x) => !x.plain)
    .reduce((acc, x) => acc.replace(new RegExp(`(?<![가-힣])${escapeRe(x.word)}`, 'g'), x.mask), text);
}

/** 48-10: 글에 남아 있는 가림표(아직 확인하지 않은 것). 가리기 전 글이면 원래 말이 있는 자리도 그 가림표로 셈 */
export function heldDoubtMasks(text: string, survey: DetectedSurvey | null | undefined, opts: LeakOptions = {}): string[] {
  if (!text) return [];
  return doubtMasks(survey, opts)
    .filter((x) => !x.plain && (text.includes(x.mask) || new RegExp(`(?<![가-힣])${escapeRe(x.word)}`).test(text)))
    .map((x) => x.mask);
}

/** 48-10: 가림표에 해당하는 원래 말(응답에서 다시 찾음). 없으면 '' */
export function doubtWordOf(mask: string, survey: DetectedSurvey | null | undefined, opts: LeakOptions = {}): string {
  return doubtMasks(survey, opts).find((x) => x.mask === mask)?.word ?? '';
}

/** 48-10: 가림표를 원래 말로 되돌린 글(번호가 붙은 가림표가 앞쪽 가림표에 먹히지 않게 뒤에 숫자가 없을 때만) */
export function unmaskDoubtWord(text: string, mask: string, word: string): string {
  return text.replace(new RegExp(`${escapeRe(mask)}(?![0-9])`, 'g'), word);
}
