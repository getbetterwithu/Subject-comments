// 화면 묶음(4-25~4-40): 머리 줄 단계 이동, 수업 활동 프리셋, 말투 분석 버튼 갱신, 작업 표 필터·지시 설명·학생 이동 위치,
// 검수 「이미 반영됨」·인용 못 찾음 표시, 응답 교정 표시. 합성 자료만 씀.
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as XLSX from 'xlsx';
import '../../src/app/screens/start';
import '../../src/app/screens/upload';
import '../../src/app/screens/cup';
import '../../src/app/screens/tone';
import '../../src/app/screens/expr';
import '../../src/app/screens/work';
import '../../src/app/screens/export';
import '../../src/app/screens/subject';
import '../../src/app/screens/questions';
import '../../src/app/screens/formMake';
import '../../src/app/screens/pairs';
import '../../src/app/screens/toneCheck';
import { mountShell, show as routeShow, refresh } from '../../src/app/router';
import { clearAll, emptyState, replaceState, state, update, student } from '../../src/app/store';
import { setRealAi, setMock, type AiTasks, type DraftInput } from '../../src/app/ai';
import { setMockDelay } from '../../src/app/mockAi';
import { takeFile, ACTIVITY_PRESETS } from '../../src/app/screens/upload';
import { runDraft, setPolishRunner, toggleActivityCheck, setActivityCommon, commonActivities } from '../../src/app/workLogic';
import { FILTERS } from '../../src/app/screens/work.logic';

function show(id: import('../../src/types').ScreenId){if(id==='tone'){update((_w,s)=>{s.screen=id});refresh()}else routeShow(id)}
const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[];
const flush = async () => {
  for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 0));
};
const LONG = '철이 녹스는 산화 반응을 실험으로 관찰하고 원리를 정리해 보고서로 내고 인터뷰와 발표를 함';

function survey() {
  return {
    fileName: 'a.xlsx',
    table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '활동'], rows: [['10101', '학생가', LONG], ['10102', '학생나', LONG]] },
    detected: {
      columns: [],
      questions: [{ no: 1, col: 2, title: '활동', short: false }],
      students: [{ row: 0, studentId: '10101', name: '학생가', answers: { 1: LONG } }, { row: 1, studentId: '10102', name: '학생나', answers: { 1: LONG } }],
      missingIdentity: false,
    },
    useQuestions: [1],
    title: '통합과학',
    common: false,
    firstSemester: '',
  };
}

function xlsxFile(name: string): File {
  const aoa = [['학번', '이름', '기억에 남는 활동은?'], ['10101', '학생가', LONG], ['10102', '학생나', '자석 주위에 철가루를 뿌려 자기장 모양을 관찰하고 자기력선의 방향을 정리해 보고서로 내고 발표함']];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '설문');
  return new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer], name);
}

beforeEach(async () => {
  await clearAll();
  replaceState(emptyState());
  setMock(true);
  setMockDelay(0);
  document.body.innerHTML = '<div id="app"></div>';
  mountShell(document.getElementById('app')!);
  update((w) => void (w.survey = survey() as never));
});
afterEach(() => {
  setRealAi(null);
  setPolishRunner(null);
  setMock(false);
});

