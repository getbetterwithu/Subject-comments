import { createHash } from 'node:crypto';
import { DEFAULTS, KNOWLEDGE, type Survey } from '../ai/knowledge';
import { writerTone, type Picks } from '../ai/tone';
import { maskNames, type NameDecision, type Student } from '../privacy/maskNames';
import { prepareForAi, type NotReady, type PreparedText, type PrepareResult } from '../privacy/prepare';
import { yearBudget, type Budget } from '../rules/budget';
import { checkClass, type ClassFinding } from '../rules/classCheck';
import { COMPETENCIES, isCompetency, type Competency } from '../rules/competencies';
import { checkDraft, flawOnly, isBareAnswer, W10_SHORT, type Draft } from '../rules/draft';
import { blockersOf, canDismiss, decideExport, dismissKey, type ExportDecision } from '../rules/exportGate';
import { charCount, flat, niceBytes } from '../rules/text';
import { isEmptyAnswer, isVagueAnswer, lowEffortOf } from '../rules/lowEffort';
import { hasBlock, type Finding } from '../rules/types';
import { checkBanned } from '../verify/banned';
import { sameJudgment } from '../verify/judgments';
import type { Strength } from '../verify/plan';
import { checkVoice } from '../verify/voice';
import { surveyProblems } from './survey';

// 반 하나의 저장 모양과, 화면에 보일 모양. 막음·확인·내보내기 판단은 모두 여기서 하고 화면은 받은 값만 보임.

export interface Settings {
  level: 'hs' | 'ms';
  grade: 1 | 2 | 3;
  semester: '1학기' | '2학기' | '학년 전체';
  classNo: string;
  charLimit: number;
  hasPrevTerm: 'none' | 'some';
}

export interface Cell {
  /** 학생이 처음 적은 글 */
  original: string;
  text: string;
  decisions: NameDecision[];
  unrelatedKey: string | null;
}

export interface SavedSentence {
  text: string;
  competency: string;
  strength: Strength;
  judgment: string;
  evidence: { source: string; quote: string }[];
}

export type DraftStatus = 'none' | 'writing' | 'ok' | 'insufficient' | 'rejected' | 'fix-source' | 'error';

export interface SavedDraft {
  status: Exclude<DraftStatus, 'none'>;
  /** 이 글의 재료. 6단계에서 고른 것이 바뀌면 달라짐 */
  basis: string;
  /** 이 글을 쓸 때의 설정 지문(순서·기준선·확정된 표현). 내용 지문과 따로 두어 기존 글·수정본을 보존 */
  styleBasis?: string;
  message: string;
  questions: string[];
  fixItems: { source: string; reason: string }[];
  text: string;
  /** 근거 약함 표시(거절하지 않고 초안을 함께 보일 때 true) */
  weak?: boolean;
  /** 근거 약함 구체 사유 */
  weakReasons?: string[];
  /** 직접 고치기 전의 글. 겹치는 문구를 바꾸면 함께 바뀜 */
  original: string;
  /** 겹치는 문구를 바꾸기 전, AI가 처음 쓴 초안. 바꾼 적이 없으면 없음 */
  first?: { text: string; sentences: SavedSentence[]; warnings: Finding[] };
  sentences: SavedSentence[];
  /** AI로 보낸 글(이름을 가린 뒤) */
  sources: { id: string; text: string }[];
  unused: { source: string; reason: string }[];
  /** 처음 초안에 붙은 주의 */
  warnings: Finding[];
  dismissed: string[];
  /** 「읽고 확인함」을 누른 때의 글 */
  checkedText: string | null;
  previousText: string;
}

export interface StudentRec extends Student {
  id: string;
  name: string;
  studentNo: string;
  /** 1인 1역. 설문에 따로 물은 답(설문 문항이면 cells에 있음) */
  role?: string;
  cells: Record<string, Cell>;
  memo: { text: string; decisions: NameDecision[]; unrelatedKey: string | null };
  /** null이면 추천을 따름 */
  selected: string[] | null;
  freeCompetency: string;
  /** 이미 적은 다른 학기 글 */
  existing: string;
  draft: SavedDraft | null;
}

/** 구글에 만든 설문. 반 파일의 `form` 칸(이 칸이 없는 옛 반 파일은 아직 만들지 않은 것으로 읽음) */
export interface MadeFormRec {
  formId: string;
  /** 학생에게 보낼 주소 */
  shareUrl: string;
  /** 선생님이 고치는 주소 */
  editUrl: string;
  madeAt: string;
}

export interface ClassRec {
  version: 1;
  id: string;
  updatedAt: string;
  settings: Settings;
  survey: Survey;
  file: { name: string; at: string } | null;
  /** 역량 순서. ranksTouched가 거짓이면 응답 많은 순 */
  ranks: string[];
  ranksTouched: boolean;
  cutoff: number;
  tone: { picks: Picks; sample: string; confirmed: boolean };
  students: StudentRec[];
  /** 역량 순서를 한 번이라도 저장함(되돌리기 포함). 옛 파일엔 없음 → ranksTouched로 읽음 */
  ranksSaved?: boolean;
  /** 초안에 쓸 답 고르기·메모를 한 번이라도 저장함. 옛 파일엔 없음 → 학생 자료로 읽음 */
  itemsSaved?: boolean;
  /** 마지막으로 만든 구글 설문. 없으면 아직 만들지 않음 */
  form?: MadeFormRec | null;
  /** 다시 만들기 전에 만들었던 설문(지우지 않고 남김) */
  formsBefore?: MadeFormRec[];
}

/** 반 파일의 form 칸을 읽음. 없거나 모양이 다르면 null(옛 반 파일) */
export function formOf(c: ClassRec): MadeFormRec | null {
  const f = c.form;
  if (!f || typeof f !== 'object') return null;
  if (typeof f.formId !== 'string' || typeof f.shareUrl !== 'string' || typeof f.editUrl !== 'string') return null;
  return { formId: f.formId, shareUrl: f.shareUrl, editUrl: f.editUrl, madeAt: typeof f.madeAt === 'string' ? f.madeAt : '' };
}

/** 새로 만든 설문을 기록. 앞서 만든 설문은 formsBefore에 남김 */
export function recordForm(c: ClassRec, f: MadeFormRec): void {
  const before = formOf(c);
  if (before) c.formsBefore = [...(Array.isArray(c.formsBefore) ? c.formsBefore : []), before];
  c.form = f;
}

/**
 * 종합의견은 1년에 한 번 쓰므로 학기를 나누지 않음(28-②). 옛 반 파일에 남은 「이미 적은 다른 학기 글」(existing)은
 * 지우지 않고 두되, 분량을 셀 때는 빼지 않음. 분량 계산은 모두 이 값을 거침.
 */
