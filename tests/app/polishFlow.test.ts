// 교정 단계 배선 확인(가짜 AI·가짜 fetch만 사용, 실제 API 키 호출 없음)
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
import { setRealAi, setMock, noteCalls, type AiTasks } from '../../src/app/ai';
import {
  runDraft, runBatch, batchTargets,
  setPolishRunner,
  polishMetaOf,
  MAX_AI_CALLS_PER_STUDENT,
  DRAFT_CALL_BUDGET,
  REVIEW_CALL_BUDGET,
  POLISH_CALL_BUDGET,
  type PolishRunner,
} from '../../src/app/workLogic';
import { makePolishRunner } from '../../src/app/realAi';
import { addKey, clearKeys } from '../../src/app/keyStore';
import { resetSettingsCache } from '../../src/app/settings';
import { mockFetch, anthropicMessage, FAKE_ANT_KEY } from '../ai/helpers';
import type { Work } from '../../src/types';

function makeWork(): Work {
  const w = emptyWork();
  w.survey = {
    fileName: 'sample.xlsx',
    table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '탐구 내용'], rows: [['10101', '학생가', '철이 녹스는 산화 반응을 실험으로 관찰하고 원리를 정리함']] },
    detected: {
      columns: [],
      questions: [{ no: 1, col: 2, title: '탐구 내용', short: false }],
      students: [{ row: 0, studentId: '10101', name: '학생가', answers: { 1: '철이 녹스는 산화 반응을 실험으로 관찰하고 원리를 정리함' } }],
      missingIdentity: false,
    },
    useQuestions: [1],
    title: '통합과학',
    common: true,
    firstSemester: '',
  };
  return w;
}

function stubAi(draftImpl: AiTasks['draft'], reviewImpl: AiTasks['review']): AiTasks {
  return {
    keywords: async () => [],
    virtualStudents: async () => [],
    sentencePair: async () => ['a', 'b'],
    styleGuide: async () => '',
    columnRoles: async ({ detected }) => detected,
    draft: draftImpl,
    review: reviewImpl,
  };
}

