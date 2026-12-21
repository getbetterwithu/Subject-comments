import type { Focus } from '../ai/tasks/unitQuestions';
import type { SurveyItem } from '../forms/types';

/** 단원에 딸린 설문 문항 */
export interface BankItem extends SurveyItem { unitId: string; codes: string[]; focus?: Focus }