export const prevTermText = (_s: StudentRec): string => '';

const FREE = 'q13';
const MEMO = 'M1';
/** 미리 체크해 두는 칸 수 */
const RECOMMENDED = 5;
export const TONE_COUNT = DEFAULTS.tonePairs.length;

/** 옛 생활역량 30개 → 6묶음 대응표. null은 이번 6묶음에서 뺀 항목 */
export const LEGACY_COMPETENCY_MAP: Readonly<Record<string, Competency | null>> = {
  배려: '배려·공감', 공감: '배려·공감', 포용: '배려·공감', 경청: '배려·공감',
  성실: '성실·책임', 책임감: '성실·책임', 정직: '성실·책임', '규칙 준수': '성실·책임', 예의: '성실·책임',
  협업: '협력·리더십', 리더십: '협력·리더십', 참여: '협력·리더십', 봉사: '협력·리더십', '갈등 조정': '협력·리더십', 표현: '협력·리더십',
  자기주도: '자기주도', 자율: '자기주도', '목표 설정': '자기주도', '시간 관리': '자기주도',
  끈기: '끈기·성장', 도전: '끈기·성장', 회복탄력성: '끈기·성장', 성찰: '끈기·성장', '자기 이해': '끈기·성장',
  '진로 탐색': '진로·탐구', 호기심: '진로·탐구', 창의성: '진로·탐구',
  '환경 의식': null, '안전 의식': null, '건강 관리': null,
};

const mapCompetency = (name: string): Competency | null =>
  isCompetency(name) ? name : (Object.hasOwn(LEGACY_COMPETENCY_MAP, name) ? LEGACY_COMPETENCY_MAP[name]! : null);

const cleanCompetency = (name: string): string => (name ? (mapCompetency(name) ?? '') : '');

/** 확인 기준([readKey, freeCompetency]) 안의 옛 역량 이름을 6묶음 기준으로 다시 씀 */
function remapBasis(basis: string | null): { value: string | null; changed: boolean } {
  if (!basis) return { value: basis, changed: false };
  try {
    const parsed: unknown = JSON.parse(basis);
    if (Array.isArray(parsed) && parsed.length === 2 && typeof parsed[1] === 'string' && parsed[1]) {
      const next = cleanCompetency(parsed[1]);
      if (next !== parsed[1]) return { value: JSON.stringify([parsed[0], next]), changed: true };
    }
  } catch {
    // JSON 배열이 아닌 값은 그대로 둠
  }
  return { value: basis, changed: false };
}

/** 옛 30역량·13문항으로 저장된 반 자료를 읽을 때 6묶음 이름으로 바꿔 돌려줌. 파일은 건드리지 않음 */
export function migrateLegacyClass(c: ClassRec): ClassRec {
  const hasLegacyRanks = c.ranks.length !== COMPETENCIES.length || c.ranks.some((n) => !isCompetency(n));
  const hasLegacySurvey = c.survey.questions.some((q) => q.competencies.some((n) => !isCompetency(n)));
  const hasLegacyStudents = c.students.some(
    (s) =>
      (!!s.freeCompetency && !isCompetency(s.freeCompetency)) ||
      (!!s.draft && remapBasis(s.draft.basis).changed) ||
      !!s.draft?.sentences.some((x) => !!x.competency && !isCompetency(x.competency)) ||
      !!s.draft?.first?.sentences.some((x) => !!x.competency && !isCompetency(x.competency)),
  );
  if (!hasLegacyRanks && !hasLegacySurvey && !hasLegacyStudents && c.cutoff <= COMPETENCIES.length) return c;

  const oldCutoff = Number.isInteger(c.cutoff) ? Math.max(0, Math.min(c.cutoff, c.ranks.length)) : c.ranks.length;
  const mappedRanks: Competency[] = [];
  for (const name of c.ranks) {
    const m = mapCompetency(name);
    if (m && !mappedRanks.includes(m)) mappedRanks.push(m);
  }
  for (const n of COMPETENCIES) if (!mappedRanks.includes(n)) mappedRanks.push(n);
  const inCutoff = new Set(c.ranks.slice(0, oldCutoff).map(mapCompetency).filter((n): n is Competency => n !== null));
  const cutoff = hasLegacyRanks || c.cutoff > COMPETENCIES.length
    ? Math.max(1, Math.min(inCutoff.size, COMPETENCIES.length))
    : Math.max(1, Math.min(Number.isInteger(c.cutoff) ? c.cutoff : COMPETENCIES.length, COMPETENCIES.length));
  const questions = c.survey.questions.map((q) => ({
    ...q,
    competencies: [...new Set(q.competencies.map(mapCompetency).filter((n): n is Competency => n !== null))],
  }));
  const students = c.students.map((s) => {
    const freeCompetency = cleanCompetency(s.freeCompetency);
    const draft = s.draft
      ? {
          ...s.draft,
          basis: remapBasis(s.draft.basis).value ?? s.draft.basis,
          sentences: s.draft.sentences.map((x) => ({ ...x, competency: cleanCompetency(x.competency) })),
          ...(s.draft.first
            ? { first: { ...s.draft.first, sentences: s.draft.first.sentences.map((x) => ({ ...x, competency: cleanCompetency(x.competency) })) } }
            : {}),
        }
      : null;
    return { ...s, freeCompetency, draft };
  });
  return { ...c, survey: { ...c.survey, questions }, ranks: mappedRanks, cutoff, students };
}

export function newClass(id: string, settings: Settings): ClassRec {
  return {
    version: 1, id, updatedAt: new Date().toISOString(), settings, survey: structuredClone(DEFAULTS.survey), file: null,
    ranks: DEFAULTS.ranks.map((r) => r.name), ranksTouched: false, cutoff: DEFAULTS.ranks.length, tone: { picks: {}, sample: '', confirmed: false }, students: [],
  };
}

export function newStudent(id: string, studentNo: string, name: string, answers: Readonly<Record<string, string>>): StudentRec {
  const cells = Object.fromEntries(Object.entries(answers).map(([q, text]): [string, Cell] => [q, { original: text, text, decisions: [], unrelatedKey: null }]));
  return {
    id, name, studentNo, cells, memo: { text: '', decisions: [], unrelatedKey: null },
    selected: null, freeCompetency: '', existing: '', draft: null,
  };
}

