// 5. 학생 초안: 근거 있는 역량 전부 찾기 → 역량 순서대로 분량이 허용하는 만큼 앞에서부터 → 장면마다 「한 일(근거) → 역량 → 교사의 판단」으로 쓴 초안, 문장별 근거 문항과 근거 인용.

import { plainWords } from '../../rules/bannedWords';
import { niceBytes } from '../../rules/check';
import { evidenceFindings } from '../../rules/evidence';
import { activityMissingReason, MAX_ACTIVITIES_PER_DRAFT, meansProblems, renderMeansPlan, requiredActivities, sizeFixable, sizeRange, sizeReason, usedActivities, type MeansPlan } from '../../rules/activityUse';
import { checkQuality, shortSentenceIssues, SHORT_SENTENCE_CHARS, splitSentences as qualitySplit } from '../../rules/qualityRules';
import { copiedChoices, flowProblems, paddingProblem, ungroundedTelling } from '../../rules/naturalFlow';
import { compareTone, compareToneTargets, measureTone, renderToneProfile, splitSentences as toneSplit } from '../../rules/toneMatch';
import { type JudgedUnit, linkProblems, moseupFrameOverflow } from '../../rules/judgment';
import {
  type SchoolInfo, type ComplianceItem, type Question, type SoftProblems, type StudentResponses, type TaskDef, type WritingMode,
  CUMULATIVE_REQUEST_RULES, checkCompliance, compName, cleanList, clubBodyProblems, complianceSchema, intArr, modeFocus, modeName, modeTerms,
  obj, renderQuestions, renderRequests, renderStudent, requestFailMessage, str, strArr,
} from './common';
import { type ToneDecision, NATURAL_FIRST, renderToneDecision, toneTargets } from './tone';
import { type UnitHint, renderUnitHints } from './unitHints';

export interface DraftInput {
  mode: WritingMode;
  subjectName: string;
  /** 학교급·학년(모르면 없음). 중학교면 맨 앞 고정 문서가 중학교 기재요령이 됨 */
  school?: SchoolInfo;
  questions: Question[];
  student: StudentResponses;
  competencyOrder: string[];
  /** styleGuide 작업의 text(AI가 샘플을 풀이한 요약). 없으면 빈 문자열. 참고일 뿐 지시가 아님. */
  styleGuide: string;
  /** 목표 바이트(한글 1자 3바이트). 예: 750. */
  targetBytes: number;
  /** 넘지 말아야 할 바이트(1학기 사용량을 뺀 남은 양 등). */
  maxBytes: number;
  /** 표현 월드컵에서 고른 샘플 문장 원문 전부. 말투의 본보기(요약보다 앞섬). */
  sampleSentences?: string[];
  /** 10문제로 결정한 말투. 있으면 sampleSentences·styleGuide 대신 이것을 따름. 없으면(옛 저장본) 예전 방식 그대로 */
  tone?: ToneDecision;
  /** 선생님이 이 학생에게 체크한 교실 활동(체크된 것만, 목록의 글자 그대로). 없으면 교실 활동 이름을 쓰지 않음. */
  classActivities?: string[];
  /** 4회차: 수단 순위 계획(1순위·2순위 후보, 3순위 허용). 없으면 순위 규칙 없이 씀 */
  meansPlan?: MeansPlan;
  /** 표현 월드컵에서 받은 요청 전부(오래된 것 → 최신). */
  requests?: string[];
  /** 이 학생의 「다시 만들기」 지시 전부(오래된 것 → 최신, 누적). */
  instructions?: string[];
  /** 예전 한 개짜리 지시 칸. 있으면 instructions 끝에 붙음. */
  instruction?: string;
  /** 접수44: 단원의 역량과 살펴볼 점(장면을 알아보는 단서. 역량 순서는 바꾸지 않음) */
  unitHints?: UnitHint[];
}

/** 넘긴 활동이 모두 학생 답에 근거 없는 「쓸 수 있음」 활동뿐인가(접수42·43 남은 위험 1) */
const optionalOnly = (input: DraftInput): boolean => {
  const acts = cleanList(input.classActivities);
  return acts.length > 0 && requiredActivities(acts, input.meansPlan?.optional).length === 0;
};

/** 이 학생 초안이 지킬 요청 전부: 말투를 고친 말 → 월드컵 요청 → 이 학생 지시. 겹치면 뒤 자리 하나만. */
export function draftRequests(input: DraftInput): string[] {
  const xs = [...cleanList(input.tone?.requests), ...cleanList(input.requests), ...cleanList([...(input.instructions ?? []), input.instruction])];
  const seen = new Set<string>();
  const out: string[] = [];
  for (let i = xs.length - 1; i >= 0; i--) {
    const k = xs[i]!.replace(/\s+/g, ' ');
    if (!seen.has(k)) {
      seen.add(k);
      out.unshift(xs[i]!);
    }
  }
  return out;
}

export interface DraftSentence {
  text: string;
  questionNos: number[];
  /**
   * 이 문장의 근거가 된 응답 구절 원문 인용(20자 안팎). 새 초안에는 항상 있고,
   * 이 필드가 생기기 전에 만든 데이터에는 없을 수 있어 읽는 쪽은 비어 있음을 견뎌야 함.
   */
  evidence?: string;
  /** 이 문장이 보여 주는 역량(selected의 이름). 앞 문장의 장면을 이어 쓴 문장이면 빈 문자열. 예전 초안에는 없음 */
  competency?: string;
  /** 문장 속 교사의 판단 구절(그 역량이 어떤 모습으로 드러났는지). 없으면 빈 문자열. 예전 초안에는 없음 */
  judgment?: string;
}

export interface DraftOutput {
  status: 'ok' | 'insufficient';
  /** reason: 이 역량으로 본 이유 한 줄(응답 속 장면). */
  evidencedCompetencies: { name: string; reason: string; questionNos: number[] }[];
  selected: string[];
  sentences: DraftSentence[];
  /** status가 insufficient일 때 이유. ok이면 빈 문자열. */
  insufficientReason: string;
  /** 요청·지시별 반영 확인표. */
  compliance: ComplianceItem[];
}

