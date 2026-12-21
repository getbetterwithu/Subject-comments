/** 체험 작업에서는 초안을 세 명까지만 씀(AI를 부르는 양을 줄이려고). workLogic과 jobs가 함께 씀 */
import type { StudentWork, Work } from '../types';
import { DEMO_SHEET } from './jobId';

export const DEMO_DRAFT_LIMIT = 3;
export const DEMO_LIMIT_MESSAGE = `체험에서는 ${DEMO_DRAFT_LIMIT}명까지만 써 볼 수 있습니다.`;

/** 체험 응답이 올라온 작업인지. 뒤에서 도는 쓰기도 알 수 있게 지금 연 작업이 아니라 자료를 봄 */
export const isDemoWork = (w: Work): boolean => w.survey?.table?.sheetName === DEMO_SHEET;

const hasWritten = (st: StudentWork | undefined): boolean => !!st && (!!st.draft.trim() || (st.history?.length ?? 0) > 0);

/** 초안을 더 쓸 수 있는 학생 수. 체험이 아니면 끝이 없음. busy: 지금 쓰고 있는 학생 줄 */
export function demoRoom(w: Work, busy: ReadonlySet<number>): number {
  if (!isDemoWork(w)) return Infinity;
  const used = new Set(busy);
  for (const [row, st] of Object.entries(w.students)) if (hasWritten(st)) used.add(Number(row));
  return Math.max(0, DEMO_DRAFT_LIMIT - used.size);
}

/** 이 학생의 초안을 (다시) 쓸 수 있는지. 이미 쓴 세 명은 몇 번이고 다시 써 볼 수 있음 */
export const demoCanDraft = (w: Work, row: number, busy: ReadonlySet<number>): boolean =>
  hasWritten(w.students[String(row)]) || demoRoom(w, busy) > 0;
