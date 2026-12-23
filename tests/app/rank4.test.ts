// 4회차 소유자 결정: 수단 순위(1순위 보고서 제출·발표 중 하나, 2순위 교사에게·친구에게 설명하기 중 하나, 3순위 문제 만들기는 상위권만)와
// 분량 -10%~나이스 한도(268a: 목표 750·한도 750 → 675~750, 한도 1500이면 675~825, 응답이 모자라면 지어내지 않고 선생님 확인). 합성 자료와 가짜 AI만 씀.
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
import { runDraft, setPolishRunner, reviewSummary, isTopStudent, meansPlanOf, keptAfterThin, type PolishRunner } from '../../src/app/workLogic';
import { resetSettingsCache } from '../../src/app/settings';
import {
  activityUsed, meansProblems, planMeans, isTopRich, richnessScore, sizeReason, sizeFixable, sizeRange, renderMeansPlan, TOP_MIN_SCORE,
} from '../../src/rules/activityUse';
import { draftTask, type DraftInput } from '../../src/ai';
import { polishTask } from '../../src/ai/tasks/polish';
import { EMPTY_DRAFT_NOTE } from '../../src/ai/tasks/staged';
import { summarize } from '../../src/app/screens/export.logic';
import type { Work } from '../../src/types';

const ALL = ['발표', '보고서 제출', '교사에게 설명하기', '친구에게 설명하기', '문제 만들기'];

describe('수단 판정과 순위 검사', () => {
  it('여러 말로 된 활동은 한 문장 안에서 가까이 순서대로 있어야 쓰인 것', () => {
    expect(activityUsed('중화 반응 사례를 친구들에게 설명함.', '친구에게 설명하기')).toBe(true);
    expect(activityUsed('친구들과 실험을 함께 하고 결과 그래프의 기울기 변화와 측정 오차를 정리해 설명함.', '친구에게 설명하기')).toBe(false);
    expect(activityUsed('엘니뇨 원리에 관한 문제를 만듦.', '문제 만들기')).toBe(true);
    expect(activityUsed('환경 문제를 해결하는 방안을 조사해 캠페인 자료로 정리하고 포스터를 만들어 게시함.', '문제 만들기')).toBe(false);
  });
  it('1순위·2순위 중복과 상위권 밖 문제 만들기는 막음, 누락은 경고', () => {
    const t1 = '산화 원리를 정리하여 보고서로 제출함. 같은 내용을 발표함.';
    expect(meansProblems(t1, ALL, false).block.join()).toContain('1순위 수단 중복');
    const t2 = '산화 원리를 정리하여 보고서로 제출함. 전자 이동을 교사에게 설명함. 사례를 친구에게 설명함.';
    expect(meansProblems(t2, ALL, false).block.join()).toContain('2순위 수단 중복');
    const t3 = '산화 원리를 정리하여 보고서로 제출함. 전자 이동을 교사에게 설명함. 산화에 관한 문제를 만듦.';
    expect(meansProblems(t3, ALL, false).block.join()).toContain('3순위 수단');
    expect(meansProblems(t3, ALL, true).block).toEqual([]);
    expect(meansProblems('산화 원리를 정리함.', ALL, false).warn.join()).toContain('1순위 수단(보고서 제출·발표) 누락');
  });
  it('2순위 선택 확인: 어려운 개념을 친구에게, 친숙한 내용을 교사에게 쓰면 경고', () => {
    expect(meansProblems('사례를 발표함. 전자기 유도 원리를 친구에게 설명함.', ALL, false).warn.join()).toContain('교사에게 설명하기가 맞는지');
    expect(meansProblems('사례를 발표함. 양치와 치약의 관계를 교사에게 설명함.', ALL, false).warn.join()).toContain('친구에게 설명하기가 맞는지');
    expect(meansProblems('사례를 발표함. 엘니뇨가 생기는 원리를 교사에게 설명함.', ALL, false).warn).toEqual([]);
  });
  it('상위권: 반 상위 20% 안이면서 최저 점수 이상, 문제 만들기는 상위권 계획에만', () => {
    const scores = [1300, 1200, 1000, 900, 800, 700, 600, 500, 400, 300];
    expect(isTopRich(1300, scores)).toBe(true);
    expect(isTopRich(1200, scores)).toBe(true);
    expect(isTopRich(1000, scores)).toBe(false);
    expect(isTopRich(TOP_MIN_SCORE - 1, Array(10).fill(TOP_MIN_SCORE - 1))).toBe(false);
    expect(richnessScore(['가'.repeat(300), '나 다'])).toBe(152);
    expect(planMeans(ALL, 0, false)).toMatchObject({ first: ['보고서 제출', '발표'], third: [] });
    expect(planMeans(ALL, 1, true)).toMatchObject({ first: ['발표', '보고서 제출'], third: ['문제 만들기'] });
    expect(renderMeansPlan(planMeans(ALL, 0, false))).toContain('3순위(문제 만들기)는 이 학생에게 쓰지 않음');
  });
});

