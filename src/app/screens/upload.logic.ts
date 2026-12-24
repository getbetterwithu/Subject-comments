/** 설문 올리기의 순수 계산 */
import type { ColumnInfo, DetectedSurvey, Question, SheetTable, StudentResponse } from '../../survey/types';
import type { FormJob, SurveySlice } from '../../types';
import type { SurveyTemplate } from '../../forms/types';
import { NONE_OPTION } from '../../ai/tasks/unitQuestions';
import { PAST_TEMPLATES, TEMPLATES } from '../../forms/templates';
import { plainWords } from '../../rules/bannedWords';
import { buildSurvey } from '../../survey/detect';
import { findNameLeaks } from '../../survey/nameGuard';
import { applyColumnRoles, type RoleChange } from '../../survey/roles';
import { FOLDED_ID, MEMORABLE_PICK } from './units.logic';

/**
 * 화면에 보여 줄 설문 파일 이름: 끝에 확장자가 겹쳐 붙어 있으면(「….xlsx.xlsx」, 받은 파일 이름 자체가 그런 경우) 마지막 하나만 남김.
 * 확장자가 하나면 그대로. 저장본의 파일 이름은 바꾸지 않음
 */
export function shownFileName(fileName: string): string {
  return fileName.replace(/(?:\.(?:xlsx|xls|csv))+(\.(?:xlsx|xls|csv))$/i, '$1');
}

/** 파일 이름에서 과목명·동아리명 짐작: 「TalkFile_2026 2학기 통합과학 수업 돌아보기!.xlsx.xlsx」 → 「통합과학」 */
export function guessTitle(fileName: string): string {
  const base = fileName
    .replace(/(\.(xlsx|xls|csv))+$/i, '')
    .replace(/^TalkFile_/i, '')
    .replace(/\d{4}\s*(학년도|년)?/g, ' ')
    .replace(/[1-4]\s*학기|[1-3]\s*학년/g, ' ')
    .replace(/[!?()[\]_]/g, ' ')
    .trim();
  return base.split(/\s+/)[0] ?? '';
}

