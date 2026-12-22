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

/**
 * 268a: 짐작 후보에서 거를 흔한 보통명사(성처럼 읽히는 첫 글자 + 받침 + 「이」로 「김준이」 꼴과 헷갈리는 말 등).
 * 명단에 있는 이름은 이 목록과 상관없이 잡음
 */
export const COMMON_NOUNS = new Set(
  (
    '문장 주장 원문 대상 마음 모둠 사람 배율 주방 자료 근거 내용 생각 의견 질문 결과 과정 문단 주제 요약 표현 단어 낱말 독자 ' +
    '상대 활동 실험 관찰 수업 발표 장면 인물 갈등 시점 서술 원인 이유 방법 기준 개념 문제 정답 답변 설명 비교 분석 탐구 모형 ' +
    '구조 세포 입자 온도 변화 차이 규칙 조건 조사 정리 기록 수정 초안 본문 제목 문항 공식 계산 도형 함수 변수 단원 교과 과목 ' +
    '선생 학생 학급 학교 교실 운동 공간 시간 순서 목적 목표 성장 진로 동아리 반장 부장 모양 색깔 소설 시조 논설 건의 정보 사실 ' +
    '신문 방송 전문 원리 법칙 현상 물질 에너지 생물 식물 동물 지구 우주 역사 문화 사회 경제 정치 지리 환경 기술 정성 장점 단점 손잡이'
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
/** 사람에게만 붙는 꼬리(호칭). 이것이 붙으면 아래 꼴 예외를 타지 않고 사람 이름으로 봄 */
const PERSON_TAIL = new RegExp('^(?:선배|후배|쌤|친구|씨|이 ?형|이 ?누나|이 ?언니|이 ?오빠|형|누나|언니|오빠)');

/** 한글 한 글자의 받침 번호(0 = 받침 없음) */
const finalOf = (ch: string): number => {
  const c = ch.charCodeAt(0) - 0xac00;
  return c >= 0 && c < 11172 ? c % 28 : -1;
};

/**
 * 264g: 세 글자이고 둘째에 받침이 있으며 셋째가 「이」인 말(「김준이」「유건이」「문장이」)은
 * 건너뛰지 않고 「이」를 뗀 두 글자(「김준」「유건」「문장」)를 후보로 바꿔 계속 검사한다.
 * 이름에 쓰는 받침 제한(예전 NAME_FINALS)은 ㅊ·ㅅ 등 실제 이름을 놓치므로 두지 않는다.
 */
const stripTrailingI = (tok: string): string =>
  tok.length === 3 && tok[2] === '이' && finalOf(tok[1]!) > 0 ? tok.slice(0, 2) : tok;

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
      if (!SURNAMES.has(tok[0]!) || tok === selfName || rosterNames.has(tok)) continue;
      const tail = src.slice(m.index! + 3, m.index! + 6);
      // 264g #1: 사람 호칭(선배·친구·형 등)이 없으면 「이」를 뗀 두 글자 후보로 바꿔 계속 검사
      const base = PERSON_TAIL.test(tail) ? tok : stripTrailingI(tok);
      if (base === selfName || base === selfGiven) continue;
      // 268a: 성명 세 글자는 어디서나, 「이」를 떼어 만든 두 글자(「문장이랑」→「문장」)는 사람 자리에 쓰였을 때만
      if (base.length === 2 ? usedAsPerson(text, base) : new RegExp(`(?<![가-힣])${escapeRe(base)}`).test(text)) put(base, 'outside');
      if (base.length >= 3) checkGiven(base.slice(-2), 'outside');
    }
  }
  return out;
}
