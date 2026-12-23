import type { SurveyItem, SurveyTemplate } from './types';

export type SurveyIssueCode = 'empty-question' | 'few-options' | 'duplicate-option' | 'duplicate-question';

/** 만들기 전에 선생님에게 보여줄 문제 */
export interface SurveyIssue {
  code: SurveyIssueCode;
  itemId: string;
  /** choice: 고르기 질문, write: 쓰기 질문, options: 보기 */
  field: 'choice' | 'write' | 'options';
  message: string;
  /** 겹친 보기 글 */
  option?: string;
}

/** 고르기 질문이 있는 문항(예전 설문·기본 문항)만 고르기를 고칠 수 있음 */
function choiceOf(item: SurveyItem): NonNullable<SurveyItem['choice']> {
  if (!item.choice) throw new Error('고르기 질문이 없는 문항입니다.');
  return item.choice;
}

function cloneTemplate(template: SurveyTemplate): SurveyTemplate {
  return structuredClone(template);
}

function withItem(template: SurveyTemplate, itemId: string, change: (item: SurveyItem) => void): SurveyTemplate {
  const next = cloneTemplate(template);
  const item = next.items.find((it) => it.id === itemId);
  if (!item) throw new Error('없는 문항입니다.');
  change(item);
  return next;
}

/** 제목만 바꿈. 문항·역량은 그대로 */
export function editTitle(template: SurveyTemplate, title: string): SurveyTemplate {
  const next = cloneTemplate(template);
  next.title = title;
  return next;
}

/** 안내 문장만 바꿈 */
export function editIntro(template: SurveyTemplate, intro: string): SurveyTemplate {
  const next = cloneTemplate(template);
  next.intro = intro;
  return next;
}

/** 고르기 질문만 바꿈. 문항 이름과 역량은 따라감 */
export function editChoiceQuestion(template: SurveyTemplate, itemId: string, question: string): SurveyTemplate {
  return withItem(template, itemId, (item) => {
    choiceOf(item).question = question;
  });
}

/** 쓰기 질문만 바꿈. 문항 이름과 역량은 따라감 */
export function editWriteQuestion(template: SurveyTemplate, itemId: string, question: string): SurveyTemplate {
  return withItem(template, itemId, (item) => {
    item.write.question = question;
  });
}

/** 고르기를 하나(false) 또는 여러 개(true)로 바꿈 */
export function setChoiceMultiple(template: SurveyTemplate, itemId: string, multiple: boolean): SurveyTemplate {
  return withItem(template, itemId, (item) => {
    choiceOf(item).multiple = multiple;
  });
}

/** 답의 예. 학생 설문에는 나가지 않음. 빈 글이면 칸을 지움 */
export function editExample(template: SurveyTemplate, itemId: string, example: string): SurveyTemplate {
  return withItem(template, itemId, (item) => {
    if (example.trim() === '') delete item.example;
    else item.example = example;
  });
}

/** 선생님이 바꿀 곳 메모. 빈 글이면 칸을 지움 */
export function editTeacherHint(template: SurveyTemplate, itemId: string, hint: string): SurveyTemplate {
  return withItem(template, itemId, (item) => {
    if (hint.trim() === '') delete item.teacherHint;
    else item.teacherHint = hint;
  });
}

/** 보기 추가. at를 생략하면 맨 뒤. 원본은 그대로 */
export function addOption(template: SurveyTemplate, itemId: string, option: string, at?: number): SurveyTemplate {
  return withItem(template, itemId, (item) => {
    const choice = choiceOf(item);
    const i = at === undefined ? choice.options.length : at;
    if (!Number.isInteger(i) || i < 0 || i > choice.options.length) throw new Error('보기를 넣을 위치가 범위를 벗어났습니다.');
    choice.options.splice(i, 0, option);
  });
}

/** 보기 빼기(0부터 센 위치) */
export function removeOption(template: SurveyTemplate, itemId: string, index: number): SurveyTemplate {
  return withItem(template, itemId, (item) => {
    const choice = choiceOf(item);
    if (!Number.isInteger(index) || index < 0 || index >= choice.options.length) throw new Error('빼려는 보기가 없습니다.');
    choice.options.splice(index, 1);
  });
}

