import { describe, it, expect } from 'vitest';
import { detectSurvey, applyAiColumnRoles, maskSurvey } from '../../src/survey';
import { nameOwner } from '../../src/survey/detect';
import { PAST_TEMPLATES, TEMPLATES } from '../../src/forms/templates';
import { STUDENT_ID_TITLE, STUDENT_NAME_TITLE } from '../../src/forms/googleForm';
import { matchSurveyTemplate, applyTemplateChoiceKinds, needsCheck } from '../../src/app/screens/upload.logic';

const S1 = [...'김이박최정강조윤장임한오서신권'];
const S2 = [...'가나다라마바사아자차카타파하거'];
/** 지어낸 학생 15명 */
const NAMES = S1.map((s, i) => `${s}${S2[i]}${S2[(i + 4) % 15]}`);
const LONG = NAMES.map((_, i) => `분류표 ${i + 1}, 기준을 바꾸면 결과도 달라진다는 것을 알았다`);
const ID = (i: number) => String(10101 + i);

/** 학번·이름 뒤에 문항들을 붙인 표 */
function sheet(cols: [string, (i: number) => string][], names: (i: number) => string = (i) => NAMES[i]!) {
  return {
    sheetName: 'S', sheetNames: ['S'],
    headers: [STUDENT_ID_TITLE, STUDENT_NAME_TITLE, ...cols.map((c) => c[0])],
    rows: NAMES.map((_, i) => [ID(i), names(i), ...cols.map((c) => c[1](i))]),
  };
}
const roleOf = (title: string, value: (i: number) => string, names?: (i: number) => string) =>
  detectSurvey(sheet([[title, value]], names)).columns[2]!.role;

/** 이름 꼴로 보이는 짧은 답이 많은 반 */
const SHORT = ['몰라요', '줄넘기', '배드민턴', '소나기', '몰라요', '방정식', '줄넘기', '없음', '이어달리기', '몰라요', '방정식', '모름', '강강술래', '줄넘기', ''];

describe('우리 틀로 만든 설문은 모든 문항이 잡힘', () => {
  const answers: [string, (i: number) => string][] = [
    ['긴 답', (i) => LONG[i]!],
    ['짧은 답', (i) => SHORT[i]!],
    ['빈 답이 많음', (i) => (i % 5 ? '' : LONG[i]!)],
    ['아무도 안 씀', () => ''],
  ];
  // 지금 틀(서술형만)과, 이미 나눠 준 예전 틀(고르기 포함) 모두
  for (const [tpl, when] of [...TEMPLATES.map((t) => [t, '지금'] as const), ...PAST_TEMPLATES.map((t) => [t, '예전'] as const)]) {
    it.each(answers)(`${when} ${tpl.subject}: %s`, (_n, write) => {
      const t = sheet(tpl.items.flatMap((it): [string, (i: number) => string][] => [
        ...(it.choice ? [[it.choice.question, (i: number) => it.choice!.options[i % it.choice!.options.length]!] as [string, (i: number) => string]] : []),
        [it.write.question, write],
      ]));
      let d = detectSurvey(t);
      const m = matchSurveyTemplate(d.questions);
      d = applyTemplateChoiceKinds(t, d, m!.choiceMap);
      expect(m!.subject).toBe(tpl.subject);
      expect(d.questions.map((q) => q.title)).toEqual(t.headers.slice(2));
      expect(d.columns.filter(needsCheck)).toEqual([]);
      expect(d.students).toHaveLength(NAMES.length);
      expect(d.students[3]).toMatchObject({ studentId: ID(3), name: NAMES[3] });
    });
  }
});

describe('제목의 「이름」이 누구·무엇의 이름인지', () => {
  it.each([
    ['이름', 'self'], ['학번과 이름을 쓰세요', 'self'], ['자신의 이름을 쓰시오.(*)', 'self'], ['1학년 5반 이름', 'self'],
    ['이름과 가장 기억에 남는 활동을 쓰세요', 'self'],
    ['모둠원 이름을 쓰세요', 'other'], ['함께한 친구들의 이름과 맡은 일', 'other'], ['도와준 사람 이름과 그 이유', 'other'],
    ['활동 이름과 모둠원 이름을 쓰세요', 'other'],
    ['활동 이름과 알게 된 점을 쓰세요', 'thing'], ['만든 매체(영상·광고 등)의 이름과, 신경 쓴 점', 'thing'], ['배운 단원 이름과 느낀 점', 'thing'],
    ['만든 로봇의 이름과 하는 일', 'unknown'], ['활동 이름과 함께한 친구를 쓰세요', 'unknown'], ['모둠 이름과 맡은 역할', 'unknown'],
    ['찾은 성분 이름과 쓰임', 'unknown'], ['어려웠던 문제 이름과 푼 방법', 'unknown'], ['5반 이름', 'self'], ['도와준 분의 이름', 'other'],
  ])('%s → %s', (title, owner) => expect(nameOwner(title)).toBe(owner));
});

