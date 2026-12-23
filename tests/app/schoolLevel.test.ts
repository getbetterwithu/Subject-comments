// 280: 「중학교」 토글과 학번의 학년이 AI 호출까지 가는지, 첫 말투 미리보기가 올린 응답을 쓰는지. 가짜 fetch만 씀(네트워크 없음)
import { beforeEach, describe, expect, it, vi } from 'vitest';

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
import { makeRealAi, forgetGeminiChoices } from '../../src/app/realAi';
import { addKey, clearKeys } from '../../src/app/keyStore';
import { resetSettingsCache } from '../../src/app/settings';
import { setMock } from '../../src/app/ai';
import { emptyState, replaceState, state } from '../../src/app/store';
import { schoolOf } from '../../src/app/schoolInfo';
import { previewActivities, previewMaterial } from '../../src/app/toneFlow';
import { mockFetch, anthropicMessage, FAKE_ANT_KEY } from '../ai/helpers';
import type { Work } from '../../src/types';
import type { ToneDecision } from '../../src/ai/tasks/tone';

const noSleep = async () => {};
const ok = (data: unknown) => ({ status: 200, body: anthropicMessage(JSON.stringify(data)) });
const tone: ToneDecision = { version: 1, rules: [], undecided: [], summary: '', requests: [], samples: [], rejected: [] };

const A1 = '1부터 50까지 수를 적고 2, 3, 5, 7의 배수를 지워 가며 소수를 찾았다';
const A2 = '음수끼리 곱하면 왜 양수가 되는지 수직선으로 설명해 보았다';

/** 중1 수학 설문(학번 101xx). level을 비우면 280 이전 저장본 */
function survey(level: 'middle' | 'high' | undefined, ids = ['10101', '10102', '10103']): NonNullable<Work['survey']> {
  const students = ids.map((studentId, i) => ({ row: i, studentId, name: `가나${'다라마'[i]}`, answers: { 1: i === 0 ? A1 : '잘 모르겠음', 2: i === 0 ? A2 : '' } }));
  return {
    fileName: 's.xlsx',
    table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '활동', '배운 점'], rows: students.map((s) => [s.studentId, s.name, s.answers[1], s.answers[2]]) },
    detected: { columns: [], questions: [{ no: 1, col: 2, title: '활동', short: false }, { no: 2, col: 3, title: '배운 점', short: false }], students, missingIdentity: false },
    useQuestions: [1, 2], title: '수학', common: false, firstSemester: '', ...(level ? { level } : {}),
  } as never;
}

function setSubj(level: 'middle' | 'high' | undefined, ids?: string[]): Work {
  replaceState(emptyState(true));
  const w = state().works.subj;
  w.survey = survey(level, ids);
  w.activities = ['발표', '보고서 제출', '소수 찾기 활동'];
  state().tab = 'subj';
  return w;
}

describe('작업에서 학교급·학년 읽기', () => {
  it('「중학교」 토글과 학번의 학년', () => {
    expect(schoolOf(setSubj('middle'))).toEqual({ level: 'middle', grade: 1 });
    expect(schoolOf(setSubj('high', ['20101', '20102']))).toEqual({ level: 'high', grade: 2 });
  });
  it('학년이 섞였으면 학교급만, 학교급을 모르면 없음', () => {
    expect(schoolOf(setSubj('middle', ['10101', '10102', '20101', '20102', '30101', '30102']))).toEqual({ level: 'middle' });
    expect(schoolOf(setSubj(undefined))).toBeUndefined();
    expect(schoolOf(undefined)).toBeUndefined();
  });
});

describe('첫 말투 미리보기의 담을 사실', () => {
  it('답이 가장 많은 학생 한 명의 답을 씀(짧은 답은 뺌)', () => {
    expect(previewMaterial(setSubj('middle'))).toEqual([A1, A2]);
  });
  it('응답이 없으면 비고, 활동은 기본 수단을 뺀 것만', () => {
    const w = setSubj('middle');
    expect(previewActivities('subj', w)).toEqual(['소수 찾기 활동']);
    w.survey = null;
    expect(previewMaterial(w)).toEqual([]);
  });
});

describe('실제 AI 호출에 학교급이 들어감', () => {
  beforeEach(() => {
    clearKeys();
    localStorage.clear();
    sessionStorage.clear();
    resetSettingsCache();
    forgetGeminiChoices();
    setMock(false);
  });

  it('중1 수학 미리보기: 중학교 기재요령, 「중학교 1학년」, 고른 활동이 지시문에 들어감', async () => {
    setSubj('middle');
    addKey({ name: '학교', value: FAKE_ANT_KEY, kind: 'anthropic' });
    const f = mockFetch([ok({ sentences: ['1부터 50까지 수에서 배수를 지워 가며 소수를 찾아냄.'] })]);
    await makeRealAi({ fetch: f.fetch, sleep: noSleep }).tonePreview!({ kind: 'subj', tone, material: [], activities: ['소수 찾기 활동'] });
    const sent = JSON.stringify(f.calls[0]!.body);
    expect(sent).toContain('학교생활기록부 기재요령 발췌(중학교)');
    expect(sent).not.toContain('기재요령(고등학교)');
    expect(sent).toContain('(과목: 수학, 중학교 1학년)');
    expect(sent).toContain('중학교 1학년 학생이 배우는 중학교 교육과정 안에서만');
    expect(sent).toContain('- 소수 찾기 활동');
  });

  it('학교급을 모르는 옛 작업은 예전 고정 문서 그대로', async () => {
    setSubj(undefined);
    addKey({ name: '학교', value: FAKE_ANT_KEY, kind: 'anthropic' });
    const f = mockFetch([ok({ sentences: ['소수를 찾아냄.'] })]);
    await makeRealAi({ fetch: f.fetch, sleep: noSleep }).tonePreview!({ kind: 'subj', tone, material: ['소수를 찾음'] });
    const sent = JSON.stringify(f.calls[0]!.body);
    expect(sent).toContain('기재요령(고등학교)');
    expect(sent).toContain('(과목: 수학)');
  });

  it('초안도 선생님이 넘긴 학교급을 먼저 따름', async () => {
    setSubj(undefined);
    addKey({ name: '학교', value: FAKE_ANT_KEY, kind: 'anthropic' });
    const f = mockFetch([ok({ status: 'insufficient', evidencedCompetencies: [], selected: [], sentences: [], insufficientReason: '응답이 비었음', compliance: [] })]);
    await makeRealAi({ fetch: f.fetch, sleep: noSleep }).draft({
      kind: 'subj', title: '수학', questions: [{ no: 1, title: '활동' }], student: { label: '학생 A', answers: { 1: A1 } }, order: ['탐구'], styleGuide: '',
      targetBytes: 750, limitBytes: 825, samples: [], requests: [], instructions: [], school: { level: 'middle', grade: 1 },
    });
    const sent = JSON.stringify(f.calls[0]!.body);
    expect(sent).toContain('학교생활기록부 기재요령 발췌(중학교)');
    expect(sent).toContain('(과목: 수학, 중학교 1학년)');
  });
});