describe('분량 ±10%', () => {
  it('750 기준 675~750(268a: 상한은 나이스 한도), 넘치면 늘 다시 쓰고 모자라면 응답이 목표 이상일 때만 다시 씀', () => {
    expect(sizeRange(750)).toEqual({ min: 675, max: 750 });
    expect(sizeRange(1500)).toEqual({ min: 1350, max: 1500 });
    // 한도를 따로 주면 목표 +10%와 한도 가운데 작은 쪽
    expect(sizeRange(750, 1500)).toEqual({ min: 675, max: 825 });
    expect(sizeRange(1500, 1500).max).toBe(1500);
    expect(sizeReason(1501, 1500, 1500)).toContain('분량 초과');
    expect(sizeReason(1600, 1500)).toContain('허용 1350~1500');
    expect(sizeReason(700, 750)).toBeNull();
    expect(sizeFixable(900, 750, 100)).toBe(true);
    expect(sizeFixable(500, 750, 2000)).toBe(true);
    expect(sizeFixable(500, 750, 300)).toBe(false);
  });
  it('초안·교정 지시문에 목표·하한·상한 숫자와 수단 계획이 들어감', () => {
    const input: DraftInput = {
      mode: 'subject', subjectName: '통합과학', questions: [{ no: 1, text: '탐구' }], student: { label: '학생 A', answers: [{ no: 1, text: '산화 반응을 관찰함' }] },
      competencyOrder: ['탐구력'], styleGuide: '', targetBytes: 750, maxBytes: 1500, classActivities: ALL, meansPlan: planMeans(ALL, 0, false),
    };
    const b = draftTask.build(input);
    expect(b.system).toContain('허용 범위 675~825바이트');
    expect(b.system).toContain('응답이 모자라 하한에 못 미치면 지어내서 채우지 않는다');
    expect(b.user).toContain('## 수단 계획(순위 규칙)\n- 1순위(정확히 하나): 보고서 제출, 발표');
    const p = polishTask.build({
      mode: 'subject', subjectName: '통합과학', questions: [], student: { label: '학생 A', answers: [] }, draft: 'x', maxBytes: 1500,
      codeIssues: [], reviewIssues: [], classActivities: ALL, targetBytes: 750, meansPlan: planMeans(ALL, 0, false),
    });
    expect(p.system).toContain('허용 범위는 675~825바이트');
    expect(p.system).toContain('지어내지 말고 unresolved에');
    expect(p.user).toContain('## 수단 계획(순위 규칙)');
  });
});