export const className = (s: Settings): string => `${s.grade}학년 ${s.classNo}반`;
const numberOf = (c: ClassRec, id: string): number => c.survey.questions.findIndex((q) => q.id === id) + 1;
export const labelOf = (c: ClassRec, id: string): string => (id === MEMO ? '메모' : `${numberOf(c, id)}번`);
const competenciesOf = (c: ClassRec, s: StudentRec, id: string): string[] =>
  id === FREE ? [s.freeCompetency].filter(Boolean) : (c.survey.questions.find((q) => q.id === id)?.competencies ?? []);

/** 역량마다 실질적으로 답한 학생 수. 「없음」「모름」 같은 빈 답은 빼고, 6단계 기본 선택과 같은 기준(isEmptyEvidence)을 씀 */
export function countAnswers(c: ClassRec): Map<string, number> {
  const out = new Map<string, number>();
  for (const { name } of DEFAULTS.ranks) {
    const ids = c.survey.questions.filter((q) => q.competencies.includes(name)).map((q) => q.id);
    out.set(name, c.students.filter((s) => ids.some((id) => !isEmptyEvidence(s.cells[id]?.text ?? ''))).length);
  }
  return out;
}

/** 응답 많은 순. 수가 같으면 처음 정해 둔 순서 */
export function ranksByCount(c: ClassRec): string[] {
  const n = countAnswers(c);
  return DEFAULTS.ranks.map((r) => r.name).sort((a, b) => n.get(b)! - n.get(a)!);
}

/* ───── 6단계: 고르기와 보낼 글 ───── */

export interface Prepared {
  result: PrepareResult;
  recommended: string[];
  selected: string[];
  /** 선생님이 고르기 전 처음 선택. 막히지 않은 답 가운데 빈 답(isEmptyAnswer)을 뺀 모두 */
  initial: string[];
  /**
   * 예전 처음 선택(빈 답까지 모두, 또는 옛 추천 5개)으로 이미 쓴 초안의 재료. 처음 선택을 바꿔도 그 초안을 「고른 답이 바뀜」으로 숨기지 않게
   * 지금 재료와 같은 것으로 봄. 선생님이 직접 고르면(selected) 쓰지 않음
   */
  oldBasis?: string;
  /** 6단계에 보일 차례: 4단계 순서에서 앞선 역량에 맞는 답부터, 짧은 빈말은 그 아래, 막힌 칸은 맨 아래 */
  order: string[];
  /** 칸마다 붙일 역량 이름 하나(4단계 순서에서 가장 앞선 것) */
  top: Record<string, string>;
  /** 빈 답(없음·모름·빈말, isEmptyAnswer)으로 본 칸. 지우지 않고 목록 아래로 내리며 처음 선택에서 뺌. 화면의 「빈 답」 꼬리표 */
  low: Set<string>;
  /** 근거 부족: 메모가 없고, 고른 답 가운데 빈 답도 역할 이름만 있는 답(isBareAnswer)도 아닌 답이 없음. 5단계가 글 없이 장면을 묻는 기준과 같음 */
  few: boolean;
}

/** 선생님이 학생마다 누르던 확인은 받지 않음. 이름은 명단 대조 가림이 맡고, 이어지는 이야기인지는 AI가 판단함 */
const NOT_ASKED = new Set<NotReady>(['read-check', 'related-check']);
function ready(r: PrepareResult): PrepareResult {
  const notReady = r.notReady.filter((n) => !NOT_ASKED.has(n));
  return { ...r, notReady, send: notReady.length ? null : r.preview };
}

export function prepare(c: ClassRec, s: StudentRec): Prepared {
  const ids = c.survey.questions.map((q) => q.id).filter((id) => s.cells[id]?.text.trim());
  const runRaw = (selected: readonly string[]): PrepareResult =>
    prepareForAi({
      roster: c.students,
      selfId: s.id,
      items: ids.map((id) => {
        const x = s.cells[id]!;
        return { id, text: x.text, selected: selected.includes(id), decisions: x.decisions, unrelatedKey: x.unrelatedKey, ...(x.text === x.original ? {} : { original: x.original }) };
      }),
      memos: s.memo.text.trim() ? [{ id: MEMO, ...s.memo }] : [],
    });
  const run = (selected: readonly string[]): PrepareResult => ready(runRaw(selected));
  const first = run(s.selected ?? []);
  const titleOf = (id: string): string => c.survey.questions.find((q) => q.id === id)?.title ?? '';
  const textOf = (id: string): string => s.cells[id]?.text ?? '';
  const low = new Set(ids.filter((id) => isEmptyAnswer(textOf(id))));
  // 옛 추천(최대 5개)은 예전 기준(lowEffortOf)으로 셈. 그 추천으로 쓴 초안을 알아보는 데만 씀
  const oldLow = new Set(ids.filter((id) => lowEffortOf(textOf(id), { question: titleOf(id), others: ids.filter((o) => o !== id).map(textOf) })));
  const used = c.ranks.slice(0, c.cutoff);
  /** 앞선 역량의 자리. 선 아래 역량만 있는 칸은 추천하지 않음 */
  const place = (id: string): number => {
    const at = competenciesOf(c, s, id).map((n) => used.indexOf(n)).filter((n) => n >= 0);
    return at.length ? Math.min(...at) : id === FREE ? used.length : Infinity;
  };
  const recommended = first.items
    .filter((x) => x.id !== MEMO && x.recommendable && x.id !== 'q12' && !oldLow.has(x.id) && place(x.id) < Infinity)
    .map((x) => x.id)
    .sort((a, b) => place(a) - place(b))
    .slice(0, RECOMMENDED);
  const items = new Map(first.items.map((x) => [x.id, x]));
  const tier = (id: string): number => (items.get(id)?.locked ? 2 : low.has(id) ? 1 : 0);
  const order = [...ids].sort((a, b) => tier(a) - tier(b) || place(a) - place(b) || ids.indexOf(a) - ids.indexOf(b));
  const top = Object.fromEntries(ids.map((id) => {
    const list = competenciesOf(c, s, id);
    return [id, [...list].sort((a, b) => (used.indexOf(a) + 1 || Infinity) - (used.indexOf(b) + 1 || Infinity))[0] ?? ''];
  }));
  // 처음 선택: 막히지 않은 답 가운데 빈 답을 뺀 모두. 선생님이 빼고 싶은 답을 뺌(28-⑦)
  const previousAll = first.items.filter(x => x.id !== MEMO && !x.locked).map(x => x.id);
  const all = first.items.filter((x) => x.id !== MEMO && !x.locked && !low.has(x.id)).map((x) => x.id);
  const keyOf = (r: PrepareResult, sel: readonly string[]): string => JSON.stringify([r.readKey, sel.includes(FREE) ? s.freeCompetency : '']);
  const allRun = all.length ? run(all) : first;
  // 옛 규칙(추천 최대 5개)으로 이미 초안을 쓴 학생은 그 선택을 그대로 읽음(초안이 「고른 답이 바뀜」으로 숨지 않게)
  const legacy =
    !s.selected && !!s.draft && recommended.length > 0 && s.draft.basis !== keyOf(allRun, all) && s.draft.basis === keyOf(run(recommended), recommended);
  const previousRun = previousAll.length ? run(previousAll) : first;
  const keepPrevious = !s.selected && !!s.draft && s.draft.basis === keyOf(previousRun, previousAll);
  const initial = all;
  const selected = s.selected ? s.selected.filter((id) => ids.includes(id)) : initial;
  /**
   * 5단계가 쓸 수 있는 장면이 있는 답. 빈 답, 역할 이름만 있는 답, 활동 이름에 빈말만 붙은 답(「청소 열심히 함」),
   * 달라진 일 없이 단점만 적힌 답(초안에서 C04로 막힘)은 장면이 아님. 미리 알리는 데만 쓰고 기본 선택은 바꾸지 않음
   */
  const scene = (t: string): boolean => !isEmptyAnswer(t) && !isBareAnswer(t) && !isVagueAnswer(t) && !flawOnly(t);
  const few = !scene(s.memo.text) && !selected.some((id) => !items.get(id)?.locked && scene(textOf(id)));
  const oldBasis = !s.selected && (keepPrevious || legacy) && s.draft!.basis !== keyOf(allRun, all) ? s.draft!.basis : undefined;
  const more = { order, top, low, few, initial, ...(oldBasis ? { oldBasis } : {}) };
  if (s.selected) return { result: first, recommended, selected, ...more };
  return { result: allRun, recommended, selected, ...more };
}

