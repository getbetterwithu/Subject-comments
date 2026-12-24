// 화면 확인·검토 후속 수정: 이전 단계 버튼, 확정 뒤 안내, 전체 초안 숫자 기준, 잠긴 단계 이유 한 줄,
// 작업 모두 지우기 대상, 활동 이름 가림, 가짜 AI 문장, 지금 단계 완료 표시. 합성 자료만 씀.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import '../../src/app/screens/upload';
import '../../src/app/screens/cup';
import '../../src/app/screens/tone';
import '../../src/app/screens/expr';
import '../../src/app/screens/work';
import '../../src/app/screens/export';
import '../../src/app/screens/settings';
import '../../src/app/screens/subject';
import '../../src/app/screens/questions';
import '../../src/app/screens/formMake';
import '../../src/app/screens/pairs';
import '../../src/app/screens/toneCheck';
import { mountShell, show, setTab, NOTICE_MS } from '../../src/app/router';
import { clearAll, emptyState, replaceState, state, update, student } from '../../src/app/store';
import { setRealAi, setMock, type AiTasks, type DraftInput } from '../../src/app/ai';
import { mockAi, setMockDelay } from '../../src/app/mockAi';
import { runDraft, setActivities, toggleActivityCheck, setPolishRunner } from '../../src/app/workLogic';

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[];
const LONG = '철이 녹스는 산화 반응을 실험으로 관찰하고 학생가 인터뷰에서 원리를 정리함';

function survey(n = 2): NonNullable<ReturnType<typeof state>['works']['subj']['survey']> {
  const students = Array.from({ length: n }, (_, i) => ({ row: i, studentId: `1010${i + 1}`, name: `학생${'가나다라'[i]}`, answers: { 1: i === n - 1 && n > 2 ? '몰라' : LONG } }));
  return {
    fileName: 'sample.xlsx',
    table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '활동'], rows: students.map((s) => [s.studentId, s.name, s.answers[1]]) },
    detected: { columns: [], questions: [{ no: 1, col: 2, title: '활동', short: false }], students, missingIdentity: false },
    useQuestions: [1],
    title: '통합과학',
    common: true,
    firstSemester: '',
  } as never;
}

beforeEach(async () => {
  await clearAll();
  replaceState(emptyState());
  setMock(true);
  setMockDelay(0);
  document.body.innerHTML = '<div id="app"></div>';
  mountShell(document.getElementById('app')!);
  update((w) => void (w.survey = survey()));
});
afterEach(() => {
  setRealAi(null);
  setPolishRunner(null);
  setMock(false);
});

const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
};

describe('이전 단계 버튼(모든 화면 같은 이름·모양)', () => {
  it.each([
    ['cup', '이전 단계: 응답 올리기', 'upload'],
    ['pairs', '이전 단계: 역량 순서 정하기', 'cup'],
    ['work', '이전 단계: 표현 정하기', 'toneCheck'],
    ['export', '이전 단계: 작업 표', 'work'],
  ] as const)('%s 화면 머리 줄에 「%s」', async (screen, label, to) => {
    update((w) => void (w.cup = { candidates: [{ name: '가', core: '지식정보처리', example: '' }], play: null, order: [0] }));
    update(w=>{w.expr={students:[],play:{done:true},chosen:['선택함.'],requests:[]}});
    show(screen);
    await flush();
    // 단계 이동은 머리 줄(지금 할 일) 오른쪽에 있고, 화면 아래 고정 줄은 없음
    const b = $('.task-nav [data-nav="prev"]')!;
    expect(b.textContent).toBe(label);
    expect($('#screen .actionbar.actfoot')).toBeNull();
    b.click();
    expect(state().screen).toBe(to);
  });
});

describe('확정하면 다음 화면 위에 한 줄 안내', () => {
  it('역량 순서 확정 → 말투 화면 위에 「역량 순서를 확정했습니다. 다음은 문장 고르기입니다」', async () => {
    update((w) => void (w.cup = { candidates: [{ name: '가', core: '지식정보처리', example: '' }, { name: '나', core: '협력적 소통', example: '' }], play: null, order: null }));
    show('cup');
    await flush();
    $('[data-nav="next"]')!.click();
    expect(state().screen).toBe('pairs');
    expect($('.stage-note')?.textContent).toBe('역량 순서를 저장했습니다. 다음은 문장 고르기입니다');
  });
});

