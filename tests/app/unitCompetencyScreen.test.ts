// 접수44: 단원 고르기·문항 고치기 화면에 단원의 역량과 근거가 작은 글씨로 보이고, 초안 요청에 살펴볼 점이 실려 감(역량 순서는 그대로). 합성 자료만 씀
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../src/app/screens/subject';
import '../../src/app/screens/units';
import '../../src/app/screens/questions';
import { mountShell, show } from '../../src/app/router';
import { clearAll, emptyState, replaceState, state, update, work } from '../../src/app/store';
import { setMock, setRealAi, type AiTasks, type DraftInput } from '../../src/app/ai';
import { compOrder, runDraft } from '../../src/app/workLogic';
import { unitsOf } from '../../src/curriculum';
import { usualGrade } from '../../src/curriculum/grades';
import { UNIT_COMPETENCY } from '../../src/curriculum/unitCompetency';
import { unitItem, unitPickQuestion, unitReasonQuestion } from '../../src/ai/tasks/unitQuestions';
import type { Work } from '../../src/types';

vi.mock('../../src/curriculum/activities', async (load) => ({ ...(await load<object>()), loadActivityBank: async () => null }));

const $ = (s: string) => document.querySelector(s) as HTMLElement;
const $$ = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[];

beforeEach(async () => {
  localStorage.clear();
  await clearAll();
  replaceState(emptyState());
  setMock(false);
  document.body.innerHTML = '<div id="app"></div>';
  mountShell($('#app'));
});
afterEach(() => setRealAi(null));

describe('단원 고르기 화면', () => {
  it('짝 있는 단원은 이름 아래에 역량, 펼치면 근거가 작은 글씨로 보이고, 짝 없는 단원에는 직접 적으라는 안내가 보임', async () => {
    show('subject');
    $('[data-pick="과학"]').click();
    $('[data-grade="1"]').click();
    await new Promise((r) => setTimeout(r, 20));
    const shown = unitsOf('과학', '2022')!.units.filter((u) => (usualGrade(u.id) ?? 1) === 1);
    const paired = shown.find((u) => UNIT_COMPETENCY[u.id]!.items.length === 2)!;
    const top = $(`[data-unit="${paired.id}"]`);
    const comp = top.querySelector('.un-comp')!;
    expect(comp.textContent).toBe(`역량: ${UNIT_COMPETENCY[paired.id]!.names.join(' · ')}`);
    expect(comp.classList.contains('un-meta')).toBe(true);
    // 단원 줄의 자리(이름·영역)는 그대로
    expect(top.querySelector('.un-name')!.textContent).toBe(paired.name);
    top.click();
    const basis = $(`[data-unit="${paired.id}"]`).closest('li')!.querySelector('.un-basis')!;
    expect(basis.textContent).toMatch(/^근거: ‘.+’ · ‘.+’$/);
    const lone = shown.find((u) => !UNIT_COMPETENCY[u.id]!.items.length);
    if (lone) expect($(`[data-unit="${lone.id}"]`).querySelector('.un-comp')!.textContent).toBe('역량을 직접 적어 주세요');
    expect($$('.un-comp').length).toBeGreaterThan(0);
  });

  it('문항 고치기 화면에서 짝 없는 단원 문항은 역량이 비어 있고 직접 적으라는 안내가 보임(오류로 막지 않음)', () => {
    const u = unitsOf('과학', '2022')!.units.find((x) => x.id === '2022-과학-05-1')!;
    update((_w, s) => {
      s.forms = [{ id: 'f2', createdAt: '', template: { subject: '과학', title: '과학 돌아보기', intro: '', items: [unitItem(u, '과학', '', ['힘 화살표 그리기'])] } }];
      s.formId = 'f2';
    });
    show('questions');
    expect((document.querySelector('[id="qe-0.comp"]') as HTMLInputElement).value).toBe('');
    expect(document.body.textContent).toContain('역량을 직접 적어 주세요');
    expect(document.body.textContent).not.toContain('단원 역량');
  });

  it('문항 고치기 화면의 단원 문항에도 단원 역량과 근거가 보임', () => {
    const u = unitsOf('과학', '2022')!.units.find((x) => x.id === '2022-과학-12-1')!;
    update((_w, s) => {
      s.forms = [{ id: 'f1', createdAt: '', template: { subject: '과학', title: '과학 돌아보기', intro: '', items: [unitItem(u, '과학', '적절한 변인을 포함하여 탐구 설계하기', ['광합성 실험'])] } }];
      s.formId = 'f1';
    });
    show('questions');
    expect(document.body.textContent).toContain('단원 역량');
    // 작업군48: 역량 이름과 같은 근거 구절은 되풀이하지 않고 한 번만 보임
    expect(document.body.textContent).toContain('적절한 변인을 포함하여 탐구 설계하기');
    expect(document.body.textContent).not.toContain('적절한 변인을 포함하여 탐구 설계하기(‘');
  });
});

