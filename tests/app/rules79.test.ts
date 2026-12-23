// 접수 7-9: 1회차 소유자 코멘트 규칙(가~마)·결정(분량·선생님 확인 올리기)·지난 결함(2·3·6). 합성 문장과 가짜 AI만 씀.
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
import { runDraft, setPolishRunner, polishMetaOf, reviewSummary, changedSentenceCount, type PolishRunner } from '../../src/app/workLogic';
import { resetSettingsCache } from '../../src/app/settings';
import { checkQuality, shortSentenceIssues, SHORT_SENTENCE_CHARS } from '../../src/rules/qualityRules';
import { BANNED_EXAMPLE } from '../../src/rules/bannedWords';
import { sizeReason, rotateActivities } from '../../src/rules/activityUse';
import { reviewTask } from '../../src/ai';
import type { ReviewIssue, Work } from '../../src/types';

const blocks = (t: string) => checkQuality(t).filter((q) => q.level === 'block').map((q) => q.id);

describe('7-9 소유자 문장 규칙(코드 검사)', () => {
  it('(나) 소유자가 쓰지 않는 말은 막고 「이유」「원인」은 통과', () => {
    expect(blocks(BANNED_EXAMPLE)).toContain('no-kkadak');
    expect(blocks('멸종위기종을 보호하는 이유를 정리해 보고서로 제출함.')).not.toContain('no-kkadak');
  });
  it('(가) 수단이 문장 가운데 끼면 막고, 문장 끝 「~을 발표함」「보고서로 제출함」은 통과', () => {
    expect(blocks('생태계가 안정된다는 원리를 발표로 설명함.')).toContain('means-wedge');
    expect(blocks('생태계가 안정된다는 원리를 발표에서 설명함.')).toContain('means-wedge');
    expect(blocks('생태계가 안정된다는 원리를 발표함.')).not.toContain('means-wedge');
    expect(blocks('원리를 정리하여 보고서로 제출함.')).not.toContain('means-wedge');
    expect(blocks('원리를 보고서로 정리해 제출함.')).not.toContain('means-wedge');
  });
  it('(가) 「생각을 정리함」 끝맺음은 막고 「생각했다고 발표함」은 통과', () => {
    expect(blocks('에너지를 낭비하면 안 된다는 생각을 정리함.')).toContain('means-wedge');
    expect(blocks('에너지를 낭비하면 안 된다고 생각했다고 발표함.')).toEqual([]);
    expect(blocks('에너지를 낭비하면 안 된다는 생각을 정리하여 보고서를 제출함.')).toEqual([]);
  });
  it('(마) 「배운 반응」은 막음', () => {
    expect(blocks('배운 반응을 생활 속 사례와 연결해 발표함.')).toContain('means-wedge');
  });
  it(`(라) ${SHORT_SENTENCE_CHARS}자 미만 문장은 짧은 문장(두 문장 이상일 때)`, () => {
    const short = '생태계의 다양성과 외래종의 개념을 설명함.';
    const long = '지구 환경의 변화 단원에서 엘니뇨 현상과 무역풍의 관계를 해류 그림으로 정리하여 발표함.';
    expect(shortSentenceIssues(`${short} ${long}`).map((q) => q.sentenceNo)).toEqual([1]);
    expect(shortSentenceIssues(short)).toEqual([]);
  });
  it('성적·점수 언급은 막고(3회차 11행 꼴), 성적이 없는 학습 서술·「1등급 제품」·온도 변화는 통과', () => {
    expect(blocks('에너지별 특징을 정리하여 보고서로 제출하고 중학교 시기와 비교하여 시험 성적이 30점대에서 40점대로 오르는 변화를 보임.')).toContain('score-mention');
    expect(blocks('꾸준히 복습한 결과 점수가 올랐다고 발표함.')).toContain('score-mention');
    expect(blocks('오답을 정리하는 습관을 들여 성적이 크게 향상됨.')).toContain('score-mention');
    expect(blocks('단원 평가에서 90점을 받아 개념 이해를 보여 줌.')).toContain('score-mention');
    for (const ok of [
      '학습 태도가 달라져 수업 활동에 꾸준히 참여하고 배운 내용을 친구에게 설명함.',
      '사용하지 않는 조명을 끄고 에너지 소비효율 1등급 제품을 우선 선택하는 실천 방안을 발표함.',
      '물을 가열하며 온도가 30도에서 40도로 오르는 변화를 측정해 그래프로 정리함.',
      '좌표평면 위의 세 점을 이어 삼각형의 넓이를 구하는 문제를 만듦.',
    ]) expect(blocks(ok)).not.toContain('score-mention');
  });
  it('결정(4회차·268a): 분량이 목표 -10%~나이스 한도(675~750)를 벗어나면 다시 쓰기 사유', () => {
    expect(sizeReason(750, 750)).toBeNull();
    expect(sizeReason(675, 750)).toBeNull();
    expect(sizeReason(751, 750)).toContain('분량 초과');
    expect(sizeReason(674, 750)).toContain('분량 부족');
  });
  it('(다) 학생마다 활동 목록 순서를 돌려 보냄(같은 활동, 다른 앞자리)', () => {
    const a = ['발표', '보고서 제출', '문제 만들기', '친구에게 설명하기'];
    expect(rotateActivities(a, 0)[0]).toBe('발표');
    expect(rotateActivities(a, 1)[0]).toBe('보고서 제출');
    expect(rotateActivities(a, 5).sort()).toEqual([...a].sort());
  });
  it('(다)·결함 2: 검수 지시문이 체크된 활동을 참여 사실로 받고, 제안에 속마음을 쓰지 않게 함', () => {
    const b = reviewTask.build({ mode: 'subject', subjectName: '통합과학', questions: [], student: { label: '학생 A', answers: [] }, draft: 'x', classActivities: ['발표', '보고서 제출'] });
    expect(b.user).toContain('## 선생님이 확인한 참여 활동\n- 발표\n- 보고서 제출');
    expect(b.system).toContain('활동 이름이나 수단만으로 not_in_response를 내지 않는다');
    expect(b.system).toContain('속마음 서술로 바꾸라고 제안하지 않고');
  });
  it('결함 3: 자동 수정 수는 처음·마지막 초안의 바뀐 문장 수(되돌린 것은 세지 않음)', () => {
    const a = '가 문장을 길게 써서 발표함. 나 문장을 길게 써서 발표함. 다 문장을 길게 써서 발표함.';
    expect(changedSentenceCount(a, a)).toBe(0);
    expect(changedSentenceCount(a, a.replace('나 문장', '라 문장'))).toBe(1);
  });
});

