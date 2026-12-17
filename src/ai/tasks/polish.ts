// 7. 교정 단계(경량 모델): 코드 검사·검수 지적·문법 깨짐·중복·어색함만 최소 수정(내용 추가·삭제 금지).
// 교정 뒤 2차 코드 검사(checkText + checkQuality block)와 어절 유사도·바이트 한도로 검증한다.

import {
  type Question, type StudentResponses, type TaskDef, type WritingMode,
  cleanList, clubBodyProblems, modeName, obj, renderQuestions, renderStudent, str, strArr,
} from './common';
import { checkText, niceBytes, sentenceSpans, type CustomBanned, type RecordKind } from '../../rules/check';
import { wordSimilarity } from '../../rules/overlap';
import { checkQuality } from '../../rules/qualityRules';

export interface PolishReviewNote {
  stage: 2 | 3;
  quote: string;
  message: string;
  basis?: string;
}

export interface PolishInput {
  mode: WritingMode;
  recordKind?: RecordKind;
  subjectName: string;
  questions: Question[];
  student: StudentResponses;
  draft: string;
  /** 넘지 말아야 할 바이트 한도 */
  maxBytes: number;
  /** 1차 코드 검사(checkText + checkQuality)에서 전달된 지적 사유 */
  codeIssues: string[];
  /** 2·3단계 검수 지적(단순 치환하지 않고 참고용으로만 사용) */
  reviewIssues: PolishReviewNote[];
  /** 말투 참고용 샘플 문장(있을 때만) */
  styleSamples?: string[];
  /** 체크된 교실 활동 목록(있을 때만) */
  classActivities?: string[];
  /** 사용자 추가 금지어(학교명·축제명 등) */
  customBanned?: CustomBanned[];
}

export interface PolishChange {
  before: string;
  after: string;
  reason: string;
}

export interface PolishFactSuspect {
  quote: string;
  reason: string;
}

export interface PolishOutput {
  polished: string;
  changes: PolishChange[];
  factSuspects: PolishFactSuspect[];
  unresolved: string[];
}

export const polishSchema = obj({
  polished: str,
  changes: {
    type: 'array',
    items: obj({ before: str, after: str, reason: str }),
  },
  factSuspects: {
    type: 'array',
    items: obj({ quote: str, reason: str }),
  },
  unresolved: strArr,
});

/** 어절 유사도 기본 하한(지적이 문장 절반 이상에 몰린 경우에만 완화) */
export const MIN_POLISH_SIMILARITY = 0.55;
export const MIN_POLISH_SIMILARITY_HEAVY = 0.4;

export function minPolishSimilarity(input: PolishInput): number {
  const sentCount = Math.max(
    1,
    sentenceSpans(input.draft).filter(({ start, end }) => input.draft.slice(start, end).trim().length > 0).length,
  );
  const totalIssues = input.codeIssues.length + input.reviewIssues.length;
  return totalIssues >= Math.ceil(sentCount / 2) && totalIssues >= 2
    ? MIN_POLISH_SIMILARITY_HEAVY
    : MIN_POLISH_SIMILARITY;
}

function renderPolishIssues(input: PolishInput): string {
  const lines: string[] = [];
  if (input.codeIssues.length) {
    lines.push('### 코드 검사 지적');
    for (const c of input.codeIssues) lines.push(`- ${c}`);
  }
  if (input.reviewIssues.length) {
    lines.push('### 검수 지적(단순 치환 금지, 참고해 문맥·규칙에 맞게 다듬기)');
    for (const r of input.reviewIssues) {
      const basis = r.basis ? ` [${r.basis}]` : '';
      lines.push(`- (${r.stage}단계${basis}) 「${r.quote}」: ${r.message}`);
    }
  }
  return lines.length ? lines.join('\n') : '(지적 없음)';
}