/** 2026 기재요령: 중·고 모두 학년 300자(900바이트). 반 설정값과 관계없이 늘 이 값 */
export const CHAR_LIMIT = 300;

export function budgetOf(_c: ClassRec, s: StudentRec): Budget {
  const charLimit = CHAR_LIMIT;
  const prev = prevTermText(s);
  return yearBudget({ existing: prev.trim() ? { kind: 'text', text: prev } : { kind: 'none' }, yearLimitBytes: charLimit * 3, targetChars: charLimit });
}

/** 쓸 장면이 아예 없는 답. 기본 선택에서 빼고 역량별 응답 수에서도 셈하지 않음 */
export const isEmptyEvidence = isEmptyAnswer;

/** 초안의 재료: 나갈 글과 자유 문항에 고른 역량 */

export const basisOf = (s: StudentRec, p: Prepared): string => JSON.stringify([p.result.readKey, p.selected.includes(FREE) ? s.freeCompetency : '']);

/** 순서·기준선·확정된 표현의 설정 지문. 확정 전 표현 편집은 반영하지 않음 */
/**
 * 통과한 초안이 지금 기준과 다르게 쓰였는지. stale: 순서·표현을 바꾸기 전에 씀. legacy: 어느 기준으로 썼는지 모름
 * (설정 지문이 없는 예전 초안, 근거가 약할 때 붙이던 고정 문장 초안). 교사가 직접 고친 글도 같이 가려내되 다시 쓰지는 않음
 */
export function restyleOf(s: StudentRec, draft: DraftStatus, cur: string): 'stale' | 'legacy' | null {
  if (draft !== 'ok' || !s.draft) return null;
  if (!s.draft.styleBasis || s.draft.weak) return 'legacy';
  return s.draft.styleBasis !== cur ? 'stale' : null;
}

export const styleBasisOf = (c: ClassRec): string =>
  createHash('sha256')
    .update(JSON.stringify([c.ranks, c.cutoff, c.tone.confirmed ? c.tone.sample : '']))
    .update(writerTone(c.tone, c.students).judgmentSide ?? '')
    .digest('hex')
    .slice(0, 16);

/** 초안을 쓸 수 없는 이유. 고른 답이 없으면 null(근거 부족으로 알림) */
export function draftProblem(c: ClassRec, s: StudentRec, p: Prepared): string | null {
  const memo = p.result.items.find((x) => x.id === MEMO);
  if (memo && hasBlock(memo.findings)) return '메모에 쓸 수 없는 말이 있습니다. 메모를 고쳐 주세요.';
  const why = new Set(p.result.notReady);
  if (why.has('blocked')) return '고른 답에 쓸 수 없는 말이 있습니다. 그 답을 빼 주세요.';
  if (why.has('name-check')) return '고른 답에 이름으로 보이는 말이 남아 있습니다. 응답 올리기에서 이름인지 확인을 정해 주세요.';
  const b = budgetOf(c, s);
  if (!b.ok) return '이미 적은 다른 학기 글이 길어 새로 쓸 자리가 모자랍니다.';
  return null;
}

/** 근거 부족: 메모가 없고 고른 답에 쓸 장면이 없음(빈 답·역할 이름만 있는 답뿐). 5단계 「근거 부족」과 같은 기준 */
export const fewAnswers = (p: Prepared): boolean => p.few;

/* ───── 7단계: 글 다시 검사 ───── */

const sentencesOf = (text: string): string[] => text.split(/(?<=[.?!])\s+|\n+/).map((t) => t.trim()).filter(Boolean);
const VOCABULARY = KNOWLEDGE.guides.flatMap((g) => [g.name, ...g.behaviors, g.not_this, ...g.wording_repeated, ...g.wording_once]).join('|');

/** 선생님이 고친 글의 프로그램 검사. 사실인지는 고친 선생님이 정하므로, 막는 것은 기재금지·명단 이름·말끝뿐이고 나머지는 주의로 알림 */
function recheck(c: ClassRec, s: StudentRec, d: SavedDraft): Finding[] {
  const evidence = d.sources.map((x) => ({ source: x.id, quote: x.text }));
  const draft: Draft = {
    status: 'ok', competencies: [...new Set(d.sentences.map((x) => x.competency).filter(Boolean))], missing: [], conflicts: [], blocked: [], notes: [],
    sentences: sentencesOf(d.text).map((text) => ({ role: 'strength1', text, sources: evidence.map((e) => e.source), evidence })),
  };
  const nameDecisions = [...Object.values(s.cells), s.memo].flatMap((x) => x.decisions);
  const found = checkDraft(draft, { sources: d.sources, remainingBytes: Infinity, targetMax: 0, roster: c.students, selfId: s.id, nameDecisions, vocabulary: VOCABULARY });
  const banned = new Map(KNOWLEDGE.banned.map((b) => [b.id, b.type]));
  return [
    ...found.filter((f) => f.rule !== 'W10').map((f): Finding => {
      const keep = /^(?:B|C09)/.test(f.rule) || (f.rule === 'C02' && !f.text) || (f.rule === 'C06' && f.sentence !== undefined);
      return keep || f.level === 'warn' ? f : { ...f, level: 'warn' };
    }),
    ...checkBanned(draft.sentences.map((x) => x.text), KNOWLEDGE.banned).map((f): Finding => (banned.get(f.rule) === '기재금지' ? f : { ...f, level: 'warn' })),
    ...checkVoice(draft).map((f): Finding => ({ ...f, level: 'warn' })),
  ];
}