export const draftSchema = obj({
  status: { type: 'string', enum: ['ok', 'insufficient'] },
  evidencedCompetencies: { type: 'array', items: obj({ name: str, reason: str, questionNos: { ...intArr, minItems: 1 } }) },
  // competency·judgment도 선택 항목: 예전 초안과 같은 모양으로 읽음. 새 초안은 프롬프트가 요구하고 draftLinkProblems가 봄
  // 4-39: 개수 고정 상한 없음(근거 있는 역량을 월드컵 순서대로 분량이 허용하는 만큼 앞에서부터 채움)
  selected: strArr,
  // evidence는 선택 항목으로 둠: 예전에 저장한 초안(evidence 없음)도 같은 모양으로 읽기 위함. 새 초안에서 비면 softCheck가 다시 쓰게 함.
  sentences: { type: 'array', items: obj({ text: str, questionNos: { ...intArr, minItems: 1 }, evidence: str, competency: str, judgment: str }, ['text', 'questionNos']) },
  insufficientReason: str,
  compliance: complianceSchema,
});

/** 초안 문장들을 이어 붙인 본문. */
export const draftText = (out: DraftOutput): string => out.sentences.map((s) => s.text.trim()).join(' ');

// ───────── 짜임 검사(A1~A3, A5): 경고 기본 ─────────

const DIFFICULTY_WORD = /어렵|어려[웠워움운울]|힘들|막막|헷갈|버겁|난감|곤란/;
/** 응답에서 어려움의 근거로 보는 말(모르겠다·낯설다·실수·틀림 포함). */
const DIFFICULTY_BASIS = /어렵|어려[웠워움운울]|힘들|막막|헷갈|버겁|난감|곤란|모르겠|낯설|혼란|실수|틀렸|틀리/;
/** 어려움 자체가 서술어인 문장 끝(어려움만으로 한 문장). */
const DIFFICULTY_ENDING = /(어려움|어려워함|막막함|힘들어함|헷갈려함|난감함|겪음)\s*[.]?\s*$/;
/** 어려움을 전제로 묻는 문항 */
const DIFFICULTY_QUESTION = /어렵|어려[웠워운]|힘들|헷갈|막막/;
/** 내용 없는 응답 */
const EMPTY_ANSWER = /^(없음|없다|없어요|모르겠[다음어요]*|몰라요?|-|\.|)$/;
const BEFORE_CUE = /처음|전에는|이전|예전|원래|처음엔|초반/;
const AFTER_CUE = /이후|하고 나서|하고나서|점점|차츰|점차|이제|나중|그 뒤|달라|바뀌|알게|깨닫|늘었|나아|좋아졌/;
const TRANSITION_TEXT = /(처음|이전|초기|초반)[^.]*?(이후|점차|차츰|점점|나중|그 뒤|이제)/;
const OUTSIDE_SOURCE = /(?<!카드\s?)뉴스|유튜브|유튜버|인터넷 영상|(?<![가-힣])집에서?|엄마|아빠|어머니|아버지|부모님|할머니|할아버지|가족|누나|언니|오빠|동생|삼촌|이모|고모/;

/** 문장 수·어려움·처음→이후·교실 밖 출처. 모두 경고(재시도 사유가 아님)이며 문장 번호와 이름을 붙임. */
export function structureWarnings(out: DraftOutput, input: DraftInput): { fix: string[]; note: string[] } {
  const fix: string[] = [];
  const note: string[] = [];
  const ss = out.sentences;
  if (ss.length < 3 || ss.length > 5) {
    note.push(`문장 수 ${ss.length}개: 3~5문장이 기본(응답이 적으면 적게 써도 됨)`);
  }
  const answerOf = (s: DraftSentence): string =>
    input.student.answers.filter((a) => s.questionNos.includes(a.no)).map((a) => a.text).join(' ');
  const activities = cleanList(input.classActivities);
  // 문항이 어려움을 전제로 묻고(「어려웠던 점은?」) 그 문항에 실제 응답이 있으면, 응답이 어려움 낱말을 다시 쓰지 않아도 근거로 인정
  const askNos = new Set(input.questions.filter((q) => DIFFICULTY_QUESTION.test(q.text)).map((q) => q.no));
  const asksDifficulty = (s: DraftSentence): boolean =>
    s.questionNos.some((no) => askNos.has(no) && input.student.answers.some((a) => a.no === no && !EMPTY_ANSWER.test(a.text.trim())));

  ss.forEach((s, i) => {
    const n = i + 1;
    const mine = answerOf(s);
    // 어려움: 행동 문장 안의 부사절 하나로만, 근거가 있을 때만
    const diff = s.text.match(DIFFICULTY_WORD);
    if (diff) {
      if (!DIFFICULTY_BASIS.test(mine) && !asksDifficulty(s)) {
        fix.push(`문장 ${n}: 근거 없는 어려움(「${diff[0]}」) — 응답에 어려움이 드러나지 않으면 어려움을 쓰지 말 것`);
      }
      if (DIFFICULTY_ENDING.test(s.text.trim())) {
        note.push(`문장 ${n}: 어려움만으로 끝나는 문장 — 어려움은 행동 문장 안의 부사절 하나로만 쓰기`);
      } else if (i === 0 && (diff.index ?? 0) < 12) {
        note.push(`문장 ${n}: 어려움으로 시작하는 첫 문장 — 첫 문장은 ${modeTerms(input.mode).scene}이나 행동으로 열기`);
      }
    }
    // 처음 → 이후: 전후가 응답에 함께 있을 때만
    if (TRANSITION_TEXT.test(s.text) && !(BEFORE_CUE.test(mine) && AFTER_CUE.test(mine))) {
      note.push(`문장 ${n}: 「처음→이후」 변화인데 근거 응답에 전후가 함께 있지 않음 — 과정 서술로 바꾸기`);
    }
    // 교실 밖 출처·가족 호칭
    const out1 = s.text.match(OUTSIDE_SOURCE);
    if (out1 && !activities.some((a) => a.includes(out1[0]))) {
      note.push(
        activities.length
          ? `문장 ${n}: 교실 밖 출처·가족 장면(「${out1[0]}」)을 그대로 씀 — 체크된 활동으로 연결하거나 일반화하기`
          : `문장 ${n}: 교실 밖 출처·가족 장면(「${out1[0]}」)을 이름으로 씀 — 체크된 활동이 없으므로 「주변 사람에게 설명해 봄」처럼 일반화하기`,
      );
    }
  });
  return { fix, note };
}

/**
 * 고른 역량마다 「한 일 → 역량 → 교사의 판단」이 문장으로 섰는지, 역량 순서대로 놓였는지(종합의견 checkLinks와 같은 뜻).
 * competency가 빈 문장은 앞 문장의 장면을 이어 쓴 것으로 봄. 문제 없으면 빈 목록.
 */
