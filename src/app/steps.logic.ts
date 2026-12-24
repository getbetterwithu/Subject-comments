import { allPicked, toneStale } from './toneFlow';
/**
 * 단계 막대의 순수 계산: 두 묶음(설문 만들기 / 세특 쓰기) 단계 정의, 완료 판정, 잠금 이유, 「지금 할 일」.
 * 화면 그리기는 router.ts가 함.
 */
import type { AppState, FormJob, ScreenId, Tab, Work } from '../types';
import { copyOf } from './copy';
import { assessFidelity, shouldSkipDraft } from '../survey/fidelity';
import { SHOW_BATCH_DRAFT } from './features';
import { issuesOf, nextWhy } from './screens/questions.logic';
import { validOrder } from './screens/cup.logic';
import { hasUnits, planOf, settled } from './screens/units.logic';

export type StepState = 'done' | 'skip' | 'todo';
export type StepGroup = 'form' | 'write';

export const FORM_STEPS: { id: ScreenId; label: string }[] = [
  { id: 'subject', label: '과목 고르기' },
  { id: 'units', label: '단원 고르기' },
  { id: 'questions', label: '문항 고치기' },
  { id: 'formMake', label: '설문 만들기' },
];

export const WRITE_STEPS: { id: ScreenId; label: string }[] = [
  { id: 'upload', label: '응답 올리기' },
  { id: 'cup', label: '역량 순서 정하기' },
  { id: 'pairs', label: '문장 고르기' },
  { id: 'toneCheck', label: '표현 정하기' },
  { id: 'work', label: '작업 표' },
  { id: 'export', label: '내보내기' },
];

/**
 * 단계 목록은 여기 한곳에서 읽음. 위 막대의 묶음 단추 이름과 차례도 이 배열을 따름.
 * 앱 종류(세특/종합의견)에 따라 목록을 바꿀 때는 이 배열만 바꾸면 됨.
 */
export const STEP_GROUPS: { id: StepGroup; label: string; steps: { id: ScreenId; label: string }[] }[] = [
  { id: 'form', label: '설문 만들기', steps: FORM_STEPS },
  { id: 'write', label: '세특 쓰기', steps: WRITE_STEPS },
];

/** 모든 묶음의 단계를 차례대로 */
export const allSteps = (): { id: ScreenId; label: string }[] => STEP_GROUPS.flatMap((g) => g.steps);

export function stepGroupOf(id: ScreenId): StepGroup | null {
  return STEP_GROUPS.find((g) => g.steps.some((s) => s.id === id))?.id ?? null;
}

/** 단계 막대에 보이는 모양: 완료(초록 ✓) · 하는 중(남색) · 아직 안 함(점선·흐림) · 건너뜀 */
export type BarState = 'done' | 'cur' | 'todo' | 'skip';
export const BAR_WORD: Record<BarState, string> = { done: '완료', cur: '하는 중', todo: '아직 안 함', skip: '건너뜀' };

/** 단계마다 막대에 보일 모양. cur는 지금 보는 단계의 차례(없으면 -1) */
export function barStates(states: StepState[], cur: number): BarState[] {
  return states.map((st, i) => (i === cur ? 'cur' : st));
}

/** 지금 고치고 있는 설문(없으면 undefined) */
export function activeFormJob(s?: AppState): FormJob | undefined {
  if (!s?.forms?.length || !s.formId) return undefined;
  return s.forms.find((f) => f.id === s.formId);
}

/** 이 설문의 단계. 단원 자료가 없는 과목은 단원 고르기가 없음 */
export function formSteps(s?: AppState): { id: ScreenId; label: string }[] {
  const job = activeFormJob(s);
  return job && !hasUnits(job.template.subject) ? FORM_STEPS.filter((x) => x.id !== 'units') : FORM_STEPS;
}

/**
 * 역량 순서를 확정했는지. 단계 막대의 완료 표시·잠금·문장 고르기 화면이 모두 같은 기준(validOrder)을 씀
 */
const cupDone = (w: Work): boolean => !!w.cup && validOrder(w.cup.candidates, w.cup.order, w.cup.play) !== null;

