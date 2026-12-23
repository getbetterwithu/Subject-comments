// 접수42: 전체 초안 만들기 — 진행 수(학생 n/m명), 한 학생이 오류여도 나머지는 계속, AI를 못 부를 때만 멈춤. 지어낸 학생만 씀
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
import { setRealAi, setMock, type AiTasks } from '../../src/app/ai';
import {
  runBatch, batchTargets, batchOf,
  setPolishRunner,
} from '../../src/app/workLogic';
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

function stubAi(draftImpl: AiTasks['draft']): AiTasks {
  return {
    keywords: async () => [],
    virtualStudents: async () => [],
    sentencePair: async () => ['a', 'b'],
    styleGuide: async () => '',
    draft: draftImpl,
    review: async () => [],
  } as unknown as AiTasks;
}

/** 같은 답을 가진 학생 n명(줄 번호 0..n-1) */
function classOf(n: number): Work {
  const w = makeWork();
  const first = w.survey!.detected.students[0]!;
  w.survey!.detected.students = Array.from({ length: n }, (_, row) => ({ ...first, row, studentId: String(10101 + row), name: `학생${'가나다라마바사'[row] ?? row}` }));
  return w;
}

const DRAFT = '철이 산소와 결합해 녹스는 산화 반응을 관찰하고 전자 이동 원리를 표로 정리함.';

describe('전체 초안 만들기(접수42)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    setMock(false);
    setPolishRunner(null);
  });
  afterEach(() => {
    setPolishRunner(null);
    setRealAi(null);
  });

  it('한 학생이 오류여도 나머지 학생은 끝까지 쓰고, 진행 수는 0에서 m까지 하나씩 오름', async () => {
    const w = classOf(6);
    const seen: number[] = [];
    let n = 0;
    setRealAi(stubAi(async () => {
      seen.push(batchOf(w).done);
      // 세 번째로 부른 학생만 형식이 틀린 답으로 실패
      if (++n === 3) throw new Error('AI 답의 형식이 맞지 않습니다');
      return { enough: true, comps: [], picked: [], draft: DRAFT };
    }));
    expect(batchTargets(w)).toEqual([0, 1, 2, 3, 4, 5]);
    const run = runBatch('subj', w);
    expect(batchOf(w)).toMatchObject({ running: true, done: 0, total: 6, failed: 0 });
    await run;
    const b = batchOf(w);
    expect(b).toMatchObject({ running: false, done: 6, total: 6, failed: 1 });
    expect(b.stopped).toBeFalsy();
    const rows = w.survey!.detected.students.map((s) => w.students[String(s.row)]!);
    expect(rows.filter((st) => st.draft === DRAFT)).toHaveLength(5);
    const bad = rows.filter((st) => !st.draft);
    expect(bad).toHaveLength(1);
    expect(bad[0]).toMatchObject({ status: '오류' });
    expect(bad[0]!.error).toContain('형식');
    // 부를 때 본 진행 수는 0..m-1 안이고 줄어들지 않음
    expect(seen.every((x) => x >= 0 && x < 6)).toBe(true);
    expect([...seen].sort((a, c) => a - c)).toEqual(seen);
    // 오류 난 학생 한 명만 다시 대상에 남음
    expect(batchTargets(w)).toHaveLength(1);
  });

  it('AI를 더 부를 수 없으면(사용량 다 씀) 남은 학생은 부르지 않고 멈췄다고 남김', async () => {
    const w = classOf(8);
    let calls = 0;
    setRealAi(stubAi(async () => {
      calls++;
      throw new Error('GPT 사용량을 다 썼습니다. 사용량이 풀린 뒤에 이어서 쓰면 됩니다.');
    }));
    await runBatch('subj', w);
    const b = batchOf(w);
    expect(calls).toBeLessThanOrEqual(3);
    expect(b.stopped).toBe(true);
    expect(b.done).toBe(calls);
    expect(b.failed).toBe(calls);
    expect(b.done).toBeLessThan(b.total);
    // 다음에 누르면 다시 시작하고 멈춤 표시는 지워짐
    setRealAi(stubAi(async () => ({ enough: true, comps: [], picked: [], draft: DRAFT })));
    await runBatch('subj', w);
    expect(batchOf(w).stopped).toBeFalsy();
    expect(Object.values(w.students).filter((st) => st.draft === DRAFT)).toHaveLength(8);
  });
});