const RICH = [
  '철못을 소금물과 맹물에 각각 넣고 일주일 동안 관찰했는데 소금물에 넣은 쪽이 훨씬 빨리 녹이 슬었고 그 차이를 표로 정리하면서 전자가 이동하는 산화 환원 반응이라는 것을 알게 되었다',
  '코일 안에 자석을 넣었다 뺄 때 검류계 바늘이 움직이는 방향이 바뀌는 것을 보고 자석을 빨리 움직일수록 바늘이 더 크게 움직인다는 것을 여러 번 실험해서 확인했다',
  '엘니뇨가 생기면 무역풍이 약해져 따뜻한 바닷물이 동쪽으로 이동한다는 것을 배웠고 뉴스에서 본 이상 기후 사례를 찾아 해류 그림과 함께 비교해 보았다',
  '생태 피라미드에서 한 단계의 생물 수가 줄면 위아래 단계가 함께 변한다는 것을 먹이 그물 그림으로 그려 보며 멸종위기종 보호가 왜 필요한지 정리했다',
  '신재생 에너지는 효율이 낮다는 단점이 있지만 화석 연료를 줄여야 하므로 우리 집에서 대기 전력을 줄이는 방법을 찾아 직접 실천해 보았다',
];
/** 상위권이 되게 응답마다 다른 응답을 이어 씀(문항당 150자 상한에 닿음) */
const RICH2 = RICH.map((x, i) => `${x} ${RICH[(i + 1) % RICH.length]}`);
const THIN = ['산화 반응을 관찰함', '자석 실험', '엘니뇨', '생태계', '에너지 절약'];
/** 근거는 되지만(쓸 만한 글자 150자 이상) 응답 전체가 목표(750바이트)보다 적은 학생 */
const MID = [
  '철못을 소금물과 맹물에 넣었더니 소금물 쪽이 더 빨리 녹이 슬었다',
  '코일에 자석을 넣었다 빼면 검류계 바늘이 양쪽으로 움직였다',
  '엘니뇨가 생기면 무역풍이 약해져 바닷물 온도가 달라진다',
  '먹이 사슬에서 한 생물이 줄면 다른 생물 수도 함께 변한다',
  '집에서 쓰지 않는 전기 플러그를 뽑아 대기 전력을 줄였다',
];
const NOS = [1, 2, 3, 4, 5];
function makeWork(mine: string[] = THIN): Work {
  const w = emptyWork();
  const others = Array.from({ length: 9 }, (_, i) => ({ row: i + 1, studentId: `1010${i + 2}`, name: `학생${i}`, answers: Object.fromEntries(NOS.map((n) => [n, THIN[n - 1]!])) }));
  w.survey = {
    fileName: 'sample.xlsx',
    table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', ...NOS.map((n) => `문항${n}`)], rows: [['10101', '학생가', ...mine]] },
    detected: {
      columns: [], questions: NOS.map((n) => ({ no: n, col: n + 1, title: `문항${n}`, short: false })),
      students: [{ row: 0, studentId: '10101', name: '학생가', answers: Object.fromEntries(NOS.map((n) => [n, mine[n - 1]!])) }, ...others], missingIdentity: false,
    },
    // 280: 학교급과 상관없이 한 학기 과목은 목표 750(1·2학기 합산이면 1,500)
    useQuestions: NOS, title: '통합과학', common: false, firstSemester: '',
  };
  w.activities = [...ALL];
  w.commonActivities = [...ALL];
  return w;
}
const stubAi = (draft: string, seen?: unknown[]): AiTasks => ({
  keywords: async () => [], virtualStudents: async () => [], sentencePair: async () => ['a', 'b'], styleGuide: async () => '',
  columnRoles: async ({ detected }) => detected, draft: async (a) => (seen?.push(a), { enough: true, comps: [], picked: [], draft }), review: async () => [],
});

