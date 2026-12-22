/**
 * AI가 쓴 글에 남은 사람 이름 찾기(명단 대조).
 * 가림을 되돌린 뒤나 가림을 끈 채로 받은 초안에 이 학생이 아닌 사람의 이름이 있으면 받지 않으려고 씀.
 * - 가림 이름표(「학생 B」「인물1」)가 그대로 남은 것
 * - 명단의 다른 학생 이름(성명 전체, 조사·호칭이 붙은 성 뗀 이름)
 * - 명단 밖 이름: 「○○ 선생님」「○○ 선배」 꼴, 이 학생 응답에서 친구처럼 불린 성명(「김도윤이랑」).
 *   보통명사+조사(「문장이랑」「이음새하고」)는 성명으로 보지 않음(264)
 */
import type { DetectedSurvey } from './types';
import { escapeRe, hasBatchim, honorificNames } from './mask';

export type LeakKind = 'label' | 'roster' | 'outside';

export interface NameLeak {
  /** 글에서 찾은 말 */
  text: string;
  kind: LeakKind;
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

/** 응답에서 친구를 부를 때 성명 뒤에 붙는 말 */
const FRIEND_TAIL = '이랑|랑|한테|에게|이가|이는|이와|이하고|하고|이네|이도|이를|이의|선배|후배|쌤|친구|이 ?형|이 ?누나|이 ?언니|이 ?오빠';
/** 사람에게만 붙는 꼬리(호칭). 이것이 붙어 불린 적이 있으면 반에서 여럿이 쓴 말이어도 사람 이름으로 봄 */
const PERSON_TAIL = new RegExp('^(?:선배|후배|쌤|친구|씨|이 ?형|이 ?누나|이 ?언니|이 ?오빠|형|누나|언니|오빠)');

/** 한글 한 글자의 받침 번호(0 = 받침 없음) */
const finalOf = (ch: string): number => {
  const c = ch.charCodeAt(0) - 0xac00;
  return c >= 0 && c < 11172 ? c % 28 : -1;
};
/** 이름 글자에 쓰는 받침: 없음·ㄱ·ㄴ·ㄹ·ㅁ·ㅂ·ㅇ(「욱」「섭」「윤」「율」「림」「영」). 나머지 받침(ㄷ·ㅅ·ㅈ·ㅊ·ㅋ·ㅌ·ㅍ·ㅎ·ㄲ·ㅆ·겹받침)은 이름 글자에 쓰지 않음 */
const NAME_FINALS = new Set([0, 1, 4, 8, 16, 17, 21]);

/**
 * 264: 응답에서 「성씨로 시작하는 세 글자 + 꼬리」로 뽑은 말이 성명이 아니라 보통명사+조사로 보이면 true.
 * - 「문장이랑」「배율이랑」: 받침 있는 두 글자 낱말 뒤의 「이」 + 「랑」이라 성명(세 글자)이 아님. 성명이면 「김지민이랑」처럼 네 글자 뒤에 꼬리가 옴
 * - 「꽃밭」처럼 이름에 쓰지 않는 받침이 든 글자가 있으면 성명이 아님
 * - 「이음새」처럼 반의 여러 학생 응답에 함께 나오고 사람 호칭으로 불린 적이 없으면 수업에서 같이 쓴 말로 봄
 * 성명(성+이름+하고/랑)은 계속 잡음. 친구를 부르는 호칭(선배·친구·형 등)이 붙은 것은 이 예외를 타지 않음
 */
/** 세 글자가 성명 꼴이 아님: 받침 있는 두 글자 낱말 + 「이」(「문장이」「사람이」), 또는 이름에 쓰지 않는 받침이 든 글자 */
function notNameShape(tok: string): boolean {
  if (tok.length !== 3) return false;
  if (tok[2] === '이' && finalOf(tok[1]!) > 0) return true;
  return ![tok[1]!, tok[2]!].every((ch) => NAME_FINALS.has(finalOf(ch)));
}

function looksLikeCommonWord(tok: string, tail: string, classTexts: readonly string[]): boolean {
  if (PERSON_TAIL.test(tail)) return false;
  if (notNameShape(tok)) return true;
  const re = new RegExp(`(?<![가-힣])${escapeRe(tok)}`);
  const shared = classTexts.filter((t) => re.test(t)).length >= 2;
  if (!shared) return false;
  // 반 어디서든 호칭이 붙어 불렸으면 사람으로 봄
  const called = new RegExp(`(?<![가-힣])${escapeRe(tok)}(?=\\s?${PERSON_TAIL.source.slice(1)})`);
  return !classTexts.some((t) => called.test(t));
}

const LABEL_RE = /(?<![가-힣])(?:학생 [A-Z]{1,2}|인물\d+)(?![A-Za-z0-9])/g;

export interface LeakOptions {
  /** 이 글의 주인(detected.students의 row). 주인 이름은 다른 사람 이름으로 보지 않음 */
  selfRow?: number | null;
  /** 명단 밖 이름을 찾을 때 볼 원래 응답(보통 이 학생의 답) */
  sourceTexts?: readonly string[];
  /** 반 학생마다 응답을 이은 글(한 학생에 한 줄). 여러 학생이 함께 쓴 보통명사를 이름으로 보지 않으려고 씀 */
  classTexts?: readonly string[];
}

/** 글에서 이 학생이 아닌 사람의 이름으로 보이는 말 */
export function findNameLeaks(text: string, survey: DetectedSurvey | null | undefined, opts: LeakOptions = {}): NameLeak[] {
  const out: NameLeak[] = [];
  const put = (t: string, kind: LeakKind): void => {
    if (t && !out.some((x) => x.text === t)) out.push({ text: t, kind });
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
    const given = name.slice(-2);
    if (given === selfGiven || COMMON_WORD_NAMES.has(given)) continue;
    // 성 뗀 이름은 친구를 부르는 꼴(「지민이가」「민수랑」「지민아」)일 때만
    const tail = hasBatchim(given.slice(-1))
      ? '이(?:가|는|랑|와|의|도|를|에게|한테|하고|네)|아(?![가-힣])|\\s?(?:선배|후배|쌤|씨)'
      : '랑|한테|에게|하고|네(?![가-힣])|야(?![가-힣])|\\s?(?:선배|후배|쌤|씨)';
    const m = new RegExp(`(?<![가-힣])${escapeRe(given)}(?=${tail})`).exec(text);
    if (m) put(m[0], 'roster');
  }

  // 명단 밖: 「○○ 선생님」 꼴
  for (const n of honorificNames(text)) {
    if (n === selfName || n === selfGiven) continue;
    // 264: 「읽는 사람이 선생님이나」의 「사람이」처럼 낱말 + 조사 「이」는 이름이 아님(명단 이름은 그대로 잡음)
    if (!rosterNames.has(n) && notNameShape(n)) continue;
    put(n, rosterNames.has(n) ? 'roster' : 'outside');
  }

  // 명단 밖: 응답에서 친구처럼 불린 성명이 글에 그대로 옮겨진 것
  const src = (opts.sourceTexts ?? []).join('\n');
  if (src) {
    const re = new RegExp(`(?<![가-힣])([가-힣]{3})(?=${FRIEND_TAIL})`, 'g');
    for (const m of src.matchAll(re)) {
      const tok = m[1]!;
      if (!SURNAMES.has(tok[0]!) || tok === selfName || rosterNames.has(tok)) continue;
      if (looksLikeCommonWord(tok, src.slice(m.index! + 3, m.index! + 6), opts.classTexts ?? [])) continue;
      if (new RegExp(`(?<![가-힣])${escapeRe(tok)}`).test(text)) put(tok, 'outside');
    }
  }
  return out;
}
