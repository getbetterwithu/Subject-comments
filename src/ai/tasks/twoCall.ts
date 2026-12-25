/**
 * 접수41 시험판: 「생성 1번 + 검증 1번」 초안 작성 경로.
 * - 접수45: 모델 방식이 「빠르게(기본)」이면 앱의 기본 경로(realAi useTwoCallDraft). 「꼼꼼하게」는 단계 쓰기(runStaged) 그대로. setTwoCallDraft로 강제할 수 있다.
 * - 생성(글감 고르기+쓰기 1회) → AI 없는 코드 검사 → 검증(문장마다 통과/불합격 판정만 1회, 재작성 없음).
 * - 불합격 문장은 빼고, 0문장이거나 분량이 하한 미만이면 한 바퀴만 더(최대 2바퀴).
 * - 지어낸 사실·과장·학생 답에 없는 활동·기재요령 금지어는 코드 검사+검증으로 그대로 막는다.
 */
import { BANNED_NOTE, plainWords } from '../../rules/bannedWords';
import { checkText, niceBytes } from '../../rules/check';
import { checkQuality } from '../../rules/qualityRules';
import { moseupFrameOverflow } from '../../rules/judgment';
import { paddingProblem } from '../../rules/naturalFlow';
import { sizeRange } from '../../rules/activityUse';
import { wordSimilarity } from '../../rules/overlap';
import { fixSpelling } from '../../rules/spelling';
import {
  NAME_QUOTES, type Question, type SchoolInfo, type StudentResponses, type TaskDef, type WritingMode,
  cleanList, compName, int, intArr, modeName, obj, renderQuestions, str,
} from './common';
import { type ToneDecision, renderToneDecision } from './tone';
import {
  AVG_BYTES_PER_CHAR, MATERIAL_TIER_LABEL, type StagedInput, type VerifyIssue,
  inventedActivityFlags, materialTier, renderAnswers, sceneLimit, surveyWordingFlags, writtenBytesOf,
} from './staged';
import { type UnitHint, renderUnitHints } from './unitHints';

export interface TwoCallSentence {
  text: string;
  competency: string;
  judgment: string;
  questionNos: number[];
  activity: string;
}

export interface TwoCallGenerateInput {
  base: StagedInput;
  /** 앞 바퀴에서 떨어진 이유나 분량 부족 안내(2바퀴째에만 채움) */
  feedback?: string[];
  /** 앞 바퀴에서 이미 통과한 문장(앱이 그대로 두므로 새로 쓰지 않음) */
  kept?: string[];
}

export interface TwoCallGenerateOutput {
  enough: boolean;
  reason: string;
  sentences: TwoCallSentence[];
}

export interface TwoCallVerifyInput {
  mode: WritingMode;
  subjectName: string;
  school?: SchoolInfo;
  questions: Question[];
  student: StudentResponses;
  classActivities?: string[];
  sentences: string[];
  /** 코드 검사가 먼저 잡은 힌트(문장 번호 포함) */
  hints?: string[];
  /** 접수45: 학생이 직접 쓴 답의 나이스 바이트(짧을수록 판단 구절을 엄격히 봄) */
  writtenBytes?: number;
  /** 접수45: 직접 쓴 답이 짧은 학생인가(목표 분량의 절반 미만) */
  shortAnswer?: boolean;
}

export interface TwoCallVerdict {
  no: number;
  ok: boolean;
  kind: 'ok' | 'not_in_response' | 'exaggerated' | 'rule';
  reason: string;
}

export interface TwoCallVerifyOutput {
  verdicts: TwoCallVerdict[];
}

export interface TwoCallRoundLog {
  round: number;
  genMs: number;
  verifyMs: number;
  genCount: number;
  droppedCount: number;
  bytesAfter: number;
  codeIssues: string[];
  verifyIssues: { no: number; kind: string; reason: string }[];
}

export interface TwoCallResult {
  enough: boolean;
  insufficientReason: string;
  sentences: string[];
  picked: string[];
  judged: { competency: string; judgment: string; questionNos: number[]; kept: boolean }[];
  rounds: number;
  roundLogs: TwoCallRoundLog[];
  open: VerifyIssue[];
  materialTier: string;
  materialTierLabel: string;
}

export type TwoCallRunner = <In, Out>(task: TaskDef<In, Out>, input: In, weight: 'write' | 'light') => Promise<Out>;

const tidy = (s: string): string => s.replace(/\s+/g, ' ').trim();
/**
 * 접수45: 문장 끝 마침표. 모델이 명사형 어미로 끝내고 마침표를 빼면(claude-sonnet-5-5 실측) 문장을 이어 붙였을 때
 * 「…드러남 가위바위보를…」처럼 경계가 사라지므로, 문장부호가 없으면 마침표를 붙임
 */
