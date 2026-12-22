// 설문 문항 만들기: 역량 × 단원. 어느 역량과 어느 단원을 짝지을지는 코드가 정하고(planUnitSlots), AI는 정해진 짝마다 내용만 씀.
// 한 번 불러 모든 문항을 받고, 코드 검사에 걸린 문항만 한 번 더 씀. 그래도 안 되면 지금 틀의 문항으로 채움.

import type { Standard, Unit } from '../../curriculum/types';
import type { SurveyItem } from '../../forms/types';
import { BANNED_NOTE, hasBanned, plainWords } from '../../rules/bannedWords';
import { wordSimilarity, words } from '../../rules/overlap';
import { splitSentences } from '../../rules/toneMatch';
import { type TaskDef, int, normalize, obj, str } from './common';

/** 과목 틀의 문항에서 가져온 역량. 보기는 이 역량이 어떤 행동인지 AI에 알리는 데 쓰고, 끝내 못 만들면 이 문항으로 채움 */
export type CompetencyItem = SurveyItem & { common?: string[] };

export interface PickedUnit {
  unit: Unit;
  /** 고른 성취기준 부호. 비면 그 단원의 것 전부 */
  codes?: string[];
  /** 수업에서 실제로 한 활동 한 줄. 없을 수 있음 */
  activity?: string;
}

export interface UnitQuestionsInput {
  subject: string;
  competencies: readonly CompetencyItem[];
  units: readonly PickedUnit[];
  /** 문항 수(기본 4). 고른 단원이 더 많으면 단원 수만큼 만듦 */
  count?: number;
  grade?: 1 | 2 | 3;
}

/** 문항 하나의 짝. no는 1부터 */
export interface UnitSlot {
  no: number;
  competency: CompetencyItem;
  unit: Unit;
  standards: Standard[];
  activity: string;
  /** 쓰기 질문이 묻는 일 */
  focus: Focus;
}

export const UNIT_QUESTION_COUNT = 4;

/** 쓰기 질문이 묻는 일. 모두 「막혔던 일」만 물으면 답이 비슷해지므로 문항마다 다르게 정함 */
export type Focus = 'stuck' | 'choice' | 'change';
const FOCUSES: readonly Focus[] = ['stuck', 'choice', 'change'];
const FOCUS_TEXT: Record<Focus, string> = {
  stuck: '막힌 일. 무엇을 다루다가 어디서 막혔거나 틀렸고, 무엇을 바꾸어 보았으며, 어떻게 되었는지',
  choice: '고른 이유. 여러 방법이나 자료 가운데 무엇을 골랐고, 무엇을 보고 그것을 골랐으며, 해 보니 어땠는지. 막힌 일은 묻지 않음',
  change: '생각이 달라진 일. 처음에는 어떻게 생각했고, 무엇을 보거나 해 보고 달라졌으며, 지금은 어떻게 설명하는지. 막힌 일은 묻지 않음',
};

// ───────── 짝 정하기(코드) ─────────

/**
 * 역량이 드러나려면 단원에 있어야 하는 말. need면 단원에 그 말이 없을 때 짝짓지 않음
 * (「자료로 판단하기」를 도형의 성질과, 「식생활 계획과 조리」를 건설 기술과 짝지으면 물을 것이 없음).
 * 이름이 바뀐 역량은 여기 없으므로 0점으로 두고 짝을 막지 않음.
 */
