// 접수 7-5(체크된 활동 반영)·7-6(검수 → 자동 수정 → 재검수 순환, 못 고친 것만 선생님 확인). 합성 문장과 가짜 AI만 씀.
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
import {
  runDraft, setPolishRunner, polishMetaOf, reviewSummary, MAX_FIX_ROUNDS, type PolishRunner,
} from '../../src/app/workLogic';
import { resetSettingsCache } from '../../src/app/settings';
import { syncHistoryAfterRun } from '../../src/app/screens/work.logic';
import { reviewSummary as fullSummary } from '../../src/app/workLogic';

/** 4회차: 합성 초안은 짧아 늘 「분량 부족」이 붙으므로(응답도 짧아 다시 쓰지는 않음) 이 파일의 비교에서는 분량 항목을 뺌 */
function reviewSummaryNoSize(...a: Parameters<typeof fullSummary>) {
  const { shortNote: _sn, ...rest } = fullSummary(...a);
  const items = rest.items.filter((x) => !x.reason.startsWith('분량'));
  return { ...rest, items, state: rest.state === 'check' && !items.length ? ('pass' as const) : rest.state };
}
import { activityUsed, activityMissingReason, usedActivities } from '../../src/rules/activityUse';
import { checkQuality } from '../../src/rules/qualityRules';
import { draftTask, reviewTask, type DraftInput, type DraftOutput } from '../../src/ai';
import { polishTask } from '../../src/ai/tasks/polish';
import type { ReviewIssue, Work } from '../../src/types';

const ANSWER = '철이 녹스는 산화 반응을 실험으로 관찰하고 원리를 정리해 보고서로 냄';

function makeWork(activities: string[] = [], common: string[] = []): Work {
  const w = emptyWork();
  w.survey = {
    fileName: 'sample.xlsx',
    table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '탐구 내용'], rows: [['10101', '학생가', ANSWER]] },
    detected: {
      columns: [],
      questions: [{ no: 1, col: 2, title: '탐구 내용', short: false }],
      students: [{ row: 0, studentId: '10101', name: '학생가', answers: { 1: ANSWER } }],
      missingIdentity: false,
    },
    useQuestions: [1],
    title: '통합과학',
    common: true,
    firstSemester: '',
  };
  if (activities.length) {
    w.activities = activities;
    w.commonActivities = common;
  }
  return w;
}

function stubAi(draft: string, review: (d: string) => ReviewIssue[]): AiTasks {
  return {
    keywords: async () => [],
    virtualStudents: async () => [],
    sentencePair: async () => ['a', 'b'],
    styleGuide: async () => '',
    columnRoles: async ({ detected }) => detected,
    draft: async () => ({ enough: true, comps: [], picked: [], draft }),
    review: async ({ draft: d }) => review(d),
  };
}

const NO_ACT = '철이 산소와 결합해 녹스는 산화 반응을 관찰하고 전자 이동 원리를 표로 정리함.';
const WITH_ACT = '철이 산소와 결합해 녹스는 산화 반응을 관찰하고 전자 이동 원리를 보고서로 정리해 제출함.';

