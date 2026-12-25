/**
 * 1층 공통 문장 품질 규칙표 및 검사기(C1~C4).
 * 모든 규칙은 「막음(block)/경고(warn)/허용」 맥락 조건으로 정의하며,
 * 나쁜 예 1개 + 좋은 예 3개를 함께 보유한다(좋은 예 3개가 모두 통과해야 block 유지).
 * 어미(예: ~느낌)·문장 길이 취향은 2층 말투(표현 월드컵) 영역이므로 여기서 막지 않는다.
 */
import { BANNED_BASIS, BANNED_EXAMPLE, BANNED_REASON, hasBanned } from './bannedWords';
import { findRatioColons, sentenceSpans } from './check';
import { spellingIssues } from './spelling';
import {
  findConceptConflicts,
  findSpacingInconsistencies,
  findTemplateRepeats,
  STANDARD_COMPOUND_SPACING,
  type ConceptConflict,
  type SpacingInconsistency,
  type TemplateRepeat,
} from './overlap';
import {
  CLASS_PAIR_MIN_DOCS,
  CLASS_PAIR_SHARE,
  classPairMinDocs,
  findClassJudgmentPairRepeats,
  JEOM_FRAME_RE,
  judgmentEndingPair,
  MAX_JEOM_COUNT,
  MAX_MOSEUP_COUNT,
  moseupFramedNos,
  repeatedJudgmentNounMatches,
  type ClassJudgmentPairRepeat,
  type JudgmentEndingPair,
} from './judgment';
import {
  findIntraDraftTermInconsistencies,
  fixResponseTypos,
  fixTextTypos,
  type TermInconsistency,
  type TypoFix,
} from './typo';

export {
  findConceptConflicts,
  findSpacingInconsistencies,
  findTemplateRepeats,
  findClassJudgmentPairRepeats,
  classPairMinDocs,
  judgmentEndingPair,
  CLASS_PAIR_MIN_DOCS,
  CLASS_PAIR_SHARE,
  findIntraDraftTermInconsistencies,
  fixResponseTypos,
  fixTextTypos,
  STANDARD_COMPOUND_SPACING,
  type ClassJudgmentPairRepeat,
  type ConceptConflict,
  type JudgmentEndingPair,
  type SpacingInconsistency,
  type TemplateRepeat,
  type TermInconsistency,
  type TypoFix,
};

export type QualityLevel = 'block' | 'warn';
export type QualityMethod = 'dictionary' | 'pattern' | 'compare';

export interface QualityIssue {
  id: string;
  level: QualityLevel;
  /** 1부터 시작하는 문장 번호 */
  sentenceNo: number;
  reason: string;
}

export interface QualityContext {
  samples?: string[];
  activities?: string[];
  /** 설문 문항 제목 목록(문항 문구 그대로 옮기기 검사용, 선택) */
  questionTexts?: string[];
  /** 학생 응답 문장 목록(문항·응답에 이미 나온 활동은 헛경고에서 뺌) */
  studentAnswers?: string[];
  /** 이 학생의 답. 답에 스스로 적은 활동은 목록에 없어도 묻지 않음 */
  answers?: string[];
}

export interface QualityRuleMatch {
  sentenceNo: number;
  reason: string;
}

export interface QualityRule {
  id: string;
  category: string;
  method: QualityMethod;
  level: QualityLevel;
  basis: string;
  badExample: string;
  goodExamples: readonly [string, string, string];
  /** 나쁜 예·좋은 예를 검사할 때 함께 줄 맥락(예: 교사가 체크한 활동). 없으면 맥락 없이 검사 */
  exampleContext?: QualityContext;
  detect: (sentences: readonly string[], text: string, ctx?: QualityContext) => QualityRuleMatch[];
}

/** checkQuality가 문장 번호를 매길 때 쓰는 자르기(초안 쪽에서 번호를 맞추려고 내보냄) */
export function splitSentences(text: string): string[] {
  return sentenceSpans(text)
    .map(({ start, end }) => text.slice(start, end).trim())
    .filter(Boolean);
}

// ───────── 공통 조사·어근 보조 ─────────

const TRAIL_PARTICLES_RE =
  /(?:에서는|으로는|에게는|까지는|부터는|에서|으로|에게|까지|부터|처럼|보다|에는|에도|과는|와는|이나|라는|이라고|라고|하고|은|는|이|가|을|를|의|에|와|과|로|도|만)$/;

const GENERIC_TOKENS = new Set([
  '단원', '내용', '개념', '원리', '과정', '학습', '수업', '학기', '과학', '생활', '일상', '뉴스',
  '현상', '문제', '관심', '분야', '진로', '생각', '이해', '느낌', '파악', '탐색', '해석', '연결',
  '관련', '처음', '이후', '경험', '사례', '활동', '통해', '대한', '함께', '여러', '다양', '배운',
  '다룬', '위해', '대해', '점차', '직접', '실제', '서로', '다른', '있는', '없는', '하는', '되는',
  '바탕', '중심', '부분', '방식', '방법', '이용', '활용', '설명', '정리', '확인', '관찰',
]);

function extractDomainStems(sentence: string): string[] {
  const toks = sentence.match(/[가-힣A-Za-z0-9]{2,}/g) ?? [];
  const out: string[] = [];
  for (const t of toks) {
    const stem = t.replace(TRAIL_PARTICLES_RE, '');
    if (stem.length >= 2 && !GENERIC_TOKENS.has(stem)) out.push(stem);
  }
  return out;
}

// ───────── 규칙별 탐지기 ─────────

const RELATIVE_TIME_RE =
  /(?<![가-힣])(?:올해|올겨울|올여름|올봄|올가을|작년|지난해|내년|요즘|최근|현재|지금|이번|앞으로|오늘|어제|내일|(?:1[0-2]|[1-9])월)(?=$|[^가-힣]|에|이|의|부터|까지|에도|에는|은|는|도|만|께|경|중|초|말)/g;

/** 「6월 민주 항쟁」 「10월 유신」 「3월 1일의 만세 운동」처럼 달이 역사 사건 이름에 든 것. 「6월에 발표함」, 「6월 환경 운동」은 시점임 */
const MONTH_EVENT_RE = new RegExp(
  '^\\s*(?:(?:민주|민주화|시민|사회주의|농민|학생|만세|군사)\\s*)*(?:항쟁|혁명|유신|봉기|의거|정변|참변|학살|(?<=만세\\s*|민주화\\s*)운동)'
  // 「5월 광주에서 발표함」은 시점임
  + '|^\\s*광주(?=의|를|\\s*(?:민주|시민|항쟁))'
  // 날짜까지 적은 것
  + '|^\\s*\\d{1,2}일(?:의|에)?\\s*(?:(?:일어난|있었던|벌어진|시작된|발표된|민주|민주화|시민|학생|만세|독립|남북|공동|군사)\\s*)*(?:항쟁|혁명|유신|봉기|의거|정변|참변|학살|운동|광복|해방|전쟁|사태|반란|쿠데타|선언|성명)',
);

/** 「7월 기온이 가장 낮음」, 「1월이 더운 남반구」처럼 기후 자료를 읽은 달. 「6월에 강수량을 조사함」은 시점임 */
const MONTH_DATA_RE = /^\s*(?:의\s*)?(?:월?평균\s*)?(?:기온|강수|기후|일조)/;
const CLIMATE_RE = /기후 그래프|기온 그래프|강수량|남반구|북반구|월별/;

/** 자리를 옮기는 「앞으로」. 움직임 말 앞에 꾸밈말 한 어절이 끼어도 됨(「앞으로 쭉 뻗음」). 「앞으로 나아갈 방향」, 「앞으로 뛰어난」, 「앞으로 차츰」은 아님 */
const FORWARD_MOVE_RE = /^\s*(?:(?:몸|상체|팔|다리|손|발|무게\s*중심|공)[을를]?\s*)?(?:[가-힣]+\s+)?(?:옮[기긴길김겨겼]|구르|굴[러렀림]|뛰(?!어난|어나)|뛴|뜀|나아(?!갈\s*(?:방향|길|바)|가(?:고자|야|려))|나가|나와|나온|내밀|내민|내디|내딛|뻗|밀[며고어었]|민\s|당[기긴김겨겼]|이동|움직|달리|달려|달린|달림|숙[이인임여였]|기울|기운|던[지진짐져졌]|패스|돌리|돌려|전진|걷|걸[어었]|걸음|점프|다가[가간감갔]|넘어[지진질짐져졌]|쓰러[지진질짐져졌]|쏠[리린릴림려렸]|튀)/;
/** 거리나 물건의 앞을 가리키는 「앞으로」의 앞말 */
const FORWARD_FROM_RE = /(?:^|\s)(?:(?:[가-힣\d.]+\s*)?(?:걸음|칸|미터|센티미터|뼘)|\d+\s*(?:m|cm)|(?:한|두|세|네)\s*발|골대|칠판|교탁|무대|네트|출발선|기준선|가슴|몸|상대)\s*$|(?:^|\s)(?:몸|상체|팔|두\s*팔|양팔|다리|손|발|고개|무릎|어깨|공|바통)[을를]\s*$/;

const RELATIVE_TIME_ALLOW_AFTER: Record<string, RegExp> = {
  이번: /^\s*(?:단원|활동|실험|수업|탐구|프로젝트|토론|발표|과제|실습|학습|학기)/,
  // 시점이 아니라 상태를 가리키는 쓰임: 「현재(의|는|로서)?」 뒤 두 어절 안에 평형·상태·구조 등(예: 「현재의 복사 평형 상태」)
  현재: /^(?:까지|(?:의|는|로서)?\s*(?:[^\s.]+\s+){0,2}[^\s.]*(?:평형|상태|구조|수준|체계|시스템|기준))/,
  앞으로: /^(?:의\s*(?:방향|과제|계획|진로|학습))/,
};