export function draftLinkProblems(out: DraftOutput): string[] {
  if (out.status !== 'ok' || !out.selected.length) return [];
  // 역량 칸도 판단 칸도 아예 없는 것은 예전 모양의 초안(다시 쓰게 하지 않음).
  // 한 문장이라도 역량이나 판단 칸이 있으면 새 모양이므로, 판단 칸이 빠졌거나 모두 비었으면 다시 쓰게 함
  if (!out.sentences.some((s) => s.judgment !== undefined || s.competency !== undefined)) return [];
  const sel = out.selected.map(compName);
  let cur = 0;
  const units: JudgedUnit[] = out.sentences.map((s) => {
    const k = sel.indexOf(compName(s.competency ?? ''));
    if (k >= 0) cur = k + 1;
    return { scene: cur || 1, text: s.text, judgment: s.judgment ?? '' };
  });
  return linkProblems(units, sel.length).map((m) => m.replace(/^장면 (\d+)을 쓰지 않음/, (_x, d: string) => `역량 「${sel[Number(d) - 1] ?? d}」의 장면을 쓰지 않음`).replace(/^장면 (\d+)/, (_x, d: string) => `역량 「${sel[Number(d) - 1] ?? d}」`).replace('장면 차례가 바뀜. 역량 순서대로 장면 1부터 차례로 쓸 것', '역량 순서와 문장 차례가 다름. selected 순서대로 앞선 역량의 장면부터 쓸 것'));
}

/** 「selected가 근거 있는 역량 중 순위가 앞선 것과 일치」 검사(E2). 문제 없으면 빈 목록. */
export function rankProblems(out: DraftOutput, input: DraftInput): string[] {
  if (out.status !== 'ok') return [];
  const rank = new Map(input.competencyOrder.map((c, i) => [compName(c), i] as const));
  const evidenced = [...new Set(out.evidencedCompetencies.map((c) => compName(c.name)))]
    .filter((c) => rank.has(c))
    .sort((a, b) => rank.get(a)! - rank.get(b)!);
  if (!evidenced.length && !out.selected.length) return [];
  const selected = out.selected.map(compName);
  // 근거 밖 역량은 selectedOutsideEvidence(하드 검사)가 맡음: 여기서는 순서만 봄
  if (selected.some((c) => !evidenced.includes(c))) return [];
  if (!out.selected.length) return ['selected가 비어 있음: 근거 있는 역량을 순위가 앞선 것부터 순서대로 골라야 함'];
  const top = evidenced.slice(0, out.selected.length);
  if (selected.some((c, i) => c !== top[i])) {
    // 앞순위를 건너뜀: 분량이 한도에 닿아 정당할 수 있어 경고로만 두되, 분량 여유가 있으면 그렇다고 적음
    const bytes = niceBytes(draftText(out));
    const full = bytes >= input.maxBytes * 0.85 || bytes >= input.targetBytes * 0.9;
    return [
      `selected가 순위순이 아님: 근거 있는 역량 중 순위가 앞선 ${top.length}개는 ${top.join(', ')}인데 ${out.selected.join(', ')}를 골랐음 — ${
        full ? `분량 한도(${bytes}/${input.maxBytes}바이트) 때문이면 허용` : `분량 여유(${bytes}/${input.targetBytes}바이트)가 있어 앞순위를 건너뛸 이유가 없음`
      }`,
    ];
  }
  return [];
}

/** 근거 밖 역량을 selected에 넣음(응답에 근거 없는 역량을 쓰는 허위 기재 위험): 하드 검사(다시 쓰게 함) */
export function selectedOutsideEvidence(out: DraftOutput): string[] {
  if (out.status !== 'ok') return [];
  const evidenced = new Set(out.evidencedCompetencies.map((c) => compName(c.name)));
  return out.selected.map(compName).filter((c) => !evidenced.has(c)).map((c) => `selected의 ${c}는 근거 있는 역량(evidencedCompetencies) 목록에 없음 — 응답에 근거가 없는 역량은 쓰지 말 것`);
}

/**
 * 4-39: 근거 있는 역량보다 selected가 적을 때 분량 부족 축소인지 여유 누락인지 경고로 남김.
 * 뒤쪽 역량을 줄이는 기준: 분량 한도(목표 90% 또는 최대 85% 이상)에 닿으면 뒤순위 역량부터 생략하고 경고로 알림.
 */
export function capacityCompetencyNote(out: DraftOutput, input: DraftInput): string | null {
  if (out.status !== 'ok') return null;
  const rank = new Map(input.competencyOrder.map((c, i) => [compName(c), i] as const));
  const evidenced = [...new Set(out.evidencedCompetencies.map((c) => compName(c.name)))]
    .filter((c) => rank.has(c))
    .sort((a, b) => rank.get(a)! - rank.get(b)!);
  if (!evidenced.length || out.selected.length >= evidenced.length) return null;
  const selected = out.selected.map(compName);
  const top = evidenced.slice(0, selected.length);
  if (selected.some((c, i) => c !== top[i])) return null;
  const omitted = evidenced.slice(selected.length);
  const bytes = niceBytes(draftText(out));
  if (bytes >= input.maxBytes * 0.85 || bytes >= input.targetBytes * 0.9) {
    return `분량 한도(${bytes}/${input.maxBytes}바이트)로 뒤순위 역량(${omitted.join(', ')})을 줄임`;
  }
  return `분량 여유(${bytes}/${input.targetBytes}바이트)가 있으나 뒤순위 역량(${omitted.join(', ')})이 빠짐`;
}

/**
 * 검사기가 다시 자른 문장 번호(1부터)를 sentences[] 번호로 바꾸는 표.
 * 한 sentences[] 요소 안에 마침표가 있어 여러 조각으로 잘려도 그 요소 번호를 가리키게 함.
 */
export function pieceOwners(sentences: readonly DraftSentence[], split: (text: string) => string[]): number[] {
  const joined = sentences.map((s) => s.text.trim()).join(' ');
  const ends: number[] = [];
  let pos = 0;
  for (const s of sentences) {
    pos += s.text.trim().length;
    ends.push(pos);
    pos += 1;
  }
  const owners: number[] = [];
  let cursor = 0;
  for (const piece of split(joined)) {
    const at = joined.indexOf(piece, cursor);
    const start = at < 0 ? cursor : at;
    cursor = start + piece.length;
    const idx = ends.findIndex((e) => start < e);
    owners.push(idx < 0 ? sentences.length - 1 : idx);
  }
  return owners;
}

