// 초안을 네 단계로 나누어 씀(정한 말투가 있을 때): 글감 고르기 → 쓰기 → 낯선 눈으로 읽기 → 응답·기재요령과 맞대기.
// 한 번에 모든 규칙을 지키게 하면 지시가 길어져 문장이 딱딱해지므로, 단계마다 한 가지 일만 시키고
// 코드로 확실히 잡히는 것(특수문자, 금지어, 끝맺음, 되풀이)은 지시에서 빼고 코드가 짚어 ③에 넘김.

import { checkText, niceBytes, type RecordKind } from '../../rules/check';
import { RANK1, RANK2, type ActivityGround, activityGround, activityMissingReason, meansProblems, renderMeansPlan, sizeRange, usedActivities, type MeansPlan } from '../../rules/activityUse';
import { BANNED_NOTE, eunNeun, plainWords } from '../../rules/bannedWords';
import { adjacentFactRepeat, checkQuality, shortSentenceIssues } from '../../rules/qualityRules';
import { flowProblems, wordProblems } from '../../rules/naturalFlow';
import { isMeaningless, isNoneLike, isOffTopic } from '../../survey/fidelity';
import { splitSentences } from '../../rules/toneMatch';
import {
  type SchoolInfo, type Question, type StudentResponses, type TaskDef, type WritingMode,
  NAME_QUOTES, cleanList, clubBodyProblems, compName, int, intArr, modeFocus, modeName, modeTerms, obj, renderQuestions, renderStudent, str, strArr,
} from './common';
import { type ToneDecision, renderToneDecision, toneTargets } from './tone';
import { type UnitHint, renderUnitHints } from './unitHints';

/** 280e: 한 문장 글자 수 상한. 말투 「잇기와 나누기」의 안팎(65~95자, 48~70자, 정하지 않으면 쓰기 지시의 70~120자)을 크게 넘는 자리 */
export function sentenceCharLimit(tone: ToneDecision): number {
  const join = toneTargets(tone).join;
  return join === 'joined' ? 130 : join === 'split' ? 95 : 160;
}

/**
 * 280e·접수38: 장면 수와 하한(minBytes)을 반영한 유효 문장 글자 수 상한.
 * 쓰기 지시·쓰기 검사·읽기 지시·읽기 힌트가 모두 같은 기준을 쓴다.
 */
export function effectiveSentenceCharLimit(base: Pick<StagedInput, 'tone' | 'targetBytes' | 'maxBytes'>, sceneCount: number): number {
  const baseLimit = sentenceCharLimit(base.tone);
  if (sceneCount < 2) return baseLimit;
  const { min } = sizeRange(base.targetBytes, base.maxBytes);
  const minNeededPerScene = Math.min(160, Math.ceil(minCharsOf(min) / sceneCount));
  return Math.max(baseLimit, minNeededPerScene);
}

/** 280e: 정한 길이를 크게 넘는 문장(모든 AI 공통 코드 검사) */
export function longSentenceProblems(sentences: readonly string[], limit: number): string[] {
  return sentences.flatMap((t, i) => {
    const n = [...t.trim()].length;
    return n > limit ? [`${i + 1}번 문장이 ${n}자로 너무 김(${limit}자 넘음). 같은 뜻의 말과 군말을 덜어 ${limit}자 안으로 줄일 것(한 장면은 한 문장 그대로)`] : [];
  });
}
import { MAX_JEOM_COUNT, MAX_NOUN_JUDGMENTS, nounJudgment, type JudgedUnit, judgmentKept, judgmentShapeProblems, linkProblems, repeatedEndingProblems, repeatedJudgmentEndNouns, repeatsAction } from '../../rules/judgment';

export interface StagedInput {
  mode: WritingMode;
  recordKind?: RecordKind;
  subjectName: string;
  /** 학교급·학년(모르면 없음). 지시문의 기록 이름에 붙고, 쓰는 사람의 학교급도 이것을 따름 */
  school?: SchoolInfo;
  questions: Question[];
  student: StudentResponses;
  competencyOrder: string[];
  targetBytes: number;
  maxBytes: number;
  tone: ToneDecision;
  classActivities?: string[];
  meansPlan?: MeansPlan;
  /** 이 학생 「다시 만들기」에서 선생님이 한 지시(오래된 것 → 최신) */
  instructions?: string[];
  /** 접수44: 단원의 역량과 살펴볼 점(글감 고르기에서 장면을 알아보는 단서. 역량 순서는 바꾸지 않음) */
  unitHints?: UnitHint[];
}

// ───────── 254-C: 분량을 채울 때 쓸 수 있는 것과 없는 것(글감·쓰기·다시 받기가 같은 기준을 씀) ─────────

/** 학생이 답한 문항의 활동이나 교사 체크 활동을 다룰 때 쓸 수 있는 범위 */
export const FILL_ALLOWED = '학생이 고르거나 쓴 답의 내용은 풀어 쓸 수 있다. 다만 고른 칸이 무엇을 했는지 말하지 않는 분류 이름(「인상 깊은 점」)이면 직접 쓴 답이 그 내용을 말할 때만 쓴다. 교사가 체크한 활동은 학생이 그 활동에서 한 일을 쓰는 문장에 「~ 활동에서」처럼 한 번만 붙일 수 있다. 한 일 없이 활동 이름만 잇는 문장(활동에 참여함, 활동을 함)은 쓰지 않고, 한 문장에 서로 다른 두 활동을 한 수업처럼 섞지 않는다. 문항 제목의 활동 이름은 학생이 한 일로 바꾸지 않고 단원 맥락 참고로만 쓴다.';
/** 응답에 없는 것은 분량을 채우려고도 쓰지 않음 */
export const FILL_FORBIDDEN = '응답에 없는 역할이나 맡은 일, 결과, 수치, 발견, 감정, 태도, 교사가 고르지 않은 활동 이름, 응답에 없는 발표나 보고서 같은 수단은 쓰지 않는다. 문항 글(질문 문장)이나 문항의 활동 제목을 학생이 한 일처럼 옮기지 않는다.';
/** 그래도 모자라면 늘리지 않음(분량 부족은 선생님 확인으로 올라감) */
export const FILL_STOP = '이 범위로 채워지지 않으면 억지로 늘리지 않고 짧게 끝낸다.';

/** 직접 쓴 유용한 답의 바이트가 목표의 이 비율 미만이면 「매우 짧은 답」으로 보고 억지 채우기를 막음 */
const VERY_THIN_RATIO = 0.25;
export type MaterialTier = 'veryThin' | 'medium' | 'rich';
export const MATERIAL_TIER_LABEL: Record<MaterialTier, string> = {
  veryThin: '매우 짧음',
  medium: '중간',
  rich: '충실',
};
/**
 * 나이스 바이트에서 띄어쓰기·문장부호(1B)가 섞인 실제 세특 평균 바이트/글자.
 * 근거: 262 국어 실전 결과(19편 중 7편 표본) 실측 2.430~2.457 B/자 → 2.45로 통일.
 */
export const AVG_BYTES_PER_CHAR = 2.45;
/** 하한 바이트 이상이 되게 올림 환산(글자 수 × AVG_BYTES_PER_CHAR >= bytes) */
const minCharsOf = (bytes: number): number => Math.ceil(bytes / AVG_BYTES_PER_CHAR);
/** 상한 바이트 이하가 되게 내림 환산(글자 수 × AVG_BYTES_PER_CHAR <= bytes) */
const maxCharsOf = (bytes: number): number => Math.floor(bytes / AVG_BYTES_PER_CHAR);
/** 수업 맥락에 넘길 짧은 활동·주제 이름의 최대 글자 수 */
const SHORT_CONTEXT_CHARS = 16;

const SURVEY_PROMPT_TAIL_RE = /\s*\((?:쓰기|고르기|서술|선택)\)\s*$/;
const SURVEY_ASK_ITEM = '(?:가장\\s*)?(?:기억에\\s*남는|인상\\s*깊은|어려웠던|새로\\s*알게\\s*된|배운|느낀|한\\s*일|해\\s*본\\s*일|했던\\s*일|발견한|알아낸|깨달은|중요하다고\\s*생각한|생각한|바뀐|고친)(?:\\s*(?:부분|점|것|내용|이유))?';
const SURVEY_ASK_TAIL_RE = new RegExp(`(?:\\s*(?:활동|수업|과제|탐구))?(?:에서|에\\s*대해|을\\s*통해|를\\s*통해|을\\s*하며|를\\s*하며)\\s*${SURVEY_ASK_ITEM}(?:\\s*(?:,|·|과|와|및|또는|혹은)\\s*${SURVEY_ASK_ITEM})*(?:은|는|이|가|을|를)?(?:\\s*(?:무엇인가요|무엇인지|있나요|어떠했나요|어땠나요|써\\s*주세요|적어\\s*주세요|작성해\\s*주세요|골라\\s*주세요|알려\\s*주세요))?[.?!？]*\\s*$`);
const QUESTION_END_RE = /(?:은|는|이|가)\s*(?:무엇인가요|무엇인지|있나요|어떠했나요|어땠나요)\??\s*$/;
const CLAUSE_BREAK_RE = /(?:읽고|듣고|보고|찾고|들어|골라|따져|거쳐)\s+/g;

/** 긴 문항 제목·활동 이름을 수업 맥락용 짧은 구절로 줄임(반 전체가 같은 긴 문구를 옮겨 쓰는 것을 막음) */
export function shortContextLabel(raw: string): string {
  let s = raw.replace(/\s+/g, ' ').trim();
  s = s.replace(SURVEY_PROMPT_TAIL_RE, '').trim();
  s = s.replace(SURVEY_ASK_TAIL_RE, '').trim();
  s = s.replace(QUESTION_END_RE, '').trim();
  s = s.replace(/[.?!？]+$/, '').trim();
  if ([...s].length > SHORT_CONTEXT_CHARS) {
    const breaks = [...s.matchAll(CLAUSE_BREAK_RE)];
    for (let i = breaks.length - 1; i >= 0; i--) {
      const tail = s.slice(breaks[i]!.index! + breaks[i]![0].length).trim();
      if ([...flat(tail)].length >= 4) {
        s = tail;
        break;
      }
    }
  }
  if ([...s].length > SHORT_CONTEXT_CHARS) {
    const words = s.split(' ').filter(Boolean);
    const picked: string[] = [];
    for (let i = words.length - 1; i >= 0; i--) {
      const next = [words[i]!, ...picked].join(' ');
      if (picked.length && [...next].length > SHORT_CONTEXT_CHARS) break;
      picked.unshift(words[i]!);
    }
    // 276a #3: 뒤에서 자른 첫 낱말이 앞 목적어에 걸린 이음말(「기준을 세워」의 「세워」)이면 목적어 없이 남지 않게 함(「세워 다섯 계로 분류하기」로 잘리던 것)
    const cut = words.length - picked.length;
    // 목적어를 붙여도 짧으면 붙이고(「서술자를 바꾸어 한 장면 다시 쓰기」), 길면 이음말을 뗌. 어느 쪽이든 반 전체가 옮겨 쓸 긴 이름은 되지 않음
    if (cut > 0 && picked.length > 1 && GOVERNED_RE.test(words[cut - 1]!) && LEAD_LINK_RE.test(picked[0]!)) {
      if ([...[words[cut - 1]!, ...picked].join(' ')].length <= SHORT_CONTEXT_CHARS + OBJECT_SLACK_CHARS) picked.unshift(words[cut - 1]!);
      else picked.shift();
    }
    s = picked.join(' ');
  }
  return s;
}
/** 276a #3: 이음말 앞 목적어를 붙일 때 SHORT_CONTEXT_CHARS를 넘어도 되는 글자 수 */
const OBJECT_SLACK_CHARS = 6;
/** 목적어·부사어 자리 조사로 끝난 낱말 */
const GOVERNED_RE = /[가-힣](?:을|를|으로|로|에게|에)$/;
/** 앞 낱말을 받아 뒤로 잇는 꼴(「세워」, 「나눠」, 「맞추어」, 「정하고」, 「바꾸며」) */
const LEAD_LINK_RE = /^[가-힣]*(?:[워눠춰쳐혀켜려겨펴]|[가-힣][어아여]|해|하고|하며|하여|고|며)$/;

// ───────── ① 글감 고르기 ─────────

/** 알맹이: 알아내거나 판단하거나 해낸 것 */
export interface SceneStep { kind: '한 일' | '알맹이'; what: string }
export interface Scene {
  /** 무엇을 다루었나 */
  topic: string;
  /** 일이 일어난 차례대로. 한 일과 알맹이를 따로 모으면 차례가 사라지므로 한 줄로 늘어놓음 */
  steps: SceneStep[];
  questionNos: number[];
  /** 이 장면에서 가장 뚜렷이 드러난 역량(역량 순서 목록의 이름 그대로) */
  competency: string;
  /** 교사의 판단: 그 역량이 이 학생에게서 어떤 모습으로 드러났는지(이 장면의 알맹이에 기댐). 글에 그대로 들어감 */
  judgment: string;
  /** 문장을 맺을 활동(목록의 글자 그대로). 없으면 빈 문자열 */
  activity: string;
  /** 280c: 이 장면에 세특에 쓸 배움·생각·행동이 있는가(AI가 뜻으로 판정). 없음은 코드가 빼고, 빈약은 쓰되 선생님 보충 경고. 없으면 있음으로 봄 */
  substance?: Substance;
  /** 280c: substance를 그렇게 본 이유 한 줄 */
  substanceReason?: string;
}
export type Substance = '있음' | '빈약' | '없음';
const SUBSTANCES: readonly Substance[] = ['있음', '빈약', '없음'];
/** 280c: 글감 고르기가 「없음」으로 표시한 장면(세특에 쓸 배움·행동이 없음) */
export const isEmptyScene = (s: Pick<Scene, 'substance'>): boolean => s.substance === '없음';
export interface MaterialOutput {
  status: 'ok' | 'insufficient';
  insufficientReason: string;
  scenes: Scene[];
  competencies: { name: string; reason: string; questionNos: number[] }[];
}

const MAX_SCENES = 4;
/** 271a #6: 판단 구절 가운데 「~하는 점」으로 끝나도 되는 수 */
const MAX_POINT_JUDGMENTS = MAX_JEOM_COUNT;
/** 한 장면(근거 → 역량 → 판단)을 쓰는 데 드는 글자 수 어림 */
const SCENE_CHARS = 120;
/** 분량에 맞는 장면 수: 750바이트면 3개(한 문장 90~110자 안팎), 1500바이트면 4개. 활동을 늘어놓지 않도록 많아야 4개 */
export const sceneLimit = (targetBytes: number): number => Math.max(2, Math.min(MAX_SCENES, Math.ceil(targetBytes / AVG_BYTES_PER_CHAR / SCENE_CHARS)));
/** 한 역량에 장면은 하나까지(둘째 장면은 다른 역량이 모자랄 때만) */
const SCENES_PER_COMPETENCY = 1;
const factsOf = (s: Scene): string[] => cleanList(s.steps.map((x) => x.what));
/** 이유를 밝혀 고른 일과, 조건을 같게 둔 일. AI가 「한 일」로 적어도 이 학생의 판단이므로 알맹이로 봄 */
const CHOSE_RE = /(?:[아어여라해워와]서|므로|(?:이|기|던)? 때문에|이유로|고 싶어|려고)\s(?:.*\s)?(?:고름|골라|골랐|정함|정해|택함|선택함|선택해)|(?:같게|똑같이)\s(?:.*\s)?(?:둠|두고|맞춤|맞추|함$)/;
const coreOf = (s: Scene): string[] => cleanList(s.steps.filter((x) => x.kind === '알맹이' || CHOSE_RE.test(x.what)).map((x) => x.what));
const flat = (x: string): string => x.replace(/\s+/g, '');

/** 직접 쓴 답이 이만큼이면 보기에서 고른 답은 글감으로 삼지 않고 뜻을 알아보는 데만 씀(고른 문구를 옮긴 문장이 반마다 똑같고 어색해짐) */
export const ENOUGH_WRITTEN = 3;
/** 장면이 될 만한 답의 글자 수(공백 뺌) */
const WRITTEN_CHARS = 12;
const NOTHING_RE = /^(?:없|모르|모름|몰라|해당없음|글쎄)/;

export function enoughWritten(questions: readonly Question[], student: StudentResponses): boolean {
  const choice = new Set(questions.filter((q) => q.choice).map((q) => q.no));
  return student.answers.filter((a) => !choice.has(a.no) && [...flat(a.text)].length >= WRITTEN_CHARS && !NOTHING_RE.test(flat(a.text))).length >= ENOUGH_WRITTEN;
}

/** 직접 쓴 답과 보기에서 고른 답을 나누어 보임(표시가 없으면 한 묶음). 직접 쓴 답이 넉넉해도 고른 답이 없으면 「15초에 45번」이 무엇을 센 것인지 알 수 없음 */
export function renderAnswers(questions: readonly Question[], student: StudentResponses): string {
  const choice = new Set(questions.filter((q) => q.choice).map((q) => q.no));
  if (!choice.size) return renderStudent(student);
  const part = (want: boolean): string => renderStudent({ ...student, answers: student.answers.filter((a) => choice.has(a.no) === want) });
  if (enoughWritten(questions, student)) return `### 직접 쓴 답\n${part(false)}\n\n### 뜻을 알아보는 데만 쓰는 고른 답(글에 옮기지 않음)\n${part(true)}`;
  return `### 직접 쓴 답\n${part(false)}\n\n### 보기에서 고른 답(반 학생이 모두 같은 문구를 냄)\n${part(true)}`;
}

/** 체크된 활동 가운데 학생 답에 드러난 것과 그 자리. 드러나지 않은 활동은 쓰지 않음 */
export function groundsOf(input: Pick<StagedInput, 'classActivities' | 'questions' | 'student'>): Map<string, ActivityGround> {
  const answered = input.questions.map((q) => ({ no: q.no, title: q.text, answer: input.student.answers.find((a) => a.no === q.no)?.text ?? '', ...(q.choice ? { choice: true } : {}) }));
  // 접수45: 반 활동 목록을 알려진 보기로 넘겨, 쉼표가 든 활동 이름이 고른 답에서 깨지지 않게 함
  const acts = cleanList(input.classActivities);
  return new Map(acts.flatMap((a) => {
    const g = activityGround(a, answered, acts);
    return g ? [[a, g] as const] : [];
  }));
}

const HANJA_RE = /[\u4e00-\u9fff]+/g;
/** 기재요령 3-1(문자는 한글로). 학생이 한자를 쓴 답에만 붙임: 소리만 남기면 무엇을 말하는지 알 수 없으므로 뜻을 함께 씀 */
const HANJA_NOTE = '한자는 한글로 적는다. 글자 하나는 뜻과 소리를 함께(「뫼 산 자」, 「집 가 자」), 성어와 구절은 소리로 적고(「백문불여일견」) 뜻이 드러나게 한다. 「산은 산을 닮아」, 「필이 꼭이라는 뜻」처럼 소리만 적지 않는다. 응답에서 뜻을 알 수 없는 글자는 빼고, 뜻을 지어 넣지 않는다.';
const hasHanja = (student: StudentResponses): boolean => student.answers.some((a) => a.text.search(HANJA_RE) >= 0);

/** 276a #2: 답이 넉넉한데 장면이 비었을 때 다시 받는 이유 */
const EMPTY_SCENES_NOTE = 'status가 ok인데 scenes가 비어 있음. 학생 응답에 내용 있는 답이 있으므로 그 답으로 장면을 낼 것';

/** 276a #1: 활동 목록 줄에 붙인 꼬리표(「(1, 2번 문항. 답: …)」, 「(한 번만)」, 「(교사 체크…)」)를 AI가 이름과 함께 옮긴 것 */
const ACTIVITY_TAG_RE = /\s*[(:：]\s*(?:\d+(?:\s*[,，]\s*\d+)*\s*번\s*문항|한\s*번만|교사\s*체크)[^)]*\)?\s*$/;
/** 글감의 activity를 목록 이름으로 되돌림: 꼬리표와 이름을 감싼 「」를 뗌. 목록에 있는지는 check가 봄(없으면 지금처럼 거절) */
export const activityName = (raw: string): string => raw.trim().replace(ACTIVITY_TAG_RE, '').trim().replace(/^「(.*)」$/, '$1').trim();

