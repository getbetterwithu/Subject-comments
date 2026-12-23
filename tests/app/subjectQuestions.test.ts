/** 과목 고르기·문항 고치기 화면. 새 화면은 라우터가 아직 모르므로 등록된 render를 직접 부름 */
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const reg = vi.hoisted(() => ({ screens: new Map<string, { render: (el: HTMLElement) => void }>(), why: undefined as string | undefined, shown: [] as string[] }));
vi.mock('../../src/app/router', async (orig) => ({
  ...(await orig<typeof import('../../src/app/router')>()),
  registerScreen: (s: { id: string; render: (el: HTMLElement) => void }) => void reg.screens.set(s.id, s),
  show: (id: string) => void reg.shown.push(id),
  setStepNext: (n: {why?:string})=>{reg.why=n.why}, refreshNav: (n:{why?:string})=>{reg.why=n.why},
}));

import '../../src/app/screens/subject';
import '../../src/app/screens/questions';
import { state, replaceState, emptyState, clearAll } from '../../src/app/store';
import { issuesOf } from '../../src/app/screens/questions.logic';
import { PAST_TEMPLATES, templateOf } from '../../src/forms/templates';
import type { SurveyTemplate } from '../../src/forms/types';

function open(id: 'subject' | 'questions'): HTMLElement {
  const root = document.createElement('div');
  document.body.innerHTML = '';
  document.body.appendChild(root);
  reg.screens.get(id)!.render(root);
  return root;
}
const q = <T extends HTMLElement>(r: HTMLElement, s: string) => r.querySelector(s) as T;

beforeEach(async () => {
  await clearAll();
  replaceState(emptyState());
  reg.shown.length = 0;
});

describe('과목 고르기', () => {
  it('14개 과목 카드를 보이고, 고르면 설문을 만들어 단원 고르기로 감', () => {
    const r = open('subject');
    expect(r.querySelectorAll('[data-pick]').length).toBe(14);
    q(r, '[data-pick="국어"]').click();
    const s = state();
    expect(s.forms?.length).toBe(1);
    expect(s.forms![0]!.template.subject).toBe('국어');
    expect(s.formId).toBe(s.forms![0]!.id);
    expect(reg.shown).toEqual(['units']);
  });

  it('고치던 설문이 있으면 먼저 묻고, 새로 시작해도 고치던 것은 남김', () => {
    const r = open('subject');
    q(r, '[data-pick="국어"]').click();
    state().forms![0]!.template.items[0]!.competency = '내가 고친 역량';
    const r2 = open('subject');
    q(r2, '[data-pick="영어"]').click();
    expect(state().forms!.length).toBe(1);
    expect(r2.querySelector('.sj-ask')).not.toBeNull();
    q(r2, '[data-act="ask-new"]').click();
    expect(state().forms!.length).toBe(2);
    expect(state().forms![0]!.template.subject).toBe('영어');
    expect(state().forms![1]!.template.items[0]!.competency).toBe('내가 고친 역량');
  });

  it('목록에 없는 과목은 이름이 있어야 시작되고, 학생 글자는 HTML로 해석되지 않음', () => {
    const r = open('subject');
    expect(q<HTMLButtonElement>(r, '#sj-custom-go').disabled).toBe(true);
    const name = q<HTMLInputElement>(r, '#sj-name');
    name.value = '<b>논리</b>';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    expect(q<HTMLButtonElement>(r, '#sj-custom-go').disabled).toBe(false);
    q(r, '.sj-custom').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(state().forms![0]!.template.subject).toBe('<b>논리</b>');
    expect(open('subject').querySelector('.sj-item b')).toBeNull();
  });
});

/** 고르기 질문이 있던 예전 설문(이미 만들어 둔 작업에 남아 있음) */
function withChoice(subject = '국어'): SurveyTemplate {
  const t = structuredClone(templateOf(subject)!);
  const past = PAST_TEMPLATES.find((x) => x.subject === subject)!;
  t.items.forEach((it, i) => void (it.choice = structuredClone(past.items[i]!.choice)));
  return t;
}

function withForm(subject = '국어', t: SurveyTemplate = templateOf(subject)!): HTMLElement {
  replaceState({ ...emptyState(), forms: [{ id: 'f1', template: structuredClone(t), createdAt: new Date().toISOString() }], formId: 'f1' });
  return open('questions');
}