describe('단계 막대: 잠긴 단계 이유 한 줄, 지금 단계 완료 표시', () => {
  it('역량 순서가 없으면 문장 고르기·작업 표·내보내기가 잠기고 각 칸에 이유가 보임', async () => {
    show('upload');
    expect(($('#steps [data-go="pairs"]') as HTMLButtonElement).disabled).toBe(true);
    expect(($('#steps [data-go="work"]') as HTMLButtonElement).disabled).toBe(true);
    expect(($('#steps [data-go="export"]') as HTMLButtonElement).disabled).toBe(true);
    expect($('#steps [data-go="work"] .step-why')?.textContent).toBe('역량 순서를 정하면 열립니다');
    expect($('#steps [data-go="export"] .step-why')?.textContent).toBe('역량 순서를 정하면 열립니다');
  });
  it('지금 단계가 끝났으면 「하는 중 · 완료」를 함께 쓰지 않고 「완료」만(작업군48)', () => {
    show('upload');
    const cur = $('#steps .step.cur')!;
    expect(cur.classList.contains('cur-done')).toBe(true);
    expect(cur.querySelector('.step-state')?.textContent).toBe('완료');
  });
});

describe('작업 표 「전체 초안 만들기」 숫자 기준', () => {
  it('「초안 없는 n명」과 빠지는 이유 한 줄', () => {
    update((w) => {
      w.survey = survey(3);
      student(w, 0).draft = '이미 쓴 초안임.';
    });
    show('work');
    expect($('#batchBtn')?.textContent).toBe('전체 초안 만들기 (초안 없는 1명)');
    expect($('#batchWhy')?.textContent).toBe('제외: 이미 초안 있음 1명 · 답이 모자람 1명');
  });
});

describe('「작업 모두 지우기」는 설정 화면 한 곳', () => {
  it('설문 화면에는 없고, 설정 화면에서 대상(두 탭 학생 수)을 보이고 두 번 누르면 두 탭 모두 지움', async () => {
    update((_w, s) => void (s.works.club.survey = survey(1)));
    show('upload');
    expect($('[data-act="clearAll"]')).toBeNull();
    expect($('[data-act="clearWork"]')).toBeNull();
    show('settings');
    const b = $('[data-act="clearWork"]')!;
    expect(b.textContent).toBe('작업 모두 지우기');
    expect(b.closest('.line')?.textContent).toContain('세부능력 및 특기사항 2명 · 동아리활동 특기사항 1명');
    b.click();
    expect(state().works.subj.survey).not.toBeNull();
    $('[data-act="clearWork"]')!.click();
    // 저장소에서 먼저 지운 뒤에 작업을 비우므로 끝나기를 기다림
    for (let i = 0; i < 200 && state().works.subj.survey; i++) await flush();
    expect(state().works.subj.survey).toBeNull();
    expect(state().works.club.survey).toBeNull();
  });
});

describe('활동 이름도 가림을 거침', () => {
  it('가림을 켜면 활동 이름 속 학생 이름이 초안 요청에 나가지 않음', async () => {
    setMock(false);
    const w = state().works.subj;
    update((x) => void (x.mask = true));
    setActivities(w, ['학생가 인터뷰']);
    toggleActivityCheck(w, 0, '학생가 인터뷰');
    const seen: DraftInput[] = [];
    const stub: AiTasks = {
      keywords: async () => [],
      virtualStudents: async () => [],
      sentencePair: async () => ['a', 'b'],
      styleGuide: async () => '',
      columnRoles: async ({ detected }) => detected,
      draft: async (a) => (seen.push(a), { enough: true, comps: [], picked: [], draft: '산화 반응을 관찰함.' }),
      review: async () => [],
    };
    setRealAi(stub);
    await runDraft('subj', w, 0);
    expect(seen[0]!.classActivities).toHaveLength(1);
    expect(seen[0]!.classActivities![0]).not.toContain('학생가');
    expect(seen[0]!.classActivities![0]).toContain('인터뷰');
  });
});

describe('가짜 AI 표현 문장(데모)', () => {
  it('어절 중간을 자르지 않고, 역량이 다르면 다른 응답에서 문장을 만듦', async () => {
    setMockDelay(0);
    const student = { name: '예시', comps: ['자료 해석력', '탐구 설계'], answers: { 1: '자석 주위 철가루로 자기장 모양을 그려 보았다', 2: '코일 감은 수에 따라 전류가 달라지는 것을 표로 정리했다' } };
    const a = await mockAi.sentencePair({ student, comp: '자료 해석력', rejected: [], requests: [] } as never);
    const b = await mockAi.sentencePair({ student, comp: '탐구 설계', rejected: [], requests: [] } as never);
    for (const t of [...a, ...b]) expect(t).not.toMatch(/\s[가-힣]\s(정리함|설명함|파악함|밝힘|확인함|드러냄)/);
    expect(a[0]).not.toBe(b[0]);
  });
});

