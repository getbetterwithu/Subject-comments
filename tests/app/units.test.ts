/** 단원 고르기: 학년→개정, 담고 빼기, 활동에 맞게 고치기(없음·한 번·실패), 되돌리기, 고친 뒤 단원 바꾸기, 예전 저장본, 문항이 없는 단원, 체험 */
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
import { isDemo, startDemo } from '../../src/app/jobs';
import { lockReason, stepState } from '../../src/app/steps.logic';
import { fixUnits, itemsFor, picksOf, revisionNow, revisionOf, schoolYearOf } from '../../src/app/screens/units.logic';
import { unitName, unitsOf } from '../../src/curriculum';
import { usualGrade } from '../../src/curriculum/grades';
import { loadQuestionBank } from '../../src/curriculum/questions';
import type { BankItem } from '../../src/curriculum/bank';
import { itemOf, type UnitQuestionsResult, type UnitSlot } from '../../src/ai/tasks/unitQuestions';
import { templateOf } from '../../src/forms/templates';
import { buildFormRequests } from '../../src/forms/googleForm';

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
const tick = (sel: string): void => {
  const el = $<HTMLInputElement>(sel);
  el.checked = !el.checked;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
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
  await loadQuestionBank(subject, revisionNow(grade as 1));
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
    tick(`[data-unit="${far}"]`);
    expect(itemCount()).toBeGreaterThan(0);
    show('subject');
    show('units');
    expect($(`[data-unit="${far}"]`)).toHaveProperty('checked', true);
    // 빼는 순간 목록이 접혀 누르던 자리를 잃지 않음
    tick(`[data-unit="${far}"]`);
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

  it('영역 단추로 좁혀 보고, 성취기준을 펼쳐 뺄 수 있음', async () => {
    await begin();
    const last = $$('[data-area]').at(-1)!;
    last.click();
    expect($$('[data-unit]').length).toBeLessThan(units.length);
    $('[data-area=""]').click();
    const wide = units.find((u) => u.standards.length > 1)!;
    tick(`[data-unit="${wide.id}"]`);
    $(`[data-open="${wide.id}"]`).click();
    tick(`[data-std="${wide.id}|${wide.standards[0]!.code}"]`);
    expect(form().units!.picked[0]!.codes).toEqual(wide.standards.slice(1).map((s) => s.code));
    tick(`[data-std="${wide.id}|${wide.standards[0]!.code}"]`);
    expect(form().units!.picked[0]!.codes).toBeUndefined();
  });
});