describe('문항 고치기', () => {
  it('새 설문의 기본 문항에는 고르기 칸이 없고 「질문」 칸 하나만 있음', () => {
    const r = withForm();
    expect(r.querySelector('[data-f="0.pick"]')).toBeNull();
    expect(r.querySelector('[data-addo="0"]')).toBeNull();
    expect(q(r, '[data-f="0.write"]')).not.toBeNull();
    expect(state().forms![0]!.template.items.every((x) => !x.choice)).toBe(true);
  });

  it('글자를 쳐도 칸을 다시 그리지 않고, 곁의 모습이 바로 바뀜(고르기가 있던 예전 설문)', () => {
    const r = withForm('국어', withChoice());
    const ta = q<HTMLTextAreaElement>(r, '[data-f="0.pick"]');
    ta.value = '새 질문';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    expect(q(r, '[data-f="0.pick"]')).toBe(ta);
    expect(state().forms![0]!.template.items[0]!.choice!.question).toBe('새 질문');
    expect(q(r, '#qe-pv').textContent).toContain('새 질문');
  });

  it('학생에게 보일 모습에는 답의 예와 선생님 안내가 없음', () => {
    const r = withForm();
    const it0 = state().forms![0]!.template.items[0]!;
    const pv = q(r, '#qe-pv').textContent!;
    expect(pv).not.toContain(it0.example);
    expect(pv).not.toContain(it0.teacherHint);
    expect(r.textContent).toContain(it0.example);
  });

  it('위·아래 옮기기, 문항 더하기, 빼기(두 번 눌러야 함)', () => {
    const r = withForm();
    const ids = () => state().forms![0]!.template.items.map((x) => x.id);
    const [a, b] = ids();
    q(r, '[data-mv="0:1"]').click();
    expect(ids().slice(0, 2)).toEqual([b, a]);
    const n = ids().length;
    q(r, '[data-add]').click();
    expect(ids().length).toBe(n + 1);
    expect(new Set(ids()).size).toBe(n + 1);
    const rm = q(r, '[data-rm="0"]');
    rm.click();
    expect(ids().length).toBe(n + 1);
    rm.click();
    expect(ids().length).toBe(n);
  });

  it('보기를 더하면 「해당 없음」 앞에 들어가고, 빈 보기는 다음 단계를 막고 이유를 보임(예전 설문)', () => {
    const r = withForm('국어', withChoice());
    const before = state().forms![0]!.template.items[0]!.choice!.options.length;
    q(r, '[data-addo="0"]').click();
    const opts = state().forms![0]!.template.items[0]!.choice!.options;
    expect(opts.length).toBe(before + 1);
    expect(opts[opts.length - 1]).toBe('해당 없음');
    expect(opts[opts.length - 2]).toBe('');
    expect(reg.why).toBeTruthy();
    expect(reg.why).toContain('문항 1의 보기');
    expect(q(r, `[data-err="0.o${before - 1}"]`).textContent).toContain('빈 보기');
    const inp = q<HTMLInputElement>(r, `[data-f="0.o${before - 1}"]`);
    inp.value = '새로 넣은 보기';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    expect(reg.why).toBeUndefined();
  });

  it('같은 보기·보기 2개 미만·빈 질문을 잡아냄', () => {
    const t = withChoice();
    expect(issuesOf(t)).toEqual([]);
    t.items[0]!.choice!.options = ['가', ' 가 '];
    t.items[1]!.choice!.options = ['가'];
    t.items[2]!.write.question = '  ';
    const keys = issuesOf(t).map((x) => x.key);
    expect(keys).toEqual(expect.arrayContaining(['0.o1', '1.opts', '2.write']));
  });

  it('기본 문항으로 되돌리기는 두 번 눌러야 하고, 고친 것이 사라짐', () => {
    const r = withForm();
    const base = templateOf('국어')!;
    const ta = q<HTMLTextAreaElement>(r, '[data-f="0.write"]');
    ta.value = '바꾼 글';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    const btn = q(r, '[data-reset]');
    btn.click();
    expect(state().forms![0]!.template.items[0]!.write.question).toBe('바꾼 글');
    btn.click();
    expect(state().forms![0]!.template.items[0]!.write.question).toBe(base.items[0]!.write.question);
  });

  it('고칠 설문이 없으면 과목 고르기로 안내', () => {
    replaceState(emptyState());
    const r = open('questions');
    q(r, '[data-go="subject"]').click();
    expect(reg.shown).toEqual(['subject']);
  });
});

describe('문항의 공식 근거(접수40)', () => {
  it('선생님 카드에는 근거가 보이고, 학생이 보는 미리 보기에는 없음', () => {
    const r = withForm('과학');
    const base = templateOf('과학')!.items[0]!;
    const card = q(r, '.qe-card .qe-basis');
    expect(card.textContent).toContain('근거');
    expect(card.textContent).toContain(base.basis!);
    expect(q(r, '#qe-pv').textContent).not.toContain(base.basis!.slice(base.basis!.indexOf('‘') + 1, -1));
  });

  it('근거가 없는 문항(직접 더한 문항, 예전 설문)은 근거 줄이 없음', () => {
    const t = structuredClone(templateOf('과학')!);
    for (const it of t.items) delete it.basis;
    const r = withForm('과학', t);
    expect(r.querySelector('.qe-basis')).toBeNull();
  });
});