describe('작업 표 흐름(workLogic)', () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); resetSettingsCache(); setMock(false); setPolishRunner(null); });
  afterEach(() => { setPolishRunner(null); setRealAi(null); });

  it('초안 요청에 수단 계획이 가고, 상위권 판정은 반 안 응답 분량으로', async () => {
    const w = makeWork([`${RICH2[0]!} 이 내용을 보고서로 내고 발표했으며 관련 문제를 만들었다`, ...RICH2.slice(1)]);
    expect(isTopStudent(w, 0)).toBe(true);
    expect(isTopStudent(w, 1)).toBe(false);
    expect(meansPlanOf(w, 0).third).toEqual(['문제 만들기']);
    const seen: { meansPlan?: unknown }[] = [];
    setRealAi(stubAi('산화 원리를 정리하여 보고서로 제출함. 전자 이동을 교사에게 설명함.', seen));
    await runDraft('subj', w, 0);
    expect(seen[0]!.meansPlan).toMatchObject({ first: ['보고서 제출', '발표'], top: true });
  });

  it('1순위 중복은 자동 수정에 「수단 순위」로 넘겨 고침', async () => {
    const w = makeWork(MID);
    const bad = '철이 산소와 결합해 녹스는 산화 반응을 관찰하고 전자 이동 원리를 정리하여 보고서로 제출하고 같은 내용을 발표함.';
    const good = '철이 산소와 결합해 녹스는 산화 반응을 관찰하고 전자 이동 원리를 정리하여 보고서로 제출함.';
    setRealAi(stubAi(bad));
    const polish = vi.fn<PolishRunner>(async () => ({ polished: good, changes: [{ before: '하고 같은 내용을 발표함', after: '함', reason: '1순위 중복 정리' }], factSuspects: [], unresolved: [] }));
    setPolishRunner(polish);
    await runDraft('subj', w, 0);
    expect(polish.mock.calls[0]![0].codeIssues.join()).toContain('수단 순위: 1순위 수단 중복');
    expect(polish.mock.calls[0]![0].targetBytes).toBe(750);
    expect(student(w, 0).draft).toBe(good);
  });

  it('응답이 모자란 학생은 분량을 늘리라고 다시 쓰게 하지 않지만(지어내기 방지), 254: 범위 밑의 글은 「통과」로 두지 않고 분량 확인으로 올림', async () => {
    const w = makeWork(MID);
    const ok = '철이 산소와 결합해 녹스는 산화 반응을 관찰하고 전자 이동 원리를 정리하여 보고서로 제출하고 그 내용을 교사에게 설명함.';
    setRealAi(stubAi(ok));
    const polish = vi.fn<PolishRunner>();
    setPolishRunner(polish);
    await runDraft('subj', w, 0);
    expect(polish).not.toHaveBeenCalled();
    const sum = reviewSummary('subj', w, 0, false);
    // 접수52: 분량은 확인할 곳이 아니라 안내로만
    expect(sum.notes.some((x) => x.reason.includes('분량: 분량 부족'))).toBe(true);
    expect(sum.items.some((x) => x.reason.includes('분량'))).toBe(false);
    // 264·265b: 직접 쓴 답이 목표의 25%(materialTier veryThin 경계) 이상이면 「답이 짧아서」라고 하지 않음(분량 확인만)
    expect(sum.shortNote).toBeUndefined();
    // 직접 쓴 답이 정말 짧을 때만 붙음: 두 문장까지는 「답이 짧아」, 세 문장부터는 「응답이 적어」
    w.survey!.detected.students[0]!.answers = { 1: '철못 녹 실험', 2: '코일 자석', 3: '엘니뇨', 4: '먹이 사슬', 5: '플러그 뽑기' };
    expect(reviewSummary('subj', w, 0, false).shortNote).toBe('답이 짧아 글도 짧습니다');
    const three = `${ok} 표로 정리하여 산화가 빠른 조건을 찾아냄. 소금물에서 더 빨리 녹슨 결과를 친구와 비교함.`;
    Object.assign(student(w, 0), { draft: three, reviewedDraft: three });
    expect(reviewSummary('subj', w, 0, false).shortNote).toBe('응답이 적어 글이 짧습니다');
    expect(reviewSummary('subj', w, 0, false).notes.some((x) => x.reason.includes('분량'))).toBe(true);
  });

  it('254: 범위 안의 글은 분량을 짚지 않고, 넘친 글은 응답이 적어도 짚음', async () => {
    const w = makeWork(MID);
    const ok = '철이 산소와 결합해 녹스는 산화 반응을 관찰하고 전자 이동 원리를 정리하여 보고서로 제출하고 그 내용을 교사에게 설명함.';
    setRealAi(stubAi(ok));
    setPolishRunner(vi.fn<PolishRunner>());
    await runDraft('subj', w, 0);
    const fit = '가'.repeat(250);
    Object.assign(student(w, 0), { draft: fit, reviewedDraft: fit, review: [] });
    expect(reviewSummary('subj', w, 0, false).notes.some((x) => x.reason.startsWith('분량'))).toBe(false);
    const over = '가'.repeat(300);
    Object.assign(student(w, 0), { draft: over, reviewedDraft: over });
    // 접수52: 넘친 글도 안내로만 짚고 확인할 곳 숫자에는 넣지 않음
    expect(reviewSummary('subj', w, 0, false).notes.some((x) => x.reason.includes('분량 초과'))).toBe(true);
    expect(reviewSummary('subj', w, 0, false).items.some((x) => x.reason.includes('분량'))).toBe(false);
  });

  it('254: 근거 부족으로 초안이 없으면 막힌 이유(warnings)를 남기고, 이유가 없으면 앞 경고를 지움', async () => {
    const w = makeWork(MID);
    const thin = (warnings?: string[]): AiTasks => ({ ...stubAi(''), draft: async () => ({ enough: false, comps: [], picked: [], draft: '', ...(warnings ? { warnings } : {}) }) });
    setRealAi(thin(['응답에 한 일이 드러나지 않음']));
    await runDraft('subj', w, 0);
    expect(student(w, 0).status).toBe('근거 부족');
    expect(student(w, 0).draftWarnings).toEqual(['응답에 한 일이 드러나지 않음']);
    setRealAi(thin());
    await runDraft('subj', w, 0);
    expect(student(w, 0).draftWarnings).toBeUndefined();
  });

  it('273a: 활동 제목 한 줄까지 비운 학생은 오류가 아니라 「답이 모자람」과 보충 안내로 남고, 내보내기에서 빠짐', async () => {
    const w = makeWork(MID);
    setRealAi({ ...stubAi(''), draft: async () => ({ enough: false, comps: [], picked: [], draft: '', warnings: [EMPTY_DRAFT_NOTE] }) });
    await runDraft('subj', w, 0);
    const st = student(w, 0);
    expect(st.status).toBe('근거 부족');
    expect(st.error ?? '').toBe('');
    expect(st.draftWarnings).toEqual([EMPTY_DRAFT_NOTE]);
    expect(st.draft ?? '').toBe('');
    const s = summarize('subj', w);
    expect(s.notEnough).toBeGreaterThanOrEqual(1);
    expect(s.input.subject!.some((r) => r.text === '')).toBe(false);
  });

  it('273a2: 앞 초안이 있는 학생을 다시 만들어 「답이 모자람」이 나오면 앞 초안을 두고, 그 사실을 알리는 표시가 켜짐', async () => {
    const w = makeWork(MID);
    student(w, 0).draft = '앞서 받은 초안 문장임.';
    student(w, 0).status = '초안';
    expect(keptAfterThin(student(w, 0))).toBe(false);
    setRealAi({ ...stubAi(''), draft: async () => ({ enough: false, comps: [], picked: [], draft: '', warnings: [EMPTY_DRAFT_NOTE] }) });
    await runDraft('subj', w, 0);
    const st = student(w, 0);
    expect(st.status).toBe('근거 부족');
    expect(st.draft).toBe('앞서 받은 초안 문장임.');
    expect(keptAfterThin(st)).toBe(true);
    // 앞 초안이 있으니 엑셀에는 들어가고 「답이 모자람」 명단에는 없음
    const s = summarize('subj', w);
    expect(s.thin.some((t) => t.row === 0)).toBe(false);
    expect(s.input.subject!.some((r) => r.text === '앞서 받은 초안 문장임.')).toBe(true);
  });
});
