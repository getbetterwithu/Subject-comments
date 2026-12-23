// 4. 말투 지침: 고른 샘플 문장 + 예전 세특 + 다듬기 요청 → 모든 학생에게 적용할 말투 지침.

import { plainWords } from '../../rules/bannedWords';
import { type SchoolInfo, type TaskDef, type WritingMode, cleanList, modeFocus, modeName, obj, renderRequests, str, strArr } from './common';

export interface StyleGuideInput {
  mode: WritingMode;
  subjectName: string;
  /** 학교급·학년(모르면 없음). 중학교면 맨 앞 고정 문서가 중학교 기재요령이 됨 */
  school?: SchoolInfo;
  chosenSentences: string[];
  /** 선생님이 붙여 넣은 예전 세특(선택). */
  pastWritings: string[];
  /** 표현 월드컵에서 받은 다듬기 요청 전부(오래된 것 → 최신). */
  requests: string[];
}

export interface StyleGuide {
  endings: string[];
  sentenceLength: string;
  structure: string;
  avoid: string[];
  requestRules: string[];
}

export interface StyleGuideOutput {
  guide: StyleGuide;
  /** 초안 프롬프트에 그대로 넣을 지침 문장(한 덩어리). */
  text: string;
}

export const styleGuideSchema = obj({
  guide: obj({ endings: strArr, sentenceLength: str, structure: str, avoid: strArr, requestRules: strArr }),
  text: str,
});

export const styleGuideTask: TaskDef<StyleGuideInput, StyleGuideOutput> = {
  name: 'styleGuide',
  clean: (o) => ({ ...o, text: plainWords(o.text, true) }),
  build: (input) => ({
    effort: 'medium',
    maxTokens: 4000,
    schema: styleGuideSchema,
    system: `# 작업: 말투 지침 만들기

선생님이 고른 샘플 문장과 예전에 쓴 글을 보고, 이 선생님의 ${modeName(input.mode, input.subjectName, input.school)} 말투를 다른 학생 초안에도 똑같이 적용할 수 있게 지침으로 정리한다.

- endings: 자주 쓰는 문장 끝 표현(예: 「~함」, 「~보임」, 「~드러남」). 샘플에 실제로 나온 것만.
- sentenceLength: 한 문장 길이(한글 글자 수 범위)와 문장 수 경향.
- structure: 문장을 잇는 순서(예: 활동 장면 → 행동 → 드러난 역량 → 변화).
- avoid: 샘플에서 피한 표현, 요청에서 하지 말라고 한 것.
- requestRules: 다듬기 요청 하나하나를 앞으로 계속 지킬 규칙으로 옮긴다. 요청을 빠뜨리지 않고 순서대로 쓴다. 두 요청이 부딪치면 뒤(최신) 요청을 따르고, 부딪치지 않는 요청은 모두 남긴다. 요청이 없으면 빈 목록.
- text: 위 내용을 초안 작성자에게 줄 지시문 5~8줄로 정리. 샘플 문장을 통째로 옮기지 않는다(샘플 원문은 초안 작성자에게 따로 함께 간다).
- 샘플에 없는 규칙을 만들지 않는다. 샘플 문장에서 실제로 확인되는 끝맺음, 길이, 짜임만 적고, 샘플에 나타나지 않은 습관(예: 어려움을 별도 문장으로 쓰기, 변화 문장을 반드시 넣기)을 지침으로 지어내지 않는다. 확인되지 않으면 그 항목은 비우거나 「샘플에서 확인되지 않음」이라고 쓴다.
- 예전 글에 학교명, 학생 이름, 대회명 같은 기재 금지 내용이 있어도 지침에 옮기지 않는다.${modeFocus(input.mode, 'draft')}`,
    user: [
      `## 고른 샘플 문장\n${input.chosenSentences.join('\n') || '(없음)'}`,
      `## 예전에 쓴 글\n${input.pastWritings.length ? input.pastWritings.map((w, i) => `<글 ${i + 1}>\n${w}`).join('\n\n') : '(없음)'}`,
      `## 다듬기 요청(1번이 가장 오래됨)\n${renderRequests(cleanList(input.requests))}`,
    ].join('\n\n'),
  }),
};
