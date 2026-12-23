// 접수42·43 남은 위험 1: 학생 답에 활동 이야기가 없고 발표·보고서 제출만 켜졌으면, 한 번에 쓰기 초안은 활동 없이도 통과하고 다시 쓰기 순환에 들어가지 않음. 합성 문장과 가짜 AI만 씀.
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

import { emptyWork, student } from '../../src/app/store';
import { setRealAi, setMock, type AiTasks } from '../../src/app/ai';
import { runDraft, setPolishRunner, reviewSummary, meansPlanOf, optionalActivities, type PolishRunner } from '../../src/app/workLogic';
import { resetSettingsCache } from '../../src/app/settings';
import { meansProblems, optionalOpenActivities, planMeans, renderMeansPlan, requiredActivities } from '../../src/rules/activityUse';
import { draftTask, type DraftInput, type DraftOutput } from '../../src/ai';
import type { Work } from '../../src/types';

/** 활동 이야기가 없는 답(발표·보고서라는 말이 없음) */
const PLAIN = '철이 녹스는 산화 반응을 실험으로 관찰하고 전자 이동 원리를 표로 정리함';
/** 보고서 이야기가 있는 답 */
const REPORT = '철이 녹스는 산화 반응을 실험으로 관찰하고 원리를 정리해 보고서로 냄';
const NO_ACT = '철이 산소와 결합해 녹스는 산화 반응을 관찰하고 전자 이동 원리를 표로 정리함.';
const OPEN = ['발표', '보고서 제출'];
const answered = (a: string) => [{ no: 1, title: '탐구 내용', answer: a }];

function makeWork(answer: string, activities: string[] = OPEN): Work {
  const w = emptyWork();
  w.survey = {
    fileName: 'sample.xlsx',
    table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '탐구 내용'], rows: [['10101', '학생가', answer]] },
    detected: {
      columns: [],
      questions: [{ no: 1, col: 2, title: '탐구 내용', short: false }],
      students: [{ row: 0, studentId: '10101', name: '학생가', answers: { 1: answer } }],
      missingIdentity: false,
    },
    useQuestions: [1],
    title: '통합과학',
    common: true,
    firstSemester: '',
  };
  w.activities = activities;
  w.commonActivities = activities;
  return w;
}

describe('남은 위험 1 규칙: 근거 없는 발표·보고서 제출은 「쓸 수 있음」', () => {
  it('답에 이야기가 없으면 optional, 있으면 꼭 쓸 것', () => {
    expect(optionalOpenActivities(OPEN, answered(PLAIN))).toEqual(OPEN);
    expect(optionalOpenActivities(OPEN, answered(REPORT))).toEqual(['발표']);
    expect(requiredActivities(OPEN, ['발표'])).toEqual(['보고서 제출']);
    expect(requiredActivities(OPEN)).toEqual(OPEN);
  });

  it('수단 계획: 1순위가 모두 optional이면 「쓰지 않아도 됨」, 넣을 때 하나만·한 편에 한 번', () => {
    const p = planMeans(OPEN, 0, false, OPEN);
    expect(p.optional).toEqual(OPEN);
    const r = renderMeansPlan(p);
    expect(r).toContain('- 1순위(쓰지 않아도 됨): 보고서 제출, 발표');
    expect(r).toContain('한 편에 한 번');
    expect(r).toContain('쓸 때도 하나만');
    expect(r).not.toContain('1순위(정확히 하나)');
    // 하나라도 근거가 있으면 예전처럼 「정확히 하나」
    const q = planMeans(OPEN, 0, false, ['발표']);
    expect(renderMeansPlan(q)).toContain('1순위(정확히 하나)');
    expect(planMeans(OPEN, 0, false).optional).toBeUndefined();
  });

  it('누락 경고는 모두 optional일 때만 빠지고, 두 개를 함께 쓰면 여전히 막음', () => {
    expect(meansProblems(NO_ACT, OPEN, false, OPEN).warn).not.toContain('1순위 수단(보고서 제출·발표) 누락');
    expect(meansProblems(NO_ACT, OPEN, false, ['발표']).warn).toContain('1순위 수단(보고서 제출·발표) 누락');
    const both = '산화 반응 원리를 보고서로 정리해 제출하고 반 친구들 앞에서 발표함.';
    expect(meansProblems(both, OPEN, false, OPEN).block.join()).toContain('1순위 수단 중복');
  });
});