export const materialTask: TaskDef<StagedInput, MaterialOutput> = {
  name: 'material',
  retryOnCheck: 1,
  isEmpty: (o) => o.status !== 'ok' || !o.scenes.length,
  clean: (o) => ({
    ...o,
    scenes: o.scenes.map((s) => ({ ...s, topic: plainWords(s.topic), judgment: plainWords(s.judgment), activity: activityName(s.activity), steps: s.steps.map((x) => ({ ...x, what: plainWords(x.what) })), substance: SUBSTANCES.includes(s.substance as Substance) ? s.substance : '있음', substanceReason: plainWords(s.substanceReason ?? '') })),
    competencies: o.competencies.map((c) => ({ ...c, reason: plainWords(c.reason) })),
  }),
  prefix: '',
  build: (input) => {
    const mt = modeTerms(input.mode);
    const grounds = groundsOf(input);
    // 268b #1: 교사가 체크한 활동은 학생 답에 안 드러나도 글감 「## 활동 목록」에 넣음
    const checked = cleanList(input.classActivities);
    const acts = checked.map((a) => [a, grounds.get(a)] as const);
    const limit = sceneLimit(input.targetBytes);
    return {
      effort: 'low',
      maxTokens: 5000,
      schema: obj({
        status: { type: 'string', enum: ['ok', 'insufficient'] },
        insufficientReason: str,
        scenes: { type: 'array', items: obj({ topic: str, steps: { type: 'array', items: obj({ kind: { type: 'string', enum: ['한 일', '알맹이'] }, what: str }) }, questionNos: intArr, competency: str, judgment: str, activity: str, substance: { type: 'string', enum: [...SUBSTANCES] }, substanceReason: str }) },
        competencies: { type: 'array', items: obj({ name: str, reason: str, questionNos: intArr }) },
      }),
      system: `# 작업: 글감 고르기

학생 한 명의 설문 응답에서 ${modeName(input.mode, input.subjectName, input.school)}에 쓸 장면을 고른다. 글은 쓰지 않는다. 고른 글감만 보고 다른 사람이 글을 쓴다.

- 장면 하나는 한 주제를 두고 학생이 한 일 전체다. 같은 주제를 다룬 답이 여러 문항에 흩어져 있으면 한 장면으로 모은다. 활동을 모두 늘어놓지 않는다. 역량이 가장 잘 드러난 장면부터 ${limit}개까지 고른다. 응답이 많으면 중요한 장면만 고르고, 응답이 적어 고른 장면으로 분량(${maxCharsOf(input.targetBytes)}자 안팎)을 채우기 어려우면 답을 버리지 않고 쓸 수 있는 답을 모두 장면에 담는다.
- 학생이 스스로 판단한 것, 고친 것, 비교한 것, 이유를 밝힌 것이 있는 장면을 먼저 고른다. 표로 정리했다, 자료를 찾았다, 토의에 참여했다처럼 했다는 말뿐이고 내용이 없는 것은 다른 장면이 넉넉할 때 장면으로 삼지 않는다. 응답이 적으면 그 답도 학생이 쓴 말 그대로 한 일로 담고, 쓸 만한지는 substance로 표시한다. 문항 글을 학생이 한 일로 옮기지 않고, 응답에 없는 역할, 결과, 수치를 붙이지 않는다.
- 고르는 차례: 역량 순서 1위부터 내려가며, 그 역량이 응답에 근거와 함께 드러난 장면을 찾는다. 한 역량에는 가장 뚜렷한 장면 하나만 고른다. 근거가 없는 역량은 건너뛰고 지어서 채우지 않는다. 목록의 어느 역량도 뚜렷하지 않은 장면은 응답이 적을 때만 competency와 judgment를 비워 담는다(근거 없는 역량을 붙이지 않는다). 장면은 고른 역량의 순서대로 둔다.
- topic은 무엇을 다루었나다. steps에는 있었던 일을 일어난 차례대로 하나씩 적는다. 무엇을 어떻게 했는지는 「한 일」, 무엇을 알아내거나 판단하거나 해냈는지, 무엇을 왜 골랐는지, 무엇을 바꾸고 무엇을 같게 두었는지는 「알맹이」로 표시하되, 종류끼리 모으지 말고 차례를 지킨다. 응답에 처음, 그다음, 나중 같은 말이 있으면 그 차례를 따르고, 없으면 응답에 적힌 순서대로 둔다. 예상이 빗나가거나 막혔다가 고친 일, 생각이 흔들리거나 바뀐 일은 그 앞뒤를 모두 적는다. 응답에 있는 것만 적고 없으면 비운다. 이유는 응답이 이유라고 말한 것만, 그렇게 정한 일과 한 줄에 이유부터 적는다. 두 일을 매끄럽게 이으려고 사정을 지어 넣지 않는다. 학생이 쓴 말이 가리키는 범위를 넓히거나 좁히지 않는다.
- steps의 주인은 언제나 이 학생이다. 친구나 팀이 한 일은 이 학생이 한 일에 붙여 적는다(「친구가 득점함」이 아니라 「패스하여 친구의 득점을 도움」). 설문에 답한 것은 한 일이 아니므로 「쉽게 외웠다고 밝힘」처럼 적지 않고 「모양을 떠올려 외움」처럼 그때 한 일로 적는다.
- 학생이 어림하거나 그렇게 여긴 것은 알아낸 사실이 아니라 판단이나 생각으로 적는다.
- 알맹이가 하나도 없는 장면은 고르지 않는다. 무엇을 보고 그렇게 여겼는지가 없는 깨달음이나 누구나 할 짐작은 알맹이가 아니다. 응답이 넉넉하면 장면 수를 채우려 하지 않고, 응답이 적으면 그런 장면도 한 일로 담되 substance를 빈약이나 없음으로 표시한다. 응답이 흐릿해 뜻이 하나로 잡히지 않는 말, 아직 헷갈린다거나 더 궁금하다는 말, 책에 그렇게 나온다는 덧붙임은 적지 않는다. 무엇을 고쳤는지 빠진 답(「순서를 바꿔서 고쳤어요」)은 문항이나 고른 답으로 짐작해 해결한 일로 적지 않으며, 다른 장면이 있으면 그 장면은 뺀다. 사건, 작품, 실험의 이름은 학생이 쓴 표기 하나로 맞춘다.
- ${NAME_QUOTES} 이름은 학생이 쓴 그대로 적고, 이름이 아니라 학생이 한 말이면 무엇에 관한 것인지로 풀어 적는다. 어려운 낱말을 쉬운 말로 바꾼 일은 낱말을 옮기지 말고 그렇게 했다고만 적는다.
- 「보기에서 고른 답」이 따로 있으면 직접 쓴 답이 적은 학생이다. 고른 칸이 무엇을 했는지 말하지 않는 분류 이름(「인상 깊은 점」, 「더 알고 싶은 것」)이면 그 이름만으로는 한 일이 되지 않으므로, 고른 칸 이름뿐인 장면은 substance를 없음으로 둔다. 고른 칸은 직접 쓴 답의 뜻을 알아보는 데 쓰고 구체적인 내용을 보태지 않는다. 직접 쓴 답에 구체적인 내용이 있으면 그것으로 장면을 만들고, 무엇을 두고 한 일인지 알 수 없는 것은 뺀다.
- 「뜻을 알아보는 데만 쓰는 고른 답」은 직접 쓴 답에서 빠진 말을 알아보는 데만 쓰고 글감으로 옮기지 않는다. 횟수와 수치는 무엇을 센 것인지 문항과 고른 답까지 보고 함께 적으며, 그래도 모르면 뺀다.
- 가족, 뉴스, 영상처럼 ${mt.outside}에서 얻은 것은 이름을 빼고 적는다. 점수와 등급, 학생 이름은 적지 않는다.
- activity: 그 장면에 붙일 활동. 목록의 「」 안 이름만 글자 그대로 적고, 뒤에 적힌 문항 번호와 설명은 옮기지 않는다. 목록에 문항 번호가 붙어 있으면 그 문항의 장면에 붙이고, 「한 번만」이라고 적힌 활동(발표, 보고서 제출 등)은 응답에 관련 표현이 없거나 남에게 내보일 구체적인 결과나 의견이 부족하면 붙이지 않고 빈 문자열로 둔다. 「교사 체크·학생 답에 없음」이라고 적힌 활동은 그 장면의 한 일이 그 활동에서 한 일일 때만 한 번 붙이고, 학생 반응·역할·결과는 지어내지 않는다. 그런 장면이 없으면 하나도 붙이지 않는다. 한 장면에는 활동을 하나만 붙이고, 다른 활동에서 한 일을 한 장면에 섞지 않는다. 붙일 때는 교사가 고른 활동 이름만 적는다.
- 문항 제목에 적힌 활동 이름은 학생이 실제로 한 「한 일」로 옮겨 적지 않는다(예: 문항이 「논설문의 논증 방법을 찾고 근거가 타당한지 따지기」여도 학생 답에 없는 「논증 방법을 찾음」을 steps에 넣지 않음). steps에는 학생 응답에 실제로 적힌 일만 담는다.
- competency: 그 장면에서 가장 뚜렷이 드러난 역량 하나. 역량 순서 목록의 이름 그대로 적는다.
- judgment: 교사가 그 장면을 보고 내리는 판단. 그 역량이 이 학생에게서 어떤 모습으로 드러났는지를 이 장면의 알맹이에 기대어 한 구절(15~40자)로 적는다. 글을 쓰는 사람이 한 일을 쓴 뒤 이 구절로 맺을 수 있게(「~하며 + 이 구절 + 을 보임」), 「~하는 + 그 장면에 맞는 명사」로 두거나 「반례 하나로 자기 규칙을 되짚어 고침」처럼 동사로 맺는다. 이 명사는 한 일이 보여 준 성질이지 한 일을 하는 도구가 아니므로, 「~으로」나 「~을 바탕으로」를 붙여 뒤의 한 일을 이끌게 쓸 말로 짓지 않는다. substance가 없음인 장면은 판단을 지어 붙이지 않고 빈 문자열로 두고, 빈약인 장면의 판단은 그 짧은 답이 보여 주는 만큼만 적고 부풀리지 않는다. 명사로 둘 때는 그 명사 뒤에 서술어만 덧붙여야 뜻이 서는 일 이름(무엇을 하는 일)이 아니라 이 학생이 보인 성질을 가리키는 말로 둔다. 끝말은 고정된 목록에서 고르지 않고 그 장면의 알맹이에 맞게 장면마다 달리 쓰며, 한 학생 안에서 같은 끝 명사나 「~하는 점」을 되풀이하지 않는다(태도, 끈기, 방식, 자세 등). 한 학생에서 「~하는 + 명사」로 맺는 판단은 하나까지만 두고, 나머지는 동사로 맺는다(그래야 글의 문장 끝이 「~을 보임」으로 되풀이되지 않는다). 이름만 붙인 빈말(「뛰어난 탐구력」, 「적극적인 태도」)이 아니라 이 장면을 지켜본 교사만 쓸 수 있는 말이어야 한다. 그렇다고 한 일을 다시 말하지도 않는다. 한 일을 한 단계 위에서 묶어 그 일이 보여 주는 역량의 성질을 말하고, 한 일에 나온 수, 이름, 물건은 판단에 다시 쓰지 않는다(한 일 「홀수인데 지워진 15를 보고 홀수 줄을 통째로 고르면 안 된다고 고침」 → 판단 「반례 하나로 자기 규칙을 되짚어 고치는」, 「15를 보고 홀수 줄 선택을 바로잡는」은 한 일을 되풀이한 것). ${judgmentStyle(input.tone)} 한 장면에서 한 번 본 것이므로 늘, 항상, 꾸준히 같은 말을 쓰지 않고, 탁월함, 매우 뛰어남처럼 근거보다 큰 말을 쓰지 않는다. 판단은 알맹이가 보여 주는 것까지만 말한다. ${NO_PUFF}
- competencies: 역량 순서 목록에서 응답에 근거가 있는 것 모두. 이름은 목록 그대로, reason은 응답 속 장면으로 한 줄(40자 안팎, 명사형 어미).
- substance: 이 장면에 세특 문장으로 쓸 만한 이 학생의 배움, 생각, 행동이 있는지를 뜻으로 판정한다. 글자 수나 낱말 수로 정하지 않는다. 짧아도 무엇을 어떻게 했는지나 무엇을 알게 되었는지가 있으면 있음이다(「핵심어에 동그라미 치고 묶음」). 활동에 관한 짧은 감정이나 평가뿐이면 빈약이다(「힘들었음」, 「신기했음」). 활동을 했다는 사실뿐이라 문항 제목이 이미 말하는 것(지도 읽기 활동에서 「지도를 봤음」), 활동과 상관없는 몸의 느낌(「다리가 아팠음」), 문항이 물은 활동과 관계없는 일(그 활동 안에서 일어났다고 답에 나오지 않는 수업 밖의 일이나 기분), 고른 칸 이름뿐인 것, 활동 이름만 남는 것, 뜻이 없는 답(「그냥」, 「몰라」)은 없음이다. substanceReason에 그렇게 본 이유를 한 줄로 적는다. 문항이 물은 활동과 관계없는 답은 그 문항의 활동 이름이나 제목을 topic과 activity에 붙여 수업 안에서 한 일로 만들지 않는다. 없음인 장면도 지우지 말고 표시해서 낸다(코드가 뺀다).
- 응답이 한두 개뿐이거나 짧아도 insufficient로 하지 않는다. 직접 쓴 답이 적으면 직접 쓴 답마다 빠짐없이 장면에 넣고(쓸 수 없는 답도 빼지 말고) substance로 쓸 만한지 표시한다. status가 ok이면 scenes를 비워 내지 않는다. 앞 응답의 고칠 점을 지적받아 다시 낼 때도 장면을 모두 지우지 않고, 지적받은 줄만 고쳐 장면은 낸다. 답이 모두 비었거나 「없음」, 「모름」뿐일 때만 status를 insufficient로 하고 이유를 한 문장으로 적는다.${hasHanja(input.student) ? `\n- ${HANJA_NOTE}` : ''}${modeFocus(input.mode, 'draft', input.questions)}`,
      user: [
        `## 역량 순서(1위부터)\n${input.competencyOrder.map((c, i) => `${i + 1}. ${compName(c)}`).join('\n')}`,
        // 276a #1: 이름을 「」로 감싸고 붙일 자리는 뒤에 따로 적음(이름 뒤 괄호째 activity로 옮겨 적던 것을 줄임)
        `## 활동 목록(activity에는 「」 안의 이름만 적음)\n${acts.map(([a, g]) => `- 「${a}」: ${!g ? '교사 체크·학생 답에 없음, 그 활동에서 한 일인 장면에만 한 번 붙임·학생 반응 지어내기 금지' : g.open ? '한 번만' : `${g.nos.join(', ')}번 문항${g.quote ? `. 답: ${g.quote}` : ''}`}`).join('\n') || '(없음)'}`,
        input.meansPlan && acts.length > 1 ? `## 붙일 수 있는 활동이 여럿일 때 고르는 순서\n${renderMeansPlan(input.meansPlan)}` : '',
        `## 문항\n${renderQuestions(input.questions)}`,
        `## 학생 응답\n${renderAnswers(input.questions, input.student)}`,
        renderUnitHints(input.unitHints),
        cleanList(input.instructions).length ? `## 선생님이 이 학생에게 부탁한 것\n${cleanList(input.instructions).map((x) => `- ${x}`).join('\n')}` : '',
      ].filter(Boolean).join('\n\n'),
    };
  },
  check: (out, input) => {
    if (out.status !== 'ok') return out.insufficientReason.trim() ? [] : ['insufficient인데 이유가 없음'];
    const p: string[] = [];
    const nos = new Set(input.student.answers.map((a) => a.no));
    const order = new Set(input.competencyOrder.map(compName));
    const acts = cleanList(input.classActivities);
    // 254-C: ok인데 장면이 없어도 check로는 거르지 않음. 276a #2: 중간·넉넉한 답이면 softCheck가 한 번 다시 받고, 그래도 비면 runStaged가 답으로 되메움
    out.scenes.forEach((s, i) => {
      if (!factsOf(s).length && !isEmptyScene(s)) p.push(`장면 ${i + 1}: steps가 비어 있음`);
      for (const n of s.questionNos) if (!nos.has(n)) p.push(`장면 ${i + 1}: 없는 문항 번호 ${n}`);
      if (s.activity.trim() && !acts.includes(s.activity.trim())) p.push(`장면 ${i + 1}: 활동 목록에 없는 활동 「${s.activity}」`);
    });
    for (const c of out.competencies) if (!order.has(compName(c.name))) p.push(`순서 목록에 없는 역량 ${c.name}`);
    return p;
  },
  // 장면의 역량과 판단은 한 번 다시 받고, 그래도 남으면 코드가 고른 장면만 씀(학생 글을 잃지 않게)
  softCheck: (out, input) => {
    if (out.status !== 'ok') return { fix: [], note: [] };
    const order = new Set(input.competencyOrder.map(compName));
    // 응답이 적어 역량과 판단을 함께 비워 둔 장면은 역량·판단으로는 다시 받지 않음(근거 없는 역량을 붙이게 하지 않음).
    // 276a #4: 문항 제목을 한 일로 옮긴 줄은 역량·판단이 비어도 다시 받음(과학 10120)
    // 280c: 「없음」 장면은 코드가 빼므로 역량·판단으로 다시 받지 않음
    const fix = out.scenes.flatMap((s, i) => isEmptyScene(s) ? [] : [
      ...(!s.competency.trim() && !s.judgment.trim() ? [] : [
        ...(order.has(compName(s.competency)) ? [] : [`장면 ${i + 1}: 역량 「${s.competency}」이 역량 순서 목록에 없음. 목록의 이름 그대로 적을 것`]),
        ...judgmentShapeProblems(s.judgment).map((m) => `장면 ${i + 1}: ${m}`),
        ...(s.judgment.trim() && repeatsAction(s.judgment, [s.topic, ...factsOf(s)]) ? [`장면 ${i + 1}: 판단 「${s.judgment.trim()}」이 한 일을 되풀이함. 한 일에 나온 수, 이름, 물건을 빼고 그 일이 보여 주는 역량의 성질로 쓸 것`] : []),
      ]),
      ...questionActivityEchoProblems(s, input).map((m) => `장면 ${i + 1}: ${m}`),
    ]);
    // 276a #2: 답이 넉넉한(중간·넉넉) 학생인데 장면을 하나도 내지 않았으면 한 번 다시 받음(10108·10117). 매우 짧은 답은 지금처럼 답으로 되메움
    if (!out.scenes.length && materialTier(input) !== 'veryThin') fix.push(EMPTY_SCENES_NOTE);
    // 271a #6·273b3·접수38: 끝 명사 중복과 「~하는 + 명사」 개수는 문체 경고이므로 재시도(fix)하지 않고 note로 넘김(읽기·쓰기 단계에서 끝맺음 다듬음)
    const note: string[] = [];
    for (const r of repeatedJudgmentEndNouns(out.scenes.map((s) => s.judgment))) {
      if (r.noun === '점') note.push(`장면 ${r.nos.join(', ')}의 판단이 모두 「~하는 점」으로 끝남. ${MAX_POINT_JUDGMENTS}개까지만 두고 나머지는 그 장면의 한 일에 맞는 다른 명사(태도, 끈기, 방식, 자세 등)로 맺을 것`);
      else note.push(`장면 ${r.nos.join(', ')}의 판단이 모두 「~하는 ${r.noun}」으로 끝남. ${MAX_JEOM_COUNT}개까지만 두고 나머지는 그 장면의 한 일에 맞는 다른 명사로 맺을 것`);
    }
    // 280e: 「~하는 + 명사」 판단 개수 제한은 문체 경고(note)로 남김
    const nouns = out.scenes.flatMap((s, i) => (!isEmptyScene(s) && s.judgment.trim() && nounJudgment(s.judgment) ? [i + 1] : []));
    if (nouns.length > MAX_NOUN_JUDGMENTS) note.push(`장면 ${nouns.join(', ')}의 판단이 모두 「~하는 + 명사」 꼴이라 글의 문장 끝이 「~을 보임」으로 되풀이됨. 명사로 맺는 판단은 ${MAX_NOUN_JUDGMENTS}개까지만 두고, 나머지는 「반례 하나로 자기 규칙을 되짚어 고침」처럼 그 장면에서 학생이 보인 것을 동사로 맺을 것`);
    return { fix, note };
  },
};

/** 판단 구절을 어떻게 맺을지: 선생님이 고른 「한 일과 역량」 말투를 따름 */
function judgmentStyle(tone: ToneDecision): string {
  const focus = toneTargets(tone).focus;
  if (focus === 'act') return '역량 이름(분석력, 태도, 능력 같은 말) 대신 행동에서 읽히는 특성으로 맺되 「모습」에만 기대지 않는다(보기: 장면이 「종이 다리가 내려앉자 접는 모양을 바꾸어 비교하고 물결 모양이 더 버팀을 찾음」이면 「막힌 자리에서 조건을 하나씩 바꾸어 원인을 좁혀 가는 끈기」나 「원인을 좁혀 가는 태도」). 장면마다 끝 명사를 달리한다.';
  if (focus === 'named') return '그 역량의 이름으로 맺는다(보기: 장면이 「종이 다리가 내려앉자 접는 모양을 바꾸어 비교하고 물결 모양이 더 버팀을 찾음」이면 「막힌 자리에서 조건을 하나씩 바꾸어 원인을 좁혀 가는 탐구력」).';
  return '보기: 장면이 「종이 다리가 내려앉자 접는 모양을 바꾸어 비교하고 물결 모양이 더 버팀을 찾음」이면 「막힌 자리에서 조건을 하나씩 바꾸어 원인을 좁혀 가는 탐구력」.';
}

/**
 * 역량 순서가 글을 정함: 장면을 역량 순위대로 놓고, 한 역량에 한 장면, 분량에 맞는 수만 남김.
 * 목록에 없는 역량의 장면과 판단이 빈 장면은 다른 장면이 남을 때 뺌. 같은 순위끼리는 받은 차례를 지킴.
 */
export function rankScenes(scenes: readonly Scene[], order: readonly string[], limit: number): Scene[] {
  const rank = new Map(order.map((c, i) => [compName(c), i] as const));
  const good = scenes.filter((s) => rank.has(compName(s.competency)) && s.judgment.trim());
  // 판단 있는 장면이 하나도 없으면 목록 안 역량의 장면을 쓰고, 그것도 없을 때만 받은 그대로(빈 글을 내지 않게)
  const listed = scenes.filter((s) => rank.has(compName(s.competency)));
  const pool = good.length ? good : listed.length ? listed : [...scenes];
  const at = (s: Scene): number => rank.get(compName(s.competency)) ?? order.length;
  const sorted = pool.map((s, i) => ({ s, i })).sort((a, b) => at(a.s) - at(b.s) || a.i - b.i).map((x) => x.s);
  const per = new Map<string, number>();
  const first: Scene[] = [];
  const spare: Scene[] = [];
  for (const s of sorted) {
    const k = compName(s.competency);
    const n = per.get(k) ?? 0;
    per.set(k, n + 1);
    (n < SCENES_PER_COMPETENCY ? first : spare).push(s);
  }
  // 근거가 있는 역량이 모자라 분량이 남을 때만 같은 역량의 둘째 장면을 씀(순위 자리에 끼워 넣음)
  const keep = [...first, ...spare].slice(0, limit);
  return sorted.filter((s) => keep.includes(s));
}

// ───────── ② 쓰기 ─────────

export interface WriteInput { base: StagedInput; scenes: Scene[] }
/** 문장마다 어느 장면을 썼고 그 안의 교사 판단이 무엇인지(판단이 없는 둘째 문장이면 빈 문자열) */
export interface WritePart { scene: number; text: string; judgment: string }
export interface WriteOutput { parts: WritePart[] }
const textsOf = (out: WriteOutput): string[] => out.parts.map((p) => p.text);

/** AI가 준 문장의 겉모양을 부르지 않고 바로잡음: 앞에 붙은 번호, 큰따옴표와 낫표, 절대 쓰지 않는 말 */
export const tidy = (s: string): string => plainWords(s.trim().replace(/^\d{1,2}(?:번 문장:|[.)])\s+/, ''))
  .replace(/「([^「」\n]+)」|『([^『』\n]+)』|“([^“”\n]+)”|"([^"\n]+)"|(?<![A-Za-z0-9])'([^'\n]+)'(?![A-Za-z])/g, (_, ...m: (string | undefined)[]) => `‘${m.slice(0, 5).find((x) => x !== undefined)}’`);

const bodyOf = (sentences: readonly string[]): string => sentences.map((s) => s.trim()).filter(Boolean).join(' ');

/** 쓰기에서 이보다 짧으면 다시 쓰게 함. 글감이 적어도 선생님이 정한 범위의 하한(254: 글감만큼으로 낮추지 않음) */
export function writeMinBytes(input: WriteInput): number {
  return sizeRange(input.base.targetBytes, input.base.maxBytes).min;
}

/** 학생이 직접 쓴 내용 있는 답의 총 나이스 바이트(보기에서 고른 답은 뺌) */
export function writtenBytesOf(input: Pick<StagedInput, 'questions' | 'student'>): number {
  const choice = new Set(input.questions.filter((q) => q.choice).map((q) => q.no));
  const title = (no: number): string => input.questions.find((q) => q.no === no)?.text ?? '';
  return niceBytes(
    input.student.answers
      .filter((a) => !choice.has(a.no) && usefulAnswer(a.text, title(a.no)))
      .map((a) => a.text.trim())
      .join(' '),
  );
}

/**
 * 264e #2: 직접 쓴 내용 있는 답 바이트만으로 3단계 판정(장면 사실 길이와 상관없음).
 * - veryThin: 목표의 25% 미만 → 하한 채우기 강요·다시 받기 안 함, FILL_STOP 붙임
 * - medium: 목표의 25% 이상 ~ 목표 미만 → 첫 쓰기부터 하한 목표, FILL_FORBIDDEN 유지, FILL_STOP 없음
 * - rich: 목표 이상 → 하한 목표, FILL_STOP 없음
 */
export function materialTier(input: Pick<StagedInput, 'questions' | 'student' | 'targetBytes'>): MaterialTier {
  const bytes = writtenBytesOf(input);
  if (bytes < input.targetBytes * VERY_THIN_RATIO) return 'veryThin';
  if (bytes < input.targetBytes) return 'medium';
  return 'rich';
}

/** 264e #2: 직접 쓴 답이 목표 미만인 학생(매우 짧음·중간) */
export const thinMaterial = (input: WriteInput): boolean => materialTier(input.base) !== 'rich';

/** 264e #2: 직접 쓴 답이 목표의 25% 미만이면 장면 사실 길이와 상관없이 매우 짧은 답 */
export const isVeryThin = (input: WriteInput): boolean => materialTier(input.base) === 'veryThin';

