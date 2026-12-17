// 6. 검수 2·3단계: 2단계 기재요령 위반(조항), 3단계 응답 근거 대조(응답에 없는 사실·부풀린 정도).
// 1단계(바이트, 명사형 어미, 특수문자, 금지어)는 코드 검사(src/rules)가 함.

import {
  type Question, type StudentResponses, type TaskDef, type WritingMode,
  modeFocus, modeName, obj, renderQuestions, renderStudent, str,
} from './common';

export interface ReviewInput {
  mode: WritingMode;
  subjectName: string;
  questions: Question[];
  student: StudentResponses;
  draft: string;
}

export interface ReviewOutput {
  violations: { quote: string; clause: string; reason: string; suggestion: string }[];
  evidenceIssues: { quote: string; type: 'not_in_response' | 'exaggerated'; reason: string; suggestion: string }[];
}

export const reviewSchema = obj({
  violations: { type: 'array', items: obj({ quote: str, clause: str, reason: str, suggestion: str }) },
  evidenceIssues: {
    type: 'array',
    items: obj({
      quote: str,
      type: { type: 'string', enum: ['not_in_response', 'exaggerated'] },
      reason: str,
      suggestion: str,
    }),
  },
});

export const reviewTask: TaskDef<ReviewInput, ReviewOutput> = {
  name: 'review',
  build: (input) => ({
    effort: 'low',
    maxTokens: 6000,
    schema: reviewSchema,
    system: `# 작업: ${modeName(input.mode, input.subjectName)} 초안 검수

두 가지를 본다. 문제가 없으면 빈 목록을 돌려준다. 억지로 찾지 않는다.

## 2단계: 기재요령 위반(violations)
- 위 기재요령 발췌에 어긋나는 부분만 표시한다(기재 금지 사항, 학교명, 세특 입력 불가 항목, 단순 나열 등).
- quote: 초안에서 문제 부분을 그대로 옮긴 구절. clause: 근거 조항 번호(예: 「1-3 나」, 「4-3 3)」). reason: 한 문장. suggestion: 고친 문구 또는 빼라는 말.

## 3단계: 응답 근거 대조(evidenceIssues)
- 초안의 각 문장을 학생 응답과 맞대어 본다.
- 응답 내용을 「정리함」, 「해석함」, 「설명함」처럼 행동 동사로 옮긴 것은 문제가 아니다.
- 설문 문항 질문 자체에 전제된 내용(예: 문항이 「처음에 어렵게 느낀 내용」이나 「기억에 남는 단원」을 묻고 학생이 단원·개념명을 답한 경우)은 문항 맥락상 근거가 있는 것으로 인정하며 not_in_response로 잡지 않는다. 단, 같은 학생이 다른 문항에서 정반대로 답한 모순이나 질문 전제를 넘어선 구체 활동·과정 창작은 지적한다.
- 응답에 없는 사실(활동, 결과물, 수치, 역할)을 더한 곳은 type을 not_in_response로 표시한다.
- 응답보다 정도를 부풀린 곳(「조금」을 「깊이」로, 한 번을 「꾸준히」로, 근거 없는 「탁월함」 등)은 type을 exaggerated로 표시한다.
- quote는 초안 원문 그대로 적는다.
- suggestion은 단순 문자열 치환용이 아니라 교정 단계 참고용으로, 응답 근거에 맞추어 쓰되 상대 시간어(올해·올겨울·요즘·최근·이번·현재·1~12월), 강한 구어체(오락가락·헷갈려·생각보다 등), 어색한 종결(「~하게 됨」 등)을 넣지 않는다.${modeFocus(input.mode, 'review', input.questions)}`,
    user: `## 문항\n${renderQuestions(input.questions)}\n\n## 학생 응답\n${renderStudent(input.student)}\n\n## 초안\n${input.draft}`,
  }),
  check: (out, input) => {
    const problems: string[] = [];
    const norm = (s: string) => s.replace(/\s+/g, '');
    const body = norm(input.draft);
    for (const v of [...out.violations, ...out.evidenceIssues]) {
      if (v.quote && !body.includes(norm(v.quote))) problems.push(`초안에 없는 구절을 인용함: ${v.quote.slice(0, 20)}`);
    }
    return problems;
  },
};
