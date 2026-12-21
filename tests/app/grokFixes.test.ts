// 그록 검토 지적 반영(1~6): 1인칭 규칙, 오타 사전, 근거 밖 역량 하드 검사, 표현 월드컵 호출 상한·실패 경고,
// 「문제 없음」 판별, 인용 못 찾음 상태. 합성 자료·가짜 fetch만 씀.
import { describe, it, expect, beforeEach, vi } from 'vitest';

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

import { checkQuality } from '../../src/rules/qualityRules';
import { fixTextTypos } from '../../src/rules/typo';
import { draftTask, type DraftInput, type DraftOutput } from '../../src/ai';
import { isNonIssueReason, reconcileReviewIssues } from '../../src/ai/tasks/review';
import { makeRealAi, PAIR_CALL_BUDGET } from '../../src/app/realAi';
import { warningsOf, callsOf } from '../../src/app/ai';
import { addKey, clearKeys } from '../../src/app/keyStore';
import { resetSettingsCache } from '../../src/app/settings';
import { mockFetch, anthropicMessage, FAKE_ANT_KEY } from '../ai/helpers';

const ok = (data: unknown) => ({ status: 200, body: anthropicMessage(JSON.stringify(data)) });
const noSleep = async () => {};

describe('1. 1인칭 규칙: 「우리 반」은 허용, 저는·제가는 막음', () => {
  it('소리가 나는 관형형은 허용하고 실제 1인칭은 계속 찾음', () => {
    for (const text of ['불 때 나는 소리의 진동을 분석함.', '용액에서 나는 냄새를 비교함.', '김이 나는 시루를 그려 넣음.']) {
      expect(checkQuality(text).some(x => x.id === 'first-person-self')).toBe(false);
    }
    for (const text of ['나는 실험을 했다.', '떡집이 가까워 나는 걸어서 감.', '불 때 나는 소리를 듣고 나는 결과를 기록했다.']) {
      expect(checkQuality(text).some(x => x.id === 'first-person-self')).toBe(true);
    }
  });
  const fp = (t: string) => checkQuality(t).filter((i) => i.id === 'first-person-self');
  it.each(['우리 반 토의에서 실험 결과를 정리해 발표함.', '우리 반 학생들 앞에서 측정 방법을 설명함.', '우리반 모둠 발표에서 자료를 비교함.'])('좋은 예: %s', (t) => {
    expect(fp(t)).toEqual([]);
  });
  it('나쁜 예: 저는·제가', () => {
    expect(fp('저는 실험 결과를 표로 정리했다.')[0]?.level).toBe('block');
    expect(fp('제가 측정한 값을 그래프로 나타냄.')).toHaveLength(1);
  });
});

describe('2. 오타 사전은 비단어만: 실재 단어가 되는 항목은 고치지 않음', () => {
  it.each(['전자기 유동', '산화 화원', '중화 반음', '에너지 전한', '화석 연로', '멸종 위가', '금새', '그렇지 않되', '살림 보호', '살림 자원', '살림 파괴'])('「%s」는 그대로', (t) => {
    expect(fixTextTypos(t, 1).fixes).toEqual([]);
  });
  it('비단어 오타는 여전히 고침', () => {
    expect(fixTextTypos('엘리뇨와 살림 벌채, 역활 분담', 1).text).toBe('엘니뇨와 산림 벌채, 역할 분담');
  });
});

describe('3. 근거 밖 역량은 하드 검사, 앞순위 건너뜀은 분량에 따라 경고 문구가 다름', () => {
  const input = (targetBytes: number, maxBytes: number): DraftInput => ({
    mode: 'subject', subjectName: '통합과학', questions: [{ no: 1, text: '활동은?' }],
    student: { label: '학생 A', answers: [{ no: 1, text: '자석 주위에 철가루를 뿌려 자기장 모양을 관찰하고 정리함' }] },
    competencyOrder: ['가', '나', '다'], styleGuide: '', targetBytes, maxBytes,
  });
  const out = (selected: string[], text = '철가루로 자기장 모양을 관찰하고 정리함.'): DraftOutput => ({
    status: 'ok',
    evidencedCompetencies: ['가', '나'].map((name) => ({ name, reason: '근거', questionNos: [1] })),
    selected,
    sentences: [{ text, questionNos: [1], evidence: '자기장 모양을 관찰하고' }],
    insufficientReason: '',
    compliance: [],
  });
  it('근거 밖 역량(다)을 selected에 넣으면 check(다시 쓰게 함)에 걸림', () => {
    expect(draftTask.check!(out(['가', '다']), input(600, 900)).join()).toContain('selected의 다는 근거 있는 역량');
  });
  it('근거 안의 역량만이면 check에 걸리지 않음', () => {
    expect(draftTask.check!(out(['가', '나']), input(600, 900)).join()).not.toContain('근거 있는 역량');
  });
  it('앞순위(가)를 건너뛰었는데 분량 여유가 있으면 「이유가 없음」 경고', () => {
    expect(draftTask.softCheck!(out(['나']), input(600, 900)).note.join()).toContain('앞순위를 건너뛸 이유가 없음');
  });
  it('분량이 한도에 닿았으면 「분량 한도 때문이면 허용」 경고', () => {
    const long = '철가루로 자기장 모양을 관찰하고 정리함.';
    expect(draftTask.softCheck!(out(['나'], long), input(60, 70)).note.join()).toContain('분량 한도');
  });
});