/** 254·264·264b·264e: 아래·목표·위 글자 수를 실측 평균 비율로 환산하고, FILL_STOP은 매우 짧은 답에만 붙임 */
export function lengthNote(input: WriteInput): string {
  const { targetBytes, maxBytes } = input.base;
  const { min, max } = sizeRange(targetBytes, maxBytes);
  const upperBytes = Math.min(max, maxBytes);
  const minShownBytes = Math.min(min, upperBytes);
  const upperChars = maxCharsOf(upperBytes);
  const lowerChars = Math.min(minCharsOf(minShownBytes), upperChars);
  const goalChars = Math.min(upperChars, Math.max(lowerChars, maxCharsOf(Math.min(targetBytes, upperBytes))));
  const limitNote = `(나이스 ${minShownBytes}~${upperBytes}바이트, 최대 ${maxBytes}바이트를 넘지 않는다)`;
  const range = `${goalChars}자 안팎(${lowerChars}~${upperChars}자)을 목표로 쓴다${limitNote}.`;
  const tier = materialTier(input.base);
  if (tier === 'rich') return `${range} ${lowerChars}자보다 짧게 끝내지 않는다. 분량이 넘치면 뒤 장면부터 줄이고 앞 장면은 줄이지 않는다.`;
  if (tier === 'veryThin') {
    return `${goalChars}자 안팎(${lowerChars}~${upperChars}자)이 기준이나, 글감이 매우 적으므로 억지로 채우지 않고 글감에 있는 사실만으로 담백하게 쓴다(나이스 최대 ${maxBytes}바이트를 넘지 않는다). 응답에 없는 감정어(흥미, 느낌 등), 설문 말투(‘~라고 답함’, ‘~라고 적음’), 같은 활동명 되풀이를 쓰지 않는다. ${FILL_ALLOWED} ${FILL_FORBIDDEN} ${FILL_STOP}`;
  }
  return `${range} ${lowerChars}자보다 짧게 끝내지 않는다. 장면마다 한 문장으로 쓰되, 글감의 한 일과 알맹이를 하나도 버리지 않고 그 한 문장에 풀어 쓴다. 한 장면을 두 문장으로 나누거나, 같은 사실을 말만 바꾸어 다시 쓰거나, 판단에서 한 일을 되풀이해 분량을 채우지 않는다. ${FILL_ALLOWED} ${FILL_FORBIDDEN}`;
}

/** 글감이 적을 때 쓰는 사람이 함께 볼 수업 맥락: 활동·주제를 짧게 줄여 넘기고 문항 제목을 그대로 옮겨 쓰지 않게 함 */
function classContext(input: WriteInput): string {
  if (!thinMaterial(input)) return '';
  // 254-C: 활동은 학생이 내용 있는 답을 한 문항에 드러난 것만(한 번만 붙이는 수단처럼 답에 없는 것은 뺌). 수단은 장면에 붙인 것만
  const answered = new Set(input.base.student.answers.filter((a) => usefulAnswer(a.text, input.base.questions.find((q) => q.no === a.no)?.text ?? '')).map((a) => a.no));
  const onScene = cleanList(input.scenes.map((s) => s.activity));
  const means = new Set<string>([...RANK1, ...RANK2]);
  const grounded = [...groundsOf(input.base)].filter(([a, g]) => !g.open && !means.has(a) && g.nos.some((n) => answered.has(n))).map(([a]) => a);
  const acts = [...new Set([...onScene, ...grounded].map(shortContextLabel).filter(Boolean))];
  const topics = [...new Set(cleanList(input.base.questions.filter((q) => input.scenes.some((s) => s.questionNos.includes(q.no))).map((q) => shortContextLabel(q.text))).filter((t) => !acts.includes(t)))];
  if (!acts.length && !topics.length) return '';
  return [
    `## 수업 맥락(단원 주제 참고용. 아래 문구와 문항 제목을 그대로 옮겨 쓰지 말고, 학생이 실제로 한 행동 중심으로 짧게 씀. 활동 이름만으로 문장을 만들지 않고, 한 문장에 두 활동을 섞지 않음)`,
    ...acts.map((a) => `- 활동: ${a}`),
    ...topics.map((q) => `- 주제: ${q}`),
  ].join('\n');
}

/** 글감 한 장면: 역량과 순위, 교사의 판단, 일의 차례 */
function renderScene(s: Scene, i: number, order: readonly string[]): string {
  const rank = order.map(compName).indexOf(compName(s.competency));
  const head = `장면 ${i + 1}: ${s.topic.trim()}${s.activity.trim() ? ` (활동: ${s.activity.trim()})` : ''}`;
  const comp = s.competency.trim() ? `역량: ${compName(s.competency)}${rank >= 0 ? ` (역량 순서 ${rank + 1}위)` : ''}` : '';
  const judge = s.judgment.trim() ? `판단: ${s.judgment.trim()}` : '';
  return [head, comp, judge, ...s.steps.filter((x) => x.what.trim()).map((x, k) => `${k + 1}) ${x.kind}: ${x.what.trim()}`)].filter(Boolean).join('\n');
}

/** 같은 순위의 활동은 하나만 쓰므로, 고르지 않은 쪽을 미리 알림 */
function skippedMeans(input: WriteInput): string {
  const acts = cleanList(input.base.classActivities);
  const picked = input.scenes.map((s) => s.activity.trim());
  const skip = [RANK1, RANK2].flatMap((rank) => {
    const on = rank.filter((a) => acts.includes(a));
    const use = on.find((a) => picked.includes(a));
    return on.length > 1 && use ? on.filter((a) => a !== use) : [];
  });
  return skip.length ? `## 이번 글에서 쓰지 않을 활동 말\n${skip.join(', ')}(글감에 나와도 다른 한 일로 씀)` : '';
}

/**
 * 280 부풀림(판정기준 2-1): 말하지 않은 방법·순서·주도성 덧붙이기와 한 번 한 일을 습관·변화로, 일부를 전부로, 실패를 성공으로 바꾸기만 막도록 쓰기·다시 쓰기·글감 판단 지시문에 넣는 말(낱말 금지 목록이 아니라 지시문).
 * 보기는 지어낸 문장이며 학생 답을 옮기지 않음.
 */
const NO_PUFF = '학생이 말한 만큼만 쓴다. 학생이 말하지 않은 방법, 순서, 주도성을 덧붙이지 않는다(「단위를 빠뜨려 고침」을 「다시 훑어보며 스스로 찾아내어 고침」으로, 「짝이 설명해 줌」을 「짝에게 설명을 부탁함」으로, 「고쳐서 맞춤」을 「처음부터 바로 맞춤」으로 쓰지 않는다). 한 번 한 일을 지속하는 습관이나 변화로 바꾸지 않고(「그래프로 그려 봄」을 「그래프로 정리하는 습관을 기름」으로 쓰지 않는다), 일부를 전부로(「우리 조는」을 「모두」로), 실패를 성공으로 바꾸지 않는다. 소극적이거나 부정적인 반응, 고른 칸 이름을 적극적인 행동으로 바꾸지 않는다(「지루했음」을 「내용을 차분히 되짚음」으로, 고른 칸 「인상 깊은 점」을 「인상 깊은 내용을 골라 정리함」으로 쓰지 않는다). 답에 있는 행동을 교사가 평가어로 묶거나 답에서 바로 따라 나오는 뜻으로 풀어 쓰는 것, 학생이 한 말을 교사가 지켜본 모습으로 바꿔 쓰는 것은 된다.';

/**
 * 276b #3·280: 회복 후보의 fixed를 받아도 되는지 검사
 * 1) badRecover 통과, 2) 지적 인용 제거, 3) 고친 문장이 하나.
 * 280: 낱말(어근)·숫자·한 글자 부분집합 검사는 없앰. 바꿔 말하기는 허용하고, 근거 없는 사실은 badRecover와 회복 후보의 뜻 검증이 막음.
 */
export function recoverFixedAllowed(
  origText: string,
  issues: readonly VerifyIssue[],
  badRecover: (text: string) => boolean,
): string | null {
  if (!issues.length) return null;
  const fixes = [...new Set(issues.map((x) => tidy(x.fixed)).filter(Boolean))];
  if (fixes.length !== 1) return null;
  const fixed = fixes[0]!;
  if (!fixed || fixed === origText || badRecover(fixed)) return null;
  // 모든 지적의 인용이 fixed에서 사라졌는지 확인
  for (const iss of issues) {
    const q = flat(iss.quote);
    if (!q || flat(fixed).includes(q)) return null;
  }
  return fixed;
}

/** 276b #1: writeTask 기본 필수 검사 */
function writeBaseCheck(out: WriteOutput, input: WriteInput): string[] {
  const text = bodyOf(textsOf(out));
  if (!text) return ['문장이 없음'];
  const p = input.base.mode === 'club' ? clubBodyProblems(text, input.base.subjectName) : [];
  const bytes = niceBytes(text);
  if (bytes > input.base.maxBytes) p.push(`너무 김(${bytes}바이트, 한도 ${input.base.maxBytes}바이트). 뒤 장면부터 덜어 낼 것`);
  return p;
}

/** 쓰는 교사의 학교급. 280: 중학교 작업에도 「고등학교 교사」로 쓰던 것. 학교급을 모르면 예전 그대로 */
const writerSchool = (school: SchoolInfo | undefined): string => (school?.level === 'middle' ? '중학교' : '고등학교');

export const writeTask: TaskDef<WriteInput, WriteOutput> = {
  name: 'write',
  retryOnCheck: 1,
  prefix: '',
  build: (input) => {
    const b = input.base;
    const mt = modeTerms(b.mode);
    const charLimit = effectiveSentenceCharLimit(b, input.scenes.length);
    return {
      effort: 'medium',
      maxTokens: 6000,
      schema: obj({ parts: { type: 'array', items: obj({ scene: int, text: str, judgment: str }) } }),
      system: `# 작업: ${modeName(b.mode, b.subjectName, b.school)} 쓰기

당신은 글을 잘 쓰는 ${writerSchool(b.school)} 교사다. 수업에서 지켜본 학생 한 명을 글감만으로 쓴다. ${b.school?.level === 'middle' ? '다른 교사와 상급 학교에서 이 기록을 읽는 사람이' : '다른 교사와 입학사정관이'} 한 번 읽고 그 학생이 어떤 역량을 어떤 모습으로 보였는지 떠올릴 수 있으면 잘 쓴 글이다. 활동을 차례로 늘어놓은 기록은 잘 쓴 글이 아니다.

- 장면마다 세 가지를 잇는다: 학생이 한 일과 알아낸 것(근거) → 그 일에서 드러난 역량 → 그 역량에 대한 교사의 판단. 판단은 글감의 「판단」 구절을 낱말을 바꾸지 않고 문장 속에 녹여 넣고, 그 판단을 뒷받침하는 한 일과 같은 문장에 둔다. 한 일 쪽에는 판단에 이미 적힌 표현을 군말처럼 되풀이하지 않는다. 판단은 한 일을 쓴 뒤 그 일이 보여 준 성질로 맺는다(「~을 찾아내며 ~하는 탐구력을 보임」). 판단이 명사로 끝나면 이처럼 한 일 뒤에 두어 맺거나, 그 명사를 바로 동사로 풀어 맺는다(「점검」은 「점검함」). 판단이 동사로 끝나면 한 일 뒤에 그대로 이어 맺는다(「~을 찾아내며 반례 하나로 자기 규칙을 되짚어 고침」). 판단의 끝 명사(탐구력, 태도, 끈기처럼 학생이 보인 성질)는 한 일이 보여 준 것이지 한 일을 하는 도구가 아니므로, 그 명사에 「~으로」, 「~을 바탕으로」, 「~을 살려」를 붙여 뒤에 오는 한 일의 수단처럼 끼우지 않는다(「~하는 탐구력으로 ~을 찾아냄」, 「~하는 태도를 바탕으로 ~을 정리함」은 쓰지 않는다). 판단의 끝 명사에 뜻을 보태지 않는 서술어만 덧붙여 맺지 않는다. 한 일만 늘어놓고 판단이 없는 장면, 판단만 있고 한 일이 없는 문장은 쓰지 않는다. 다만 글감에 「판단」이 적히지 않은 장면은 판단을 지어 붙이지 않고 한 일만으로 쓴다(judgment는 빈 문자열).
- 판단은 한 일을 다시 말하지 않고 한 일에 바로 이어 붙인다. 판단을 맺는 서술어는 정해 둔 목록에서 돌려 고르지 않고, 그 문장의 한 일에서 직접 고른다(무엇을 짚어 냈으면 「~을 짚어 냄」, 고쳐 나갔으면 「~을 바로잡음」처럼 한 일과 잇는다). 명사 하나를 서술어 하나와 묶어 쓰지 않고, 한 글에서 같은 판단 명사(태도, 방식, 힘, 감각, 점, 눈 등)나 같은 「명사+서술어」 맺음은 ${MAX_JEOM_COUNT}번까지만 쓴다. 「~하는 점이 뚜렷함/돋보임/엿보임/분명함」처럼 「점이/강점을 + 평가하는 말」 꼴도 한 글에 ${MAX_JEOM_COUNT}번까지만 쓴다. 「~하는 모습을 보임」은 한 글에 한 번까지만 쓰고 나머지는 한 일 자체로 끝낸다(~함, ~찾음, ~고침). 「~모습을 보임/돋보임/드러남/나타남」 같은 같은 틀을 문장마다 돌려 쓰지 않는다. 판단만 따로 떼어 새 문장으로 시작하지 않는다.
- 판단을 놓는 자리는 선생님의 말투(문장 끝맺음)를 따른다. 기본은 한 일을 쓴 뒤 판단으로 맺는 것이다(「~을 찾아내며 ~하는 탐구력을 보임」). 선생님이 판단을 앞에 두는 말투를 골랐어도 판단을 문장 앞에 끼워 뒤의 한 일을 이끌게 쓰지 않는다(「~하는 학생으로, ~함」, 「~하는 탐구력을 지닌 학생으로, ~함」, 「~을 바탕으로 ~함」, 「~에 비추어 ~함」은 한 일과 판단이 따로 놀아 어색하게 읽힌다). 그런 말투도 판단은 한 일 바로 뒤에 이어 맺는다. 정한 것이 없으면 한 일 뒤에 판단으로 맺되, 맺는 서술어는 장면마다 그 한 일에 맞게 달리한다. 어느 쪽이든 판단은 그 문장의 한 일이 뒷받침할 때만 쓴다.
- 장면 1이 역량 순서가 가장 앞선 장면이다. 장면 차례를 바꾸지 않는다. 앞 장면일수록 자세히 쓴다. 장면마다 한 문장으로 쓴다. 한 일, 알아낸 것, 판단을 그 한 문장에 묶고, 한 장면을 한 일 문장과 평가 문장으로 나누거나 같은 뜻을 두 문장에 되풀이하지 않는다. 장면은 분량이 넘치지 않는 한 모두 쓴다.
- 글감에 있는 사실만 쓴다. 교사가 고른 활동 목록에 없는 활동 이름을 새로 지어내지 않고, 문항의 활동 제목을 학생이 직접 「한 일」이나 근거처럼 옮겨 쓰지 않는다(「수업 맥락」은 무엇에 관한 단원인지 참고만 하고, 「~을 다룬 활동에서」처럼 맥락으로만 쓰며 학생 반응·과정은 지어내지 않는다). 글감의 판단 말고는 태도와 정도를 보태지 않고, 글감의 말이 가리키는 범위를 넓히거나 좁히지 않는다(제목은 제목으로, 우리 반은 우리 반으로). 이유와 결과는 글감이 그렇다고 한 것만 쓰고, 두 일을 매끄럽게 이으려고 사정이나 움직임을 지어 넣지 않는다. 학생이 한 일 뒤에 따로 적은 말(들은 말, 놀란 일, 알게 된 것)을 그 일의 이유나 계기로 앞에 끌어오지 않는다(「종이를 반으로 접었음. 더 튼튼하다고 해서 놀람」을 「더 튼튼하다는 말을 듣고 반으로 접음」으로 쓰지 않는다). 차례가 분명하지 않으면 「~을 듣고」, 「~하자」로 엮지 않고 두 일을 나란히 쓴다. 학생의 입말은 교사가 쓰는 말로 바꾼다. 문장을 어색하게 만드는 자잘한 사실은 분량이 넘칠 때만 버린다.
- ${NO_PUFF}
- 문장 하나에 무엇을 다루었고, 무엇을 했고, 무엇을 알아냈는지가 함께 있어야 한다. 판단까지 넣어 대개 70~120자다(장면 수가 적어 「## 분량」을 채우기 어렵다면 최대 ${charLimit}자까지 맞춘다). 다룬 것은 무엇을 했는지 알 만큼만 줄여 학생이 한 일 속에 넣고, 활동 이름이나 문항의 말을 길게 옮긴 첫머리로 문장을 시작하지 않는다(첫 문장도 같다. 활동 제목은 통째로 옮기지 않고 「~ 활동에서」처럼 무엇을 다뤘는지 알 만큼만 줄인다). 한 일과 거기서 알아낸 것을 두 문장으로 끊지 않는다. 문장 상한(${charLimit}자)을 넘으면 둘로 나누지 말고 같은 뜻의 말과 군말을 덜어 한 문장에 담는다. 이를 통해, 이 과정에서처럼 앞 문장에 기대어 시작하지 않는다. 서로 다른 장면은 한 문장에 잇지 않는다.
- 두 자료를 비교함, 결과를 표로 정리함, 토의에 참여함처럼 했다는 말로 끝나는 빈 문장을 두지 않는다. 짧게 끊는 말투라도 그렇다.
- 글감의 1), 2), 3)은 일이 일어난 차례다. 순서를 바꾸어 써도 되지만 원인과 결과가 뒤집히거나 사실과 다르게 읽히면 안 된다. 이유는 그 판단 바로 앞에 쓴다. 생각이나 방법이 바뀐 장면은 바뀐 뒤까지 쓴다. 처음 생각에서 멈추면 사실과 반대로 읽힌다.
- 교사가 곁에서 본 일을 쓴다. 속마음만으로 문장을 맺지 않는다. 학생을 가리키는 주어는 쓰지 않는다. 문장 끝에는 이 학생이 한 일, 알아낸 것, 또는 교사의 판단이 온다. 친구나 물건이 어떻게 되었다는 말로 끝내지 않는다.
- 문장은 「~함」 같은 명사형으로 맺고, 끝말과 짜임이 이어서 겹치지 않게 한다. 가운뎃점 같은 기호는 쓰지 않는다. 사건, 작품, 실험의 이름은 글감에 적힌 표기 그대로 쓴다.
- ${NAME_QUOTES} ${BANNED_NOTE}
- 활동이 적힌 장면에는 학생 응답이나 글감의 한 일로 뒷받침될 때만 그 활동의 핵심 이름(길면 무엇을 다뤘는지 알아볼 짧은 이름)을 한 번 자연스럽게 넣는다(근거가 없는 발표, 보고서 제출 같은 수단은 억지로 붙이지 않는다). 발표함, 보고서로 제출함처럼 맺거나 어떤 주제의 토의에서처럼 앞에 두고, 문장 끝에는 알맹이나 판단이 오게 한다. 활동을 마무리함, 활동에 참여함으로 맺지 않는다. 활동 이름만 있고 그 활동에서 한 일이 없는 문장, 서로 다른 두 활동에서 한 일을 한 문장에 묶어 한 수업처럼 쓰는 문장은 쓰지 않는다. 활동이 적히지 않은 장면에는 발표, 토의, 보고서 같은 방식을 붙이지 않는다.
- 응답에 없는 감정어(흥미, 재미, 보람, 뿌듯함, 호기심, 자신감, 느낌 등)와 설문 말투(‘~라고 답함’, ‘~라고 적음’, ‘~라고 응답함’)는 쓰지 않는다.
- ‘수업 맥락’의 활동 이름과 문항 제목을 그대로 옮겨 쓰지 않고, 같은 활동 이름을 한 글 안에서 두 번 이상 되풀이하지 않는다.
- 말투는 선생님이 고른 것이다. 글 전체에서 그 결이 느껴지게 하되, 문장이 어색해지는 자리에서는 따르지 않는다. 고른 문장의 구절을 옮기지 않는다.
- 다 쓴 뒤 소리 내어 읽는다. 사람이 실제로 쓰지 않을 말, 두 번 읽어야 뜻이 잡히는 문장, 빼거나 바꾸어도 뜻이 같은 말이 되풀이되는 문장(재료를 고르고 고른 재료로)은 처음부터 다시 쓴다. 그 문장의 핵심 소재나 이름(패스, 나무)은 여러 번 나와도 되니 「이것」이나 어색한 이름으로 바꾸지 않는다.${b.mode === 'club' ? `\n- 동아리 이름과 이수시간은 ${mt.record}에 쓰지 않는다. 맡은 역할을 먼저 쓴다.` : ''}

짜임을 보여 주는 보기(내용과 낱말은 옮기지 않는다)
- 글감: 종이 다리 만들기 / 역량: 탐구력 / 판단: 막힌 자리에서 조건을 하나씩 바꾸어 원인을 좁혀 가는 탐구력 / 1) 한 일: 가운데가 자꾸 내려앉아 접는 모양을 바꿈 / 2) 알맹이: 물결 모양으로 접으면 더 무거운 것을 버팀
- 한 일 뒤 판단으로 맺은 문장: 종이 다리의 가운데가 자꾸 내려앉자 접는 모양을 바꾸어 가며 비교해 물결 모양으로 접을 때 더 무거운 것을 버틴다는 점을 찾아내며, 막힌 자리에서 조건을 하나씩 바꾸어 원인을 좁혀 가는 탐구력을 보임.

parts에 한 문장씩 차례로 넣는다. scene은 그 문장이 쓴 장면 번호, judgment는 그 문장에 넣은 판단 구절을 문장에서 글자 그대로 옮긴 것이다. 장면마다 한 문장이므로 같은 scene 번호를 두 번 쓰지 않는다.`,
      user: [
        `## 선생님의 말투\n${renderToneDecision(b.tone) || '(정한 규칙 없음)'}`,
        `## 글감(역량 순서대로)\n${input.scenes.map((s, i) => renderScene(s, i, b.competencyOrder)).join('\n\n')}`,
        skippedMeans(input),
        classContext(input),
        `## 글감 분량 판정\n${MATERIAL_TIER_LABEL[materialTier(b)]} (직접 쓴 답 ${writtenBytesOf(b)}바이트, 목표 ${b.targetBytes}바이트)`,
        `## 분량\n${lengthNote(input)}`,
        cleanList(b.instructions).length ? `## 선생님이 이 학생에게 부탁한 것(먼저 지킴. 뒤의 것이 앞섬)\n${cleanList(b.instructions).map((x) => `- ${x}`).join('\n')}` : '',
      ].filter(Boolean).join('\n\n'),
    };
  },
  // 280: 「앞 글·학생 답에 없는 낱말이 늘었다」로 다시 받은 글을 거절하던 관문을 없앰. 지어내기는 verify 단계가 뜻으로 판단함.
  check: (out, input) => writeBaseCheck(out, input),
  softCheck: (out, input) => {
    const acts = cleanList(input.base.classActivities);
    const text = bodyOf(textsOf(out));
    const miss = activityMissingReason(text, cleanList(input.scenes.map((s) => s.activity)));
    const units = unitsOf(out);
    const deferredNounNotes: string[] = [];
    const endingFix = repeatedEndingProblems(
      textsOf(out).map(tidy),
      {
        // 273b3: 두 문장의 판단이 모두 글감 판단 그대로(같은 끝 명사 포함)일 때만 명사 되풀이를 fix에서 빼고 note로 내림
        deferNounRepeat: (nos, match) => {
          const noun = match.kind === 'pair' ? match.key.split(' + ')[0]! : match.key;
          return nos.every((no) => {
            const u = units[no - 1];
            const matJ = u ? input.scenes[u.scene - 1]?.judgment.trim() ?? '' : '';
            return !!u && !!matJ && matJ.endsWith(noun) && judgmentKept(u.text, matJ);
          });
        },
      },
      deferredNounNotes,
    );
    // 280e·접수38: 쓰기·읽기·재확인 지시가 같은 유효 문장 글자 수 상한(effectiveSentenceCharLimit)을 쓴다.
    const effectiveCharLimit = effectiveSentenceCharLimit(input.base, input.scenes.length);
    // 접수38: 활동 누락과 판단·한 일 겹침은 허위·지어냄이 아닌 누락·문체 경고이므로 재시도(fix)하지 않고 검토 안내(note)로 남김
    const echoNotes = units.flatMap((u, i) => (judgmentEchoesAction(u.text, u.judgment) ? [`${i + 1}번 문장: 판단 「${u.judgment}」이 같은 문장의 한 일을 다시 말함. 한 일에 없는 역량의 성질로 쓰거나 한 일 쪽 군말을 덜 것`] : []));
    return {
      fix: [
        ...linkProblems(units, input.scenes.length).filter((m) => !input.scenes.some((s, i) => !s.judgment.trim() && m.startsWith(`장면 ${i + 1}: 교사의 판단이 없음`))),
        // 280d: 분량만으로 다시 쓰게 하던 것(spareSceneProblems·shortProblems)을 거둠. 하한 미만은 회복이 학생 답으로 한 번 채우고, 그래도 모자라면 짧은 채로 「분량:」 알림을 남김
        ...endingFix,
        // 271a #6·#7: 같은 맺음 되풀이, 한 장면 쪼갬, 문장 상한, 판단을 수단으로 끼움
        ...sceneSplitProblems(units),
        ...longSentenceProblems(units.map((u) => u.text), effectiveCharLimit),
        ...judgmentMeansProblems(units.map((u) => u.text), [...new Set(units.map((u) => u.judgment).filter(Boolean))]),
        // 280b: 감정어 낱말 깃발로 다시 쓰게 하던 것을 거둠(사실 확인에 힌트로만 넘김)
        ...surveyWordingFlags(text),
        ...inventedActivityFlags(text, input.base),
        ...repeatedActivityProblems(text, input.base, input.scenes),
        ...(input.base.meansPlan ? meansProblems(text, acts, input.base.meansPlan.top).block : []),
      ],
      note: [...deferredNounNotes, ...echoNotes, ...(miss ? [miss] : [])],
    };
  },
  retryNote: (prev) => `## 앞에 쓴 글\n${prev.parts.map((p, i) => `${i + 1}. [장면 ${p.scene}] ${p.text}${p.judgment.trim() ? ` (판단: ${p.judgment.trim()})` : ''}`).join('\n')}\n- 위에서 짚은 곳만 고친다.`,
};

