/**
 * 작업에서 AI에 넘길 학교급·학년을 읽음(280: 중1 수학 말투 미리보기에 고등 수학이 나오던 것).
 * - 학교급: 설문 올리기의 「중학교」 토글(survey.level). 없으면(280 이전 저장본) 모름.
 * - 학년: 학급·학년 칸이나 학번(10305 → 1학년)에서 읽은 반 정보가 한 학년뿐일 때만. 여러 학년이 섞였거나 모르면 비움.
 * 학교급과 학년은 학생 개인정보가 아니므로 가리지 않음.
 */
import type { Work } from '../types';
import type { SchoolInfo } from '../ai/tasks/common';
import { classOf } from './jobStore';

export function schoolOf(w: Work | undefined): SchoolInfo | undefined {
  const sv = w?.survey;
  const level = sv?.level;
  if (!sv || (level !== 'middle' && level !== 'high')) return undefined;
  const g = Number(/^([1-6])학년/.exec(classOf(sv.table.rows, sv.detected))?.[1] ?? 0);
  return g >= 1 && g <= 3 ? { level, grade: g } : { level };
}