export interface Size {
  chars: number;
  totalBytes: number;
  limitBytes: number;
  over: boolean;
}
export function sizeOf(_c: ClassRec, s: StudentRec, text: string): Size {
  const charLimit = CHAR_LIMIT;
  const chars = charCount(text);
  const prev = prevTermText(s);
  const before = prev.trim() ? niceBytes(prev) + 1 : 0;
  const totalBytes = before + niceBytes(text);
  return { chars, totalBytes, limitBytes: charLimit * 3, over: chars > charLimit || totalBytes > charLimit * 3 };
}

/** 검사로 뺀 답의 사유. verify/pipeline.ts가 unused에 적는 글과 같음 */
const DROPPED = '검사에 걸려 뺌';

/** 답이 적어서가 아니라 검사로 뺀 답 때문에 짧아진 글이면, 메모를 보태라고 하지 않고 뺀 답을 보게 함 */
function shortByCheck(c: ClassRec, d: SavedDraft, f: Finding): Finding {
  if (f.rule !== 'W10' || f.reason !== W10_SHORT) return f;
  const labels = [...new Set((d.unused ?? []).filter((x) => x.reason === DROPPED).map((x) => labelOf(c, x.source)))];
  if (!labels.length) return f;
  return { ...f, reason: `검사에 걸린 문장을 빼서 글이 짧아졌습니다(뺀 근거: ${labels.join(', ')}). 아래 「글에 들지 않은 근거」를 보고, 필요하면 글을 직접 고쳐 주세요. 짧은 글도 내보낼 수 있습니다.` };
}

export function findingsOf(c: ClassRec, s: StudentRec, d: SavedDraft): Finding[] {
  const size = sizeOf(c, s, d.text);
  const limit: Finding[] = size.over
    ? [{ rule: 'C01', level: 'block', basis: '기재요령 최대 글자 수(학년 단위)', text: '', start: 0, end: d.text.length,
        reason: size.chars > CHAR_LIMIT
          ? `${CHAR_LIMIT}자를 ${size.chars - CHAR_LIMIT}자 넘었습니다. 줄여 주세요.`
          : `학년 한도 ${size.limitBytes}바이트를 ${size.totalBytes - size.limitBytes}바이트 넘었습니다. 줄여 주세요.` }]
    : [];
  return [...limit, ...(d.text === d.original ? d.warnings.map((f) => shortByCheck(c, d, f)) : recheck(c, s, d))];
}

export interface Overlap {
  sentence: number;
  phrase: string;
  other: StudentRec;
}

/** 반 전체를 한 번에 본 결과. 학생마다 다시 셈하지 않게 함께 만듦 */
export interface ClassState {
  prepared: Map<string, Prepared>;
  /** 학생마다 지금 재료. 초안의 재료와 다르면 그 초안은 앞의 재료로 쓴 것 */
  basis: Map<string, string>;
  /** 처음 선택 기준이 바뀌기 전에 쓴 초안의 재료(Prepared.oldBasis). 이 재료로 쓴 초안도 지금 재료로 봄 */
  oldBases: Map<string, string>;
  findings: Map<string, Finding[]>;
  classFindings: ClassFinding[];
  overlaps: Map<string, Overlap[]>;
  decisions: Map<string, ExportDecision>;
  /** 「읽고 확인함」을 누를 수 없는 이유. 없으면 null */
  problems: Map<string, string | null>;
}

const cache = new WeakMap<StudentRec, { key: string; prepared: Prepared }>();
/** 재료가 그대로면 앞서 만든 것을 씀 */
function preparedOf(c: ClassRec, s: StudentRec, shared: string): Prepared {
  const key = JSON.stringify([shared, s.cells, s.memo, s.selected, s.freeCompetency]);
  const old = cache.get(s);
  if (old?.key === key) return old.prepared;
  const prepared = prepare(c, s);
  cache.set(s, { key, prepared });
  return prepared;
}

export function stateOf(c: ClassRec): ClassState {
  const shared = JSON.stringify([c.students.map((s) => [s.id, s.name, s.studentNo]), c.survey.questions.map((q) => [q.id, q.competencies]), c.ranks, c.cutoff]);
  const prepared = new Map(c.students.map((s) => [s.id, preparedOf(c, s, shared)]));
  const basis = new Map(c.students.map((s) => [s.id, basisOf(s, prepared.get(s.id)!)]));
  /** 지금 재료로 쓴, 통과한 글 */
  const oldBases = new Map(c.students.flatMap((s) => { const o = prepared.get(s.id)!.oldBasis; return o ? [[s.id, o] as const] : []; }));
  const written = c.students.filter((s) => s.draft?.status === 'ok' && sameBasis(s.draft.basis, s.id, basis, oldBases));
  const findings = new Map(written.map((s) => [s.id, findingsOf(c, s, s.draft!)]));
  const classFindings = checkClass(written.map((s) => ({ id: s.id, text: s.draft!.text })), c.tone.sample ? [c.tone.sample] : []);
  const phrases = written.flatMap((s) => s.draft!.sentences.map((x, sentence) => ({ s, sentence, phrase: x.judgment })).filter((x) => x.phrase && flat(s.draft!.text).includes(flat(x.phrase))));
  const overlaps = new Map(
    written.map((s) => [
      s.id,
      phrases.filter((x) => x.s === s).flatMap((x): Overlap[] => {
        const other = phrases.find((y) => y.s !== s && sameJudgment(x.phrase, y.phrase));
        return other ? [{ sentence: x.sentence, phrase: x.phrase, other: other.s }] : [];
      }),
    ]),
  );
  const decisions = new Map(
    decideExport(
      written.map((s) => ({ id: s.id, text: s.draft!.text, confirmedText: s.draft!.checkedText, findings: findings.get(s.id)!, dismissed: s.draft!.dismissed })),
      classFindings,
    ).map((d) => [d.id, d]),
  );
  const problems = new Map(written.map((s) => [s.id, checkProblem(decisions.get(s.id)!, { ...s.draft!, findings: findings.get(s.id)! })]));
  return { prepared, basis, oldBases, findings, classFindings, overlaps, decisions, problems };
}