const cue = (re: RegExp, need = true): { cue: RegExp; need: boolean } => ({ cue: re, need });
const CUES: Record<string, { cue: RegExp; need: boolean }> = {
  // 수학
  '막힌 문제 다시 풀기': cue(/문제|활용|풀 수|구할 수|계산|인수분해|방정식/g, false),
  '풀이 근거 세우기': cue(/설명|이유|성질|정당화|증명|관계|조건/g, false),
  '규칙 찾아 일반화하기': cue(/규칙|함수|그래프|성질|관계|비례|거듭제곱|원리|문자/g),
  '자료로 판단하기': cue(/자료|통계|대푯값|상관|산점도|확률|도수/g),
  '수학 도구 쓰기': cue(/그래프|함수|작도|도형|공학|자료|대푯값|상관|원주각/g),
  '풀이 서로 검토하기': cue(/설명|계산|방정식|풀 수|구할 수/g, false),
  // 과학
  '예상 밖 결과 다루기': cue(/실험|관찰|측정|현상|확인/g),
  '가설 세우고 실험 설계하기': cue(/실험|측정|탐구|요인|조건/g),
  '자료 해석하기': cue(/자료|그래프|표를|측정|관찰|분류|분포|관계|조사/g),
  '모델 만들기와 예측하기': cue(/모형|모델|입자|구조|예측|과정|순환|배치/g),
  '과학과 사회 연결하기': cue(/생활|사회|유용|기술|환경|안전|재해|에너지|보전|활용됨/g),
  '더 알아보기': cue(/조사|다양|탐사|우주|미래|사례/g, false),
  // 한문
  '한자의 뜻과 소리 알기': cue(/한자|모양|읽는/g),
  '한문 문장 풀이': cue(/문장|글을|구조|풀이/g),
  '고전에서 생각 찾기': cue(/글의|글에|글을|주제|지혜|선인|전통/g),
  '성어·속담 활용': cue(/성어|단어|어휘/g),
  '오늘과 연결': cue(/태도|문화|지혜|미래|맥락|소통|활용|단어/g),
  // 국어
  '근거 찾아 판단하기': cue(/논증|주장|근거|타당|설득|비판|평가|논설|요약|예측|진위/g),
  '고쳐 쓰기': cue(/쓴다|쓰기|글을 쓰|고쳐|문장|표기|어법|맞춤법/g),
  '청중을 생각한 발표': cue(/발표|말한다|말하|청중|연설|면담/g),
  '경청과 의견 조정': cue(/토의|토론|대화|듣는|듣기|의견|공감|경청/g),
  '작품 감상과 해석': cue(/작품|문학|시|소설|비유|상징|갈등|서술자|운율|감상/g),
  '매체 읽기와 만들기': cue(/매체|영상|복합양식|광고|디지털/g),
  // 영어
  '듣고 이해하기': cue(/듣|말이나|대화|담화|이해/g, false),
  '읽고 중심 파악': cue(/글|읽|주제|요지|중심|세부|줄거리/g, false),
  '문맥으로 뜻 짐작': cue(/추론|함축|문맥|맥락|의미|의도/g),
  '말하기 준비와 실행': cue(/말한다|말하|발표|표현|설명|전달|묘사/g),
  '영어로 쓰고 고치기': cue(/쓴다|쓰|글|작성|표현|점검/g),
  '대화 이어 가기': cue(/대화|묻고|의견|주고받|협력|참여|상호/g),
  // 사회
  '지도·통계 자료 해석': cue(/지도|통계|자료|위치|분포|지역|기후|인구|그래프|지형|도시/g),
  '관점 비교': cue(/관점|갈등|차이|다양|비교|문화|쟁점|가치/g, false),
  '조사 질문과 방법 세우기': cue(/조사|탐구|사례|수집|탐색/g),
  '근거 들어 의견 말하기': cue(/평가|제안|문제|해결|쟁점|주장|방안|토의|필요성/g, false),
  '공간과 장소 이해': cue(/지역|공간|장소|지형|도시|위치|기후|환경|자연/g),
  '합리적 선택과 의사결정': cue(/선택|경제|비용|시장|소비|금융|자산|수요|공급|가격|정치|선거/g),
  // 역사
  '원인과 결과 연결': cue(/배경|원인|영향|과정|변화|전개|발전|성립/g, false),
  '사료 읽기': cue(/자료|사료|유물|유적|기록|문화|사례/g, false),
  '해석 비교': cue(/비교|관점|평가|의미|의의|다양/g, false),
  '조사 주제와 자료 찾기': cue(/탐구|조사|탐색|사례|자료|문화유산/g, false),
  '근거 글쓰기': cue(/설명|평가|분석|파악|탐구/g, false),
  '오늘과 연결해 생각': cue(/현재|현대|오늘|민주|평화|인권|교류|사회|의의/g, false),
  // 도덕
  '판단 근거 세우기': cue(/근거|이유|판단|도덕|정당|설명|제시|추론|비판/g, false),
  '공감과 배려': cue(/타인|친구|이웃|가족|배려|공감|존중|타자|생명|마음/g),
  '생각이 바뀐 과정': cue(/성찰|자신|나|삶|가치|행복|태도|인식/g, false),
  '다른 가치와 대화': cue(/다양|문화|갈등|가치|세대|차이|편견|통일|쟁점|양심/g),
  '맡은 몫 해내기': cue(/실천|책임|참여|봉사|시민|노력|역할|환경/g),
  '갈등 해결 방법 찾기': cue(/갈등|폭력|평화|해결|소통|통일/g),
  // 기술가정
  '생활 문제 찾고 설계하기': cue(/문제|설계|해결|제안|탐색|발명|계획/g, false),
  '도구·재료 안전하게 쓰기': cue(/재료|도구|제조|제작|제품|건설|안전|수송|로봇|체험/g),
  '만든 것 시험하고 고치기': cue(/제작|제품|만들|평가|제조|구조|로봇|체험|해결/g),
  '식생활 계획과 조리': cue(/식생활|식사|영양|조리|음식|식품|식단/g),
  '의생활·주생활 실천': cue(/의복|옷|주거|의생활|주생활|공간|직물/g),
  '가족과 자원 이해하기': cue(/가족|가정|자원|생애|발달|소비|관계|시간|돌봄/g),
  // 정보
  '문제를 쪼개고 풀이 순서 짜기': cue(/문제|알고리즘|추상화|분해|순서|구조/g),
  '프로그램 만들기': cue(/프로그램|변수|입출력|함수|배열|제어|구현|코드|피지컬|센서/g),
  '오류 찾고 고치기': cue(/프로그램|오류|구현|알고리즘|평가|수정|시스템/g),
  '자료를 모으고 정리하기': cue(/데이터|자료|수집|표현|관리|구조화|부호화/g),
  '인공지능·정보 확인하기': cue(/인공지능|기계학습|디지털|윤리|정보|데이터/g),
  '팀으로 개발하기': cue(/협력|프로그램|소프트웨어|프로젝트|시스템|구현/g),
  // 진로
  '자기 이해': cue(/자신|흥미|적성|강점|특성|가치|자아|존중/g),
  '직업 조사': cue(/직업|일|산업|창업|직무/g),
  '정보 믿을 만한지 확인': cue(/정보|탐색|수집|매체|자료/g),
  '새로 시도해 보기': cue(/체험|경험|변화|도전|실천|참여|창의/g, false),
  '선택지 비교와 결정': cue(/의사결정|결정|선택|대안|진학|고등학교|경로/g),
  '계획 세우고 실천': cue(/계획|실천|목표|준비|관리|설계|수립/g),
  // 음악
  '노래·연주로 느낌 표현하기': cue(/연주|노래|부르|표현|가창/g),
  '합주·합창에서 소리 맞추기': cue(/연주|노래|합창|합주|협력|함께|어울/g),
  '곡 만들기와 바꾸기': cue(/창작|만들|바꾸|작곡|만든/g),
  '음악 듣고 분석하기': cue(/듣|감상|비평|특징|분석/g),
  '악보 읽고 연습 계획하기': cue(/연주|노래|연습|기초|기능|악보|주법/g),
  '서로의 연주를 듣고 말해 주기': cue(/연주|노래|발표|평가|비평|공유|소감|성찰|점검/g),
  // 미술
  '주제와 아이디어 정하기': cue(/주제|발상|아이디어|구상|탐색|의도|느낌/g, false),
  '재료·기법 실험하기': cue(/재료|기법|매체|조형|표현 방법|표현 과정|용구/g),
  '작품 다듬기': cue(/표현|제작|작품|점검|과정|완성|조형/g, false),
  '작품 감상하고 말하기': cue(/감상|비평|작품|해석|미술사|시대|맥락/g),
  '디자인으로 문제 해결하기': cue(/디자인|문제|생활|융합|환경|시각|소통/g),
  '서로의 작품 나누기': cue(/전시|공유|존중|의견|작품|소통|평가|비평/g),
  // 체육
  '기능을 익히고 높이기': cue(/기능|동작|수행|기술|체력|기초|익/g, false),
  '경기 전략 짜고 바꾸기': cue(/전략|경기|스포츠|방법|영역형|네트형|필드형|동작형|기록형|투기/g),
  '팀에서 역할 해내기': cue(/협력|팀|경기|역할|공동체|배려|영역형|필드형|네트형/g),
  '표현 활동으로 나타내기': cue(/표현|무용|춤|창작|리듬|작품/g),
  '건강한 생활 실천': cue(/건강|체력|운동|생활|습관|관리|신체활동/g),
  '격려와 안전': cue(/안전|배려|존중|공정|예절|위험|스포츠맨|생태/g),
};

