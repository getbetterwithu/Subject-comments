/**
 * Forms API를 쓸 수 없을 때 쓰는 길.
 * 나온 글을 구글 드라이브의 확장 프로그램 → Apps Script에 붙여 넣고 createSurvey를 실행하면 설문이 생긴다.
 * 질문 안의 따옴표·줄바꿈·백슬래시는 JSON 문자열로 넣어 코드가 깨지지 않게 함.
 * 답의 예·선생님 메모는 넣지 않음.
 */
import { creationBlocks } from './edit';
import { activityNote } from './googleForm';
import { FormError } from './errors';
import { hasChoice, type SurveyTemplate } from './types';

interface ScriptItem {
  group: string;
  other: boolean;
  multiple: boolean;
  maxSelect: number;
  choiceQuestion: string;
  options: string[];
  writeQuestion: string;
  writeNote: string;
}

/** Apps Script 소스에 그대로 넣어도 되는 자바스크립트 문자열 리터럴 */
export function jsStringLiteral(value: string): string {
  return JSON.stringify(value).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

/**
 * 붙여 넣고 실행하면 설문이 생기는 Apps Script 글.
 * 제목·질문·보기가 비어 있으면 글을 만들지 않음.
 */
export function buildAppsScript(template: SurveyTemplate): string {
  const blocks = creationBlocks(template);
  if (blocks.length > 0) throw new FormError('invalid', blocks.join('\n'));
  const data = {
    title: template.title.trim(),
    intro: template.intro,
    items: template.items.map((item): ScriptItem => ({
      group: item.group?.trim() ?? '',
      other: hasChoice(item) && !!item.choice.other,
      multiple: hasChoice(item) && item.choice.multiple,
      maxSelect: hasChoice(item) && item.choice.multiple && item.choice.maxSelect && item.choice.maxSelect > 0 ? Math.floor(item.choice.maxSelect) : 0,
      choiceQuestion: hasChoice(item) ? item.choice.question.trim() : '',
      options: hasChoice(item) ? item.choice.options.map((o) => o.trim()).filter((o) => o !== '') : [],
      writeQuestion: item.write.question.trim(),
      writeNote: activityNote(item),
    })),
  };
  const literal = jsStringLiteral(JSON.stringify(data));
  return `/**
 * 세특 설문 만들기.
 * 구글 드라이브에서 확장 프로그램 → Apps Script 를 열고 이 글을 붙여 넣은 뒤, createSurvey 를 실행합니다.
 * 처음 한 번은 권한을 허용해야 합니다. 실행 로그에 학생용 주소와 수정 주소가 나옵니다.
 * 실행이 중간에 멈추면 드라이브에 설문이 생겼는지 보고, 문항이 없으면 그 설문을 지웁니다.
 */
function createSurvey() {
  var data = JSON.parse(${literal});
  var form = FormApp.create(data.title, false);
  if (data.intro) form.setDescription(data.intro);
  form.addTextItem().setTitle('학번').setRequired(true);
  form.addTextItem().setTitle('이름').setRequired(true);
  data.items.forEach(function (item) {
    if (item.group) form.addSectionHeaderItem().setTitle(item.group);
    if (item.choiceQuestion) {
      var choice = item.multiple ? form.addCheckboxItem() : form.addMultipleChoiceItem();
      choice.setTitle(item.choiceQuestion).setChoiceValues(item.options).setRequired(false);
      if (item.multiple && item.maxSelect > 0) {
        choice.setValidation(FormApp.createCheckboxValidation().requireSelectAtMost(item.maxSelect).setHelpText('최대 ' + item.maxSelect + '개까지 고를 수 있습니다.').build());
      }
      if (item.other) choice.showOtherOption(true);
    }
    var write = form.addParagraphTextItem().setTitle(item.writeQuestion).setRequired(false);
    if (item.writeNote) write.setHelpText(item.writeNote);
  });
  form.setPublished(true);
  form.setAcceptingResponses(true);
  Logger.log(form.getPublishedUrl());
  Logger.log(form.getEditUrl());
}
`;
}