describe('4-25 단계 이동은 머리 줄 오른쪽(아래 고정 줄 없음)', () => {
  it.each(['upload', 'cup', 'pairs', 'toneCheck', 'work', 'export'] as const)('%s 화면', async (id) => {
    update((w) => void (w.cup = { candidates: [{ name: '가', core: '지식정보처리', example: '' }], play: null, order: [0] }));
    update(w=>{w.expr={students:[],play:{done:true},chosen:['선택함.'],requests:[]}});
    show(id);
    await flush();
    const nav = $('#todo .task-nav');
    expect(nav).not.toBeNull();
    expect($('#screen .actionbar.actfoot')).toBeNull();
    const prev = nav!.querySelector('[data-nav="prev"]');
    const next = nav!.querySelector('[data-nav="next"]') as HTMLButtonElement | null;
    if (id === 'upload') expect(prev).toBeNull();
    else expect(prev?.textContent).toMatch(/^이전 단계: /);
    if (id === 'export') expect(next).toBeNull();
    else {
      expect(next?.textContent).toMatch(/^다음 단계: /);
      expect(next?.classList.contains('primary')).toBe(true);
    }
  });

  it('설문 화면: 꺼진 「다음 단계」 아래에 이유, 과목명을 치면 바로 켜지고 설명이 바뀜', () => {
    update((w) => void (w.survey!.title = ''));
    show('upload');
    const next = () => $('[data-nav="next"]') as HTMLButtonElement;
    expect(next().disabled).toBe(true);
    expect(next().nextElementSibling?.textContent).toBe('과목명을 입력해 주세요');
    const input = $('[data-act=title]') as HTMLInputElement;
    input.value = '통합과학';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(next().disabled).toBe(false);
    expect(next().nextElementSibling?.textContent).toBe('선택한 문항 1개에서 AI가 역량 후보를 찾습니다');
    next().click();
    expect(state().screen).toBe('cup');
  });

  it('역량 순서: 미완료 저장본은 보존하고 다음 단계에서 받은 순서를 저장', async () => {
    update((w) => void (w.cup = { candidates: [{ name: '가', core: '지식정보처리', example: '' }, { name: '나', core: '협력적 소통', example: '' }], play: null, order: null }));
    show('cup');
    await flush();
    const next = $('[data-nav="next"]') as HTMLButtonElement;
    expect(next.disabled).toBe(false);
    expect(state().works.subj.cup?.order).toBeNull();
    next.click();
    expect(state().works.subj.cup?.order).toEqual([0, 1]);
  });
});

describe('4-29 수업 활동 기본 프리셋', () => {
  it('새 설문을 올렸을 때 활동 목록이 비어 있으면 8개를 미리 채움', async () => {
    update((w) => {
      w.survey = null;
      delete w.activities;
    });
    await takeFile(xlsxFile('새.xlsx'), 'subj');
    expect(state().works.subj.activities).toEqual([...ACTIVITY_PRESETS]);
    expect(ACTIVITY_PRESETS).toHaveLength(8);
  });
  it('이미 활동 목록이 있는 작업은 같은 과목 응답을 다시 올려도 그대로 둠(작업군48: 과목이 바뀌면 비움)', async () => {
    await takeFile(xlsxFile('새.xlsx'), 'subj');
    update((w) => void (w.activities = ['모둠 실험']));
    await takeFile(xlsxFile('새.xlsx'), 'subj');
    expect(state().works.subj.activities).toEqual(['모둠 실험']);
  });
  it('프리셋 가운데 공통이 아닌 활동은 체크한 학생에게만, 공통 활동은 끈 학생을 빼고 모두에게 감', async () => {
    await takeFile(xlsxFile('새.xlsx'), 'subj');
    setMock(false);
    const w = state().works.subj;
    // 접수43: 새 설문은 기본 활동이 모두 공통으로 켜진 채 시작함. 인터뷰만 공통을 꺼서 학생별 체크 활동으로 둠
    expect(commonActivities(w)).toEqual([...ACTIVITY_PRESETS]);
    setActivityCommon(w, '인터뷰', false);
    const [r0, r1] = w.survey!.detected.students.map((x) => x.row);
    toggleActivityCheck(w, r0!, '인터뷰');
    toggleActivityCheck(w, r0!, '발표');
    const seen: DraftInput[] = [];
    setRealAi({
      keywords: async () => [],
      virtualStudents: async () => [],
      sentencePair: async () => ['a', 'b'],
      styleGuide: async () => '',
      columnRoles: async ({ detected }) => detected,
      draft: async (a) => (seen.push(a), { enough: true, comps: [], picked: [], draft: '산화 반응을 관찰함.' }),
      review: async () => [],
    } satisfies AiTasks);
    await runDraft('subj', w, r1!);
    await runDraft('subj', w, r0!);
    expect(seen).toHaveLength(2);
    // 7-9(다): 학생마다 순서만 돌려 보냄(어떤 활동이 가는지는 같음)
    expect([...seen[0]!.classActivities!].sort()).toEqual(['발표', '보고서 제출'].sort());
    expect([...seen[1]!.classActivities!].sort()).toEqual(['보고서 제출', '인터뷰'].sort());
  });
});

