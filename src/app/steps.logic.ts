/**
 * 단계 막대의 순수 계산: 단계마다 실제로 끝냈는지, 열 수 있는지(못 열면 까닭), 화면별 「지금 할 일」.
 * 화면 그리기는 router.ts가 함.
 */
import type { ScreenId, Tab, Work } from '../types';
import { copyOf } from './copy';
import { SHOW_BATCH_DRAFT } from './features';
import { validOrder } from './screens/cup.logic';

export type StepState = 'done' | 'skip' | 'todo';

/**
 * 역량 순서를 확정했는지. 단계 막대의 완료 표시·잠금·표현 월드컵 화면이 모두 같은 기준(validOrder: 후보·대진과 맞는 순서)을 씀
 */
const cupDone = (w: Work): boolean => !!w.cup && validOrder(w.cup.candidates, w.cup.order, w.cup.play) !== null;

/** 대진·표현 진행 상태에서 「다 끝남」만 읽음(모양은 화면이 정하므로 느슨하게) */
const playDone = (play: unknown): boolean => {
  if (!play || typeof play !== 'object') return false;
  const p = play as { done?: unknown; b?: { done?: unknown } };
  return p.done === true || p.b?.done === true;
};

/** 학생 한 명이 끝났는지: 확인 완료이거나 근거 부족(초안을 만들지 않음) */
const studentFinished = (w: Work, row: number): boolean => {
  const st = w.students[String(row)];
  return !!st && (st.seen === true || st.status === '근거 부족');
};

/** 이 단계를 실제로 끝냈는지(건너뛴 말투는 skip) */
export function stepState(w: Work, id: ScreenId): StepState {
  switch (id) {
    case 'upload':
      return w.survey && w.survey.useQuestions.length > 0 && w.survey.title.trim() ? 'done' : 'todo';
    case 'cup':
      return cupDone(w) ? 'done' : 'todo';
    case 'tone':
      if (w.tone.used && w.styleGuide.trim()) return 'done';
      return w.tone.skipped ? 'skip' : 'todo';
    case 'expr':
      return (w.expr?.chosen.length ?? 0) > 0 && playDone(w.expr?.play) ? 'done' : 'todo';
    case 'work': {
      const rows = w.survey?.detected.students.map((s) => s.row) ?? [];
      return rows.length > 0 && rows.every((r) => studentFinished(w, r)) ? 'done' : 'todo';
    }
    default:
      return 'todo';
  }
}

/**
 * 이 단계를 열 수 없는 까닭(열 수 있으면 null). 열어도 할 수 있는 일이 없는 막다른 화면만 막음.
 * 설문 올리기는 늘 열림. 나머지는 설문이 있어야 하고, 표현 월드컵은 역량 순서가 있어야 함.
 */
export function lockReason(w: Work, id: ScreenId, kind: Tab = 'subj'): string | null {
  if (id === 'start' || id === 'settings' || id === 'upload') return null;
  if (!w.survey) return '설문을 먼저 올려 주세요';
  if (id === 'expr' && !cupDone(w)) return `${copyOf(kind).cupTitle}에서 순서를 먼저 확정해 주세요`;
  return null;
}

/** 화면별 「지금 할 일」 한 줄(시안 문구 기준) */
export function todoLine(w: Work, id: ScreenId, kind: Tab = 'subj'): string {
  const c = copyOf(kind);
  switch (id) {
    case 'upload':
      return w.survey ? c.todoUploadLoaded : '설문 파일을 올려 주세요';
    case 'cup':
      return playDone(w.cup?.play) && !cupDone(w)
        ? `완성된 ${c.competency} 순서를 확인한 뒤 「이 순서로 확정」을 누르세요`
        : cupDone(w)
          ? `확정한 ${c.competency} 순서를 확인하세요`
          : c.todoCupPick;
    case 'tone':
      return c.todoTone;
    case 'expr':
      return playDone(w.expr?.play)
        ? '선택한 문장을 확인한 뒤 「이 말투로 확정」을 누르세요'
        : '학생 응답을 보고 두 표현 가운데 더 마음에 드는 쪽을 누르세요';
    case 'work':
      return SHOW_BATCH_DRAFT ? '전체 초안 만들기' : '학생별 초안 확인';
    case 'export':
      return c.todoExport;
    default:
      return '';
  }
}

/** 단계 막대 아래 한 줄: 잠긴 단계가 언제 열리는지(마우스를 올리지 않아도 보이게) */
export function lockNotes(w: Work, hasSurvey: boolean, kind: Tab = 'subj'): string[] {
  if (!hasSurvey) return ['설문을 올리면 다음 단계가 열립니다'];
  const out: string[] = [];
  if (lockReason(w, 'expr', kind)) out.push(`표현 월드컵은 ${copyOf(kind).cupTitle} 순서를 확정하면 열립니다`);
  return out;
}