const unitsOf = (out: WriteOutput): JudgedUnit[] => out.parts.map((p) => ({ scene: p.scene, text: tidy(p.text), judgment: tidy(p.judgment) }));

// ───────── ③ 낯선 눈으로 읽기 ─────────

export interface ReadInput {
  mode: WritingMode;
  subjectName: string;
  /** 학교급·학년(모르면 없음). 지시문의 기록 이름에 붙고, 쓰는 사람의 학교급도 이것을 따름 */
  school?: SchoolInfo;
  sentences: string[];
  /** 코드가 짚은 곳(문장 번호 붙음) */
  hints: string[];
  instructions?: string[];
  /** 글의 뼈대인 교사의 판단 구절(장면 차례). 고쳐 쓸 때도 빼지 않음 */
  judgments?: string[];
  /** 쓰기와 맞춘 문장 글자 수 상한(없으면 말투 기본 상한) */
  charLimit?: number;
}
export interface ReadOutput {
  /** 글 한 편으로 읽었을 때 걸리는 점 */
  whole: string;
  /** 문장 하나 또는 합쳐야 할 이웃 문장 묶음마다 하나 */
  parts: { nos: number[]; snag: string; verdict: 'keep' | 'rewrite' | 'drop' | 'hollow'; rewrite: string }[];
}

export const readTask: TaskDef<ReadInput, ReadOutput> = {
  name: 'read',
  retryOnCheck: 1,
  clean: (o) => ({ ...o, parts: o.parts.map((p) => ({ ...p, snag: plainWords(p.snag) })) }),
  prefix: '',
  build: (input) => ({
    effort: 'medium',
    maxTokens: 6000,
    schema: obj({ whole: str, parts: { type: 'array', items: obj({ nos: intArr, snag: str, verdict: { type: 'string', enum: ['keep', 'rewrite', 'drop', 'hollow'] }, rewrite: str }) } }),
    system: `# 작업: 처음 보는 글 읽고 고치기

당신은 국어 교사이고, 다른 교사가 쓴 ${modeName(input.mode, input.subjectName, input.school)}을 학교생활기록부에 올리기 전에 마지막으로 읽는다. 한 번 올리면 고칠 수 없으므로 후하게 넘기지 않는다. 모범 사례 모음에 다른 교사들의 글과 나란히 실려도 튀지 않을 글인지가 기준이다. 먼저 글 한 편을 끝까지 읽고, 그다음 문장마다 소리 내어 읽으며 가장 걸리는 자리를 찾아 적은 뒤 그대로 올릴지 정한다.

이 글은 장면마다 학생이 한 일(근거) → 그 일에서 드러난 역량 → 그 역량에 대한 교사의 판단으로 짜여 있다. 판단 구절은 아래 목록에 있고, 글의 뼈대이므로 어느 문장을 고쳐도 빼지 않는다.

글 한 편에서 걸리는 것
- 한 일을 차례로 적은 활동 기록처럼 토막토막 끊긴다. 판단 없이 한 일만 적힌 문장이 판단이 있는 이웃 문장과 같은 장면이면 합친다.
- 판단이 그 문장의 한 일과 따로 논다(근거가 된 일과 판단이 서로 다른 장면에 있다).
- 한 문장만 떼어 읽으면 무엇에 관한 일인지, 무엇을 알아냈는지 알 수 없다. 이를 통해, 이 결과를, 그중, 두 번째 실험처럼 앞 문장에 기대는 문장도 그렇다. 비교했다, 정리했다, 참여했다는 말만 있고 무엇을 찾아내거나 판단했는지가 옆 문장에 따로 있으면 두 문장은 하나여야 한다.
- 문장마다 활동 이름을 길게 적은 첫머리로 시작해 목록처럼 읽힌다. 그럴 때는 무엇에 관한 일인지 알 만큼만 남기고 학생이 한 일을 앞세운다.
- 이웃한 문장이 같은 말을 한다. 같은 사건이나 작품을 다른 표기로 적었다.
- 모른다거나 더 궁금하다는 말처럼 이 학생을 보여 주지 않는 문장이 있다.

문장에서 걸리는 것
- 한 번 읽어서 뜻이 잡히지 않는다. 앞뒤 사정을 모르는 사람에게는 무슨 일인지 알 수 없다. 바뀌었다고만 하고 무엇이 바뀌었는지 흐리다.
- 주어, 목적어, 서술어가 서로 맞지 않는다. 꾸미는 말이 무엇을 꾸미는지 헷갈린다.
- 사람이 실제로 쓰지 않는 말이나 번역한 듯한 말이 있다. 말을 일부러 꼬거나 줄인 티가 난다.
- 원인과 결과가 뒤집혀 읽힌다. 앞 문장과 일의 차례가 다르기만 한 것은 걸리는 것이 아니다.
- 서로 다른 활동을 한 문장에 이었다. 한 문장이 ${input.charLimit ?? 120}자를 넘으면 그런지부터 본다.
- 판단(학생이 보인 성질을 가리키는 말)을 문장 앞에 끼워 뒤의 한 일을 이끌게 썼다(「~하는 탐구력으로 ~을 찾아냄」, 「~하는 학생으로, ~함」, 「~을 바탕으로 ~함」, 「~에 비추어 ~함」). 한 일을 먼저 쓰고 판단으로 맺게 고친다.
- 한 장면을 한 일 문장과 평가 문장으로 나누어 같은 뜻을 되풀이했다. 한 문장으로 합친다.
- 학생의 입말(줄임말, 구어)을 그대로 옮겼다. 교사가 쓰는 말로 바꾼다.
- 한 문장에 빼거나 바꾸어도 뜻이 같은 말이 되풀이된다. 핵심 소재나 이름이 여러 번 나오는 것은 걸리는 것이 아니다. 앞 문장과 같은 꼴로 맺는다.
- 이 학생이 아니라 친구나 물건이 어떻게 되었다는 말로 끝난다.
- 생활기록부에 올리기에는 말이 가볍거나 유치하다. 설문에 답한 말투가 남았다.

- whole: 글 한 편으로 읽었을 때 가장 아쉬운 점 하나.
- parts: 모든 문장을 차례대로 한 번씩 넣는다. nos는 문장 번호이고, 합쳐야 할 이웃 문장은 번호를 함께 넣는다. 합친 문장이 너무 길어지면 합치지 않는다.
- snag: 그 문장에서 가장 걸리는 자리를 글에서 그대로 옮기고, 왜 걸리는지 짧게 적는다. 좋은 문장이라도 가장 약한 자리를 하나 적는다. 비워 두지 않는다.
- verdict: 걸리는 자리가 위에 적은 것에 들면 rewrite. 판단이 든 문장은 drop하지 않는다. 처음 보는 사람도 한 번에 읽고 넘어가고 다른 낱말이 더 나아 보이는 정도면 keep. 합칠 문장은 언제나 rewrite. 이웃 문장과 되풀이만 되거나, 무엇을 한 일인지 알 수 없으면 drop. 문장이 이 학생의 배움, 생각, 행동을 보여 주지 않으면(활동을 했다는 말뿐, 활동 이름만 잇고 그 활동에서 한 일이 없는 것, 활동과 관계없는 일을 활동 이름에 붙여 수업 안의 일처럼 쓴 것, 활동과 상관없는 느낌, 고른 칸 이름을 행동처럼 옮긴 것, 고쳐도 무엇을 했는지가 생기지 않는 것) hollow.
- rewrite: verdict가 rewrite일 때만 그 문장을 새로 쓴다. 걸린 자리를 푸는 데 필요한 만큼 고치고, 멀쩡한 구절은 그대로 둔다. 새 문장을 원래 문장과 나란히 읽는다. 무엇을 만들거나 다룬 일인지가 빠졌거나, 빼도 되는 말이 되풀이되거나, 소재 이름을 ‘이것’으로 바꾸었거나, ‘이를’이 무엇을 가리키는지 흐려졌으면 다시 고친다. 그래도 원래보다 낫지 않으면 keep으로 둔다. 서로 다른 활동이 섞인 문장은 나누되, 나눈 문장이 저마다 무엇을 해서 무엇을 알아냈는지 갖추지 못하면 나누지 않는다. 문장에 적힌 사실만 쓰고 새로운 사실, 이유, 평가를 보태지 않는다. 고쳐 쓰면서 내용을 만들지 않는다. 학생의 소극적이거나 부정적인 반응, 고른 칸 이름을 적극적인 행동(골라 다룸, 선정함, 되새김)으로 바꾸지 않고, 그렇게 해야만 문장이 되면 rewrite하지 말고 hollow로 둔다. ${NO_PUFF} 문장에 있는 교사의 판단은 빼지 않고, 그 판단을 뒷받침하는 한 일과 같은 문장에 남긴다. 일의 차례와 말이 가리키는 범위를 바꾸지 않고, 두 일을 이유나 결과로 새로 엮지 않는다. 걸림돌이 되는 군더더기는 버려도 된다. 새로 쓴 문장도 앞 문장에 기대어 시작하지 않는다. 문장은 명사형으로 맺고, 말씨는 다른 문장들과 어울리게 한다. 사건과 작품 이름의 표기는 바꾸지 않는다. 다 고친 뒤 처음부터 이어 읽어, 이웃한 두 문장이 같은 말을 하지 않게 한다. 나머지는 빈 문자열.
- ${NAME_QUOTES} 가운뎃점 같은 기호도 쓰지 않는다. 이름 안에 든 숫자와 점은 그대로 둔다. ${BANNED_NOTE}`,
    user: [
      `## 글\n${input.sentences.map((s, i) => `${i + 1}. ${s}`).join('\n')}`,
      cleanList(input.judgments).length ? `## 교사의 판단(빼지 않음)\n${cleanList(input.judgments).map((x) => `- ${x}`).join('\n')}` : '',
      input.hints.length ? `## 미리 짚힌 곳(정말 걸리는지 읽고 정함. 기호, 쓰면 안 되는 말, 문장 끝맺음은 꼭 고침)\n${input.hints.map((h) => `- ${h}`).join('\n')}` : '',
      cleanList(input.instructions).length ? `## 글쓴이가 받은 부탁(어기지 않게)\n${cleanList(input.instructions).map((x) => `- ${x}`).join('\n')}` : '',
    ].filter(Boolean).join('\n\n'),
  }),
  check: (out, input) => {
    const p: string[] = [];
    const nos = out.parts.flatMap((x) => x.nos);
    if (nos.join() !== input.sentences.map((_, i) => i + 1).join()) p.push(`parts에 1~${input.sentences.length}번 문장을 차례대로 한 번씩 넣을 것`);
    for (const x of out.parts) {
      const at = `${x.nos.join('·')}번 문장`;
      if (!x.snag.trim()) p.push(`${at}에서 가장 걸리는 자리를 적지 않음`);
      if (x.verdict === 'rewrite' && !x.rewrite.trim()) p.push(`${at}을 새로 쓰지 않음`);
    }
    return p;
  },
};

// ───────── ④ 응답·기재요령과 맞대기 ─────────

export interface VerifyInput {
  mode: WritingMode;
  subjectName: string;
  /** 학교급·학년(모르면 없음). 중학교면 맨 앞 고정 문서가 중학교 기재요령이 됨 */
  school?: SchoolInfo;
  questions: Question[];
  student: StudentResponses;
  classActivities?: string[];
  sentences: string[];
  /** 다시 쓴 뒤에도 코드에 걸리는 곳(문장 번호 붙음) */
  hints?: string[];
  /** 글에 들어간 교사의 판단(장면마다 한 줄). 280c: 글감이 뽑은 일과 차례는 넘기지 않음(글감이 잘못 읽은 계기·이유가 사실 확인의 근거처럼 보이던 길, 과학 10109) */
  order?: string[];
  /** 앞에서 고치지 못한 자리만 추려 한 번 더 고치는 중 */
  again?: boolean;
}
export interface VerifyIssue {
  no: number;
  kind: 'not_in_response' | 'exaggerated' | 'rule';
  quote: string;
  reason: string;
  /** 기재요령 조항(kind가 rule일 때) */
  clause: string;
  /** 고친 문장 전체. 고칠 수 없으면 빈 문자열 */
  fixed: string;
}
export interface VerifyOutput { issues: VerifyIssue[] }

export const verifyTask: TaskDef<VerifyInput, VerifyOutput> = {
  name: 'verify',
  retryOnCheck: 1,
  clean: (o) => ({ issues: o.issues.map((x) => ({ ...x, reason: plainWords(x.reason) })) }),
  build: (input) => {
    const mt = modeTerms(input.mode);
    return {
      effort: 'low',
      maxTokens: 6000,
      schema: obj({
        issues: { type: 'array', items: obj({ no: int, kind: { type: 'string', enum: ['not_in_response', 'exaggerated', 'rule'] }, quote: str, reason: str, clause: str, fixed: str }) },
      }),
      system: `# 작업: ${modeName(input.mode, input.subjectName, input.school)} 사실 확인

글을 문장마다 학생 응답과 맞대어 보고, 틀린 곳만 낸다. 틀린 곳이 없으면 빈 목록을 낸다. 억지로 찾지 않는다. 문장이 매끄러운지는 보지 않는다.

근거는 낱말이 아니라 뜻으로 찾는다. 근거가 되는 것은 네 가지다: 학생이 직접 쓴 서술 답, 학생이 고른 보기 칸(고른 칸의 뜻), 문항 제목에 나온 활동, 선생님이 확인한 활동. 문장의 일과 생각이 이 넷 중 어디에든 뜻으로 있으면 낱말이 달라도 근거가 있는 것이다. 근거가 없다고 내기 전에 그 학생의 모든 답(고른 칸 포함)을 처음부터 다시 읽고, 가장 가까운 답과 뜻이 어떻게 다른지 reason에 적는다. 헷갈리면 내지 않는다.

- not_in_response: 위 네 근거 어디에도 뜻으로 없는 사건, 행동, 생각, 결과, 이유, 수치, 역할을 썼거나, 횟수나 수치가 무엇을 센 것인지가 문항과 고른 답에 비추어 다르거나, 누가 무엇을 했는지가 응답과 다르다. 성어와 고유한 이름의 글자를 하나씩 확인해 틀린 글자도 낸다. 차례가 달라져 원인과 결과가 뒤집히거나 응답과 다른 사실로 읽히거나, 생각이 바뀌었는데 처음 생각만 적어 반대로 읽히거나, 응답이 잇지 않은 두 일을 이유와 결과로 엮었거나(「종이를 반으로 접었음. 더 튼튼하다고 해서 놀람」을 「더 튼튼하다는 말을 듣고 반으로 접음」으로 써서 뒤에 안 일을 앞 행동의 계기로 만든 것), 응답에 없는 움직임이나 사정을 덧붙였다. 차례만 다르고 뜻이 그대로면 틀린 것이 아니다. 문항 제목에 나온 활동은 그 답이 어느 활동에 관한 것인지만 알려 준다. 답이 그 활동과 관계없는 일(수업 밖에서 있었던 일, 활동과 상관없는 기분)인데 활동 안에서 한 일로 썼으면 not_in_response다.
- exaggerated: 근거는 있으나 뜻이 분명히 커졌다. 학생이 말하지 않은 방법, 순서, 주도성을 덧붙였거나(다시 읽으며, 스스로, 친구에게 부탁해), 활동 제목이나 문항 글에서 끌어온 절차를 학생이 한 일 앞에 보태 한 일을 키웠거나(답은 「다시 그렸음」뿐인데 「불러 준 값을 하나씩 따라가며 그리던 중 다시 그림」), 한 번 한 일을 지속하는 습관이나 변화로 바꾸었거나, 일부를 전부로, 실패를 성공으로 바꾸었거나(정도를 나타내는 말을 바꾸어 아직 못 한 것을 해낸 것처럼 읽히게 한 것도 같다: 「아직 열 번도 못 넘음」을 「열 번만 넘어도 숨이 참」으로),  학생이 어림하거나 그렇게 여긴 것을 확인한 사실로 썼거나, 응답에 없는 수치나 정도를 붙여 잰 것의 뜻을 바꾸었거나(「더 버팀」을 「더 오래 버팀」으로), 소극적이거나 부정적인 반응이나 고른 칸 이름을 답에 없는 적극적인 행동이나 주도성으로 바꾸었다(「지루했음」을 「내용을 차분히 되짚음」으로). 교사의 판단이 같은 문장의 한 일보다 크면(한 번 한 일을 늘, 꾸준히로, 근거 없이 탁월함, 매우 뛰어남으로) 여기에 낸다. 답에 있는 행동을 평가어로 묶은 것, 답에서 바로 따라 나오는 해석, 학생 답의 뜻을 일반화한 것은 exaggerated가 아니다.
- rule: 위 기재요령에 어긋난다(clause에 조항 번호). 성적과 등급, 교사가 볼 수 없는 속마음만으로 된 문장, 교사를 높인 말도 여기에 넣고 clause는 「선생님 기준」으로 적는다.

틀린 것이 아닌 것
- 응답 내용을 교사가 본 행동(정리함, 설명함, 판단함)으로 옮기거나 수업에서 쓰는 말로 바꾼 것. 뜻과 범위가 같으면 낱말이 달라도 된다.
- 낱말을 바꾸거나, 줄이거나, 여러 답을 묶어 쓴 것. 학생이 한 말을 교사가 지켜본 모습으로 바꿔 쓴 것(「무서웠지만」을 「무서워하는 모습을 보였으나」로). 고른 보기 칸의 뜻을 문장으로 푼 것(단, 고른 칸이 가리키는 내용, 곧 무엇을 발견하거나 골랐는지가 직접 쓴 답에 없는데 그 내용을 다룬 행동으로 쓴 것은 exaggerated). 학생 답의 뜻을 일반화한 것.
- 선생님이 확인한 ${mt.activity} 이름을, 응답에서 그 활동으로 한 일에 붙인 것. 발표와 보고서 제출은 확인한 목록에 있더라도 학생 응답에 해당 활동이나 남에게 내보일 구체적인 결과·의견의 근거가 있을 때만 한 번 붙일 수 있다. 근거가 없는 학생에게 기계적으로 붙였거나 응답이 다른 주제나 다른 방식으로 했다고 한 일에 붙였으면 not_in_response로 내고, 이름만 빼고 나머지는 살린 fixed를 낸다.
- 문항이 물은 상황을 바탕으로 쓴 것, 응답의 일부를 쓰지 않은 것, 어떻게 정했는지의 이유를 정한 일보다 앞에 쓴 것.
- 교사가 그 문장의 한 일을 보고 내린 판단(어떤 역량이 어떤 모습으로 드러났다는 평가, 「~하는 탐구력을 보임」, 「~하는 학생으로」). 같은 문장의 한 일이 뒷받침하면 응답에 같은 말이 없어도 틀린 것이 아니다. 판단이 너무 크면 exaggerated로 내되, fixed에서는 판단을 빼지 말고 한 일에 맞는 크기로 고친다.
- 판단 구절을 줄이거나 한 일로 바꾸어 맺지 않는다. 문장이 길어 줄일 때는 한 일의 군말을 덜고, 아래에 적힌 판단 구절과 그 맺음(「~하는 모습을 보임」 등)은 글자 그대로 둔다.

「코드가 짚은 곳」은 낱말만 보고 고른 후보일 뿐이다. 짚은 자리마다 뜻으로 다시 보고, 근거가 있으면 내지 않는다. 근거가 없는 감정어·숫자·활동(수단)은 not_in_response로, 응답에 없는 정도·과장은 exaggerated로, 설문 말투와 그 밖의 표기·문장 규칙은 rule로 내고(clause는 「선생님 기준」), 짚은 자리만 고친 fixed를 낸다.
${input.again ? '\n이번에 받은 글은 앞에서 걸렸는데 고치지 못한 자리만 추린 것이다. 번호마다 짚은 곳을 고친 fixed를 꼭 낸다. 한 번호에 문장이 둘 들어 있으면 응답에 맞게 한 문장으로 합쳐 120자 안으로 쓴다.\n' : ''}
no는 quote가 들어 있는 문장의 번호, quote는 글에서 그대로 옮긴 구절, reason은 한 문장, fixed는 그 문장에서 틀린 말을 응답에 있는 말과 차례로 바로잡은 문장 전체다(앞에 번호를 붙이지 않는다). 틀린 말을 빼기만 하면 글이 짧아지므로, 뺀 자리는 그 장면에 대해 응답에 있는 말로 채워 문장 길이를 지킨다. 응답에 채울 말이 없을 때만 빼고, 응답에 없는 말로는 채우지 않는다. 문장 전체에 근거가 없으면 not_in_response로 내고 quote에 문장 전체를 그대로 옮기고 fixed를 비운다(그 문장은 글에서 빠진다). 한 문장에 틀린 곳이 여럿이면 fixed에는 모두 고친 같은 문장을 넣는다. 나머지는 글자 그대로 두고, 빼고 난 자리의 앞뒤가 자연스럽게 이어지게 한다. 다른 문장을 기대지 않고도 무엇에 관한 일인지 알 수 있어야 한다.${hasHanja(input.student) ? `\n${HANJA_NOTE}` : ''}${modeFocus(input.mode, 'review', input.questions)}`,
      user: `## 문항\n${renderQuestions(input.questions)}\n\n## 학생 응답\n${renderAnswers(input.questions, input.student)}\n\n## 선생님이 확인한 활동\n${cleanList(input.classActivities).map((a) => `- ${a}`).join('\n') || '(없음)'}${input.order?.length ? `\n\n## 교사의 판단(같은 문장의 한 일이 뒷받침하면 응답에 같은 말이 없어도 됨. 일과 차례, 이유는 위 학생 응답으로만 확인)\n${input.order.map((x) => `- ${x}`).join('\n')}` : ''}\n\n## 글\n${input.sentences.map((s, i) => `${i + 1}. ${s}`).join('\n')}${input.hints?.length ? `\n\n## 코드가 짚은 곳\n${input.hints.map((h) => `- ${h}`).join('\n')}` : ''}`,
    };
  },
  // 인용이 글자까지 맞지 않는 것은 다시 부르지 않고 받는 쪽에서 문장 전체로 바꿈
  check: (out, input) => out.issues.flatMap((x) => (input.sentences[x.no - 1] ? [] : [`없는 문장 번호 ${x.no}`])),
};