describe('고쳤거나 다른 도구로 만든 설문', () => {
  it('「활동 이름과 ~를 쓰세요」는 답이 짧아도 문항', () => {
    expect(roleOf('기억에 남는 활동 이름과 그때 배운 것을 쓰세요', (i) => LONG[i]!)).toBe('question');
    expect(roleOf('기억에 남는 활동 이름과 그때 배운 것을 쓰세요', (i) => SHORT[i]!)).toBe('question');
  });
  it('목록에 없는 말은 답이 문장이면 문항, 짧은 답뿐이면 확인 필요. 이 앱에서 만든 문항이면 문항', () => {
    const q = '만든 로봇의 이름과 하는 일을 쓰세요';
    expect(roleOf(q, (i) => LONG[i]!)).toBe('question');
    expect(roleOf(q, (i) => SHORT[i]!)).toBe('unsure');
    expect(detectSurvey(sheet([[q, (i) => SHORT[i]!]]), undefined, [q]).columns[2]!.role).toBe('question');
  });
  it('연도와 사건, 번호가 든 답은 이름이 아님', () => {
    expect(roleOf('배운 사건 이름과 원인을 쓰세요', (i) => ['1592 임진왜란', '2번 실험', '3반 발표'][i % 3]!)).toBe('question');
  });
  it('학번·이름 칸이 뒤에 있어도 같음', () => {
    const t = sheet([['활동 이름과 배운 점', (i) => SHORT[i]!]]);
    const flip = { ...t, headers: [...t.headers].reverse(), rows: t.rows.map((r) => [...r].reverse()) };
    const d = detectSurvey(flip);
    expect(d.columns.map((c) => c.role)).toEqual(['question', 'name', 'id']);
  });
});

describe('학생 이름이 든 칸은 문항이 되지 않음', () => {
  const next = (i: number) => NAMES[(i + 1) % NAMES.length]!;
  const PERSON = ['이름을 쓰세요', '학번과 이름을 쓰세요', '모둠원 이름을 쓰세요', '친구 이름과 고마운 점을 쓰세요', '짝의 이름'];
  const THING = ['정리한 자료의 이름과, 그 자료로 알아낸 것 하나를 쓰세요.', '활동 이름과 배운 점을 쓰세요', '만든 로봇의 이름과 하는 일', '활동 이름과 함께한 친구를 쓰세요'];
  const VALUES: [string, (i: number) => string][] = [
    ['친구 이름', next],
    ['이름 여럿', (i) => `${next(i)}, ${NAMES[(i + 2) % 15]}`],
    ['조사로 이은 이름', (i) => `${next(i)}와 ${NAMES[(i + 2) % 15]}`],
    ['학번과 이름', (i) => `${ID(i)} ${NAMES[i]}`],
    ['반과 이름', (i) => `1학년 1반 ${NAMES[i]}`],
    ['거의 비고 이름 하나', (i) => (i === 7 ? next(i) : '')],
    ['문장 사이에 이름 하나', (i) => (i === 7 ? next(i) : LONG[i]!)],
    ['다른 반 학생 이름', (i) => `${S1[(i + 3) % 15]}${S2[(i + 9) % 15]}${S2[(i + 1) % 15]}`],
  ];
  for (const title of [...PERSON, ...THING]) {
    it.each(VALUES)(`${title} ← %s`, (_n, v) => expect(roleOf(title, v)).not.toBe('question'));
  }
  it.each(PERSON)('%s: 답이 짧은 말뿐이거나 문장이어도 문항이 아님', (title) => {
    expect(roleOf(title, (i) => SHORT[i]!)).not.toBe('question');
    expect(roleOf(title, (i) => LONG[i]!)).not.toBe('question');
    expect(roleOf(title, () => '')).not.toBe('question');
  });

  it('이름 칸이 거의 비어 명단을 모르면, 이름 꼴이 하나만 있어도 확인 필요. 이름 칸은 이름 칸 그대로', () => {
    const blank = (i: number) => (i < 2 ? NAMES[i]! : '');
    const d = detectSurvey(sheet([[THING[1]!, (i) => (i === 9 ? NAMES[9]! : LONG[i]!)], [THING[0]!, (i) => LONG[i]!]], blank));
    expect(d.columns.map((c) => c.role)).toEqual(['id', 'name', 'unsure', 'question']);
  });

  it('모둠원 이름 칸이 학생 이름 칸 자리를 차지하지 않음', () => {
    const d = detectSurvey({
      sheetName: 'S', sheetNames: ['S'], headers: ['학번', '모둠원 이름', '이름', '느낀 점'],
      rows: NAMES.map((n, i) => [ID(i), next(i), n, LONG[i]!]),
    });
    expect(d.students.map((s) => s.name)).toEqual(NAMES);
    expect(d.columns[1]!.role).toBe('unsure');
  });

  it('AI가 문항이라고 해도 이름이 들었거나 애매한 칸은 그대로 확인 필요', () => {
    const t = sheet([['모둠원 이름을 쓰세요', next], ['만든 로봇의 이름과 하는 일', (i) => SHORT[i]!.replace(/소나기|방정식/, '없음')]]);
    const d = detectSurvey(t);
    expect(d.unsureCols).toEqual([2, 3]);
    const after = applyAiColumnRoles(t, d, { columns: [2, 3].map((col) => ({ col, role: 'question', confidence: 'high' })) });
    expect(after.unsureCols).toEqual([2, 3]);
  });

  it('문항으로 잡힌 칸의 문장 속 학생 이름은 가려서 나감', () => {
    const t = sheet([[THING[1]!, (i) => (i === 4 ? `피구, ${NAMES[5]}에게 공을 양보하며 함께 이기는 법을 배웠다` : LONG[i]!)]]);
    const d = detectSurvey(t);
    expect(d.columns[2]!.role).toBe('question');
    expect(JSON.stringify(maskSurvey(d).students)).not.toContain(NAMES[5]);
  });
});
