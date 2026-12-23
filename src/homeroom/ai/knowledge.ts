import { parseBanned } from '../verify/banned';
import { parseRemedies } from '../verify/flaws';
import type { VerifyInput } from '../verify/pipeline';
import { parseGuides } from '../verify/plan';

// 지시문과 판정표. 시험에서 확인한 5차 묶음을 그대로 둠. 하나라도 읽지 못하면 서버를 켜지 않음.

// 설치본은 서버를 한 파일(server.mjs)로 묶으므로 실행 중에 파일을 읽지 않고 글로 넣어 둠
import planMd from './knowledge/근거판정.md?raw';
import writeMd from './knowledge/작성지침.md?raw';
import groundingMd from './knowledge/심사_근거대조.md?raw';
import qualityMd from './knowledge/심사_품질.md?raw';
import bannedJson from './knowledge/금지표현.json?raw';
import guidesJson from './knowledge/역량판정표.json?raw';
import remediesJson from './knowledge/처방표.json?raw';
import defaultsJson from './knowledge/defaults.json?raw';

export interface SurveyQuestion {
  id: string;
  short: string;
  title: string;
  help: string;
  competencies: string[];
  required: boolean;
  /** 학급 공통 고정 문항(1인 1역 등). true면 삭제·비활성 대상 아님 */
  fixed?: boolean;
}
export interface Survey {
  title: string;
  notice: string;
  questions: SurveyQuestion[];
}
export interface ToneSide {
  text: string;
  /** text 가운데 다른 부분 */
  diff: string;
  /** 판단이 놓인 자리(front: 문장 앞 / back: 문장 뒤) */
  judgmentPos?: 'front' | 'back';
}
export interface TonePair {
  id: number;
  focus: string;
  a: ToneSide;
  b: ToneSide;
}
interface Defaults {
  survey: Survey;
  ranks: { name: string; hint: string }[];
  tonePairs: TonePair[];
}

export const KNOWLEDGE: Required<Pick<VerifyInput, 'prompts' | 'banned' | 'guides' | 'remedies'>> = {
  prompts: { plan: planMd, write: writeMd, grounding: groundingMd, quality: qualityMd },
  banned: parseBanned(bannedJson),
  guides: parseGuides(guidesJson),
  remedies: parseRemedies(remediesJson),
};
export const DEFAULTS = JSON.parse(defaultsJson) as Defaults;
