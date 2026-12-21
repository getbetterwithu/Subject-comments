import { describe, expect, it } from 'vitest';
import {
  NONE_OPTION, type UnitQuestionDraft, type UnitQuestionsTaskInput, type UnitSlot, makeUnitQuestions, pairScore, planUnitSlots, reviewProblems, unitQuestionProblems,
  unitQuestionReviewTask, unitQuestionsTask, writeUnitQuestions,
} from '../../src/ai/tasks';
import { type BankItem, type QuestionBank, bankItemId, bundleCodes, pickFromBank, planBank, slotsToAdapt } from '../../src/curriculum/bank';
import type { SubjectUnits, Unit } from '../../src/curriculum/types';
import { checkSurvey } from '../../src/forms/edit';
import { TEMPLATES, templateOf } from '../../src/forms/templates';

const std = (code: string, text: string) => ({ code, text, short: text.slice(0, 18) });
const LINEAR: Unit = {
  id: '2022-수학-02-4', area: '변화와 관계', name: '일차함수와 그 그래프',
  standards: [
    std('9수02-14', '함수의 개념을 이해하고, 함숫값을 구할 수 있다.'),
    std('9수02-15', '일차함수의 개념을 이해하고, 그 그래프를 그릴 수 있다.'),
    std('9수02-16', '일차함수의 그래프의 성질을 이해하고, 이를 활용하여 문제를 해결할 수 있다.'),
  ],
};
const STATE: Unit = {
  id: '2022-과학-04-1', area: '물질', name: '물질의 상태 변화',
  standards: [
    std('9과04-01', '확산 및 증발 현상을 관찰하여 물질을 구성하는 입자가 운동하고 있음을 추론할 수 있다.'),
    std('9과04-03', '여러 가지 물질의 상태 변화를 관찰하고, 이를 입자 모형으로 설명할 수 있다.'),
  ],
};
const math = templateOf('수학')!.items;
const slot = (over: Partial<UnitSlot> = {}): UnitSlot => ({ no: 1, competency: math[0]!, unit: LINEAR, standards: LINEAR.standards, activity: '', focus: 'stuck', ...over });
const good = (over: Partial<UnitQuestionDraft> = {}): UnitQuestionDraft => ({
  no: 1,
  pick: '일차함수의 기울기나 y절편을 쓰는 문제에서 막혔을 때 내가 한 일은 무엇인가요?',
  options: ['두 양을 표로 정리해 기울기를 찾아봄', '좌표평면에 직선을 그려 x절편을 읽음', '구한 식에 주어진 점을 넣어 따져 봄', '친구 풀이에서 y절편 구한 곳을 살펴봄'],
  write: '어떤 상황의 일차함수 문제였고, 기울기와 y절편 중 어디서 막혔나요? 풀이 방법을 어떻게 바꿨고 답이 어떻게 나왔는지 써 주세요.',
  example: '20cm 양초가 1분에 0.5cm씩 타는 문제였어요. 처음엔 y=0.5x+20으로 세웠는데 표로 써 보니 길이가 줄어서 기울기를 -0.5로 고쳤고, 40분이 나왔어요.',
  ...over,
});

describe('역량과 단원 짝짓기', () => {
  it('고른 단원을 빠짐없이 쓰고 역량을 되풀이하지 않으며, 같은 입력이면 같은 짝이 나온다', () => {
    const input = { subject: '수학', competencies: math, units: [{ unit: LINEAR }, { unit: STATE }] };
    const a = planUnitSlots(input);
    expect(a.map((s) => s.unit.id)).toEqual([LINEAR.id, STATE.id, LINEAR.id, STATE.id]);
    expect(new Set(a.map((s) => s.competency.id)).size).toBe(4);
    expect(planUnitSlots(input)).toEqual(a);
  });
  it('단원이 넷보다 많으면 단원 수만큼, 역량이 모자라면 한 바퀴 돈 뒤 다시 쓴다', () => {
    const units = Array.from({ length: 7 }, (_, i) => ({ unit: { ...LINEAR, id: `u${i}` } }));
    const a = planUnitSlots({ subject: '수학', competencies: math, units });
    expect(new Set(a.map((s) => s.unit.id)).size).toBe(7);
    expect(new Set(a.map((s) => s.competency.id)).size).toBe(6);
  });
  it('자료가 없는 단원에 자료 역량을 붙이지 않고, 고른 성취기준만 쓴다', () => {
    expect(pairScore('자료로 판단하기', LINEAR.name)).toBeLessThan(0);
    const a = planUnitSlots({ subject: '수학', competencies: math, units: [{ unit: LINEAR, codes: ['9수02-15'] }] });
    expect(a.some((s) => s.competency.competency === '자료로 판단하기')).toBe(false);
    expect(a.every((s) => s.standards.length === 1 && s.standards[0]!.code === '9수02-15')).toBe(true);
  });
  it('14과목의 역량 이름이 모두 짝짓기 표에 있다', () => {
    const none = TEMPLATES.flatMap((t) => t.items.map((i) => i.competency)).filter((c) => pairScore(c, '') === 0 && pairScore(c, '문제 풀 수 설명 이유 비교 관점 배경 사료 탐구 근거 성찰 체험 제안 주제 표현 동작 조사 듣 글 현대') === 0);
    expect(none).toEqual([]);
  });
});