describe('남은 위험 1 한 번에 쓰기 초안 검사', () => {
  const plan = planMeans(OPEN, 0, false, OPEN);
  const input: DraftInput = {
    mode: 'subject', subjectName: '통합과학', questions: [{ no: 1, text: '탐구 내용' }],
    student: { label: '학생 A', answers: [{ no: 1, text: PLAIN }] }, competencyOrder: ['탐구력'],
    styleGuide: '', targetBytes: 750, maxBytes: 900, classActivities: OPEN, meansPlan: plan,
  };
  const out: DraftOutput = {
    status: 'ok', evidencedCompetencies: [{ name: '탐구력', reason: '실험으로 관찰함', questionNos: [1] }], selected: ['탐구력'],
    sentences: [{ text: NO_ACT, questionNos: [1], evidence: '철이 녹스는 산화 반응을 실험으로 관찰' }], insufficientReason: '', compliance: [],
  };

  it('활동 없는 초안을 다시 쓰게 하지 않고, 지시문도 「없으면 쓰지 않는다」로 바뀜', () => {
    const r = draftTask.softCheck!(out, input);
    expect(r.fix.join()).not.toContain('참여한 활동');
    expect(r.fix.join()).not.toContain('1순위');
    const sys = draftTask.build(input).system;
    expect(sys).toContain('없으면 쓰지 않는다');
    expect(sys).toContain('활동을 넣으려고 내용을 지어내지 않는다');
    expect(sys).not.toContain('체크된 활동이 하나도 들어가지 않은 초안은 받지 않는다');
  });

  it('optional이 없으면(근거 있는 학생·예전 저장본) 예전처럼 다시 쓰게 함', () => {
    const old = { ...input, meansPlan: planMeans(OPEN, 0, false) };
    expect(draftTask.softCheck!(out, old).fix.join()).toContain('참여한 활동');
    expect(draftTask.build(old).system).toContain('체크된 활동이 하나도 들어가지 않은 초안은 받지 않는다');
  });
});

describe('남은 위험 1 runDraft: 다시 쓰기 순환에 들어가지 않음', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    resetSettingsCache();
    setMock(false);
    setPolishRunner(null);
  });
  afterEach(() => {
    setPolishRunner(null);
    setRealAi(null);
  });

  const stub = (draft: string, seen: unknown[]): AiTasks => ({
    keywords: async () => [],
    virtualStudents: async () => [],
    sentencePair: async () => ['a', 'b'],
    styleGuide: async () => '',
    columnRoles: async ({ detected }) => detected,
    draft: async (x) => { seen.push(x); return { enough: true, comps: [], picked: [], draft }; },
    review: async () => [],
  });

  it('활동 이야기 없는 학생 + 발표·보고서만 켜짐 → 교정을 부르지 않고 활동 누락 항목도 없음', async () => {
    const w = makeWork(PLAIN);
    expect(optionalActivities(w, 0)).toEqual(OPEN);
    expect(meansPlanOf(w, 0).optional).toEqual(OPEN);
    const seen: unknown[] = [];
    setRealAi(stub(NO_ACT, seen));
    const polish = vi.fn<PolishRunner>();
    setPolishRunner(polish);
    await runDraft('subj', w, 0);
    expect(seen).toHaveLength(1);
    expect(polish).not.toHaveBeenCalled();
    expect(student(w, 0).draft).toBe(NO_ACT);
    const s = reviewSummary('subj', w, 0, false);
    expect(s.items.map((x) => x.reason).join('\n')).not.toMatch(/활동|1순위/);
  });

  it('보고서 이야기가 있는 학생은 예전처럼 「활동 반영」을 교정에 넘김', async () => {
    const w = makeWork(REPORT);
    expect(optionalActivities(w, 0)).toEqual(['발표']);
    setRealAi(stub(NO_ACT, []));
    const polish = vi.fn<PolishRunner>(async ({ draft }) => ({ polished: draft, changes: [], factSuspects: [], unresolved: [] }));
    setPolishRunner(polish);
    await runDraft('subj', w, 0);
    expect(polish).toHaveBeenCalled();
    expect(polish.mock.calls[0]![0].codeIssues.some((c) => c.startsWith('활동 반영'))).toBe(true);
  });
});