describe('7-5 체크된 활동이 문장에 쓰였는지', () => {
  it('띄어쓰기·조사 차이를 봐주고 활동의 앞 낱말(「~하기」면 동사 줄기도)로 판단함', () => {
    expect(activityUsed('원리를 보고서로 정리해 제출함.', '보고서 제출')).toBe(true);
    expect(activityUsed('원리를 친구들에게 설명함.', '친구에게 설명하기')).toBe(true);
    expect(activityUsed('관련 문제를 만들어 풀이함.', '문제 만들기')).toBe(true);
    expect(activityUsed('원리를 표로 정리함.', '발표')).toBe(false);
    expect(usedActivities(WITH_ACT, ['발표', '보고서 제출'])).toEqual(['보고서 제출']);
    expect(activityMissingReason(NO_ACT, ['보고서 제출'])).toContain('보고서 제출');
    expect(activityMissingReason(WITH_ACT, ['보고서 제출'])).toBeNull();
    expect(activityMissingReason(NO_ACT, [])).toBeNull();
  });

  const input: DraftInput = {
    mode: 'subject', subjectName: '통합과학', questions: [{ no: 1, text: '탐구 내용' }],
    student: { label: '학생 A', answers: [{ no: 1, text: ANSWER }] }, competencyOrder: ['탐구력'],
    styleGuide: '', targetBytes: 750, maxBytes: 900,
  };
  const out = (text: string): DraftOutput => ({
    status: 'ok', evidencedCompetencies: [{ name: '탐구력', reason: '실험으로 관찰함', questionNos: [1] }], selected: ['탐구력'],
    sentences: [{ text, questionNos: [1], evidence: '철이 녹스는 산화 반응을 실험으로 관찰' }], insufficientReason: '', compliance: [],
  });

  it('초안 지시문에 「응답과 이어지는 활동 1~2개를 쓰고 응답에 없는 활동 내용은 지어내지 않는다」가 있음', () => {
    const sys = draftTask.build({ ...input, classActivities: ['보고서 제출'] }).system;
    expect(sys).toContain('선생님이 확인한 참여 사실이라 응답에 활동 이야기가 없어도 쓸 수 있다');
    expect(sys).toContain('수단은 문장 한가운데 끼우지 않는다');
    expect(sys).toContain('응답에 없는 내용을 지어내지 않는다');
    expect(sys).toContain('「까닭」은 쓰지 않는다');
  });

  it('체크된 활동이 하나도 안 쓰이면 다시 쓰게 하고(fix), 쓰였거나 체크가 없으면 걸지 않음', () => {
    const soft = draftTask.softCheck!;
    expect(soft(out(NO_ACT), { ...input, classActivities: ['보고서 제출'] }).fix.join()).toContain('참여한 활동(보고서 제출)');
    expect(soft(out(WITH_ACT), { ...input, classActivities: ['보고서 제출'] }).fix.join()).not.toContain('참여한 활동');
    expect(soft(out(NO_ACT), input).fix.join()).not.toContain('참여한 활동');
  });
});

describe('7-6 선생님 기준(코드 검사)·검수 지시', () => {
  it('속마음 서술과 교사 높임은 막음(block)', () => {
    const ids = (t: string) => checkQuality(t).filter((q) => q.level === 'block').map((q) => q.id);
    expect(ids('산화 반응에 흥미를 보이며 철의 부식을 관찰함.')).toContain('inner-state-report');
    expect(ids('철의 부식 과정을 관찰하고 전자 이동을 알게 되었다고 정리함.')).toContain('inner-state-report');
    expect(ids('궁금한 점을 선생님께 질문해 원인을 확인함.')).toContain('teacher-honorific');
    expect(ids('궁금한 점을 교사에게 질문해 원인을 확인함.')).toEqual([]);
  });

  it('검수 지시문이 선생님 기준(속마음·교사 높임)을 보고, 교정 지시문은 활동 반영을 좁은 예외로 허용', () => {
    const rv = reviewTask.build({ mode: 'subject', subjectName: '통합과학', questions: [], student: { label: '학생 A', answers: [] }, draft: NO_ACT }).system;
    expect(rv).toContain('선생님 기준');
    expect(rv).toContain('흥미를 보이며');
    const pl = polishTask.build({
      mode: 'subject', subjectName: '통합과학', questions: [], student: { label: '학생 A', answers: [] }, draft: NO_ACT,
      maxBytes: 900, codeIssues: [], reviewIssues: [], classActivities: ['보고서 제출'],
    });
    expect(pl.system).toContain('활동 반영 지적');
    expect(pl.user).toContain('- 보고서 제출');
  });

  it('교정이 쓰던 활동을 빼거나, 넣으라는 지적에도 넣지 않으면 교정 검사가 다시 받음', () => {
    const base = {
      mode: 'subject' as const, subjectName: '통합과학', questions: [], student: { label: '학생 A', answers: [] },
      maxBytes: 900, reviewIssues: [], classActivities: ['보고서 제출'],
    };
    const res = (polished: string) => ({ polished, changes: [], factSuspects: [], unresolved: [] });
    expect(polishTask.check!(res(NO_ACT), { ...base, draft: WITH_ACT, codeIssues: [] }).join()).toContain('참여한 활동');
    expect(polishTask.check!(res(NO_ACT), { ...base, draft: NO_ACT, codeIssues: ['활동 반영: x'] }).join()).toContain('참여한 활동');
    expect(polishTask.check!(res(WITH_ACT), { ...base, draft: NO_ACT, codeIssues: ['활동 반영: x'] }).join()).not.toContain('참여한 활동');
  });
});

