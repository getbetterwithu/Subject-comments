/**
 * 나중에 올린 응답 파일의 칸 제목을 이 설문의 문항에 이어 줌.
 * 제목은 앞뒤 공백과 끝의 「(*)」「*」만 빼고 같아야 한다.
 * 글이 조금만 달라도 못 찾은 것으로 돌린다. 추측으로 붙이지 않음.
 * 제목을 다듬는 규칙은 src/survey/detect.ts cleanTitle 과 같다.
 */
import { cleanTitle } from '../survey/detect';
import { STUDENT_ID_TITLE, STUDENT_NAME_TITLE } from './googleForm';
import { hasChoice, type SurveyTemplate } from './types';

export type MatchPart = 'id' | 'name' | 'choice' | 'write';

export interface ColumnLink {
  index: number;
  header: string;
  found: boolean;
  itemId?: string;
  competency?: string;
  part?: MatchPart;
}

export interface MissingQuestion {
  itemId: string;
  competency: string;
  part: 'choice' | 'write';
  question: string;
}

export interface MatchResult {
  columns: ColumnLink[];
  /** 설문의 고르기·쓰기 중 칸을 못 찾은 것 */
  missing: MissingQuestion[];
}

interface Slot {
  itemId: string;
  competency: string;
  part: 'choice' | 'write';
  question: string;
}

function slotsOf(template: SurveyTemplate): Slot[] {
  const slots: Slot[] = [];
  for (const item of template.items) {
    if (hasChoice(item)) {
      slots.push({
        itemId: item.id,
        competency: item.competency,
        part: 'choice',
        question: item.choice.question.trim(),
      });
    }
    slots.push({
      itemId: item.id,
      competency: item.competency,
      part: 'write',
      question: item.write.question.trim(),
    });
  }
  return slots;
}

/**
 * headers는 응답 파일 첫 줄(원문). 순서는 파일 칸 순서.
 * 같은 제목이 설문에 두 번이면 어느 역량인지 알 수 없어 그 칸은 못 찾음.
 * 이미 한 문항에 이어진 제목이 또 나오면 뒤 칸도 못 찾음.
 */
export function matchResponseColumns(template: SurveyTemplate, headers: readonly string[]): MatchResult {
  const slots = slotsOf(template);
  const counts = new Map<string, number>();
  for (const slot of slots) counts.set(slot.question, (counts.get(slot.question) ?? 0) + 1);
  const used = new Set<number>();
  const columns: ColumnLink[] = headers.map((header, index) => {
    const title = cleanTitle(header);
    if (title === STUDENT_ID_TITLE) return { index, header, found: true, part: 'id' };
    if (title === STUDENT_NAME_TITLE) return { index, header, found: true, part: 'name' };
    if (title === '' || (counts.get(title) ?? 0) !== 1) return { index, header, found: false };
    const slotIndex = slots.findIndex((slot, i) => !used.has(i) && slot.question === title);
    if (slotIndex < 0) return { index, header, found: false };
    used.add(slotIndex);
    const slot = slots[slotIndex];
    return { index, header, found: true, itemId: slot.itemId, competency: slot.competency, part: slot.part };
  });
  const missing = slots.filter((_, i) => !used.has(i)).map((slot) => ({
    itemId: slot.itemId,
    competency: slot.competency,
    part: slot.part,
    question: slot.question,
  }));
  return { columns, missing };
}
