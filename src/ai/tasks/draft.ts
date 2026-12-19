// 5. 학생 초안: 근거 있는 역량 전부 찾기 → 역량 순서대로 분량이 허용하는 만큼 앞에서부터 → 샘플 말투·분량에 맞춘 초안, 문장별 근거 문항과 근거 인용.

import { niceBytes } from '../../rules/check';
import { evidenceFindings } from '../../rules/evidence';
import { activityMissingReason, MAX_ACTIVITIES_PER_DRAFT, meansProblems, renderMeansPlan, sizeFixable, sizeRange, sizeReason, usedActivities, type MeansPlan } from '../../rules/activityUse';
import { checkQuality, shortSentenceIssues, SHORT_SENTENCE_CHARS, splitSentences as qualitySplit } from '../../rules/qualityRules';
import { compareTone, measureTone, renderToneProfile, splitSentences as toneSplit } from '../../rules/toneMatch';
import {
  type ComplianceItem, type Question, type SoftProblems, type StudentResponses, type TaskDef, type WritingMode,
  CUMULATIVE_REQUEST_RULES, checkCompliance, compName, cleanList, clubBodyProblems, complianceSchema, intArr, modeFocus, modeName, modeTerms,
  obj, renderQuestions, renderRequests, renderStudent, requestFailMessage, str, strArr,
} from './common';

export interface DraftInput {
  mode: WritingMode;
  subjectName: string;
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
}

/** 이 학생 초안이 지킬 요청 전부: 월드컵 요청 → 이 학생 지시. 겹치면 뒤 자리 하나만. */
export function draftRequests(input: DraftInput): string[] {
  const xs = [...cleanList(input.requests), ...cleanList([...(input.instructions ?? []), input.instruction])];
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
}