export const withPeriod = (s: string): string => {
  const t = tidy(s);
  return !t || /[.!?。]["'」』)]*$/.test(t) ? t : `${t}.`;
};
/** 접수45: 직접 쓴 답이 목표 분량의 이 비율보다 짧으면 「짧은 답」(판단 구절을 더 엄격히 봄) */
const SHORT_ANSWER_RATIO = 0.5;
/** 짧은 답에서 응답보다 넓은 이해·능력을 말하는 판단 구절(검증 힌트로만 씀. 문장을 바로 빼지는 않음) */
const BROAD_CLAIM_RE = /(?:이해함|이해가\s*드러남|이해를\s*보임|이해하는|원리를\s*(?:파악|이해)|영향을\s*(?:이해|파악)|성질을\s*(?:이해|파악)|(?:능력|역량)(?:이|을)\s*(?:보임|드러남|갖춤|기름))/;
export function broadClaimHints(sentences: readonly string[], shortAnswer: boolean): string[] {
  if (!shortAnswer) return [];
  return sentences.flatMap((s, i) => (BROAD_CLAIM_RE.test(s) ? [`${i + 1}번 문장: 답이 짧은데 판단 구절이 응답보다 넓은 이해·능력을 말하는지 확인(응답에 적힌 말 안에서만 통과)`] : []));
}
/**
 * 접수45: 상한을 넘으면 문장을 하나씩 뺀다. 예전에는 늘 마지막 문장을 빼서 949B가 609B로 줄기도 했음(claude-sonnet-5-5 학생 B 실측).
 * 첫 문장(역량 순서 1순위)은 남기고, 빼고 나서 상한 안에 드는 경우 가운데 가장 많이 남는 문장을 뺌. 그런 문장이 없으면 가장 긴 문장(첫 문장 제외)을 뺌
 */
export function trimToMax<T extends { text: string }>(items: readonly T[], maxBytes: number): T[] {
  let out = [...items];
  const total = (xs: readonly T[]): number => niceBytes(xs.map((x) => x.text).join(' '));
  while (maxBytes > 0 && out.length > 1 && total(out) > maxBytes) {
    let pick = -1;
    let best = -1;
    for (let i = 1; i < out.length; i++) {
      const left = total(out.filter((_, j) => j !== i));
      if (left <= maxBytes && left > best) { best = left; pick = i; }
    }
    if (pick < 0) {
      let longest = 0;
      for (let i = 1; i < out.length; i++) if (niceBytes(out[i]!.text) > longest) { longest = niceBytes(out[i]!.text); pick = i; }
    }
    out = out.filter((_, j) => j !== pick);
  }
  return out;
}
const minCharsOf = (bytes: number): number => Math.ceil(bytes / AVG_BYTES_PER_CHAR);
const maxCharsOf = (bytes: number): number => Math.floor(bytes / AVG_BYTES_PER_CHAR);

/** AI를 부르지 않는 코드 검사(기재요령·금지어·문장 품질 막음·설문 말투·지어낸 활동) */
export function twoCallCodeIssues(text: string, input: StagedInput): string[] {
  const acts = cleanList(input.classActivities);
  const kind = input.recordKind ?? (input.mode === 'club' ? 'club' : 'subject');
  return [
    ...checkText(text, { kind }).issues.filter((i) => i.kind !== 'bytes').map((i) => `「${i.text}」 ${i.rule}`),
    ...checkQuality(text, { activities: acts, questionTexts: input.questions.map((q) => q.text) }).filter((q) => q.level === 'block').map((q) => q.reason),
    ...surveyWordingFlags(text),
    ...inventedActivityFlags(text, input),
  ];
}

export const twoCallGenerateTask: TaskDef<TwoCallGenerateInput, TwoCallGenerateOutput> = {
  name: 'twoCallGenerate',
  prefix: '',
  retryOnCheck: 0,
  clean: (o) => ({
    enough: !!o.enough,
    reason: plainWords(o.reason ?? ''),
    sentences: (o.sentences ?? []).map((s) => ({
      text: withPeriod(fixSpelling(plainWords(tidy(s.text)))),
      competency: plainWords(tidy(s.competency)),
      judgment: plainWords(tidy(s.judgment)),
      questionNos: Array.isArray(s.questionNos) ? s.questionNos : [],
      activity: tidy(s.activity ?? ''),
    })),
  }),
  build: ({ base, feedback, kept }) => {
    const { min, max } = sizeRange(base.targetBytes, base.maxBytes);
    const upperBytes = Math.min(max, base.maxBytes);
    const limit = sceneLimit(base.targetBytes);
    const tier = materialTier(base);
    const acts = cleanList(base.classActivities);
    const toneText = renderToneDecision(base.tone);
    const goalChars = maxCharsOf(Math.min(base.targetBytes, upperBytes));
    const minChars = Math.min(minCharsOf(min), maxCharsOf(upperBytes));
    const maxChars = maxCharsOf(upperBytes);
    return {
      effort: 'low',
      maxTokens: 1600,
      schema: obj({
        enough: { type: 'boolean' },
        reason: str,
        sentences: {
          type: 'array',
          items: obj({
            text: str,
            competency: str,
            judgment: str,
            questionNos: intArr,
            activity: str,
          }),
        },
      }),
      system: `# 작업: ${modeName(base.mode, base.subjectName, base.school)} 생성 (1회 완성)
학생 응답만 근거로 ${modeName(base.mode, base.subjectName, base.school)} 문장을 바로 쓴다. 짧은 JSON 하나만 낸다.

필수 규칙
- 학생 응답에 실제로 적힌 사실·수치·행동·생각만 쓴다. 응답에 없는 역할·결과·수치·감정·태도·활동·발표·보고서를 지어내지 않는다.
- 부풀리지 않는다. 한 번 한 일을 습관·성향(꾸준함, 늘, 항상)으로 키우지 않고, 근거 없는 최상급(탁월함, 매우 뛰어남)을 붙이지 않는다.
- 활동 이름은 「활동 목록」에 있고 응답으로 뒷받침될 때만 activity에 적고 문장에 짧게 한 번 녹인다. 근거 없는 활동은 붙이지 않는다.
- 문항 제목의 활동 이름을 학생이 한 일처럼 옮겨 쓰지 않는다.
- 역량 순서 상위부터 장면 ${limit}개까지 고르고 장면마다 한 문장으로 쓴다(총 ${limit}문장 안팎). 응답이 짧아 쓸 거리가 적으면 억지로 늘리지 말고 있는 만큼만 짧게 쓴다.
- 문장마다 [학생이 한 일과 알아낸 것 → 드러난 역량/교사의 판단]을 한 문장에 담는다. 판단 구절(judgment)은 한 일의 숫자·물건을 복창하지 않고 그 일이 보여 준 성질로 맺는다.
- 판단 구절은 응답에 적힌 말이 보여 주는 만큼만 쓴다. 학생이 무엇이 변했다고만 적었으면 「~을 알아챔」「~에 주목함」까지 쓰고, 왜 그런지나 원리를 이해했다(「~의 영향을 이해함」「~에 관한 이해가 드러남」)고 넓히지 않는다. 답이 짧을수록 더 좁게 쓴다.
- 모든 문장은 명사형 어미(~함, ~임, ~음, ~보임, ~드러남 등)로 끝내고 끝에 마침표(.)를 찍으며, 문장마다 끝말을 달리한다. 「~하는 모습을 보임」은 한 글에 한 번까지만 쓰고 나머지는 한 일 자체로 끝낸다(~함, ~찾음, ~고침). 「돋보임」, 「꼼꼼함」처럼 답에 적힌 행동보다 큰 평가 말로 바꾸지 않는다. 주어(학생 A 등)·가운뎃점·번호·특수문자 금지. ${NAME_QUOTES}
- 설문 말투(‘~라고 답함’, ‘~라고 적음’) 금지. ${BANNED_NOTE}
- 쓸 만한 배움·행동·생각이 전혀 없을 때만 enough=false와 reason을 적고 sentences는 비운다. 짧아도 쓸 내용이 하나라도 있으면 enough=true.`,
      user: [
        `## 분량\n${goalChars}자 안팎(${minChars}~${maxChars}자, 나이스 ${min}~${upperBytes}바이트, 최대 ${base.maxBytes}바이트). 판정: ${MATERIAL_TIER_LABEL[tier]}`,
        `## 역량 순서\n${base.competencyOrder.map((c, i) => `${i + 1}. ${compName(c)}`).join('\n') || '(지정 없음)'}`,
        `## 활동 목록\n${acts.length ? acts.map((a) => `- ${a}`).join('\n') : '(없음)'}`,
        toneText ? `## 말투\n${toneText}` : '',
        `## 문항\n${renderQuestions(base.questions)}`,
        `## 학생 응답\n${renderAnswers(base.questions, base.student)}`,
        renderUnitHints(base.unitHints),
        cleanList(base.instructions).length ? `## 선생님 지시\n${cleanList(base.instructions).map((x) => `- ${x}`).join('\n')}` : '',
        kept?.length ? `## 앞 바퀴에서 통과한 문장(앱이 그대로 둠. 이 문장은 다시 쓰지 말고, 빠진 장면이나 모자란 내용만 새 문장으로 낼 것)\n${kept.map((s, i) => `${i + 1}. ${s}`).join('\n')}` : '',
        feedback?.length ? `## 앞 바퀴에서 걸린 점(반드시 고칠 것)\n${feedback.map((x) => `- ${x}`).join('\n')}` : '',
      ].filter(Boolean).join('\n\n'),
    };
  },
  check: (out, { base }) => {
    if (!out.enough) return out.reason.trim() ? [] : ['enough가 false인데 이유가 없음'];
    const p: string[] = [];
    if (!out.sentences.length) p.push('enough가 true인데 sentences가 비어 있음');
    const validNos = new Set(base.student.answers.map((a) => a.no));
    out.sentences.forEach((s, i) => {
      if (!s.text.trim()) p.push(`${i + 1}번 문장이 비어 있음`);
      for (const n of s.questionNos) if (!validNos.has(n)) p.push(`${i + 1}번 문장에 없는 문항 번호 ${n}`);
    });
    return p;
  },
};

export const twoCallVerifyTask: TaskDef<TwoCallVerifyInput, TwoCallVerifyOutput> = {
  name: 'twoCallVerify',
  prefix: '',
  retryOnCheck: 0,
  build: (input) => ({
    effort: 'low',
    maxTokens: 900,
    schema: obj({
      verdicts: {
        type: 'array',
        items: obj({
          no: int,
          ok: { type: 'boolean' },
          kind: { type: 'string', enum: ['ok', 'not_in_response', 'exaggerated', 'rule'] },
          reason: str,
        }),
      },
    }),
    system: `# 작업: 초안 문장 판정 (다시 쓰지 않음)
문장마다 학생 응답과 맞대어 통과/불합격만 판정한다. 글을 새로 쓰지 않는다.

불합격 기준
- not_in_response: 응답에 없는 사실·수치·횟수·역할·결과·활동·발표·보고서·감정이 하나라도 들어감. 문항 제목의 활동을 학생이 한 일처럼 옮김.
- exaggerated: 응답보다 정도·범위를 부풀림, 한 번 한 일을 습관·성향(꾸준함·늘·항상)으로 키움, 근거 없는 최상급(탁월함·매우 뛰어남). 판단 구절이 응답에 적힌 말보다 넓은 이해·원리·능력을 말함(예: 응답은 「평균이 커짐」뿐인데 「자료의 값이 평균에 미치는 영향을 이해함」, 응답은 「기울기가 변함」뿐인데 「직선의 변화에 관한 이해가 드러남」). 「기초적인」처럼 정도를 낮춰도 응답에 없는 이해면 불합격.
- rule: 명사형 어미 아님, 설문 말투(‘~라고 답함/적음’), 특수문자·금지어(대회·수상·학교명·학생 이름 등), 문법이 깨져 뜻이 통하지 않음.
- 위 문제가 없으면 ok=true, kind='ok', reason=''. (표현을 바꾼 것은 통과. 응답에 적힌 행동을 그대로 옮기고 짧은 역량 이름만 붙인 것도 통과.)${input.shortAnswer ? `
- 이 학생은 직접 쓴 답이 짧다(약 ${input.writtenBytes ?? 0}바이트). 판단 구절 하나하나를 응답의 낱말과 맞대어 보고, 응답에 없는 이해·원리·능력을 말하면 exaggerated로 판정한다.` : ''}
- 불합격이면 reason에 문제가 된 말을 문장에서 그대로 따와 「」로 감싸 적는다(예: 「매일」은 응답에 없는 횟수).
- 모든 문장 번호(1~${input.sentences.length})를 빠짐없이 한 번씩 낸다.`,
    user: [
      `## 교사 체크 활동\n${cleanList(input.classActivities).join(', ') || '(없음)'}`,
      `## 문항\n${renderQuestions(input.questions)}`,
      `## 학생 응답\n${renderAnswers(input.questions, input.student)}`,
      `## 판정할 문장\n${input.sentences.map((s, i) => `${i + 1}. ${s}`).join('\n')}`,
      input.hints?.length ? `## 코드 검사 힌트\n${input.hints.map((h) => `- ${h}`).join('\n')}` : '',
    ].filter(Boolean).join('\n\n'),
  }),
  check: (out, input) => {
    const seen = new Set(out.verdicts.map((v) => v.no));
    const missing = input.sentences.map((_, i) => i + 1).filter((n) => !seen.has(n));
    return missing.length ? [`verdicts에 누락된 문장 번호: ${missing.join(', ')}`] : [];
  },
};

/**
 * 생성 1번 + 검증 1번(최대 2바퀴)으로 초안을 만든다.
 * - 코드 검사·검증 불합격 문장은 즉시 뺀다.
 * - 0문장이거나 하한 미만이거나, 학생이 답한 장면이 초안에 빠졌으면 한 바퀴만 더 생성·검증한다.
 * - 접수52: 1바퀴 통과 문장은 지킨다. 2바퀴 검증에서 떨어지면 통째로 버리지 않고 의심받은 판단 구절만 덜어 내고 한 일은 남긴다.
 *   최종은 1바퀴 통과 문장 + 2바퀴에서 새로 통과한 문장이며, 1바퀴 통과분이 있으면 근거 부족으로 만들지 않는다.
 * - verify 호출이 실패(canRescue)하면 미검증 문장을 통과시키지 않고 거절한다.
 */
export async function runTwoCall(
  run: TwoCallRunner,
  given: StagedInput,
  canRescue: (err: unknown) => boolean = () => false,
): Promise<TwoCallResult> {
  const input: StagedInput = { ...given, classActivities: cleanList(given.classActivities) };
  const { min: minBytes } = sizeRange(input.targetBytes, input.maxBytes);
  const tier = materialTier(input);
  const writtenBytes = writtenBytesOf(input);
  const shortAnswer = tier === 'veryThin' || writtenBytes < input.targetBytes * SHORT_ANSWER_RATIO;
  const roundLogs: TwoCallRoundLog[] = [];
  let feedback: string[] = [];
  /** 1바퀴에서 통과한 문장(2바퀴에서 지킴) */
  let keptItems: TwoCallSentence[] = [];
  let finalItems: TwoCallSentence[] = [];
  let openIssues: VerifyIssue[] = [];
  let insufficientReason = '';
  /** 작업군51: 1바퀴 글이 응답보다 크게 길거나 「모습을 보임」이 3번 이상이면 2바퀴에서 통째로 다시 쓰게 하고, 그 2바퀴가 비면 이 글로 돌아옴 */
  let rewriteBackup: TwoCallSentence[] = [];
  const answerBytes = niceBytes(input.student.answers.map((a) => a.text).join(' '));
  const fallback = (): TwoCallSentence[] => (keptItems.length ? keptItems : rewriteBackup);

  for (let round = 1; round <= 2; round++) {
    const tGen = Date.now();
    let gen: TwoCallGenerateOutput;
    try {
      gen = await run(twoCallGenerateTask, { base: input, feedback: feedback.length ? feedback : undefined, kept: keptItems.length ? keptItems.map((x) => x.text) : undefined }, 'light');
    } catch (err) {
      if (round === 1 && canRescue(err)) {
        feedback = ['앞 시도에서 형식이 맞지 않았음. schema에 맞춰 짧은 JSON으로 다시 작성'];
        roundLogs.push({ round, genMs: Date.now() - tGen, verifyMs: 0, genCount: 0, droppedCount: 0, bytesAfter: 0, codeIssues: ['형식 오류'], verifyIssues: [] });
        continue;
      }
      // 2바퀴가 끊겨도 1바퀴 통과분은 살림
      if (round === 2 && fallback().length && canRescue(err)) {
        finalItems = fallback();
        break;
      }
      throw err;
    }
    const genMs = Date.now() - tGen;
    if (!gen.enough) {
      insufficientReason = gen.reason || '학생 응답에 세특에 쓸 내용이 충분하지 않음';
      roundLogs.push({ round, genMs, verifyMs: 0, genCount: 0, droppedCount: 0, bytesAfter: 0, codeIssues: [], verifyIssues: [] });
      if (fallback().length) {
        finalItems = fallback();
        insufficientReason = '';
        break;
      }
      return {
        enough: false,
        insufficientReason,
        sentences: [],
        picked: [],
        judged: [],
        rounds: round,
        roundLogs,
        open: [],
        materialTier: tier,
        materialTierLabel: MATERIAL_TIER_LABEL[tier],
      };
    }

    // 2바퀴: 생성이 1바퀴 통과 문장을 다시 내면 새 문장으로 세지 않음(지킨 문장은 1바퀴 글 그대로 다시 검증)
    const fresh = gen.sentences
      .map((s) => ({ ...s, text: tidy(s.text) }))
      .filter((s) => s.text && !keptItems.some((k) => sameSentence(k.text, s.text)));
    const candidates = [...keptItems, ...fresh];
    const keptCount = keptItems.length;
    const codePerSent = candidates.map((s) => twoCallCodeIssues(s.text, input));
    const codeHints = codePerSent.flatMap((msgs, i) => msgs.map((m) => `${i + 1}번 문장: ${m}`));
    const claimHints = broadClaimHints(candidates.map((c) => c.text), shortAnswer);

    const tVer = Date.now();
    let ver: TwoCallVerifyOutput;
    try {
      ver = candidates.length
        ? await run(twoCallVerifyTask, {
          mode: input.mode,
          subjectName: input.subjectName,
          ...(input.school ? { school: input.school } : {}),
          questions: input.questions,
          student: input.student,
          classActivities: input.classActivities,
          sentences: candidates.map((c) => c.text),
          hints: [...codeHints, ...claimHints],
          writtenBytes,
          shortAnswer,
        }, 'light')
        : { verdicts: [] };
    } catch (err) {
      if (!canRescue(err)) throw err;
      // 미검증 새 문장은 절대 통과시키지 않음(1바퀴에서 이미 통과한 문장은 그대로 둠)
      ver = { verdicts: candidates.map((_, i) => (i < keptCount ? { no: i + 1, ok: true, kind: 'ok' as const, reason: '' } : { no: i + 1, ok: false, kind: 'not_in_response' as const, reason: '자체 검증 실패' })) };
    }
    const verifyMs = Date.now() - tVer;

    const verdictByNo = new Map(ver.verdicts.map((v) => [v.no, v]));
    const surviving: TwoCallSentence[] = [];
    const nextFeedback: string[] = [];
    const nextOpen: VerifyIssue[] = [];
    const loggedVerify: { no: number; kind: string; reason: string }[] = [];
    /** 2바퀴 검증이 응답에 없는 말(지어냄)로 걸러 낸 1바퀴 통과 문장 번호(되살리지 않음) */
    const fabricatedKept = new Set<number>();

    candidates.forEach((c, i) => {
      const no = i + 1;
      const v = verdictByNo.get(no);
      const cIssues = codePerSent[i] ?? [];
      const failedVerify = !v || !v.ok || v.kind !== 'ok';
      if (!failedVerify && !cIssues.length) {
        surviving.push(c);
        return;
      }
      const kind = v?.kind && v.kind !== 'ok' ? v.kind : 'not_in_response';
      const reason = v?.reason?.trim() || '검증 불합격';
      if (i < keptCount && failedVerify && v && kind === 'not_in_response') fabricatedKept.add(i);
      // 1바퀴 통과 문장이 2바퀴 검증에서 판단 구절 때문에 떨어지면: 판단 구절만 덜어 내고 한 일은 남김.
      // 검증이 인용한 말이 모두 판단 구절 안에 있을 때만(한 일 쪽 부풀림이면 자르지 않고 뺌)
      if (i < keptCount && !cIssues.length && kind === 'exaggerated' && judgmentOnlyIssue(c, reason)) {
        const cut = dropJudgment(c);
        if (cut && !twoCallCodeIssues(cut.text, input).length) {
          surviving.push(cut);
          loggedVerify.push({ no, kind: 'trimmed', reason });
          return;
        }
      }
      if (cIssues.length) {
        nextFeedback.push(`문장 「${c.text.slice(0, 40)}…」 제외: ${cIssues.join(' / ')}`);
        for (const m of cIssues) nextOpen.push({ no, kind: 'rule', quote: c.text, reason: m, clause: '코드 검사', fixed: '' });
      }
      if (failedVerify) {
        loggedVerify.push({ no, kind, reason });
        nextFeedback.push(`문장 「${c.text.slice(0, 40)}…」 제외(${kind}): ${reason}`);
        nextOpen.push({ no, kind, quote: c.text, reason, clause: '자체 검증', fixed: '' });
      }
    });

    const droppedCount = candidates.length - surviving.length;
    const bytesAfter = niceBytes(surviving.map((s) => s.text).join(' '));
    roundLogs.push({
      round,
      genMs,
      verifyMs,
      genCount: candidates.length,
      droppedCount,
      bytesAfter,
      codeIssues: codeHints,
      verifyIssues: loggedVerify,
    });

    // 2바퀴에서 지킨 문장까지 모두 떨어졌으면(판단 구절을 덜 수도 없으면) 1바퀴 통과 글을 되살림.
    // 단, 2바퀴 검증이 응답에 없는 말(지어냄)로 걸러 낸 문장은 되살리지 않음. 다 빠지면 근거 부족으로 돌려줌
    const restored = surviving.length ? [] : keptItems.filter((_, k) => !fabricatedKept.has(k));
    if (!surviving.length && keptItems.length && !restored.length) insufficientReason = '다시 맞대어 보니 학생 응답에 없는 내용이 있어 남길 문장이 없습니다.';
    finalItems = surviving.length ? surviving : restored.length ? restored : rewriteBackup;
    if (finalItems.length && finalItems === rewriteBackup) insufficientReason = '';
    keptItems = finalItems;
    openIssues = nextOpen;

    // 작업군51 B1·B2: 1바퀴 글이 응답보다 크게 길어졌거나(평가 말로 부풀림) 「~하는 모습을 보임」이 3번 이상이면,
    // 통과 문장을 지키지 않고 2바퀴에서 한 번만 통째로 다시 씀. 이때는 하한·빠진 장면으로 늘리라고 하지 않음
    if (round === 1 && surviving.length) {
      // 부풀림 검사는 「매우 짧음」에만: 「중간」은 하한까지 응답으로 채우는 설계라(아래 underMin) 두 지시가 부딪힘
      const padded = tier === 'veryThin' ? paddingProblem(bytesAfter, answerBytes, input.targetBytes) : null;
      const moseup = moseupFrameOverflow(surviving.map((s) => s.text));
      if (padded || moseup) {
        rewriteBackup = surviving;
        keptItems = [];
        feedback = [...nextFeedback, ...(padded ? [padded] : []), ...(moseup ? [moseup] : [])];
        continue;
      }
    }

    // 2바퀴 필요 여부: 0문장이거나, 하한 미만(단, 매우 짧은 답은 억지 재시도 금지)이거나, 상한 초과이거나, 학생이 답한 장면이 빠짐
    const underMin = tier !== 'veryThin' && bytesAfter < minBytes;
    const overMax = input.maxBytes > 0 && bytesAfter > input.maxBytes;
    const missed = missingScenes(input, surviving);
    if (surviving.length > 0 && !underMin && !overMax && !missed.length) break;
    if (round === 2) break;
    if (underMin) nextFeedback.push(`현재 ${bytesAfter}바이트로 하한 ${minBytes}바이트 미만. 응답에 실제로 있는 내용만 더 담아 작성`);
    if (overMax) nextFeedback.push(`현재 ${bytesAfter}바이트로 상한 ${input.maxBytes}바이트 초과. 군말을 줄여 ${input.maxBytes}바이트 안으로 작성`);
    for (const no of missed) nextFeedback.push(`학생이 ${no}번 문항에 답한 장면이 글에 들어가지 않음. 그 답에 적힌 행동과 생각만으로 새 문장 하나를 쓸 것(답에 없는 내용은 더하지 않음)`);
    feedback = nextFeedback;
  }

  // 상한 초과 시 문장을 덜어 냄(첫 문장은 남기고, 상한 안에서 가장 많이 남게)
  finalItems = trimToMax(finalItems, input.maxBytes);

  if (!finalItems.length) {
    return {
      enough: false,
      insufficientReason: insufficientReason || '검증을 통과한 문장이 없습니다.',
      sentences: [],
      picked: [],
      judged: [],
      rounds: roundLogs.length,
      roundLogs,
      open: openIssues,
      materialTier: tier,
      materialTierLabel: MATERIAL_TIER_LABEL[tier],
    };
  }

  // 되살린 문장에 남은 2바퀴 지적은 선생님 확인으로 넘김(글에 남은 문장의 지적만)
  const finalTexts = new Set(finalItems.map((s) => s.text));
  return {
    enough: true,
    insufficientReason: '',
    sentences: finalItems.map((s) => s.text),
    picked: [...new Set(finalItems.map((s) => compName(s.competency)).filter(Boolean))],
    judged: finalItems.map((s) => ({
      competency: compName(s.competency),
      judgment: s.judgment,
      questionNos: s.questionNos,
      kept: true,
    })),
    rounds: roundLogs.length,
    roundLogs,
    open: openIssues.filter((o) => finalTexts.has(o.quote)),
    materialTier: tier,
    materialTierLabel: MATERIAL_TIER_LABEL[tier],
  };
}

const flat = (s: string): string => s.replace(/[\s.]/g, '');

/** 2바퀴 생성이 1바퀴 통과 문장을 거의 그대로 다시 낸 것인지(띄어쓰기·마침표만 다르거나 어절이 85% 넘게 같음) */
export function sameSentence(a: string, b: string): boolean {
  return flat(a) === flat(b) || wordSimilarity(a, b) >= 0.85;
}

/** 직접 써서 답한 장면으로 칠 만한 답의 최소 바이트(「표로 그림.」처럼 아주 짧은 답은 장면으로 세지 않음) */
const SCENE_MIN_BYTES = 30;

/** 고르기 문항이 아닌, 직접 써서 답한 문항 가운데 통과 문장 어디에도 쓰이지 않은 문항 번호 */
export function missingScenes(input: Pick<StagedInput, 'questions' | 'student'>, items: readonly TwoCallSentence[]): number[] {
  const used = new Set(items.flatMap((s) => s.questionNos));
  const choice = new Set(input.questions.filter((q) => q.choice).map((q) => q.no));
  return input.student.answers
    .filter((a) => !choice.has(a.no) && !used.has(a.no) && niceBytes(a.text.trim()) >= SCENE_MIN_BYTES)
    .map((a) => a.no);
}

const HANGUL_BASE = 0xac00;
/** ㄷ·ㅂ·ㅅ 받침이지만 규칙 활용인 줄기 끝 글자(받음, 잡음, 씻음). 나머지 ㄷ·ㅂ·ㅅ 받침은 불규칙일 수 있어 자르지 않음(짓고→지음, 듣고→들음, 돕고→도움) */
const REGULAR_DBS = new Set([...'받얻믿닫쏟뜯잡뽑입씹업접집좁씻벗빗솟웃']);
/** 「~는」 앞에서 ㄹ 받침이 떨어진 꼴로 흔한 끝 글자(만드는·이끄는·사는·아는·노는·여는·거는·부는·떠는·파는·푸는·머는·미는) */
const L_DROPPED = new Set([...'드끄사아노여거부떠파푸머미']);
const JONG_D = 7;
const JONG_B = 17;
const JONG_S = 19;
/** 받침에 ㅁ을 붙여 명사형으로(쓰→씀, 하→함, 만들→만듦). 다른 받침이 있으면 「음」(찾→찾음) */
function nominal(stem: string): string | null {
  const last = stem.at(-1);
  if (!last) return null;
  const code = last.charCodeAt(0) - HANGUL_BASE;
  if (code < 0 || code > 11171) return null;
  const jong = code % 28;
  const head = stem.slice(0, -1);
  if (jong === 0) return head + String.fromCharCode(last.charCodeAt(0) + 16);
  // ㄹ 받침(8) → ㄻ 받침(10)
  if (jong === 8) return head + String.fromCharCode(last.charCodeAt(0) + 2);
  if ((jong === JONG_D || jong === JONG_B || jong === JONG_S) && !REGULAR_DBS.has(last)) return null;
  return `${stem}음`;
}

/**
 * 문장에서 판단 구절을 덜어 내고 한 일로 맺음.
 * 「…고쳐 쓰며 읽는 사람을 헤아리는 태도를 보임.」 → 「…고쳐 씀.」, 「…찾아내는 모습에서 …힘이 드러남.」 → 「…찾아냄.」
 * 판단 구절이 문장 끝에 없거나, 앞말을 명사형으로 맺을 수 없으면 null
 */
export function dropJudgment<T extends { text: string; judgment: string }>(s: T): T | null {
  const judgment = s.judgment.trim().replace(/[.\s]+$/, '');
  if (judgment.length < 4) return null;
  const text = s.text.trim();
  // 띄어쓰기가 달라도 찾도록, 판단 구절의 글자 사이에 공백을 허용해 문장 끝에서 찾음
  const esc = [...judgment.replace(/\s+/g, '')].map((ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*');
  const m = new RegExp(`(?:^|\\s)${esc}\\s*[.]?\\s*$`).exec(text);
  if (!m) return null;
  let before = text.slice(0, m.index).trim().replace(/[,，]$/, '').trim();
  before = before.replace(/\s*(?:모습|과정|점|데)(?:에서|에서도)$/, '').trim();
  const word = before.split(/\s+/).at(-1) ?? '';
  let stem: string | null = null;
  if (/(?:며|고)$/.test(word)) stem = word.slice(0, -1);
  else if (/하여$/.test(word)) stem = word.slice(0, -1);
  else if (/는$/.test(word) && word.length > 1) {
    stem = word.slice(0, -1);
    // 「만드는」(만들다)·「사는」(살다)·「아는」(알다)처럼 ㄹ이 떨어진 꼴로 흔한 끝 글자면 자르지 않음(만듬·삼·암이 되므로)
    if (L_DROPPED.has(stem.at(-1) ?? '')) stem = null;
  }
  if (!stem) return null;
  const end = nominal(stem);
  if (!end) return null;
  const body = `${before.slice(0, before.length - word.length)}${end}`.trim();
  if ([...body].length < 15) return null;
  return { ...s, text: `${body}.`, judgment: '' };
}

/** 인용 부호 안의 말(「」·‘’·''·""·“”·『』) */
const QUOTED = /[「『‘“"']([^」』’”"']{2,})[」』’”"']/g;
const squash = (x: string): string => x.replace(/[\s.,]/g, '');

/**
 * 과장 판정이 판단 구절만의 문제인지: 검증 이유가 인용한 말이 하나 이상 있고, 모두 판단 구절 안에만 있을 때 true.
 * 인용이 없거나 한 일 쪽 말을 인용하면 false(한 일 쪽 부풀림이 남을 수 있으므로 자르지 않음). AI를 더 부르지 않음
 */
export function judgmentOnlyIssue(s: { text: string; judgment: string }, reason: string): boolean {
  const j = squash(s.judgment);
  if (j.length < 4) return false;
  const text = squash(s.text);
  const at = text.lastIndexOf(j);
  if (at < 0 || at + j.length !== text.length) return false;
  const action = text.slice(0, at);
  const quotes = [...reason.matchAll(QUOTED)].map((m) => squash(m[1]!)).filter(Boolean);
  if (!quotes.length) return false;
  return quotes.every((q) => j.includes(q) && !action.includes(q));
}
