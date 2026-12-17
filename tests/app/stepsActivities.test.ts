// 단계 완료 판정·잠금 까닭·지금 할 일, 수업 활동 데이터(목록·학생별 체크·저장·초안 전달). 합성 자료만 씀.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

class MemoryStorage {
  private m = new Map<string, string>();
  get length(): number { return this.m.size; }
  key(i: number): string | null { return [...this.m.keys()][i] ?? null; }
  getItem(k: string): string | null { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string): void { this.m.set(k, String(v)); }
  removeItem(k: string): void { this.m.delete(k); }
  clear(): void { this.m.clear(); }
}
vi.stubGlobal('localStorage', new MemoryStorage());
vi.stubGlobal('sessionStorage', new MemoryStorage());

import { stepState, lockReason, todoLine } from '../../src/app/steps.logic';
import { emptyState, emptyWork, exportJson, importJson, replaceState, state, student } from '../../src/app/store';
import { setActivities, toggleActivityCheck, checkedActivities, runDraft, setPolishRunner } from '../../src/app/workLogic';
import { setRealAi, setMock, type AiTasks, type DraftInput } from '../../src/app/ai';
import { resetSettingsCache } from '../../src/app/settings';
import { clearKeys } from '../../src/app/keyStore';
import type { Work } from '../../src/types';

const ANSWER = '철이 녹스는 산화 반응을 실험으로 관찰하고 원리를 정리함';

function withSurvey(w: Work = emptyWork()): Work {
  w.survey = {
    fileName: 'sample.xlsx',
    table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '활동'], rows: [['10101', '학생가', ANSWER]] },
    detected: {
      columns: [],
      questions: [{ no: 1, col: 2, title: '활동', short: false }],
      students: [{ row: 0, studentId: '10101', name: '학생가', answers: { 1: ANSWER } }],
      missingIdentity: false,
    },
    useQuestions: [1],
    title: '통합과학',
    common: true,
    firstSemester: '',
  };
  return w;
}

describe('단계 완료 판정(실제로 끝낸 것만)', () => {
  it('설문만 올리면 설문 올리기만 완료, 나머지는 아직', () => {
    const w = withSurvey();
    expect(stepState(w, 'upload')).toBe('done');
    expect(['cup', 'tone', 'expr', 'work'].map((id) => stepState(w, id as never))).toEqual(['todo', 'todo', 'todo', 'todo']);
  });
  it('과목명이 비었거나 사용할 문항이 없으면 설문 올리기는 아직', () => {
    const w = withSurvey();
    w.survey!.title = ' ';
    expect(stepState(w, 'upload')).toBe('todo');
  });
  it('역량 순서 확정 → 완료, 말투 건너뛰기 → 건너뜀, 표현을 다 고르면 완료', () => {
    const w = withSurvey();
    w.cup = { candidates: [{ name: '가', core: '지식정보처리', example: '' }], play: null, order: [0] };
    w.tone.skipped = true;
    w.expr = { students: [], play: { done: true }, chosen: ['고른 문장임.'], requests: [] };
    expect(stepState(w, 'cup')).toBe('done');
    expect(stepState(w, 'tone')).toBe('skip');
    expect(stepState(w, 'expr')).toBe('done');
  });
  it('작업 표: 모든 학생이 확인 완료(또는 근거 부족)여야 완료', () => {
    const w = withSurvey();
    expect(stepState(w, 'work')).toBe('todo');
    student(w, 0).seen = true;
    expect(stepState(w, 'work')).toBe('done');
  });
});