export const normQTitle = (s: string): string =>
  // 이미 나눠 준 설문에는 바꾸기 전 말이 남아 있을 수 있어 같은 말로 맞춘 뒤 비교
  plainWords(s, true).replace(/^\s*\d{1,2}\s*[.)]\s*/, '').replace(/\s+/g, '').replace(/[?？.!()[\]「」'"*]/g, '')
    // 작업군48: 단원 고르기·쓰기 문항의 활동 수에 따른 말(「2개까지」「한 개」, 「(1~2개)」, 「고른 이유」「선택한 이유」)은 같은 문항으로 봄
    .replace(/(?:2개까지|한개)골라주세요/, '골라주세요')
    .replace(/고른활동1~2개을/, '고른활동을')
    .replace(/선택한이유/, '고른이유');

/** 설문 문항이 드러내는 수업 활동. 단원 서술형 문항이면 떠올릴 활동들, 예전 활동 문항이면 그 활동 이름, 접은 문항이면 보기(해당 없음 제외) */
export function surveyActivityNames(items: readonly { id: string; activity?: string; activities?: readonly string[]; choice?: { question: string; options: readonly string[] } }[]): string[] {
  const out: string[] = [];
  const add = (s: string | undefined): void => {
    const t = (s ?? '').trim();
    if (!t || t === NONE_OPTION || out.includes(t)) return;
    out.push(t);
  };
  for (const it of items) {
    const folded = !!it.choice && (it.id === FOLDED_ID || normQTitle(it.choice.question) === normQTitle(MEMORABLE_PICK));
    if (folded) for (const o of it.choice!.options) add(o);
    else add(it.activity);
    for (const a of it.activities ?? []) add(a);
  }
  return out;
}

const QUESTION_ACTIVITY_RE = /^(.{2,60}?)\s+활동(?:에서|에\s*대해|을\s*통해|를\s*통해|을\s*하며|를\s*하며|을\s*마치고|를\s*마치고|을\s*끝내고|를\s*끝내고|중에서?|중에|에\s*참여)(?:\s|$|[?.,!])/;
const QUESTION_ACTIVITY_FILLER = new Set(['수업', '이', '그', '저', '해당', '모둠', '오늘', '이번', '지난', '우리', '전체', '한', '각', '친구', '학생']);
const QUESTION_LEADING_NOISE_RE = /^(?:(?:문항\s*)?\d{1,2}\s*[.)]|[([]\d{1,2}[)\]])\s*/;
const QUESTION_OPEN_WRAP_RE = /^[「『‘'“"([{]+/;
const QUESTION_CLOSE_WRAP_RE = /[」』’'”")\]}]+$/;
const QUESTION_CLAUSE_PUNCT_RE = /[.?!。？！]/;
const QUESTION_DEICTIC_HEAD_RE = /^(?:다음|아래|위|이런|그런|저런|해당|이번|지난)\s|^(?:우리\s*반|다음\s*중)(?:\s|$)/;
const QUESTION_DEICTIC_WORD_RE = /^(?:이|그|저|이런|그런|저런|아래|위|다음|우리|해당|오늘|이번|지난|전체|각|친구|모둠|수업|중)$/;
const QUESTION_EMBEDDED_ACTIVITY_RE = /활동(?:을|를|이|가|은|는|에|에서|중)?(?:\s|$)/;

/**
 * 271b #3·271b3: 저장된 설문과 맞지 않아도 응답 문항 제목이 「… 활동에서 …」 꼴이면 앞부분을 활동 후보로 뽑음.
 * - 앞 번호·괄호 제거
 * - 마침표·물음표 앞절, 중간에 「활동」이 낀 구절, 지시어·대명사로 시작하거나 끝나는 짧은 말 제외
 * - 「-기」로 끝나는 명사형 구절(3자 이상)만 인정
 * - survey가 주어지면 기존 이름 검사(findNameLeaks)로 학생 명단 이름·표식이 든 후보 제외
 */
export function extractActivityNamesFromQuestions(
  questions: readonly Question[],
  survey?: DetectedSurvey | null,
): string[] {
  const out: string[] = [];
  for (const q of questions) {
    let cleaned = q.title.trim();
    for (let i = 0; i < 3; i++) {
      const next = cleaned.replace(QUESTION_LEADING_NOISE_RE, '').replace(QUESTION_OPEN_WRAP_RE, '').trim();
      if (next === cleaned) break;
      cleaned = next;
    }
    const m = QUESTION_ACTIVITY_RE.exec(cleaned);
    const name = (m?.[1] ?? '').replace(QUESTION_OPEN_WRAP_RE, '').replace(QUESTION_CLOSE_WRAP_RE, '').trim();
    if (!name || name.length < 3 || !/기$/.test(name)) continue;
    if (QUESTION_CLAUSE_PUNCT_RE.test(name) || QUESTION_EMBEDDED_ACTIVITY_RE.test(name)) continue;
    if (QUESTION_ACTIVITY_FILLER.has(name) || QUESTION_DEICTIC_HEAD_RE.test(name)) continue;
    const toks = name.split(/\s+/).filter(Boolean);
    if (toks.length <= 3 && (QUESTION_DEICTIC_WORD_RE.test(toks[0]!) || QUESTION_DEICTIC_WORD_RE.test(toks[toks.length - 1]!))) continue;
    if (survey && findNameLeaks(name, survey).length > 0) continue;
    if (out.includes(name)) continue;
    out.push(name);
  }
  return out;
}

export interface TemplateMatchResult {
  subject: string;
  /** 문항 번호 → 틀의 고르기(true)/쓰기(false) 여부 */
  choiceMap: Map<number, boolean>;
  /** 설문을 만들 때 고른 활동(올린 응답에 그 문항이 있는 것만) */
  activities: string[];
}

/**
 * 올린 문항 제목이 고르던 설문(forms)이나 14개 기본 틀(예전 고르기 문항 틀 포함)과 대부분 맞으면 그 과목명과 문항 종류를 돌려줌.
 * 맞지 않으면 null(호출 쪽이 파일 이름에서 짐작).
 */
export function matchSurveyTemplate(
  questions: readonly Question[],
  forms?: readonly FormJob[],
  formId?: string | null,
  templates: readonly SurveyTemplate[] = [...TEMPLATES, ...PAST_TEMPLATES],
): TemplateMatchResult | null {
  if (!questions.length) return null;
  const upSet = new Set(questions.map((q) => normQTitle(q.title)).filter(Boolean));
  if (!upSet.size) return null;
  const orderedForms: SurveyTemplate[] = [];
  if (forms?.length) {
    const active = formId ? forms.find((f) => f.id === formId) : undefined;
    if (active) orderedForms.push(active.template);
    for (const f of forms) if (f !== active) orderedForms.push(f.template);
  }
  const pool = [...orderedForms, ...templates];
  let best: { tpl: SurveyTemplate; score: number } | null = null;
  for (const tpl of pool) {
    if (!tpl.subject.trim() || !tpl.items.length) continue;
    const qs = tpl.items.flatMap((it) => [
      { key: normQTitle(it.choice?.question ?? ''), choice: true },
      { key: normQTitle(it.write.question), choice: false },
    ]).filter((x) => x.key);
    if (!qs.length) continue;
    const hits = qs.filter((x) => upSet.has(x.key)).length;
    const need = upSet.size === 1 && qs.length === 1 ? 1 : Math.max(2, Math.ceil(upSet.size * 0.6));
    if (hits < need) continue;
    const score = hits / upSet.size;
    if (!best || score > best.score) best = { tpl, score };
  }
  if (!best) return null;
  const kindByKey = new Map<string, boolean>();
  for (const it of best.tpl.items) {
    const ck = normQTitle(it.choice?.question ?? '');
    const wk = normQTitle(it.write.question);
    if (ck) kindByKey.set(ck, true);
    if (wk) kindByKey.set(wk, false);
  }
  const choiceMap = new Map<number, boolean>();
  for (const q of questions) {
    const k = normQTitle(q.title);
    if (kindByKey.has(k)) choiceMap.set(q.no, kindByKey.get(k)!);
  }
  const activities = surveyActivityNames(best.tpl.items.filter((it) =>
    [it.choice?.question ?? '', it.write.question].filter(Boolean).some((q) => upSet.has(normQTitle(q)))));
  return { subject: best.tpl.subject.trim(), choiceMap, activities };
}

/** 우리 틀에서 온 문항의 고르기/쓰기 구분을 그대로 적용 */
export function applyTemplateChoiceKinds(
  table: SheetTable,
  detected: DetectedSurvey,
  choiceMap: ReadonlyMap<number, boolean>,
  dupPicks?: Record<string, number>,
): DetectedSurvey {
  if (!choiceMap.size) return detected;
  let changed = false;
  const columns = detected.columns.map((c) => {
    if (c.role !== 'question' || c.no === undefined || !choiceMap.has(c.no)) return c;
    const want = choiceMap.get(c.no)!;
    if (c.choice === want && c.confidence === 'high') return c;
    changed = true;
    return { ...c, choice: want, confidence: 'high' as const };
  });
  return changed ? buildSurvey(table, columns, dupPicks) : detected;
}

/* ───── 칸 역할 표 ───── */

/** 선생님이 고르는 칸 역할 */
export type RoleChoice = 'idName' | 'id' | 'name' | 'grade' | 'class' | 'number' | 'question' | 'choice' | 'exclude';

export const ROLE_CHOICES: RoleChoice[] = ['idName', 'id', 'name', 'grade', 'class', 'number', 'question', 'choice', 'exclude'];

export const ROLE_LABEL: Record<RoleChoice, string> = {
  idName: '학번·이름',
  id: '학번',
  name: '이름',
  grade: '학년',
  class: '반',
  number: '번호',
  question: '사용',
  choice: '사용(객관식)',
  exclude: '사용 안 함',
};

/** 표에 보일 역할. 정하지 못한 칸(확인 필요)은 null */
export function roleChoiceOf(c: ColumnInfo, sv?: SurveySlice): RoleChoice | null {
  switch (c.role) {
    case 'unsure':
      return null;
    case 'meta':
    case 'exclude':
      return 'exclude';
    case 'question':
      // 예전 저장 파일에서 끈 문항은 제외로 보임
      if (sv && c.no !== undefined && !sv.useQuestions.includes(c.no)) return 'exclude';
      return c.choice ? 'choice' : 'question';
    default:
      return c.role;
  }
}

/** 선생님이 확인해야 하는 칸: 정하지 못했거나, 코드가 확신하지 못하고 아직 아무도 정하지 않은 칸 */
export function needsCheck(c: ColumnInfo): boolean {
  if (c.role === 'unsure') return true;
  return c.confidence === 'low' && (c.source ?? 'code') === 'code';
}

/**
 * 판별 결과를 바꿔 끼움. 쓸 문항은 예전에 끈 문항(칸 위치로 기억)만 빼고 모두.
 * keepCol: 방금 문항으로 고른 칸(예전에 껐어도 다시 씀)
 */
export function withDetected(sv: SurveySlice, detected: DetectedSurvey, keepCol?: number): SurveySlice {
  const use = new Set(sv.useQuestions);
  const offCols = new Set(sv.detected.questions.filter((q) => !use.has(q.no)).map((q) => q.col));
  if (keepCol !== undefined) offCols.delete(keepCol);
  return {
    ...sv,
    detected,
    useQuestions: detected.questions.filter((q) => !offCols.has(q.col)).map((q) => q.no),
  };
}

/** 칸 하나의 역할을 바꾼 새 설문 조각(순수 함수) */
export function changeRole(sv: SurveySlice, col: number, choice: RoleChoice): SurveySlice {
  const change: RoleChange =
    choice === 'choice' ? { role: 'question', choice: true } : choice === 'question' ? { role: 'question', choice: false } : choice;
  const detected = applyColumnRoles(sv.table, sv.detected, { [col]: change }, 'teacher', sv.dupPicks);
  const next = withDetected(sv, detected, choice === 'question' || choice === 'choice' ? col : undefined);
  return pruneDupPicks(next);
}

/* ───── 같은 학번 고르기 ───── */

function pruneDupPicks(sv: SurveySlice): SurveySlice {
  if (!sv.dupPicks) return sv;
  const dups = sv.detected.duplicates ?? [];
  const kept: Record<string, number> = {};
  for (const g of dups) {
    const v = sv.dupPicks[g.studentId];
    if (v !== undefined && g.candidates.some((c) => c.row === v)) kept[g.studentId] = v;
  }
  if (Object.keys(kept).length === 0) {
    const { dupPicks: _drop, ...rest } = sv;
    return rest;
  }
  return { ...sv, dupPicks: kept };
}

/** 같은 학번 묶음에서 쓸 응답 한 줄을 고른 새 설문 조각(순수 함수) */
export function pickDuplicate(sv: SurveySlice, studentId: string, row: number): SurveySlice {
  const grp = sv.detected.duplicates?.find((g) => g.studentId === studentId);
  if (!grp || !grp.candidates.some((c) => c.row === row)) return sv;
  const dupPicks: Record<string, number> = { ...(sv.dupPicks ?? {}), [studentId]: row };
  const detected = buildSurvey(sv.table, sv.detected.columns, dupPicks);
  return { ...sv, detected, dupPicks };
}

/** 응답일시 칸이 있으면 그 줄의 시각 글자 */
export function timestampOf(sv: SurveySlice, row: number): string {
  const tsCol = sv.detected.columns.find((c) => c.role === 'meta' && c.metaKind === 'timestamp');
  if (!tsCol) return '';
  return (sv.table.rows[row]?.[tsCol.col] ?? '').trim();
}

/** 응답 미리보기 글과 총 글자 수(쓸 문항만) */
export function answerPreview(sv: SurveySlice, s: StudentResponse, maxLen = 70): { preview: string; chars: number } {
  const nos = sv.useQuestions.length ? sv.useQuestions : sv.detected.questions.map((q) => q.no);
  const parts: string[] = [];
  let chars = 0;
  for (const no of nos) {
    const t = (s.answers[no] ?? '').replace(/\s+/g, ' ').trim();
    if (!t) continue;
    chars += [...t].length;
    parts.push(t);
  }
  const joined = parts.join(' · ');
  const arr = [...joined];
  const preview = arr.length > maxLen ? `${arr.slice(0, maxLen).join('')}…` : joined;
  return { preview, chars };
}
