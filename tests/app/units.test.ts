/** 단원 고르기: 학년→개정, 활동 고르고 빼기, 직접 적은 활동(한 번·실패), 문항에서 빼기와 되돌리기, 예전 저장본, 활동 목록이 없는 단원, 수업 활동으로 넘기기, 체험. 활동 목록은 이 시험 안의 가짜 */
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../src/app/screens/start';
import '../../src/app/screens/subject';
import '../../src/app/screens/units';
import '../../src/app/screens/questions';
import '../../src/app/screens/formMake';
import '../../src/app/screens/upload';
import '../../src/app/screens/cup';
import { canOpen, mountShell, show, stepsFor } from '../../src/app/router';
import { clearAll, emptyState, exportJson, importJson, loadSaved, replaceState, saveNow, state, update, work } from '../../src/app/store';
import { AiNotChosen, setMock, setRealAi, type AiTasks } from '../../src/app/ai';
import { createJob, isDemo, openJob, startDemo } from '../../src/app/jobs';
import { lockReason, stepState } from '../../src/app/steps.logic';
import { addOwn, fixUnits, planKey, picksOf, revisionNow, revisionOf, schoolYearOf, slotsFor, type Entry } from '../../src/app/screens/units.logic';
import { matchSurveyTemplate } from '../../src/app/screens/upload.logic';
import { takeFile } from '../../src/app/screens/upload';
import { ACTIVITY_PRESET_DATA } from '../../src/app/activityPresets';
import { commonActivities, studentActivities } from '../../src/app/workLogic';
import { DEMO_ACTIVITIES } from '../../src/app/demoActivities';
import { SAMPLES } from '../../src/samples';
import { hasBanned } from '../../src/rules/bannedWords';
import { unitName, unitsOf } from '../../src/curriculum';
import { usualGrade } from '../../src/curriculum/grades';
import { loadActivityBank } from '../../src/curriculum/activities';
import type { BankItem } from '../../src/curriculum/bank';
import type { FormJob, UnitPick } from '../../src/types';
import { itemOf, type UnitQuestionsResult, type UnitSlot } from '../../src/ai/tasks/unitQuestions';
import { templateOf } from '../../src/forms/templates';
import { buildFormRequests } from '../../src/forms/googleForm';