// ───────── 이어 돌리기 ─────────

/** 280: stage·kind는 왜 바뀌었는지를 학생 글 없이 셀 수 있게 붙이는 표시 */
export type StagedChangeStage = 'read' | 'verify' | 'tidy' | 'recover';
export type StagedChangeKind = 'drop' | 'rewrite' | 'ungrounded' | 'exaggerated' | 'rule' | 'repeat' | 'add' | 'cap' | 'hollow';
export interface StagedChange { before: string; after: string; reason: string; stage?: StagedChangeStage; kind?: StagedChangeKind }
/** 268d #5: 하한 회복 결과 요약(학생 글 원문 없음) */
export interface StagedRecovery {
  /** recoverTask를 실제로 불렀는지 */
  attempted: boolean;
  /** 사실 확인까지 통과해 보탠 문장 수 */
  addedCount: number;
  /** 보탠 바이트 수(문장 사이 공백 1바이트 포함) */
  addedBytes: number;
  /** 규칙·활동 행동 서술·중복·사실 확인으로 버린 후보 문장 수 */
  droppedCount: number;
  /** 회복을 건너뛴 이유(안 쓴 재료 없음 등) */
  skippedReason?: string;
}
/** 264: 분량 보호 등으로 받지 않은 고침·삭제 기록 */
export interface StagedBlocked {
  stage: 'read' | 'verify' | 'only_chosen';
  reason: string;
  before: string;
  after: string;
  beforeBytes: number;
  afterBytes: number;
}
export interface StagedResult {
  enough: boolean;
  insufficientReason: string;
  competencies: MaterialOutput['competencies'];
  picked: string[];
  /** 쓴 장면(역량 순서대로): 역량, 교사의 판단, 근거 문항. kept는 다 고친 글에 판단이 남았는지 */
  judged: { competency: string; judgment: string; questionNos: number[]; kept: boolean }[];
  /** ②가 처음 쓴 글 */
  first: string;
  sentences: string[];
  /** ③·④에서 고친 것 */
  changes: StagedChange[];
  /** 분량 보호 등으로 막은 고침·삭제 */
  blocked?: StagedBlocked[];
  /** 265d: 쓰기에 건넨 교사 체크 활동 수(268b #1) */
  checkedActivities?: number;
  /** 268d #5: 하한 회복 결과(글 원문은 넣지 않음) */
  recovery?: StagedRecovery;
  /** 264e #2: 직접 쓴 답 바이트 기준 분량 판정 */
  materialTier?: MaterialTier;
  materialTierLabel?: string;
  /** 고치지 못해 선생님이 볼 것 */
  open: VerifyIssue[];
  /** 뒤 단계가 실패해 앞 단계 글을 그대로 냈으면 그 오류 */
  rescued?: unknown;
}

/** 작업 하나를 부르는 함수(키 순환과 모델 고르기는 부르는 쪽이 맡음) */
export type StageRunner = <I, O>(task: TaskDef<I, O>, input: I, weight: 'write' | 'light') => Promise<O>;

/** 꼭 고쳐야 할 것(기호, 금지어, 끝맺음, 문장 품질 막음) */
function hardHits(text: string, input: StagedInput): string[] {
  const acts = cleanList(input.classActivities);
  return [
    ...checkText(text, { kind: input.recordKind ?? (input.mode === 'club' ? 'club' : 'subject') }).issues.filter((i) => i.kind !== 'bytes').map((i) => `「${i.text}」 ${i.rule}`),
    ...checkQuality(text, { activities: acts, questionTexts: input.questions.map((q) => q.text) }).filter((q) => q.level === 'block').map((q) => q.reason),
  ];
}

const LONG_SENTENCE_CHARS = 120;
/** 보기 글과 이만큼 넘게 이어서 같으면(공백 뺌) 옮긴 것 */
export const COPIED_RUN_CHARS = 8;

function copiedRun(s: string, chosen: readonly string[]): string[] {
  const t = flat(s);
  for (const c of chosen.flatMap((x) => x.split(/[,，\n]/)).map(flat)) {
    for (let i = 0; i + COPIED_RUN_CHARS < c.length; i++) {
      let n = COPIED_RUN_CHARS + 1;
      if (!t.includes(c.slice(i, i + n))) continue;
      while (i + n < c.length && t.includes(c.slice(i, i + n + 1))) n++;
      return [`「${c.slice(i, i + n)}」은 설문 보기 글과 똑같음. 다른 말로 풀되, 고른 칸이 가리키는 내용이 답에 없으면 행동으로 바꾸지 말고 빼거나 hollow로 둘 것`];
    }
  }
  return [];
}

/** 앞 문장이 없으면 무엇을 가리키는지 모르는 첫머리 */
const DANGLING_RE = /^(?:이를 (?:통해|바탕으로|토대로|근거로)|이 과정에서|이 활동(?:에서|을 통해)|이에|이로써|이렇게|그 결과(?:로)?|그리하여|또한 이를)(?=[\s,])|^(?:이|그|해당|위) (?:결과|자료|글|기록|실험|조사|활동|연표|표|그림|그래프|운동|사건|문제|의견|판단)(?:을|를|은|는|이|가|에|로|으로|도|의)(?=\s)|^그중(?=\s)|^그 가운데|^두 번째 /;
/** 활동 이름만 있기 쉬운 끝말. 이만큼 짧으면 알맹이가 없음 */
const EMPTY_END_RE = /(?:비교|정리|참여|확인|조사|작성|관찰|수행|제출|발표|측정|기록)함\.?$|(?:만듦|읽음|그림|씀|봄)\.?$/;
const EMPTY_CHARS = 28;
/** 알맹이가 있다는 표시(「~다고 정리함」, 「차이를 비교함」) */
const CONTENT_RE = /[다라자]고\s|[다라]는\s|[음임함됨짐]을\s|(?:이유|원인|차이|규칙|공통점|방법)[을를]\s/;
/** 잰 것의 뜻을 바꾸기 쉬운 정도 말과, 답에 이 가운데 하나가 있으면 써도 되는 말 */
const DEGREES: [RegExp, RegExp][] = [
  [/(?<![가-힣])오래(?= |도록)/, /오래|오랫|시간|[분초]|내내|계속/],
  [/(?<![가-힣])많이(?![가-힣])/, /많/],
  [/(?<![가-힣])(?:빨리|빠르게)(?![가-힣])/, /빨|빠르|빠른|빠름|속도/],
];
const numbersOf = (s: string): string[] => s.replace(/(\d),(?=\d{3})/g, '$1').match(/\d+(?:\.\d+)?/g) ?? [];

/** 낱말의 앞 두 글자(조사와 어미가 달라도 같은 말로 봄). 숫자와 영문은 통째로 */
const stems = (t: string): Set<string> => new Set((t.match(/[가-힣]{2,}|[A-Za-z]+|\d+/g) ?? []).map((w) => (/[가-힣]/.test(w) ? w.slice(0, 2) : w.toLowerCase())));

const sameWords = (a: string, b: string): number => { const y = stems(b); return [...stems(a)].filter((x) => y.has(x)).length; };

/** 했다는 말뿐인 짧은 문장 */
const hollow = (s: string): boolean => [...s.trim()].length < EMPTY_CHARS && EMPTY_END_RE.test(s.trim()) && !CONTENT_RE.test(s);

/** 「보였어요」, 「보여」, 「보인다」를 같은 말(보이)로 봄 */
const bareStems = (t: string): Set<string> => new Set([...stems(t)].map((w) => {
  if (w.length !== 2 || !/[가-힣]$/.test(w)) return w;
  const c = w.charCodeAt(1) - 0xac00;
  const [mid, end] = [Math.floor((c % 588) / 28), c % 28];
  // 가운뎃소리 6 = ㅕ, 20 = ㅣ / 받침 4 = ㄴ, 20 = ㅆ
  const bare = mid === 6 && (end === 0 || end === 20) ? c - end + 14 * 28 : mid === 20 && end === 4 ? c - end : c;
  return w[0] + String.fromCharCode(0xac00 + bare);
}));

/** 문항 보기를 풀어 쓴 데서 끝나고 학생이 직접 쓴 내용이 하나도 없음. 직접 쓴 답과 두 낱말 넘게 겹치면 보기와 같은 말이어도 학생이 쓴 일임 */
export function onlyChosen(s: string, input: Pick<StagedInput, 'questions' | 'student'>): boolean {
  const choice = new Set(input.questions.filter((q) => q.choice).map((q) => q.no));
  if (!choice.size) return false;
  const of = (want: boolean): Set<string> => bareStems(input.student.answers.filter((a) => choice.has(a.no) === want).map((a) => a.text).join(' '));
  const picked = of(true);
  const asked = bareStems(input.questions.map((q) => q.text).join(' '));
  const written = of(false);
  const own = [...written].filter((x) => !picked.has(x) && !asked.has(x));
  const mine = bareStems(s);
  if ([...written].filter((x) => mine.has(x)).length >= 2) return false;
  return own.length > 0 && !own.some((x) => mine.has(x)) && [...mine].filter((x) => picked.has(x)).length >= 2;
}

// ───────── 271a #1·#2: 학생이 직접 쓴 사실이 있는 말인가 ─────────

/** 한글만 이어 붙인 글에서 n글자씩 끊은 조각 */
const hangulGrams = (t: string, n: number): Set<string> => {
  const h = t.replace(/[^가-힣]/g, '');
  const out = new Set<string>();
  for (let i = 0; i + n <= h.length; i++) out.add(h.slice(i, i + n));
  return out;
};
const minus = <T>(a: Set<T>, b: Set<T>): Set<T> => new Set([...a].filter((x) => !b.has(x)));
/** 토씨가 붙은 한 글자 이름씨(「핵이」, 「핵을」의 「핵」, 「빛을」의 「빛」). 두 글자로 끊는 낱말 비교가 놓치는 말 */
const oneSyllableNouns = (t: string): Set<string> =>
  new Set([...t.matchAll(/(?:^|[^가-힣])([가-힣])(?:이|가|을|를|은|는|의|에|도|로|와|과|만)(?![가-힣])/g)].map((m) => m[1]!));

/** 학생이 직접 쓴 내용 있는 답에만 있는 말(보기·문항 글·교사 체크 활동에도 있는 말은 뺌). 보기 표시가 없으면 모든 답을 직접 쓴 답으로 봄 */
function ownTrace(input: Pick<StagedInput, 'questions' | 'student' | 'classActivities'>): { words: Set<string>; bi: Set<string>; tri: Set<string>; nouns: Set<string> } {
  const choice = new Set(input.questions.filter((q) => q.choice).map((q) => q.no));
  const title = (no: number): string => input.questions.find((q) => q.no === no)?.text ?? '';
  const written = input.student.answers.filter((a) => !choice.has(a.no) && usefulAnswer(a.text, title(a.no))).map((a) => a.text).join(' ');
  const common = [
    ...input.student.answers.filter((a) => choice.has(a.no)).map((a) => a.text),
    ...input.questions.map((q) => q.text),
    ...cleanList(input.classActivities),
  ].join(' ');
  return {
    words: minus(bareStems(written), bareStems(common)),
    bi: minus(hangulGrams(written, 2), hangulGrams(common, 2)),
    tri: minus(hangulGrams(written, 3), hangulGrams(common, 3)),
    nouns: minus(oneSyllableNouns(written), new Set(common.replace(/[^가-힣]/g, ''))),
  };
}

/** 학생이 직접 쓴 내용 있는 답이 하나라도 있는가(없으면 보기·활동 이름이 유일한 근거이므로 271a 거르기를 하지 않음) */
const hasOwnAnswers = (input: Pick<StagedInput, 'questions' | 'student' | 'classActivities'>): boolean => ownTrace(input).words.size + ownTrace(input).nouns.size > 0;

/** 문장(또는 글감 한 줄)에 학생이 직접 쓴 답의 말이 들어 있는가: 낱말 하나, 세 글자 조각 하나, 두 글자 조각 둘 가운데 하나 */
export function hasOwnFact(text: string, input: Pick<StagedInput, 'questions' | 'student' | 'classActivities'>): boolean {
  const own = ownTrace(input);
  const mine = bareStems(text);
  if ([...own.words].some((w) => mine.has(w))) return true;
  const nouns = oneSyllableNouns(text);
  if ([...own.nouns].some((w) => nouns.has(w))) return true;
  const tri = hangulGrams(text, 3);
  if ([...own.tri].some((g) => tri.has(g))) return true;
  const bi = hangulGrams(text, 2);
  return [...own.bi].filter((g) => bi.has(g)).length >= 2;
}

/**
 * 271a #1: 보기 문구(「새로 배운 점」, 「그때 느낀 점」)를 학생 반응처럼 옮긴 말.
 * 보기에서 고른 말이 들어 있고 학생이 직접 쓴 답의 말은 하나도 없으면 사실로 쓰지 않음(과학·국어 10110, 국어 10120·10107)
 */
export function chosenEcho(text: string, input: Pick<StagedInput, 'questions' | 'student' | 'classActivities'>): boolean {
  const choice = new Set(input.questions.filter((q) => q.choice).map((q) => q.no));
  if (!choice.size || !hasOwnAnswers(input)) return false;
  const mine = bareStems(text);
  // 고른 보기 하나의 낱말을 둘 넘게(보기 낱말이 하나뿐이면 그것을) 담아야 보기를 옮긴 말로 봄. 「정리함」 같은 흔한 말 하나로는 걸지 않음
  const echoes = input.student.answers
    .filter((a) => choice.has(a.no))
    .flatMap((a) => a.text.split(/[,，、\n]/))
    .some((opt) => {
      const st = [...bareStems(opt)];
      return st.length > 0 && st.filter((w) => mine.has(w)).length >= Math.min(2, st.length);
    });
  return echoes && !hasOwnFact(text, input);
}

/** 활동 이름이나 문항 제목의 낱말이 이만큼 들어 있으면 제목을 옮긴 문장 */
const TITLE_WORDS = 3;
/**
 * 271a #2: 응답 사실 없이 활동 제목에 「~함」, 「참여함」, 「다룸」만 붙인 문장(과학 10120, 국어 10111, 하한 회복의 활동 나열).
 * 학생이 직접 쓴 답의 말이 하나도 없고, 교사 체크 활동 이름이 들어 있거나 문항·활동 제목 낱말이 셋 넘게 들어 있음
 */
export function titleOnly(text: string, input: Pick<StagedInput, 'questions' | 'student' | 'classActivities'>): boolean {
  if (!hasOwnAnswers(input) || hasOwnFact(text, input)) return false;
  if (usedActivities(text, cleanList(input.classActivities)).length) return true;
  const titles = bareStems([...input.questions.map((q) => q.text), ...cleanList(input.classActivities)].join(' '));
  return [...bareStems(text)].filter((w) => titles.has(w)).length >= TITLE_WORDS;
}

/** 271a #1: 글감에서 보기 문구만 옮긴 줄을 빼고, 남은 줄이 없는 장면은 버림 */
export function dropChosenEchoes(scenes: readonly Scene[], input: Pick<StagedInput, 'questions' | 'student' | 'classActivities'>): Scene[] {
  return scenes
    .map((s) => {
      // 276a #4: 문항 제목을 한 일로 옮긴 줄은 다시 받아도 남으면 코드가 뺌(답 낱말이 둘 이상인 줄은 남김)
      const echoed = new Set(titleEchoSteps(s, input));
      return { ...s, steps: s.steps.filter((x) => !echoed.has(x.what)).flatMap((x) => {
        if (chosenEcho(x.what, input)) return [];
        const what = stripChosenClauses(x.what, input);
        return what ? [{ ...x, what }] : [];
      }) };
    })
    .filter((s) => s.steps.some((x) => x.what.trim()));
}

/** 이음말(「~고」, 「~며」, 「~면서」, 쉼표) 뒤에서 한 줄을 마디로 나눔 */
const CLAUSE_SPLIT_RE = /(?<=[가-힣](?:고|며|면서))(?<![다라]고)\s+|\s*[,，]\s*/;
/**
 * 276a #4: 한 줄에 보기 문구 마디와 학생이 직접 쓴 짧은 답 마디가 섞이면(「중요하다고 생각한 것을 고르고 귀찮았음을 적음」, 국어 10120)
 * 보기 문구만 옮긴 마디를 떼고 직접 쓴 답이 있는 마디만 남김. 나눌 수 없거나 남는 마디에 답의 말이 없으면 줄을 그대로 둠
 */
export function stripChosenClauses(text: string, input: Pick<StagedInput, 'questions' | 'student' | 'classActivities'>): string {
  const parts = text.split(CLAUSE_SPLIT_RE).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return text;
  const kept = parts.filter((p) => !chosenEcho(p, input));
  // 남는 마디가 이음말로 끝나면 문장을 맺지 못하므로 그대로 둠
  if (kept.length === parts.length || !kept.length || /(?:고|며|면서)$/.test(kept.at(-1)!) || !hasOwnFact(kept.join(' '), input)) return text;
  return kept.join(' ');
}

// ───────── 271a #6: 맺음 틀 되풀이 ─────────
// 265g: 「~점/강점 + 판단어」 상한과 같은 평가 맺음 되풀이는 judgment.ts repeatedEndingProblems 한 곳에서 셈(MAX_JEOM_COUNT=1)

// ───────── 271a #7: 같은 사실 되풀이 ─────────

/** 판단 구절이 같은 문장의 한 일을 다시 말하는가(「숫자로 적어야 한다고 판단하여 눈금 숫자로 남겨야 한다고 가려내는 점」) */
export function judgmentEchoesAction(text: string, judgment: string): boolean {
  const j = judgment.trim();
  if (!j || !text.includes(j)) return false;
  const jw = [...bareStems(j)];
  const aw = bareStems(text.replace(j, ' '));
  const same = jw.filter((w) => aw.has(w)).length;
  return same >= 3 && same / Math.max(1, jw.length) >= 0.3;
}

/** 280d: 판단의 끝 명사 뒤에 붙어 그 명사를 뒤에 오는 한 일의 수단으로 만드는 말(조사와 그 꼴의 이음말) */
const MEANS_TAIL = /^(?:으로|로|을 바탕으로|를 바탕으로|을 토대로|를 토대로|을 살려|를 살려|을 발휘하여|를 발휘하여|을 발휘해|를 발휘해)[,\s]\s*[^\s.]/u;

/**
 * 280d: 판단 구절의 끝 명사(학생이 보인 성질)를 「~하는 탐구력으로 ~을 찾아냄」처럼 뒤의 한 일을 하는 수단으로 끼웠는가.
 * 평가 낱말 목록이 아니라 그 문장에 넣은 판단 구절의 끝말 뒤 꼴만 봄. 「~을 지닌 학생으로,」처럼 끝 명사 뒤가 수단 꼴이 아니면 짚지 않음
 */
/** 280d 추가2: 판단 끝말 뒤 두 어절 안에서 「학생으로」로 이어 판단을 문장 앞에 세운 꼴(「~을 지닌 학생으로,」) */
const FRONT_TAIL = /^(?:[^\s.,]*\s+){0,2}학생으로[,\s]/u;

export function judgmentAsMeans(text: string, judgment: string): boolean {
  const words = judgment.trim().replace(/[.,]+$/, '').split(/\s+/).filter(Boolean);
  if (!words.length) return false;
  // 끝 명사가 한 글자(「눈」)여도 잡되, 다른 낱말 속 글자(「맨눈」)와 헷갈리지 않게 판단 구절의 끝 두 어절이 이어진 자리만 봄
  const esc = (w: string): string => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tail = words.slice(-2).map(esc).join('\\s+');
  const re = new RegExp(`(?:^|[\\s,(「‘])${tail}`, 'gu');
  for (const m of text.matchAll(re)) {
    const rest = text.slice(m.index! + m[0].length);
    if (MEANS_TAIL.test(rest) || FRONT_TAIL.test(rest)) return true;
  }
  return false;
}

/** 280d 추가2: 한 장면을 두 문장 넘게 나눈 곳(한 장면은 한 문장으로 묶음) */
export function sceneSplitProblems(units: readonly JudgedUnit[]): string[] {
  const count = new Map<number, number[]>();
  units.forEach((u, i) => count.set(u.scene, [...(count.get(u.scene) ?? []), i + 1]));
  return [...count.entries()].filter(([, nos]) => nos.length > 1).map(([scene, nos]) => `장면 ${scene}을 ${nos.join(', ')}번 두 문장으로 나눔. 한 장면은 한 일, 알아낸 것, 판단을 한 문장에 묶고 같은 뜻의 말은 덜 것`);
}

/** 280d: 판단을 수단처럼 끼운 문장을 짚는 말(쓰기 다시 받기와 읽기 힌트가 같이 씀) */
export function judgmentMeansProblems(sentences: readonly string[], judgments: readonly string[]): string[] {
  return sentences.flatMap((t, i) => judgments.filter((j) => j.trim() && judgmentAsMeans(t, j)).map((j) => `${i + 1}번 문장: 판단 「${j.trim()}」의 끝말을 「~으로」, 「~을 바탕으로」, 「~학생으로,」처럼 문장 앞에 세워 뒤의 한 일을 하는 수단으로 끼움. 판단은 한 일이 보여 준 성질이므로 한 일을 먼저 쓰고 판단으로 맺을 것`));
}

/**
 * 이웃한 두 문장이 이만큼 같은 낱말을 쓰면 같은 장면을 되풀이했을 수 있음(read가 뺀다고 하면 분량 보호 없이 받음).
 * 265g: 품질 검사 adjacent-fact-repeat가 되풀이로 짚는 짝도 같은 예외로 받음(선생님 화면 경고와 쓰기 흐름의 기준을 하나로)
 */
const NEIGHBOR_ECHO_WORDS = 4;
export const neighborEcho = (s: string, seen: readonly string[], at: readonly number[], dropping: ReadonlySet<number> = new Set()): boolean => {
  // 이웃도 함께 빠지면 같은 사실이 둘 다 사라지므로 남는 이웃만 봄
  const near = [Math.min(...at) - 2, Math.max(...at)].filter((k) => k >= 0 && k < seen.length && !at.includes(k + 1) && !dropping.has(k + 1));
  return near.some((k) => sameWords(seen[k]!, s) >= NEIGHBOR_ECHO_WORDS || (k < Math.min(...at) - 1 ? adjacentFactRepeat(seen[k]!, s) : adjacentFactRepeat(s, seen[k]!)) !== null);
};