/** 사유 앞의 「문장 N」을 sentences[] 번호로 바꾸고 그 문장 앞 12자를 붙임(번호가 어긋나도 어느 문장인지 알게). */
export function remapSentenceNo(msg: string, owners: readonly number[], sentences: readonly DraftSentence[]): string {
  return msg.replace(/^문장 (\d+)/, (_m, d: string) => {
    const i = owners[Number(d) - 1] ?? Number(d) - 1;
    const head = Array.from((sentences[i]?.text ?? '').trim()).slice(0, 12).join('');
    return `문장 ${i + 1}(「${head}…」)`;
  });
}

/** 말투의 본보기 문장: 결정한 말투가 있으면 거기서 고른 문장 */
const toneSamples = (input: DraftInput): string[] =>
  input.tone ? input.tone.samples.map((s) => s.text) : cleanList(input.sampleSentences);

/** 품질 사유(재시도 사유는 fix, 기록만은 note). 형식 오류는 check가 맡음. */
export function draftSoftCheck(out: DraftOutput, input: DraftInput): SoftProblems {
  if (out.status !== 'ok') return { fix: [], note: [] };
  const fix: string[] = [];
  const note: string[] = [];
  for (const f of evidenceFindings(out.sentences, input.student.answers, cleanList(input.classActivities))) (f.level === 'fix' ? fix : note).push(f.message);
  // 말투: sentences[] 한 요소에 여러 문장이 있어도 문장 단위로 재고, 번호는 sentences[] 기준으로 되돌림
  const toneOwners = pieceOwners(out.sentences, toneSplit);
  const toneSentences = out.sentences.flatMap((s) => toneSplit(s.text));
  const once: string[] = [];
  // 작업군51 B1: 응답이 목표보다 적은데 글이 응답보다 크게 길어졌으면(평가 말로 부풀림) 말투를 정하지 않았어도 한 번 다시 쓰게 함
  const padded = paddingProblem(niceBytes(draftText(out)), materialBytes(input), input.targetBytes);
  if (padded) once.push(padded);
  // 작업군51 B2: 「~하는 모습을 보임」은 한 글에 2번까지(넘으면 한 번만 다시 씀)
  const moseup = moseupFrameOverflow(toneSentences);
  if (moseup) once.push(moseup);
  if (input.tone) {
    // 기계처럼 읽히는 자리와 응답에 없는 「설명함」을 말투보다 먼저 봄. 한 번만 다시 쓰게 함
    once.push(...[
      ...flowProblems(toneSentences),
      ...ungroundedTelling(toneSentences, [...input.student.answers.map((a) => a.text), ...cleanList(input.classActivities)]),
    ].map((m) => remapSentenceNo(m, toneOwners, out.sentences)));
    // 글은 멀쩡하고 반에서 겹치면 작업 표의 「겹치는 문장」이 알리므로, 다시 쓰게 하지 않고 기록만 함
    note.push(...copiedChoices(toneSentences, splitAnswers(input).chosen).map((m) => remapSentenceNo(m, toneOwners, out.sentences)));
    // 결정한 말투: 확신이 높거나 보통인 규칙만 한 번 다시 쓰게 하고, 한 번만 물은 축은 기록만
    const remap = (m: string): string => remapSentenceNo(m, toneOwners, out.sentences);
    const firm = compareToneTargets(toneTargets(input.tone), toneSentences);
    const all = compareToneTargets(toneTargets(input.tone, 'low'), toneSentences);
    once.push(...firm.fix.map(remap));
    note.push(...[...all.fix.filter((m) => !firm.fix.includes(m)), ...all.note].map(remap));
  } else {
    const tone = compareTone(cleanList(input.sampleSentences), toneSentences);
    fix.push(...tone.fix.map((m) => remapSentenceNo(m, toneOwners, out.sentences)));
    note.push(...tone.note);
  }
  const st = structureWarnings(out, input);
  fix.push(...st.fix);
  note.push(...st.note);
  // 공통 문장 품질 규칙(qualityRules): block은 다시 쓰기 사유, warn은 기록만
  const qOwners = pieceOwners(out.sentences, qualitySplit);
  for (const q of checkQuality(draftText(out), {
    samples: toneSamples(input),
    activities: cleanList(input.classActivities),
    questionTexts: input.questions.map((x) => x.text),
  })) {
    (q.level === 'block' ? fix : note).push(remapSentenceNo(`문장 ${q.sentenceNo} [${q.id}]: ${q.reason}`, qOwners, out.sentences));
  }
  // 7-5: 체크된 활동이 하나도 안 쓰이면 다시 쓰게 함. 많이 쓰면 기록만(기본은 응답과 이어지는 1~2개)
  // 접수42·43 남은 위험 1: 학생 답에 근거가 없는 발표·보고서 제출만 넘어오면 「꼭 하나」를 걸지 않음
  const acts = cleanList(input.classActivities);
  const missing = activityMissingReason(draftText(out), requiredActivities(acts, input.meansPlan?.optional));
  if (missing) fix.push(`${missing} — 빠진 활동 이름과 그 활동에서 학생이 한 일을 쓸 것. 응답에 없는 활동 내용은 지어내지 않음(48-11)`);
  // 7-9(라): 짧은 문장은 기록만(합치기는 자동 수정 순환이 맡음. 초안 재시도를 늘리지 않음)
  const shortOwners = pieceOwners(out.sentences, qualitySplit);
  for (const q of shortSentenceIssues(draftText(out))) note.push(remapSentenceNo(`문장 ${q.sentenceNo} [${q.id}]: ${q.reason}`, shortOwners, out.sentences));
  // 7-9 결정: 분량이 목표를 크게 넘으면 다시 씀
  // 4회차: 분량이 목표 -10%~나이스 한도를 벗어나면 다시 씀(모자랄 때 지어내지 않음)
  const size = sizeReason(niceBytes(draftText(out)), input.targetBytes, input.maxBytes);
  // 새 말투로 쓰는 글은 직접 쓴 답이 목표만큼 있을 때만 늘리게 함(고른 보기 문구로 분량을 채우지 않게)
  const material = input.tone ? niceBytes(splitAnswers(input).written.join(' ')) : materialBytes(input);
  if (size) (sizeFixable(niceBytes(draftText(out)), input.targetBytes, material, input.maxBytes) ? fix : note).push(size);
  // 4회차: 수단 순위(같은 순위 중복·상위권 밖 문제 만들기는 다시 씀, 누락·선택 확인은 기록)
  if (input.meansPlan) {
    const mp = meansProblems(draftText(out), acts, input.meansPlan.top, input.meansPlan.optional);
    fix.push(...mp.block);
    note.push(...mp.warn);
  }
  const usedActs = usedActivities(draftText(out), acts);
  if (!input.meansPlan && usedActs.length > MAX_ACTIVITIES_PER_DRAFT) note.push(`활동 ${usedActs.length}개(${usedActs.join(', ')})를 씀: 응답과 이어지는 ${MAX_ACTIVITIES_PER_DRAFT}개까지가 기본`);
  // 장면마다 「한 일 → 역량 → 판단」과 역량 순서: 다시 쓰게 함(끝까지 남으면 받되 기록)
  fix.push(...draftLinkProblems(out));
  // 순위 및 분량에 따른 뒤순위 역량 축소: 경고(받되 기록)
  note.push(...rankProblems(out, input));
  const capNote = capacityCompetencyNote(out, input);
  if (capNote) note.push(capNote);
  return once.length ? { fix, note, once } : { fix, note };
}

