// 화면 확인·검토 후속 수정: 이전 단계 버튼, 확정 뒤 안내, 전체 초안 숫자 기준, 잠긴 단계 까닭 한 줄,
// 작업 모두 지우기 대상, 활동 이름 가림, 가짜 AI 문장, 지금 단계 완료 표시. 합성 자료만 씀.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import '../../src/app/screens/upload';
import '../../src/app/screens/cup';
import '../../src/app/screens/tone';
import '../../src/app/screens/expr';
import '../../src/app/screens/work';
import '../../src/app/screens/export';
import '../../src/app/screens/settings';
import { mountShell, show, setTab, NOTICE_MS } from '../../src/app/router';
import { clearAll, emptyState, replaceState, state, update, student } from '../../src/app/store';
import { setRealAi, setMock, type AiTasks, type DraftInput } from '../../src/app/ai';
import { mockAi, setMockDelay } from '../../src/app/mockAi';
import { runDraft, setActivities, toggleActivityCheck, setPolishRunner } from '../../src/app/workLogic';

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[];
const LONG = '철이 녹스는 산화 반응을 실험으로 관찰하고 원리를 정리함';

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
    ['cup', '이전 단계: 설문 올리기', 'upload'],
    ['tone', '이전 단계: 역량 월드컵', 'cup'],
    ['work', '이전 단계: 표현 월드컵', 'expr'],
    ['export', '이전 단계: 작업 표', 'work'],
  ] as const)('%s 화면 머리 줄에 「%s」', async (screen, label, to) => {
    update((w) => void (w.cup = { candidates: [{ name: '가', core: '지식정보처리', example: '' }], play: null, order: [0] }));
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
  it('역량 순서 확정 → 말투 화면 위에 「역량 순서를 확정했습니다. 다음은 말투입니다」', async () => {
    update((w) => void (w.cup = { candidates: [{ name: '가', core: '지식정보처리', example: '' }, { name: '나', core: '협력적 소통', example: '' }], play: null, order: null }));
    show('cup');
    await flush();
    $('.pick')!.click();
    $('[data-act=save]')!.click();
    expect(state().screen).toBe('tone');
    expect($('.stage-note')?.textContent).toBe('역량 순서를 확정했습니다. 다음은 말투입니다');
  });
});

describe('단계 막대: 잠긴 단계 까닭 한 줄, 지금 단계 완료 표시', () => {
  it('역량 순서가 없으면 막대 아래에 표현 월드컵이 언제 열리는지 보임', () => {
    show('cup');
    expect($('.lock-note')?.textContent).toBe('표현 월드컵은 역량 월드컵 순서를 확정하면 열립니다');
  });
  it('지금 단계가 끝났으면 큰 원 안에 체크와 「완료」', () => {
    show('upload');
    const cur = $('#steps .step.cur')!;
    expect(cur.classList.contains('cur-done')).toBe(true);
    expect(cur.querySelector('.n svg')).not.toBeNull();
    expect(cur.textContent).toContain('완료');
  });
});