/**
 * 273a #1: 읽기가 한 덩이로 합치라고 한 문장들이 서로 같은 장면을 되풀이하는가(묶음 안 이웃끼리 봄).
 * 잇단 두 문장마다 어근이 NEIGHBOR_ECHO_WORDS개 넘게 겹치거나 adjacent-fact-repeat가 짚으면 참(과학 10105 5·6번, 10115 1·2번)
 */
export const echoWithin = (own: readonly string[]): boolean =>
  own.length >= 2 && own.slice(1).every((b, k) => sameWords(own[k]!, b) >= NEIGHBOR_ECHO_WORDS || adjacentFactRepeat(own[k]!, b) !== null);

/** 273a #3: 학생 답에 쓸 내용이 없어 마지막 활동 제목 문장까지 비웠을 때 선생님에게 보이는 안내 */
export const EMPTY_DRAFT_NOTE = '학생 답에 쓸 내용이 없어 초안을 비워 두었습니다. 선생님이 보충해 주세요.';

/** 「보는 것보다 직접 가 보는 것이」처럼 한 문장에 되풀이한 「~는 것」(A를 받은 문장 308개 가운데 2개, 공식 예시 273개 가운데 0개가 걸림) */
function twiceThing(s: string): string {
  const seen = new Set<string>();
  for (const [, w] of s.matchAll(/([가-힣]+[는은한]) (?:것|점|일|모습)(?=[가-힣]{0,2}(?:[\s,.]|$))/g)) {
    if (seen.has(w!)) return w!;
    seen.add(w!);
  }
  return '';
}

/** 낱말이 이만큼 겹치면 같은 문장을 두 번 쓴 것(글 586문장에서 한 번, 정말 되풀이한 자리만 걸림) */
const REPEAT_RATIO = 0.75;
/** 거의 같은 문장이 두 번 나오면 긴 쪽만 남김. 지우는 문장의 번호를 냄 */
export function repeated(sentences: string[], judgments: readonly string[] = []): number[] {
  const words = sentences.map((s) => s.match(/[가-힣A-Za-z\d]+/g) ?? []);
  const gone = new Set<number>();
  words.forEach((b, j) => words.slice(0, j).forEach((a, i) => {
    if (gone.has(i) || gone.has(j)) return;
    const rest = [...b];
    const both = a.filter((w) => { const k = rest.indexOf(w); if (k >= 0) rest.splice(k, 1); return k >= 0; }).length;
    const less = Math.min(a.length, b.length);
    if (less < 4 || both / less < REPEAT_RATIO) return;
    // 짧은 쪽을 지우되, 그 문장에만 있는 판단이 있으면 다른 쪽을 지우고, 둘 다 저만의 판단이 있으면 남김
    const short = sentences[j]!.length > sentences[i]!.length ? i : j;
    const long = short === i ? j : i;
    const onlyIn = (k: number): boolean => judgments.some((x) => judgmentKept(sentences[k]!, x) && !sentences.some((t, m) => m !== k && !gone.has(m) && judgmentKept(t, x)));
    if (!onlyIn(short)) gone.add(short);
    else if (!onlyIn(long)) gone.add(long);
  }));
  return [...gone];
}

/** 264 #3: 응답에 없는 감정어 검사(문항 글은 제외하고 학생 응답과 선생님 부탁만 기준) */
const EMOTION_TERMS: readonly [string, RegExp][] = [
  ['흥미', /흥미/],
  ['재미', /재미|재밌/],
  ['즐거움', /즐거[운움워웠]|즐겁/],
  ['뿌듯함', /뿌듯/],
  ['보람', /보람/],
  ['호기심', /호기심/],
  ['자신감', /자신감/],
  ['성취감', /성취감/],
  ['감동', /감동/],
  ['느낌', /느낌|느껴|느꼈|느낀(?=\s|$)/],
];

export function unsupportedEmotionFlags(text: string, input: Pick<StagedInput, 'student' | 'instructions'>): string[] {
  const said = [...input.student.answers.map((a) => a.text), ...cleanList(input.instructions)].join(' ');
  return EMOTION_TERMS
    .filter(([, re]) => re.test(text) && !re.test(said))
    .map(([name]) => `응답에 없는 감정어 「${name}」. 빼거나 학생이 실제로 한 행동으로 쓸 것`);
}

/** 264e #1: 응답에 없는 정도·과장(하나씩 떼어 내야 한 개만 빼도 건수가 줄어듦) */
export function unsupportedDegreeFlags(text: string, input: Pick<StagedInput, 'questions' | 'student' | 'instructions'>): string[] {
  const said = [...input.student.answers.map((a) => a.text), ...input.questions.map((q) => q.text), ...cleanList(input.instructions)].join(' ');
  return DEGREES
    .flatMap(([word, ok]) => (ok.test(said) ? [] : text.match(word)?.[0] ?? []))
    .map((w) => `학생 답에 없는 정도 「${w}」. 빼거나 답에 있는 말로 쓸 것`);
}

/** 264 #3: 설문 응답 행위가 드러나는 말투(「~라고 답함」, 「~라고 적음」 등) */
const SURVEY_WORDING_RE = /(?:[다라]고\s*(?:답함|답했|답하며|답하면서(?:도)?|응답함|응답했)|(?:귀찮았|번거로웠|재미있었|흥미로웠|신기했|좋았|싫었|즐거웠|뿌듯했|아쉬웠|힘들었|어려웠|쉬웠|부담스러웠|유익했|인상적이었|기억에 남았)다고\s*(?:적음|적었|적으며|적으면서(?:도)?|밝힘|밝혔|밝히며|밝히면서(?:도)?)|설문에(?:서)?\s*(?:답함|적음|응답함))(?=[.,\s]|$)/;

export function surveyWordingFlags(text: string): string[] {
  const m = SURVEY_WORDING_RE.exec(text);
  return m ? [`설문 말투 「${m[0].trim()}」. 응답 행위 대신 수업에서 한 행동으로 쓸 것`] : [];
}

/** 264 #3·#4: 한 글 안에서 같은 활동 이름·긴 주제가 두 번 이상 되풀이되는지 검사 */
export function repeatedActivityProblems(text: string, input: Pick<StagedInput, 'classActivities' | 'questions'>, scenes: readonly Scene[] = []): string[] {
  const t = flat(text);
  const candidates = new Map<string, string>();
  const add = (raw: string, minChars: number): void => {
    const label = raw.trim();
    const key = flat(label);
    if (key.length >= minChars && !candidates.has(key)) candidates.set(key, label);
  };
  for (const a of cleanList(input.classActivities)) add(a, 4);
  for (const q of input.questions) {
    add(q.text, 6);
    add(shortContextLabel(q.text), 6);
  }
  for (const s of scenes) add(s.topic, 6);
  const hit: string[] = [];
  const counted: string[] = [];
  // 긴 이름부터 세어 같은 구절의 짧은 조각이 겹쳐 잡히지 않게 함
  for (const [key, label] of [...candidates.entries()].sort((a, b) => b[0].length - a[0].length)) {
    if (counted.some((prev) => prev.includes(key))) continue;
    let count = 0;
    let from = 0;
    while (from <= t.length - key.length) {
      const idx = t.indexOf(key, from);
      if (idx < 0) break;
      count++;
      from = idx + key.length;
    }
    if (count >= 2) {
      counted.push(key);
      hit.push(`활동 이름 「${label}」이 글 안에서 ${count}번 되풀이됨. 한 번만 쓸 것`);
    }
  }
  return hit;
}

/** 268b #2: 교사가 고르지 않은 활동 이름 지어내기 검사(활동 목록·문항·학생 답·선생님 부탁에 없는 것) */
const EXTRA_ACTIVITY_RE = /발표|보고서|구술|인터뷰|면담|토론|토의|포스터|프레젠테이션|캠페인|역할극|모의재판/g;
const ACTIVITY_PHRASE_RE = /([가-힣][가-힣\s,·]{3,32}?(?:활동|수업|실습|프로젝트))/g;
const ACTIVITY_FILLER_STEMS = new Set(['활동', '수업', '실습', '프로', '하는', '보는', '살펴', '이루', '진행', '참여', '다루', '통해', '위해', '대해', '관련', '대한', '있는', '없는', '모둠', '자신', '서로', '여러', '다양', '함께', '직접', '실제', '과정', '내용', '시간', '과목', '국어', '과학', '수학', '사회', '영어', '역사', '도덕', '음악', '미술', '체육', '정보', '한문', '기술', '가정']);

const contentStemsOf = (text: string): string[] =>
  [...stems(text)].filter((w) => w.length >= 2 && !ACTIVITY_FILLER_STEMS.has(w) && /[가-힣]/.test(w));

/** 268b #2: 장면 단계가 문항의 활동 제목을 학생이 「한 일」로 옮긴 것인지 검사 */
export function questionActivityEchoProblems(s: Scene, input: Pick<StagedInput, 'questions' | 'student'>): string[] {
  return titleEchoSteps(s, input).map((what) => `「${what.trim()}」이 문항의 활동 이름을 학생이 한 일로 옮긴 것임. 문항 제목을 빼고 학생 응답에 실제로 적힌 일만 쓸 것`);
}

/** 276a #4: 문항 제목을 학생이 한 일로 옮긴 「한 일」 줄(문항 낱말 셋 이상·65% 이상, 학생 답 낱말 하나 이하). 답 낱말이 둘 이상인 줄은 들지 않음 */
export function titleEchoSteps(s: Scene, input: Pick<StagedInput, 'questions' | 'student'>): string[] {
  const choice = new Set(input.questions.filter((q) => q.choice).map((q) => q.no));
  const targetQs = input.questions.filter((q) => s.questionNos.includes(q.no) && !choice.has(q.no));
  const qPool = targetQs.length ? targetQs : input.questions.filter((q) => !choice.has(q.no));
  if (!qPool.length) return [];
  const qCores = qPool.map((q) => q.text.replace(SURVEY_PROMPT_TAIL_RE, '').replace(SURVEY_ASK_TAIL_RE, '').replace(/활동에서.*$/, '').trim()).filter(Boolean);
  if (!qCores.length) return [];
  const qStemSet = new Set(qCores.flatMap(contentStemsOf));
  const ownAnswers = input.student.answers.filter((a) => !choice.has(a.no) && (!s.questionNos.length || s.questionNos.includes(a.no))).map((a) => a.text);
  const ansStems = contentStemsOf(ownAnswers.join(' ')).filter((w) => !qStemSet.has(w));
  const ansSet = new Set(ansStems);
  const p: string[] = [];
  for (const st of s.steps) {
    if (st.kind !== '한 일') continue;
    const wStems = contentStemsOf(st.what);
    if (wStems.length < 3) continue;
    const inQ = wStems.filter((w) => qStemSet.has(w)).length;
    const inOwn = wStems.filter((w) => ansSet.has(w)).length;
    if (inQ >= 3 && inQ / wStems.length >= 0.65 && inOwn <= 1) p.push(st.what);
  }
  return p;
}

/** 268b #2: 초안이 교사가 고르지 않은 활동 이름을 지어냈는지 검사 */
export function inventedActivityFlags(
  s: string,
  input: Pick<StagedInput, 'classActivities' | 'questions' | 'student' | 'instructions'>,
): string[] {
  const knownTexts = [
    ...cleanList(input.classActivities),
    ...input.questions.map((q) => q.text),
    ...input.student.answers.map((a) => a.text),
    ...cleanList(input.instructions),
  ];
  const knownJoined = knownTexts.join(' ');
  const knownStems = new Set(contentStemsOf(knownJoined));
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (label: string): void => {
    if (seen.has(label)) return;
    seen.add(label);
    out.push(`교사가 고르지 않은 활동 이름 「${label}」. 활동 이름은 빼거나 교사가 고른 활동·학생이 한 일로만 쓸 것`);
  };
  for (const m of s.matchAll(EXTRA_ACTIVITY_RE)) {
    const word = m[0];
    if (!knownJoined.includes(word)) add(word);
  }
  for (const m of s.matchAll(ACTIVITY_PHRASE_RE)) {
    const raw = m[1]!.replace(/^(?:이|그|위|해당|다른|새|각|두|세)\s+/, '').trim();
    const parts = contentStemsOf(raw);
    if (parts.length < 2) continue;
    const unknown = parts.filter((w) => !knownStems.has(w));
    if (unknown.length >= 2 && unknown.length / parts.length >= 0.5) add(raw);
  }
  return out;
}

/** 문장 하나만 보고 코드가 확실히 재는 것. 끝까지 남으면 선생님 확인으로 감 */
export function sentenceFlags(s: string, input: StagedInput): string[] {
  const choice = new Set(input.questions.filter((q) => q.choice).map((q) => q.no));
  const chosen = input.student.answers.filter((a) => choice.has(a.no)).map((a) => a.text);
  const said = [...input.student.answers.map((a) => a.text), ...input.questions.map((q) => q.text), ...cleanList(input.instructions)].join(' ');
  const known = new Set(numbersOf(said));
  const strange = [...new Set(numbersOf(s))].filter((n) => !known.has(n));
  const acts = usedActivities(s, cleanList(input.classActivities));
  const len = [...s.trim()].length;
  const head = DANGLING_RE.exec(s.trim());
  const hanja = s.match(HANJA_RE);
  const thing = twiceThing(s);
  return [
    ...(head ? [`「${head[0].trim()}」이 무엇을 가리키는지 이 문장만으로는 알 수 없음. 가리키는 것을 바로 쓰거나 앞 문장과 합칠 것`] : []),
    ...(hanja ? [`한자 ${hanja.join(', ')}이 남음. 글자 하나는 「뫼 산 자」처럼 뜻과 소리로, 성어는 한글 소리로 바꾸고 뜻이 드러나게 할 것`] : []),
    ...(thing ? [`「${thing} 것」 같은 말이 한 문장에 되풀이됨. 하나만 남기고 나머지는 빼거나 「~기보다」처럼 바꿀 것`] : []),
    ...(hollow(s) ? ['했다는 말뿐임. 무엇을 알아냈는지가 든 이웃 문장과 합칠 것'] : []),
    ...(len > LONG_SENTENCE_CHARS ? [`${LONG_SENTENCE_CHARS}자가 넘음. 서로 다른 활동이 섞였으면 나눌 것`] : []),
    ...(acts.length > 1 ? [`활동이 둘 이상임(${acts.join(', ')}). 문장마다 하나만 둘 것`] : []),
    ...(strange.length ? [`학생 답에 없는 숫자 ${strange.join(', ')}`] : []),
    ...unsupportedDegreeFlags(s, input),
    ...unsupportedEmotionFlags(s, input),
    ...surveyWordingFlags(s),
    ...inventedActivityFlags(s, input),
    ...copiedRun(s, chosen),
  ];
}

/** 이웃한 두 문장이 이만큼 같은 말을 쓰면 한 활동을 둘로 끊은 것 */
const SAME_SCENE_WORDS = 4;
/** 두 장면의 글감이 이만큼 같은 말을 쓰면 한 작품이나 한 탐구 */
const SAME_WORK_WORDS = 5;
function splitScenes(sentences: readonly string[]): string[] {
  return sentences.slice(1).flatMap((s, i) => {
    const both = sameWords(sentences[i]!, s);
    return both >= SAME_SCENE_WORDS && both >= Math.min(stems(sentences[i]!).size, stems(s).size) * 0.4 ? [`${i + 1}·${i + 2}번 문장: 같은 활동을 둘로 끊었거나 같은 사실을 말만 바꾸어 되풀이한 듯함. 되풀이면 한쪽을 빼고, 한쪽에 알맹이가 없으면 합칠 것`] : [];
  });
}

/** ③에 넘길 짚은 곳(문장 번호를 붙임) */
export function readHints(sentences: readonly string[], input: StagedInput, charLimit?: number): string[] {
  const at = (msgs: string[], i: number): string[] => msgs.map((m) => `${i + 1}번 문장: ${m}`);
  return [
    ...sentences.flatMap((s, i) => at(hardHits(s, input), i)),
    ...sentences.flatMap((s, i) => at(shortSentenceIssues(s).map((x) => x.reason), i)),
    ...longSentenceProblems(sentences, charLimit ?? sentenceCharLimit(input.tone)),
    ...sentences.flatMap((s, i) => at([...sentenceFlags(s, input), ...wordProblems(s)], i)),
    ...splitScenes(sentences),
    ...repeatedEndingProblems(sentences),
    ...flowProblems(sentences).map((m) => m.replace(/^문장 (\d+)/, '$1번 문장')),
  ];
}

/** 「순서를 바꿔서 고쳤어요」처럼 방법만 있고 무엇이 문제였는지 빠진 답. 짐작으로 채우면 하지 않은 일이 됨 */
const VAGUE_FIX_RE = /^[^.!?,]{1,12}[을를]\s(?:[^.!?,]{1,10}로\s)?(?:해서|하여|바꿔서|바꾸어|바꿔)\s(?:고쳤|해결했|풀었|고침|해결함)[^.!?]{0,4}[.!]?$/;
const vagueFix = (s: Scene, input: Pick<StagedInput, 'questions' | 'student'>): boolean => {
  const choice = new Set(input.questions.filter((q) => q.choice).map((q) => q.no));
  const wrote = input.student.answers.filter((a) => s.questionNos.includes(a.no) && !choice.has(a.no) && a.text.trim());
  return wrote.length > 0 && wrote.every((a) => VAGUE_FIX_RE.test(a.text.trim()));
};

/** 알맹이가 없거나 무엇을 고쳤는지 흐린 약한 장면인지 */
const isWeakScene = (s: Scene, input: Pick<StagedInput, 'questions' | 'student'>): boolean => !coreOf(s).length || vagueFix(s, input);

/** 알맹이가 없거나 무엇을 고쳤는지 흐린 장면은 다른 장면이 둘 이상 남을 때 뺌. 활동 이름은 근거가 맞거나 교사가 체크한 활동(한 번만)일 때 남김 */
function usable(scenes: Scene[], grounds: ReadonlyMap<string, ActivityGround>, input: Pick<StagedInput, 'questions' | 'student'>, all = false, checked: readonly string[] = []): Scene[] {
  const full = scenes.filter((s) => !isWeakScene(s, input));
  const checkedSet = new Set(cleanList(checked));
  const usedUnchecked = new Set<string>();
  let opened = false;
  return (full.length >= 2 && !all ? full : scenes).map((s) => {
    const act = s.activity.trim();
    const g = grounds.get(act);
    if (g) {
      const ok = s.questionNos.some((n) => g.nos.includes(n)) && !(g.open && (opened || !coreOf(s).length));
      if (ok && g.open) opened = true;
      return ok ? s : { ...s, activity: '' };
    }
    if (act && checkedSet.has(act) && !usedUnchecked.has(act) && coreOf(s).length) {
      usedUnchecked.add(act);
      return s;
    }
    return { ...s, activity: '' };
  });
}

/**
 * 254·접수38: 고른 장면이 분량에 맞는 수보다 적으면 보충 목록에서 뒤에 붙임.
 * 약한 장면(isWeak: 알맹이 없음·흐린 고침)은 장면이 하나만 남을 때(2개 미만)만 1개 보충해 지어낼 압박을 막음.
 * 응답에 있는 장면만 붙이므로 지어내지 않음
 */
export function widenScenes(picked: readonly Scene[], pool: readonly Scene[], limit: number, isWeak?: (s: Scene) => boolean): Scene[] {
  const out = [...picked];
  const has = (s: Scene): boolean => out.some((x) => x === s || (x.topic === s.topic && x.questionNos.join() === s.questionNos.join()));
  for (const s of pool) {
    if (out.length >= limit) break;
    if (isWeak && isWeak(s)) continue;
    if (!has(s)) out.push(s);
  }
  if (isWeak && out.length < Math.min(limit, 2)) {
    for (const s of pool) {
      if (out.length >= Math.min(limit, 2)) break;
      if (!has(s)) out.push(s);
    }
  }
  return out;
}

/** 254-C: 내용 있는 답인가. 충실도 검사(src/survey/fidelity.ts)와 같은 기준(빈 답, 없음류, 의미 없는 답, 문항 무관 답을 뺌) */
export function usefulAnswer(text: string, title: string): boolean {
  const a = text.trim();
  return !!a && !isNoneLike(a) && !isMeaningless(a) && !isOffTopic(a, title);
}

/**
 * 254: 글감 고르기가 쓸 장면이 없다고 해도, 내용이 있는 답이 하나라도 있으면 답마다 한 일 장면을 만들어 씀(응답 한두 개로도 초안이 나옴).
 * 답에 적힌 것만 한 일로 담고, 활동은 그 문항에 드러난 것만 붙임. 내용 있는 답이 하나도 없으면 빈 목록
 */
export function fallbackScenes(input: Pick<StagedInput, 'questions' | 'student' | 'competencyOrder'>, grounds: ReadonlyMap<string, ActivityGround>, limit = Infinity): Scene[] {
  const choice = new Set(input.questions.filter((q) => q.choice).map((q) => q.no));
  const title = (no: number): string => input.questions.find((q) => q.no === no)?.text ?? '';
  const filled = input.student.answers.filter((a) => usefulAnswer(a.text, title(a.no)));
  // 271a #1: 직접 쓴 답이 있으면 보기에서 고른 답은 장면으로 삼지 않음(반 전체가 같은 문구).
  // 280c: 고르기만 한 학생도 고른 칸으로 되메우지 않음(무엇을 했는지 빠진 분류 이름이 적극적인 행동으로 바뀌던 길)
  const picked = filled.filter((a) => !choice.has(a.no));
  // 276a #2: 답이 장면 수보다 많으면 이웃한 답끼리 한 장면에 모음(장면 수 제한으로 앞 답 몇 개만 남고 나머지 답을 잃던 것을 막음)
  const size = Math.max(1, Math.ceil(picked.length / Math.max(1, Math.min(limit, picked.length))));
  const groups: (typeof picked)[] = [];
  for (let i = 0; i < picked.length; i += size) groups.push(picked.slice(i, i + size));
  return groups.map((g) => {
    const nos = g.map((a) => a.no);
    return {
      // 276a #3: 문항 제목을 16자로 자른 이름(「세워 다섯 계로 분류하기」) 대신 문항 번호로 둠. 무엇을 했는지는 답(한 일)이 말함
      topic: `${nos.join(', ')}번 문항의 답`,
      steps: g.map((a) => ({ kind: '한 일' as const, what: a.text.trim() })),
      questionNos: nos,
      // 근거 없는 역량을 붙이지 않음(판단도 비워 한 일만으로 씀)
      competency: '',
      judgment: '',
      activity: [...grounds.entries()].find(([, gr]) => !gr.open && gr.nos.some((n) => nos.includes(n)))?.[0] ?? '',
    };
  });
}

/** 같은 작품이나 탐구를 다룬 장면끼리는 문항 차례(정하기 → 하기 → 고치기)로 놓음. 다른 장면의 자리는 그대로 */
export function inOrder(scenes: readonly Scene[]): Scene[] {
  const about = (s: Scene): string => `${s.topic} ${factsOf(s).join(' ')}`;
  const names = (s: Scene): string[] => [...about(s).matchAll(/‘([^’]{2,})’/g)].map((m) => flat(m[1]!));
  const same = (a: Scene, b: Scene): boolean => names(a).some((n) => names(b).includes(n)) || sameWords(about(a), about(b)) >= SAME_WORK_WORDS;
  const at = (s: Scene): number => Math.min(...s.questionNos);
  const out = [...scenes];
  for (let i = 0; i < out.length; i++) {
    const spots = out.flatMap((s, k) => (k >= i && same(out[i]!, s) ? [k] : []));
    const sorted = spots.map((k) => out[k]!).sort((a, b) => at(a) - at(b));
    spots.forEach((k, j) => { out[k] = sorted[j]!; });
  }
  return out;
}

