/**
 * 1층 공통 문장 품질 규칙표 및 검사기(C1~C4).
 * 모든 규칙은 「막음(block)/경고(warn)/허용」 맥락 조건으로 정의하며,
 * 나쁜 예 1개 + 좋은 예 3개를 함께 보유한다(좋은 예 3개가 모두 통과해야 block 유지).
 * 어미(예: ~느낌)·문장 길이 취향은 2층 말투(표현 월드컵) 영역이므로 여기서 막지 않는다.
 */
import { findRatioColons, sentenceSpans } from './check';
import {
  findConceptConflicts,
  findSpacingInconsistencies,
  STANDARD_COMPOUND_SPACING,
  type ConceptConflict,
  type SpacingInconsistency,
} from './overlap';

export {
  findConceptConflicts,
  findSpacingInconsistencies,
  STANDARD_COMPOUND_SPACING,
  type ConceptConflict,
  type SpacingInconsistency,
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

/** 활동 목록이 주어졌을 때 목록 밖 활동 이름. 목록이 없으면 보지 않음(프롬프트가 일반화를 맡음) */
function detectActivityOutsideList(sentences: readonly string[], ctx?: QualityContext): QualityRuleMatch[] {
  const acts = (ctx?.activities ?? []).map((a) => a.trim()).filter(Boolean);
  if (!acts.length) return [];
  const out: QualityRuleMatch[] = [];
  sentences.forEach((s, idx) => {
    const names = [...new Set([...s.matchAll(ACTIVITY_NAME_RE)].map((m) => m[0]))].filter((n) => !acts.some((a) => a.includes(n)));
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
  /(?<![가-힣])(?:오락가락|헷갈려|헷갈리|신경\s?써|생각보다|급급|아는\s?척|되게|엄청|진짜|엄마|아빠)/g;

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
];

const HOLLOW_ENDING_RE = /(?:살피며\s*생각함|연결해\s*떠올림|익히며\s*이해함)[.?!]?\s*$/;

const MISUSED_TAMSAEK_RE =
  /(?:방향을|연결을|역할을|방안을|해결책을|분야를|있음을|있다고|활동으로|연결해)\s*탐색함/;

const FACT_SUSPECT_CUES: { label: string; re: RegExp }[] = [
  { label: '태양 에너지 온실 기체 보존 표현', re: /태양\s*에너지가.{0,16}온실\s*기체.{0,12}보존/ },
  { label: '지구의 시초 표현(진화·생물다양성 맥락)', re: /지구의\s*시초/ },
  { label: '다른 생물 수도 함께 변해야 안정 표현', re: /함께\s*변해야\s*생태계가\s*안정/ },
  { label: '산화가 작품 보존에 쓰임 표현', re: /산화가\s*작품\s*보존에\s*쓰/ },
];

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