const standardsOf = (p: PickedUnit): Standard[] => {
  const on = p.unit.standards.filter((s) => p.codes?.includes(s.code));
  return on.length ? on : p.unit.standards;
};
const textOfUnit = (u: Unit, standards: readonly Standard[], activity: string): string => [u.area, u.name, ...standards.map((s) => s.text), activity].join(' ');

/** 이 단원에서 이 역량이 드러나기 쉬운 정도. 드러나기 어려우면 음수 */
export function pairScore(competency: string, unitText: string): number {
  const c = CUES[normalize(competency)];
  if (!c) return 0;
  const n = new Set(unitText.match(c.cue) ?? []).size;
  return n ? Math.min(n, 3) : c.need ? -10 : 0;
}

/**
 * 문항마다 역량과 단원을 짝지음. 고른 단원을 빠짐없이 쓰고, 역량이 남아 있으면 되풀이하지 않고, 드러나기 어려운 짝을 피함.
 * 같은 것을 고르면 늘 같은 짝이 나옴.
 */
export function planUnitSlots(input: UnitQuestionsInput, bias: (competency: CompetencyItem) => number = () => 0): UnitSlot[] {
  const units = input.units.filter((u) => u.unit.standards.length);
  const comps = input.competencies;
  if (!units.length || !comps.length) return [];
  const count = Math.max(input.count ?? UNIT_QUESTION_COUNT, units.length);
  // 단원마다 하나씩 돌아가며 나눔. 한 단원이 여러 문항을 맡으면 성취기준을 나눠 가짐
  const seats = Array.from({ length: count }, (_, i) => ({ p: units[i % units.length]!, turn: Math.floor(i / units.length) }));
  const shares = units.map((_, u) => seats.filter((s) => s.p === units[u]).length);
  const slots = seats.map(({ p, turn }) => {
    const all = standardsOf(p);
    const n = shares[units.indexOf(p)]!;
    const mine = all.length >= n ? all.filter((_, i) => Math.floor((i * n) / all.length) === turn) : [all[turn % all.length]!];
    return { p, standards: mine, activity: normalize(p.activity ?? '') };
  });
  const score = slots.map((s) => {
    const own = textOfUnit(s.p.unit, s.standards, s.activity);
    return comps.map((c) => pairScore(c.competency, own) + bias(c));
  });
  // 역량을 되풀이하지 않는 짝 가운데 점수 합이 가장 큰 것(역량이 모자라면 한 바퀴 쓴 뒤 다시 씀)
  let best: { sum: number; pick: number[] } = { sum: -Infinity, pick: [] };
  const used = comps.map(() => 0);
  const walk = (i: number, sum: number, pick: number[]): void => {
    if (i === slots.length) {
      if (sum > best.sum) best = { sum, pick: [...pick] };
      return;
    }
    if (sum + (slots.length - i) * 9 <= best.sum) return;
    const least = Math.min(...used);
    comps.forEach((_, c) => {
      if (used[c]! > least) return;
      used[c]!++;
      walk(i + 1, sum + score[i]![c]!, [...pick, c]);
      used[c]!--;
    });
  };
  walk(0, 0, []);
  return slots.map((s, i) => ({ no: i + 1, competency: comps[best.pick[i]!]!, unit: s.p.unit, standards: s.standards, activity: s.activity, focus: FOCUSES[i % FOCUSES.length]! }));
}

// ───────── AI 일 ─────────

export interface UnitQuestionDraft {
  no: number;
  pick: string;
  options: string[];
  write: string;
  example: string;
}
export interface UnitQuestionsOutput { items: UnitQuestionDraft[] }
export interface UnitQuestionsTaskInput {
  subject: string;
  grade?: 1 | 2 | 3;
  slots: readonly UnitSlot[];
  /** 다시 쓸 때: 앞에 쓴 것과 걸린 이유 */
  redo?: { draft: UnitQuestionDraft | null; problems: string[]; no: number }[];
}

export const NONE_OPTION = '해당 없음';
const OPTION_COUNT = 4;

/** 활동 문항의 공통 보기. 한 일 체크 대신, 그 활동에서 가장 기억에 남는 쪽을 하나 고른다. */
const FRAME_OPTIONS = ['새로 배운 점', '그때 느낀 점', '새로 발견한 것', '중요하다고 생각한 것'] as const;

/**
 * 모든 과목이 쓰는 활동 문항 틀. 과목 내용은 활동 이름에서 오고, 문항 글은 과목마다 따로 쓰지 않는다.
 * 고르기는 그 활동에서 가장 기억에 남는 쪽 하나, 쓰기는 배운 점·느낀 점·발견한 것·중요하다고 생각한 것이다.
 */
export function activityFrame(activity: string): Omit<UnitQuestionDraft, 'no'> {
  const name = activity.trim();
  return {
    pick: `${name} 활동에서 가장 기억에 남는 것은 무엇인가요?`,
    options: [...FRAME_OPTIONS],
    write: `${name} 활동에서 배운 점과 느낀 점, 발견한 것, 중요하다고 생각한 것을 써 주세요.`,
    example: `${name}에서는 표를 만들어 순서를 적는 법을 배웠어요. 중간에는 잘 모르겠다고 느꼈고, 친구와 다른 칸이 하나 있다는 걸 알았어요. 그 칸을 다시 보는 일이 중요하다고 생각했어요.`,
  };
}

/** 쓴 내용이 그 활동의 공통 틀과 같은지. 활동 이름이 없으면 틀이 아님 */
export function isActivityFrame(d: Pick<UnitQuestionDraft, 'pick' | 'options' | 'write' | 'example'>, activity: string): boolean {
  if (!activity.trim()) return false;
  const f = activityFrame(activity);
  return d.pick === f.pick && d.write === f.write && d.example === f.example
    && d.options.length === f.options.length && d.options.every((o, i) => o === f.options[i]);
}