/** 대진·표현 진행 상태에서 「다 끝남」만 읽음(모양은 화면이 정하므로 느슨하게) */
const playDone = (play: unknown): boolean => {
  if (!play || typeof play !== 'object') return false;
  const p = play as { done?: unknown; b?: { done?: unknown } };
  return p.done === true || p.b?.done === true;
};

/**
 * 문장 고르기 10문제를 다 골랐는지 판단하는 자리.
 * 클로드대장이 Work에 새 자료를 더할 예정이므로 판단은 이 함수 하나에 모아 둡니다.
 */
export function pairsDone(w: Work): boolean {
  if (w.pairs) return allPicked(w.pairs);
  return (w.expr?.chosen.length ?? 0) > 0 && playDone(w.expr?.play);
}

/**
 * 학생 한 명이 끝났는지: 초안이 있거나 근거 부족(초안을 만들지 않음).
 * 접수53: 몇백 명을 한 명씩 「확인 완료」로 누를 수 없으므로, 초안을 만들었으면 열어 보지 않아도 끝난 것으로 봄(예전 저장본의 확인 완료도 그대로 인정)
 */
const studentFinished = (w: Work, row: number): boolean => {
  const st = w.students[String(row)];
  if (st && (!!st.draft.trim() || st.seen === true || st.status === '근거 부족')) return true;
  // 작업군48 딥시크 검토: 작업 표의 「답이 모자람」(work.logic.ts studentInfos)과 같은 기준.
  // 전체 초안을 누르지 않아 저장 상태가 「대기」여도 응답이 모자라 초안을 만들지 않을 학생은 끝난 것으로 봄
  if ((st?.status ?? '대기') !== '대기' || st?.draft.trim()) return false;
  const s = w.survey?.detected.students.find((x) => x.row === row);
  if (!s) return false;
  const all = w.survey?.detected.questions ?? [];
  const use = w.survey?.useQuestions ?? [];
  return shouldSkipDraft(assessFidelity(s.answers, use.length ? all.filter((q) => use.includes(q.no)) : all));
};

/** 이 단계를 실제로 끝냈는지 */
export function stepState(w: Work, id: ScreenId, s?: AppState): StepState {
  const job = activeFormJob(s);
  switch (id) {
    case 'subject':
      return job ? 'done' : 'todo';
    case 'units':
      if (!job || !settled(job)) return 'todo';
      return planOf(job).used?.key ? 'done' : 'skip';
    case 'questions':
      return job?.made || (job && job.template.items.length > 0 && s?.screen === 'formMake') ? 'done' : 'todo';
    case 'formMake':
      return job?.made ? 'done' : 'todo';
    case 'upload':
      return w.survey && w.survey.useQuestions.length > 0 && w.survey.title.trim() ? 'done' : 'todo';
    case 'cup':
      return cupDone(w) ? 'done' : 'todo';
    case 'pairs':
    case 'expr':
      return pairsDone(w) ? 'done' : 'todo';
    case 'toneCheck':
    case 'tone':
      if(w.pairs) return w.pairs.confirmed && !toneStale(w) ? 'done' : 'todo';
      if (w.styleGuide.trim()) return 'done';
      return w.tone.skipped ? 'skip' : 'todo';
    case 'work': {
      const rows = w.survey?.detected.students.map((x) => x.row) ?? [];
      return rows.length > 0 && rows.every((r) => studentFinished(w, r)) ? 'done' : 'todo';
    }
    default:
      return 'todo';
  }
}

const hasAnyDraft = (w: Work): boolean => Object.values(w.students).some((st) => !!st.draft.trim());

/**
 * 이 단계를 열 수 없는 이유(열 수 있으면 null).
 * - 과목 고르기(subject), 응답 올리기(upload), 시작·설정은 늘 열림.
 * - 단원 고르기는 고른 설문(FormJob)이 있고 단원 자료가 있는 과목이어야 열림.
 * - 문항 고치기·설문 만들기는 단원을 하나 이상 골라 문항을 설문에 넣어야 열림.
 * - 역량 순서 정하기(cup)는 응답 파일(w.survey)이 있어야 열림.
 * - 문장 고르기(pairs)는 역량 순서가 있어야 열림.
 * - 표현 정하기(toneCheck)는 문장 고르기를 다 골라야 열림.
 * - 작업 표(work)·내보내기(export)는 역량 순서가 있거나 이미 쓴 초안이 있어야 열림(표현을 정하지 않아도 열림).
 */