describe('작업 표 「전체 초안 만들기」 숫자 기준', () => {
  it('「초안 없는 n명」과 빠지는 까닭 한 줄', () => {
    update((w) => {
      w.survey = survey(3);
      student(w, 0).draft = '이미 쓴 초안임.';
    });
    show('work');
    expect($('#batchBtn')?.textContent).toBe('전체 초안 만들기 (초안 없는 1명)');
    expect($('#batchWhy')?.textContent).toBe('제외: 이미 초안 있음 1명 · 근거 부족 1명');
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
    expect(b.closest('.line')?.textContent).toContain('과목 세특 2명 · 동아리 특기사항 1명');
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

describe('2차: 잠긴 단계로 가는 버튼(이름은 그대로, 꺼지고 옆에 까닭)', () => {
  it('역량 순서가 없으면 작업 표의 「이전 단계: 표현 월드컵」은 꺼지고 까닭이 보임', () => {
    show('work');
    const b = $('.task-nav [data-nav="prev"]') as HTMLButtonElement;
    expect(b.textContent).toBe('이전 단계: 표현 월드컵');
    expect(b.disabled).toBe(true);
    expect(b.nextElementSibling?.textContent).toBe('역량 월드컵에서 순서를 먼저 확정해 주세요');
    b.click();
    expect(state().screen).toBe('work');
  });
  it('역량 순서가 없으면 말투의 「건너뛰기」·「다음 단계: 표현 월드컵」이 꺼지고 눌러도 움직이지 않음', () => {
    show('tone');
    const skip = $('[data-act="skip"]') as HTMLButtonElement;
    const go = $('.task-nav [data-nav="next"]') as HTMLButtonElement;
    expect(skip.disabled).toBe(true);
    expect(go.disabled).toBe(true);
    expect(go.textContent).toBe('다음 단계: 표현 월드컵');
    expect(go.nextElementSibling?.textContent).toBe('역량 월드컵에서 순서를 먼저 확정해 주세요');
    // 같은 까닭은 한 화면에 한 번만: 다음 단계 단추 아래에만 보이고 본문·막대 아래에는 없음
    expect($$('.nav-why, .lock-note').filter((x) => x.textContent?.includes('역량 월드컵'))).toHaveLength(1);
    expect($('.tone-paste-help')?.textContent).toContain('칸마다 예전 세특 하나로');
    skip.click();
    expect(state().screen).toBe('tone');
    expect(state().works.subj.tone.skipped).toBeUndefined();
  });
  it('역량 순서가 있으면 표현 월드컵 화면에 「이전 단계: 말투」', async () => {
    update((w) => void (w.cup = { candidates: [{ name: '가', core: '지식정보처리', example: '' }], play: null, order: [0] }));
    show('expr');
    await flush();
    expect(state().screen).toBe('expr');
    expect($('.task-nav [data-nav="prev"]')?.textContent).toBe('이전 단계: 말투');
  });
  it('완료 표시와 잠금이 같은 기준: 후보와 맞지 않는 순서는 완료도 아니고 표현 월드컵도 잠김', () => {
    // 후보에 번호가 있는데 대진 기록이 없으면 순서를 믿지 않음(validOrder)
    update((w) => void (w.cup = { candidates: [{ id: 1, name: '가', core: '지식정보처리', example: '' }], play: null, order: [0] }));
    show('tone');
    expect($('#steps [data-go="cup"]')!.classList.contains('done')).toBe(false);
    // 말투 화면은 다음 단계 단추가 잠김 까닭을 보이므로 막대 아래 줄은 생략(한 화면에 한 번만)
    expect($('.lock-note')).toBeNull();
    expect($('.task-nav [data-nav="next"]')?.nextElementSibling?.textContent).toBe('역량 월드컵에서 순서를 먼저 확정해 주세요');  });
});

describe('2차: 확정 뒤 안내는 8초 뒤·단계 이동·탭 전환 때 사라짐', () => {
  const confirmCup = async () => {
    update((w) => void (w.cup = { candidates: [{ name: '가', core: '지식정보처리', example: '' }, { name: '나', core: '협력적 소통', example: '' }], play: null, order: null }));
    show('cup');
    $('.pick')!.click();
    $('[data-act=save]')!.click();
    expect($('.stage-note')).not.toBeNull();
  };
  it('8초가 지나면 지워짐', async () => {
    vi.useFakeTimers();
    try {
      await confirmCup();
      vi.advanceTimersByTime(NOTICE_MS - 1);
      expect($('.stage-note')).not.toBeNull();
      vi.advanceTimersByTime(1);
      expect($('.stage-note')).toBeNull();
      show('tone');
      expect($('.stage-note')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
  it('다른 단계로 옮기면 지워지고 돌아와도 다시 뜨지 않음', async () => {
    await confirmCup();
    show('work');
    expect($('.stage-note')).toBeNull();
    show('tone');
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
    show('upload');
    const b = $('#steps [data-go="export"]')!;
    const ev = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    b.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    b.click();
    expect(state().screen).toBe('export');
  });
});
