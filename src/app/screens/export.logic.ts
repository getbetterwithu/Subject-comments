/** 내보내기의 순수 계산: 받을 줄, 숫자 요약, 다시 볼 학생 */
import type { Tab, Work } from '../../types';
import { copyOf } from '../copy';
import { subjectName } from '../../forms/templates';
import type { ExportInput } from '../../export/xlsx';
import { ruleCheck, limitBytes, fidelityOf, noRoom } from '../workLogic';
import { shouldSkipDraft } from '../../survey/fidelity';
import { niceBytes } from '../../rules/check';

export interface Flagged {
  row: number;
  studentId: string;
  name: string;
  bytes: number;
  limit: number;
  over: boolean;
  /** 1단계 검수 지적 수(바이트 초과 제외) */
  issues: number;
}

export interface ExportSummary {
  /** 엑셀에 들어갈 학생 수(초안이 있는 학생) */
  exported: number;
  /** 근거 부족으로 빠진 학생 수(AI가 근거 부족이라 한 학생 + 응답 충실도 부족으로 초안을 만들지 않는 학생) */
  notEnough: number;
  /** 초안이 아직 없는 학생 수(대기·오류) */
  noDraft: number;
  /** 남은 한도가 없어 초안을 만들지 않는 학생 수(공통과목 1학기 세특이 한도를 다 씀) */
  noRoom: number;
  /** 받을 학생 가운데 이름이 빈 학생 수 */
  noName: number;
  /** 받을 학생 가운데 바이트 초과 학생 수 */
  over: number;
  /** 다시 검수해야 하는 글(초안을 수정·되돌린 뒤 재검수 전)이 포함된 학생 수 */
  staleReview: number;
  flagged: Flagged[];
  /** 답이 모자라 엑셀에서 빠지는 학생(작업 표의 줄 번호와 학번·이름). 길이는 notEnough와 같음 */
  thin: ThinStudent[];
  input: ExportInput;
}

export interface ThinStudent {
  row: number;
  studentId: string;
  name: string;
}

/** 작업 표 타일과 같은 표시(이름이 없으면 학번) */
export const thinLabelOf = (t: ThinStudent): string => t.name || t.studentId || '이름 없음';

export function summarize(kind: Tab, w: Work, date: Date = new Date()): ExportSummary {
  const list = w.survey?.detected.students ?? [];
  const title = subjectName(w.survey?.title.trim() || '') || copyOf(kind).defaultTitle;
  const limit = limitBytes(kind, w);
  const thin: ThinStudent[] = [];
  let noDraft = 0;
  let none = 0;
  let staleReview = 0;
  const full = noRoom(kind, w);
  const rows: { studentId: string; name: string; text: string }[] = [];
  const flagged: Flagged[] = [];
  for (const s of list) {
    const st = w.students[String(s.row)];
    const text = (st?.draft ?? '').trim();
    // 다시 만들기에서 근거 부족이 나와도 앞 초안은 남으므로, 글이 있으면 받을 학생으로 셈
    if (!text && (st?.status === '근거 부족' || shouldSkipDraft(fidelityOf(w, s)))) {
      thin.push({ row: s.row, studentId: s.studentId, name: s.name });
      continue;
    }
    if (!text) {
      if (full) none++;
      else noDraft++;
      continue;
    }
    rows.push({ studentId: s.studentId, name: s.name, text });
    if (st && st.review !== null && st.reviewedDraft !== st.draft) staleReview++;
    const bytes = niceBytes(text);
    const issues = ruleCheck(kind, w, text).issues.filter((i) => i.kind !== 'bytes').length;
    const over = bytes > limit;
    if (over || issues) flagged.push({ row: s.row, studentId: s.studentId, name: s.name, bytes, limit, over, issues });
  }
  const input: ExportInput =
    kind === 'club'
      ? { subjectName: title, club: rows.map((r) => ({ ...r, clubName: title })), date }
      : { subjectName: title, subject: rows, date };
  return {
    exported: rows.length,
    notEnough: thin.length,
    noDraft,
    noRoom: none,
    noName: rows.filter((r) => !r.name).length,
    over: flagged.filter((f) => f.over).length,
    staleReview,
    flagged,
    thin,
    input,
  };
}