describe('교정 단계 연결(workLogic + realAi)', () => {
  beforeEach(() => {
    clearKeys();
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

  it('한도에서 배치를 멈추고 기존 초안과 다시 할 대상을 보존함', async () => {
    const w = makeWork();
    const first = w.survey!.detected.students[0];
    w.survey!.detected.students = Array.from({length:9}, (_,row) => ({...first,row,name:'학생 '+row}));
    student(w,0).draft='이미 저장된 초안';
    let calls=0;
    setRealAi(stubAi(async () => { calls++; throw new Error('GPT 사용량을 다 썼습니다. 사용량이 풀린 뒤에 이어서 쓰면 됩니다.'); }, async () => []));
    await runBatch('subj',w);
    expect(calls).toBeGreaterThan(0);
    expect(calls).toBeLessThanOrEqual(3);
    expect(student(w,0).draft).toBe('이미 저장된 초안');
    expect(batchTargets(w)).toEqual([1,2,3,4,5,6,7,8]);
  });

  it('새 한도 안내 문구(「이 AI는 … 쓸 수 없습니다」)에서도 배치를 멈춤', async () => {
    const w = makeWork();
    const first = w.survey!.detected.students[0];
    w.survey!.detected.students = Array.from({length:9}, (_,row) => ({...first,row,name:'학생 '+row}));
    let calls=0;
    setRealAi(stubAi(async () => { calls++; throw new Error('이 AI는 17시 46분(23일)까지 쓸 수 없습니다. 다른 AI로 바꿔 주세요.'); }, async () => []));
    await runBatch('subj',w);
    expect(calls).toBeGreaterThan(0);
    expect(calls).toBeLessThanOrEqual(3);
  });

  it('코드·검수 지적이 0건이면 교정을 호출하지 않음', async () => {
    const w = makeWork();
    const cleanDraft = '철이 산소와 결합해 녹스는 산화 반응을 관찰하고 전자 이동 원리를 표로 정리함.';
    const polishSpy = vi.fn<PolishRunner>();
    setRealAi(
      stubAi(
        async () => ({ enough: true, comps: [], picked: [], draft: cleanDraft }),
        async () => [],
      ),
    );
    setPolishRunner(polishSpy);

    const ok = await runDraft('subj', w, 0);
    expect(ok).toBe(true);
    expect(polishSpy).not.toHaveBeenCalled();
    expect(student(w, 0).draft).toBe(cleanDraft);
    expect(polishMetaOf(w, 0)?.callsUsed).toBe(2);
    expect(polishMetaOf(w, 0)?.applied).toBe(false);
  });

  it('검수 지적이 있으면 경량 모델로 교정을 1회 실행하고 prevDraft·변경 표시 데이터를 남김', async () => {
    addKey({ name: '학교', value: FAKE_ANT_KEY, kind: 'anthropic' });
    const w = makeWork();
    const initial = '철이 산소와 결합해 녹스는 산화 반응을 깊이 관찰하고 전자 이동 원리를 표로 정리함.';
    const fixed = '철이 산소와 결합해 녹스는 산화 반응을 관찰하고 전자 이동 원리를 표로 정리함.';
    const f = mockFetch([
      {
        status: 200,
        body: anthropicMessage(
          JSON.stringify({
            polished: fixed,
            changes: [{ before: '깊이 관찰하고', after: '관찰하고', reason: '응답에 없는 정도어 제거' }],
            factSuspects: [],
            unresolved: [],
          }),
        ),
      },
    ]);
    setRealAi(
      stubAi(
        async () => ({ enough: true, comps: [], picked: [], draft: initial }),
        async () => [{ stage: 3, quote: '깊이 관찰하고', message: '부풀림: 정도어 제거' }],
      ),
    );
    setPolishRunner(makePolishRunner({ fetch: f.fetch, sleep: async () => {} }));

    const ok = await runDraft('subj', w, 0);
    expect(ok).toBe(true);
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]!.body.model).toBe('claude-sonnet-5-5');
    expect(student(w, 0).draft).toBe(fixed);
    expect(student(w, 0).prevDraft).toBe(initial);
    const meta = polishMetaOf(w, 0);
    expect(meta?.applied).toBe(true);
    expect(meta?.changes).toHaveLength(1);
    // 초안 1 + 검수 1 + 교정 1 + 고친 초안 재검수 1(7-6)
    expect(meta?.callsUsed).toBe(4);
  });

  it('2차 코드 검사 위반이 남으면 원문을 유지하고 교사 표시용 경고 데이터를 남김', async () => {
    const w = makeWork();
    const initial = '철이 산소와 결합해 녹스는 산화 반응을 관찰하고 원리를 표로 정리함.';
    setRealAi(
      stubAi(
        async () => ({ enough: true, comps: [], picked: [], draft: initial }),
        async () => [{ stage: 3, quote: '표로 정리함', message: '부풀림: 표 작성 근거 없음' }],
      ),
    );
    setPolishRunner(async () => ({
      polished: '올겨울 철이 산소와 결합해 녹스는 산화 반응을 관찰하고 원리를 정리함.',
      changes: [{ before: '표로 정리함', after: '정리함', reason: '근거 맞춤' }],
      factSuspects: [{ quote: '산화 반응', reason: '교사 확인 예시' }],
      unresolved: [],
    }));

    await runDraft('subj', w, 0);
    expect(student(w, 0).draft).toBe(initial);
    const meta = polishMetaOf(w, 0);
    expect(meta?.applied).toBe(false);
    expect(meta?.remainingBlocks.some((b) => b.includes('relative-time'))).toBe(true);
    expect(meta?.factSuspects).toHaveLength(1);
  });

  it('학생당 호출 수 상한(MAX_AI_CALLS_PER_STUDENT)에 도달하면 교정을 더 부르지 않고 경고만 남김', async () => {
    const w = makeWork();
    // 앱 단계 재시도는 코드 검사(check.ts) 위반일 때만(문장 품질 block은 초안 작업 안에서 이미 다시 씀): 명사형 어미가 아닌 끝
    const badDraft = '올겨울 철이 녹스는 현상을 처음에는 어렵게 느꼈다.';
    const draftSpy = vi.fn(async () => ({ enough: true, comps: [], picked: [], draft: badDraft }));
    // 검수가 형식 오류로 예산(REVIEW_CALL_BUDGET)을 넘겨 부른 경우를 흉내: 남은 예산이 교정 한 번에 모자람
    const reviewSpy = vi.fn(async () => noteCalls([{ stage: 3 as const, quote: '올겨울', message: '응답에 없음: 시점 근거 없음' }], MAX_AI_CALLS_PER_STUDENT - DRAFT_CALL_BUDGET - 1));
    const polishSpy = vi.fn<PolishRunner>();

    setRealAi(stubAi(draftSpy, reviewSpy));
    setPolishRunner(polishSpy);

    await runDraft('subj', w, 0);
    // 초안 예산(DRAFT_CALL_BUDGET)까지 바깥 재시도 → 검수 → 남은 예산이 교정 예산보다 적어 교정 생략
    expect(draftSpy).toHaveBeenCalledTimes(DRAFT_CALL_BUDGET);
    expect(reviewSpy).toHaveBeenCalledTimes(1);
    expect(polishSpy).not.toHaveBeenCalled();
    const meta = polishMetaOf(w, 0);
    expect(meta?.callsUsed).toBe(MAX_AI_CALLS_PER_STUDENT - 1);
    expect(meta!.callsUsed + POLISH_CALL_BUDGET).toBeGreaterThan(MAX_AI_CALLS_PER_STUDENT);
    expect(meta?.capped).toBe(true);
    expect(meta?.remainingBlocks.length).toBeGreaterThan(0);
  });
});