/** 해설은 배우는 내용이 더 드러나는 데까지만 보냄 */
const NOTE_CHARS = 350;
const renderSlot = (s: UnitSlot): string => [
  `### ${s.no}번 문항: ${s.competency.competency} × ${s.unit.name}`,
  `- 이 역량이 보이는 행동의 예: ${s.competency.choice.options.filter((o) => o !== NONE_OPTION).join(' / ')}`,
  `- 쓰기 질문이 묻는 일: ${FOCUS_TEXT[s.focus]}`,
  `- 단원에서 배우는 것: ${s.standards.map((x) => x.text).join(' ')}`,
  ...s.standards.filter((x) => x.note).map((x) => `- 해설: ${x.note!.slice(0, NOTE_CHARS)}`),
  s.activity ? `- 수업에서 실제로 한 활동: ${s.activity}` : '- 수업에서 실제로 한 활동: (선생님이 적지 않음)',
].filter(Boolean).join('\n');

export const unitQuestionsTask: TaskDef<UnitQuestionsTaskInput, UnitQuestionsOutput> = {
  name: 'unitQuestions',
  prefix: '',
  retryOnCheck: 0,
  clean: (o) => ({
    items: o.items.map((x) => ({
      ...x,
      pick: plainWords(normalize(x.pick), true),
      options: x.options.map((t) => plainWords(normalize(t), true).replace(/\.$/, '')),
      write: plainWords(normalize(x.write), true),
      example: plainWords(normalize(x.example), true),
    })),
  }),
  build: (input) => ({
    effort: 'medium',
    maxTokens: 6000,
    schema: obj({
      items: { type: 'array', items: obj({ no: int, pick: str, options: { type: 'array', items: str, minItems: OPTION_COUNT, maxItems: OPTION_COUNT }, write: str, example: str }) },
    }),
    system: `# 작업: 수업을 떠올리게 하는 설문 문항 만들기

중학교 ${input.subject} 선생님이 학기 말에 학생에게 돌릴 설문이다. 선생님은 학생의 답을 읽고 그 학생만의 기록을 쓴다. 그래서 답에 그 학생이 실제로 다룬 것과 그때의 판단이 단원 내용과 함께 나와야 한다. 「열심히 했다」, 「재미있었다」만 나오는 문항은 쓸모가 없다.

문항마다 역량과 단원이 정해져 있다. 짝은 바꾸지 않고 내용만 쓴다. 역량 이름은 문항에 그대로 쓰지 않고, 그 역량이 그 단원에서 어떤 행동으로 나타나는지를 묻는다.

- pick(고르기 질문): 그 단원의 어느 대목에서 한 일을 고르게 하는 짧은 질문. 단원에서 배우는 말이 들어간다. 여러 개를 고를 수 있다. 70자 안.
- options(보기 ${OPTION_COUNT}개): 그 대목에서 학생들이 저마다 다르게 했을 법한 행동. 네 개가 서로 다른 방법이어야 하고, 어느 것도 정답이나 오답처럼 보이지 않는다. 식, 물질, 글자, 자료처럼 그 단원에서 다루는 것이 보기 안에 들어간다. 「~해서 확인함」처럼 무엇을 어떻게 했는지가 보이게 쓰고, 실제로 틀린 방법이나 말이 안 되는 방법은 넣지 않는다. 다른 단원에 옮겨 놓으면 말이 안 되어야 좋은 보기다. 「~함」, 「~해 봄」으로 끝내고 35자 안으로 쓴다. 「${NONE_OPTION}」은 따로 붙으므로 쓰지 않는다.
- write(쓰기 질문): 고른 일을 자세히 쓰게 하는 질문. 문항마다 정해 준 「쓰기 질문이 묻는 일」의 세 가지를 자연스럽게 이어 한 번에 묻는다. 무엇을 다루었는지는 어떤 식, 어떤 물질, 어떤 글자처럼 짚어 묻는다. 두 문장, 50~120자. 한 문장에서 묻는 것은 둘까지로 하고 꾸밈말을 뺀다. 그 단원에서 정말 막히거나 고르거나 생각이 달라질 만한 자리를 짚어 주고, 「내가 ~한 ~은 무엇이었고」 같은 첫머리를 문항마다 되풀이하지 않는다. 쓰는 말은 중학생이 한 번 읽고 바로 그때를 떠올릴 만큼 쉽게 한다.
- example(답의 예): 중학생이 쓴 듯한 두세 문장, 「~했어요」 말투, 60~140자. 그 단원의 실제 내용(식과 값, 물질과 변화, 글자와 뜻)을 넣고 세 가지에 모두 답한다. 내용은 교과서에 비추어 틀림이 없어야 한다. 쓰기 전에 값과 뜻을 하나씩 확인하고, 확실하지 않거나 교과서마다 답이 갈리는 예(짜임이나 갈래를 다르게 보는 낱말, 해석이 나뉘는 사건)는 버리고 누구나 같은 답을 하는 예를 쓴다. 질문의 말을 되풀이하지 않는다.

지킬 것
- 활동 이름이 있는 문항은 여기서 만들지 않는다. 그 문항은 활동 이름이 들어간 공통 틀로 코드가 넣는다. 학생은 그 활동에서 가장 기억에 남는 쪽을 하나 고르고, 배운 점과 느낀 점, 발견한 것, 중요하다고 생각한 것을 쓴다.
- 지식을 시험하는 문제(뜻을 쓰시오, 값을 구하시오)와 소감을 묻는 질문(느낀 점, 재미있었던 점)을 내지 않는다. 이 금지는 활동 이름이 없어 여기서 만드는 문항에만 해당한다.
- 활동을 적지 않은 단원은 어떤 실험이나 발표, 모둠 활동을 했다고 단정하지 않는다. 누구나 했을 일(문제를 풂, 그려 봄, 읽고 풀이함)로 묻고, 있었는지 모르는 활동은 「했다면」으로 연다. 활동을 적은 단원은 그 활동의 장면으로 묻는다.
- 학교 수업 안에서 한 일만 묻는다. 집, 가족, 뉴스, 영상에서 본 일은 묻지 않는다. 이름, 연락처, 점수를 적게 하지 않는다.
- 여러 개 고를 수 있다는 안내는 화면에 따로 나오므로 쓰지 않는다.
- 학생에게는 「나」를 주어로 쉬운 높임말로 묻는다(「무엇을 했나요?」, 「써 주세요」).
- 가운뎃점과 화살표 같은 기호, 별표를 쓰지 않는다. ${BANNED_NOTE}

보기(다른 과목. 짜임만 보고 내용은 옮기지 않는다)
- 역량 「만든 것 시험하고 고치기」 × 단원 「구조물의 튼튼함」, 활동: 종이 다리 만들기
- pick: 종이 다리가 무게를 버티게 하려고 내가 한 일은 무엇인가요?
- options: 종이를 물결 모양으로 접어 상판을 만듦 / 다리 기둥 사이 거리를 좁혀 봄 / 추를 하나씩 올리며 휘는 곳을 표시함 / 이음매에 삼각형 받침을 덧댐
- write: 내가 만든 종이 다리는 어떤 모양이었고, 추를 올렸을 때 어디가 먼저 휘거나 무너졌나요? 그 자리를 어떻게 바꾸었고, 바꾼 뒤에는 추를 몇 개까지 버텼는지도 써 주세요.
- example: 처음에는 종이를 평평하게 깔았는데 추 세 개에서 가운데가 꺾였어요. 상판을 물결 모양으로 접어 다시 올렸더니 아홉 개까지 버텼어요.

items에 정해진 번호를 그대로 붙여 하나씩 넣는다.`,
    user: [
      `## 과목\n중학교${input.grade ? ` ${input.grade}학년` : ''} ${input.subject}`,
      `## 만들 문항\n${input.slots.map(renderSlot).join('\n\n')}`,
      input.redo?.length
        ? `## 다시 쓸 이유(걸린 곳을 고쳐 문항 전체를 새로 씀)\n${input.redo.map((r) => `### ${r.no}번\n${r.draft ? `앞에 쓴 것: ${JSON.stringify({ pick: r.draft.pick, options: r.draft.options, write: r.draft.write, example: r.draft.example })}\n` : ''}${r.problems.map((p) => `- ${p}`).join('\n')}`).join('\n\n')}`
        : '',
    ].filter(Boolean).join('\n\n'),
  }),
};

