// 6. 검수 2·3단계: 2단계 기재요령 위반(조항), 3단계 응답 근거 대조(응답에 없는 사실·부풀린 정도).
// 1단계(바이트, 명사형 어미, 특수문자, 금지어)는 코드 검사(src/rules)가 함.

import { plainWords } from '../../rules/bannedWords';
import {
  type SchoolInfo, type Question, type StudentResponses, type TaskDef, type WritingMode,
  modeFocus, modeName, modeTerms, obj, renderQuestions, renderStudent, str,
} from './common';

export interface ReviewInput {
  mode: WritingMode;
  subjectName: string;
  /** 학교급·학년(모르면 없음). 중학교면 맨 앞 고정 문서가 중학교 기재요령이 됨 */
  school?: SchoolInfo;
  questions: Question[];
  student: StudentResponses;
  draft: string;
  /** 선생님이 확인한 이 학생의 참여 활동(체크된 것). 활동 이름 자체는 근거 있음으로 봄 */
  classActivities?: string[];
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
  clean: (o) => ({
    violations: o.violations.map((v) => ({ ...v, reason: plainWords(v.reason), suggestion: plainWords(v.suggestion) })),
    evidenceIssues: o.evidenceIssues.map((v) => ({ ...v, reason: plainWords(v.reason), suggestion: plainWords(v.suggestion) })),
  }),
  build: (input) => {
    const mt = modeTerms(input.mode);
    return {
    effort: 'low',
    maxTokens: 6000,
    schema: reviewSchema,
    system: `# 작업: ${modeName(input.mode, input.subjectName, input.school)} 초안 검수

두 가지를 본다. 문제가 없으면 빈 목록을 돌려준다. 억지로 찾지 않는다.
문제가 아니거나 응답과 일치하면 절대로 항목을 내지 않는다. reason에 「문제 없음」「일치함」「문제가 되지 않음」「위반 아님」처럼 문제가 없다는 결론을 적는 항목은 금지한다.

## 2단계: 기재요령 위반(violations)
- 위 기재요령 발췌에 어긋나는 부분만 표시한다(기재 금지 사항, 학교명, ${mt.record} 입력 불가 항목, 단순 나열 등).
- quote: 초안에서 문제 부분을 그대로 옮긴 구절. clause: 근거 조항 번호(예: 「1-3 나」, 「4-3 3)」). reason: 한 문장. suggestion: 고친 문구 또는 빼라는 말.
- 성적, 점수, 등급과 그 변화(「30점대에서 40점대로」, 「성적이 향상됨」)를 쓴 곳은 기재요령 위반으로 표시한다.
- 선생님 기준도 여기서 함께 본다(clause는 「선생님 기준」): 학생 속마음을 옮겨 적은 서술(「흥미를 보이며」, 「알게 되었다고 정리함」, 「느꼈다고 밝힘」 등), 교사를 높인 말(「선생님께」, 「말씀드림」, 「여쭈어」 등), 교사가 관찰할 수 없는 감상만으로 된 문장. suggestion에는 교사가 본 행동으로 바꾼 문구를 쓴다.

## 3단계: 응답 근거 대조(evidenceIssues)
- 초안의 각 문장을 학생 응답과 맞대어 본다.
- 응답 내용을 「정리함」, 「해석함」, 「설명함」처럼 행동 동사로 옮긴 것은 문제가 아니다.
- 설문 문항 질문 자체에 전제된 내용(예: 문항이 「처음에 어렵게 느낀 내용」이나 「${mt.exampleQuestion}」을 묻고 학생이 ${mt.exampleAnswer}을 답한 경우)은 문항 맥락상 근거가 있는 것으로 인정하며 not_in_response로 잡지 않는다. 단, 같은 학생이 다른 문항에서 정반대로 답한 모순이나 질문 전제를 넘어선 구체 활동·과정 창작은 지적한다.
- 「선생님이 확인한 참여 활동」 목록에 있는 활동(발표함, 보고서로 제출함, 친구에게 설명함, 문제를 만듦 등)은 응답에 없어도 근거가 있다. 활동 이름이나 수단만으로 not_in_response를 내지 않는다. 그 활동에서 한 내용(발표 주제, 보고서 내용, 결과)만 응답과 대조한다.
- 응답에 없는 사실(목록에 없는 활동, 결과물, 수치, 역할)을 더한 곳은 type을 not_in_response로 표시한다.
- 응답보다 정도를 부풀린 곳(「조금」을 「깊이」로, 한 번을 「꾸준히」로, 근거 없는 「탁월함」 등)은 type을 exaggerated로 표시한다.
- 「선생님이 확인한 참여 활동」 이름 안에 든 말(이름이 「아주 작은 세계 탐구」이면 「아주」)은 부풀림이 아니다. 활동 이름을 그대로 옮긴 부분은 exaggerated로 잡지 않는다.
- 교사가 그 문장의 한 일을 보고 내린 판단(어떤 역량이 어떤 모습으로 드러났다는 평가, 「~하는 탐구력을 보임」, 「~하는 학생으로」)은 같은 문장의 한 일이 뒷받침하면 응답에 같은 말이 없어도 not_in_response가 아니다. 판단이 한 일보다 크면 exaggerated로 표시하고, suggestion에는 판단을 빼라고 하지 말고 한 일에 맞는 크기로 고친 문구를 쓴다.
- quote는 초안 원문 그대로 적는다.
- suggestion은 단순 문자열 치환용이 아니라 교정 단계 참고용으로, 응답 근거에 맞추어 쓰되 상대 시간어(올해·올겨울·요즘·최근·이번·현재·1~12월. 「6월 민주 항쟁」처럼 사건 이름에 든 달은 괜찮음), 강한 구어체(오락가락·헷갈려·생각보다 등), 어색한 종결(「~하게 됨」 등)을 넣지 않는다.
- suggestion도 선생님 기준을 지킨다: 「이해함」, 「알게 됨」, 「알게 된 내용」, 「생각함」, 「느낌」, 「관심을 보임」, 「생각을 정리함」 같은 속마음 서술로 바꾸라고 제안하지 않고, 교사가 본 행동이나 체크된 수단(「~을 발표함」, 「~을 보고서로 제출함」)으로 제안한다. 체크된 활동을 빼라고 제안하지 않는다.
- reason은 쌍점이나 기호로 시작하지 않는다.${modeFocus(input.mode, 'review', input.questions)}`,
    user: `## 문항\n${renderQuestions(input.questions)}\n\n## 학생 응답\n${renderStudent(input.student)}\n\n## 선생님이 확인한 참여 활동\n${(input.classActivities ?? []).map((a) => a.trim()).filter(Boolean).map((a) => `- ${a}`).join('\n') || '(없음)'}\n\n## 초안\n${input.draft}`,
    };
  },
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

const NON_ISSUE_END_RE =
  /(?:문제\s*(?:가\s*)?없(?:음|다|으며|어\s*보임)?|문제가\s*되지\s*않(?:음|다)?|응답(?:과|내용과|과\s*내용이)?\s*일치(?:함|한다)?|근거(?:가\s*충분|와\s*일치|가\s*있어\s*문제\s*없)(?:함|음|다)?|위반(?:이|에)?\s*(?:아니|해당하지\s*않)(?:음|다)?|지적할\s*(?:사항|문제|부분)이?\s*없(?:음|다)?|적절(?:하게\s*(?:서술|반영|표현))?(?:함|됨|하다))$/;

/** 4-40: 검수 이유가 스스로 「문제 없음·일치함·문제가 되지 않음」으로 결론 내리는 비지적 항목인지 판별. */
export function isNonIssueReason(reasonOrMessage: string): boolean {
  const head = reasonOrMessage.split('→')[0] ?? reasonOrMessage;
  const cleaned = head
    .replace(/^(?:부풀림|응답에 없음)\s*:\s*/, '')
    .trim()
    .replace(/[.!?。！？\s]+$/, '');
  if (!cleaned) return false;
  const m = NON_ISSUE_END_RE.exec(cleaned);
  if (!m) return false;
  // 끝이 「문제 없음·적절함」이어도 그 앞에 문제를 가리키는 말이 있으면(「정도를 올려 썼으나 문장은 적절함」) 진짜 지적으로 남김
  const before = cleaned.slice(0, m.index);
  return !PROBLEM_HINT_RE.test(before);
}

/** 이유 앞부분에서 문제를 가리키는 말(부풀림·과장·없음·틀림·어긋남 등)이나 「~으나·~지만」 같은 뒤집는 연결 */
const PROBLEM_HINT_RE =
  /부풀|과장|올려\s*(?:썼|씀|적)|없(?:는|음|어|고|으나|지만)|근거\s*(?:가\s*)?(?:부족|약)|틀(?:리|림|렸)|어긋|불일치|다르|달라|위반(?!\s*(?:에|이)?\s*(?:해당하지|아니))|빠(?:졌|짐)|누락|지나치|(?:으나|지만|는데|하나)\s/;

/** 4-40: 「문제 없음·일치함」류 비지적 항목을 검수 결과 목록에서 제외. */
export function sanitizeReviewOutput(out: ReviewOutput): ReviewOutput {
  return {
    violations: out.violations.filter((v) => !isNonIssueReason(v.reason)),
    evidenceIssues: out.evidenceIssues.filter((e) => !isNonIssueReason(e.reason)),
  };
}

/**
 * 4-37·4-40: 현재 초안 기준으로 검수 항목의 quoteFound와 status('open'|'applied'|'dismissed')를 맞춘다.
 * - 현재 초안에서 인용구를 (공백 무시하고도) 못 찾으면 quoteFound=false, status는 open 유지(화면이 「인용 못 찾음」으로 따로 보임)
 * - 이유가 스스로 「문제 없음·일치함」 결론이면 status='dismissed'
 */
export function reconcileReviewIssues<
  T extends { quote: string; message: string; status?: 'open' | 'applied' | 'dismissed'; quoteFound?: boolean },
>(issues: readonly T[], currentDraft: string): T[] {
  const norm = (s: string) => s.replace(/\s+/g, '');
  const body = norm(currentDraft);
  return issues.map((issue) => {
    const q = issue.quote.trim();
    const quoteFound = !q || body.includes(norm(q));
    if (isNonIssueReason(issue.message)) {
      return { ...issue, quoteFound, status: 'dismissed' as const };
    }
    // 인용을 지금 초안에서 못 찾아도 반영 완료로 단정하지 않음(모델이 인용을 살짝 바꿨을 수 있음): open + quoteFound=false
    if (!quoteFound) {
      return { ...issue, quoteFound: false, status: issue.status === 'dismissed' ? ('dismissed' as const) : ('open' as const) };
    }
    return { ...issue, quoteFound: true, status: issue.status === 'dismissed' ? 'dismissed' : 'open' };
  });
}