function detectRelativeTime(sentences: readonly string[]): QualityRuleMatch[] {
  const out: QualityRuleMatch[] = [];
  sentences.forEach((s, idx) => {
    const hits: string[] = [];
    for (const m of s.matchAll(RELATIVE_TIME_RE)) {
      const word = m[0];
      const after = s.slice(m.index! + word.length);
      const allow = RELATIVE_TIME_ALLOW_AFTER[word];
      if (allow && allow.test(after)) continue;
      if (word === '앞으로' && (FORWARD_MOVE_RE.test(after) || FORWARD_FROM_RE.test(s.slice(0, m.index!)))) continue;
      if (/월$/.test(word) && (MONTH_EVENT_RE.test(after) || MONTH_DATA_RE.test(after) || (CLIMATE_RE.test(s) && !/^에(?!는)/.test(after)))) continue;
      // 「12월」류는 「1~12월」 같은 기간 표기나 달력 일반 개념(「1월부터 12월까지」) 제외
      if (/^\d{1,2}월$/.test(word) && /(?:~|-|부터\s*\d{1,2}월)/.test(s.slice(Math.max(0, m.index! - 4), m.index! + word.length + 8))) {
        continue;
      }
      hits.push(word);
    }
    if (hits.length) {
      out.push({
        sentenceNo: idx + 1,
        reason: `상대 시간어(${[...new Set(hits)].join(', ')})를 사용하여 시점이 흐려짐.`,
      });
    }
  });
  return out;
}

const HOLLOW_TRANSITION_RE =
  /(?:학습을?\s*이어\s?가며|수업을?\s*(?:이어\s?가며|거치며)|학기를\s*(?:보내며|거치며)|시간이\s*지나면서)/;

const DIFFICULTY_CUE_RE =
  /(?:어렵게\s*느낌|어렵게\s*느꼈|어려워함|어려움을\s*(?:느낌|겪음|겪었)|헷갈려함|혼동함|어렵고\s*복잡하게\s*느낌|어렵게\s*느낀\s*내용임)/;

const RESOLUTION_VERB_RE =
  /(?:이해함|파악함|익힘|바꿈|바로잡음|구분함|설명함|해석함|정리함|해결함|극복함|확인함|적용함|도출함|분석함|비교함|수정함|개선함)/;

/** 271b #2: 이웃 문장이 같은 사실을 다시 말할 때 쓰는 내용어 어근(불용어 제외) */
const FACT_REPEAT_STOP = new Set([
  '활동', '수업', '학생', '자신', '내용', '부분', '대목', '사실', '모습', '태도', '자세',
  '보임', '돋보', '드러', '나타', '엿보', '뚜렷', '분명', '강점', '지님', '있음', '없음', '하는',
  '되는', '통해', '따라', '위해', '대한', '대해', '바탕', '서로', '직접', '다시', '같은', '다른',
  '있는', '없는', '배움', '배우', '확인', '파악', '정리', '알아', '짚어', '살펴', '함께',
  '처음', '이후', '과정', '결과', '생각', '이해', '표현', '판단', '점검', '설명',
  '국어', '과학', '수학', '사회', '영어', '역사', '도덕', '음악', '미술', '체육', '정보', '한문',
  '기술', '가정', '것이', '것을', '것임', '점이', '점을', '점에', '하고', '하며', '하여', '해서',
  '있어', '보여', '만들', '쓰기', '쓰는', '읽고', '읽기', '보고', '찾고', '찾기', '따져', '따지',
  '나누', '바꾸', '고쳐', '고치', '적은', '적어', '적고', '남기', '지점', '흐름', '요소', '인식',
  '감각', '시선', '눈에', '눈을', '방법', '방식', '기준', '차이',
]);