// ───────── 코드 검사 ─────────

/** 어느 단원에나 붙는 말. 이것만으로 된 보기나 질문은 단원과 엮인 것이 아님(앞 두 글자로 봄) */
const PLAIN = new Set(('그림 표로 표를 문제 친구 풀이 방법 이유 설명 비교 확인 다시 직접 정리 내용 활동 수업 단원 결과 생각 의견 질문 선생 자료 찾아 찾음 해봄 만들 만듦 바꾸 바꿔 바꿈 나누 나눔 고침 고쳐 알게 '
  + '모둠 짝과 짝에 공책 교과 여러 다른 같은 새로 처음 마지 스스 먼저 나중 하나 하나 여럿 어떤 무엇 어떻 어디 막혔 막힌 예상 달랐 해결 적용 적어 적음 써서 써봄 쓰고 표시 중요 핵심 기억 이해 과정 순서 차례 '
  + '했나 한일 내가 나의 우리 때는 때에 그때 있었 써주 주세 가장 많이 조금 자세 함께 배운 배우 공부 익힌 사용 활용 이용 조사 발표 토의 작성 완성 시도 도전 노력 집중 계획 검토 점검 살펴 물어 물음 들음 읽음 읽고 따져 봄 함 보고 보며 하며 하여 해서 '
  + '것을 것이 것은 것에 부분 점을 점이 점은 일을 일은 일이 일이').split(' '));
/** 성취기준에서 뺄 말(어느 성취기준에나 나옴) */
const STANDARD_PLAIN = /^(?:이해|설명|활용|해결|문제|이를|다양|표현|통해|대한|대해|수행|태도|기른|기르|바르|방법|의미|개념|내용|여러|가지|과정|관계|특징|특성|비교|분석|탐구|파악|구별|구분|실천|참여|중요|필요|적절|효과|사용|이용|일상|생활|사례|찾아|있음|있다|한다|알고|인식|제시|평가|고려|바탕|자신|공동|관점|가치|미래|사회|기초|기본|원리|종류|상황|맥락|역할|영향|변화|때문|따라|위한|위해|서로|함께|과학의|유용|읽고|읽는|쓰고|뜻을|뜻과|사이|경우)/;
const JOSA = /(?:으로써|으로|에서|에게|부터|까지|이나|이며|하고|하는|하여|되는|된|들의|들을|들이|들|의|을|를|은|는|이|가|와|과|로|에|도|만)$/;

