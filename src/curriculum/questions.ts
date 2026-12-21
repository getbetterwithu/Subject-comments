// 질문 은행 파일을 필요한 과목만 읽음
import type { QuestionBank } from './bank';
import type { Revision } from './types';

const files = import.meta.glob<QuestionBank>('./questions/*.json', { import: 'default' });

/** 그 과목의 질문 은행. 아직 만들지 않았으면 null */
export const loadQuestionBank = async (subject: string, revision: Revision): Promise<QuestionBank | null> =>
  (await files[`./questions/${revision}-${subject}.json`]?.()) ?? null;