describe('문항 검사', () => {
  const only = (d: Partial<UnitQuestionDraft>, s = slot()) => unitQuestionProblems(good(d), s).join('\n');
  it('좋은 문항은 걸리지 않는다', () => expect(unitQuestionProblems(good(), slot())).toEqual([]));
  it.each([
    ['단원 말이 없는 문항', { pick: '문제가 막혔을 때 내가 한 일은 무엇인가요?', options: ['그림으로 바꿔 봄', '친구와 비교함', '다시 풀어 봄', '선생님께 질문함'], write: '어떤 문제였고 어디서 막혔나요? 방법을 어떻게 바꿔 보았고 결과가 어떻게 되었는지 자세히 써 주세요.' }, /단원의 말이 없음/],
    ['어느 단원에나 쓸 보기', { options: ['다시 확인해 봄', ...good().options.slice(1)] }, /어느 단원에나 쓸 수 있는 보기: 다시 확인해 봄/],
    ['같은 보기', { options: [good().options[1]!, ...good().options.slice(1)] }, /거의 같은 보기/],
    ['보기 수', { options: good().options.slice(1) }, /보기는 4개/],
    ['해당 없음을 직접 씀', { options: [NONE_OPTION, ...good().options.slice(1)] }, /따로 붙음/],
    ['긴 질문', { write: `${good().write}${'일차함수의 그래프를 어떻게 그렸는지도 써 주세요. '.repeat(3)}` }, /쓰기 질문 길이/],
    ['소감', { write: '일차함수를 배우며 느낀 점은 무엇인가요? 막혔던 곳과 바꿔 본 방법, 그 뒤의 결과도 함께 써 주세요.' }, /소감/],
    ['시험 문제', { pick: '일차함수의 뜻은 무엇인가요?' }, /시험하는 문제/],
    ['학교 밖', { write: '집에서 일차함수 문제를 풀다가 어디서 막혔나요? 방법을 어떻게 바꿔 보았고 그 뒤 어떻게 되었는지 써 주세요.' }, /학교 밖/],
    ['이름', { write: '함께 푼 친구의 이름을 쓰고, 일차함수 문제에서 막혔던 곳과 바꿔 본 방법을 자세히 써 주세요. 결과도요.' }, /개인 정보/],
    ['예가 질문을 되풀이', { example: good().write.replace('나요?', '어요.').replace('써 주세요', '썼어요') }, /되풀이함/],
    ['한 문장짜리 예', { example: '20cm 양초가 1분에 0.5cm씩 타는 문제였는데 처음엔 기울기를 잘못 써서 다시 표로 적어 보고 고쳤더니 40분이 나왔어요.' }, /두세 문장/],
    ['기호', { pick: '일차함수·그래프 문제에서 막혔을 때 내가 한 일은 무엇인가요?' }, /기호/],
  ])('%s', (_name, d, re) => expect(only(d)).toMatch(re));
  it('적지 않은 활동은 단정하지 않고, 「했다면」이나 적은 활동이면 괜찮다', () => {
    const pick = '일차함수 그래프를 모둠 활동에서 다룰 때 내가 한 일은 무엇인가요?';
    expect(only({ pick })).toMatch(/단정함/);
    expect(only({ pick }, slot({ activity: '모둠 활동으로 일차함수 그래프 그리기' }))).toBe('');
    expect(only({ pick: '친구와 일차함수 문제를 함께 보았다면 내가 한 일은 무엇인가요?' })).toBe('');
  });
  it('묻는 일이 문항마다 다르고, 정해 준 일을 묻는지 본다', () => {
    const slots = planUnitSlots({ subject: '수학', competencies: math, units: [{ unit: LINEAR }], count: 3 });
    expect(slots.map((s) => s.focus)).toEqual(['stuck', 'choice', 'change']);
    expect(only({}, slot({ focus: 'choice' }))).toMatch(/무엇을 골랐는지를.*[\s\S]*막힌 일을 묻는 문항이 아님/);
    expect(only({}, slot({ focus: 'change' }))).toMatch(/처음 생각을/);
    expect(only({ write: '기울기가 음수인 일차함수의 그래프를 처음에는 어떤 모양으로 생각했나요? 무엇을 보고 생각이 달라졌고 지금은 어떻게 설명하는지 써 주세요.' }, slot({ focus: 'change' }))).toBe('');
  });
  it('다른 문항과 질문이 같으면 걸린다', () => expect(unitQuestionProblems(good({ no: 2 }), slot({ no: 2 }), [good()]).join()).toMatch(/1번 문항과/));
});