const sameBasis = (b: string, id: string, basis: ReadonlyMap<string, string>, old: ReadonlyMap<string, string>): boolean => b === basis.get(id) || b === old.get(id);

/** 초안이 지금 재료로 쓴 것인지. 처음 선택 기준이 바뀌기 전에 쓴 초안도 같은 재료로 봄(Prepared.oldBasis) */
export const isCurrentBasis = (s: StudentRec, st: ClassState): boolean => !!s.draft && sameBasis(s.draft.basis, s.id, st.basis, st.oldBases);

/** 지금 화면에 보일 상태. 6단계에서 고른 답이 바뀌면 앞의 글은 감추고 새로 만들 차례로 둠 */
export function draftStatus(s: StudentRec, st: ClassState): DraftStatus {
  if (!s.draft) return 'none';
  return isCurrentBasis(s, st) ? s.draft.status : 'none';
}

const WHY: Record<ExportDecision['reasons'][number], string> = {
  blocked: '고쳐야 할 말이 남아 있습니다.',
  'same-sentence': '같은 문장이 여러 학생에게 있습니다. 각 학생의 근거에 맞는지 확인해 주세요.',
  'not-confirmed': '아직 「읽고 확인함」을 누르지 않았습니다.',
};
function checkProblem(d: ExportDecision, draft: Parameters<typeof blockersOf>[0]): string | null {
  if (!draft.text.trim()) return '글이 비어 있습니다.';
  if (d.reasons.includes('blocked')) {
    // 줄여야 하는 것과 말을 고쳐야 하는 것을 나누어 말함
    const all = blockersOf(draft);
    const long = all.find((f) => f.rule === 'C01');
    const rest = all.some((f) => f.rule !== 'C01');
    return [long?.reason, rest ? (long ? '고쳐야 할 말도 남아 있습니다.' : WHY.blocked) : ''].filter(Boolean).join(' ');
  }
  return d.reasons.includes('same-sentence') ? WHY['same-sentence'] : null;
}

/* ───── 화면에 보일 모양 ───── */

const messagesOf = (x: PreparedText): { level: 'block' | 'warn'; text: string }[] => {
  const seen = new Map<string, { level: 'block' | 'warn'; text: string }>();
  for (const f of x.findings) seen.set(f.reason, { level: f.level, text: f.rule === 'W11' ? f.reason : `「${f.text}」 ${f.reason}` });
  if (x.suspects.length) seen.set('', { level: 'warn', text: '명단에 없는 이름일 수 있습니다. 가릴지 정해 주세요(정하지 않아도 다음으로 갈 수 있습니다).' });
  return [...seen.values()].sort((a, b) => a.level.localeCompare(b.level));
};
const namesOf = (x: PreparedText): { text: string; replacement: string }[] =>
  [...new Map(x.suspects.map((n) => [n.text, { text: n.text, replacement: n.replacement }])).values()];

const sameSet = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x) => b.includes(x));

/**
 * 단계 막대의 완료 판단에 쓰는 반 파일 사실(화면 nav.ts가 읽음). 옛 파일에 없는 칸은 남은 자료로 미루어 읽음.
 * surveyMade: 설문을 만든 기록(반 파일 칸 이름 `form`, 설문 만들기 길이 적음)
 */
const movedOn = (c: ClassRec): boolean =>
  c.tone.confirmed || c.students.some((s) => s.selected !== null || !!s.memo.text.trim() || !!s.draft);

export function stepFacts(c: ClassRec): { surveyMade: boolean; ranksSaved: boolean; itemsSaved: boolean } {
  const form = formOf(c);
  return {
    surveyMade: !!form,
    // 옛 반 파일(ranksSaved 칸 없음)은 다음 단계로 간 흔적(표현 확정, 고른 답, 메모, 초안)이 있으면 기본 순서를 받아들인 것으로 봄
    ranksSaved: c.ranksSaved === true || c.ranksTouched || (c.ranksSaved === undefined && movedOn(c)),
    itemsSaved: c.itemsSaved === true || c.students.some((s) => s.selected !== null || !!s.memo.text.trim() || !!s.draft),
  };
}

export function summaryView(c: ClassRec, st: ClassState) {
  const students = c.students.map((s) => {
    const p = st.prepared.get(s.id)!;
    const cells = p.result.items.filter((x) => x.id !== MEMO);
    const memo = p.result.items.find((x) => x.id === MEMO);
    const blocked = p.result.items.some((x) => x.locked);
    const draft = draftStatus(s, st);
    const decision = st.decisions.get(s.id);
    const exportable = decision?.ok === true;
    return {
      id: s.id, no: s.studentNo, name: s.name,
      answered: cells.length > 0,
      blocked,
      attention: !cells.length || blocked || !p.recommended.length || p.result.items.some((x) => x.findings.length > 0),
      modified: s.selected !== null && !sameSet(p.selected, p.initial),
      hasMemo: !!memo,
      picked: p.selected.length,
      fewAnswers: fewAnswers(p),
      draft,
      /** 7단계 반 전체 목록에 보일 글. 지금 재료로 통과한 글만 */
      text: draft === 'ok' ? s.draft!.text : '',
      chars: draft === 'ok' ? charCount(s.draft!.text) : 0,
      problem: draft === 'ok' ? (st.problems.get(s.id) ?? null) : null,
      canCheck: draft === 'ok' && !st.problems.get(s.id),
      checked: exportable,
      exportable,
      hadEdited: draft === 'none' && s.draft?.status === 'ok' && s.draft.text !== s.draft.original,
      issue: ['insufficient', 'rejected', 'fix-source', 'error'].includes(draft) || (draft === 'ok' && !!s.draft?.weak) || !!st.problems.get(s.id) || !!st.overlaps.get(s.id)?.length,
      weak: draft === 'ok' && !!s.draft?.weak,
    };
  });
  const n = (f: (s: (typeof students)[number]) => boolean): number => students.filter(f).length;
  const total = students.length;
  const curStyle = styleBasisOf(c);
  const sync = { stale: 0, edited: 0, legacy: 0, legacyEdited: 0 };
  for (const s of c.students) {
    const why = restyleOf(s, draftStatus(s, st), curStyle);
    if (!why) continue;
    const edited = s.draft!.text !== s.draft!.original;
    if (why === 'stale') sync[edited ? 'edited' : 'stale']++;
    else sync[edited ? 'legacyEdited' : 'legacy']++;
  }
  return {
    steps: {
      namesLeft: nameChecks(c).filter((x) => !x.decision && !x.held).length, toneLeft: TONE_COUNT - Object.keys(c.tone.picks).length,
      ...stepFacts(c),
    },
    busy: n((s) => s.draft === 'writing'),
    students,
    counts6: { total, few: n((s) => s.fewAnswers), modified: n((s) => s.modified), memo: n((s) => s.hasMemo), none: n((s) => !s.picked && !s.hasMemo) },
    counts7: {
      total, ok: n((s) => s.draft === 'ok'), checked: n((s) => s.checked), issue: n((s) => s.issue),
      unchecked: n((s) => s.draft === 'ok' && !s.checked), pending: n((s) => s.draft === 'none'), writing: n((s) => s.draft === 'writing'),
      insufficient: n((s) => s.draft === 'insufficient'), editedPending: n((s) => s.hadEdited), charLimit: CHAR_LIMIT,
    },
    styleSync: sync,
  };
}