describe('4-32 말투 분석 버튼은 글을 넣으면 바로 켜짐', () => {
  it('빈 상태에서 글을 치면 켜지고 지우면 꺼짐', () => {
    show('tone');
    const btn = () => $('[data-act="analyze"]') as HTMLButtonElement;
    expect(btn().disabled).toBe(true);
    const ta = $('textarea[data-i="0"]') as HTMLTextAreaElement;
    ta.value = '실험 결과를 표로 정리하여 변인 사이의 관계를 설명함.';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    expect(btn().disabled).toBe(false);
    ta.value = ' ';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    expect(btn().disabled).toBe(true);
  });
});

describe('4-28·4-34 작업 표', () => {
  beforeEach(() => {
    update((w) => {
      student(w, 0).draft = '산화 반응을 관찰하고 원리를 정리함.';
      student(w, 0).status = '초안';
    });
    show('work');
  });
  it('필터 칩이 모두 그려지고 줄바꿈 가능한 칸에 있음, 제외 이유는 전체 초안 버튼 바로 아래 칸', () => {
    expect($$('#filters button')).toHaveLength(FILTERS.length);
    expect($('#batchBtn')!.parentElement!.classList.contains('batch-col')).toBe(true);
    expect($('#batchBtn')!.nextElementSibling?.id).toBe('batchWhy');
  });
  it('학생 이동 줄은 학생 상세 바로 위(아래 고정 줄 아님), 접수53부터 「확인 완료」 단추는 없음', () => {
    const bar = $('#actions')!;
    expect(bar.classList.contains('student-bar')).toBe(true);
    expect(bar.parentElement!.classList.contains('detail-col')).toBe(true);
    expect(bar.textContent).not.toContain('확인 완료');
    expect(bar.textContent).not.toContain('다음 단계');
  });
  it('다시 만들기 지시 칸은 라벨만 두고 설명 문장은 없음', () => {
    expect($('label[for="inst"]')?.textContent).toBe('다시 만들기 지시');
    expect($('.redo-help')).toBeNull();
  });
});

describe('4-37·4-40·4-38 검수 표시와 응답 교정', () => {
  it('반영된 지적은 「이미 반영됨」으로 흐리게, 인용을 못 찾으면 인용구를 따로 보임', () => {
    update((w) => {
      const st = student(w, 0);
      st.draft = '산화 반응을 관찰하고 원리를 정리함.';
      st.status = '초안';
      st.reviewedDraft = st.draft;
      st.review = [
        { stage: 3, quote: '깊이 탐구함', message: '부풀림', status: 'applied' },
        { stage: 3, quote: '표로 정리함', message: '응답에 없음', quoteFound: false },
      ];
    });
    show('work');
    const checks = $('#checks')!;
    expect(checks.textContent).toContain('이미 반영됨');
    expect(checks.querySelector('.rv-done')).not.toBeNull();
    expect(checks.querySelector('.rv-quote')?.textContent).toContain('「표로 정리함」');
  });
  it('필드가 없으면 예전처럼 보임(호환)', () => {
    update((w) => {
      const st = student(w, 0);
      st.draft = '산화 반응을 관찰함.';
      st.status = '초안';
      st.reviewedDraft = st.draft;
      st.review = [{ stage: 3, quote: '관찰함', message: '응답에 없음' }];
    });
    show('work');
    expect($('#checks s')?.textContent).toBe('관찰함');
    expect($('#checks .rv-done')).toBeNull();
  });
  it('응답 교정 기록이 있으면 학생 응답 위에 한 줄, 없으면 안 보임', () => {
    show('work');
    expect($('.typo-fix')).toBeNull();
    update((w) => void (student(w, 0).typoFixes = [{ from: '살림', to: '삼림', questionNo: 1 }]));
    show('work');
    expect($('.typo-fix')?.textContent).toBe('응답 교정: 살림→삼림(문항 1)');
  });
});