describe('만들기', () => {
  const input = { subject: '수학', competencies: math, units: [{ unit: LINEAR }], count: 2 };
  const second = good({
    no: 2, pick: '일차함수의 그래프를 그릴 때 내가 쓴 방법은 무엇인가요?', options: ['모눈종이에 순서쌍 두 개를 찍어 이음', '그래프 프로그램에서 기울기를 바꿔 봄', '계산기로 점의 y값을 검산함', 'x값마다 함숫값을 표에 채움'],
    write: '어떤 일차함수의 그래프를 그렸고, 여러 방법 가운데 무엇을 골랐나요? 식의 어떤 점을 보고 그 방법을 골랐고 해 보니 어땠는지 적어 주세요.',
    example: 'y=-2x+3을 그리는데 x=1일 때 값을 5로 잘못 계산했어요. 점 (1, 1)을 다시 찍었더니 오른쪽 아래로 내려가는 직선이 되었어요.',
  });
  it('걸린 문항만 다시 쓰고, 설문에 바로 넣을 수 있는 꼴로 돌려준다', async () => {
    const asked: UnitQuestionsTaskInput[] = [];
    const res = await makeUnitQuestions(async (_t, i) => {
      asked.push(i);
      return { items: asked.length === 1 ? [good(), good({ no: 2, pick: '느낀 점은?' })] : [second] };
    }, input);
    expect(asked[1]!.slots.map((s) => s.no)).toEqual([2]);
    expect(asked[1]!.redo![0]!.problems.join()).toMatch(/소감/);
    expect(unitQuestionsTask.build(asked[1]!).user).toContain('다시 쓸 이유');
    expect(res.rewritten).toBe(1);
    expect(res.replaced).toEqual([]);
    expect(res.items[0]).toMatchObject({ unitId: LINEAR.id, choice: { multiple: true } });
    expect(res.items[0]!.choice.options.at(-1)).toBe(NONE_OPTION);
    expect(checkSurvey({ subject: '수학', title: '설문', intro: '', items: res.items })).toEqual([]);
  });
  it('다시 써도 걸리면 과목 틀의 문항으로 채우고 알린다', async () => {
    const res = await makeUnitQuestions(async () => ({ items: [good(), good({ no: 2, pick: '느낀 점은?' })] }), input);
    expect(res.replaced).toMatchObject([{ no: 2, unitName: LINEAR.name }]);
    expect(math.some((m) => m.choice.question === res.items[1]!.choice.question)).toBe(true);
    expect(res.items[1]).not.toHaveProperty('common');
  });
  it('첫 호출의 실패는 던지고, 다시 쓰기의 한도 실패는 살릴 수 있다', async () => {
    await expect(makeUnitQuestions(async () => { throw new Error('한도'); }, input, { canRescue: () => true })).rejects.toThrow('한도');
    let n = 0;
    const run = async () => { if (n++) throw new Error('한도'); return { items: [good()] }; };
    expect((await makeUnitQuestions(run, input, { canRescue: () => true })).replaced).toHaveLength(1);
    n = 0;
    await expect(makeUnitQuestions(run, input)).rejects.toThrow('한도');
  });
  it('사실 확인은 마지막 회차에 틀린 사실만 막는다', async () => {
    const out = { items: [{ no: 1, facts: '', problems: [{ kind: 'fit' as const, text: '어색함' }] }] };
    expect(reviewProblems(out, false).get(1)).toEqual(['어색함']);
    expect(reviewProblems(out, true).get(1)).toEqual([]);
    const lasts: boolean[] = [];
    const res = await writeUnitQuestions(async () => ({ items: [good()] }), { subject: '수학', slots: [slot()] }, { rewrites: 2, review: async (_d, _s, last) => { lasts.push(last); return reviewProblems(out, last); } });
    expect(lasts).toEqual([false, false, true]);
    expect(res.replaced).toEqual([]);
    expect(unitQuestionReviewTask.build({ subject: '수학', slots: [slot()], drafts: [good()] }).user).toContain(good().example);
  });
});