/** 지적의 문장 번호가 인용과 어긋나면 인용이 든 문장으로 옮김(그대로 두면 멀쩡한 문장을 다른 문장으로 덮어씀) */
export function placed(x: VerifyIssue, sentences: readonly string[]): VerifyIssue {
  const q = flat(x.quote);
  if (!q || flat(sentences[x.no - 1] ?? '').includes(q)) return x;
  const at = sentences.findIndex((s) => flat(s).includes(q));
  if (at >= 0) return { ...x, no: at + 1 };
  // 인용을 조금 고쳐 옮겼으면 고친 문장과 가장 닮은 문장
  const like = sentences.map((s) => sameWords(s, x.fixed));
  const best = like.indexOf(Math.max(...like));
  return like[best]! >= (like[x.no - 1] ?? 0) + 3 ? { ...x, no: best + 1 } : x;
}

/** 글감에서 정한 짝과 다른 내용에 붙은 활동 이름. 짝이 뚜렷이 다를 때만 */
export function misplacedActivity(s: string, scenes: readonly Scene[], grounds: ReadonlyMap<string, ActivityGround>, checked: readonly string[] = []): string[] {
  const list = [...new Set([...grounds.keys(), ...cleanList(checked)])];
  return usedActivities(s, list).flatMap((a) => {
    const best = scenes.map((c) => ({ c, n: sameWords(`${c.topic} ${factsOf(c).join(' ')}`, s) })).sort((x, y) => y.n - x.n)[0];
    const g = grounds.get(a);
    if (!best || best.n < 3 || best.c.activity.trim() === a) return [];
    if (g && !g.open && best.c.questionNos.some((n) => g.nos.includes(n))) return [];
    return [`「${a}」${eunNeun(a)} 이 내용에 붙은 활동이 아님. 활동 이름만 빼고 나머지는 살릴 것`];
  });
}

// ───────── 268b #3: 하한 회복(안 쓴 글감 사실·교사 체크 활동만 한 번) ─────────

export interface RecoverInput {
  mode: WritingMode;
  subjectName: string;
  /** 학교급·학년(모르면 없음). 지시문의 기록 이름에 붙고, 쓰는 사람의 학교급도 이것을 따름 */
  school?: SchoolInfo;
  sentences: string[];
  unusedFacts: string[];
  unusedActivities: string[];
  missingBytes: number;
  minBytes: number;
  maxBytes: number;
}
export interface RecoverOutput {
  additions: { text: string; used: string }[];
}

const RECOVER_ACTION_VERBS =
  '(?:함|했|하였|하여|하고|하며|해\\s*봄|해\\s*냄|진행|수행|참여|마침|완수|마무리|정리|제출|작성|발표|공유|설명|이끔|맡음)';
const RECOVER_FILLER_TOKENS = new Set(['활동', '수업', '실습', '탐구', '과제', '프로젝트', '하기', '만들기', '쓰기', '읽기', '찾기', '그리기', '정리하기']);

/**
 * 268d #3: 회복 문장에서 교사 체크 활동 이름 뒤에 바로 학생 행동 서술어가 붙었는지 검사.
 * 「~을 다룬 활동에서」처럼 맥락으로만 쓴 경우는 허용하고, 「발표함」「토론을 진행함」 같은 새 행동 서술은 막음.
 */
export function recoverActivityActionFlags(text: string, checkedActivities: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of cleanList(checkedActivities)) {
    const words = raw.split(/\s+/).filter(Boolean);
    const tokens = new Set<string>([raw]);
    const last = words.at(-1);
    if (last && last.length >= 2 && !RECOVER_FILLER_TOKENS.has(last)) tokens.add(last);
    if (words[0] && words[0].length >= 2 && !RECOVER_FILLER_TOKENS.has(words[0]) && /^(?:보고서|발표|토론|토의|역할극|인터뷰|면담|포스터)$/.test(words[0])) {
      tokens.add(words[0]);
    }
    for (const tok of tokens) {
      const esc = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(?<![가-힣])${esc}(?:을|를|도|로|으로|에)?\\s*${RECOVER_ACTION_VERBS}`);
      if (re.test(text) && !seen.has(raw)) {
        seen.add(raw);
        out.push(`회복 문장에서 교사 체크 활동 「${raw}」 뒤에 학생 행동 서술어를 붙임. 「~을 다룬 활동에서」처럼 맥락으로만 쓸 것`);
      }
    }
  }
  return out;
}

/**
 * 현재 초안에 아직 쓰지 않은 글감 사실과 교사 체크 활동을 고름(사실 확인에서 응답에 없음·과장으로 뺀 말과 겹치는 사실은 제외).
 * 271a #3·#5: 장면 수 상한에 걸려 글감에 들지 못한 학생의 직접 답(answers)도 아직 안 쓴 사실로 봄
 */
export function unusedMaterialOf(
  sentences: readonly string[],
  scenes: readonly Scene[],
  checkedActivities: readonly string[],
  excludedTexts: readonly string[] = [],
  answers: readonly string[] = [],
): { unusedFacts: string[]; unusedActivities: string[] } {
  const curText = sentences.join(' ');
  const curStems = stems(curText);
  const excluded = excludedTexts.map((x) => x.trim()).filter(Boolean);
  const isExcluded = (fact: string): boolean => {
    const fFlat = flat(fact);
    const fStems = [...stems(fact)];
    return excluded.some((ex) => {
      const eFlat = flat(ex);
      if (eFlat.length >= 2 && fFlat.includes(eFlat)) return true;
      const eStems = stems(ex);
      if (!eStems.size || !fStems.length) return false;
      const shared = fStems.filter((w) => eStems.has(w)).length;
      return shared >= 2 && shared / Math.min(fStems.length, eStems.size) >= 0.4;
    });
  };
  const unusedFacts: string[] = [];
  const seenFact = new Set<string>();
  const pool = [...scenes.flatMap((sc) => sc.steps.map((st) => st.what)), ...answers];
  for (const raw of pool) {
    const w = raw.trim();
    if (!w || seenFact.has(w)) continue;
    if (isExcluded(w)) continue;
    const ws = [...stems(w)];
    if (!ws.length) continue;
    const overlap = ws.filter((x) => curStems.has(x)).length / ws.length;
    if (overlap < 0.5) {
      seenFact.add(w);
      unusedFacts.push(w);
    }
  }
  const checked = cleanList(checkedActivities);
  const used = usedActivities(curText, checked);
  const usedRank1 = RANK1.some((a) => used.includes(a));
  const usedRank2 = RANK2.some((a) => used.includes(a));
  const unusedActivities = checked.filter((a) => {
    if (used.includes(a)) return false;
    if (usedRank1 && (RANK1 as readonly string[]).includes(a)) return false;
    if (usedRank2 && (RANK2 as readonly string[]).includes(a)) return false;
    return true;
  });
  return { unusedFacts, unusedActivities };
}

export const recoverTask: TaskDef<RecoverInput, RecoverOutput> = {
  name: 'recover',
  retryOnCheck: 0,
  clean: (o) => ({ additions: o.additions.map((a) => ({ text: plainWords(a.text), used: a.used.trim() })) }),
  prefix: '',
  build: (input) => ({
    effort: 'medium',
    maxTokens: 3000,
    schema: obj({
      additions: { type: 'array', items: obj({ text: str, used: str }) },
    }),
    system: `# 작업: 하한 회복(안 쓴 사실·활동만 보태기)

이미 사실 확인까지 끝난 ${modeName(input.mode, input.subjectName, input.school)}이 분량 하한(${input.minBytes}바이트)보다 ${input.missingBytes}바이트 짧다.
아래 「아직 안 쓴 글감 사실」(학생이 직접 쓴 답 가운데 글에 아직 없는 것)만 골라, 새 문장(additions)으로 보탠다. 「아직 안 쓴 교사 체크 활동」은 그 사실이 어느 활동에서 한 일인지 밝힐 때만 맥락으로 붙인다.

- 기존 문장을 되풀이하거나 같은 뜻을 다시 말하지 않는다. 군말로 채우지 않는다.
- 제공된 안 쓴 사실·교사 체크 활동에 없는 내용, 감정, 태도, 결과, 수치, 학생 반응은 절대 지어내지 않는다. ${NO_PUFF}
- 교사 체크 활동은 「~을 다룬 활동에서」처럼 수업 맥락으로만 붙이고, 「발표함」「제출함」「토론함」처럼 학생이 그 활동으로 새 행동을 했다고 쓰지 않는다.
- 학생 답의 사실 없이 활동 이름만 잇는 문장(「~ 활동을 수업에서 다룸」, 「~ 활동에 참여함」)은 쓰지 않는다. 학생 답의 입말은 교사가 쓰는 말로 바꾼다.
- 이 학생의 배움, 생각, 행동을 보여 주지 않는 재료는 보태지 않는다. 활동을 했다는 사실뿐이라 활동 이름이 이미 말하는 것(지도 읽기 활동의 「지도를 봤음」), 활동과 상관없는 몸의 느낌(「다리가 아팠음」), 문항이 물은 활동과 관계없는 일(그 활동 안에서 일어났다고 답에 나오지 않는 수업 밖의 일이나 기분), 고른 칸 이름뿐인 것, 뜻이 없는 답(「그냥」)이 그렇다.
- 보탤 재료가 부족하면 억지로 하한을 채우지 말고 보탤 수 있는 만큼만 낸다(없으면 빈 배열).
- 한 글이 ${input.maxBytes}바이트를 넘지 않게 짧고 단정하게 쓴다.
- 모든 문장은 명사형 어미로 맺고, 「모습」 낱말과 「~모습을 보임/돋보임/드러남/나타남」 틀을 쓰지 않는다.
- ${NAME_QUOTES} 가운뎃점 같은 기호는 쓰지 않는다. ${BANNED_NOTE}
- used에는 실제로 쓴 안 쓴 사실 또는 활동 이름을 그대로 적는다.`,
    user: [
      `## 현재 글(${niceBytes(input.sentences.join(' '))}바이트 / 하한 ${input.minBytes}바이트 / 상한 ${input.maxBytes}바이트)\n${input.sentences.map((s, i) => `${i + 1}. ${s}`).join('\n')}`,
      `## 아직 안 쓴 글감 사실\n${input.unusedFacts.map((f) => `- ${f}`).join('\n') || '(없음)'}`,
      `## 아직 안 쓴 교사 체크 활동\n${input.unusedActivities.map((a) => `- ${a}`).join('\n') || '(없음)'}`,
    ].join('\n\n'),
  }),
  check: () => [],
};

/** 읽기 단계가 문장을 지운 이유가 「응답에 없는 말」 쪽인가(265g: 회복 제외 목록에 남길지) */
const UNGROUNDED_SNAG_RE = /근거\s?(?:없|가\s?없)|응답에\s?없|답에\s?없|지어|꾸며|사실과\s?다|과장/;

/** 271a #3: 회복으로 보탠 문장의 수정 이유(화면에 그대로 보이므로 교사가 읽을 말) */
export const RECOVER_REASON = '분량이 모자라 학생 답에서 아직 쓰지 않은 내용을 보탬';

/** 271a #3·#5: 학생이 직접 쓴 내용 있는 답(보기에서 고른 답은 뺌) */
export function ownAnswers(input: Pick<StagedInput, 'questions' | 'student'>, skip: ReadonlySet<number> = new Set()): string[] {
  const choice = new Set(input.questions.filter((q) => q.choice).map((q) => q.no));
  const title = (no: number): string => input.questions.find((q) => q.no === no)?.text ?? '';
  return input.student.answers.filter((a) => !choice.has(a.no) && !skip.has(a.no) && usefulAnswer(a.text, title(a.no))).map((a) => a.text.trim());
}

/** 「~함. 이를 통해 ~」는 부르지 않고 한 문장으로 이음(120자 안일 때만) */
export function joinLeaning(sentences: readonly string[]): string[] {
  const out: string[] = [];
  for (const s of sentences) {
    const prev = out.at(-1);
    const m = /^(?:이를 (?:통해|바탕으로|토대로)|이 과정에서|그 결과),?\s+(.+)$/.exec(s);
    const one = prev && m && /함\.$/.test(prev) ? `${prev.replace(/함\.$/, '하여')} ${m[1]}` : '';
    if (one && [...one].length <= LONG_SENTENCE_CHARS) out[out.length - 1] = one;
    else out.push(s);
  }
  return out;
}

/** 고친 문장이 앞 문장에 있던 교사의 판단을 잃음. loose(지적받은 구절)와 겹치는 판단은 고쳐도 됨 */
export function dropsJudgment(before: string, after: string, judgments: readonly string[], loose = ''): boolean {
  return judgments.some((j) => judgmentKept(before, j) && !judgmentKept(after, j) && !(loose && (judgmentKept(loose, j) || flat(j).includes(flat(loose)))));
}

/** 새 문장을 받아도 되는가: 꼭 고칠 것이 늘지 않고, 판단을 잃지 않고, 너무 길어지지 않음(280: 새 낱말이 늘었는지는 보지 않음. 지어내기는 사실 확인이 뜻으로 봄) */
function acceptable(before: string, after: string, input: StagedInput, judgments: readonly string[] = [], loose = ''): boolean {
  if (!after.trim() || hardHits(after, input).length > hardHits(before, input).length) return false;
  if (dropsJudgment(before, after, judgments, loose)) return false;
  // 합치다가 너무 길어진 것
  const longest = (t: string): number => Math.max(...splitSentences(t).map((x) => [...x.trim()].length));
  return longest(after) <= LONG_SENTENCE_CHARS || longest(before) > LONG_SENTENCE_CHARS;
}

/** 고치는 동안의 문장 하나와, 아직 풀지 못한 지적 */
interface Line {
  text: string;
  issues: VerifyIssue[];
  /** ③이 걸린다고 했으나 고친 문장을 받지 못한 이유 */
  stuck?: string;
  /** 코드가 한 덩이로 묶은 두 문장(끝내 못 고치면 나뉜 뒤 코드가 다시 짚음) */
  leaning?: boolean;
}
const ownRule = (quote: string, reason: string): VerifyIssue => ({ no: 0, kind: 'rule', quote, reason, clause: '선생님 기준', fixed: '' });

/**
 * ①~④를 차례로. ①·②가 실패하면 그대로 던지고, ③·④가 실패하면(canRescue) 그때까지의 글을 냄.
 * 보통 네 번 부름. ④까지 하고도 고치지 못한 자리가 있을 때만 그 자리만 추려 한 번 더 부르고, 그래도 남으면 선생님이 봄.
 */
