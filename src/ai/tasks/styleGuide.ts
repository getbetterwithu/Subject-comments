// 4. 말투 지침: 고른 샘플 문장 + 예전 세특 + 다듬기 요청 → 모든 학생에게 적용할 말투 지침.

import { type TaskDef, type WritingMode, modeName, obj, str, strArr } from './common';

export interface StyleGuideInput {
  mode: WritingMode;
  subjectName: string;
  chosenSentences: string[];
  /** 선생님이 붙여 넣은 예전 세특(선택). */
  pastWritings: string[];
  /** 표현 월드컵에서 받은 다듬기 요청 목록. */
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
  build: (input) => ({
    effort: 'medium',
    maxTokens: 4000,
    schema: styleGuideSchema,
    system: `# 작업: 말투 지침 만들기

선생님이 고른 샘플 문장과 예전에 쓴 글을 보고, 이 선생님의 ${modeName(input.mode, input.subjectName)} 말투를 다른 학생 초안에도 똑같이 적용할 수 있게 지침으로 정리한다.

- endings: 자주 쓰는 문장 끝 표현(예: 「~함」, 「~보임」, 「~드러남」). 샘플에 실제로 나온 것만.
- sentenceLength: 한 문장 길이(한글 글자 수 범위)와 문장 수 경향.
- structure: 문장을 잇는 순서(예: 활동 장면 → 행동 → 드러난 역량 → 변화).
- avoid: 샘플에서 피한 표현, 요청에서 하지 말라고 한 것.
- requestRules: 다듬기 요청에서 읽어 낸, 앞으로 계속 지킬 규칙. 요청이 없으면 빈 목록.
- text: 위 내용을 초안 작성자에게 줄 지시문 5~8줄로 정리. 샘플 문장을 통째로 옮기지 않는다.
- 예전 글에 학교명, 학생 이름, 대회명 같은 기재 금지 내용이 있어도 지침에 옮기지 않는다.`,
    user: [
      `## 고른 샘플 문장\n${input.chosenSentences.join('\n') || '(없음)'}`,
      `## 예전에 쓴 글\n${input.pastWritings.length ? input.pastWritings.map((w, i) => `<글 ${i + 1}>\n${w}`).join('\n\n') : '(없음)'}`,
      `## 다듬기 요청\n${input.requests.length ? input.requests.map((r) => `- ${r}`).join('\n') : '(없음)'}`,
    ].join('\n\n'),
  }),
};