/** 다시 쓸 때: 앞 응답을 번호 붙여 보여 주고 걸린 문장만 고치게 함. */
export function draftRetryNote(prev: DraftOutput, problems: string[]): string {
  const lines = prev.sentences.map((s, i) => `${i + 1}. ${s.text.trim()} [근거 인용: ${(s.evidence ?? '').trim() || '없음'}] [역량: ${(s.competency ?? '').trim() || '앞 장면'}] [판단: ${(s.judgment ?? '').trim() || '없음'}]`);
  const flagged = new Set<number>();
  for (const p of problems) for (const m of p.matchAll(/문장 (\d+)/g)) flagged.add(Number(m[1]));
  const which = flagged.size ? `문장 ${[...flagged].sort((a, b) => a - b).join(', ')}` : '위 이유가 가리키는 문장';
  return [
    '## 앞 응답의 문장(번호는 위 이유의 문장 번호와 같음)',
    lines.join('\n') || '(문장 없음)',
    problems.some((p) => /둘로 나눌 것|앞뒤 문장과 이을 것|합치거나|합칠 것|문장을 나눌 것|두 문장으로 나눌 것/.test(p))
      ? `- 고칠 곳은 ${which}과 나누거나 이을 때 맞닿는 문장뿐이다. 나머지 문장은 글자 그대로 두고, 전체 순서와 분량은 바꾸지 않는다.`
      : `- 고칠 곳은 ${which}뿐이다. 나머지 문장은 글자 그대로 두고, 문장 수와 순서도 바꾸지 않는다.`,
    '- 고친 문장은 evidence를 학생 응답 원문에서 다시 그대로 따오고, 응답에 없는 내용은 빼서 응답이 말한 크기만큼만 쓴다.',
    '- 나머지 항목(status, evidencedCompetencies, selected, compliance)은 이유에서 지적하지 않았다면 앞 응답 그대로 낸다.',
  ].join('\n');
}

/** 결정한 말투가 있을 때의 우선순위. 규칙 본문은 user의 「이 선생님의 말투」에 있음 */
const TONE_PRIORITY = `## 말투의 우선순위
공통 작성 규칙과 소유자 문장 규칙 > 선생님이 말로 고친 것 > 자연스러운 우리말 > 정한 규칙 > 가볍게 따를 것 순으로 따른다. 앞 순위와 부딪치면 뒤 순위를 따르지 않는다.
- 「이 선생님의 말투」는 선생님이 두 문장 가운데 하나씩 골라 정한 것이다. 모든 학생의 글이 한 선생님이 쓴 것처럼 읽히게 한다.
- 정한 규칙마다 응답에 잘 맞는 자리를 골라 한 번은 드러낸다. 응답에 맞는 자리가 전혀 없는 규칙만 뺀다.
- 규칙마다 붙은 고른 문장과 버린 문장을 비교하여 무엇이 다른지 읽는다. 본보기 문장의 내용(소재, 활동, 역량 이름)은 가져오지 않는다.
- 말투는 같은 사실을 어떻게 쓰느냐의 문제다. 말투를 맞추려고 응답에 없는 사실, 정도, 역량을 더하지 않는다.
- 문장을 여는 순서가 어느 쪽이든 발표나 보고서 같은 수단은 문장 끝에 둔다. 말투가 어느 쪽이든 장면마다 교사의 판단은 빼지 않는다. 역량을 모습으로 풀어 쓰는 말투이면 판단에 역량 이름 대신 어떤 모습이었는지를 쓴다.
- 「정하지 않은 것」은 한쪽으로 몰지 않는다. 거기에 적히지 않은 버릇을 새로 만들지도 않는다.

${NATURAL_FIRST}
- 여기서 자료는 학생 응답과 선생님이 확인한 활동이다. 확인한 활동에 발표나 보고서가 있으면 그 수단으로 맺는 것은 지어낸 것이 아니다.

## 한 반이 함께 읽히는 글
- 같은 설문에 답한 학생이 한 반이다. 문항 차례대로 한 문장씩 늘어놓으면 모든 학생의 글이 같은 글이 된다. 역량 순서가 앞선 역량을 보여 주는 장면부터 쓰고, 장면마다 이 학생만의 구체적인 내용(제목, 이유, 숫자, 바꾼 것)과 그것을 본 교사의 판단을 함께 쓴다. 활동을 모두 늘어놓지 않는다.
- 보기에서 고른 답은 반 학생들이 글자까지 똑같이 낸 말이다. 글감은 직접 쓴 답에서 고른다. 직접 쓴 답에 이미 나온 일은 고른 답을 덧붙이지 않고, 직접 쓴 답에 없는 일만 낱말을 바꾸어 한 구절로 녹인다. 직접 쓴 답이 거의 없는 학생이면 고른 것 가운데 몇 가지를 풀어 짧게 쓴다.
- 문항의 물음에 나온 말을 문장에 옮기지 않는다. 무엇을 하는 수업이었는지 설명하는 말로 문장을 열지도 않는다.
- 낱말 하나뿐인 답은 그 낱말이 가리키는 것 이상으로 풀지 않는다. 무엇을 뜻하는지 분명하지 않으면 뺀다.
- 분량은 한도이지 채울 양이 아니다. 응답이 적은 학생의 글은 짧은 것이 맞다.`;