describe('잠금 까닭과 지금 할 일', () => {
  it('설문 전에는 까닭이 「설문을 먼저」, 표현 월드컵은 역량 순서가 있어야 열림', () => {
    const w = emptyWork();
    expect(lockReason(w, 'cup')).toBe('설문을 먼저 올려 주세요');
    withSurvey(w);
    expect(lockReason(w, 'cup')).toBeNull();
    expect(lockReason(w, 'expr')).toBe('역량 월드컵에서 순서를 먼저 확정해 주세요');
    w.cup = { candidates: [{ name: '가', core: '지식정보처리', example: '' }], play: null, order: [0] };
    expect(lockReason(w, 'expr')).toBeNull();
  });
  it('화면마다 지금 할 일 한 줄', () => {
    const w = withSurvey();
    expect(todoLine(w, 'upload')).toBe('사용할 문항을 선택하고 수업 활동을 입력해 주세요');
    expect(todoLine(w, 'tone')).toBe('예전 세특을 붙여 넣으면 같은 말투로 초안을 씁니다');
    expect(todoLine(w, 'work')).toBe('전체 초안을 만든 뒤 학생별로 읽고 확인 완료를 눌러 주세요');
    expect(todoLine(emptyWork(), 'upload')).toBe('설문 파일을 올려 주세요');
  });
});

describe('수업 활동 데이터', () => {
  beforeEach(() => {
    replaceState(emptyState());
  });

  it('목록은 빈 것·겹치는 것을 빼고, 목록에서 지운 활동은 학생 체크에서도 빠짐', () => {
    const w = state().works.subj;
    withSurvey(w);
    setActivities(w, [' 모둠 발표 ', '', '탐구 보고서', '모둠 발표']);
    expect(w.activities).toEqual(['모둠 발표', '탐구 보고서']);
    toggleActivityCheck(w, 0, '모둠 발표');
    toggleActivityCheck(w, 0, '탐구 보고서');
    toggleActivityCheck(w, 0, '없는 활동');
    expect(checkedActivities(w, 0)).toEqual(['모둠 발표', '탐구 보고서']);
    setActivities(w, ['탐구 보고서']);
    expect(checkedActivities(w, 0)).toEqual(['탐구 보고서']);
    toggleActivityCheck(w, 0, '탐구 보고서');
    expect(student(w, 0).activityChecks).toBeUndefined();
  });

  it('작업 파일 내보내기·올리기 뒤에도 남고, 예전 파일(필드 없음)도 열림', () => {
    const w = state().works.subj;
    withSurvey(w);
    setActivities(w, ['구술 평가']);
    toggleActivityCheck(w, 0, '구술 평가');
    const text = exportJson();
    replaceState(emptyState());
    importJson(text);
    expect(state().works.subj.activities).toEqual(['구술 평가']);
    expect(state().works.subj.students['0']!.activityChecks).toEqual(['구술 평가']);
    const old = JSON.parse(text);
    delete old.works.subj.activities;
    delete old.works.subj.students['0'].activityChecks;
    importJson(JSON.stringify(old));
    expect(state().works.subj.activities).toBeUndefined();
    expect(state().works.subj.students['0']!.activityChecks).toBeUndefined();
  });
});

describe('초안 요청에 체크된 활동 전달', () => {
  beforeEach(() => {
    clearKeys();
    localStorage.clear();
    sessionStorage.clear();
    resetSettingsCache();
    setMock(false);
    replaceState(emptyState());
  });
  afterEach(() => {
    setRealAi(null);
    setPolishRunner(null);
  });

  it('학생별로 체크한 활동만 classActivities로 감(체크 없으면 빈 목록)', async () => {
    const w = state().works.subj;
    withSurvey(w);
    setActivities(w, ['모둠 발표', '탐구 보고서']);
    toggleActivityCheck(w, 0, '탐구 보고서');
    const seen: DraftInput[] = [];
    const stub: AiTasks = {
      keywords: async () => [],
      virtualStudents: async () => [],
      sentencePair: async () => ['a', 'b'],
      styleGuide: async () => '',
      columnRoles: async ({ detected }) => detected,
      draft: async (a) => (seen.push(a), { enough: true, comps: [], picked: [], draft: '철이 산소와 결합하는 산화 반응을 관찰함.' }),
      review: async () => [],
    };
    setRealAi(stub);
    await runDraft('subj', w, 0);
    expect(seen[0]!.classActivities).toEqual(['탐구 보고서']);
    toggleActivityCheck(w, 0, '탐구 보고서');
    await runDraft('subj', w, 0);
    expect(seen[seen.length - 1]!.classActivities).toEqual([]);
  });
});