export async function runStaged(run: StageRunner, given: StagedInput, canRescue: (err: unknown) => boolean = () => false): Promise<StagedResult> {
  const checked = cleanList(given.classActivities);
  const grounds = groundsOf(given);
  // 268b #1: 교사가 체크한 활동은 답에 안 드러나도 글감 「## 활동 목록」에 넣음(학생 반응은 지어내지 않음)
  const input: StagedInput = { ...given, classActivities: checked };
  let got = await run(materialTask, input, 'light');
  const tier = materialTier(input);
  // 280c: 글감 고르기가 장면마다 쓸 만한지(substance) 판정함. 「없음」 장면이 모두면 한 번 더 판정을 받고, 그래도 모두 「없음」이면
  // 답으로 되메우지 않고 빈 초안으로 보내며 어느 문항을 왜 쓰지 못했는지 선생님에게 알림
  if (got.status === 'ok' && got.scenes.length && got.scenes.every(isEmptyScene)) {
    const note = `앞 판단에서 장면 ${got.scenes.length}개가 모두 「없음」(세특에 쓸 배움, 생각, 행동이 없음)으로 표시되었습니다. 학생 답을 처음부터 한 번 더 읽고, 짧더라도 무엇을 어떻게 했는지나 무엇을 알게 되었는지가 담긴 답이 있으면 그 장면은 있음이나 빈약으로 표시합니다. 정말 없으면 그대로 없음으로 둡니다.`;
    const again = await run(materialTask, { ...input, instructions: [...cleanList(input.instructions), note] }, 'light')
      .catch((err: unknown) => { if (!canRescue(err)) throw err; return undefined; });
    const emptyNow = (m: MaterialOutput): boolean => m.status !== 'ok' || !m.scenes.length || m.scenes.every(isEmptyScene);
    if (!again || emptyNow(again)) {
      const nos = (sc: Scene): string => sc.questionNos.length ? `${sc.questionNos.join(', ')}번 문항` : '문항 미상';
      const why = got.scenes.map((sc) => `${nos(sc)}(${sc.substanceReason?.trim() || '쓸 배움이나 행동이 없음'})`).slice(0, 6).join(' / ');
      return {
        enough: false,
        insufficientReason: `${EMPTY_DRAFT_NOTE} 글감 고르기에서 학생 답을 세특에 쓸 배움이나 행동이 없다고 보았고, 한 번 더 살폈지만 같았습니다. 문항별 이유: ${why}`,
        competencies: got.competencies, picked: [], judged: [], first: '', sentences: [], changes: [], open: [],
        materialTier: tier, materialTierLabel: MATERIAL_TIER_LABEL[tier], checkedActivities: checked.length,
      };
    }
    got = again;
  }
  const none = { competencies: got.competencies, picked: [], judged: [], first: '', sentences: [], changes: [], open: [] };
  // 254: 쓸 장면이 없다고 해도 내용 있는 답이 있으면 답마다 한 일 장면으로 씀. 내용 있는 답이 하나도 없을 때만 근거 부족
  // 254-C: ok인데 장면이 비어도 같음(280c: 이때도 직접 쓴 답만, AI가 장면을 내지 못한 경우에만)
  // 280: 고른 보기 칸도 학생 답의 근거이므로 보기 문구를 옮긴 글감 줄을 낱말로 빼지 않음(271a #1의 dropChosenEchoes 호출을 거둠)
  const judgedScenes = got.status === 'ok' ? got.scenes : [];
  const echoFree = judgedScenes.filter((sc) => !isEmptyScene(sc));
  // 280c: 「없음」으로 빠진 문항(남은 장면에 들지 않은 것)은 하한 회복 재료에서도 뺌
  const keptNos = new Set(echoFree.flatMap((sc) => sc.questionNos));
  const emptyNos = new Set(judgedScenes.filter(isEmptyScene).flatMap((sc) => sc.questionNos).filter((n) => !keptNos.has(n)));
  const empty = got.status !== 'ok' || !echoFree.length;
  const backup = empty ? fallbackScenes(input, grounds, sceneLimit(input.targetBytes)) : [];
  if (empty && !backup.length) return { enough: false, insufficientReason: got.insufficientReason || '쓸 장면이 없음', ...none };
  const mat: MaterialOutput = empty ? { ...got, status: 'ok', scenes: backup } : { ...got, scenes: echoFree };
  // 역량 순서가 글을 정함: 순위대로, 한 역량에 한 장면, 분량에 맞는 수만. 모자라면 걸러 낸 장면을 뒤에 붙임(254)
  const limit = sceneLimit(input.targetBytes);
  const scenes = widenScenes(
    rankScenes(inOrder(usable(mat.scenes, grounds, input, false, checked)), input.competencyOrder, limit),
    inOrder(usable(mat.scenes, grounds, input, true, checked)),
    limit,
    (s) => isWeakScene(s, input),
  );
  // 268a·268b: 하한은 나이스 한도로 묶은 sizeRange 기준(쓰기 하한·분량 보호·하한 회복이 같은 숫자를 씀)
  const { min: minBytes } = sizeRange(input.targetBytes, input.maxBytes);
  const wrote = await run(writeTask, { base: input, scenes }, 'write');
  const split = (texts: string[]): string[] => joinLeaning(texts.map(tidy).flatMap(splitSentences).map((s) => s.trim()).filter(Boolean));
  // 글에 들어간 판단(②가 옮긴 구절이 문장에 있으면 그것, 아니면 글감의 판단)
  const judgmentOf = (i: number): string => {
    const own = wrote.parts.filter((p) => p.scene === i + 1).map((p) => tidy(p.judgment)).find((j) => j && wrote.parts.some((p) => judgmentKept(tidy(p.text), j)));
    return own ?? tidy(scenes[i]!.judgment);
  };
  const judgments = scenes.map((_, i) => judgmentOf(i)).filter(Boolean);
  let lines: Line[] = split(textsOf(wrote)).map((text) => ({ text, issues: [] }));
  const texts = (): string[] => lines.map((l) => l.text);
  const first = bodyOf(texts());
  const changes: StagedChange[] = [];
  const blocked: StagedBlocked[] = [];
  let recovery: StagedRecovery | undefined;
  const removedByVerify: string[] = [];
  /** 280b: 다시 써도 글이 비었을 때 선생님에게 보일 과정 안내 */
  let emptyWhy = '';
  const softFlags = (s: string): string[] => [...sentenceFlags(s, input), ...misplacedActivity(s, scenes, grounds, checked)];
  const flagsOf = (s: string): string[] => [...hardHits(s, input), ...softFlags(s)];
  /** 264e #1·268b #2·276b #3: 사실 확인 힌트에 종류를 붙여 지어내기 제거는 not_in_response로, 설문 말투 힌트는 rule로 구분 */
  const verifyHintOf = (m: string): string => {
    if (m.includes('설문에 답한 말투임')) return `${m} (rule)`;
    if (/^학생 답에 없는 정도 /.test(m)) return `${m} (exaggerated)`;
    if (/^(?:응답에 없는 감정어 |설문 말투 |학생 답에 없는 숫자 |교사가 고르지 않은 활동 이름 )/.test(m) || m.includes('이 내용에 붙은 활동이 아님')) {
      return `${m} (not_in_response)`;
    }
    return m;
  };
  const done = (rescued?: unknown): StagedResult => (rescued === undefined && !texts().length ? {
    // 273a #3: 쓸 문장이 하나도 남지 않으면 오류가 아니라 「답이 모자람」으로 돌려 선생님이 보충하게 함(응답에 없는 말로 채우지 않음)
    ...none, enough: false, insufficientReason: emptyWhy || EMPTY_DRAFT_NOTE, changes,
    materialTier: tier, materialTierLabel: MATERIAL_TIER_LABEL[tier], checkedActivities: checked.length,
    ...(blocked.length ? { blocked } : {}),
    ...(recovery ? { recovery } : {}),
  } : {
    enough: true, insufficientReason: '', competencies: mat.competencies,
    picked: [...new Set(scenes.map((s) => compName(s.competency)).filter(Boolean))],
    judged: scenes.map((s, i) => ({ competency: compName(s.competency), judgment: judgmentOf(i), questionNos: s.questionNos, kept: judgmentKept(texts().join(' '), judgmentOf(i)) })),
    first, sentences: texts(), changes,
    materialTier: tier,
    materialTierLabel: MATERIAL_TIER_LABEL[tier],
    checkedActivities: checked.length,
    ...(blocked.length ? { blocked } : {}),
    ...(recovery ? { recovery } : {}),
    open: rescued === undefined || lines.some((l) => l.issues.length) ? [
      ...lines.flatMap((l, i) => [...l.issues, ...(rescued === undefined ? softFlags(l.text).map((m) => ownRule(l.text, m)) : [])].map((x) => ({ ...x, no: i + 1 }))),
      ...(rescued === undefined ? repeatedActivityProblems(texts().join(' '), input, scenes).map((m) => ownRule(texts().join(' '), m)) : []),
      ...(rescued === undefined ? thinWarnings() : []),
    ] : [],
    ...(rescued === undefined ? {} : { rescued }),
  });
  const repeatWholeFlags = (): string[] => repeatedActivityProblems(texts().join(' '), input, scenes);
  /** 280c: 「빈약」 장면으로 쓴 문장이 남았으면 선생님 보충 경고(그 장면에서 나온 문장이 그대로 남았으면 그 문장, 아니면 글 전체를 가리킴) */
  const thinWarnings = (): VerifyIssue[] => scenes.flatMap((sc, i) => {
    if (sc.substance !== '빈약' || !wrote.parts.some((p) => p.scene === i + 1)) return [];
    const own = wrote.parts.filter((p) => p.scene === i + 1).flatMap((p) => split([p.text]));
    const at = lines.findIndex((l) => own.includes(l.text));
    const quote = at >= 0 ? lines[at]!.text : texts().join(' ');
    const nos = sc.questionNos.length ? `${sc.questionNos.join(', ')}번 문항 ` : '';
    return [{ ...ownRule(quote, `내용 빈약: ${nos}답에 배움이나 행동이 드러나지 않아 선생님 보충을 권함${sc.substanceReason?.trim() ? `(${sc.substanceReason.trim()})` : ''}`), no: at >= 0 ? at + 1 : 0 }];
  });
  const verify = (sentences: string[], hints: string[], again = false): Promise<VerifyOutput> => run(verifyTask, {
    mode: input.mode, subjectName: input.subjectName, ...(input.school ? { school: input.school } : {}), questions: input.questions, student: input.student, classActivities: input.classActivities, sentences, hints, order: scenes.map((_, i) => judgmentOf(i)).filter(Boolean), ...(again ? { again } : {}),
  }, 'light');
  /** 고친 뒤 글 전체 바이트(나이스 한도 검사에 씀) */
  const nextTotalAfter = (curTotal: number, before: string, after: string, isDrop: boolean): number => {
    const bBytes = niceBytes(before);
    const aBytes = niceBytes(after);
    return Math.max(0, curTotal - (bBytes - aBytes) - (isDrop && curTotal > bBytes ? 1 : 0));
  };
  /** 지적마다 고친 문장을 받음. 받지 못한 지적은 문장에 남김 */
  const apply = (l: Line, found: VerifyIssue[], curTotal: number): { line: Line; total: number } => {
    if (!found.length) return { line: l, total: curTotal };
    const inText = (x: VerifyIssue): boolean => !!x.quote.trim() && flat(l.text).includes(flat(x.quote));
    const xs = found.map((x) => (inText(x) ? x : { ...x, quote: l.text }));
    // 판단을 고쳐도 되는 자리는 지적이 실제로 짚은 구절뿐. 인용이 문장에 없어 문장 전체로 넓힌 것은 넘기지 않음(판단을 뺀 고침이 통과하지 않게)
    const loose = found.filter(inText).map((x) => x.quote).join(' ');
    // 한 문장에 여럿이면 고친 문장이 하나로 모일 때만 씀
    const fixes = [...new Set(xs.map((x) => tidy(x.fixed)).filter(Boolean))];
    const fixed = fixes.length === 1 ? fixes[0]! : '';
    // 280d: 분량 보호(하한 밑으로 줄면 고침을 버리던 것)를 거둠. 어색함·문법·규칙 고침은 분량과 관계없이 받고, 모자라면 회복이 한 번 채움
    const factIssues = xs.filter((x) => x.kind === 'not_in_response' || x.kind === 'exaggerated');
    // 265g(271a 검토 #2): 사실 확인이 응답에 없음·과장이라 짚은 구절은 고침을 못 받아도 회복 재료에서 뺌
    for (const fi of factIssues) if (fi.quote.trim() && fi.quote.trim() !== l.text.trim()) removedByVerify.push(fi.quote.trim());
    // 280: 사실 확인이 문장 전체를 인용해 근거가 없다고 본(not_in_response만, 고친 문장 없음) 문장은 뜻으로 판단한 것이므로 뺌(분량 보호보다 먼저).
    // 일부 구절만 짚고 고친 문장을 못 낸 지적은 예전처럼 선생님이 보게 남김
    const wholeQuote = (x: VerifyIssue): boolean => inText(x) && flat(x.quote).replace(/[.。]$/, '') === flat(l.text).replace(/[.。]$/, '');
    if (!fixes.length && xs.every((x) => x.kind === 'not_in_response') && found.some(wholeQuote)) {
      removedByVerify.push(l.text);
      changes.push({ stage: 'verify', kind: 'ungrounded', before: l.text, after: '', reason: xs.map((x) => x.reason.trim()).join(' ') });
      return { line: { text: '', issues: [] }, total: nextTotalAfter(curTotal, l.text, '', true) };
    }
    // 280b: 고친 문장을 받으면 나이스 한도를 넘는 경우(이미 넘은 글은 더 늘지 않을 때만 받음)는 원문을 두고 선생님이 보게 남김
    const overLimit = !!fixed && input.maxBytes > 0 && nextTotalAfter(curTotal, l.text, fixed, false) > Math.max(input.maxBytes, curTotal);
    if (overLimit) {
      blocked.push({ stage: 'verify', reason: `고친 문장을 받으면 한도(${input.maxBytes}바이트)를 넘어 원문 유지`, before: l.text, after: fixed, beforeBytes: niceBytes(l.text), afterBytes: niceBytes(fixed) });
    }
    if (!fixed || fixed === l.text || overLimit || !acceptable(l.text, fixed, input, judgments, loose)) return { line: { ...l, issues: [...l.issues, ...xs] }, total: curTotal };
    if (factIssues.length && niceBytes(fixed) < niceBytes(l.text)) {
      // 268d #1: 사실 확인이 뺀 문장·인용은 「안 쓴 사실」로 되살리지 않도록 제외 목록에 기록
      removedByVerify.push(l.text);
    }
    changes.push({ stage: 'verify', kind: factIssues.length ? (factIssues.some((x) => x.kind === 'not_in_response') ? 'ungrounded' : 'exaggerated') : 'rule', before: l.text, after: fixed, reason: xs.map((x) => x.reason.trim()).join(' ') });
    return { line: { text: fixed, issues: [] }, total: nextTotalAfter(curTotal, l.text, fixed, false) };
  };
  try {
    const charLimit = effectiveSentenceCharLimit(input, scenes.length);
    const read = await run(
      readTask,
      {
        mode: input.mode,
        subjectName: input.subjectName,
        ...(input.school ? { school: input.school } : {}),
        sentences: texts(),
        hints: [...readHints(texts(), input, charLimit), ...judgmentMeansProblems(texts(), judgments), ...repeatWholeFlags()],
        instructions: input.instructions,
        judgments,
        charLimit,
      },
      'light',
    ).catch((err: unknown) => {
      // 접수38 검토 반영: 읽기 단계만 실패(형식 오류·한도 등)해도 사실 확인(verify)을 건너뛰지 않도록 모든 문장을 keep으로 두고 넘김
      if (!canRescue(err)) throw err;
      blocked.push({ stage: 'read', reason: '읽기 단계 실패로 문장을 그대로 두고 사실 확인으로 넘김', before: '', after: '', beforeBytes: 0, afterBytes: 0 });
      return null;
    });
    const seen = texts();
    let readTotal = niceBytes(seen.join(' '));
    /** 280c: 「빈약」 장면을 쓴 문장(쓰기 결과에서 장면 번호로 찾음) */
    const thinTexts = new Set(wrote.parts.filter((p) => scenes[p.scene - 1]?.substance === '빈약').flatMap((p) => split([p.text])));
    if (read) lines = read.parts.flatMap((r): Line[] => {
      const own = r.nos.map((n) => seen[n - 1]!);
      const keep = own.map((text) => ({ text, issues: [] }));
      const s = own.join(' ');
      if (r.verdict === 'keep') return keep;
      // 280c: 이 학생의 배움·행동을 보여 주지 않는 문장(hollow)은 분량 보호보다 먼저 뺌(판단이 든 문장 보호는 그대로). 회복이 되살리지 않게 제외 목록에 남김
      if (r.verdict === 'hollow') {
        const rest = seen.filter((_, k) => !r.nos.includes(k + 1)).join(' ');
        if (r.nos.length === seen.length || judgments.some((j) => judgmentKept(s, j) && !judgmentKept(rest, j))) return keep;
        // 「빈약」 장면에서 나온 문장은 빼지 않고 선생님 보충 경고로 둠(280c 경계 결정: 활동에 관한 짧은 감정은 쓰되 경고)
        if (own.every((t) => thinTexts.has(t))) {
          blocked.push({ stage: 'read', reason: '빈약 장면의 문장이라 빼지 않고 선생님 보충 경고로 둠', before: s, after: '', beforeBytes: niceBytes(s), afterBytes: 0 });
          return keep;
        }
        readTotal = nextTotalAfter(readTotal, s, '', true);
        removedByVerify.push(s);
        changes.push({ stage: 'read', kind: 'hollow', before: s, after: '', reason: r.snag.trim() || '이 학생의 배움이나 행동을 보여 주지 않음' });
        return [];
      }
      if (r.verdict === 'drop') {
        // 판단이 든 문장은 같은 판단이 다른 문장에 남을 때만 뺌
        const rest = seen.filter((_, k) => !r.nos.includes(k + 1)).join(' ');
        if (r.nos.length === seen.length || judgments.some((j) => judgmentKept(s, j) && !judgmentKept(rest, j))) return keep;
        // 280d: 분량 보호를 거둠. 되풀이·근거 없음·어색함으로 빼는 문장은 분량과 관계없이 받고, 모자라면 회복이 학생 답으로 한 번 채움
        readTotal = nextTotalAfter(readTotal, s, '', true);
        // 265g(271a 검토 #2): 지어낸 말이 있거나 근거 없는 말이라며 지운 문장은 회복이 다시 올리지 않게 제외 목록에 남김
        if (UNGROUNDED_SNAG_RE.test(r.snag)) removedByVerify.push(s);
        changes.push({ stage: 'read', kind: 'drop', before: s, after: '', reason: r.snag.trim() });
        return [];
      }
      const neat = split([r.rewrite]);
      const joined = neat.join(' ');
      // 280b(과학 10113): 문체 고침이 글을 나이스 한도 위로 늘리면 받지 않음(이미 넘은 글은 더 늘지 않을 때만 받음)
      if (input.maxBytes > 0 && nextTotalAfter(readTotal, s, joined, false) > Math.max(input.maxBytes, readTotal)) {
        blocked.push({ stage: 'read', reason: `문체 고침으로 한도(${input.maxBytes}바이트)를 넘어 원문 유지`, before: s, after: joined, beforeBytes: niceBytes(s), afterBytes: niceBytes(joined) });
        return keep;
      }
      // 합치려다 못 한 것은 한 덩이로 두었다가 ④ 뒤에 함께 고침(280: 새 낱말 거절은 없앰. 고친 글은 ④ 사실 확인이 뜻으로 봄)
      if (!acceptable(s, joined, input, judgments)) return [{ text: s, issues: [], stuck: r.snag.trim() }];
      readTotal = nextTotalAfter(readTotal, s, joined, false);
      changes.push({ stage: 'read', kind: 'rewrite', before: s, after: joined, reason: r.snag.trim() });
      return neat.map((text) => ({ text, issues: [] }));
    });
    // 문장을 모두 빼라고 했으면 따르지 않음(280c: hollow도 같음. 읽기는 학생 답을 보지 않으므로 글 전체를 비우는 판단은 글감 고르기와 사실 확인이 함)
    if (!lines.length) {
      lines = seen.map((text) => ({ text, issues: [] }));
      changes.length = 0;
    }
    // 말이 걸리는 자리는 여기까지만 고침(남아도 더 부르지 않음)
    const seenLast = texts();
    const ver = await verify(seenLast, [...lines.flatMap((l, i) => [...flagsOf(l.text), ...wordProblems(l.text)].map((m) => `${i + 1}번 문장: ${verifyHintOf(m)}`)), ...repeatWholeFlags()]);
    const found = ver.issues.map((x) => placed(x, seenLast));
    let verTotal = niceBytes(seenLast.join(' '));
    lines = lines.map((l, i) => {
      const next = apply(l, found.filter((x) => x.no === i + 1), verTotal);
      verTotal = next.total;
      return next.line;
    }).filter((l) => l.text);

    const why = (l: Line): string[] => [...l.issues.map((x) => x.reason.trim()), ...flagsOf(l.text), ...(l.stuck ? [l.stuck] : []), ...(l.leaning ? ['두 문장이 서로 기대어 따로 읽히지 않음. 한 문장으로 합칠 것'] : [])];
    // 앞 문장에 기대는 문장과, 했다는 말뿐이면서 앞 문장과 같은 일을 다룬 문장은 앞 문장과 한 덩이로 고침
    lines = lines.reduce<Line[]>((out, l) => {
      const prev = out.at(-1);
      if (prev && (DANGLING_RE.test(l.text) || ((hollow(l.text) || hollow(prev.text)) && sameWords(prev.text, l.text) >= 2))) {
        out[out.length - 1] = { text: `${prev.text} ${l.text}`, issues: [...prev.issues, ...l.issues], stuck: [prev.stuck, l.stuck].filter(Boolean).join(' '), leaning: true };
      } else out.push(l);
      return out;
    }, []);
    const left = lines.map((l, i) => ({ l, i, why: why(l) })).filter((x) => x.why.length);
    if (left.length) {
      const again = await verify(left.map((x) => x.l.text), left.flatMap((x, k) => x.why.map((m) => `${k + 1}번 문장: ${verifyHintOf(m)}`)), true)
        .catch((err: unknown) => { if (!canRescue(err)) throw err; return { issues: [] }; });
      const late = again.issues.map((x) => placed(x, left.map((y) => y.l.text)));
      let lateTotal = niceBytes(lines.map((l) => l.text).join(' '));
      left.forEach(({ l, i }, k) => {
        const xs = late.filter((x) => x.no === k + 1);
        const applied = apply({ ...l, issues: [] }, xs, lateTotal);
        lateTotal = applied.total;
        const next = applied.line;
        lines[i] = next.text === l.text ? { ...l, issues: l.issues.length ? l.issues : xs.length ? xs : l.stuck ? [ownRule(l.text, l.stuck)] : [] } : next;
      });
      lines = lines.filter((l) => l.text);
    }
    lines = lines.flatMap((l) => splitSentences(l.text).map((text, k) => ({ text, issues: k ? [] : l.issues })));
    // 280b 소유자 결정: 사실 확인이 모든 문장을 근거 없다고 빼서 글이 비면 한 번 다시 씀. 다시 써도 비면 그 과정을 선생님에게 알림
    const ungrounded = (): StagedChange[] => changes.filter((c) => c.stage === 'verify' && c.kind === 'ungrounded' && !c.after);
    if (!lines.length && ungrounded().length) {
      const firstGone = ungrounded();
      const note = `앞에 쓴 문장 ${firstGone.length}개가 모두 학생 답에 근거가 없다고 보여 빠졌습니다(${[...new Set(firstGone.map((c) => c.reason.trim()).filter(Boolean))].slice(0, 3).join(' / ')}). 글감 가운데 학생 답에 실제로 있는 일과 생각만으로 다시 쓰고, 답에 없는 일은 쓰지 않습니다. 쓸 것이 적으면 짧게 씁니다.`;
      const rewrote = await run(writeTask, { base: { ...input, instructions: [...cleanList(input.instructions), note] }, scenes }, 'write')
        .catch((err: unknown) => { if (!canRescue(err)) throw err; return { parts: [] } as WriteOutput; });
      lines = split(textsOf(rewrote)).map((text) => ({ text, issues: [] }));
      if (lines.length) {
        const seenRe = texts();
        const ver2 = await verify(seenRe, seenRe.flatMap((t, i) => [...flagsOf(t), ...wordProblems(t)].map((m) => `${i + 1}번 문장: ${verifyHintOf(m)}`)))
          .catch((err: unknown) => {
            // 접수38 검토 반영: 다시 쓴 문장의 사실 확인(ver2) 실패 시 확인 없이 통과시키지 않고 거절(회복 문장 쪽과 같은 기준)
            if (!canRescue(err)) throw err;
            return { issues: seenRe.map((t, i) => ({ no: i + 1, kind: 'not_in_response' as const, quote: t, reason: '다시 쓴 문장 사실 확인 실패', clause: '', fixed: '' })) };
          });
        const found2 = ver2.issues.map((x) => placed(x, seenRe));
        let reTotal = niceBytes(seenRe.join(' '));
        lines = lines.map((l, i) => {
          const next = apply(l, found2.filter((x) => x.no === i + 1), reTotal);
          reTotal = next.total;
          return next.line;
        }).filter((l) => l.text);
      }
      if (!lines.length) {
        const all = ungrounded();
        emptyWhy = `${EMPTY_DRAFT_NOTE} 사실 확인에서 문장 ${all.length}개가 학생 답에 근거가 없다고 보여 빠졌고, 한 번 다시 썼지만 학생 답에서 세특에 쓸 글감을 찾지 못했습니다. 빠진 이유: ${[...new Set(all.map((c) => c.reason.trim()).filter(Boolean))].slice(0, 4).join(' / ')}`;
      }
    }
    // 280: 보기 되풀이·활동 이름만 적은 문장을 낱말로 지우던 반복(271a #1·#2, 273a #3)을 거둠. 근거 없는 문장은 ④ 사실 확인이 뜻으로 보고 뺌
    const gone = repeated(texts(), judgments);
    for (const i of gone) changes.push({ stage: 'tidy', kind: 'repeat', before: lines[i]!.text, after: '', reason: '거의 같은 문장이 이 글에 이미 있음' });
    lines = lines.filter((_, i) => !gone.includes(i));
    // 268b #3·268d #1~#5·271a #3~#5: 하한 밑이면(매우 짧음 제외) 사실 확인 축소뿐 아니라 문체·규칙 고침, 되풀이 삭제,
    // 처음부터 모자란 글까지 한 번 회복함. 재료는 아직 안 쓴 글감 사실과 글감에 들지 못한 학생의 직접 답이고,
    // 뺀 사실은 제외함. 쓸 답이 없으면 활동 이름만 잇는 문장을 붙이지 않고 짧게 둠. 보탠 문장은 반드시 사실 확인(verify)을 거침.
    const curBytes = niceBytes(texts().join(' '));
    // 280b: 매우 짧은 답도 글감에 들지 못한 직접 답이 남았으면 회복함(보탠 문장은 사실 확인을 거침. 과학 10116 문항 4 유형)
    if (minBytes > 0 && curBytes < minBytes) {
      const { unusedFacts, unusedActivities } = unusedMaterialOf(texts(), scenes, checked, removedByVerify, ownAnswers(input, emptyNos));
      if (!unusedFacts.length) {
        recovery = { attempted: false, addedCount: 0, addedBytes: 0, droppedCount: 0, skippedReason: '안 쓴 학생 답 없음' };
      } else {
        const rec = await run(recoverTask, {
          mode: input.mode,
          subjectName: input.subjectName,
          ...(input.school ? { school: input.school } : {}),
          sentences: texts(),
          unusedFacts,
          unusedActivities,
          missingBytes: minBytes - curBytes,
          minBytes,
          maxBytes: input.maxBytes,
        }, 'write').catch((err: unknown) => { if (!canRescue(err)) throw err; return { additions: [] }; });
        let droppedCount = 0;
        const candidates: { text: string; used: string }[] = [];
        // 280: 코드가 미리 버리는 것은 기재요령(hardHits)·설문 말투·고르지 않은 활동 이름·활동 이름 뒤 행동 서술뿐.
        // 감정어·정도·숫자·학생 답 낱말 유무는 사실 확인에 힌트로 넘겨 뜻으로 판단함
        const badRecoverOf = (text: string): boolean =>
          hardHits(text, input).length > 0 ||
          surveyWordingFlags(text).length > 0 ||
          inventedActivityFlags(text, input).length > 0 ||
          recoverActivityActionFlags(text, checked).length > 0;
        for (const add of rec.additions) {
          const text = tidy(add.text);
          if (!text) continue;
          // 268d #3: 체크 활동 이름 뒤에 바로 학생 행동 서술어를 붙인 문장은 버림
          const dup = [...texts(), ...candidates.map((c) => c.text)].some((t) => {
            const ws = [...stems(text)];
            return ws.length > 0 && ws.filter((x) => stems(t).has(x)).length / ws.length >= 0.7;
          });
          if (badRecoverOf(text) || dup) {
            droppedCount++;
            continue;
          }
          candidates.push({ text, used: add.used });
        }
        // 268d #2·276b #3·280: 후보 문장도 사실 확인(verify)을 거치고, not_in_response·exaggerated가 나오면
        // fixed가 badRecover 통과 · 지적 인용 제거 · 고친 문장 하나를 맞출 때만 받고 아니면 버림
        const rejectedIdx = new Set<number>();
        if (candidates.length) {
          const candTexts = candidates.map((c) => c.text);
          const candHints = candTexts.flatMap((t, i) => [...flagsOf(t), ...wordProblems(t)].map((m) => `${i + 1}번 문장: ${verifyHintOf(m)}`));
          const recVer = await verify(candTexts, candHints)
            .catch((err: unknown) => {
              if (!canRescue(err)) throw err;
              return { issues: candTexts.map((_, i) => ({ no: i + 1, kind: 'not_in_response' as const, quote: '', reason: '회복 문장 사실 확인 실패', clause: '', fixed: '' })) };
            });
          const byCand = new Map<number, VerifyIssue[]>();
          for (const iss of recVer.issues.map((x) => placed(x, candTexts))) {
            if (iss.kind === 'not_in_response' || iss.kind === 'exaggerated') {
              byCand.set(iss.no - 1, [...(byCand.get(iss.no - 1) ?? []), iss]);
            }
          }
          for (const [idx, issues] of byCand) {
            const cand = candidates[idx];
            if (!cand) continue;
            const fixed = recoverFixedAllowed(cand.text, issues, badRecoverOf);
            if (fixed) cand.text = fixed;
            else rejectedIdx.add(idx);
          }
        }
        let running = curBytes;
        let addedCount = 0;
        let addedBytes = 0;
        candidates.forEach((cand, idx) => {
          if (rejectedIdx.has(idx)) {
            droppedCount++;
            return;
          }
          const delta = 1 + niceBytes(cand.text);
          if (running + delta > input.maxBytes || running >= minBytes) {
            droppedCount++;
            return;
          }
          lines.push({ text: cand.text, issues: [] });
          changes.push({ stage: 'recover', kind: 'add', before: '', after: cand.text, reason: RECOVER_REASON });
          running += delta;
          addedCount++;
          addedBytes += delta;
        });
        recovery = { attempted: true, addedCount, addedBytes, droppedCount };
      }
    }
    // 280b: 마지막 안전망. 어떤 단계를 거쳐도 나이스 한도를 넘으면 뒤 문장부터 뺌(다른 문장에 남지 않는 판단이 든 문장은 되도록 남김)
    if (input.maxBytes > 0) {
      const total = (): number => niceBytes(texts().join(' '));
      while (lines.length > 1 && total() > input.maxBytes) {
        const all = texts();
        const onlyHere = (i: number): boolean => judgments.some((j) => judgmentKept(all[i]!, j) && !judgmentKept(all.filter((_, k) => k !== i).join(' '), j));
        let at = all.length - 1;
        while (at > 0 && onlyHere(at)) at--;
        if (onlyHere(at)) at = all.length - 1;
        changes.push({ stage: 'tidy', kind: 'cap', before: all[at]!, after: '', reason: `한도(${input.maxBytes}바이트)를 넘어 뒤 문장을 뺌` });
        lines = lines.filter((_, k) => k !== at);
      }
    }
  } catch (err) {
    if (!canRescue(err)) throw err;
    return done(err);
  }
  return done();
}