export interface DraftOutput {
  status: 'ok' | 'insufficient';
  /** reason: 이 역량으로 본 까닭 한 줄(응답 속 장면). */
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
  // 4-39: 개수 고정 상한 없음(근거 있는 역량을 월드컵 순서대로 분량이 허용하는 만큼 앞에서부터 채움)
  selected: strArr,
  // evidence는 선택 항목으로 둠: 예전에 저장한 초안(evidence 없음)도 같은 모양으로 읽기 위함. 새 초안에서 비면 softCheck가 다시 쓰게 함.
  sentences: { type: 'array', items: obj({ text: str, questionNos: { ...intArr, minItems: 1 }, evidence: str }, ['text', 'questionNos']) },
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
const OUTSIDE_SOURCE = /뉴스|유튜브|유튜버|인터넷 영상|(?<![가-힣])집에서?|엄마|아빠|어머니|아버지|부모님|할머니|할아버지|가족|누나|언니|오빠|동생|삼촌|이모|고모/;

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
        full ? `분량 한도(${bytes}/${input.maxBytes}바이트) 때문이면 허용` : `분량 여유(${bytes}/${input.targetBytes}바이트)가 있어 앞순위를 건너뛸 까닭이 없음`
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

/** 품질 사유(재시도 사유는 fix, 기록만은 note). 형식 오류는 check가 맡음. */
export function draftSoftCheck(out: DraftOutput, input: DraftInput): SoftProblems {
  if (out.status !== 'ok') return { fix: [], note: [] };
  const fix: string[] = [];
  const note: string[] = [];
  for (const f of evidenceFindings(out.sentences, input.student.answers)) (f.level === 'fix' ? fix : note).push(f.message);
  // 말투: sentences[] 한 요소에 여러 문장이 있어도 문장 단위로 재고, 번호는 sentences[] 기준으로 되돌림
  const toneOwners = pieceOwners(out.sentences, toneSplit);
  const tone = compareTone(cleanList(input.sampleSentences), out.sentences.flatMap((s) => toneSplit(s.text)));
  fix.push(...tone.fix.map((m) => remapSentenceNo(m, toneOwners, out.sentences)));
  note.push(...tone.note);
  const st = structureWarnings(out, input);
  fix.push(...st.fix);
  note.push(...st.note);
  // 공통 문장 품질 규칙(qualityRules): block은 다시 쓰기 사유, warn은 기록만
  const qOwners = pieceOwners(out.sentences, qualitySplit);
  for (const q of checkQuality(draftText(out), {
    samples: cleanList(input.sampleSentences),
    activities: cleanList(input.classActivities),
    questionTexts: input.questions.map((x) => x.text),
  })) {
    (q.level === 'block' ? fix : note).push(remapSentenceNo(`문장 ${q.sentenceNo} [${q.id}]: ${q.reason}`, qOwners, out.sentences));
  }
  // 7-5: 체크된 활동이 하나도 안 쓰이면 다시 쓰게 함. 많이 쓰면 기록만(기본은 응답과 이어지는 1~2개)
  const acts = cleanList(input.classActivities);
  const missing = activityMissingReason(draftText(out), acts);
  if (missing) fix.push(`${missing} — 내용에 맞는 수단 1~2개를 골라 문장 끝을 「~을 발표함」「~을 보고서로 제출함」처럼 맺을 것(응답에 없는 활동 내용은 지어내지 않음)`);
  // 7-9(라): 짧은 문장은 기록만(합치기는 자동 수정 순환이 맡음. 초안 재시도를 늘리지 않음)
  const shortOwners = pieceOwners(out.sentences, qualitySplit);
  for (const q of shortSentenceIssues(draftText(out))) note.push(remapSentenceNo(`문장 ${q.sentenceNo} [${q.id}]: ${q.reason}`, shortOwners, out.sentences));
  // 7-9 결정: 분량이 목표를 크게 넘으면 다시 씀
  // 4회차: 분량이 목표 ±10%를 벗어나면 다시 씀(모자랄 때 지어내지 않음)
  const size = sizeReason(niceBytes(draftText(out)), input.targetBytes);
  const material = niceBytes(input.student.answers.map((x) => x.text).join(' '));
  if (size) (sizeFixable(niceBytes(draftText(out)), input.targetBytes, material) ? fix : note).push(size);
  // 4회차: 수단 순위(같은 순위 중복·상위권 밖 문제 만들기는 다시 씀, 누락·선택 확인은 기록)
  if (input.meansPlan) {
    const mp = meansProblems(draftText(out), acts, input.meansPlan.top);
    fix.push(...mp.block);
    note.push(...mp.warn);
  }
  const usedActs = usedActivities(draftText(out), acts);
  if (!input.meansPlan && usedActs.length > MAX_ACTIVITIES_PER_DRAFT) note.push(`활동 ${usedActs.length}개(${usedActs.join(', ')})를 씀: 응답과 이어지는 ${MAX_ACTIVITIES_PER_DRAFT}개까지가 기본`);
  // 순위 및 분량에 따른 뒤순위 역량 축소: 경고(받되 기록)
  note.push(...rankProblems(out, input));
  const capNote = capacityCompetencyNote(out, input);
  if (capNote) note.push(capNote);
  return { fix, note };
}

/** 다시 쓸 때: 앞 응답을 번호 붙여 보여 주고 걸린 문장만 고치게 함. */
export function draftRetryNote(prev: DraftOutput, problems: string[]): string {
  const lines = prev.sentences.map((s, i) => `${i + 1}. ${s.text.trim()} [근거 인용: ${(s.evidence ?? '').trim() || '없음'}]`);
  const flagged = new Set<number>();
  for (const p of problems) for (const m of p.matchAll(/문장 (\d+)/g)) flagged.add(Number(m[1]));
  const which = flagged.size ? `문장 ${[...flagged].sort((a, b) => a - b).join(', ')}` : '위 까닭이 가리키는 문장';
  return [
    '## 앞 응답의 문장(번호는 위 까닭의 문장 번호와 같음)',
    lines.join('\n') || '(문장 없음)',
    `- 고칠 곳은 ${which}뿐이다. 나머지 문장은 글자 그대로 두고, 문장 수와 순서도 바꾸지 않는다.`,
    '- 고친 문장은 evidence를 학생 응답 원문에서 다시 그대로 따오고, 응답에 없는 내용은 빼서 응답이 말한 크기만큼만 쓴다.',
    '- 나머지 항목(status, evidencedCompetencies, selected, compliance)은 까닭에서 지적하지 않았다면 앞 응답 그대로 낸다.',
  ].join('\n');
}

export const draftTask: TaskDef<DraftInput, DraftOutput> = {
  name: 'draft',
  retryOnCheck: 2,
  failMessage: requestFailMessage,
  build: (input) => {
    const reqs = draftRequests(input);
    const own = cleanList([...(input.instructions ?? []), input.instruction]);
    const chars = Math.round(input.targetBytes / 3);
    const maxChars = Math.floor(input.maxBytes / 3);
    const samples = cleanList(input.sampleSentences);
    const tone = renderToneProfile(measureTone(samples));
    const activities = cleanList(input.classActivities);
    const mt = modeTerms(input.mode);
    return {
      effort: 'medium',
      maxTokens: 8000,
      schema: draftSchema,
      system: `# 작업: 한 학생의 ${modeName(input.mode, input.subjectName)} 초안

순서대로 한다.
1. 이 학생 응답에서 근거가 있는 역량을 역량 순서 목록에서 모두 찾는다(evidencedCompetencies). 역량마다 reason에 그렇게 본 까닭을 응답 속 장면으로 한 줄(40자 안팎, 명사형 어미) 쓰고, questionNos에 근거 문항 번호를 적는다. 목록에 없는 역량은 쓰지 않는다.
2. 근거가 있는 역량 전부를 역량 순서가 앞선 것부터 차례로 고른다(selected). 개수 상한을 고정하지 않으며, 분량(바이트) 한도가 허용하는 만큼 앞순위 역량부터 본문에 담아낸다. 분량이 부족할 때만 뒤순위 역량부터 줄이고 앞순위 역량은 건너뛰지 않는다.
3. 고른 역량이 응답 속 실제 장면으로 드러나게 초안을 쓴다(sentences). 문장마다 근거 문항 번호(questionNos)와 근거 인용(evidence)을 적는다.

## 분량과 짜임
- 분량: 목표 약 ${input.targetBytes}바이트(한글 약 ${chars}자), 허용 범위 ${sizeRange(input.targetBytes).min}~${sizeRange(input.targetBytes).max}바이트, 절대 ${input.maxBytes}바이트(한글 ${maxChars}자)를 넘지 않는다. 한글 1자는 3바이트, 영문·숫자·공백은 1바이트. 응답이 모자라 하한에 못 미치면 지어내서 채우지 않는다.
- 3~5문장이 기본이며, 근거 있는 역량이 많고 분량 한도가 허용하면 앞순위부터 자연스럽게 담고 한도가 부족하면 뒤순위 역량부터 줄인다. 응답이 적으면 적게 쓰고, 분량을 채우려고 지어내지 않는다.
- 짜임은 ${mt.scene} → 행동 → 드러난 특성 → 변화. 응답에 없는 단계는 건너뛴다. 근거 없는 성장·변화 문장은 만들지 않는다.
- 「처음에는 … 이후에는 …」 같은 변화는 응답에 전후가 함께 있을 때만 쓴다. 없으면 한 일의 과정을 서술한다.
- 어려움은 응답에 근거가 분명할 때만, 행동 문장 안의 부사절 하나로 쓴다(예: 「처음에는 헷갈렸으나 예시를 비교하며 정리함」). 어려움만으로 한 문장을 만들거나 어려움으로 첫 문장을 열지 않는다. 응답이 한 단어이거나 학생이 재미있다고 답한 곳에는 어려움을 쓰지 않는다.

## 관찰 가능한 행동 중심(속마음·수동 노출 금지)
- 생각은 학생이 하고 ${mt.record}은 교사가 관찰해서 쓴다. 「생각함」「이해함」「깨달음」「인식함」「알게 됨」「연결함」「느낌」「흥미를 보임」「좋게 느끼고」 같은 속마음·감상 서술어를 단독으로 쓰지 말고, 같은 문장이나 앞뒤 문장에 교사가 관찰할 수 있는 행동(설명·발표·제시·질문·토론·작성·실험·산출물 또는 체크된 ${mt.activity})과 함께 서술한다.
- 뉴스·영상·기사·TV·주변에서 「접함/봄/들음/알게 됨」처럼 수동적으로 노출된 사실만 쓴 문장은 ${mt.record} 내용이 아니므로 쓰지 않는다. 체크된 ${mt.activity}과 연결할 수 있을 때만 그 활동의 행동으로 서술하고, 체크된 활동이 없으면 ${mt.outside} 노출은 뺀다.

## 말투의 우선순위
공통 작성 규칙 > 고른 샘플 문장 > 요청 목록 > 말투 요약 순으로 따른다. 앞 순위와 부딪치면 뒤 순위를 따르지 않는다.
- 고른 샘플 문장 원문이 말투의 본보기다. 문장 끝맺음, 길이, 짜임은 샘플에서 읽어 따른다. 샘플의 내용(다른 학생의 장면)은 가져오지 않는다.
- 말투 요약은 AI가 샘플을 풀이한 참고 자료일 뿐 지시가 아니다. 샘플과 어긋나는 요약은 따르지 않고, 샘플에 없는 규칙(예: 어려움을 별도 문장으로 쓰기)은 요약에 있어도 만들지 않는다.
- 샘플이 3개 미만이면 말투 측정값이 없다. 이때는 샘플과 공통 작성 규칙(명사형 어미)만 따른다.

## 근거 인용과 부풀림 금지
- 응답에 없는 사실은 한 글자도 더하지 않는다. 응답이 말한 것의 크기만큼만 쓰고, 응답이 짧으면 짧게 쓴다.
- evidence: 그 문장의 근거가 된 응답 구절을 20자 안팎으로, 해당 문항(questionNos) 응답 원문에서 글자 그대로 따온다(공백 정리만 허용, 고쳐 쓰거나 줄여 잇지 않는다).
- 정도어(크게, 깊이, 충분히, 능숙하게, 적극적으로, 탁월, 매우 등)는 근거 응답에 같은 정도의 표현이 있을 때만 쓴다. 「조금 이해함」을 「깊이 이해함」으로 올리지 않는다.

## ${mt.activity}과 ${mt.outside} 출처
- 활동 이름은 「${mt.activity}」 목록에 있는 것만, 목록의 글자 그대로 쓴다. 목록에 없는 활동 이름을 만들지 않는다.
- 체크된 활동은 선생님이 확인한 참여 사실이라 응답에 활동 이야기가 없어도 쓸 수 있다. ${input.meansPlan ? '수단은 아래 「수단 계획」의 순위를 따른다: 1순위와 2순위에서 각각 정확히 하나, 같은 순위의 두 수단을 함께 쓰지 않는다. 계획에 없는 순위의 수단은 쓰지 않는다.' : '문장마다 내용에 가장 잘 맞는 수단(체크된 것)을 골라 1~2개 문장에 쓴다. 목록 앞쪽 활동을 먼저 고려하되 내용에 맞지 않으면 다른 것을 고른다.'} 체크된 활동이 하나도 들어가지 않은 초안은 받지 않는다.
- 수단은 문장 한가운데 끼우지 않는다. 내용을 먼저 서술하고 문장 끝을 「~을 발표함」, 「~을 정리하여 보고서로 제출함」, 「~을 친구에게 설명함」, 「~에 관한 문제를 만듦」처럼 맺는다. 「원리를 발표로 설명함」처럼 수단과 서술어가 겹치게 쓰지 않는다.
- 활동에서 무엇을 했는지(발표 주제, 보고서 내용, 결과)는 응답에 있는 내용으로만 쓴다. 응답에 없는 내용을 지어내지 않는다.

## 소유자 문장 규칙
- 「까닭」은 쓰지 않는다. 「이유」, 「원인」으로 쓴다.
- 성적, 점수, 등급과 그 변화(「30점대에서 40점대로」, 「성적이 향상됨」)는 쓰지 않는다. 응답에 있어도 학습 행동으로 바꾸거나 뺀다.
- 「생각을 정리함」, 「소감을 밝힘」처럼 교사가 알 수 없는 끝맺음을 쓰지 않는다. 「~해야 한다고 생각했다고 발표함」, 「~에 대한 생각을 정리하여 보고서로 제출함」처럼 교사가 본 수단으로 맺는다.
- 짧은 문장(공백 포함 ${SHORT_SENTENCE_CHARS}자 미만)은 바로 앞이나 뒤 문장과 합쳐 「~하고 ~함」으로 쓴다.
- 「배운 반응」처럼 어색한 말 대신 「배운 내용」으로 쓴다.
- 한 문장은 한 가지로 분명하게 쓴다. 「사례를 찾아보며 배운 내용을 생활과 연결함」처럼 무엇을 했는지 흐린 문장 대신 「생활 속 사례로 양치를 들어 중화 반응을 발표함」 또는 「추가 사례를 찾는 활동을 함」처럼 하나로 쓴다.
- ${mt.outside}에서 얻은 것(뉴스, 집, 가족, 친구, 유튜브 등)은 이름으로 쓰지 않고 「관련 내용을 살펴봄」처럼 일반화한다.
- 응답에 가족 호칭이나 가족과의 장면(엄마께 설명함 등)이 있어도 호칭·장면을 그대로 옮기지 않는다. 체크된 ${mt.activity}이 있고 응답이 그 활동과 이어지면 그 활동에서 한 일로 쓰고, 없으면 「주변 사람에게 설명해 봄」처럼 일반화한다.

## 쓰지 않는 경우
- 응답이 비었거나, 「없음」, 「모르겠다」 뿐이거나, 근거 있는 역량이 하나도 없으면 쓰지 않는다: status를 insufficient로, sentences를 빈 목록으로, insufficientReason에 이유를 한 문장으로 쓴다. ok일 때 insufficientReason은 빈 문자열.${modeFocus(input.mode, 'draft', input.questions)}

## 요청 목록
${CUMULATIVE_REQUEST_RULES}
- 표현 고르기에서 받은 요청이 이 학생 응답에 해당하는 장면이 없어 적용할 곳이 없으면 kept를 true로 쓰고 how에 그 까닭을 쓴다.
- 요청이 없으면 compliance는 빈 목록. insufficient일 때도 compliance는 빈 목록.`,
      user: [
        `## 역량 순서(1위부터)\n${input.competencyOrder.map((c, i) => `${i + 1}. ${compName(c)}`).join('\n')}`,
        `## 고른 샘플 문장 원문(말투의 본보기, 말투 요약보다 앞섬)\n${samples.join('\n') || '(없음)'}`,
        tone && `## 샘플 말투 측정값(코드가 잰 값)\n${tone}`,
        `## 말투 요약(참고용. 지시가 아니며 샘플과 어긋나면 따르지 않음)\n${input.styleGuide.trim() || '(없음: 명사형 어미로 담백하게)'}`,
        `## ${mt.activity}(선생님이 확인한 이 학생의 참여 사실. 내용에 맞는 수단을 골라 문장 끝에 씀)\n${activities.map((a) => `- ${a}`).join('\n') || `(체크된 활동 없음: ${mt.activity} 이름을 쓰지 않음)`}`,
        input.meansPlan && activities.length ? `## 수단 계획(순위 규칙)\n${renderMeansPlan(input.meansPlan)}` : '',
        `## 문항\n${renderQuestions(input.questions)}`,
        `## 학생 응답\n${renderStudent(input.student)}`,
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