/** 단원의 낱말: 단원 이름과 성취기준, 적은 활동에서 뽑음 */
export function unitTerms(slot: Pick<UnitSlot, 'unit' | 'standards' | 'activity'>): string[] {
  const out = new Set<string>();
  for (const w of textOfUnit(slot.unit, slot.standards, slot.activity).split(/[\s,.·⋅‘’'"()[\]÷×/]+/)) {
    const t = w.length > 2 ? w.replace(JOSA, '') : w;
    // 「설명할」, 「그릴」처럼 하는 일만 말하는 낱말은 뺌
    if (t.length < 2 || STANDARD_PLAIN.test(t) || /(?:할|될|는|던|ㄹ|한다|하고|있다)$/.test(t)) continue;
    out.add(t);
  }
  return [...out];
}
const flat = (s: string): string => s.replace(/\s+/g, '');
const hasTerm = (s: string, terms: readonly string[]): boolean => terms.some((t) => flat(s).includes(flat(t)));
/** 어느 단원에 옮겨도 말이 되는 글인지 */
const isPlain = (s: string): boolean => words(s).every((w) => PLAIN.has(w.slice(0, 2)) || w.length < 2);

const OUTSIDE = /(?<![가-힣])집에서|가족|부모|엄마|아빠|뉴스|유튜브|텔레비전|학원|인터넷에서 본|주말에/g;
const PRIVATE = /이름을 (?:쓰|적)|학번|전화번호|연락처|주소를|몇 점|점수를|등급/g;
const FEELING = /느낀 점|느낌을|소감|재미있었|좋았던|인상 깊|기분/;
const QUIZ = /구하시오|쓰시오|고르시오|설명하시오|정답|옳은 것|맞는 것은|뜻은 무엇|이란 무엇|무엇이라고 하/;
/** 선생님이 적지 않은 활동을 했다고 못 박는 말(「했다면」은 괜찮음) */
const ASSERTED = /(실험|발표|토의|토론|모둠 활동|조사|게임|역할극|만들기)(?:을|를)?\s*(?:할 때|하면서|하며|에서|했을 때|한 뒤|시간에|활동에서)/;
const SYMBOLS = /[·･→*#]|「|」/;

const CHANGED = /바꾸|바꿔|바꿨|바꾼|바뀌|고쳤|고치|고쳐|고친|다시|다르게|새로|해결|풀었|풀어|다른 (?:방법|말|식|글자)|그때|그 뒤|그다음|어떻게 (?:정|확인|알아)/;
const FOCUS_CHECK: Record<Focus, [RegExp, string][]> = {
  stuck: [
    [/막혔|막힌|막히|헷갈|다르게 (?:나|보|줄|그려)|걸리|놓친|실수|고민|어느 (?:부분|단계|곳)|예상|생각과 (?:달|다)|어려웠|안 (?:맞|되|풀|나)|달랐|틀렸|틀린|어긋|어색|애매|망설|힘들|잘못|(?:맞|풀리|나오|보이|떠오르)지 않|못 /, '어디서 막혔거나 예상과 달랐는지를'],
    [CHANGED, '무엇을 바꿔 보았는지를'],
  ],
  choice: [[/고른|골랐|고르|선택|정한|정했|택한|택했/, '무엇을 골랐는지를'], [/이유|왜|[을를] 보고|어떤 점|때문|근거로|덕분/, '고른 이유를(「무엇을 보고 골랐는지」)']],
  change: [[/처음|원래|전에는|예전|배우기 전|하기 전/, '처음 생각을(「처음에는 어떻게 생각했는지」)'], [/달라|바뀌|바꾸|바꿨|바뀐|고쳤|고치|지금은|이제/, '생각이 어떻게 달라졌는지를']],
};

const MARK = /[·･→*#「」]/;

/** 공통 틀은 느낀 점을 묻고 단원마다 같은 뼈대라, 한 일·초점·비슷함 검사는 건너뛴다. 금지어·학교 밖·개인 정보·이름에 없는 기호는 그대로 본다. */
function frameProblems(d: UnitQuestionDraft, activity: string): string[] {
  const p: string[] = [];
  const all: [string, string][] = [['고르기 질문', d.pick], ...d.options.map((o, i): [string, string] => [`보기 ${i + 1}`, o]), ['쓰기 질문', d.write], ['답의 예', d.example]];
  for (const [name, s] of all) {
    if (!s.trim()) p.push(`${name}이 비어 있음`);
    if (hasBanned(s)) p.push(`${name}에 쓰지 않는 말이 있음`);
    const outside = s.match(OUTSIDE)?.find((w) => !activity.includes(w));
    if (outside) p.push(`${name}: 학교 밖의 일(「${outside}」)은 묻지 않음`);
    if (s.match(PRIVATE)?.some((w) => !activity.includes(w))) p.push(`${name}: 개인 정보나 점수를 적게 하지 않음`);
    const sym = s.match(MARK)?.[0];
    if (sym && !activity.includes(sym)) p.push(`${name}: 기호 「${sym}」를 쓰지 않음`);
  }
  for (const [name, s] of [['고르기 질문', d.pick], ['쓰기 질문', d.write]] as const) {
    if (QUIZ.test(s)) p.push(`${name}: 지식을 시험하는 문제가 아니라 수업을 돌아보게 물을 것`);
  }
  const options = d.options.filter((o) => o.trim());
  if (options.length !== OPTION_COUNT) p.push(`보기는 ${OPTION_COUNT}개여야 함`);
  options.forEach((o, i) => {
    if (flat(o) === flat(NONE_OPTION)) p.push(`「${NONE_OPTION}」은 쓰지 않음(따로 붙음)`);
    if (o.length > 42) p.push(`보기 ${i + 1}이 김(${o.length}자, 35자 안으로)`);
  });
  if (d.pick.length > 85) p.push(`고르기 질문이 김(${d.pick.length}자, 70자 안으로)`);
  if (d.write.length < 40 || d.write.length > 150) p.push(`쓰기 질문 길이 ${d.write.length}자(50~120자로)`);
  if (d.example.length < 50 || d.example.length > 180) p.push(`답의 예 길이 ${d.example.length}자(60~140자로)`);
  const n = splitSentences(d.example).length;
  if (n < 2 || n > 4) p.push(`답의 예는 두세 문장으로(지금 ${n}문장)`);
  return p;
}

/** 문항 하나에서 걸린 곳. 없으면 빈 목록 */
export function unitQuestionProblems(d: UnitQuestionDraft, slot: UnitSlot, others: readonly UnitQuestionDraft[] = []): string[] {
  if (slot.activity && isActivityFrame(d, slot.activity)) return frameProblems(d, slot.activity);
  const p: string[] = [];
  const terms = unitTerms(slot);
  const some = terms.slice(0, 6).join(', ');
  const all: [string, string][] = [['고르기 질문', d.pick], ...d.options.map((o, i): [string, string] => [`보기 ${i + 1}`, o]), ['쓰기 질문', d.write], ['답의 예', d.example]];
  for (const [name, s] of all) {
    if (!s.trim()) p.push(`${name}이 비어 있음`);
    if (hasBanned(s)) p.push(`${name}에 쓰지 않는 말이 있음`);
    // 활동 이름에 있는 낱말(텔레비전 뉴스 비교하기, 가족 이야기 읽기)은 수업에서 다룬 자료이므로 막지 않음
    const outside = s.match(OUTSIDE)?.find((w) => !slot.activity.includes(w));
    if (outside) p.push(`${name}: 학교 밖의 일(「${outside}」)은 묻지 않음`);
    // 별의 등급처럼 활동 이름에 있는 낱말은 개인의 등급이 아님
    if (s.match(PRIVATE)?.some((w) => !slot.activity.includes(w))) p.push(`${name}: 개인 정보나 점수를 적게 하지 않음`);
    if (SYMBOLS.test(s)) p.push(`${name}: 기호 「${SYMBOLS.exec(s)![0]}」를 쓰지 않음`);
  }
  for (const [name, s] of [['고르기 질문', d.pick], ['쓰기 질문', d.write]] as const) {
    if (FEELING.test(s)) p.push(`${name}: 소감을 묻지 말고 한 일을 물을 것`);
    if (QUIZ.test(s)) p.push(`${name}: 지식을 시험하는 문제가 아니라 한 일을 물을 것`);
    if (!hasTerm(s, terms) && isPlain(s)) p.push(`${name}: 어느 단원에나 쓸 수 있음. 단원의 말(${some})로 물을 것`);
    if (!slot.activity) {
      const m = ASSERTED.exec(s);
      if (m && !slot.standards.some((x) => x.text.includes(m[1]!))) p.push(`${name}: 선생님이 적지 않은 활동(${m[1]})을 했다고 단정함. 누구나 했을 일로 묻거나 「했다면」으로 열 것`);
    }
  }
  if (!hasTerm(`${d.pick} ${d.write} ${d.options.join(' ')}`, terms)) p.push(`질문과 보기에 단원의 말이 없음(${some})`);
  if (!hasTerm(`${d.options.join(' ')} ${d.example}`, terms) && isPlain(d.example)) p.push(`보기와 답의 예에 단원 내용이 없음(${some})`);
  const options = d.options.filter((o) => o.trim());
  if (options.length !== OPTION_COUNT) p.push(`보기는 ${OPTION_COUNT}개여야 함`);
  const plain = options.filter((o) => !hasTerm(o, terms) && isPlain(o));
  if (plain.length) p.push(`어느 단원에나 쓸 수 있는 보기: ${plain.join(' / ')}`);
  options.forEach((o, i) => {
    if (flat(o) === flat(NONE_OPTION)) p.push(`「${NONE_OPTION}」은 쓰지 않음(따로 붙음)`);
    const twin = options.slice(0, i).find((x) => flat(x) === flat(o) || wordSimilarity(x, o) >= 0.75);
    if (twin) p.push(`거의 같은 보기: ${twin} / ${o}`);
    if (o.length > 42) p.push(`보기 ${i + 1}이 김(${o.length}자, 35자 안으로)`);
  });
  if (d.pick.length > 85) p.push(`고르기 질문이 김(${d.pick.length}자, 70자 안으로)`);
  if (d.write.length < 40 || d.write.length > 150) p.push(`쓰기 질문 길이 ${d.write.length}자(50~120자로)`);
  const wrong = FOCUS_CHECK[slot.focus].find(([re]) => !re.test(d.write));
  if (wrong) p.push(`쓰기 질문이 ${wrong[1]} 묻지 않음`);
  if (slot.focus !== 'stuck' && /막혔|막힌|막히|헷갈/.test(d.write)) p.push('이 문항은 막힌 일을 묻는 문항이 아님. 정해 준 일을 물을 것');
  if (d.example.length < 50 || d.example.length > 180) p.push(`답의 예 길이 ${d.example.length}자(60~140자로)`);
  const n = splitSentences(d.example).length;
  if (n < 2 || n > 4) p.push(`답의 예는 두세 문장으로(지금 ${n}문장)`);
  if (wordSimilarity(d.example, d.write) >= 0.4) p.push('답의 예가 질문의 말을 되풀이함');
  for (const o of others) {
    if (flat(o.pick) === flat(d.pick) || wordSimilarity(o.write, d.write) >= 0.6) p.push(`${o.no}번 문항과 질문이 거의 같음. 다른 틀로 물을 것`);
  }
  return p;
}

// ───────── 한 번에 만들기 ─────────

export interface UnitQuestionsResult {
  items: SurveyItem[];
  /** 만들지 못해 지금 틀의 문항으로 채운 것 */
  replaced: { no: number; itemId: string; unitName: string; problems: string[] }[];
  /** 다시 쓴 문항 수 */
  rewritten: number;
}
export type UnitQuestionsRunner = (task: TaskDef<UnitQuestionsTaskInput, UnitQuestionsOutput>, input: UnitQuestionsTaskInput) => Promise<UnitQuestionsOutput>;

/** 짝과 쓴 내용으로 설문 문항을 만듦. 쓴 내용이 없으면 과목 틀의 문항 */
export const itemOf = (slot: UnitSlot, id: string, d: UnitQuestionDraft | null): SurveyItem => {
  const link = { id, competency: slot.competency.competency, unitId: slot.unit.id, codes: slot.standards.map((s) => s.code) };
  if (!d) {
    const { common: _, ...rest } = structuredClone(slot.competency);
    return { ...rest, ...link };
  }
  return {
    ...link,
    // 공통 틀은 가장 기억에 남는 쪽을 하나만 고른다. 한 일 체크(여러 개)가 아니다.
    choice: { question: d.pick, multiple: !isActivityFrame(d, slot.activity), options: [...d.options, NONE_OPTION] },
    write: { question: d.write },
    example: d.example,
    teacherHint: slot.activity ? `「${slot.unit.name}」 수업에서 실제로 한 활동에 맞춘 문항입니다.` : `「${slot.unit.name}」 단원에 맞춘 문항입니다. 수업에서 실제로 한 활동에 맞게 고쳐 주세요.`,
  };
};

export interface MakeOptions {
  /** 다시 쓰기가 실패했을 때 걸린 문항만 원래 문항으로 채우고 넘어갈 오류인지 */
  canRescue?: (err: unknown) => boolean;
  /** 걸린 문항을 다시 쓰는 횟수(기본 1) */
  rewrites?: number;
  /** 걸린 곳을 알림(만드는 틀을 손볼 때 봄) */
  onProblems?: (no: number, problems: string[]) => void;
  /** 코드 검사 뒤에 더 보는 검사(AI가 사실을 확인함). 문항 번호마다 걸린 곳. last면 더 고쳐 쓸 기회가 없으므로 사실이 틀린 것만 냄 */
  review?: (drafts: UnitQuestionDraft[], slots: readonly UnitSlot[], last: boolean) => Promise<Map<number, string[]>>;
}

/** 짝마다 문항을 만듦. 보통 한 번 부르고, 걸린 문항이 있을 때만 그것만 추려 다시 부름. 첫 호출이 실패하면 그대로 던짐 */
export async function writeUnitQuestions(
  run: UnitQuestionsRunner, input: { subject: string; grade?: 1 | 2 | 3; slots: readonly UnitSlot[] }, opts: MakeOptions = {},
): Promise<UnitQuestionsResult> {
  const { slots } = input;
  const common = { subject: input.subject, ...(input.grade ? { grade: input.grade } : {}) };
  const got = new Map<number, UnitQuestionDraft>();
  const bad = new Map<number, string[]>();
  // 활동 이름이 있으면 모델을 부르지 않고 공통 틀을 넣는다. 이름이 없는 단원만 예전처럼 만든다.
  for (const s of slots) {
    if (s.activity.trim()) got.set(s.no, { no: s.no, ...activityFrame(s.activity) });
    else bad.set(s.no, ['문항이 오지 않음']);
  }
  const take = async (out: UnitQuestionsOutput, asked: readonly UnitSlot[], last: boolean): Promise<void> => {
    for (const s of asked) {
      const d = out.items.find((x) => x.no === s.no);
      if (!d) continue;
      got.set(s.no, d);
      const others = [...got.values()].filter((x) => x.no !== s.no && !bad.has(x.no));
      const p = unitQuestionProblems(d, s, others);
      if (p.length) bad.set(s.no, p);
      else bad.delete(s.no);
    }
    const ok = asked.filter((s) => !bad.has(s.no));
    if (opts.review && ok.length) for (const [no, p] of await opts.review(ok.map((s) => got.get(s.no)!), ok, last)) if (p.length) bad.set(no, p);
  };
  const tell = (): void => bad.forEach((p, no) => opts.onProblems?.(no, p));
  const rewrites = opts.rewrites ?? 1;
  const first = slots.filter((s) => bad.has(s.no));
  if (first.length) await take(await run(unitQuestionsTask, { ...common, slots: first }), first, rewrites === 0);
  tell();
  const again = new Set<number>();
  for (let i = 0; i < rewrites && bad.size; i++) {
    const asked = slots.filter((s) => bad.has(s.no));
    asked.forEach((s) => again.add(s.no));
    const redo = asked.map((s) => ({ no: s.no, draft: got.get(s.no) ?? null, problems: bad.get(s.no)! }));
    try {
      await take(await run(unitQuestionsTask, { ...common, slots: asked, redo }), asked, i === rewrites - 1);
      tell();
    } catch (err) {
      if (!opts.canRescue?.(err)) throw err;
      break;
    }
  }
  const prefix = slots[0]?.competency.id.replace(/-\d+$/, '') || 'item';
  const replaced: UnitQuestionsResult['replaced'] = [];
  const items = slots.map((s) => {
    const p = bad.get(s.no);
    const item = itemOf(s, `${prefix}-unit-${s.no}`, p ? null : got.get(s.no)!);
    if (p) replaced.push({ no: s.no, itemId: item.id, unitName: s.unit.name, problems: p });
    return item;
  });
  return { items, replaced, rewritten: again.size };
}

/** 짝을 정하고 바로 만듦 */
export async function makeUnitQuestions(run: UnitQuestionsRunner, input: UnitQuestionsInput, opts: MakeOptions = {}): Promise<UnitQuestionsResult> {
  const slots = planUnitSlots(input);
  if (!slots.length) throw new Error('단원을 하나 이상 골라 주세요.');
  return writeUnitQuestions(run, { subject: input.subject, ...(input.grade ? { grade: input.grade } : {}), slots }, opts);
}

// ───────── 사실 확인 ─────────

export interface UnitReviewInput { subject: string; slots: readonly UnitSlot[]; drafts: readonly UnitQuestionDraft[] }
export interface UnitReviewOutput { items: { no: number; facts: string; problems: { kind: 'fact' | 'fit'; text: string }[] }[] }

/** 문항마다 걸린 곳. 마지막 회차에는 사실이 틀린 것만 막음(쓸모에 대한 지적은 볼 때마다 새로 나와 끝나지 않음) */
export const reviewProblems = (out: UnitReviewOutput, last: boolean): Map<number, string[]> =>
  new Map(out.items.map((x) => [x.no, x.problems.filter((p) => !last || p.kind === 'fact').map((p) => p.text)]));

export const unitQuestionReviewTask: TaskDef<UnitReviewInput, UnitReviewOutput> = {
  name: 'unitQuestionReview',
  prefix: '',
  retryOnCheck: 1,
  build: (input) => ({
    effort: 'medium',
    maxTokens: 6000,
    schema: obj({ items: { type: 'array', items: obj({ no: int, facts: str, problems: { type: 'array', items: obj({ kind: { type: 'string', enum: ['fact', 'fit'] }, text: str }) } }) } }),
    system: `# 작업: 설문 문항의 사실과 쓸모 확인

중학교 ${input.subject} 수업을 돌아보게 하는 설문 문항이다. 다른 사람이 쓴 것을 처음 보는 ${input.subject} 교사의 눈으로 하나씩 확인한다. 이 문항은 여러 학교의 선생님이 고치지 않고 그대로 쓴다.

문항마다 facts에 보기와 답의 예에 나온 사실을 하나씩 다시 따진 결과를 짧게 적는다(식은 직접 계산하고, 글자와 인용은 원문과 뜻을 확인하고, 현상과 연도는 교과서에 비추어 본다). 그다음 problems에 아래에 걸리는 것만 적는다. 없으면 빈 배열로 둔다.

- 틀린 사실: 계산, 뜻, 현상, 인용, 연도, 작가나 작품이 틀림. 교과서마다 답이 갈리는 예. 중학교에서 다루지 않는 내용. 학생이 실제로 겪을 수 없는 결과.
- 보기가 사실은 틀린 방법이거나, 네 개 가운데 둘이 같은 행동이거나, 하나만 정답처럼 보임.
- 답의 예가 질문이 물은 것 가운데 하나에 답하지 않음. 원인과 바꾼 방법, 고른 이유와 결과가 이어지지 않음.
- 중학생이 한 번 읽고 무엇을 쓸지 알 수 없는 질문. 우리말이 어색하거나 앞뒤가 맞지 않는 문장.
- 어느 단원에나 쓸 수 있는 문항.

취향이나 더 좋게 바꿀 만한 점은 적지 않는다. kind는 틀린 사실이면 fact, 나머지는 fit이다. text에는 어디가 왜 틀렸고 무엇이 맞는지까지 한 문장으로 적는다. ${BANNED_NOTE}`,
    user: `## 문항\n${input.slots.map((s) => {
      const d = input.drafts.find((x) => x.no === s.no)!;
      return `### ${s.no}번: ${s.competency.competency} × ${s.unit.name}\n- 배우는 것: ${s.standards.map((x) => x.text).join(' ')}\n- 쓰기 질문이 물어야 할 일(이미 정한 것이므로 바꾸라고 하지 않음): ${FOCUS_TEXT[s.focus]}\n- 고르기 질문: ${d.pick}\n- 보기: ${d.options.join(' / ')}\n- 쓰기 질문: ${d.write}\n- 답의 예: ${d.example}`;
    }).join('\n\n')}`,
  }),
  check: (out, input) => input.slots.filter((s) => !out.items.some((x) => x.no === s.no)).map((s) => `${s.no}번 결과가 없음`),
};