describe('좁은 화면에서 아래에 붙는 띠', () => {
  it('담은 수와 문항 수를 보이고, 담은 단원으로 가거나 바로 넘어갈 수 있음', async () => {
    await begin();
    const go = () => $<HTMLButtonElement>('#un-bar [data-act="go"]');
    expect($('#un-bar').textContent).toContain('단원 0개 · 문항 0개');
    expect(go().disabled).toBe(true);
    tick(`[data-unit="${A}"]`);
    tick(`[data-unit="${B}"]`);
    expect($('#un-bar').textContent).toContain(`단원 2개 · 문항 ${itemCount()}개`);
    $('#un-bar [data-act="see"]').click();
    expect(document.activeElement?.id).toBe('un-basket-t');
    type(`[data-activity="${A}"]`, '');
    go().click();
    expect(state().screen).toBe('questions');
  });
  it('넓은 화면에서는 숨기고, 좁은 화면에서는 내용 안에서 따라오게 함(바닥글을 덮지 않음)', () => {
    const css = readFileSync(resolve('src/app/screens/units.css'), 'utf8');
    const [wide, narrow] = css.split('@media (max-width: 1040px)');
    expect(wide).toMatch(/\.un-bar \{ display: none; \}/);
    expect(narrow).toMatch(/\.un-bar \{ position: sticky; bottom: 0;/);
    expect(css).not.toContain('position: fixed');
  });
});

describe('담기와 문항', () => {
  it('담고 빼면 문항이 바로 바뀌고 AI를 부르지 않으며, 「문항 고치기로」를 누르면 설문에 들어감', async () => {
    await begin();
    expect(next().disabled).toBe(true);
    expect($('#todo').textContent).toContain('단원을 담거나');
    expect(canOpen('questions')).toBe(false);
    tick(`[data-unit="${A}"]`);
    const one = itemCount();
    expect(one).toBeGreaterThan(0);
    tick(`[data-unit="${B}"]`);
    expect(new Set(form().units!.shown!.source.map((x) => x.unitId))).toEqual(new Set([A, B]));
    $(`[data-drop="${B}"]`).click();
    expect(itemCount()).toBe(one);
    expect($(`[data-unit="${B}"]`)).toHaveProperty('checked', false);
    const seen = form().units!.shown!.source.map((x) => x.choice.question);
    $('[data-act="go"]').click();
    await until(() => state().screen === 'questions');
    expect(calls).toHaveLength(0);
    expect(form().template.items.map((x) => x.choice.question)).toEqual(seen);
    expect(form().template.title).toBe(templateOf('수학')!.title);
    expect($$('.qe-unit')[0]!.textContent).toBe(unitName(A));
    expect(stepState(work(), 'units', state())).toBe('done');
  });

  it('구글 설문에 보내는 내용에는 단원 이름표와 부호가 없음', async () => {
    await begin();
    tick(`[data-unit="${A}"]`);
    next().click();
    const sent = JSON.stringify(buildFormRequests(form().template));
    expect(sent).toContain(form().template.items[0]!.choice.question);
    expect(sent).not.toContain(A);
    expect(sent).not.toMatch(/9수\d\d-\d\d/);
  });

  it('꺼낼 때마다 다른 문항이 나와도 화면과 저장본은 처음 꺼낸 문항을 지킴', async () => {
    const bank = (await loadQuestionBank('수학', '2022'))!;
    const data = unitsOf('수학', '2022')!;
    const plan = { grade: 1 as const, revision: '2022' as const, picked: [{ id: A }] };
    const picks = picksOf(data, plan);
    const first = itemsFor(plan, picks, bank);
    const shown = { ...plan, shown: { sel: A, source: [...first].reverse() } };
    expect(itemsFor(shown, picks, bank)).toBe(shown.shown.source);
  });

  it('단원을 고르지 않고 기본 문항으로 시작할 수 있음', async () => {
    await begin();
    $('[data-act="basic"]').click();
    expect(state().screen).toBe('questions');
    expect(form().template.items).toEqual(templateOf('수학')!.items);
    expect(stepState(work(), 'units', state())).toBe('skip');
    expect($('[data-reset]').textContent).toBe('기본 문항으로 되돌리기');
  });

  it('새로 열어도 담은 단원과 문항이 그대로이고, 아직 넣지 않았으면 단원 고르기로 돌아옴', async () => {
    await begin();
    tick(`[data-unit="${A}"]`);
    type(`[data-activity="${A}"]`, '소수 찾기 놀이');
    const before = structuredClone(form().units);
    await saveNow();
    replaceState(emptyState());
    expect(await loadSaved()).toBe('loaded');
    expect(form().units).toEqual(before);
    show(state().screen);
    expect(state().screen).toBe('units');
    expect($<HTMLInputElement>(`[data-activity="${A}"]`).value).toBe('소수 찾기 놀이');
    // 막힌 단계로 곧장 가려 해도 단원 고르기로 옴
    show('questions');
    expect(state().screen).toBe('units');
  });
});

describe('적은 활동에 맞게 고치기', () => {
  it('활동을 적은 단원의 문항만 한 번 보내고, 고친 문항이 들어감', async () => {
    await begin();
    tick(`[data-unit="${A}"]`);
    tick(`[data-unit="${B}"]`);
    const input = $(`[data-activity="${A}"]`);
    type(`[data-activity="${A}"]`, '카드로 소인수분해 하기');
    expect($(`[data-activity="${A}"]`)).toBe(input);
    expect($('#un-hint').textContent).toContain('1~2분');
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
    expect(calls[0]!.every((s) => s.unit.id === A)).toBe(true);
    const mine = form().template.items.filter((x) => x.unitId === A);
    expect(mine.length).toBe(calls[0]!.length);
    expect(mine.every((x) => x.write.question.startsWith('고친 질문'))).toBe(true);
    expect(form().template.items.filter((x) => x.unitId === B).some((x) => x.write.question.startsWith('고친 질문'))).toBe(false);
    // 돌아왔다가 바꾸지 않고 다시 가면 부르지 않음
    show('units');
    next().click();
    expect(state().screen).toBe('questions');
    expect(calls).toHaveLength(1);
  });

  it('기다리다 돌아와 그대로 다시 눌러도 AI를 두 번 부르지 않음', async () => {
    await begin();
    tick(`[data-unit="${A}"]`);
    type(`[data-activity="${A}"]`, '카드 놀이');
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
  ])('%s 미리 만든 문항으로 넘어가며 알리고, 돌아와 다시 고칠 수 있음', async (_n, err, text) => {
    await begin();
    tick(`[data-unit="${A}"]`);
    type(`[data-activity="${A}"]`, '카드 놀이');
    reply = async () => { throw err(); };
    next().click();
    await until(() => state().screen === 'questions');
    expect($('.stage-note').textContent).toContain('미리 만든 문항을 넣었습니다');
    expect($('.stage-note').textContent).toContain(text);
    expect($('.qe-missed')).not.toBeNull();
    expect(form().template.items.every((x) => x.unitId === A)).toBe(true);
    reply = async (slots) => ({ items: slots.map(adapted), replaced: [], rewritten: 0 });
    show('units');
    $('[data-act="retry"]').click();
    await until(() => state().screen === 'questions');
    expect(calls).toHaveLength(2);
    expect($('.qe-missed')).toBeNull();
    expect(form().template.items[0]!.write.question).toContain('고친 질문');
  });

  it('일부만 고치지 못하면 그 문항만 미리 만든 것으로 두고 수를 알림', async () => {
    await begin();
    tick(`[data-unit="${A}"]`);
    type(`[data-activity="${A}"]`, '카드 놀이');
    reply = async (slots) => ({
      items: slots.map((s, i) => (i ? adapted(s) : itemOf(s, 'x', null))),
      replaced: [{ no: 1, itemId: slots[0]!.base!.id, unitName: '', problems: ['걸림'] }], rewritten: 1,
    });
    next().click();
    await until(() => state().screen === 'questions');
    expect($('.stage-note').textContent).toContain('1개는 고치지 못해');
    expect($('.qe-missed').textContent).toContain('문항 1개');
  });
});

describe('문항을 고친 뒤 단원으로 돌아왔을 때', () => {
  const edit = (): void => type('[data-f="0.write"]', '선생님이 고친 질문');

  it('고치지 않았으면 묻지 않고, 고쳤으면 확인받음', async () => {
    await begin();
    tick(`[data-unit="${A}"]`);
    next().click();
    show('units');
    tick(`[data-unit="${B}"]`);
    next().click();
    expect(state().screen).toBe('questions');
    edit();
    show('units');
    tick(`[data-unit="${A}"]`);
    next().click();
    expect(state().screen).toBe('units');
    expect($('.un-ask').textContent).toContain('고친 문항이 새 문항으로 바뀝니다');
    expect(form().template.items[0]!.write.question).toBe('선생님이 고친 질문');
    $('[data-act="ask-ok"]').click();
    expect(state().screen).toBe('questions');
    expect(form().template.items.every((x) => x.unitId === B)).toBe(true);
  });

  it('「고친 문항 그대로 쓰기」는 단원도 넣은 때로 돌림. 단원을 되돌려 놓으면 묻지 않음', async () => {
    await begin();
    tick(`[data-unit="${A}"]`);
    next().click();
    edit();
    show('units');
    tick(`[data-unit="${B}"]`);
    next().click();
    $('[data-act="ask-keep"]').click();
    expect(state().screen).toBe('questions');
    expect(form().template.items[0]!.write.question).toBe('선생님이 고친 질문');
    expect(form().units!.picked).toEqual([{ id: A }]);
    show('units');
    tick(`[data-unit="${B}"]`);
    tick(`[data-unit="${B}"]`);
    next().click();
    expect(state().screen).toBe('questions');
    expect(form().template.items[0]!.write.question).toBe('선생님이 고친 질문');
  });

  it('되돌리기는 고른 단원의 문항(활동에 맞게 고친 것)으로 돌림', async () => {
    await begin();
    tick(`[data-unit="${A}"]`);
    type(`[data-activity="${A}"]`, '카드 놀이');
    next().click();
    await until(() => state().screen === 'questions');
    const made = structuredClone(form().template.items);
    edit();
    const b = $('[data-reset]');
    expect(b.textContent).toBe('고른 단원의 문항으로 되돌리기');
    b.click();
    b.click();
    expect(form().template.items).toEqual(made);
    expect(made[0]!.write.question).toContain('고친 질문');
  });
});

describe('저장본과 다른 길', () => {
  it('단원 칸이 없는 예전 설문은 그대로 문항 고치기로 열리고, 단원을 담으면 고친 것이 있을 때만 물음', async () => {
    const t = structuredClone(templateOf('수학')!);
    t.items[0]!.write.question = '예전에 고친 질문';
    replaceState({ ...emptyState(), forms: [{ id: 'old', template: t, createdAt: '2026-11-01T00:00:00.000Z' }], formId: 'old' });
    show('questions');
    expect(state().screen).toBe('questions');
    expect($('[data-reset]').textContent).toBe('기본 문항으로 되돌리기');
    show('units');
    expect(next().disabled).toBe(false);
    $('[data-grade="1"]').click();
    await loadQuestionBank('수학', '2022');
    await new Promise((r) => setTimeout(r, 20));
    tick(`[data-unit="${A}"]`);
    next().click();
    expect($('.un-ask')).not.toBeNull();
    $('[data-act="ask-keep"]').click();
    expect(form().template.items[0]!.write.question).toBe('예전에 고친 질문');
  });

  it('작업을 파일로 옮겨도 학년·단원·활동이 따라가고, 모양이 다른 값은 버리고 엶', async () => {
    await begin();
    tick(`[data-unit="${A}"]`);
    next().click();
    const before = structuredClone(form());
    importJson(exportJson());
    expect(form()).toEqual(before);
    expect(fixUnits('x')).toBeUndefined();
    expect(fixUnits({ picked: [{ id: 'a', activity: 3 }, 7], grade: 9, used: { source: [{ id: 1 }] } })).toMatchObject({ picked: [{ id: 'a' }], used: { source: [], items: [], made: {} } });
  });

  it('사본에도 고른 단원이 따라감', async () => {
    await begin();
    tick(`[data-unit="${A}"]`);
    next().click();
    const plan = structuredClone(form().units);
    update(() => { form().made = { formId: 'g', editUrl: 'https://example.invalid/e', shareUrl: 'https://example.invalid/s', at: '2026-12-21' }; });
    show('questions');
    $('[data-copy]').click();
    expect(form().made).toBeUndefined();
    expect(form().units).toEqual(plan);
    expect($('[data-reset]').textContent).toBe('고른 단원의 문항으로 되돌리기');
  });

  it('문항이 아직 없는 단원도 담을 수 있고, 모두 그러면 기본 문항으로 시작. 문항이 생기면 나옴', async () => {
    const none = (['국어', '사회', '음악', '영어', '역사'] as const);
    let subject = '';
    for (const s of none) if (!(await loadQuestionBank(s, '2015')) && unitsOf(s, '2015')) { subject = s; break; }
    if (!subject || revisionNow(3) !== '2015') return;
    await begin(subject, 3);
    const u = unitsOf(subject, '2015')!.units[0]!;
    tick(`[data-unit="${u.id}"]`);
    expect($('.un-basket').textContent).toContain('이 단원의 문항은 준비 중입니다');
    expect($('[data-act="go"]').textContent).toBe('기본 문항으로 시작');
    $('[data-act="go"]').click();
    expect(form().template.items).toEqual(templateOf(subject)!.items);
    expect(form().units!.picked).toEqual([{ id: u.id }]);
    const late: BankItem = { ...structuredClone(templateOf(subject)!.items[0]!), id: `${u.id}-1-q1`, unitId: u.id, codes: [] };
    expect(itemsFor(form().units!, picksOf(unitsOf(subject, '2015'), form().units!), { subject, revision: '2015', items: [late] })).toEqual([late]);
  });

  it('목록에 없는 과목은 단원 고르기 없이 바로 문항 고치기로 감', () => {
    show('subject');
    type('#sj-name', '논리');
    $('.sj-custom').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(state().screen).toBe('questions');
    expect(stepsFor('form').map((x) => x.id)).toEqual(['subject', 'questions', 'formMake']);
    expect(lockReason(work(), 'units', 'subj', state())).toContain('단원 자료가 없습니다');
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
    tick(`[data-unit="${A}"]`);
    next().click();
    $('#todo [data-nav="prev"]').click();
    expect(state().screen).toBe('units');
    expect($(`[data-unit="${A}"]`)).toHaveProperty('checked', true);
    $('#todo [data-nav="prev"]').click();
    expect(state().screen).toBe('subject');
    window.dispatchEvent(new PopStateEvent('popstate', { state: { screen: 'units' } }));
    expect(state().screen).toBe('units');
  });
});