function factRepeatStems(sentence: string): Set<string> {
  const toks = sentence.replace(/[‘’'“”"()[\]]/g, ' ').match(/[가-힣]{2,}/g) ?? [];
  const out = new Set<string>();
  for (const t of toks) {
    const clean = t.replace(TRAIL_PARTICLES_RE, '');
    if (clean.length < 2) continue;
    const key = clean.slice(0, 2);
    if (!FACT_REPEAT_STOP.has(key) && !FACT_REPEAT_STOP.has(clean)) out.add(key);
  }
  return out;
}

/** 이웃한 두 문장이 같은 사실을 다시 말하는가(겹친 내용어와 비율). 쓰기 흐름(staged neighborEcho)도 같은 기준을 씀 */
export function adjacentFactRepeat(first: string, second: string): { shared: string[]; ratio: number } | null {
  const a = factRepeatStems(first);
  const b = factRepeatStems(second);
  if (a.size < 3 || b.size < 3) return null;
  const shared = [...a].filter((x) => b.has(x));
  const ratio = shared.length / Math.min(a.size, b.size);
  return shared.length >= 3 && ratio >= 0.45 ? { shared, ratio } : null;
}

function detectAdjacentFactRepeat(sentences: readonly string[]): QualityRuleMatch[] {
  const out: QualityRuleMatch[] = [];
  for (let i = 0; i < sentences.length - 1; i++) {
    const hit = adjacentFactRepeat(sentences[i]!, sentences[i + 1]!);
    if (hit) {
      const { shared, ratio } = hit;
      out.push({
        sentenceNo: i + 2,
        reason: `앞 문장과 같은 내용어(${shared.slice(0, 4).join(', ')})가 ${Math.round(ratio * 100)}% 겹쳐 같은 사실을 다시 말하는 듯함. 한 문장으로 합치거나 다른 내용을 쓸 것.`,
      });
    }
  }
  return out;
}

function detectAdjacent2WordRepeat(sentences: readonly string[]): QualityRuleMatch[] {
  const out: QualityRuleMatch[] = [];
  for (let i = 0; i < sentences.length - 1; i++) {
    const s1 = sentences[i]!;
    const s2 = sentences[i + 1]!;
    const st1 = extractDomainStems(s1);
    const st2 = extractDomainStems(s2);
    const bg1 = new Set<string>();
    for (let k = 0; k < st1.length - 1; k++) bg1.add(`${st1[k]} ${st1[k + 1]}`);
    const repeatedBg: string[] = [];
    for (let k = 0; k < st2.length - 1; k++) {
      const pair = `${st2[k]} ${st2[k + 1]}`;
      if (bg1.has(pair) && !repeatedBg.includes(pair)) repeatedBg.push(pair);
    }
    // 어려움 문장 직후의 반복은 detectDifficultyEcho(막음)가 맡음
    if (repeatedBg.length && !DIFFICULTY_CUE_RE.test(s1)) {
      out.push({
        sentenceNo: i + 2,
        reason: `앞 문장과 같은 2어절 핵심구(${repeatedBg.join(', ')})가 연속 반복됨.`,
      });
    }
  }
  return out;
}

/** 어려움 서술 문장 직후 문장에서 같은 핵심 대상어를 그대로 되풀이하는 틀(「X를 어렵게 느낌. X를 이해함.」) */
function detectDifficultyEcho(sentences: readonly string[]): QualityRuleMatch[] {
  const out: QualityRuleMatch[] = [];
  for (let i = 0; i < sentences.length - 1; i++) {
    const s1 = sentences[i]!;
    const st1 = extractDomainStems(s1);
    const st2 = extractDomainStems(sentences[i + 1]!);
    if (DIFFICULTY_CUE_RE.test(s1)) {
      const set1 = new Set(st1);
      const common = [...new Set(st2.filter((t) => set1.has(t)))];
      if (common.length) {
        out.push({
          sentenceNo: i + 2,
          reason: `어려움 문장 직후 같은 핵심어(${common.slice(0, 2).join(', ')})를 반복해 단조로움.`,
        });
      }
    }
  }
  return out;
}

/** 교실 활동 이름으로 보는 말 */
const ACTIVITY_NAME_RE = /발표|보고서|구술|인터뷰|면담|토론|토의|포스터|프레젠테이션|캠페인|역할극|모의재판/g;

/** 활동 목록이 주어졌을 때 목록·문항·학생 응답에 없는 활동 이름. 목록이 없으면 보지 않음 */
function detectActivityOutsideList(sentences: readonly string[], ctx?: QualityContext): QualityRuleMatch[] {
  const acts = (ctx?.activities ?? []).map((a) => a.trim()).filter(Boolean);
  if (!acts.length) return [];
  const known = [...acts, ...(ctx?.questionTexts ?? []), ...(ctx?.studentAnswers ?? []), ...(ctx?.answers ?? [])];
  const out: QualityRuleMatch[] = [];
  sentences.forEach((s, idx) => {
    const names = [...new Set([...s.matchAll(ACTIVITY_NAME_RE)].map((m) => m[0]))].filter((n) => !known.some((k) => k.includes(n)));
    if (names.length) out.push({ sentenceNo: idx + 1, reason: `체크된 활동 목록에 없는 활동 이름(${names.join(', ')}) — 실제로 했는지 확인 필요.` });
  });
  return out;
}

function detectAdjacent1WordRepeat(sentences: readonly string[]): QualityRuleMatch[] {
  const blockedPairs = new Set([...detectAdjacent2WordRepeat(sentences), ...detectDifficultyEcho(sentences)].map((m) => m.sentenceNo));
  const out: QualityRuleMatch[] = [];
  for (let i = 0; i < sentences.length - 1; i++) {
    const nextNo = i + 2;
    if (blockedPairs.has(nextNo)) continue;
    const st1 = new Set(extractDomainStems(sentences[i]!));
    const st2 = extractDomainStems(sentences[i + 1]!);
    const common = [...new Set(st2.filter((t) => st1.has(t)))];
    if (common.length) {
      out.push({
        sentenceNo: nextNo,
        reason: `앞 문장의 핵심어(${common.slice(0, 2).join(', ')})가 바로 다음 문장에 반복됨(맥락 확인 권장).`,
      });
    }
  }
  return out;
}

const STRONG_COLLOQUIAL_RE =
  /(?<![가-힣])(?:오락가락|헷갈려|헷갈리|신경\s?써|생각보다|급급|아는\s?척|되게(?!\s*(?:하|만들|끔))|엄청|진짜|엄마|아빠)/g;

const WEAK_HEDGE_RE = /(?<![가-힣])(?:조금씩?|어느\s?정도|많이|차근차근|더\s?잘)(?=$|[^가-힣]|은|는|이|가|을|를|에|도|만)/g;

const GRAMMAR_BINDING_PATTERNS: { label: string; re: RegExp }[] = [
  { label: '인용절+탐색함 결합 오류', re: /[다라]고\s*탐색함/ },
  { label: '관형절 결합 오류', re: /다는\s*(?:배운|들은|본|익힌|다룬)/ },
  { label: '목적어+연결해 충돌', re: /관련\s*있음을\s*연결해/ },
  { label: '어색한 종결 접속', re: /하게\s*되었고/ },
];

const PLEONASM_PATTERNS: { label: string; re: RegExp }[] = [
  { label: '갈색으로 변하는 갈변', re: /갈색으로\s*변하는\s*갈변/ },
  { label: '바다·해양 중복', re: /바다[가의를].{0,10}해양/ },
  { label: '탐구·탐색 중복', re: /탐구.{0,12}탐색함/ },
  { label: '원인·인과관계 중복', re: /원인의\s*인과관계/ },
  { label: '많고 다양 중복', re: /많고\s*다양/ },
  { label: '생활 속 사례·일상 중복', re: /생활\s*속\s*사례가\s*일상과/ },
  { label: '미리 예습 중복', re: /미리\s*예습/ },
  { label: '다시 재확인 중복', re: /다시\s*재확인/ },
  { label: '서로 상호 중복', re: /서로\s*상호/ },
  { label: '과반수 이상 중복', re: /과반수\s*이상/ },
  { label: '가장 최선 중복', re: /가장\s*최선/ },
  { label: '먼저 선행 중복', re: /먼저\s*선행/ },
  { label: '남은 여생 중복', re: /남은\s*여생/ },
  { label: '새로 신설 중복', re: /새로\s*신설/ },
];

const HOLLOW_ENDING_RE = /(?:살피며\s*생각함|연결해\s*떠올림|익히며\s*이해함|(?:다시|스스로)\s*되돌아봄)[.?!]?\s*$/;

const MISUSED_TAMSAEK_RE =
  /(?:방향을|연결을|역할을|방안을|해결책을|분야를|있음을|있다고|활동으로|연결해)\s*탐색함/;

const FACT_SUSPECT_CUES: { label: string; re: RegExp }[] = [
  { label: '태양 에너지 온실 기체 보존 표현', re: /태양\s*에너지가.{0,16}온실\s*기체.{0,12}보존/ },
  { label: '지구의 시초 표현(진화·생물다양성 맥락)', re: /지구의\s*시초/ },
  { label: '다른 생물 수도 함께 변해야 안정 표현', re: /함께\s*변해야\s*생태계가\s*안정/ },
  { label: '산화가 작품 보존에 쓰임 표현', re: /산화가\s*작품\s*보존에\s*쓰/ },
];

// ───────── 추가 품질 규칙 탐지기(4-36, 4-38, 4-41, AI 티 장부) ─────────

/** 교실 밖 수동 노출 출처(4-41) */
const PASSIVE_OUTSIDE_SOURCE_RE =
  /(?<![가-힣])(?:뉴스|기사|방송|티비|TV|텔레비전|유튜브|유튜버|인터넷\s*영상|영상(?:에서|을\s*(?:보|시청))|SNS|미디어|신문|다큐|주변에서)/i;

/** 수동 노출 서술 끝맺음(4-41) */
const PASSIVE_EXPOSURE_END_RE =
  /(?:접함|접했|접하|봄|보았|봤|들음|들었|알게\s*됨|알게\s*되었|시청함|시청했|찾아봄|접근함|인식함)[.?!]?\s*$/;

/** 교사가 관찰할 수 있는 구체 행동·산출물(4-36, 4-41) */
const OBSERVABLE_ACTION_RE =
  /(?:설명|발표|소개|제시|질문|토론|토의|작성|측정|관찰|분석|비교|정리|도출|설계|제작|구현|분류|기록|표현|도식|그래프|표로|모형|보고서|발표\s*자료|산출물|포스터|카드\s*뉴스|구술|인터뷰|면담|역할극|수행|확인하|확인함|확인해|그려|만듦|구성함|제안함|반박함|중재함|수정함|실험(?:으로|에서|을\s*(?:수행|설계|진행|관찰)|의))/;

function hasObservableAction(sentence: string, activities: readonly string[]): boolean {
  if (OBSERVABLE_ACTION_RE.test(sentence)) return true;
  return activities.some((a) => a.trim().length > 0 && sentence.includes(a.trim()));
}

function detectPassiveOutsideExposure(sentences: readonly string[], ctx?: QualityContext): QualityRuleMatch[] {
  const acts = (ctx?.activities ?? []).map((a) => a.trim()).filter(Boolean);
  const out: QualityRuleMatch[] = [];
  sentences.forEach((s, idx) => {
    const src = s.match(PASSIVE_OUTSIDE_SOURCE_RE);
    if (!src) return;
    if (!PASSIVE_EXPOSURE_END_RE.test(s)) return;
    if (hasObservableAction(s, acts)) return;
    out.push({
      sentenceNo: idx + 1,
      reason: `교실 밖 수동 노출(「${src[0]}」)만 서술하고 관찰 가능한 학생 행동·활동과 연결되지 않음.`,
    });
  });
  return out;
}

/** 순수 감상·선호 회상 표현(4-36, 4-41) */
const SUBJECTIVE_FEELING_RE =
  /(?:좋게\s*느끼|재미있게\s*느끼|흥미롭게\s*느끼|인상\s*깊게\s*느끼|기억에\s*남는\s*[^\s.]+\s*(?:으로|로)\s*꼽음|기억에\s*남는다고\s*(?:함|밝힘|적음))/;

/** 속마음·인지 상태 서술어 종결(4-36) */
const INNER_STATE_END_RE =
  /(?:생각함|이해함|깨달음|인식함|알게\s*됨|연결함|느낌|흥미를\s*(?:보임|느낌|가짐)|관심을\s*(?:보임|가짐))[.?!]?\s*$/;

function detectInnerStateOnly(sentences: readonly string[], ctx?: QualityContext): QualityRuleMatch[] {
  const acts = (ctx?.activities ?? []).map((a) => a.trim()).filter(Boolean);
  const out: QualityRuleMatch[] = [];
  sentences.forEach((s, idx) => {
    const subj = s.match(SUBJECTIVE_FEELING_RE);
    if (subj) {
      out.push({
        sentenceNo: idx + 1,
        reason: `관찰 가능한 행동 대신 감상·회상 표현(「${subj[0]}」)으로 서술함.`,
      });
      return;
    }
    const end = s.match(INNER_STATE_END_RE);
    if (!end) return;
    // 같은 문장 또는 바로 앞뒤 문장에 관찰 가능한 행동이나 체크된 활동이 있으면 허용
    const window = [sentences[idx - 1], s, sentences[idx + 1]].filter((x): x is string => !!x);
    if (window.some((w) => hasObservableAction(w, acts))) return;
    out.push({
      sentenceNo: idx + 1,
      reason: `속마음 서술어(「${end[0].trim()}」)로 끝났으나 같은 문장·앞뒤에 관찰 가능한 행동이나 체크된 활동이 없음.`,
    });
  });
  return out;
}

/** 속마음을 남의 말처럼 옮겨 적음(「알게 되었다고 정리함」) 또는 흥미를 이음말로 끼움(「흥미를 보이며」) — 접수 7-6 선생님 기준 */
const INNER_REPORT_RE =
  /(?:알게\s*(?:되었|됐)다고|깨달았다고|느꼈다고|생각했다고|이해했다고|배웠다고|재미있었다고|흥미로웠다고|좋았다고|신기했다고)\s*(?:정리|밝|적|말|답|언급|서술|표현|소감|덧붙)/;
const INTEREST_LINK_RE = /(?:흥미|관심|호기심)(?:를|을)\s*(?:보이며|보이고|보여|느끼며|느끼고|가지며|가지고|갖고|가져)/;

function detectInnerStateReport(sentences: readonly string[]): QualityRuleMatch[] {
  const out: QualityRuleMatch[] = [];
  sentences.forEach((s, idx) => {
    const m = s.match(INNER_REPORT_RE) ?? s.match(INTEREST_LINK_RE);
    if (m) out.push({ sentenceNo: idx + 1, reason: `속마음 서술(「${m[0].trim()}」) — 교사가 본 행동으로 쓸 것.` });
  });
  return out;
}

/** 교사를 높여 씀(세특은 교사가 쓰는 기록이므로 교사 자신을 높이지 않음) — 접수 7-6 선생님 기준 */
const TEACHER_HONOR_RE = /(?:선생님|교사|담임)\s*(?:께서|께)|선생님의?\s*말씀|말씀(?:을\s*)?(?:드리|드림|드렸|하신|해\s*주신)|여쭈|여쭤|여쭘/;

function detectTeacherHonorific(sentences: readonly string[]): QualityRuleMatch[] {
  const out: QualityRuleMatch[] = [];
  sentences.forEach((s, idx) => {
    const m = stripQuoted(s).match(TEACHER_HONOR_RE);
    if (m) out.push({ sentenceNo: idx + 1, reason: `교사 높임(「${m[0].trim()}」) — 「교사에게」처럼 높이지 않고 쓸 것.` });
  });
  return out;
}

/* ───── 접수 7-9 소유자 규칙(1회차 코멘트) ───── */

/**
 * (가) 수단(발표·보고서)이 문장 한가운데 끼어듦: 「원리를 발표로 설명함」「보고서로 정리해 제출함」.
 * 내용을 서술한 뒤 문장 끝을 「~을 발표함」「~을 보고서로 제출함」으로 맺어야 함. 「보고서로 제출함」은 허용
 */
const MEANS_WEDGE_RE = /(발표|보고서)(?:로|에서|에|를\s*통해|를\s*통하여)\s*(?!\s|제출|작성|정리(?:해|하여)\s*제출|[.?!]|$)/;

/** (가) 교사가 알 수 없는 「생각을 정리함」류 끝맺음 */
const THOUGHT_ONLY_END_RE = /(?:생각|느낀\s*점|소감|다짐)(?:을|를)?\s*(?:정리함|밝힘|표현함|가짐|정리하였음)[.?!]?\s*$/;

/** (마) 「배운 반응」은 「배운 내용」으로 */
const LEARNED_REACTION_RE = /배운\s*반응/;

/** (라) 짧은 문장: 앞이나 뒤 문장과 합쳐 「~하고 ~함」으로(글자 수, 공백·마침표 포함) */
export const SHORT_SENTENCE_CHARS = 48;

function detectOwnerRules(sentences: readonly string[]): QualityRuleMatch[] {
  const out: QualityRuleMatch[] = [];
  sentences.forEach((s, idx) => {
    if (hasBanned(s)) out.push({ sentenceNo: idx + 1, reason: BANNED_REASON });
  });
  return out;
}

function detectMeansWedge(sentences: readonly string[]): QualityRuleMatch[] {
  const out: QualityRuleMatch[] = [];
  sentences.forEach((s, idx) => {
    const m = s.match(MEANS_WEDGE_RE);
    if (m) out.push({ sentenceNo: idx + 1, reason: `수단(「${m[0].trim()}」)이 문장 가운데 끼어듦 — 내용을 쓴 뒤 문장 끝을 「~을 발표함」「~을 보고서로 제출함」으로 맺을 것.` });
    const t = s.match(THOUGHT_ONLY_END_RE);
    if (t) out.push({ sentenceNo: idx + 1, reason: `「${t[0].trim().replace(/[.?!]$/, '')}」는 교사가 알 수 없음 — 「~라고 생각했다고 발표함」「생각을 정리하여 보고서를 제출함」처럼 맺을 것.` });
    const r = s.match(LEARNED_REACTION_RE);
    if (r) out.push({ sentenceNo: idx + 1, reason: '「배운 반응」 — 「배운 내용」으로 쓸 것.' });
  });
  return out;
}

/**
 * (라) 짧은 문장 검사. 규칙표(QUALITY_RULES)의 다른 규칙 예문에는 짧은 문장이 섞여 있어 규칙표 밖에 두고,
 * 초안 다시 쓰기(draft softCheck)와 자동 수정 순환(workLogic)이 따로 부름
 */
export function shortSentenceIssues(text: string): QualityIssue[] {
  return detectShortSentence(splitSentences(text)).map((m) => ({ id: 'short-sentence', level: 'block' as const, sentenceNo: m.sentenceNo, reason: m.reason }));
}

function detectShortSentence(sentences: readonly string[]): QualityRuleMatch[] {
  if (sentences.length < 2) return [];
  const out: QualityRuleMatch[] = [];
  sentences.forEach((s, idx) => {
    const n = [...s.trim()].length;
    if (n > 0 && n < SHORT_SENTENCE_CHARS) out.push({ sentenceNo: idx + 1, reason: `짧은 문장(${n}자) — 바로 앞이나 뒤 문장과 이어지는 일이면 「~하고 ~함」으로 합치고, 상관없는 일이면 그대로 둘 것.` });
  });
  return out;
}

/**
 * 성적·점수 언급(접수 7-9 배포 전 보강): 「30점대에서 40점대」「점수가 올랐다」「성적이 향상」「시험 성적이 오르는 변화」.
 * 기존 GRADE_RANK_MENTION_RE(석차·등급·백분위 등)에 없는 점수대·점수 변화 꼴. 「1등급 제품」「30도에서 40도」「세 점을 이음」은 막지 않음
 */
const SCORE_NUMBER_RE = /\d+\s*점\s*대|\d+\s*점에서\s*\d+\s*점|\d+\s*점(?:을|이)\s*(?:받|맞)/;
const SCORE_WORD_RE = /(?:성적|점수|내신)(?:이|가|을|를|은|는|도|의)?\s*(?:[가-힣]+\s+){0,2}?(?:오르|올랐|올라|올림|향상|상승|높아|높였|높임|떨어|하락|변화|변함|받음|받았|받아)/;

function detectScoreMention(sentences: readonly string[]): QualityRuleMatch[] {
  const out: QualityRuleMatch[] = [];
  sentences.forEach((s, idx) => {
    const m = s.match(SCORE_NUMBER_RE) ?? s.match(SCORE_WORD_RE);
    if (m) out.push({ sentenceNo: idx + 1, reason: `성적·점수 언급(「${m[0].trim()}」) — 세특에 성적·점수·등급을 쓰지 않음. 학습 행동으로 바꾸거나 뺄 것.` });
  });
  return out;
}

/** 상투적 「모습」 끝맺음(AI 티 장부) */
const CLICHE_ENDING_RE =
  /(?:(?:한|하는|된|되는|보이는)\s*모습을\s*보임|(?:할\s*수\s*)?있게\s*된\s*모습(?:임|을\s*보임)?|태도를\s*보이는\s*모습임)[.?!]?\s*$/;

/** 근거 없는 비교 과장(AI 티 장부) */
const EMPTY_COMPARISON_RE =
  /(?:학기\s*초(?:와\s*비교하여|에\s*비해)|이전(?:과\s*비교하여|에\s*비해)|전보다|처음보다)\s*(?:훨씬\s*더?|크게|많이|월등히|눈에\s*띄게)/;
const CONCRETE_CHANGE_EVIDENCE_RE =
  /(?:\d+(?:회|점|%|분|차시|개|건|배)|표로|그래프|도식|보고서|발표|실험|측정|오차|계산|구분|비교|토론|작성|수정|발음|어휘|원리|사례)/;

function detectEndingConcentration(sentences: readonly string[]): QualityRuleMatch[] {
  if (sentences.length < 3) return [];
  const endings = sentences.map((s) => {
    const t = s.trim().replace(/[.?!。！？]+$/, '');
    const parts = t.split(/\s+/);
    return parts[parts.length - 1] ?? '';
  });
  const counts = new Map<string, number>();
  for (const e of endings) if (e) counts.set(e, (counts.get(e) ?? 0) + 1);
  for (const [ending, count] of counts) {
    if (count >= 3 && count / sentences.length >= 0.6) {
      const lastIdx = endings.lastIndexOf(ending);
      return [
        {
          sentenceNo: lastIdx + 1,
          reason: `문장 끝맺음 「${ending}」이 ${sentences.length}문장 중 ${count}회(${Math.round((count * 100) / sentences.length)}%)로 지나치게 쏠림.`,
        },
      ];
    }
  }
  return [];
}

const QUESTION_STOPWORDS = new Set([
  '무엇인가요', '무엇인지', '무엇', '있나요', '쓰시오', '적어', '주세요', '작성해', '선택한',
  '이유는', '부분', '내용은', '내용', '가장', '자신의', '본인의', '어떤', '대해', '대한',
]);

function questionStems(q: string): string[] {
  const toks = q.match(/[가-힣A-Za-z0-9]{2,}/g) ?? [];
  const out: string[] = [];
  for (const t of toks) {
    const stem = t.replace(TRAIL_PARTICLES_RE, '');
    if (stem.length >= 2 && !QUESTION_STOPWORDS.has(t) && !QUESTION_STOPWORDS.has(stem)) {
      out.push(stem);
    }
  }
  return [...new Set(out)];
}

function detectQuestionEcho(sentences: readonly string[], ctx?: QualityContext): QualityRuleMatch[] {
  const qs = (ctx?.questionTexts ?? []).map((q) => q.trim()).filter(Boolean);
  if (!qs.length) return [];
  const qStemList = qs.map((q) => questionStems(q)).filter((st) => st.length >= 2);
  if (!qStemList.length) return [];
  const out: QualityRuleMatch[] = [];
  sentences.forEach((s, idx) => {
    const sStems = new Set(
      (s.match(/[가-힣A-Za-z0-9]{2,}/g) ?? []).map((t) => t.replace(TRAIL_PARTICLES_RE, '')).filter((t) => t.length >= 2),
    );
    for (const qStems of qStemList) {
      const common = qStems.filter((st) => sStems.has(st));
      if (common.length >= 3 && common.length / qStems.length >= 0.6) {
        out.push({
          sentenceNo: idx + 1,
          reason: `설문 문항 문구와 핵심 어절(${common.slice(0, 3).join(', ')})이 크게 겹쳐 질문 표현을 그대로 옮긴 느낌을 줌.`,
        });
        break;
      }
    }
  });
  return out;
}

/** 1인칭 셀프 학생부 표현(인용부호 안 직접 발화는 제외) */
// 「우리 반」은 교사가 쓰는 정상 표현이라 넣지 않음(저는·나는·제가·내가만)
const FIRST_PERSON_SELF_RE = /(?<![가-힣])(?:저는|나는|제가|내가)(?=$|[^가-힣])/g;

/** 「불 때 나는 소리」의 나는은 동사 관형형이다. 관형어와 명사가 함께 있을 때만 제외한다. */
function firstPersonSelf(text: string): RegExpExecArray | undefined {
  FIRST_PERSON_SELF_RE.lastIndex = 0;
  return [...text.matchAll(FIRST_PERSON_SELF_RE)].find((m) => {
    if (m[0] !== '나는') return true;
    const before = text.slice(0, m.index).trimEnd();
    const after = text.slice(m.index! + 2);
    const attributive = /(?:때|뒤|후|에서|으로|면|면서)$/.test(before) &&
      /^\s+(?:소리|냄새|향기|빛|열|연기|기포)(?=$|[가-힣\s.,])/.test(after);
    // 「김이 나는 시루」, 「차이가 나는 부분」
    const happens = /(?<![가-힣])(?:김|소리|냄새|향기?|열|빛|연기|기포|거품|차이|땀|눈물|고장|화|불|생각|싹)[이가]$/.test(before);
    return !attributive && !happens;
  });
}

function stripQuoted(s: string): string {
  return s.replace(/['‘“「"][^'’”」"]*['’”」"]/g, '');
}

/** 점수·성적·석차·등급 언급(PAPS 체력평가·통계 탐구 문맥 제외) */
const GRADE_RANK_MENTION_RE =
  /(?<![가-힣])(?:모의고사\s*성적|내신\s*등급|석차|백분위|상위\s*\d+\s*%|좋은\s*점수를\s*받|우수한\s*성적을\s*거)/;
const GRADE_RANK_EXEMPT_RE = /학생건강체력평가|PAPS|득점\s*자료|평균과\s*표준편차/;

/** 근거 없는 인성 추측(사전 D4b): 인성 낱말 + 「~것으로 판단됨/보임/여겨짐」 */
const CHARACTER_GUESS_RE =
  /(?:애국심|리더십|인성|배려심|책임감|희생정신|공동체\s*의식)[^.?!]*?(?:뛰어날|훌륭할|우수할|높을|강할|클)\s*것으로\s*(?:판단됨|보임|여겨짐|생각됨|기대됨)/;

function detectIntraDraftTermInconsistency(sentences: readonly string[], text: string): QualityRuleMatch[] {
  const findings = findIntraDraftTermInconsistencies(text);
  if (!findings.length) return [];
  return findings.map((f) => {
    const idx = sentences.findIndex((s) => f.terms.some((t) => s.includes(t)));
    return { sentenceNo: idx >= 0 ? idx + 1 : 1, reason: f.reason };
  });
}

// ───────── 규칙표(1줄 = 1규칙, 나쁜 예 1 + 좋은 예 3) ─────────

export const QUALITY_RULES: readonly QualityRule[] = [
  {
    id: 'ratio-colon',
    category: '표기·특수문자',
    method: 'pattern',
    level: 'block',
    basis: '기재요령 3-2: 서술형 항목에서 비율 쌍점(:) 등 특수문자 사용을 지양하고 한글 서술을 사용한다.',
    badExample: '수소 이온과 수산화 이온이 1:1로 반응하는 중화 원리를 정리함.',
    goodExamples: [
      '수소 이온과 수산화 이온이 같은 비율로 반응하는 중화 원리를 정리함.',
      '실험을 오전 9:30에 시작해 온도 변화를 5분 간격으로 기록함.',
      '산화와 환원의 전자 이동 수를 일대일 대응으로 비교해 설명함.',
    ],
    detect: (sentences) => {
      const out: QualityRuleMatch[] = [];
      sentences.forEach((s, idx) => {
        const hits = findRatioColons(s);
        if (hits.length) {
          out.push({
            sentenceNo: idx + 1,
            reason: `비율 표기에 쌍점(${hits.map((h) => h.text).join(', ')})을 사용하여 특수문자 지양 기준에 걸림.`,
          });
        }
      });
      return out;
    },
  },
  {
    id: 'relative-time',
    category: '시간 표현',
    method: 'dictionary',
    level: 'block',
    basis: '학교생활기록부는 누적 기록이므로 읽는 시점에 따라 뜻이 달라지는 상대 시간어와 특정 월 표기를 피한다.',
    badExample: '올겨울 기온이 높고 12월에 눈 대신 비가 내린 현상을 엘니뇨와 연결해 해석함.',
    goodExamples: [
      '이번 단원에서 다룬 복사 평형 원리를 실험 자료와 함께 정리함.',
      '생태계의 현재의 평형 상태가 교란될 때 회복되는 과정을 모형으로 설명함.',
      '겨울철 이상 고온과 강수 형태 변화를 엘니뇨의 영향으로 해석함.',
    ],
    detect: (sentences) => detectRelativeTime(sentences),
  },
  {
    id: 'hollow-transition',
    category: '문장 연결',
    method: 'pattern',
    level: 'block',
    basis: '구체적 학습 행동 없이 시간 경과만 나열하는 빈 연결 표현을 지양한다.',
    badExample: '이후 학습을 이어 가며 전자기 유도 개념을 이해함.',
    goodExamples: [
      '코일과 자석의 상대 운동을 반복 관찰하며 전자기 유도 원리를 이해함.',
      '교과서 도표를 스스로 다시 그려 보며 복사 평형의 에너지 출입을 정리함.',
      '모둠원과 실험 오차의 원인을 비교 토론하며 자료 해석의 정확도를 높임.',
    ],
    detect: (sentences) => {
      const out: QualityRuleMatch[] = [];
      sentences.forEach((s, idx) => {
        const m = HOLLOW_TRANSITION_RE.exec(s);
        if (m) {
          out.push({
            sentenceNo: idx + 1,
            reason: `구체 행동 없는 빈 연결 표현(「${m[0]}」)을 사용함.`,
          });
        }
      });
      return out;
    },
  },
  {
    id: 'difficulty-only-sentence',
    category: '변화·성장 구조',
    method: 'pattern',
    level: 'block',
    basis: '정해진 규칙 4-7·4-8: 어려움을 한 문장 통째로 내세우지 않고 극복 행동·변화 문장 안의 부사절로만 다룬다.',
    badExample: '처음에는 산화와 환원의 개념을 어렵게 느낌.',
    goodExamples: [
      '처음에는 산화와 환원의 구분을 어렵게 느꼈으나 전자 이동 도식을 그려 보며 원리를 이해함.',
      '전자기 유도 실험에서 자석의 이동 방향에 따른 전류 변화를 측정해 법칙을 확인함.',
      '용액의 액성 변화를 지시약 색 변화와 연결해 중화 반응의 특징을 정리함.',
    ],
    detect: (sentences) => {
      const out: QualityRuleMatch[] = [];
      sentences.forEach((s, idx) => {
        if (DIFFICULTY_CUE_RE.test(s) && !RESOLUTION_VERB_RE.test(s)) {
          out.push({
            sentenceNo: idx + 1,
            reason: '극복 행동이나 이해 결과 없이 어려움만 단독 문장으로 서술함.',
          });
        }
      });
      return out;
    },
  },
  {
    id: 'difficulty-echo',
    category: '어구 반복',
    method: 'compare',
    level: 'block',
    basis: '어려움 문장 직후 같은 대상을 그대로 되풀이하는 틀(「X를 어렵게 느낌. X를 이해함.」)은 내용 없이 반복된다.',
    badExample: '처음에는 복사 평형 개념을 어렵게 느낌. 교과서 도표를 보며 복사 평형 개념을 정리함.',
    goodExamples: [
      '복사 평형 도표를 분석해 지구가 흡수하는 에너지와 방출하는 에너지의 균형을 설명함. 이를 바탕으로 온실 기체 증가가 기온에 미치는 영향을 추론함.',
      '처음에는 헷갈렸으나 예시를 비교하며 산화와 환원의 관계를 정리함. 이를 바탕으로 철의 부식 과정을 설명함.',
      '산성 용액과 염기성 용액을 섞으며 온도 변화를 측정함. 반응열이 최대가 되는 지점을 찾아 중화점의 의미를 설명함.',
    ],
    detect: (sentences) => detectDifficultyEcho(sentences),
  },
  {
    id: 'spelling',
    category: '표기·특수문자',
    method: 'dictionary',
    level: 'warn',
    basis: '접수45: 사이시옷 등 표준 표기(대푯값·최댓값·최솟값·절댓값 등)를 쓴다. 초안 단계에서 바로 고치고, 남은 것은 경고로 보인다.',
    badExample: '자료에 큰 값을 넣어 대표값의 차이를 확인함.',
    goodExamples: [
      '자료에 큰 값을 넣어 대푯값의 차이를 확인함.',
      '함수의 최댓값과 최솟값을 그래프에서 찾아 비교함.',
      '대표 사례를 골라 값의 변화를 표로 정리함.',
    ],
    detect: (sentences) => sentences.flatMap((s, idx) => {
      const hits = spellingIssues(s);
      return hits.length ? [{ sentenceNo: idx + 1, reason: `표기 ${hits.map((h) => `「${h.wrong}」→「${h.right}」`).join(', ')}` }] : [];
    }),
  },
  {
    id: 'adjacent-2word-repeat',
    category: '어구 반복',
    method: 'compare',
    level: 'warn',
    basis: '인접 문장의 2어절 핵심구 반복은 단원 명사(복사 평형 등)일 때 자연스러울 수 있어 경고로만 표시한다(좋은 예가 막히면 막지 않음).',
    badExample: '복사 평형 도표를 분석함. 복사 평형 도표의 변화를 설명함.',
    goodExamples: [
      '복사 평형 도표를 분석해 지구가 흡수하는 에너지와 방출하는 에너지의 균형을 설명함. 이를 바탕으로 온실 기체 증가가 기온에 미치는 영향을 추론함.',
      '전류가 흐르는 코일 주변의 자기장 방향을 실험으로 확인함. 측정 결과를 표로 정리해 전자기 유도의 조건을 도출함.',
      '산성 용액과 염기성 용액을 섞으며 온도 변화를 측정함. 반응열이 최대가 되는 지점을 찾아 중화점의 의미를 설명함.',
    ],
    detect: (sentences) => detectAdjacent2WordRepeat(sentences),
  },
  {
    id: 'strong-colloquial',
    category: '문체·구어체',
    method: 'dictionary',
    level: 'block',
    basis: '공적 기록인 학교생활기록부 문체에 어울리지 않는 강한 구어체 표현을 배제한다.',
    badExample: '기온이 오락가락하는 원인이 생각보다 복잡해 에너지 절약에 신경 써야 한다고 서술함.',
    goodExamples: [
      '기온 변동 폭이 커지는 원인을 대기 순환 자료로 분석하고 에너지 절감 방안을 제안함.',
      '혼동하기 쉬운 분해자와 소비자의 역할을 먹이 그물 사례로 구분해 정리함.',
      '단순 암기에서 벗어나 개념 간 인과관계를 스스로 도식화하며 학습 방식을 개선함.',
    ],
    detect: (sentences) => {
      const out: QualityRuleMatch[] = [];
      sentences.forEach((s, idx) => {
        const hits = [...s.matchAll(STRONG_COLLOQUIAL_RE)].map((m) => m[0]);
        if (hits.length) {
          out.push({
            sentenceNo: idx + 1,
            reason: `강한 구어체 표현(${[...new Set(hits)].join(', ')})이 포함됨.`,
          });
        }
      });
      return out;
    },
  },
  {
    id: 'grammar-binding',
    category: '문법 결합',
    method: 'pattern',
    level: 'block',
    basis: '인용절·관형절·서술어가 어긋난 비문 결합을 차단한다.',
    badExample: '생태계 자료를 활용하면 설득력 있는 시각 자료를 만들 수 있다고 탐색함.',
    goodExamples: [
      '생태계 자료를 시각 정보로 구성해 환경 보전의 필요성을 전달하는 방안을 구상함.',
      '온실가스 배출량 증가가 이상기후로 이어지는 과정을 수업 자료와 연결해 해석함.',
      '전자 기기의 에너지 전환 효율을 높이는 설계 원리를 조사해 발표함.',
    ],
    detect: (sentences) => {
      const out: QualityRuleMatch[] = [];
      sentences.forEach((s, idx) => {
        for (const p of GRAMMAR_BINDING_PATTERNS) {
          const m = p.re.exec(s);
          if (m) {
            out.push({
              sentenceNo: idx + 1,
              reason: `${p.label}(「${m[0]}」)가 나타남.`,
            });
          }
        }
      });
      return out;
    },
  },
  {
    id: 'pleonasm',
    category: '의미 중복',
    method: 'pattern',
    level: 'block',
    basis: '같은 뜻을 한 문장에 겹쳐 쓰는 동어반복 표현을 제거한다.',
    badExample: '깎아 둔 사과가 갈색으로 변하는 갈변을 산소와 반응하는 산화 과정으로 해석함.',
    goodExamples: [
      '깎아 둔 사과 표면이 갈변하는 현상을 산소와 결합하는 산화 반응으로 해석함.',
      '해수면 온도 변화가 대륙의 강수량과 전 지구적 기후에 미치는 영향을 분석함.',
      '기후 이상이 발생하는 원인과 결과의 흐름을 단계별로 정리해 설명함.',
    ],
    detect: (sentences) => {
      const out: QualityRuleMatch[] = [];
      sentences.forEach((s, idx) => {
        for (const p of PLEONASM_PATTERNS) {
          const m = p.re.exec(s);
          if (m) {
            out.push({
              sentenceNo: idx + 1,
              reason: `같은 뜻이 겹치는 동어반복(「${m[0]}」)이 포함됨.`,
            });
          }
        }
      });
      return out;
    },
  },
  {
    id: 'hollow-ending',
    category: '공허한 종결',
    method: 'pattern',
    level: 'block',
    basis: '뜻이 겹치거나 알맹이가 빠진 공허한 서술어 겹침 종결을 피한다(개인 말투 종결어는 막지 않음).',
    badExample: '주변에서 어떤 에너지가 전환되는지 살피며 생각함.',
    goodExamples: [
      '일상 기구에서 전기 에너지가 열과 운동 에너지로 전환되는 사례를 분류해 정리함.',
      '수업에서 다룬 엘니뇨 개념을 기상 자료와 연결해 강수 변화의 원인을 해석함.',
      '전자기 유도 실험의 전류 방향을 확인하며 흥미를 느낌.',
    ],
    detect: (sentences) => {
      const out: QualityRuleMatch[] = [];
      sentences.forEach((s, idx) => {
        const m = HOLLOW_ENDING_RE.exec(s);
        if (m) {
          out.push({
            sentenceNo: idx + 1,
            reason: `공허한 서술어 겹침 종결(「${m[0].trim()}」)을 사용함.`,
          });
        }
      });
      return out;
    },
  },
  {
    id: 'weak-hedge',
    category: '약한 한정어',
    method: 'dictionary',
    level: 'warn',
    basis: '약한 한정어는 제거 시 부풀림 위반을 낳을 수 있으므로 막지 않고 교사 확인 경고만 표시한다.',
    badExample: '산화와 환원의 차이를 조금씩 이해하며 어느 정도 구분하게 됨.',
    goodExamples: [
      '전자의 이동 방향을 기준으로 산화와 환원 반응을 구분해 설명함.',
      '화력 발전의 환경적 한계를 분석하고 재생 에너지 확대의 필요성을 제시함.',
      '단계별 풀이 절차를 따라 열수지 계산의 오류를 줄임.',
    ],
    detect: (sentences) => {
      const out: QualityRuleMatch[] = [];
      sentences.forEach((s, idx) => {
        const hits = [...s.matchAll(WEAK_HEDGE_RE)].map((m) => m[0]);
        if (hits.length) {
          out.push({
            sentenceNo: idx + 1,
            reason: `약한 한정어(${[...new Set(hits)].join(', ')})가 쓰임(삭제 시 부풀림 주의, 교사 확인 권장).`,
          });
        }
      });
      return out;
    },
  },
  {
    id: 'adjacent-1word-repeat',
    category: '어구 반복',
    method: 'compare',
    level: 'warn',
    basis: '인접 문장의 1어절 핵심어 반복은 단원 특성상 자연스러울 수 있어 경고로만 표시한다.',
    badExample: '엘니뇨의 발생 원리를 무역풍 약화로 설명함. 엘니뇨가 강수 분포에 미치는 영향을 정리함.',
    goodExamples: [
      '무역풍 약화로 인한 표층 해수 이동을 그림으로 정리함. 이로 인해 서태평양과 동태평양의 강수 분포가 달라짐을 설명함.',
      '지시약 색 변화를 관찰해 용액의 액성을 분류함. 산과 염기를 혼합할 때 생성되는 물과 염의 관계를 정리함.',
      '코일 속 자석의 운동 속도에 따른 전류 세기를 측정함. 측정값을 그래프로 그려 발전기의 원리를 도출함.',
    ],
    detect: (sentences) => detectAdjacent1WordRepeat(sentences),
  },
  {
    id: 'misused-tamsaek',
    category: '서술어 오용',
    method: 'pattern',
    level: 'warn',
    basis: '의견·결과·방향에 「탐색함」을 습관적으로 붙이는 어색한 서술어 오용을 경고한다.',
    badExample: '환경 문제를 시각 자료로 알리는 역할을 관심 분야와 연결해 탐색함.',
    goodExamples: [
      '환경 문제를 인포그래픽으로 전달하는 방안을 구상해 발표함.',
      '신재생 에너지 발전 효율을 높일 수 있는 지리적 입지 조건을 조사함.',
      '생물다양성 보전의 필요성을 자료와 함께 논리적으로 정리함.',
    ],
    detect: (sentences) => {
      const out: QualityRuleMatch[] = [];
      sentences.forEach((s, idx) => {
        const m = MISUSED_TAMSAEK_RE.exec(s);
        if (m) {
          out.push({
            sentenceNo: idx + 1,
            reason: `서술어 오용 의심(「${m[0]}」): 구체 행동 동사(구상함·제안함·분석함 등)로 다듬기 권장.`,
          });
        }
      });
      return out;
    },
  },
  {
    id: 'activity-outside-list',
    category: '교실 활동',
    method: 'dictionary',
    level: 'warn',
    basis: '선생님이 체크한 교실 활동이 있을 때, 목록에 없는 활동 이름(발표·보고서·구술·인터뷰·토론 등)은 실제로 있었는지 확인이 필요하다.',
    badExample: '조사한 사례를 정리해 모둠 발표를 진행함.',
    goodExamples: [
      '조사한 사례를 정리해 보고서로 작성함.',
      '배운 개념으로 생활 속 현상을 설명함.',
      '보고서에 실험 결과를 표로 정리함.',
    ],
    exampleContext: { activities: ['보고서'] },
    detect: (sentences, _text, ctx) => detectActivityOutsideList(sentences, ctx),
  },
  {
    id: 'fact-suspect-cue',
    category: '사실 의심',
    method: 'pattern',
    level: 'warn',
    basis: '학생 응답의 과학 오개념이 그대로 옮겨진 의심 표현은 자동 수정하지 않고 교사 확인 경고만 표시한다.',
    badExample: '태양 에너지가 온실 기체에 의해 지구에 보존되는 과정을 정리함.',
    goodExamples: [
      '지표가 방출하는 지구 복사 에너지를 온실 기체가 흡수·재방출해 보온되는 원리를 설명함.',
      '생태계 평형이 일시적으로 교란된 뒤 먹이 관계의 피드백으로 회복되는 과정을 이해함.',
      '지질시대의 환경 변화와 생물 대멸종 사건의 연관성을 화석 자료로 분석함.',
    ],
    detect: (sentences) => {
      const out: QualityRuleMatch[] = [];
      sentences.forEach((s, idx) => {
        for (const p of FACT_SUSPECT_CUES) {
          if (p.re.test(s)) {
            out.push({
              sentenceNo: idx + 1,
              reason: `교과 사실 의심(${p.label}): 자동 수정하지 말고 교사가 직접 확인해야 함.`,
            });
          }
        }
      });
      return out;
    },
  },
  {
    id: 'passive-outside-exposure',
    category: '세특 근거·교실 밖 노출',
    method: 'pattern',
    level: 'block',
    basis: '접수 4-41·4-13: 뉴스·영상·기사 등 교실 밖에서 수동적으로 접한 사실만 쓴 문장은 발표·보고서·분석 같은 관찰 가능한 학생 행동과 연결되지 않으면 세특 내용이 아니므로 막는다.',
    badExample: '뉴스에서 엘니뇨로 따뜻한 겨울이 지속될 것이라는 내용을 접함.',
    goodExamples: [
      '기상 자료를 분석해 엘니뇨가 겨울철 강수 분포에 미치는 영향을 발표함.',
      '뉴스 기사의 이상 고온 사례를 수업에서 배운 엘니뇨 원리와 비교해 보고서로 작성함.',
      '코일과 자석의 상대 운동 실험에서 유도 전류의 방향 변화를 측정해 표로 정리함.',
    ],
    detect: (sentences, _text, ctx) => detectPassiveOutsideExposure(sentences, ctx),
  },
  {
    id: 'inner-state-only',
    category: '관찰 근거·속마음',
    method: 'pattern',
    level: 'warn',
    basis: '접수 4-36·4-41: 세특은 교사가 관찰한 기록이므로, 속마음·감상 서술어 단독 사용 시 같은 문장·앞뒤에 관찰 가능한 행동이나 체크된 활동이 없으면 경고한다.',
    badExample: '전자기 유도에 흥미를 보임.',
    goodExamples: [
      '수업에서 배운 중화 원리를 이해하고 모둠원에게 지시약 색 변화를 설명함.',
      '코일 실험에서 전류 변화를 측정해 표로 정리함. 이를 바탕으로 전자기 유도 원리를 이해함.',
      '모둠 발표에서 자료를 제시하며 생태계 평형의 의미를 인식함.',
    ],
    exampleContext: { activities: ['모둠 발표'] },
    detect: (sentences, _text, ctx) => detectInnerStateOnly(sentences, ctx),
  },
  {
    id: 'inner-state-report',
    category: '관찰 근거·속마음',
    method: 'pattern',
    level: 'block',
    basis: '접수 7-6 선생님 기준: 세특은 교사가 관찰한 기록이므로 학생의 속마음을 「알게 되었다고 정리함」처럼 옮겨 적거나 「흥미를 보이며」처럼 이음말로 끼우지 않고, 교사가 본 행동으로 쓴다.',
    badExample: '산화 환원 반응에 흥미를 보이며 철의 부식 과정을 관찰하고 전자 이동을 알게 되었다고 정리함.',
    goodExamples: [
      '철의 부식 과정을 관찰하고 산화 환원 반응에서 전자가 이동하는 과정을 표로 정리함.',
      '코일 실험에서 전류 변화를 측정해 전자기 유도 원리를 모둠원에게 설명함.',
      '화석 자료를 비교해 지질시대 생물 변화를 시기별로 정리함.',
    ],
    detect: (sentences) => detectInnerStateReport(sentences),
  },
  {
    id: 'teacher-honorific',
    category: '문체·교사 높임',
    method: 'dictionary',
    level: 'block',
    basis: '접수 7-6 선생님 기준: 세특은 교사가 쓰는 기록이므로 「선생님께」「말씀드림」처럼 교사를 높이지 않는다.',
    badExample: '실험 결과에서 궁금한 점을 선생님께 질문해 원인을 확인함.',
    goodExamples: [
      '실험 결과에서 궁금한 점을 교사에게 질문해 원인을 확인함.',
      '풀이 과정을 교사에게 설명하며 잘못 세운 식을 스스로 고침.',
      '모둠원에게 측정 방법을 설명하고 결과를 함께 정리함.',
    ],
    detect: (sentences) => detectTeacherHonorific(sentences),
  },
  {
    id: 'no-kkadak',
    category: '낱말·소유자 규칙',
    method: 'dictionary',
    level: 'block',
    basis: BANNED_BASIS,
    badExample: BANNED_EXAMPLE,
    goodExamples: [
      '멸종위기종이 사라지면 생태계가 무너지는 이유를 정리해 보고서로 제출함.',
      '엘니뇨가 생기는 원인을 바람과 해류의 변화로 설명함.',
      '코일 속 자석의 움직임과 검류계 바늘의 변화를 관찰해 표로 정리함.',
    ],
    detect: (sentences) => detectOwnerRules(sentences),
  },
  {
    id: 'means-wedge',
    category: '짜임·수단 위치',
    method: 'pattern',
    level: 'block',
    basis: '접수 7-9(가) 소유자 규칙: 발표·보고서 같은 수단을 문장 가운데 끼우지 않고(「원리를 발표로 설명함」), 내용을 서술한 뒤 문장 끝을 「~을 발표함」「~을 보고서로 제출함」으로 맺는다. 교사가 알 수 없는 「생각을 정리함」은 「생각했다고 발표함」「생각을 정리하여 보고서를 제출함」으로 맺는다. 「배운 반응」은 「배운 내용」으로 쓴다.',
    badExample: '생태피라미드의 한 단계가 줄면 다른 단계도 변해야 생태계가 안정된다는 원리를 발표로 설명함.',
    goodExamples: [
      '생태피라미드의 한 단계가 줄면 다른 단계도 변해야 생태계가 안정된다는 원리를 발표함.',
      '에너지를 낭비하지 않아야 한다는 생각을 정리하여 보고서를 제출함.',
      '모기약이 중화 반응으로 가려움을 줄인다는 사례를 찾아 친구에게 설명함.',
    ],
    detect: (sentences) => detectMeansWedge(sentences),
  },
  {
    id: 'score-mention',
    category: '기재 금지·성적',
    method: 'pattern',
    level: 'block',
    basis: '기재요령: 세특에는 성적·점수·등급이나 그 변화를 쓰지 않는다(석차·등급은 grade-rank-mention이 맡고, 이 규칙은 점수대·점수 변화 꼴을 막음).',
    badExample: '에너지별 특징을 정리하여 보고서로 제출하고 시험 성적이 30점대에서 40점대로 오르는 변화를 보임.',
    goodExamples: [
      '에너지별 특징을 정리하여 보고서로 제출하고 틀린 문제의 풀이를 다시 정리해 친구에게 설명함.',
      '사용하지 않는 조명을 끄고 에너지 소비효율 1등급 제품을 우선 선택하는 실천 방안을 발표함.',
      '물을 가열하며 온도가 30도에서 40도로 오르는 변화를 측정해 그래프로 정리함.',
    ],
    detect: (sentences) => detectScoreMention(sentences),
  },
  {
    id: 'cliche-ending',
    category: 'AI 티·상투 종결',
    method: 'pattern',
    level: 'warn',
    basis: 'AI 티 장부: 「~한 모습을 보임」「~할 수 있게 된 모습」 같은 상투적 끝맺음을 경고한다.',
    badExample: '수업 자료를 정리하여 적극적으로 참여하는 모습을 보임.',
    goodExamples: [
      '수업 자료를 표로 정리해 모둠원에게 핵심 원리를 설명함.',
      '실험 결과를 바탕으로 오차 원인을 분석해 보고서로 작성함.',
      '탐구 과정에서 제기된 의문을 실험 설계에 반영해 검증함.',
    ],
    detect: (sentences) => {
      const out: QualityRuleMatch[] = [];
      sentences.forEach((s, idx) => {
        const m = CLICHE_ENDING_RE.exec(s);
        if (m) {
          out.push({
            sentenceNo: idx + 1,
            reason: `상투적 끝맺음(「${m[0].trim()}」): 구체적 행동 동사로 다듬기 권장.`,
          });
        }
      });
      return out;
    },
  },
  {
    id: 'empty-comparison',
    category: 'AI 티·근거 없는 비교',
    method: 'pattern',
    level: 'warn',
    basis: 'AI 티 장부: 「학기 초와 비교하여 훨씬 더」처럼 비교 과장 표현에 구체 변화 근거가 없으면 경고한다.',
    badExample: '학기 초와 비교하여 훨씬 더 성장하고 발전함.',
    goodExamples: [
      '학기 초에 비해 실험 오차의 원인을 표와 그래프로 분석하는 정확도가 높아짐.',
      '이전에 비해 모둠 토론에서 근거 자료를 제시하며 의견을 조율하는 횟수가 늘어남.',
      '단원 학습을 거치며 산화와 환원의 전자 이동을 화학식으로 구분해 설명함.',
    ],
    detect: (sentences) => {
      const out: QualityRuleMatch[] = [];
      sentences.forEach((s, idx) => {
        const m = EMPTY_COMPARISON_RE.exec(s);
        if (m && !CONCRETE_CHANGE_EVIDENCE_RE.test(s.replace(m[0], ''))) {
          out.push({
            sentenceNo: idx + 1,
            reason: `구체적 변화 근거 없는 비교 과장(「${m[0]}」)이 쓰임.`,
          });
        }
      });
      return out;
    },
  },
  {
    id: 'ending-concentration',
    category: 'AI 티·어미 쏠림',
    method: 'compare',
    level: 'warn',
    basis: 'AI 티 장부: 3문장 이상 초안에서 같은 끝맺음이 60% 이상(3회 이상) 반복되면 단조롭고 AI 티가 나므로 경고한다.',
    badExample: '산화와 환원의 원리를 이해함. 중화 반응의 조건을 이해함. 전자기 유도의 법칙을 이해함.',
    goodExamples: [
      '산화와 환원의 전자 이동을 도식으로 정리함. 중화 반응의 온도 변화를 측정해 그래프로 나타냄. 전자기 유도 실험에서 전류 방향을 확인해 설명함.',
      '생물다양성 보전 사례를 조사해 발표함. 먹이 그물 변화를 모형으로 비교하며 생태계 평형의 조건을 도출함.',
      '지시약 색 변화를 관찰해 용액의 액성을 분류함.',
    ],
    detect: (sentences) => detectEndingConcentration(sentences),
  },
  {
    id: 'question-echo',
    category: 'AI 티·문항 문구 옮김',
    method: 'compare',
    level: 'warn',
    basis: 'AI 티 장부: 설문 문항 제목의 핵심 어절을 그대로 옮겨 쓴 문장은 설문지 복붙 티가 나므로 경고한다.',
    badExample: '일상생활에서 직접 찾아본 화학 반응 사례를 정리함.',
    goodExamples: [
      '철제 자전거가 공기와 수분에 노출되어 녹스는 현상을 산화 반응으로 설명함.',
      '제산제가 위산을 중화하는 원리를 산과 염기의 반응식으로 정리함.',
      '깎아 둔 사과의 갈변을 늦추는 조건을 실험으로 비교함.',
    ],
    exampleContext: { questionTexts: ['일상생활에서 직접 찾아본 화학 반응 사례'] },
    detect: (sentences, _text, ctx) => detectQuestionEcho(sentences, ctx),
  },
  {
    id: 'intra-draft-term-inconsistency',
    category: '표기 통일',
    method: 'compare',
    level: 'warn',
    basis: '접수 4-38: 한 학생의 한 초안 안에서 같은 용어의 이표기(산림/삼림)나 띄어쓰기(온실효과/온실 효과)가 섞이면 통일이 필요하다.',
    badExample: '산림 벌채의 영향을 조사하고 삼림 보전 방안을 발표함. 또한 온실효과와 온실 효과의 차이를 정리함.',
    goodExamples: [
      '산림 벌채가 탄소 순환에 미치는 영향을 조사하고 산림 보전 방안을 발표함.',
      '온실효과로 인한 기온 상승 자료를 분석하고 온실효과의 원리를 설명함.',
      '지구온난화와 해수면 상승의 관계를 그래프로 정리해 발표함.',
    ],
    detect: (sentences, text) => detectIntraDraftTermInconsistency(sentences, text),
  },
  {
    id: 'first-person-self',
    category: '문체·1인칭',
    method: 'dictionary',
    level: 'block',
    basis: '세특 피할 것 사전 C4: 교사 관찰 기록에 1인칭 주어(저는·제가·나는)가 인용 밖 본문에 들어가면 학생 자기 서술 복사 흔적이므로 막는다.',
    badExample: '저는 산화 환원 실험에서 철의 부식 과정을 관찰하고 표로 정리함.',
    goodExamples: [
      '산화 환원 실험에서 철의 부식 과정을 관찰하고 표로 정리함.',
      '성찰 일지에 ‘내가 직접 측정해 보니 규칙이 보였다’고 적고 다음 실험에 적용함.',
      '우리 반 토의에서 실험 결과를 정리해 발표함.',
    ],
    detect: (sentences) => {
      const out: QualityRuleMatch[] = [];
      sentences.forEach((s, idx) => {
        const m = firstPersonSelf(stripQuoted(s));
        if (m) {
          out.push({
            sentenceNo: idx + 1,
            reason: `본문에 1인칭 주어(「${m[0]}」)가 남아 있어 교사 관찰 문체로 고쳐야 함.`,
          });
        }
      });
      return out;
    },
  },
  {
    id: 'character-guess',
    category: '부풀림·인성 추측',
    method: 'dictionary',
    level: 'warn',
    basis: '세특 피할 것 사전 D4(R-D4b): 관찰 행동 없이 인성 낱말을 「~것으로 판단됨」으로 추측하면 부풀림이므로 경고한다(같은 문장에 관찰 행동이 있으면 허용).',
    badExample: '체육대회 준비 과정을 지켜본 바 배려심이 뛰어날 것으로 판단됨.',
    goodExamples: [
      '모둠장으로 역할을 나누고 어려워하는 모둠원의 대본 연습을 도와 발표를 완수하게 함.',
      '자료를 해석해 결론을 도출하는 강점이 있어 실험 설계를 보완하면 탐구 능력이 더 높아질 것으로 기대함.',
      '모둠원의 의견을 정리해 발표 자료를 작성하고 역할을 조율해 책임감이 높을 것으로 보임.',
    ],
    detect: (sentences, _text, ctx) => {
      const acts = (ctx?.activities ?? []).map((a) => a.trim()).filter(Boolean);
      const out: QualityRuleMatch[] = [];
      sentences.forEach((s, idx) => {
        const m = CHARACTER_GUESS_RE.exec(s);
        if (m && !hasObservableAction(s, acts)) {
          out.push({ sentenceNo: idx + 1, reason: `관찰 행동 없이 인성을 추측함(「${m[0]}」).` });
        }
      });
      return out;
    },
  },
  {
    id: 'grade-rank-mention',
    category: '성적·석차 언급',
    method: 'dictionary',
    level: 'warn',
    basis: '세특 피할 것 사전 D5: 성취도·점수·석차 대신 수행의 특징을 서술하도록 경고한다(체력평가·통계 탐구 제외).',
    badExample: '발표 평가에서 좋은 점수를 받으며 우수한 성적을 거둠.',
    goodExamples: [
      '반복 연습으로 자료 해석 근거를 또렷하게 제시하며 모둠 발표를 완수함.',
      '학생건강체력평가에서 1등급을 받기 위해 심폐지구력 훈련 계획을 세워 실천함.',
      '모둠별 득점 자료의 평균과 표준편차를 계산해 분포 차이를 설명함.',
    ],
    detect: (sentences) => {
      const out: QualityRuleMatch[] = [];
      sentences.forEach((s, idx) => {
        if (GRADE_RANK_EXEMPT_RE.test(s)) return;
        const m = GRADE_RANK_MENTION_RE.exec(s);
        if (m) {
          out.push({
            sentenceNo: idx + 1,
            reason: `점수·성적·석차 표현(「${m[0]}」) 대신 구체적 수행 특징으로 서술하기 권장.`,
          });
        }
      });
      return out;
    },
  },
  {
    id: 'moseup-overuse',
    category: 'AI 티·상투 틀 반복',
    method: 'compare',
    level: 'warn',
    basis: '268b #4: 한 글에 「모습」이 3번 이상 나오거나 「~모습(을/이) 보임·돋보임·드러남·나타남」 틀이 세 문장 이상 되풀이되면 경고한다(작업군51: 2번까지 받음).',
    badExample: '원리를 비교하는 모습을 보임. 오차를 고치는 모습이 돋보임. 자료를 정리하는 모습이 드러남.',
    goodExamples: [
      '두 원리를 나란히 놓고 비교해 차이를 짚어 냄. 오차가 생긴 조건을 찾아 다시 맞춰 고침. 자료를 표로 정리해 핵심을 요약함.',
      '실험 결과를 그래프로 옮겨 흐름을 읽어 내는 탐구력을 보임. 모둠원 의견을 조율해 하나의 결론으로 묶음.',
      '근거의 빈틈을 찾아 질문으로 확인하는 모습을 보임. 친구의 조언을 반영해 글의 구성을 다듬음.',
    ],
    detect: (sentences, text) => {
      const out: QualityRuleMatch[] = [];
      const count = text.match(/모습/g)?.length ?? 0;
      if (count > MAX_MOSEUP_COUNT) {
        out.push({
          sentenceNo: sentences.length,
          reason: `한 글에 「모습」이 ${count}번 쓰임(${MAX_MOSEUP_COUNT}번까지 권장). 판단 낱말을 돌려 쓰지 말고 한 일과 이어지는 다양한 문장 짜임으로 바꾸기 권장.`,
        });
      }
      // 작업군51 B2: 쓰기 검사와 같은 기준(2번까지 받고 3번째부터 짚음)
      const framed = moseupFramedNos(sentences);
      if (framed.length > MAX_MOSEUP_COUNT) {
        out.push({
          sentenceNo: framed[framed.length - 1]!,
          reason: `${framed.join(', ')}번 문장이 모두 「~모습(을/이) 보임·돋보임·드러남·나타남」 틀을 반복함. 끝말만 바꾸지 말고 문장 짜임을 다르게 쓰기 권장.`,
        });
      }
      return out;
    },
  },
  {
    id: 'judgment-frame-repeat',
    category: 'AI 티·상투 틀 반복',
    method: 'compare',
    level: 'warn',
    basis: '271b #1·265g: 한 글에 「~점/강점 + 판단어(뚜렷함·돋보임·엿보임·분명함·지님 등)」 틀이 2번 이상 되풀이되면 경고한다(쓰기 흐름과 같은 기준 1번).',
    badExample: '차이를 짚어 내는 점이 뚜렷함. 기준으로 바로잡는 점이 돋보임. 판단을 고치는 점이 엿보임.',
    goodExamples: [
      '두 세포의 차이를 나란히 비교해 짚어 냄. 분류 기준을 하나로 세워 잘못 나눈 카드를 바로잡음.',
      '예상과 다른 그래프 구간을 기울기로 읽어 판단을 수정함. 옆 모둠 자료와 대조해 규칙을 확인함.',
      '온도계 위치를 조정해 안정된 값을 측정하는 태도가 엿보임. 결과표의 누락된 단위를 보완해 기록함.',
    ],
    detect: (sentences) => {
      const jeomFramed = sentences.flatMap((s, i) => (JEOM_FRAME_RE.test(s.trim()) ? [i + 1] : []));
      if (jeomFramed.length <= MAX_JEOM_COUNT) return [];
      return [
        {
          sentenceNo: jeomFramed[jeomFramed.length - 1]!,
          reason: `${jeomFramed.join(', ')}번 문장이 모두 「~점/강점 + 판단어」 틀을 반복함(${MAX_JEOM_COUNT}번까지 권장). 끝말만 바꾸지 말고 한 일로 맺거나 문장 짜임을 다르게 쓰기 권장.`,
        },
      ];
    },
  },
  {
    id: 'judgment-noun-repeat',
    category: 'AI 티·상투 틀 반복',
    method: 'compare',
    level: 'warn',
    basis: `273b: 「점이 뚜렷함」에서 「눈을 지님」처럼 다른 틀로 옮겨 가는 현상을 잡는다. 한 글 안에서 같은 판단 명사나 「판단 명사 + 판단 서술어」 짝이 ${MAX_JEOM_COUNT}번을 넘으면 경고한다.`,
    badExample: '고칠 방법을 세우는 눈을 지님. 이유를 따져 보는 눈을 보여 줌. 규칙으로 읽어 내는 감각을 드러냄.',
    goodExamples: [
      '고칠 방법을 세워 다음 그림의 연필 힘을 줄임. 그래프의 평평한 구간을 규칙으로 읽어 냄.',
      '두 세포의 차이를 배율 조건에 맞추어 비교함. 예상과 다른 측정값을 다시 재어 오차를 줄임.',
      '기준 하나로 잘못 나눈 카드를 바로잡는 태도를 보임. 옆 모둠의 자료와 대조해 결론을 확인함.',
    ],
    detect: (sentences) =>
      repeatedJudgmentNounMatches(sentences).map((m) => ({
        sentenceNo: m.sentenceNo,
        reason: m.reason,
      })),
  },
  {
    id: 'adjacent-fact-repeat',
    category: 'AI 티·이웃 문장 되풀이',
    method: 'compare',
    level: 'warn',
    basis: '271b #2: 이웃한 두 문장의 내용어 어근이 3개 이상이고 짧은 쪽 기준 45% 이상 겹치면 같은 사실을 다시 말하는 것으로 경고한다.',
    badExample: '논설문에 쓰인 예시와 근거를 나누어 살펴보고 예시와 근거가 서로 다른 것임을 배움. 논설문 속에서 예시와 근거가 다른 것임을 배우며 논지 요소의 차이를 인식함.',
    goodExamples: [
      '양파 표피와 입안 상피세포를 현미경으로 관찰하며 염색약을 넣어 핵을 찾음. 버섯을 식물로 잘못 나눈 뒤 광합성 여부로 균계로 옮김.',
      '운동장 정수기 고장 내용을 건의문으로 정리하며 날짜가 빠진 사실을 확인함. 도서관 의자 문제를 설득할 비 오는 날의 예를 덧붙여 문장을 다듬음.',
      '소설의 서술자를 바꾸어 쓰며 알 수 있는 정보의 범위를 구분함. 친구의 의견 가운데 수용 여부를 구분해 직접 표시함.',
    ],
    detect: (sentences) => detectAdjacentFactRepeat(sentences),
  },
];

/**
 * 한 학생 초안에 대해 1층 공통 문장 품질 검사를 수행한다.
 * 반환은 문장 번호·심각도(block 먼저) 순으로 정렬된다.
 */
export function checkQuality(text: string, ctx?: QualityContext): QualityIssue[] {
  const sentences = splitSentences(text);
  if (!sentences.length) return [];
  const out: QualityIssue[] = [];
  for (const rule of QUALITY_RULES) {
    for (const m of rule.detect(sentences, text, ctx)) {
      out.push({
        id: rule.id,
        level: rule.level,
        sentenceNo: m.sentenceNo,
        reason: m.reason,
      });
    }
  }
  out.sort((a, b) => a.sentenceNo - b.sentenceNo || (a.level === b.level ? 0 : a.level === 'block' ? -1 : 1));
  return out;
}
