/** 설문 올리기의 순수 계산 */
import type { ColumnInfo, DetectedSurvey, StudentResponse } from '../../survey/types';
import type { SurveySlice } from '../../types';
import { buildSurvey } from '../../survey/detect';
import { applyColumnRoles, type RoleChange } from '../../survey/roles';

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