export function lockReason(w: Work, id: ScreenId, kind: Tab = 'subj', s?: AppState): string | null {
  if (id === 'start' || id === 'settings' || id === 'subject' || id === 'upload') return null;
  if (id === 'units') {
    const job = s && activeFormJob(s);
    if (!job) return '과목을 먼저 골라 주세요';
    return hasUnits(job.template.subject) ? null : '이 과목은 단원 자료가 없습니다';
  }
  if (id === 'questions' || id === 'formMake') {
    const job=s && activeFormJob(s);
    if (s && !job) return '과목을 먼저 골라 주세요';
    if (job && !job.made && !settled(job)) return '단원 고르기를 먼저 마쳐 주세요';
    if(id==='formMake' && job && !job.made)return nextWhy(issuesOf(job.template));
    return null;
  }
  if (!w.survey) return '응답 파일을 먼저 올려 주세요';
  if (id === 'pairs' || id === 'expr') {
    return cupDone(w) ? null : `${copyOf(kind).competency} 순서를 먼저 확정해 주세요`;
  }
  if (id === 'toneCheck') {
    if (!cupDone(w)) return `${copyOf(kind).competency} 순서를 먼저 확정해 주세요`;
    if (!pairsDone(w)) return '문장 고르기를 먼저 마쳐 주세요';
    return null;
  }
  if (id === 'work' || id === 'export') {
    return cupDone(w) || hasAnyDraft(w) ? null : `${copyOf(kind).competency} 순서를 정하면 열립니다`;
  }
  return null;
}

/** 화면별 「지금 할 일」 한 줄 */
export function todoLine(w: Work, id: ScreenId, kind: Tab = 'subj'): string {
  const c = copyOf(kind);
  switch (id) {
    case 'subject':
      return '과목을 고르거나 응답을 기다리는 설문을 이어서 여세요';
    case 'units':
      return '단원을 하나 이상 고르고 주로 한 활동을 골라 주세요';
    case 'questions':
      return '설문 문항을 우리 반 수업에 맞게 고치세요';
    case 'formMake':
      return '내 구글 계정에 설문을 만들고 학생 주소를 복사하세요';
    case 'upload':
      return w.survey ? c.todoUploadLoaded : '설문 응답 파일을 올려 주세요';
    case 'cup':
      return playDone(w.cup?.play) && !cupDone(w)
        ? `완성된 ${c.competency} 순서를 확인한 뒤 「다음 단계」를 눌러 순서를 저장하세요`
        : cupDone(w)
          ? `확정한 ${c.competency} 순서를 확인하세요`
          : c.todoCupPick;
    case 'pairs':
    case 'expr':
      return pairsDone(w) ? '고른 문장을 확인하고 다음으로 넘어가세요' : c.todoPairs;
    case 'toneCheck':
    case 'tone':
      return c.todoTone;
    case 'work':
      return SHOW_BATCH_DRAFT ? '전체 초안 만들기' : '학생별 초안 확인';
    case 'export':
      return c.todoExport;
    default:
      return '';
  }
}

/** 단계 막대 아래 한 줄: 잠긴 단계가 언제 열리는지 */
export function lockNotes(w: Work, hasSurvey: boolean, kind: Tab = 'subj', group: StepGroup = 'write', s?: AppState): string[] {
  if (group === 'form') {
    return activeFormJob(s) ? [] : ['과목을 고르면 단원 고르기가 열립니다'];
  }
  if (!hasSurvey) return ['응답 파일을 올리면 다음 단계가 열립니다'];
  const out: string[] = [];
  if (lockReason(w, 'pairs', kind)) {
    out.push(`문장 고르기 · 작업 표 · 내보내기는 ${copyOf(kind).cupTitle}에서 순서를 확정하면 열립니다`);
  } else if (lockReason(w, 'toneCheck', kind)) {
    out.push('표현 정하기는 문장 고르기를 모두 마치면 열립니다');
  }
  return out;
}