const ANSWER = '철이 녹스는 산화 반응을 실험으로 관찰하고 원리를 정리함';
function makeWork(): Work {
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
    // 280: 한 학기 과목 목표 750(학교급과 상관없음)
    useQuestions: [1], title: '통합과학', common: false, firstSemester: '',
  };
  w.activities = ['발표', '보고서 제출'];
  w.commonActivities = ['발표', '보고서 제출'];
  return w;
}
const stubAi = (draft: string, review: AiTasks['review']): AiTasks => ({
  keywords: async () => [], virtualStudents: async () => [], sentencePair: async () => ['a', 'b'], styleGuide: async () => '',
  columnRoles: async ({ detected }) => detected, draft: async () => ({ enough: true, comps: [], picked: [], draft }), review,
});

describe('7-9 자동 수정 순환·선생님 확인', () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); resetSettingsCache(); setMock(false); setPolishRunner(null); });
  afterEach(() => { setPolishRunner(null); setRealAi(null); });

  it('검수에 체크된 활동을 넘김', async () => {
    const w = makeWork();
    const seen: string[][] = [];
    setRealAi(stubAi('철이 산소와 결합해 녹스는 산화 반응을 관찰하고 전자 이동 원리를 정리하여 보고서로 제출함.', async (a) => (seen.push(a.classActivities ?? []), [])));
    await runDraft('subj', w, 0);
    expect(seen[0]).toEqual(['발표', '보고서 제출']);
  });

  it('결함 2: 앞 회차에서 없앤 경고가 되살아난 수정본은 받지 않음', async () => {
    const w = makeWork();
    const d0 = '철이 산소와 결합해 녹스는 산화 반응을 깊이 관찰하고 결과를 포스터로 정리하여 보고서로 제출함.';
    const d1 = '철이 산소와 결합해 녹스는 산화 반응을 관찰하고 결과를 정리하여 보고서로 제출함.';
    const d2bad = '철이 산소와 결합해 녹스는 산화 반응을 관찰하고 결과를 포스터로 정리하여 보고서로 제출함.';
    let n = 0;
    setRealAi(stubAi(d0, async ({ draft }) => (n++ === 1 ? [{ stage: 3, quote: '관찰하고', message: '부풀림: 확인 필요' } as ReviewIssue] : draft.includes('깊이') ? [{ stage: 3, quote: '깊이 관찰하고', message: '부풀림: 정도어' } as ReviewIssue] : [])));
    const polish = vi.fn<PolishRunner>(async (a) => ({ polished: a.draft === d0 ? d1 : d2bad, changes: [{ before: 'x', after: 'y', reason: '다듬음' }], factSuspects: [], unresolved: [] }));
    setPolishRunner(polish);
    await runDraft('subj', w, 0);
    expect(polish).toHaveBeenCalledTimes(2);
    expect(student(w, 0).draft).toBe(d1);
    expect(polishMetaOf(w, 0)!.remainingBlocks.join()).toContain('앞에서 고친 경고가 되살아남(activity-outside-list)');
  });

  it('결정: 목록 밖 활동·분량 크게 넘음은 선생님 확인으로 올라감', async () => {
    const w = makeWork();
    const long = Array.from({ length: 8 }, (_, i) => `실험 ${i + 1}에서 철이 산소와 결합해 녹스는 산화 반응을 관찰하고 결과를 정리하여 보고서로 제출함.`).join(' ');
    setRealAi(stubAi(`${long} 결과를 포스터로 만들어 친구들과 나누며 원리를 설명하고 정리하여 발표함.`, async () => []));
    await runDraft('subj', w, 0);
    const sum = reviewSummary('subj', w, 0, false);
    expect(sum.state).toBe('check');
    expect(sum.items.some((x) => x.reason.includes('체크된 활동 목록에 없는 활동 이름(포스터)'))).toBe(true);
    // 접수52: 분량 초과는 안내로만
    expect(sum.notes.some((x) => x.reason.includes('분량 초과'))).toBe(true);
    // 접수53: 목록 밖 활동은 「꼭 고칠 것」
    expect(sum.items.find((x) => x.reason.includes('체크된 활동 목록에 없는 활동 이름(포스터)'))?.weight).toBe('must');
  });
});