const nameCache = new WeakMap<Cell, { key: string; found: { text: string; replacement: string; held: boolean }[]; after: string; masked: boolean }>();
/** 한 칸에서 담임이 정해야 하는 이름 의심(정한 것까지)과 가린 글 */
function cellNames(c: ClassRec, s: StudentRec, x: Cell, rosterKey: string) {
  const key = JSON.stringify([rosterKey, s.id, x.text, x.decisions]);
  const old = nameCache.get(x);
  if (old?.key === key) return old;
  const m = maskNames(x.text, { roster: c.students, selfId: s.id });
  // 명단 밖 이름 후보(suspects)와, 성 없이 이름만 맞아 기본으로 가린 낱말 꼴(held: 담임이 되돌릴 수 있음)
  const held = m.masks.filter((k) => k.held).map((k) => ({ text: x.text.slice(k.start, k.end), replacement: k.replacement, held: true }));
  const found = [...new Map([...m.suspects.map((n) => ({ text: n.text, replacement: n.replacement, held: false })), ...held].map((n) => [n.text, n])).values()];
  const after = x.decisions.length ? maskNames(x.text, { roster: c.students, selfId: s.id, decisions: x.decisions }).text : m.text;
  const made = { key, found, after, masked: m.masks.length > 0 };
  nameCache.set(x, made);
  return made;
}

/** 3단계: 반 전체 칸의 이름 확인. 정한 것도 남겨 바꿀 수 있게 함 */
export function nameChecks(c: ClassRec) {
  const rosterKey = c.students.map((s) => `${s.name}/${s.studentNo}`).join();
  return c.students.flatMap((s) =>
    c.survey.questions.flatMap((q) => {
      const x = s.cells[q.id];
      if (!x?.text.trim()) return [];
      const { found, after } = cellNames(c, s, x, rosterKey);
      return found.map((n) => ({
        studentId: s.id, itemId: q.id, label: `${s.studentNo} ${s.name} (${labelOf(c, q.id)} 문항)`, before: x.text, after, ...n,
        decision: x.decisions.find((d) => d.text === n.text)?.action ?? ('' as const),
      }));
    }),
  );
}

function maskSample(c: ClassRec) {
  const rosterKey = c.students.map((s) => `${s.name}/${s.studentNo}`).join();
  const out: { label: string; before: string; after: string }[] = [];
  for (const s of c.students) {
    for (const [id, x] of Object.entries(s.cells)) {
      if (out.length === 5) return out;
      const m = cellNames(c, s, x, rosterKey);
      if (m.masked) out.push({ label: `${s.studentNo} ${s.name} (${labelOf(c, id)} 문항)`, before: x.text, after: m.after });
    }
  }
  return out;
}

export function classView(c: ClassRec, st: ClassState) {
  const counts = countAnswers(c);
  const hints = new Map(DEFAULTS.ranks.map((r) => [r.name, r.hint]));
  return {
    id: c.id, settings: c.settings, survey: c.survey, surveyProblems: surveyProblems(c.survey), file: c.file, form: formOf(c),
    ranks: c.ranks.map((name) => ({ name, count: counts.get(name) ?? 0, hint: hints.get(name) ?? '' })), cutoff: c.cutoff,
    tone: c.tone, names: nameChecks(c), maskSample: maskSample(c), summary: summaryView(c, st),
  };
}

export function classCard(c: ClassRec, st: ClassState) {
  const { counts7, students } = summaryView(c, st);
  return {
    id: c.id, settings: c.settings, title: `${className(c.settings)} ${c.survey.title}`, students: students.length,
    answered: students.filter((s) => s.answered).length, drafted: counts7.ok, checked: counts7.checked, updatedAt: c.updatedAt, formMade: !!formOf(c),
  };
}

const MESSAGE: Record<DraftStatus, string> = {
  none: '아직 초안을 만들지 않았습니다. 「초안 만들기」를 누르면 씁니다.',
  writing: '초안을 쓰고 검사하는 중입니다. 다른 학생을 먼저 보셔도 됩니다.',
  ok: '검사를 통과한 초안입니다. 읽고 확인해 주세요.',
  insufficient: '고른 답과 메모에 구체적인 장면이 모자라 초안을 쓰지 않았습니다.',
  rejected: '고른 답만으로는 검사를 통과하는 글이 나오지 않아 초안을 보이지 않습니다.',
  'fix-source': '고른 칸에 쓸 수 없는 말이 남아 있어 초안을 보이지 않습니다. 그 칸을 고쳐 주세요.',
  error: 'AI와 이어지지 않아 초안을 만들지 못했습니다. 다시 만들어 주세요.',
};

/** 바꿀 수 있는 다른 판단 문구. 맺는 말이 같은 것만 골라 앞뒤가 어긋나지 않게 함 */
export function otherPhrases(c: ClassRec, d: SavedDraft, sentence: number): string[] {
  const x = d.sentences[sentence];
  const guide = KNOWLEDGE.guides.find((g) => g.name === x?.competency);
  if (!x || !guide) return [];
  const end = (t: string): string => flat(t).split(' ').at(-1)!;
  const taken = c.students.flatMap((s) => (s.draft?.status === 'ok' ? s.draft.sentences.map((y) => y.judgment) : []));
  return (x.strength === 'repeated' ? guide.wording_repeated : guide.wording_once).filter((w) => end(w) === end(x.judgment) && !taken.some((t) => sameJudgment(t, w)));
}