export const polishTask: TaskDef<PolishInput, PolishOutput> = {
  name: 'polish',
  retryOnCheck: 1,
  build: (input) => {
    const maxChars = Math.floor(input.maxBytes / 3);
    const samples = cleanList(input.styleSamples);
    return {
      effort: 'low',
      maxTokens: 6000,
      schema: polishSchema,
      system: `# 작업: ${modeName(input.mode, input.subjectName)} 초안 교정

이미 작성된 초안에서 문법 깨짐, 의미 중복, 어색한 표현, 전달된 코드·검수 지적만 최소한으로 다듬는다.

## 절대 규칙
1. **내용 추가·삭제 금지**: 학생 응답에 없는 사실(활동, 결과물, 수치, 역할, 원인)을 한 글자도 새로 넣지 않는다. 근거가 있는 기존 사실도 임의로 빼지 않는다.
2. **최소 수정**: 지적이 있거나 문법·중복·어색함이 분명한 구절만 고치고, 멀쩡한 문장은 그대로 둔다. 전체를 새로 쓰지 않는다.
3. **검수 제안 단순 치환 금지**: 검수 지적의 제안 문구를 그대로 복사해 끼워 넣지 말고, 문맥과 공통 규칙(명사형 어미, 특수문자·비율 쌍점 금지, 상대 시간어 금지, 강한 구어체 금지)에 맞게 자연스럽게 고친다.
4. **어려움·빈 연결·반복 정리**: 어려움 단독 문장은 극복 행동·변화 문장 안의 부사절로 합치거나 근거가 부족하면 덜어낸다. 「이후 학습을 이어 가며」류 빈 연결과 인접 문장 2어절 반복을 해소한다.
5. **사실 의심 처리(자동 수정 금지)**: 학생 응답 자체가 교과 사실과 어긋나거나 모호한 구절(예: 과학 오개념)은 본문을 임의로 교과 지식으로 고쳐 쓰지 말고 factSuspects에 원문 구절(quote)과 이유(reason)만 적는다.
6. **분량 한도**: 절대 ${input.maxBytes}바이트(한글 약 ${maxChars}자)를 넘지 않는다.
7. **변경 기록**: 고친 곳마다 changes에 고치기 전(before), 고친 뒤(after), 이유(reason)를 적는다. 근거 부족으로 못 고친 지적은 unresolved에 적는다.`,
      user: [
        `## 문항\n${renderQuestions(input.questions)}`,
        `## 학생 응답\n${renderStudent(input.student)}`,
        `## 현재 초안\n${input.draft}`,
        `## 전달된 지적\n${renderPolishIssues(input)}`,
        samples.length ? `## 말투 참고 샘플(내용 차용 금지)\n${samples.join('\n')}` : '',
      ]
        .filter(Boolean)
        .join('\n\n'),
    };
  },
  check: (out, input) => {
    const problems: string[] = [];
    const text = out.polished.trim();
    if (!text) {
      problems.push('교정된 초안이 비어 있음');
      return problems;
    }
    const bytes = niceBytes(text);
    if (bytes > input.maxBytes) {
      problems.push(`바이트 한도 초과(${bytes}Byte > ${input.maxBytes}Byte)`);
    }
    const kind: RecordKind = input.recordKind ?? (input.mode === 'club' ? 'club' : 'subject');
    const ruleRes = checkText(text, { kind, limit: input.maxBytes, custom: input.customBanned });
    for (const iss of ruleRes.issues) {
      if (iss.kind === 'bytes') continue;
      problems.push(`코드 검사 위반(${iss.kind}): 「${iss.text}」`);
    }
    const qIssues = checkQuality(text, { activities: input.classActivities }).filter((q) => q.level === 'block');
    for (const q of qIssues) {
      problems.push(`문장 품질 위반(${q.id}, ${q.sentenceNo}번 문장): ${q.reason}`);
    }
    const minSim = minPolishSimilarity(input);
    const sim = wordSimilarity(input.draft, text);
    if (sim < minSim) {
      problems.push(`원문 대비 너무 많이 바뀜(어절 유사도 ${sim.toFixed(2)} < ${minSim.toFixed(2)})`);
    }
    if (input.mode === 'club') {
      problems.push(...clubBodyProblems(text, input.subjectName));
    }
    return problems;
  },
};