describe('질문 은행', () => {
  const data: SubjectUnits = { subject: '수학', revision: '2022', source: '', units: [LINEAR, { ...LINEAR, id: 'wide', standards: Array.from({ length: 9 }, (_, i) => std(`9수09-${i}`, `그래프 ${i}`)) }] };
  it('넓은 단원은 성취기준 2~4개씩 나누고 묶음마다 서로 다른 역량 셋을 붙인다', () => {
    expect(bundleCodes(data.units[1]!).map((c) => c.length)).toEqual([3, 3, 3]);
    expect(bundleCodes({ ...LINEAR, standards: Array.from({ length: 5 }, (_, i) => std(`${i}`, '')) }).map((c) => c.length)).toEqual([3, 2]);
    const plan = planBank(data, math);
    expect(plan).toHaveLength(4);
    for (const b of plan) {
      expect(new Set(b.slots.map((s) => s.competency.id)).size).toBe(3);
      expect(new Set(b.slots.flatMap((s) => s.standards.map((x) => x.code))).size).toBe(3);
    }
  });
  const bank: QuestionBank = {
    subject: '수학', revision: '2022',
    items: planBank(data, math).flatMap((b) => b.slots.map((s): BankItem => ({ id: bankItemId(b.key, s.no), competency: s.competency.competency, choice: s.competency.choice, write: s.competency.write, unitId: b.unit.id, codes: s.standards.map((x) => x.code) }))),
  };
  it('고른 단원과 성취기준의 문항을 역량이 겹치지 않게 꺼내고, 없는 단원은 알린다', () => {
    const { items, missing } = pickFromBank(bank, [{ unit: data.units[0]! }, { unit: data.units[1]! }, { unit: STATE }]);
    expect(items).toHaveLength(4);
    expect(new Set(items.map((x) => x.id)).size).toBe(4);
    expect(new Set(items.map((x) => x.competency)).size).toBe(4);
    expect(new Set(items.map((x) => x.unitId)).size).toBe(2);
    expect(missing.map((u) => u.id)).toEqual([STATE.id]);
    const one = pickFromBank(bank, [{ unit: LINEAR, codes: ['9수02-15'] }]).items;
    expect(one.length).toBeGreaterThan(0);
    expect(one.every((x) => x.codes.includes('9수02-15'))).toBe(true);
  });
  it('활동을 적은 단원의 문항만 고쳐 쓰고, 끝내 안 되면 은행 문항을 그대로 둔다', async () => {
    const units = [{ unit: data.units[0]!, activity: ' 양초 타는 시간 재기 ' }, { unit: data.units[1]! }];
    const { items } = pickFromBank(bank, units);
    const slots = slotsToAdapt(items, units, math);
    expect(slots).toHaveLength(items.filter((x) => x.unitId === LINEAR.id).length);
    expect(slots[0]).toMatchObject({ activity: '양초 타는 시간 재기', base: { id: items[0]!.id } });
    expect(unitQuestionsTask.build({ subject: '수학', slots }).user).toContain('지금 문항');
    const res = await writeUnitQuestions(async () => ({ items: [] }), { subject: '수학', slots });
    expect(res.items[0]).toEqual(items[0]);
  });
});