// 실제 활동 목록과 상관없이 돌도록 수학 앞 두 단원에만 넣은 가짜 목록
vi.mock('../../src/curriculum/activities', async (load) => ({
  ...(await load<object>()),
  loadActivityBank: async (subject: string, revision: string) => (subject !== '수학' || revision !== '2022' ? null : {
    subject, revision,
    items: [['2022-수학-01-1', 5], ['2022-수학-01-2', 5]].flatMap(([unitId, n]) => Array.from({ length: Number(n) }, (_, i) => ({
      id: `${unitId}-a${i + 1}`, unitId, codes: [], competency: '문제해결', activity: `${unitId} 활동 ${i + 1} 하기`,
      choice: { question: `${unitId} 활동 ${i + 1}에서 한 일은?`, multiple: true, options: ['가', '나', '다', '라', '해당 없음'] },
      write: { question: `${unitId} 활동 ${i + 1}을 써 주세요.` }, focus: 'stuck',
    }))),
  }),
}));

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const $$ = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[];
const until = async (ok: () => unknown): Promise<void> => {
  for (let i = 0; i < 300; i++) {
    if (ok()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`기다리던 화면이 나오지 않음: ${document.body.textContent?.slice(0, 500)}`);
};
const form = () => state().forms!.find((f) => f.id === state().formId)!;
const units = unitsOf('수학', '2022')!.units;
const A = units[0]!.id;
const B = units[1]!.id;
const own = (list: readonly { id: string }[], g: number) => list.filter((u) => (usualGrade(u.id) ?? g) === g).map((u) => u.id);
const act = (u: string, n: number) => ({ id: `${u}-a${n}`, name: `${u} 활동 ${n} 하기` });
const isOpen = (u: string) => $(`[data-unit="${u}"]`).getAttribute('aria-expanded') === 'true';
const tick = (sel: string): void => {
  const el = $<HTMLInputElement>(sel);
  el.checked = !el.checked;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
/** 단원을 펼치고 목록의 활동을 누름(고르거나 뺌) */
const pick = (u: string, ...ns: number[]): void => {
  if (!isOpen(u)) $(`[data-unit="${u}"]`).click();
  for (const n of ns) tick(`[data-pick="${u}|${u}-a${n}"]`);
};
/** 직접 적고 「더하기」 */
const write = (u: string, text: string): void => {
  if (!isOpen(u)) $(`[data-unit="${u}"]`).click();
  type(`[data-own="${u}"]`, text);
  $(`[data-add="${u}"]`).dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
};
const chosen = () => form().units!.picked.flatMap((p) => p.acts!.map((a) => a.name));
const type = (sel: string, v: string): void => {
  const el = $<HTMLInputElement>(sel);
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
const next = () => $<HTMLButtonElement>('#todo [data-nav="next"]');
const itemCount = () => $$('#un-items .un-item').length;
/** 과목을 고르고 학년을 고름. 문항 파일을 다 읽을 때까지 기다림 */
async function begin(subject = '수학', grade = 1): Promise<void> {
  show('subject');
  $(`[data-pick="${subject}"]`).click();
  expect(state().screen).toBe('units');
  $(`[data-grade="${grade}"]`).click();
  await loadActivityBank(subject, revisionNow(grade as 1));
  await new Promise((r) => setTimeout(r, 20));
}

let calls: UnitSlot[][];
let reply: (slots: UnitSlot[]) => Promise<UnitQuestionsResult>;
const adapted = (s: UnitSlot) => ({ ...itemOf(s, 'x', null), write: { question: `고친 질문 ${s.no}: ${s.activity}` } });

beforeEach(async () => {
  localStorage.clear();
  await clearAll();
  replaceState(emptyState());
  calls = [];
  reply = async (slots) => ({ items: slots.map(adapted), replaced: [], rewritten: 0 });
  setMock(false);
  setRealAi({ unitQuestions: ({ slots }: { slots: UnitSlot[] }) => { calls.push(slots); return reply(slots); } } as unknown as AiTasks);
  document.body.innerHTML = '<div id="app"></div>';
  mountShell($('#app'));
});
afterEach(() => {
  setRealAi(null);
  vi.useRealTimers();
});

describe('학년과 교육과정', () => {
  it('학년도는 3월에 바뀌고, 학년마다 지금 배우는 개정이 나옴', () => {
    expect(schoolYearOf(new Date(2027, 1, 28))).toBe(2026);
    expect(schoolYearOf(new Date(2027, 2, 1))).toBe(2027);
    expect([1, 2, 3].map((g) => revisionNow(g as 1, new Date(2026, 11, 21)))).toEqual(['2022', '2022', '2015']);
    expect(revisionNow(3, new Date(2027, 1, 28))).toBe('2015');
    expect(revisionNow(3, new Date(2027, 2, 2))).toBe('2022');
    // 단원을 담은 설문은 학년도가 바뀌어도 담은 때의 개정 그대로
    expect(revisionOf({ grade: 3, revision: '2015', picked: [{ id: 'x' }] }, 3, new Date(2027, 3, 1))).toBe('2015');
    expect(revisionOf({ grade: 3, revision: '2015', picked: [] }, 3, new Date(2027, 3, 1))).toBe('2022');
  });

  it('학년을 고르기 전에는 단원이 없고, 고르면 그 개정의 단원이 나오며 다음에도 기억함', async () => {
    show('subject');
    $('[data-pick="수학"]').click();
    expect($$('[data-unit]')).toHaveLength(0);
    $('[data-grade="1"]').click();
    expect($$('[data-unit]').map((x) => x.dataset.unit)).toEqual(own(unitsOf('수학', '2022')!.units, 1));
    const rev3 = revisionNow(3);
    $('[data-grade="3"]').click();
    expect($$('[data-unit]').map((x) => x.dataset.unit)).toEqual(own(unitsOf('수학', rev3)!.units, 3));
    await clearAll();
    replaceState(emptyState());
    show('subject');
    $('[data-pick="과학"]').click();
    expect($('[data-grade="3"]').getAttribute('aria-pressed')).toBe('true');
    expect($$('[data-unit]').map((x) => x.dataset.unit)).toEqual(own(unitsOf('과학', rev3)!.units, 3));
  });

  it('다른 학년 단원은 접혀 있고, 펼치면 똑같이 담을 수 있으며, 담은 것이 있으면 다시 열어도 펼쳐 보임', async () => {
    await begin();
    const far = units.find((u) => usualGrade(u.id) === 3)!.id;
    expect($(`[data-unit="${far}"]`)).toBeNull();
    const more = () => $('[data-act="others"]');
    expect(more().getAttribute('aria-expanded')).toBe('false');
    expect(more().textContent).toContain('다른 학년 단원 18개');
    more().click();
    expect(document.activeElement).toBe(more());
    expect($$('[data-unit]')).toHaveLength(29);
    write(far, '이차함수 그래프 그리기');
    expect(itemCount()).toBe(1);
    show('subject');
    show('units');
    expect($(`[data-unit="${far}"]`)).not.toBeNull();
    // 빼는 순간 목록이 접혀 누르던 자리를 잃지 않음
    expect(isOpen(far)).toBe(true);
    tick(`[data-pick="${far}|${far}-m1"]`);
    expect(itemCount()).toBe(0);
    expect($(`[data-unit="${far}"]`)).not.toBeNull();
    more().click();
    expect($(`[data-unit="${far}"]`)).toBeNull();
    // 학년을 바꾸면 그 학년의 단원만 앞에 나옴
    $('[data-grade="2"]').click();
    expect($$('[data-unit]').map((x) => x.dataset.unit)).toEqual(own(units, 2));
  });

  it('학년을 나누지 않는 과목은 단원이 모두 나오고 접힌 묶음이 없음', async () => {
    await begin('한문');
    expect($$('[data-unit]')).toHaveLength(unitsOf('한문', '2022')!.units.length);
    expect($('[data-act="others"]')).toBeNull();
  });

  it('영역 단추로 좁혀 보고, 성취기준은 펼쳐 보기만 함', async () => {
    await begin();
    $$('[data-area]').at(-1)!.click();
    expect($$('[data-unit]').length).toBeLessThan(units.length);
    $('[data-area=""]').click();
    $(`[data-unit="${A}"]`).click();
    expect($('.un-stds')).toBeNull();
    $(`[data-stds="${A}"]`).click();
    expect($$('.un-stds li')).toHaveLength(units[0]!.standards.length);
    expect($$('.un-stds input')).toHaveLength(0);
  });
});

describe('활동 고르기', () => {
  it('단원을 누르면 활동이 펼쳐지고, 미리 고른 것이 없으며, 하나도 없으면 담기지 않음', async () => {
    await begin();
    expect($$('[data-pick]')).toHaveLength(0);
    $(`[data-unit="${A}"]`).click();
    expect($(`[data-unit="${A}"]`)).toBe(document.activeElement);
    expect($('.un-body').textContent).toContain('이 단원에서 주로 한 활동을 골라 주세요');
    expect($$('[data-pick]').map((x) => (x as HTMLInputElement).checked)).toEqual(Array(5).fill(false));
    expect($('.un-need').textContent).toBe('활동을 1개 이상 골라 주세요');
    expect(next().disabled).toBe(true);
    pick(A, 2);
    expect($('.un-need')).toBeNull();
    expect(next().disabled).toBe(false);
    pick(A, 2);
    expect($('.un-need')).not.toBeNull();
    expect(form().units!.picked).toEqual([]);
    expect(next().disabled).toBe(true);
  });

  it.each([1, 3, 10])('활동 %i개를 고르면 문항도 꼭 그만큼 들어감', async (n) => {
    await begin();
    const want = Array.from({ length: n }, (_, i) => (i < 5 ? act(A, i + 1) : act(B, i - 4)));
    // 거꾸로 눌러도 목록 순서대로 들어감
    [...want].reverse().forEach((a) => pick(a.id.replace(/-a\d$/, ''), Number(a.id.at(-1))));
    expect($('#un-bar').textContent).toContain(`활동 ${n}개 · 문항 ${n}개`);
    expect($('.un-side').textContent).toContain(`활동 ${n}개 · 문항 ${n}개`);
    expect(itemCount()).toBe(n);
    next().click();
    expect(state().screen).toBe('questions');
    expect(calls).toHaveLength(0);
    expect(form().template.items.map((x) => x.activity)).toEqual(want.map((a) => a.name));
    expect(form().template.items.every((x) => !('focus' in x))).toBe(true);
    expect($$('.qe-act').map((x) => x.textContent!.replace('수업 활동', '').trim())).toEqual(want.map((a) => a.name));
    expect($$('.qe-unit')[0]!.textContent).toBe(unitName(A));
    expect(stepState(work(), 'units', state())).toBe('done');
  });

  it('오른쪽에서 활동을 하나씩 빼거나 단원째 뺄 수 있고, 「나올 문항」에 활동 이름과 질문이 보임', async () => {
    await begin();
    pick(A, 1, 2);
    pick(B, 1);
    expect($('#un-items').textContent).toContain(act(A, 1).name);
    expect($('#un-items').textContent).toContain(`${A} 활동 1에서 한 일은?`);
    expect($('#un-items').textContent).toContain(`${A} 활동 1을 써 주세요.`);
    $(`[data-out="${A}|${A}-a1"]`).click();
    expect(chosen()).toEqual([act(A, 2).name, act(B, 1).name]);
    expect($(`[data-pick="${A}|${A}-a1"]`)).toHaveProperty('checked', false);
    $(`[data-out="${A}|${A}-a2"]`).click();
    expect($$('.un-basket .un-pick')).toHaveLength(1);
    $(`[data-drop="${B}"]`).click();
    expect(itemCount()).toBe(0);
    expect($$('.un-basket .un-pick')).toHaveLength(0);
  });

  it('좁은 화면의 띠에서 담은 단원으로 가거나 바로 넘어갈 수 있음', async () => {
    await begin();
    const go = () => $<HTMLButtonElement>('#un-bar [data-act="go"]');
    expect(go().disabled).toBe(true);
    pick(A, 1);
    $('#un-bar [data-act="see"]').click();
    expect(document.activeElement?.id).toBe('un-basket-t');
    go().click();
    expect(state().screen).toBe('questions');
  });
  it('띠는 넓은 화면에서 숨기고, 좁은 화면에서는 내용 안에서 따라오게 함(바닥글을 덮지 않음)', () => {
    const css = readFileSync(resolve('src/app/screens/units.css'), 'utf8');
    const [wide, narrow] = css.split('@media (max-width: 1040px)');
    expect(wide).toMatch(/\.un-bar \{ display: none; \}/);
    expect(narrow).toMatch(/\.un-bar \{ position: sticky; bottom: 0;/);
    expect(css).not.toContain('position: fixed');
  });

  it('구글 설문에 보내는 내용에는 활동 이름표와 단원·성취기준 부호가 없음', async () => {
    await begin();
    pick(A, 1);
    next().click();
    const sent = JSON.stringify(buildFormRequests(form().template));
    expect(sent).toContain(form().template.items[0]!.choice.question);
    expect(sent).not.toContain(act(A, 1).name);
    expect(sent).not.toContain(`${A}-a1`);
    expect(sent).not.toMatch(/9수\d\d-\d\d/);
  });

  it('활동을 고르지 않고 기본 문항으로 시작할 수 있음', async () => {
    await begin();
    $('[data-act="basic"]').click();
    expect(state().screen).toBe('questions');
    expect(form().template.items).toEqual(templateOf('수학')!.items);
    expect(stepState(work(), 'units', state())).toBe('skip');
    expect($('[data-reset]').textContent).toBe('기본 문항으로 되돌리기');
  });

  it('새로 열어도 고른 활동이 그대로이고, 아직 넣지 않았으면 단원 고르기로 돌아옴', async () => {
    await begin();
    pick(A, 3);
    write(A, '소수 찾기 놀이');
    const before = structuredClone(form().units);
    await saveNow();
    replaceState(emptyState());
    expect(await loadSaved()).toBe('loaded');
    expect(form().units).toEqual(before);
    show(state().screen);
    expect(state().screen).toBe('units');
    expect(chosen()).toEqual([act(A, 3).name, '소수 찾기 놀이']);
    show('questions');
    expect(state().screen).toBe('units');
  });
});

describe('직접 적은 활동', () => {
  it('여러 개 더할 수 있고, 비었거나 같은 이름이면 더하지 않으며, 목록에 있는 이름이면 그 활동을 고름', async () => {
    await begin();
    write(A, '   ');
    expect(form().units!.picked).toEqual([]);
    write(A, '소수  찾기 놀이');
    write(A, '소수 찾기놀이');
    write(A, '약수 카드 만들기');
    write(A, act(A, 4).name);
    expect(form().units!.picked[0]!.acts).toEqual([
      act(A, 4), { id: `${A}-m1`, name: '소수 찾기 놀이', own: true }, { id: `${A}-m2`, name: '약수 카드 만들기', own: true },
    ]);
    expect($<HTMLInputElement>(`[data-own="${A}"]`).value).toBe('');
    // 뺐다가 다른 이름을 적어도 남은 활동과 섞이지 않음
    const list = addOwn([{ id: A, acts: [{ id: `${A}-m2`, name: '둘', own: true }] }], A, '셋', []);
    expect(list[0]!.acts!.map((a) => a.id)).toEqual([`${A}-m2`, `${A}-m3`]);
  });

  it('적은 것만 한 번 보내고, AI가 만든 문항이 그 자리에 들어감', async () => {
    await begin();
    pick(A, 1);
    write(A, '소수 찾기 놀이');
    write(B, '수직선 걷기');
    expect($('#un-hint').textContent).toContain('활동 2개의 문항은 AI가');
    let done!: () => void;
    reply = (slots) => new Promise((r) => { done = () => r({ items: slots.map(adapted), replaced: [], rewritten: 0 }); });
    next().click();
    await until(() => $('.un-wait'));
    expect($('.un-wait').textContent).toContain('1~2분쯤');
    expect($('.un-wait .ai-time')).not.toBeNull();
    expect(next().disabled).toBe(true);
    done();
    await until(() => state().screen === 'questions');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.map((x) => [x.no, x.unit.id, x.activity])).toEqual([[1, A, '소수 찾기 놀이'], [2, B, '수직선 걷기']]);
    expect(form().template.items.map((x) => [x.id, x.activity, x.write.question.slice(0, 7)])).toEqual([
      [`${A}-a1`, act(A, 1).name, `${A} 활동`.slice(0, 7)], [`${A}-m1`, '소수 찾기 놀이', '고친 질문 1'.slice(0, 7)], [`${B}-m1`, '수직선 걷기', '고친 질문 2'.slice(0, 7)],
    ]);
    // 목록의 활동을 더 골라도 이미 만든 문항은 다시 부르지 않음
    show('units');
    pick(B, 1);
    next().click();
    expect(state().screen).toBe('questions');
    expect(calls).toHaveLength(1);
    expect(form().template.items).toHaveLength(4);
  });

  it('「더하기」를 누르지 않고 다음으로 가도 적은 활동을 잃지 않음', async () => {
    await begin();
    pick(A, 1);
    type(`[data-own="${A}"]`, '소수 찾기 놀이');
    pick(A, 2);
    expect($<HTMLInputElement>(`[data-own="${A}"]`).value).toBe('소수 찾기 놀이');
    next().click();
    await until(() => state().screen === 'questions');
    expect(form().template.items.map((x) => x.activity)).toEqual([act(A, 1).name, act(A, 2).name, '소수 찾기 놀이']);
  });

  it('기다리다 돌아와 그대로 다시 눌러도 AI를 두 번 부르지 않음', async () => {
    await begin();
    write(A, '카드 놀이');
    let done!: () => void;
    reply = (slots) => new Promise((r) => { done = () => r({ items: slots.map(adapted), replaced: [], rewritten: 0 }); });
    next().click();
    await until(() => $('.un-wait'));
    $('[data-act="wait-back"]').click();
    expect(form().template.items).toEqual(templateOf('수학')!.items);
    done();
    await new Promise((r) => setTimeout(r, 10));
    expect(state().screen).toBe('units');
    next().click();
    await until(() => state().screen === 'questions');
    expect(calls).toHaveLength(1);
    expect(form().template.items[0]!.write.question).toContain('고친 질문');
  });

  it.each([
    ['실패하면', () => new Error('이번 주 한도를 다 썼습니다'), '이번 주 한도를 다 썼습니다'],
    ['AI를 고르지 않으면', () => new AiNotChosen(), 'AI를 고르지 않아'],
  ])('%s 활동 이름이 든 기본 문항을 넣고 알리며, 돌아와 다시 만들 수 있음', async (_n, err, text) => {
    await begin();
    write(A, '카드 놀이');
    reply = async () => { throw err(); };
    next().click();
    await until(() => state().screen === 'questions');
    expect($('.stage-note').textContent).toContain('기본 문항으로 넣었습니다');
    expect($('.stage-note').textContent).toContain(text);
    expect($('.qe-missed').textContent).toContain('1개');
    const [it0] = form().template.items;
    expect(form().template.items).toHaveLength(1);
    expect(it0).toMatchObject({ activity: '카드 놀이', unitId: A });
    expect(it0!.choice.question).toContain('「카드 놀이」');
    expect(it0!.write.question).toContain('「카드 놀이」');
    expect(it0!.choice.options.at(-1)).toBe('해당 없음');
    expect(hasBanned(JSON.stringify(it0))).toBeFalsy();
    reply = async (slots) => ({ items: slots.map(adapted), replaced: [], rewritten: 0 });
    show('units');
    $('[data-act="retry"]').click();
    await until(() => state().screen === 'questions');
    expect(calls).toHaveLength(2);
    expect($('.qe-missed')).toBeNull();
    expect(form().template.items[0]!.write.question).toContain('고친 질문');
  });

  it('일부만 만들지 못하면 그 문항만 기본 문항으로 두고 수를 알림', async () => {
    await begin();
    write(A, '카드 놀이');
    write(A, '소수 찾기 놀이');
    reply = async (slots) => ({
      items: slots.map((x, i) => (i ? adapted(x) : itemOf(x, 'x', null))),
      replaced: [{ no: 1, itemId: 'x', unitName: '', problems: ['걸림'] }], rewritten: 1,
    });
    next().click();
    await until(() => state().screen === 'questions');
    expect($('.stage-note').textContent).toContain('1개는 만들지 못해');
    expect($('.qe-missed').textContent).toContain('1개');
    expect(form().template.items[0]!.choice.question).toContain('「카드 놀이」');
    expect(form().template.items[1]!.write.question).toContain('고친 질문');
  });

  it('많이 적어도 짝을 빠르게 정하고 번호가 이어짐', () => {
    const unit = units[0]!;
    const list = Array.from({ length: 20 }, (_, i): Entry => ({ unit, act: { id: `m${i}`, name: `활동 ${i}`, own: true }, item: {} as BankItem, needsAi: true }));
    const { slots, ids } = slotsFor('수학', list);
    expect(slots.map((x) => x.no)).toEqual(list.map((_, i) => i + 1));
    expect(slots.map((x) => x.activity)).toEqual(list.map((e) => e.act!.name));
    expect(ids).toHaveLength(20);
  });
});

describe('문항 고치기와 고른 활동', () => {
  const edit = (): void => type('[data-f="0.write"]', '선생님이 고친 질문');
  const remove = (i: number): void => { const b = $(`[data-rm="${i}"]`); b.click(); b.click(); };

  it('문항을 빼면 그 활동도 고르지 않은 것이 되고, 다음 단계는 막히지 않음', async () => {
    await begin();
    pick(A, 1, 2);
    pick(B, 1);
    next().click();
    remove(1);
    expect(chosen()).toEqual([act(A, 1).name, act(B, 1).name]);
    expect(canOpen('questions')).toBe(true);
    expect(canOpen('formMake')).toBe(true);
    remove(1);
    expect(form().units!.picked.map((p) => p.id)).toEqual([A]);
    // 빼기만 했으면 고친 문항이 없으므로 묻지 않고 더 고를 수 있음
    show('units');
    pick(B, 2);
    next().click();
    expect(state().screen).toBe('questions');
    expect(form().template.items.map((x) => x.activity)).toEqual([act(A, 1).name, act(B, 2).name]);
  });

  it('되돌리면 뺐던 문항과 활동이 함께 돌아오고, AI가 만든 문항도 그대로', async () => {
    await begin();
    pick(A, 1);
    write(A, '카드 놀이');
    next().click();
    await until(() => state().screen === 'questions');
    const made = structuredClone(form().template.items);
    const picked = structuredClone(form().units!.picked);
    edit();
    remove(1);
    // 저장했다 열어도 되돌릴 수 있음
    importJson(exportJson());
    show('questions');
    const b = $('[data-reset]');
    expect(b.textContent).toBe('고른 단원의 문항으로 되돌리기');
    b.click();
    b.click();
    expect(form().template.items).toEqual(made);
    expect(form().units!.picked).toEqual(picked);
    expect(canOpen('questions')).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it('고친 문항이 있으면 바꾸기 전에 묻고, 「고친 문항 그대로 쓰기」는 문항에 남은 활동으로 돌림', async () => {
    await begin();
    pick(A, 1, 2);
    next().click();
    remove(1);
    edit();
    show('units');
    pick(B, 1);
    next().click();
    expect(state().screen).toBe('units');
    expect($('.un-ask').textContent).toContain('고친 문항이 새 문항으로 바뀝니다');
    $('[data-act="ask-keep"]').click();
    expect(state().screen).toBe('questions');
    expect(form().template.items[0]!.write.question).toBe('선생님이 고친 질문');
    expect(chosen()).toEqual([act(A, 1).name]);
    show('units');
    pick(B, 1);
    pick(B, 1);
    next().click();
    expect(state().screen).toBe('questions');
    expect(form().template.items[0]!.write.question).toBe('선생님이 고친 질문');
    show('units');
    pick(B, 1);
    next().click();
    $('[data-act="ask-ok"]').click();
    expect(form().template.items.map((x) => x.activity)).toEqual([act(A, 1).name, act(B, 1).name]);
    expect(form().template.items[0]!.write.question).not.toBe('선생님이 고친 질문');
  });
});

describe('예전 방식으로 만든 설문', () => {
  const old = (picked: UnitPick[], put: UnitPick[] | null): FormJob => {
    const t = structuredClone(templateOf('수학')!);
    const source: BankItem[] = (put ?? []).flatMap((p) => [1, 2].map((n) => ({ ...structuredClone(t.items[0]!), id: `${p.id}-1-q${n}`, unitId: p.id, codes: [] })));
    if (put) t.items = structuredClone(source);
    const key = put && planKey(put.map((p) => ({ unit: units.find((u) => u.id === p.id)!, ...(p.activity ? { activity: p.activity } : {}) })));
    const used = put && { key, sel: 'x', source, items: structuredClone(source), made: put[0]!.activity ? { [source[0]!.id]: put[0]!.activity } : {}, picked: put, grade: 1, revision: '2022' };
    return { id: 'old', template: t, createdAt: '2026-12-01T00:00:00.000Z', units: { grade: 1, revision: '2022', picked, ...(used ? { used } : {}) } } as unknown as FormJob;
  };
  const load = async (f: FormJob): Promise<void> => {
    importJson(JSON.stringify({ ...emptyState(), forms: [f], formId: 'old', screen: 'questions' }));
    await new Promise((r) => setTimeout(r, 0));
  };

  it.each([['활동이 없는 것', [{ id: A }]], ['활동 한 칸을 적은 것', [{ id: A, activity: '카드 놀이' }]]] as [string, UnitPick[]][])('%s은 문항과 단원이 그대로 열림', async (_n, picks) => {
    const f = old(picks, picks);
    await load(f);
    expect(form().template).toEqual(f.template);
    expect(form().units!.picked).toEqual(picks);
    show('questions');
    expect(state().screen).toBe('questions');
    expect($('.qe-missed')).toBeNull();
    expect($('.qe-act')).toBeNull();
    show('units');
    expect($('.un-basket').textContent).toContain('전에 넣은 문항 2개를 그대로 씁니다');
    next().click();
    expect(state().screen).toBe('questions');
    expect(form().template).toEqual(f.template);
    // 다른 단원에서 활동을 고르면 예전 단원의 문항은 남고 새 문항만 더해짐
    show('units');
    await new Promise((r) => setTimeout(r, 20));
    pick(B, 1);
    next().click();
    expect(form().template.items).toHaveLength(3);
    expect(form().template.items.slice(0, 2)).toEqual(f.template.items);
    // 그 단원에서 활동을 고르면 그 활동의 문항으로 바뀜
    show('units');
    pick(A, 1);
    next().click();
    expect(form().template.items.map((x) => x.activity)).toEqual([act(A, 1).name, act(B, 1).name]);
  });

  it('아직 넣지 않은 것은 단원을 펼쳐 활동을 고르게 하고, 적어 둔 활동은 직접 적은 활동이 됨', async () => {
    const f = old([{ id: A }, { id: B, activity: ' 수직선  걷기 ' }], null);
    await load(f);
    expect(form().template).toEqual(f.template);
    show('questions');
    expect(state().screen).toBe('units');
    expect(isOpen(A)).toBe(true);
    expect($('.un-need')).not.toBeNull();
    expect(chosen()).toEqual(['수직선 걷기']);
    next().click();
    await until(() => state().screen === 'questions');
    expect(form().template.items.map((x) => x.activity)).toEqual(['수직선 걷기']);
    expect(form().units!.picked.map((p) => p.id)).toEqual([B]);
  });

  it('단원 칸이 없는 설문은 그대로 문항 고치기로 열리고, 활동을 고르면 고친 것이 있을 때만 물음', async () => {
    const t = structuredClone(templateOf('수학')!);
    t.items[0]!.write.question = '예전에 고친 질문';
    replaceState({ ...emptyState(), forms: [{ id: 'old', template: t, createdAt: '2026-11-01T00:00:00.000Z' }], formId: 'old' });
    show('questions');
    expect(state().screen).toBe('questions');
    expect($('[data-reset]').textContent).toBe('기본 문항으로 되돌리기');
    show('units');
    expect(next().disabled).toBe(false);
    $('[data-grade="1"]').click();
    await new Promise((r) => setTimeout(r, 20));
    pick(A, 1);
    next().click();
    expect($('.un-ask')).not.toBeNull();
    $('[data-act="ask-keep"]').click();
    expect(form().template.items[0]!.write.question).toBe('예전에 고친 질문');
  });
});

describe('수업 활동으로 넘기기', () => {
  const csv = (qs: string[]): File => {
    const text = `\ufeff${['타임스탬프', '학번', '이름', ...qs].map((x) => `"${x}"`).join(',')}\n${[1, 2, 3].map((n) => `"2026-12-18","1010${n}","가나${n}",${qs.map((_, i) => (i % 2 ? '"표에 하나씩 적어 가며 확인했더니 규칙이 보였어요."' : '"가"')).join(',')}`).join('\n')}`;
    const f = new File([text], '응답.csv');
    f.arrayBuffer = async () => new TextEncoder().encode(text).buffer as ArrayBuffer;
    return f;
  };

  it('그 설문의 응답을 올리면 고른 활동이 목록에 들어가고, 모든 학생 공통으로 켜지 않음', async () => {
    await begin();
    pick(A, 1, 2);
    pick(B, 1);
    next().click();
    const qs = form().template.items.flatMap((x) => [x.choice.question, x.write.question]);
    await takeFile(csv(qs), 'subj');
    const w = work();
    expect(w.activities).toEqual([...ACTIVITY_PRESET_DATA.map((p) => p.name), act(A, 1).name, act(A, 2).name, act(B, 1).name]);
    expect(commonActivities(w)).toEqual(['발표', '보고서 제출']);
    expect(studentActivities(w, undefined)).toEqual(['발표', '보고서 제출']);
    // 다시 올려도 겹치지 않음
    await takeFile(csv(qs), 'subj');
    expect(work().activities).toHaveLength(ACTIVITY_PRESET_DATA.length + 3);
  });

  it('올린 응답에 없는 문항의 활동과 기본 문항으로 만든 설문은 넘기지 않음', () => {
    const t = structuredClone(templateOf('수학')!);
    t.items[0]!.activity = '첫 활동';
    t.items[1]!.activity = '둘째 활동';
    const f = { id: 'a', template: t, createdAt: '' };
    const q = (title: string, no: number) => ({ no, title, choice: false });
    const two = [t.items[0]!.choice.question, t.items[0]!.write.question].map((x, i) => q(x, i + 1));
    expect(matchSurveyTemplate(two as never, [f], 'a')!.activities).toEqual(['첫 활동']);
    expect(matchSurveyTemplate(two as never, [], null)!.activities).toEqual([]);
  });
});

describe('저장본과 다른 길', () => {
  it('작업을 파일로 옮겨도 학년·단원·활동이 따라가고, 모양이 다른 값은 버리고 엶', async () => {
    await begin();
    pick(A, 1);
    next().click();
    const before = structuredClone(form());
    importJson(exportJson());
    expect(form()).toEqual(before);
    expect(fixUnits('x')).toBeUndefined();
    expect(fixUnits({ picked: [{ id: 'a', activity: 3 }, 7], grade: 9, used: { source: [{ id: 1 }] } })).toEqual({ picked: [{ id: 'a', acts: [] }], used: { key: '', source: [], items: [], made: {}, picked: [] } });
    expect(fixUnits({ picked: [{ id: 'a', acts: [{ id: 'x' }, 3, { id: 'y', name: '하기', own: 1 }] }] })).toEqual({ picked: [{ id: 'a', acts: [{ id: 'y', name: '하기' }] }] });
  });

  it('사본에도 고른 단원이 따라감', async () => {
    await begin();
    pick(A, 1);
    next().click();
    const plan = structuredClone(form().units);
    update(() => { form().made = { formId: 'g', editUrl: 'https://example.invalid/e', shareUrl: 'https://example.invalid/s', at: '2026-12-21' }; });
    show('questions');
    $('[data-copy]').click();
    expect(form().made).toBeUndefined();
    expect(form().units).toEqual(plan);
    expect($('[data-reset]').textContent).toBe('고른 단원의 문항으로 되돌리기');
  });

  it('활동 목록이 없는 단원은 준비 중이라고 알리고 직접 적어서만 담음(다른 문항을 활동처럼 보이지 않음)', async () => {
    await begin('한문');
    const u = unitsOf('한문', '2022')!.units[0]!;
    $(`[data-unit="${u.id}"]`).click();
    expect($('.un-body').textContent).toContain('활동 목록 준비 중 · 직접 적기');
    expect($$('[data-pick]')).toHaveLength(0);
    write(u.id, '부수 카드 맞추기');
    next().click();
    await until(() => state().screen === 'questions');
    expect(calls[0]!.map((x) => x.activity)).toEqual(['부수 카드 맞추기']);
    expect(form().template.items).toHaveLength(1);
  });

  it('목록에 없는 과목은 단원 고르기 없이 바로 문항 고치기로 감', () => {
    show('subject');
    type('#sj-name', '논리');
    $('.sj-custom').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(state().screen).toBe('questions');
    expect(stepsFor('form').map((x) => x.id)).toEqual(['subject', 'questions', 'formMake']);
    expect(lockReason(work(), 'units', 'subj', state())).toContain('단원 자료가 없습니다');
  });

  it('체험은 과목마다 두 단원에서 고른 활동 셋이 수업 활동에 들어 있고, 공통으로 켜지 않음', async () => {
    for (const { subject } of SAMPLES) {
      const list = DEMO_ACTIVITIES[subject]!;
      expect(list, subject).toHaveLength(3);
      expect(new Set(list.map((x) => x.name)).size).toBe(3);
      expect(new Set(list.map((x) => x.unitId)).size, subject).toBe(2);
      for (const x of list) {
        expect(unitsOf(subject, '2022')!.units.some((u) => u.id === x.unitId), x.unitId).toBe(true);
        expect(hasBanned(x.name), x.name).toBeFalsy();
      }
    }
    await startDemo('수학');
    expect(work().activities!.slice(-3)).toEqual(DEMO_ACTIVITIES['수학']!.map((x) => x.name));
    expect(commonActivities(work())).toEqual(['발표', '보고서 제출']);
  });

  it('체험은 단원 고르기를 거치지 않고 지금 문항과 응답 그대로', async () => {
    await startDemo('수학');
    expect(isDemo()).toBe(true);
    expect(state().screen).toBe('cup');
    expect(canOpen('units')).toBe(false);
    expect(work().survey!.table!.headers).toContain(templateOf('수학')!.items[0]!.choice.question);
  });

  it('뒤로 가기: 문항 고치기 → 단원 고르기 → 과목 고르기', async () => {
    await begin();
    pick(A, 1);
    next().click();
    $('#todo [data-nav="prev"]').click();
    expect(state().screen).toBe('units');
    expect(chosen()).toEqual([act(A, 1).name]);
    $('#todo [data-nav="prev"]').click();
    expect(state().screen).toBe('subject');
    window.dispatchEvent(new PopStateEvent('popstate', { state: { screen: 'units' } }));
    expect(state().screen).toBe('units');
  });
});

describe('문항 고치기 화면 손질', () => {
  const css = readFileSync(resolve('src/app/screens/questions.css'), 'utf8');

  it('번호와 단원 이름표는 한 줄에 두고, 「보는 역량」은 단원 이름과 상관없이 그 아랫줄에서 시작함', async () => {
    await begin();
    pick(A, 1);
    pick(B, 1);
    next().click();
    for (const card of $$('.qe-card')) {
      const head = card.querySelector('.qe-card-head')!;
      expect(head.querySelector('.qe-num')!.nextElementSibling).toBe(head.querySelector('.qe-unit'));
      expect(head.querySelector('.qe-comp')).toBeNull();
      expect(head.nextElementSibling!.className).toBe('qe-comp');
    }
    expect(css).toMatch(/\.qe-card-head \{[^}]*align-items: center/);
  });

  it('고르기 질문, 쓰기 질문, 학생 안내문 칸은 내용 길이에 맞춰 늘어남', async () => {
    let height = 74;
    const getter = vi.spyOn(HTMLTextAreaElement.prototype, 'scrollHeight', 'get').mockImplementation(() => height);
    try {
      await begin();
      pick(A, 1);
      next().click();
      await new Promise((r) => setTimeout(r, 0));
      const boxes = $$('.qe-editor textarea');
      expect(boxes.map((x) => x.id)).toEqual(['qe-intro', 'qe-0.pick', 'qe-0.write']);
      expect(boxes.map((x) => x.style.height)).toEqual(['74px', '74px', '74px']);
      height = 96;
      type('[data-f="0.write"]', '길게 고친 질문');
      type('#qe-intro', '길게 고친 안내문');
      expect($$('.qe-editor textarea').map((x) => x.style.height)).toEqual(['96px', '74px', '96px']);
      height = 118;
      window.dispatchEvent(new Event('resize'));
      expect($$('.qe-editor textarea').map((x) => x.style.height)).toEqual(['118px', '118px', '118px']);
      expect(css).toMatch(/textarea\.qe-ta \{[^}]*overflow-y: hidden/);
    } finally { getter.mockRestore(); }
  });

  it('「선생님이 바꿀 곳」은 활동으로 만든 문항에 띄우지 않고, 활동 이름만 넣은 기본 문항에는 띄움', async () => {
    await begin();
    pick(A, 1);
    next().click();
    update((_w, s) => void (s.forms![0]!.template.items[0]!.teacherHint = '「소인수분해」 수업에서 실제로 한 활동에 맞춘 문항입니다.'));
    update((_w, s) => void (s.forms![0]!.units!.used!.items[0]!.teacherHint = '「소인수분해」 수업에서 실제로 한 활동에 맞춘 문항입니다.'));
    show('questions');
    expect($('.qe-act')).not.toBeNull();
    expect($('.qe-card .qe-hint')).toBeNull();
    show('units');
    write(A, '카드 놀이');
    reply = async () => { throw new Error('한도'); };
    next().click();
    await until(() => state().screen === 'questions');
    expect($$('.qe-card').map((x) => !!x.querySelector('.qe-hint'))).toEqual([false, true]);
  });

  it('「이전 단계」로 돌아오거나 작업을 이어서 열어도 고른 활동이 있는 단원이 펼쳐져 있음', async () => {
    const first = await createJob({ subject: '수학' });
    await begin();
    pick(A, 1, 3);
    next().click();
    $('#todo [data-nav="prev"]').click();
    expect(isOpen(A)).toBe(true);
    expect(isOpen(B)).toBe(false);
    expect($$('[data-pick]').map((x) => (x as HTMLInputElement).checked)).toEqual([true, false, true, false, false]);

    // 다른 작업으로 옮겼다가 다시 이어서 열어도 고른 활동이 있는 단원은 펼쳐져 있음
    await createJob({ subject: '국어' });
    await openJob(first.id);
    show('units');
    expect(isOpen(A)).toBe(true);
    expect(isOpen(B)).toBe(false);
    expect($$('[data-pick]').map((x) => (x as HTMLInputElement).checked)).toEqual([true, false, true, false, false]);
  });

  it('문항 고치기 위쪽 설문 제목·학생 안내문·첫 카드와 오른쪽 미리보기에 간격이 있음', async () => {
    await begin();
    pick(A, 1);
    next().click();
    const css = readFileSync(resolve('src/app/screens/questions.css'), 'utf8');
    expect($('.qe-meta')).not.toBeNull();
    expect($('.qe-meta .qe-field #qe-title')).not.toBeNull();
    expect($('.qe-meta .qe-field #qe-intro')).not.toBeNull();
    expect(css).toMatch(/\.qe-meta\s*\{[^}]*gap:\s*12px[^}]*margin-bottom:\s*14px/);
    expect(css).toMatch(/\.qe-pv-intro\s*\{[^}]*margin:\s*6px 0 12px/);
  });
});