function draftView(c: ClassRec, s: StudentRec, st: ClassState) {
  const status = draftStatus(s, st);
  const d = status === 'none' ? null : s.draft;
  const text = status === 'ok' ? d!.text : '';
  const size = sizeOf(c, s, text);
  const decision = st.decisions.get(s.id);
  const findings = st.findings.get(s.id) ?? [];
  const same = st.classFindings.filter((f) => f.ids.includes(s.id) && (f.rule === 'C05' || (f.rule === 'W07' && f.ids.length === 1)));
  const ok = status === 'ok' ? d! : null;
  return {
    status,
    weak: !!ok?.weak,
    weakReasons: ok?.weakReasons ?? [],
    message: d?.message || (status === 'none' && s.draft ? '항목·메모에서 고른 답이 바뀌었습니다. 「초안 만들기」를 누르면 새로 씁니다.' : MESSAGE[status]),
    questions: d?.questions ?? [],
    fixItems: (d?.fixItems ?? []).map((x) => ({ itemId: x.source, label: labelOf(c, x.source), reason: x.reason })),
    text,
    edited: !!ok && ok.text !== ok.original,
    canRestore: !!ok && ok.text !== (ok.first?.text ?? ok.original),
    previousText: d?.previousText ?? '',
    sentences: (ok?.sentences ?? []).map((x) => ({ text: x.text, competency: x.competency, strength: x.strength, judgment: x.judgment, evidence: x.evidence.map((e) => ({ label: labelOf(c, e.source), quote: e.quote })) })),
    unused: (ok?.unused ?? []).map((x) => ({ label: labelOf(c, x.source), reason: x.reason })),
    chars: size.chars, charLimit: CHAR_LIMIT, totalBytes: size.totalBytes, limitBytes: size.limitBytes, overLimit: size.over && !!ok,
    problems: [
      ...findings.map((f) => {
        const key = ok && f.level === 'block' && canDismiss(f) ? dismissKey(f, ok.text) : null;
        return { key, level: f.level, text: f.text && charCount(f.text) <= 30 ? `「${f.text}」 ${f.reason}` : f.reason, dismissed: !!key && ok!.dismissed.includes(key) };
      }),
      ...same.map((f) => ({ key: null, level: f.level, text: `「${f.text}」 ${f.rule === 'W07' ? '표현 본보기와 같은 구절입니다.' : f.reason}`, dismissed: false })),
    ],
    overlaps: (st.overlaps.get(s.id) ?? []).map((x) => ({ sentence: x.sentence, phrase: x.phrase, otherNo: x.other.studentNo, otherName: x.other.name, canReplace: !!ok && otherPhrases(c, ok, x.sentence).length > 0 })),
    checked: decision?.ok === true,
    canCheck: !!ok && !st.problems.get(s.id),
    exportable: decision?.ok === true,
    exportProblem: ok ? (st.problems.get(s.id) ?? (decision?.ok ? null : WHY['not-confirmed'])) : MESSAGE[status],
  };
}

/** 화면에 줄 짧은 열쇠. 원래 값에는 학생 글이 통째로 들어 있어 단추에 싣기에 알맞지 않음 */
export const shortKey = (key: string | null | undefined): string | null => (key ? createHash('sha256').update(key).digest('hex').slice(0, 24) : null);

export function studentView(c: ClassRec, s: StudentRec, st: ClassState) {
  const p = st.prepared.get(s.id)!;
  const memo = p.result.items.find((x) => x.id === MEMO);
  const b = budgetOf(c, s);
  const limitBytes = CHAR_LIMIT * 3;
  const prev = prevTermText(s);
  const bytes = prev.trim() ? niceBytes(prev) : 0;
  const remainBytes = b.remainingBytes ?? 0;
  const items = new Map(p.result.items.map((x) => [x.id, x]));
  return {
    id: s.id, no: s.studentNo, name: s.name,
    items: p.order.map((id) => {
      const x = items.get(id)!;
      const cell = s.cells[x.id]!;
      return {
        id: x.id, number: numberOf(c, x.id), short: c.survey.questions.find((q) => q.id === x.id)!.short, competencies: competenciesOf(c, s, x.id),
        competency: p.top[x.id] ?? '', text: cell.text, edited: cell.text !== cell.original, selected: p.selected.includes(x.id), recommended: p.recommended.includes(x.id),
        blocked: x.locked, lowEffort: !x.locked && p.low.has(x.id), messages: x.id === 'q12' ? [...messagesOf(x), { level: 'warn' as const, text: '목표와 희망은 글에 쓰지 않습니다. 실제로 한 일이 적혀 있을 때만 골라 주세요.' }] : messagesOf(x), names: namesOf(x),
      };
    }),
    fewAnswers: fewAnswers(p),
    modified: s.selected !== null && !sameSet(p.selected, p.initial),
    freeCompetency: s.freeCompetency,
    memo: { text: s.memo.text, blocked: !!memo && hasBlock(memo.findings), messages: memo ? messagesOf(memo) : [], names: memo ? namesOf(memo) : [] },
    existing: { text: prev, bytes, limitBytes, remainBytes, remainChars: Math.floor(remainBytes / 3), problem: b.ok ? null : '이미 적은 다른 학기 글이 길어 새로 쓸 자리가 모자랍니다.' },
    outgoing: p.result.preview.sources.map((x) => ({ itemId: x.id, label: labelOf(c, x.id), text: x.text })),
    names: p.result.items.filter((x) => x.selected).flatMap((x) => namesOf(x).map((n) => ({ itemId: x.id, ...n }))),
    problem: draftProblem(c, s, p),
    draft: draftView(c, s, st),
  };
}

export function exportView(c: ClassRec, st: ClassState) {
  const rows = c.students.map((s) => {
    const ok = st.decisions.get(s.id)?.ok === true;
    const d = draftView(c, s, st);
    return { no: s.studentNo, name: s.name, text: ok ? s.draft!.text : '', chars: ok ? d.chars : 0, status: ok ? '내보냄' : `빈칸: ${d.exportProblem}` };
  });
  return { fileName: `${c.settings.grade}학년_${c.settings.classNo}반_행동특성_엑셀용(CSV).csv`, ready: rows.filter((r) => r.text).length, total: rows.length, rows };
}

/** 엑셀에서 열 때 이름 칸이 계산식으로 읽히지 않게 함 */
const cellOf = (t: string): string => `"${(/^[=+\-@\t]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`;
export const exportCsv = (rows: readonly { no: string; name: string; text: string }[]): string =>
  `\uFEFF${[['학번', '이름', '행동특성 및 종합의견'], ...rows.map((r) => [r.no, r.name, r.text])].map((r) => r.map(cellOf).join(',')).join('\r\n')}\r\n`;