describe('4. 표현 월드컵 한 쌍의 실제 호출 수는 상한 이하, 실패는 경고로', () => {
  beforeEach(() => {
    clearKeys();
    localStorage.clear();
    resetSettingsCache();
  });
  const pair = (a: string, b: string) => ok({ options: [{ text: a, evidenceQuestionNos: [2], compliance: [] }, { text: b, evidenceQuestionNos: [2], compliance: [] }] });
  const args = (student: { name: string; comps: string[]; answers: Record<number, string> }) => ({
    questions: [{ no: 2, title: '느낀 점' }], student, comp: '역량1', chosen: [], carried: [], rejected: [], requests: [], globalRequests: [], trail: [], toneSamples: [],
  });
  const vs = { name: '가상 학생 1', comps: ['역량1'], answers: { 2: '자료의 변화를 표로 정리해 설명했다' } };

  it('되읽기가 부자연스럽다 하고 재생성이 계속 형식 오류여도 호출은 상한 이하, 첫 후보를 쓰고 경고', async () => {
    addKey({ name: '학교', value: FAKE_ANT_KEY, kind: 'anthropic' });
    const f = mockFetch((req) => {
      const body = JSON.stringify(req.body);
      if (body.includes('natural')) return ok({ natural: false, issues: ['어색함'] });
      if (f.calls.length > 1) return ok({ wrong: true });
      return pair('자료의 변화를 표로 정리해 설명함.', '표로 정리한 자료의 변화를 풀어냄.');
    });
    const out = await makeRealAi({ fetch: f.fetch, sleep: noSleep }).sentencePair(args(vs));
    expect(f.calls.length).toBeLessThanOrEqual(PAIR_CALL_BUDGET);
    expect(callsOf(out)).toBeLessThanOrEqual(PAIR_CALL_BUDGET);
    expect(out).toEqual(['자료의 변화를 표로 정리해 설명함.', '표로 정리한 자료의 변화를 풀어냄.']);
    expect(warningsOf(out).join()).toContain('다시 쓰는 데 실패');
  });
  it('되읽기 자체가 실패해도 첫 후보를 쓰고 경고', async () => {
    addKey({ name: '학교', value: FAKE_ANT_KEY, kind: 'anthropic' });
    const f = mockFetch((req) => {
      const body = JSON.stringify(req.body);
      if (body.includes('natural')) return ok({ wrong: true });
      return pair('자료의 변화를 표로 정리해 설명함.', '표로 정리한 자료의 변화를 풀어냄.');
    });
    const out = await makeRealAi({ fetch: f.fetch, sleep: noSleep }).sentencePair(args(vs));
    expect(f.calls.length).toBeLessThanOrEqual(PAIR_CALL_BUDGET);
    expect(warningsOf(out).join()).toContain('되읽기 검토에 실패');
  });
});

describe('5. 「문제 없음」 판별은 앞에 문제를 가리키는 말이 있으면 남김', () => {
  it('「정도를 올려 썼으나 문장은 적절함」은 진짜 지적(남김)', () => {
    expect(isNonIssueReason('정도를 올려 썼으나 문장은 적절함')).toBe(false);
    expect(isNonIssueReason('부풀림: 응답에 없는 정도어지만 문제가 되지 않음')).toBe(false);
  });
  it('처음부터 「문제 없음」뿐이면 제외', () => {
    expect(isNonIssueReason('응답과 일치하므로 문제 없음')).toBe(true);
    expect(isNonIssueReason('근거와 일치함')).toBe(true);
  });
});

describe('6. 지금 초안에서 인용을 못 찾으면 quoteFound=false, 상태는 open 유지', () => {
  it('반영 완료로 단정하지 않음', () => {
    const issue: { quote: string; message: string; status?: 'open' | 'applied' | 'dismissed'; quoteFound?: boolean } = { quote: '깊이 탐구함', message: '부풀림: 응답보다 정도가 큼' };
    const [r] = reconcileReviewIssues([issue], '산화 반응을 관찰하고 정리함.');
    expect(r!.quoteFound).toBe(false);
    expect(r!.status).toBe('open');
  });
});