/** 문항 추가. 같은 이름이 있으면 넣지 않음. at를 생략하면 맨 뒤 */
export function addItem(template: SurveyTemplate, item: SurveyItem, at?: number): SurveyTemplate {
  const next = cloneTemplate(template);
  if (next.items.some((it) => it.id === item.id)) throw new Error('이미 있는 문항입니다.');
  const i = at === undefined ? next.items.length : at;
  if (!Number.isInteger(i) || i < 0 || i > next.items.length) throw new Error('문항을 넣을 위치가 범위를 벗어났습니다.');
  next.items.splice(i, 0, structuredClone(item));
  return next;
}

/** 문항 빼기. 나머지 문항의 이름·역량은 그대로 */
export function removeItem(template: SurveyTemplate, itemId: string): SurveyTemplate {
  const next = cloneTemplate(template);
  const i = next.items.findIndex((it) => it.id === itemId);
  if (i < 0) throw new Error('없는 문항입니다.');
  next.items.splice(i, 1);
  return next;
}

/**
 * 문항 순서 바꾸기. toIndex는 바꾼 뒤의 위치(0부터).
 * 역량은 문항을 따라감.
 */
export function moveItem(template: SurveyTemplate, itemId: string, toIndex: number): SurveyTemplate {
  const next = cloneTemplate(template);
  const from = next.items.findIndex((it) => it.id === itemId);
  if (from < 0) throw new Error('없는 문항입니다.');
  if (!Number.isInteger(toIndex) || toIndex < 0 || toIndex >= next.items.length) throw new Error('옮길 위치가 범위를 벗어났습니다.');
  const [item] = next.items.splice(from, 1);
  next.items.splice(toIndex, 0, item);
  return next;
}

function realOptions(options: string[]): string[] {
  return options.map((o) => o.trim()).filter((o) => o !== '');
}

/**
 * 빈 질문, 보기가 2개보다 적은 문항, 같은 보기가 겹친 문항을 찾음. 고르기 질문이 없는 문항(서술형)은 쓰기 질문만 봄.
 * 문제를 고치지 않고 목록만 돌려줌.
 */
export function checkSurvey(template: SurveyTemplate): SurveyIssue[] {
  const issues: SurveyIssue[] = [];
  for (const item of template.items) {
    if (item.choice && item.choice.question.trim() === '') {
      issues.push({
        code: 'empty-question',
        itemId: item.id,
        field: 'choice',
        message: `「${item.competency}」 고르기 질문이 비어 있습니다.`,
      });
    }
    if (item.write.question.trim() === '') {
      issues.push({
        code: 'empty-question',
        itemId: item.id,
        field: 'write',
        message: `「${item.competency}」 쓰기 질문이 비어 있습니다.`,
      });
    }
    if (!item.choice) continue;
    const options = realOptions(item.choice.options);
    // 기타 칸도 학생이 고를 수 있는 보기 하나로 셈
    if (options.length + (item.choice.other ? 1 : 0) < 2) {
      issues.push({
        code: 'few-options',
        itemId: item.id,
        field: 'options',
        message: `「${item.competency}」 보기가 2개보다 적습니다.`,
      });
    }
    const seen = new Set<string>();
    for (const option of options) {
      if (seen.has(option)) {
        issues.push({
          code: 'duplicate-option',
          itemId: item.id,
          field: 'options',
          message: `「${item.competency}」에 같은 보기가 겹칩니다: ${option}`,
          option,
        });
      }
      seen.add(option);
    }
  }
  // 질문 글이 같으면 응답 시트의 칸 제목이 겹쳐 어느 문항의 답인지 가를 수 없음
  const asked = new Map<string, string>();
  for (const item of template.items) {
    for (const [field, text] of [['choice', item.choice?.question], ['write', item.write.question]] as const) {
      const k = (text ?? '').replace(/\s+/g, ' ').trim();
      if (!k) continue;
      const first = asked.get(k);
      if (first !== undefined) issues.push({ code: 'duplicate-question', itemId: item.id, field, message: `「${item.competency}」 질문이 「${first}」 문항의 질문과 같습니다. 응답 칸이 겹치니 글을 다르게 고쳐 주세요.` });
      else asked.set(k, item.competency);
    }
  }
  return issues;
}

/** 구글로 보내기 전에 막을 이유. 없으면 빈 배열 */
export function creationBlocks(template: SurveyTemplate): string[] {
  const msgs = checkSurvey(template).map((issue) => issue.message);
  if (!template.items.length) msgs.unshift('단원을 하나 이상 골라 주세요.');
  if (template.title.trim() === '') msgs.unshift('설문 제목이 비어 있습니다.');
  return msgs;
}