/** 학생 응답의 크기(바이트) */
const materialBytes = (input: DraftInput): number => niceBytes(input.student.answers.map((x) => x.text).join(' '));

/** 보기에서 고른 답과 직접 쓴 답을 나눔(문항에 표시가 없으면 모두 직접 쓴 답) */
function splitAnswers(input: DraftInput): { chosen: string[]; written: string[] } {
  const choice = new Set(input.questions.filter((q) => q.choice).map((q) => q.no));
  const of = (want: boolean): string[] => input.student.answers.filter((a) => choice.has(a.no) === want).map((a) => a.text);
  return { chosen: of(true), written: of(false) };
}

/** 새 말투로 쓸 때: 직접 쓴 답을 앞에, 보기에서 고른 답을 뒤에 따로 보임 */
function renderSplit(input: DraftInput): string {
  const choice = new Set(input.questions.filter((q) => q.choice).map((q) => q.no));
  const part = (want: boolean): string => renderStudent({ ...input.student, answers: input.student.answers.filter((a) => choice.has(a.no) === want) });
  return `### 직접 쓴 답(글감)\n${part(false)}\n\n### 보기에서 고른 답(반 학생이 모두 같은 문구를 냄. 문구를 옮기지 않음)\n${part(true)}`;
}

export const draftTask: TaskDef<DraftInput, DraftOutput> = {
  name: 'draft',
  clean: (o) => ({
    ...o,
    evidencedCompetencies: o.evidencedCompetencies.map((c) => ({ ...c, reason: plainWords(c.reason) })),
    sentences: o.sentences.map((s) => ({ ...s, text: plainWords(s.text), ...(s.judgment === undefined ? {} : { judgment: plainWords(s.judgment) }) })),
  }),
  retryOnCheck: 2,
  failMessage: requestFailMessage,
  build: (input) => {
    const reqs = draftRequests(input);
    const own = cleanList([...(input.instructions ?? []), input.instruction]);
    const chars = Math.round(input.targetBytes / 3);
    const maxChars = Math.floor(input.maxBytes / 3);
    const samples = toneSamples(input);
    const tone = input.tone ? '' : renderToneProfile(measureTone(samples));
    const activities = cleanList(input.classActivities);
    const mt = modeTerms(input.mode);
    return {
      effort: 'medium',
      maxTokens: 8000,
      schema: draftSchema,
      system: `# 작업: 한 학생의 ${modeName(input.mode, input.subjectName, input.school)} 초안

순서대로 한다.
1. 이 학생 응답에서 근거가 있는 역량을 역량 순서 목록에서 모두 찾는다(evidencedCompetencies). 역량마다 reason에 그렇게 본 이유를 응답 속 장면으로 한 줄(40자 안팎, 명사형 어미) 쓰고, questionNos에 근거 문항 번호를 적는다. 목록에 없는 역량은 쓰지 않는다.
2. 근거가 있는 역량 전부를 역량 순서가 앞선 것부터 차례로 고른다(selected). 개수 상한을 고정하지 않으며, 분량(바이트) 한도가 허용하는 만큼 앞순위 역량부터 본문에 담아낸다. 분량이 부족할 때만 뒤순위 역량부터 줄이고 앞순위 역량은 건너뛰지 않는다.
3. 고른 역량마다 그 역량이 가장 뚜렷이 드러난 응답 속 장면 하나를 골라, 「학생이 한 일과 알아낸 것(근거) → 그 일에서 드러난 역량 → 그 역량에 대한 교사의 판단」을 한 문장에 잇는다(sentences). selected 순서대로 앞선 역량의 장면을 먼저, 더 자세히 쓴다(한 장면은 한 문장이 기본이고, 응답에 그 장면의 과정·결과가 따로 더 있을 때만 두 문장까지 쓴다. 분량이 허용 범위 하한에 못 미치면, 응답에 있는데 아직 쓰지 않은 장면(다른 문항의 답, 팀 활동, 자료 출처 확인 같은 장면)을 한 문장씩 더 담는다. 더 담은 문장은 그 장면이 보여 주는 역량의 장면 바로 뒤(맞는 역량이 없으면 맨 끝)에 둔다. 이미 쓴 장면을 다시 풀어 쓰거나 평가 말을 덧붙여 늘리지 않는다. 이어 쓴 문장에도 앞 문장에 없던 새 응답 근거가 있어야 하고, 같은 말을 되풀이해 분량을 채우지 않는다. 응답에 더 담을 장면이 없으면 하한보다 짧아도 그대로 둔다. 이어 쓰거나 더 담은 문장의 competency는 빈 문자열). 문장마다 근거 문항 번호(questionNos), 근거 인용(evidence), 이 문장이 보여 주는 역량(competency, selected의 이름 그대로. 앞 문장의 장면을 이어 쓴 문장이면 빈 문자열), 문장 속 교사의 판단 구절(judgment, 문장에서 글자 그대로)을 적는다.

## 교사의 판단
- 판단은 그 역량이 이 학생에게서 어떤 모습으로 드러났는지를 그 장면의 근거에 기대어 쓴 구절이다(「조건을 하나씩 바꾸어 원인을 좁혀 가는 탐구력을 보임」, 「자료의 차이를 끝까지 따지는 학생으로」). 이름만 붙인 빈말(「뛰어난 탐구력을 보임」, 「적극적인 태도가 돋보임」)은 쓰지 않는다.
- 한 장면에서 한 번 본 것은 한 일 자체로 끝내거나(「~함」, 「~찾음」, 「~고침」, 「~짚어 냄」) 「~하는 ○○을 보임」처럼 쓰고, 늘, 항상, 꾸준히 같은 말을 쓰지 않는다. 「~하는 모습을 보임」은 한 글에 한 번까지만 쓰고 문장마다 같은 끝으로 맺지 않는다. 답에 적힌 행동보다 큰 평가 말(꼼꼼함, 돋보임, ~하는 태도)을 붙이지 않는다. 답이 짧으면 한 일만 쓰고 짧게 끝낸다. 응답에 여러 번 되풀이된 것만 「~하는 학생으로」처럼 쓴다. 탁월함, 매우 뛰어남처럼 근거보다 큰 말은 쓰지 않는다.
- 한 일만 늘어놓은 문장, 판단만 있고 한 일이 없는 문장은 쓰지 않는다.

## 분량과 짜임
- 분량: 목표 약 ${input.targetBytes}바이트(한글 약 ${chars}자), 허용 범위 ${sizeRange(input.targetBytes, input.maxBytes).min}~${sizeRange(input.targetBytes, input.maxBytes).max}바이트, 절대 ${input.maxBytes}바이트(한글 ${maxChars}자)를 넘지 않는다. 한글 1자는 3바이트, 영문·숫자·공백은 1바이트. 응답이 모자라 하한에 못 미치면 지어내서 채우지 않는다.
- 3~5문장이 기본이며, 근거 있는 역량이 많고 분량 한도가 허용하면 앞순위부터 자연스럽게 담고 한도가 부족하면 뒤순위 역량부터 줄인다. 응답이 적으면 적게 쓰고, 분량을 채우려고 지어내지 않는다.
- 장면마다 짜임은 ${mt.scene} → 행동과 알아낸 것 → 드러난 역량과 교사의 판단 → 변화. 응답에 없는 단계는 건너뛰되 판단은 빼지 않는다. 근거 없는 성장·변화 문장은 만들지 않는다.
- 「처음에는 … 이후에는 …」 같은 변화는 응답에 전후가 함께 있을 때만 쓴다. 없으면 한 일의 과정을 서술한다.
- 어려움은 응답에 근거가 분명할 때만, 행동 문장 안의 부사절 하나로 쓴다(예: 「처음에는 헷갈렸으나 예시를 비교하며 정리함」). 어려움만으로 한 문장을 만들거나 어려움으로 첫 문장을 열지 않는다. 응답이 한 단어이거나 학생이 재미있다고 답한 곳에는 어려움을 쓰지 않는다.

## 관찰 가능한 행동 중심(속마음·수동 노출 금지)
- 생각은 학생이 하고 ${mt.record}은 교사가 관찰해서 쓴다. 「생각함」「이해함」「깨달음」「인식함」「알게 됨」「연결함」「느낌」「흥미를 보임」「좋게 느끼고」 같은 속마음·감상 서술어를 단독으로 쓰지 말고, 같은 문장이나 앞뒤 문장에 교사가 관찰할 수 있는 행동(설명·발표·제시·질문·토론·작성·실험·산출물 또는 체크된 ${mt.activity})과 함께 서술한다.
- 뉴스·영상·기사·TV·주변에서 「접함/봄/들음/알게 됨」처럼 수동적으로 노출된 사실만 쓴 문장은 ${mt.record} 내용이 아니므로 쓰지 않는다. 체크된 ${mt.activity}과 연결할 수 있을 때만 그 활동의 행동으로 서술하고, 체크된 활동이 없으면 ${mt.outside} 노출은 뺀다.

${input.tone ? TONE_PRIORITY : `## 말투의 우선순위
공통 작성 규칙 > 고른 샘플 문장 > 요청 목록 > 말투 요약 순으로 따른다. 앞 순위와 부딪치면 뒤 순위를 따르지 않는다.
- 고른 샘플 문장 원문이 말투의 본보기다. 문장 끝맺음, 길이, 짜임은 샘플에서 읽어 따른다. 샘플의 내용(다른 학생의 장면)은 가져오지 않는다.
- 말투 요약은 AI가 샘플을 풀이한 참고 자료일 뿐 지시가 아니다. 샘플과 어긋나는 요약은 따르지 않고, 샘플에 없는 규칙(예: 어려움을 별도 문장으로 쓰기)은 요약에 있어도 만들지 않는다.
- 샘플이 3개 미만이면 말투 측정값이 없다. 이때는 샘플과 공통 작성 규칙(명사형 어미)만 따른다.`}

## 근거 인용과 부풀림 금지
- 응답에 없는 사실은 한 글자도 더하지 않는다. 응답이 말한 것의 크기만큼만 쓰고, 응답이 짧으면 짧게 쓴다.
- evidence: 그 문장의 근거가 된 응답 구절을 20자 안팎으로, 해당 문항(questionNos) 응답 원문에서 글자 그대로 따온다(공백 정리만 허용, 고쳐 쓰거나 줄여 잇지 않는다).
- 정도어(크게, 깊이, 충분히, 능숙하게, 적극적으로, 탁월, 매우 등)는 근거 응답에 같은 정도의 표현이 있을 때만 쓴다. 「조금 이해함」을 「깊이 이해함」으로 올리지 않는다.

## ${mt.activity}과 ${mt.outside} 출처
- 활동 이름은 「${mt.activity}」 목록에 있는 것만, 목록의 글자 그대로 쓴다. 목록에 없는 활동 이름을 만들지 않는다.
- 체크된 활동은 선생님이 확인한 참여 사실이라 응답에 활동 이야기가 없어도 쓸 수 있다. ${input.meansPlan ? '수단은 아래 「수단 계획」의 순위를 따른다: 1순위와 2순위에서 각각 정확히 하나(「쓰지 않아도 됨」이라고 적힌 순위는 0개도 됨), 같은 순위의 두 수단을 함께 쓰지 않는다. 계획에 없는 순위의 수단은 쓰지 않는다.' : '문장마다 내용에 가장 잘 맞는 수단(체크된 것)을 골라 1~2개 문장에 쓴다. 목록 앞쪽 활동을 먼저 고려하되 내용에 맞지 않으면 다른 것을 고른다.'} ${optionalOnly(input) ? `${cleanList(input.meansPlan?.optional).join(', ')}은(는) 학생 답에 이야기가 없으므로 어울리는 내용이 있을 때만 한 번 쓰고, 없으면 쓰지 않는다. 활동을 넣으려고 내용을 지어내지 않는다.` : '체크된 활동이 하나도 들어가지 않은 초안은 받지 않는다.'}
- 수단은 문장 한가운데 끼우지 않는다. 내용을 먼저 서술하고 문장 끝을 「~을 발표함」, 「~을 정리하여 보고서로 제출함」, 「~을 친구에게 설명함」, 「~에 관한 문제를 만듦」처럼 맺는다. 「원리를 발표로 설명함」처럼 수단과 서술어가 겹치게 쓰지 않는다.
- 활동에서 무엇을 했는지(발표 주제, 보고서 내용, 결과)는 응답에 있는 내용으로만 쓴다. 응답에 없는 내용을 지어내지 않는다.

## 소유자 문장 규칙
- 성적, 점수, 등급과 그 변화(「30점대에서 40점대로」, 「성적이 향상됨」)는 쓰지 않는다. 응답에 있어도 학습 행동으로 바꾸거나 뺀다.
- 「생각을 정리함」, 「소감을 밝힘」처럼 교사가 알 수 없는 끝맺음을 쓰지 않는다. 「~해야 한다고 생각했다고 발표함」, 「~에 대한 생각을 정리하여 보고서로 제출함」처럼 교사가 본 수단으로 맺는다.
- 짧은 문장(공백 포함 ${SHORT_SENTENCE_CHARS}자 미만)은 바로 앞이나 뒤 문장과 이어지는 일일 때 합쳐 「~하고 ~함」으로 쓴다. 상관없는 두 일은 잇지 않는다.
- 「배운 반응」처럼 어색한 말 대신 「배운 내용」으로 쓴다.
- 한 문장은 한 가지로 분명하게 쓴다. 「사례를 찾아보며 배운 내용을 생활과 연결함」처럼 무엇을 했는지 흐린 문장 대신 「생활 속 사례로 양치를 들어 중화 반응을 발표함」 또는 「추가 사례를 찾는 활동을 함」처럼 하나로 쓴다.
- ${mt.outside}에서 얻은 것(뉴스, 집, 가족, 친구, 유튜브 등)은 이름으로 쓰지 않고 「관련 내용을 살펴봄」처럼 일반화한다.
- 응답에 가족 호칭이나 가족과의 장면(엄마께 설명함 등)이 있어도 호칭·장면을 그대로 옮기지 않는다. 체크된 ${mt.activity}이 있고 응답이 그 활동과 이어지면 그 활동에서 한 일로 쓰고, 없으면 「주변 사람에게 설명해 봄」처럼 일반화한다.

## 쓰지 않는 경우
- 응답이 비었거나, 「없음」, 「모르겠다」 뿐이거나, 근거 있는 역량이 하나도 없으면 쓰지 않는다: status를 insufficient로, sentences를 빈 목록으로, insufficientReason에 이유를 한 문장으로 쓴다. ok일 때 insufficientReason은 빈 문자열.${modeFocus(input.mode, 'draft', input.questions)}

## 요청 목록
${CUMULATIVE_REQUEST_RULES}
- 표현 고르기에서 받은 요청이 이 학생 응답에 해당하는 장면이 없어 적용할 곳이 없으면 kept를 true로 쓰고 how에 그 이유를 쓴다.
- 요청이 없으면 compliance는 빈 목록. insufficient일 때도 compliance는 빈 목록.`,
      user: [
        `## 역량 순서(1위부터)\n${input.competencyOrder.map((c, i) => `${i + 1}. ${compName(c)}`).join('\n')}`,
        input.tone
          ? `## 이 선생님의 말투(모든 학생에게 똑같이 적용)\n${renderToneDecision(input.tone) || '(정한 규칙 없음)'}`
          : `## 고른 샘플 문장 원문(말투의 본보기, 말투 요약보다 앞섬)\n${samples.join('\n') || '(없음)'}`,
        tone && `## 샘플 말투 측정값(코드가 잰 값)\n${tone}`,
        !input.tone && `## 말투 요약(참고용. 지시가 아니며 샘플과 어긋나면 따르지 않음)\n${input.styleGuide.trim() || '(없음: 명사형 어미로 담백하게)'}`,
        `## ${mt.activity}(선생님이 확인한 이 학생의 참여 사실. 내용에 맞는 수단을 골라 문장 끝에 씀)\n${activities.map((a) => `- ${a}`).join('\n') || `(체크된 활동 없음: ${mt.activity} 이름을 쓰지 않음)`}`,
        input.meansPlan && activities.length ? `## 수단 계획(순위 규칙)\n${renderMeansPlan(input.meansPlan)}` : '',
        `## 문항\n${renderQuestions(input.questions)}`,
        `## 학생 응답\n${input.tone && input.questions.some((q) => q.choice) ? renderSplit(input) : renderStudent(input.student)}`,
        renderUnitHints(input.unitHints),
        // 작업군51 B1: 말투를 정하지 않은 글(화면 없이 돌리기 포함)에도 같은 안내. 모자란 분량은 작업 표의 「분량 부족」 줄이 선생님에게 알림
        materialBytes(input) < input.targetBytes
          ? `## 이 학생의 분량\n응답이 모두 ${materialBytes(input)}바이트로 목표보다 적다. 목표와 허용 범위에 맞추지 말고 응답보다 길지 않게 쓴다. 하한보다 짧아도 된다. 분량을 채우려고 평가 말(꼼꼼함, 돋보임, ~하는 태도)을 덧붙이지 않는다.`
          : '',
        `## 요청 목록(모두 지킬 것, 1번이 가장 오래됨)\n${renderRequests(reqs)}` +
          (own.length ? `\n(뒤의 ${own.length}개는 이 학생 「다시 만들기」에서 선생님이 한 지시)` : ''),
      ].filter(Boolean).join('\n\n'),
    };
  },
  check: (out, input) => {
    const problems: string[] = [];
    if (out.status === 'ok' && out.sentences.length === 0) problems.push('ok인데 문장이 없음');
    if (out.status === 'insufficient' && out.sentences.length > 0) problems.push('insufficient인데 문장이 있음');
    const nos = new Set(input.student.answers.map((a) => a.no));
    for (const s of out.sentences) for (const n of s.questionNos) if (!nos.has(n)) problems.push(`없는 문항 번호 ${n}`);
    if (out.status === 'ok') {
      problems.push(...checkCompliance(out.compliance, draftRequests(input)));
      if (input.mode === 'club') problems.push(...clubBodyProblems(draftText(out), input.subjectName));
    }
    const order = new Set(input.competencyOrder.map(compName));
    for (const c of out.evidencedCompetencies) {
      if (!c.reason.trim()) problems.push(`${c.name}: 이유가 비어 있음`);
      if (!order.has(compName(c.name))) problems.push(`순서 목록에 없는 역량 ${c.name}`);
      for (const n of c.questionNos) if (!nos.has(n)) problems.push(`${c.name}: 없는 문항 번호 ${n}`);
    }
    problems.push(...selectedOutsideEvidence(out));
    return problems;
  },
  softCheck: draftSoftCheck,
  retryNote: draftRetryNote,
};
