// 학생당 AI 호출 상한: 초안 안쪽 재시도·검수·교정 안쪽 재시도까지 실제 프로바이더 호출 수로 센다(가짜 fetch, 합성 문장).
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

import { emptyWork } from '../../src/app/store';
import { setRealAi, setMock } from '../../src/app/ai';
import {
  runDraft, setPolishRunner, polishMetaOf,
  MAX_AI_CALLS_PER_STUDENT, MAX_FIX_ROUNDS, DRAFT_CALL_BUDGET, REVIEW_CALL_BUDGET, POLISH_CALL_BUDGET,
} from '../../src/app/workLogic';
import { makePolishRunner, makeRealAi } from '../../src/app/realAi';
import { addKey, clearKeys } from '../../src/app/keyStore';
import { resetSettingsCache } from '../../src/app/settings';
import { maxAttempts, draftTask, reviewTask } from '../../src/ai';
import { polishTask } from '../../src/ai/tasks/polish';
import { mockFetch, anthropicMessage, FAKE_ANT_KEY } from '../ai/helpers';
import type { Work } from '../../src/types';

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
    useQuestions: [1],
    title: '통합과학',
    common: true,
    firstSemester: '',
  };
  return w;
}

const ok = (data: unknown) => ({ status: 200, body: anthropicMessage(JSON.stringify(data)) });

describe('학생당 AI 호출 예산', () => {
  beforeEach(() => {
    clearKeys();
    localStorage.clear();
    sessionStorage.clear();
    resetSettingsCache();
    setMock(false);
  });
  afterEach(() => {
    setPolishRunner(null);
    setRealAi(null);
  });

  it('상한은 초안 + 첫 검수 + 자동 수정 횟수 × (교정 + 재검수)(작업 재시도 설정에서 계산)', () => {
    expect(DRAFT_CALL_BUDGET).toBe(maxAttempts(draftTask));
    expect(REVIEW_CALL_BUDGET).toBe(maxAttempts(reviewTask));
    expect(POLISH_CALL_BUDGET).toBe(maxAttempts(polishTask));
    expect(MAX_FIX_ROUNDS).toBeGreaterThanOrEqual(1);
    expect(MAX_AI_CALLS_PER_STUDENT).toBe(DRAFT_CALL_BUDGET + REVIEW_CALL_BUDGET + MAX_FIX_ROUNDS * (POLISH_CALL_BUDGET + REVIEW_CALL_BUDGET));
  });

  it('최악 경로(초안이 매번 걸림·코드 검사 위반 남음·교정이 매번 형식 오류)에서도 실제 호출 수가 상한 이하', async () => {
    addKey({ name: '학교', value: FAKE_ANT_KEY, kind: 'anthropic' });
    const badDraft = {
      status: 'ok',
      evidencedCompetencies: [],
      selected: [],
      // 상대 시간어(문장 품질 block) + 명사형 어미 아님(코드 검사 위반) → 안쪽·바깥 재시도를 모두 부름
      sentences: [{ text: '올겨울 철이 녹스는 산화 반응을 실험으로 관찰했다.', questionNos: [1], evidence: '철이 녹스는 산화 반응을 실험으로 관찰' }],
      insufficientReason: '',
      compliance: [],
    };
    const review = { violations: [], evidenceIssues: [{ type: 'not_in_response', quote: '올겨울', reason: '시점 근거 없음', suggestion: '' }] };
    const f = mockFetch((req) => {
      const sys = JSON.stringify(req.body);
      if (sys.includes('초안 교정')) return ok({ wrong: true }); // 교정: 매번 형식 오류
      if (sys.includes('초안 검수')) return ok(review);
      return ok(badDraft);
    });
    const deps = { fetch: f.fetch, sleep: async () => {} };
    setRealAi(makeRealAi(deps));
    setPolishRunner(makePolishRunner(deps));

    const w = makeWork();
    await runDraft('subj', w, 0);
    expect(f.calls.length).toBeLessThanOrEqual(MAX_AI_CALLS_PER_STUDENT);
    const meta = polishMetaOf(w, 0);
    expect(meta?.callsUsed).toBeLessThanOrEqual(MAX_AI_CALLS_PER_STUDENT);
    // 초안 단계는 초안 예산을 넘지 않음(바깥 재시도가 안쪽 재시도를 중복하지 않음)
    const draftCalls = f.calls.filter((c) => !JSON.stringify(c.body).includes('초안 교정') && !JSON.stringify(c.body).includes('초안 검수')).length;
    expect(draftCalls).toBeLessThanOrEqual(DRAFT_CALL_BUDGET);
  });
});