describe('초안 요청에 실리는 살펴볼 점', () => {
  const u = unitsOf('과학', '2022')!.units.find((x) => x.id === '2022-과학-12-1')!;
  const survey = (): NonNullable<Work['survey']> => {
    const students = [{ row: 0, studentId: '90101', name: '가상학생', answers: { 1: '광합성 실험', 2: '빛의 세기만 바꾸고 물의 양과 온도는 똑같이 두었다' } }];
    return {
      fileName: 's.xlsx',
      table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', 'q1', 'q2'], rows: students.map((s) => [s.studentId, s.name, s.answers[1], s.answers[2]]) },
      detected: { columns: [], questions: [{ no: 1, col: 2, title: unitPickQuestion(u.name), short: true, choice: true }, { no: 2, col: 3, title: unitReasonQuestion(u.name), short: false }], students, missingIdentity: false },
      useQuestions: [1, 2], title: '과학', common: false, firstSemester: '',
    } as never;
  };
  const stub = (seen: DraftInput[]): void => {
    setRealAi({
      keywords: async () => [],
      virtualStudents: async () => [],
      sentencePair: async () => ['a', 'b'],
      styleGuide: async () => '',
      columnRoles: async ({ detected }) => detected,
      draft: async (a) => (seen.push(a), { enough: true, comps: [], picked: [], draft: '빛의 세기만 바꾸어 광합성을 살핌.' }),
      review: async () => [],
    } satisfies AiTasks);
  };

  it('설문 문항이 온 단원의 역량·살펴볼 점이 실리고, 역량 순서는 선생님이 정한 그대로', async () => {
    update((w, s) => {
      w.survey = survey();
      w.mask = true;
      w.cup = { candidates: [{ name: '자료 해석', core: '', example: '' }, { name: '조건 통제', core: '', example: '' }], play: null, order: [1, 0] };
      s.forms = [{ id: 'f1', createdAt: '', template: { subject: '과학', title: '', intro: '', items: [unitItem(u, '과학', 'x', ['광합성 실험'])] } }];
      s.formId = 'f1';
    });
    const seen: DraftInput[] = [];
    stub(seen);
    const before = compOrder(work());
    await runDraft('subj', work(), 0);
    const d = seen[0]!;
    expect(d.order).toEqual(['조건 통제', '자료 해석']);
    expect(d.order).toEqual(before);
    expect(d.unitHints).toEqual([{ questionNos: [1, 2], unit: u.name, competencies: expect.arrayContaining([{ name: '적절한 변인을 포함하여 탐구 설계하기', lookFor: '비교할 때 조건을 같게 맞췄는가' }]) }]);
    // 학생 이름은 단서에 없음
    expect(JSON.stringify(d.unitHints)).not.toContain('가상학생');
    expect(state().works.subj.cup!.order).toEqual([1, 0]);
  });

  it('맞는 설문이나 기본 문항이 없는 문항에는 단서가 없음', async () => {
    update((w) => {
      w.survey = { ...survey(), detected: { ...survey().detected, questions: [{ no: 1, col: 2, title: '오늘 한 활동', short: false }, { no: 2, col: 3, title: '느낀 점', short: false }] } } as never;
      w.cup = { candidates: [{ name: '자료 해석', core: '', example: '' }], play: null, order: [0] };
    });
    const seen: DraftInput[] = [];
    stub(seen);
    await runDraft('subj', work(), 0);
    expect(seen[0]!.unitHints).toEqual([]);
  });

  it('짝 없는 단원 문항은 역량이 비어 있어도 초안 단계에서 오류가 나지 않음(과목 첫 역량을 붙이지 않음)', async () => {
    const u05 = unitsOf('과학', '2022')!.units.find((x) => x.id === '2022-과학-05-1')!;
    const students = [{ row: 0, studentId: '90101', name: '가상학생', answers: { 1: '힘 화살표 그리기', 2: '힘의 방향과 크기를 화살표로 나타내 보았다' } }];
    const s = {
      fileName: 's.xlsx',
      table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', 'q1', 'q2'], rows: students.map((x) => [x.studentId, x.name, x.answers[1], x.answers[2]]) },
      detected: { columns: [], questions: [{ no: 1, col: 2, title: unitPickQuestion(u05.name), short: true, choice: true }, { no: 2, col: 3, title: unitReasonQuestion(u05.name), short: false }], students, missingIdentity: false },
      useQuestions: [1, 2], title: '과학', common: false, firstSemester: '',
    } as never;
    update((w, st) => {
      w.survey = s;
      w.mask = true;
      w.cup = { candidates: [{ name: '자료 해석', core: '', example: '' }], play: null, order: [0] };
      st.forms = [{ id: 'f1', createdAt: '', template: { subject: '과학', title: '', intro: '', items: [unitItem(u05, '과학', '', ['힘 화살표 그리기'])] } }];
      st.formId = 'f1';
    });
    const seen: DraftInput[] = [];
    stub(seen);
    await runDraft('subj', work(), 0);
    expect(seen[0]!.unitHints).toEqual([]);
    expect(work().students['0']!.draft).toContain('광합성');
    expect(work().students['0']!.error ?? '').toBe('');
  });
});