describe('7-6 자동 수정 → 재검수 순환(workLogic)', () => {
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

  it('활동이 빠진 초안은 교정에 「활동 반영」을 넘겨 고치고, 통과하면 「검수 통과(N건 자동 수정)」', async () => {
    const w = makeWork(['발표', '보고서 제출'], ['보고서 제출']);
    setRealAi(stubAi(NO_ACT, () => []));
    const polish = vi.fn<PolishRunner>(async () => ({
      polished: WITH_ACT,
      changes: [{ before: '표로 정리함', after: '보고서로 정리해 제출함', reason: '참여한 활동 반영' }],
      factSuspects: [],
      unresolved: [],
    }));
    setPolishRunner(polish);
    await runDraft('subj', w, 0);
    expect(polish).toHaveBeenCalledTimes(1);
    const args = polish.mock.calls[0]![0];
    expect(args.codeIssues.some((c) => c.startsWith('활동 반영'))).toBe(true);
    expect(args.classActivities).toEqual(['보고서 제출']);
    expect(student(w, 0).draft).toBe(WITH_ACT);
    const meta = polishMetaOf(w, 0)!;
    expect(meta.rounds).toBe(1);
    expect(meta.fixLog).toHaveLength(1);
    expect(meta.fixLog![0]).toMatchObject({ before: NO_ACT, after: WITH_ACT });
    expect(reviewSummaryNoSize('subj', w, 0, false)).toEqual({ state: 'pass', autoFixed: 1, items: [] });
  });

  it('활동을 이미 쓴 깨끗한 초안은 교정을 부르지 않고 「검수 통과」', async () => {
    const w = makeWork(['발표', '보고서 제출'], ['보고서 제출']);
    setRealAi(stubAi(WITH_ACT, () => []));
    const polish = vi.fn<PolishRunner>();
    setPolishRunner(polish);
    await runDraft('subj', w, 0);
    expect(polish).not.toHaveBeenCalled();
    expect(reviewSummaryNoSize('subj', w, 0, false)).toEqual({ state: 'pass', autoFixed: 0, items: [] });
  });

  it('재검수에서 새 지적이 나오면 한 번 더 고쳐 통과할 때까지 되풀이(상한 안)', async () => {
    const w = makeWork();
    const d0 = '철이 산소와 결합해 녹스는 산화 반응을 깊이 관찰하고 전자 이동 원리를 표로 정리함.';
    const d1 = '철이 산소와 결합해 녹스는 산화 반응을 관찰하고 전자 이동 원리를 완벽하게 표로 정리함.';
    const d2 = NO_ACT;
    const review = (d: string): ReviewIssue[] =>
      d.includes('깊이') ? [{ stage: 3, quote: '깊이 관찰하고', message: '부풀림: 정도어' }]
        : d.includes('완벽하게') ? [{ stage: 3, quote: '완벽하게', message: '부풀림: 근거 없는 정도어' }]
          : [];
    setRealAi(stubAi(d0, review));
    const polish = vi.fn<PolishRunner>(async (a) => ({
      polished: a.draft === d0 ? d1 : d2,
      changes: [{ before: a.draft === d0 ? '깊이 관찰하고' : '완벽하게 ', after: a.draft === d0 ? '관찰하고' : '', reason: '부풀림 완화' }],
      factSuspects: [],
      unresolved: [],
    }));
    setPolishRunner(polish);
    await runDraft('subj', w, 0);
    expect(polish).toHaveBeenCalledTimes(2);
    expect(student(w, 0).draft).toBe(d2);
    expect(student(w, 0).prevDraft).toBe(d1);
    const meta = polishMetaOf(w, 0)!;
    expect(meta.rounds).toBe(2);
    expect(meta.fixLog!.map((f) => f.after)).toEqual([d1, d2]);
    // 앞서 반영된 지적은 「이미 반영됨」으로 남고, 남은 것이 없어 통과
    expect(student(w, 0).review!.some((r) => r.quote === '완벽하게' && r.status === 'applied')).toBe(true);
    // 7-9: 자동 수정 수는 처음과 마지막 초안을 비교해 바뀐 문장 수(한 문장 초안이라 1)
    expect(reviewSummaryNoSize('subj', w, 0, false)).toMatchObject({ state: 'pass', autoFixed: 1 });
    // 7-3 수정 이력: 처음 초안 → 자동 수정 → 자동 수정(사유는 교정이 적은 까닭)
    syncHistoryAfterRun(student(w, 0), { beforeDraft: '', beforeLen: 0, hadDraft: false, request: '' }, 't');
    expect(student(w, 0).history!.map((h) => [h.kind, h.draft, h.request])).toEqual([
      ['initial', d0, ''],
      ['auto', d1, '부풀림 완화'],
      ['auto', d2, '부풀림 완화'],
    ]);
  });

  it(`상한(${MAX_FIX_ROUNDS}회)까지 고치지 못한 것만 그 문장과 함께 선생님 확인으로 남김`, async () => {
    const w = makeWork();
    const bad = '궁금한 점을 선생님께 질문해 산화 반응의 원인을 확인함.';
    setRealAi(stubAi(bad, () => []));
    // 교정이 매번 같은 글을 돌려줌(고치지 못함)
    const polish = vi.fn<PolishRunner>(async (a) => ({ polished: a.draft, changes: [], factSuspects: [], unresolved: ['교사 높임을 고치지 못함'] }));
    setPolishRunner(polish);
    await runDraft('subj', w, 0);
    expect(polish).toHaveBeenCalledTimes(MAX_FIX_ROUNDS);
    expect(student(w, 0).draft).toBe(bad);
    const sum = reviewSummaryNoSize('subj', w, 0, false);
    expect(sum.state).toBe('check');
    expect(sum.autoFixed).toBe(0);
    expect(sum.items).toHaveLength(1);
    expect(bad).toContain(sum.items[0]!.quote);
    expect(sum.items[0]!.quote.length).toBeGreaterThan(10);
    expect(sum.items[0]!.reason).toContain('교사 높임');
  });

  it('교정이 처음에 없던 위반을 만들면 받지 않고 그 까닭을 다음 교정에 넘김', async () => {
    const w = makeWork();
    const d0 = '철이 산소와 결합해 녹스는 산화 반응을 깊이 관찰하고 전자 이동 원리를 표로 정리함.';
    setRealAi(stubAi(d0, (d) => (d.includes('깊이') ? [{ stage: 3, quote: '깊이 관찰하고', message: '부풀림: 정도어' }] : [])));
    const polish = vi.fn<PolishRunner>(async (a) => ({
      polished: a.codeIssues.some((c) => c.startsWith('앞 교정을 받지 않은 까닭')) ? NO_ACT : `올겨울 ${NO_ACT}`,
      changes: [{ before: '깊이 관찰하고', after: '관찰하고', reason: '부풀림 완화' }],
      factSuspects: [],
      unresolved: [],
    }));
    setPolishRunner(polish);
    await runDraft('subj', w, 0);
    expect(polish).toHaveBeenCalledTimes(2);
    expect(polish.mock.calls[1]![0].codeIssues.join()).toContain('relative-time');
    expect(student(w, 0).draft).toBe(NO_ACT);
    expect(polishMetaOf(w, 0)!.fixLog).toHaveLength(1);
    expect(reviewSummaryNoSize('subj', w, 0, false).state).toBe('pass');
  });

  it('선생님이 초안을 고치면 다시 검수할 때까지 한 줄 요약은 기다림', async () => {
    const w = makeWork();
    setRealAi(stubAi(NO_ACT, () => []));
    await runDraft('subj', w, 0);
    expect(reviewSummaryNoSize('subj', w, 0, false).state).toBe('pass');
    student(w, 0).draft = `${NO_ACT} 결과를 모둠원에게 설명함.`;
    expect(reviewSummaryNoSize('subj', w, 0, false).state).toBe('wait');
  });
});