describe('2차: 작업 표의 「이전 단계」는 닫힌 단계를 건너뛰고 바로 앞 열린 단계로 감', () => {
  it('문장 고르기를 끝내기 전에는 말투 확인이 잠겨 있으므로 작업 표의 이전 단계가 문장 고르기로 감', async () => {
    update((w) => void (w.cup = { candidates: [{ name: '가', core: '지식정보처리', example: '' }], play: null, order: [0] }));
    show('work');
    const b = $('.task-nav [data-nav="prev"]') as HTMLButtonElement;
    expect(b.textContent).toBe('이전 단계: 문장 고르기');
    expect(b.disabled).toBe(false);
    b.click();
    expect(state().screen).toBe('pairs');
  });
  it('역량 순서가 있으면 문장 고르기 화면에 「이전 단계: 말투」', async () => {
    update((w) => void (w.cup = { candidates: [{ name: '가', core: '지식정보처리', example: '' }], play: null, order: [0] }));
    show('pairs');
    await flush();
    expect(state().screen).toBe('pairs');
    expect($('.task-nav [data-nav="prev"]')?.textContent).toBe('이전 단계: 역량 순서 정하기');
  });
  it('완료 표시와 잠금이 같은 기준: 후보와 맞지 않는 순서는 완료도 아니고 문장 고르기도 잠김', async () => {
 update(w=>{w.cup={candidates:[{id:1,name:'가',core:'',example:''}],play:null,order:[0]}});
 show('work');expect($('#steps [data-go="cup"]')!.classList.contains('done')).toBe(false);
 expect(($('#steps [data-go="pairs"]') as HTMLButtonElement).disabled).toBe(true);
 show('cup');await flush();expect(($('#steps [data-go="pairs"]') as HTMLButtonElement).disabled).toBe(true);$('[data-nav="next"]')!.click();expect(state().screen).toBe('pairs');
});
});
describe('2차: 안내 수명과 단계 이동', () => {
 const confirmCup=async()=>{
 update(w=>{w.cup={candidates:[{name:'가',core:'',example:''},{name:'나',core:'',example:''}],play:null,order:[0,1]}});
 show('cup');$('[data-nav="next"]')!.click();expect($('.stage-note')).not.toBeNull();
 };
 it('8초가 지나면 지워짐',async()=>{
 // setImmediate는 진짜로 둠(fake-indexeddb 저장이 멈추지 않게)
 vi.useFakeTimers({toFake:['setTimeout','clearTimeout','setInterval','clearInterval']});try{await confirmCup();vi.advanceTimersByTime(NOTICE_MS-1);expect($('.stage-note')).not.toBeNull();vi.advanceTimersByTime(1);expect($('.stage-note')).toBeNull()}finally{vi.useRealTimers()}
 });
  it('다른 단계로 옮기면 지워지고 돌아와도 다시 뜨지 않음', async () => {
    await confirmCup();
    show('work');
    expect($('.stage-note')).toBeNull();
    show('pairs');
    expect($('.stage-note')).toBeNull();
  });
  it('탭을 바꾸면 지워지고 다른 탭 화면에 뜨지 않음', async () => {
    await confirmCup();
    setTab('club');
    expect($('.stage-note')).toBeNull();
    setTab('subj');
    expect($('.stage-note')).toBeNull();
  });
});

describe('2차: 활동 이름 가림 켜고 끄기', () => {
  const run = async (mask: boolean, name: string) => {
    setMock(false);
    const w = state().works.subj;
    update((x) => void (x.mask = mask));
    setActivities(w, [name]);
    toggleActivityCheck(w, 0, name);
    const seen: DraftInput[] = [];
    setRealAi({
      keywords: async () => [],
      virtualStudents: async () => [],
      sentencePair: async () => ['a', 'b'],
      styleGuide: async () => '',
      columnRoles: async ({ detected }) => detected,
      draft: async (a) => (seen.push(a), { enough: true, comps: [], picked: [], draft: '산화 반응을 관찰함.' }),
      review: async () => [],
    });
    await runDraft('subj', w, 0);
    return seen[0]!.classActivities![0]!;
  };
  it('가림을 끄면 활동 이름이 원문 그대로', async () => {
    expect(await run(false, '10101 학생가 인터뷰')).toBe('10101 학생가 인터뷰');
  });
  it('가림을 켜면 학번·이름이 빠짐', async () => {
    const out = await run(true, '10101 학생가 인터뷰');
    expect(out).not.toContain('10101');
    expect(out).not.toContain('학생가');
    expect(out).toContain('인터뷰');
  });
});

describe('2차: 단계 막대를 누를 때 포커스 이동을 막아 첫 클릭이 사라지지 않음', () => {
  it('단계 단추의 mousedown은 기본 동작을 막고, 클릭하면 이동', () => {
    update((w) => void (w.cup = { candidates: [{ name: '가', core: '', example: '' }], play: null, order: [0] }));
    show('upload');
    const b = $('#steps [data-go="export"]')!;
    const ev = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    b.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    b.click();
    expect(state().screen).toBe('export');
  });
});
