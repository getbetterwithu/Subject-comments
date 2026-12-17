// 통합(초안 쓰기 + 문장 품질·교정): block 사유가 초안 재시도에 들어감, 경고·교정 기록이 작업 파일에 저장·복원됨, 예전 작업 파일 호환.
// 문장은 모두 합성이며 실제 AI를 부르지 않는다(가짜 프로바이더·가짜 AI = 배선만 확인).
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

import { draftTask, runTask, validateSchema, type DraftInput, type GenerateJSONParams, type Provider } from '../../src/ai';
import { emptyState, exportJson, importJson, replaceState, state, student } from '../../src/app/store';
import { setRealAi, setMock, type AiTasks } from '../../src/app/ai';
import { runDraft, setPolishRunner, polishMetaOf, type PolishMeta } from '../../src/app/workLogic';
import { resetSettingsCache } from '../../src/app/settings';
import { clearKeys } from '../../src/app/keyStore';

function seqProvider(replies: unknown[]): Provider & { calls: GenerateJSONParams[] } {
  const calls: GenerateJSONParams[] = [];
  return {
    id: 'anthropic',
    model: 'fake',
    calls,
    async generateJSON<T>(params: GenerateJSONParams) {
      calls.push(params);
      const data = replies[Math.min(calls.length - 1, replies.length - 1)];
      const errs = validateSchema(params.schema, data);
      if (errs.length) throw new Error(errs.join('; '));
      return { data: data as T, usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 }, model: 'fake' };
    },
  };
}

const ANSWER = '자석 주위에 철가루를 뿌려 자기장 모양을 관찰했다';
const input: DraftInput = {
  mode: 'subject', subjectName: '통합과학',
  questions: [{ no: 1, text: '기억에 남는 활동은?' }],
  student: { label: '학생 A', answers: [{ no: 1, text: ANSWER }] },
  competencyOrder: ['관찰력'], styleGuide: '', targetBytes: 600, maxBytes: 900,
};
const draftOut = (text: string) => ({
  status: 'ok',
  evidencedCompetencies: [{ name: '관찰력', reason: '자기장 모양을 관찰함', questionNos: [1] }],
  selected: ['관찰력'],
  sentences: [{ text, questionNos: [1], evidence: '자기장 모양을 관찰했다' }],
  insufficientReason: '',
  compliance: [],
});

describe('초안 작업 안의 문장 품질 연결', () => {
  it('block 사유(상대 시간어)가 다시 쓰기 요청에 문장 번호·규칙 ID와 함께 들어감', async () => {
    const p = seqProvider([draftOut('올겨울 철가루로 자기장 모양을 관찰함.'), draftOut('철가루로 자기장 모양을 관찰함.')]);
    const res = await runTask(p, draftTask, input);
    expect(p.calls).toHaveLength(2);
    expect(p.calls[1]!.user).toContain('relative-time');
    expect(p.calls[1]!.user).toContain('문장 1');
    expect(res.data.sentences[0]!.text).toBe('철가루로 자기장 모양을 관찰함.');
  });

  it('다시 써도 block이 남으면 초안은 받고 사유를 warnings에 담음(최대 2회 재시도)', async () => {
    const p = seqProvider([draftOut('올겨울 철가루로 자기장 모양을 관찰함.')]);
    const res = await runTask(p, draftTask, input);
    expect(p.calls).toHaveLength(3);
    expect(res.warnings.some((x) => x.includes('relative-time'))).toBe(true);
  });
});

const LONG = '철이 녹스는 산화 반응을 실험으로 관찰하고 원리를 정리함';

function setupWork() {
  const s = emptyState();
  s.works.subj.survey = {
    fileName: 'sample.xlsx',
    table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '활동'], rows: [['10101', '학생가', LONG]] },
    detected: {
      columns: [],
      questions: [{ no: 1, col: 2, title: '활동', short: false }],
      students: [{ row: 0, studentId: '10101', name: '학생가', answers: { 1: LONG } }],
      missingIdentity: false,
    },
    useQuestions: [1],
    title: '통합과학',
    common: true,
    firstSemester: '',
  };
  replaceState(s);
  return state().works.subj;
}

function stubAi(draft: AiTasks['draft']): AiTasks {
  return {
    keywords: async () => [],
    virtualStudents: async () => [],
    sentencePair: async () => ['a', 'b'],
    styleGuide: async () => '',
    columnRoles: async ({ detected }) => detected,
    draft,
    review: async () => [],
  };
}

describe('경고·교정 기록의 저장과 복원', () => {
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

  it('초안 경고(warn)가 학생 작업에 저장되고 작업 파일 내보내기·올리기 뒤에도 남음', async () => {
    const w = setupWork();
    setRealAi(stubAi(async () => ({ enough: true, comps: [], picked: [], draft: '철가루로 자기장 모양을 관찰함.', warnings: ['문장 1: 경고 예시'] })));
    await runDraft('subj', w, 0);
    expect(student(w, 0).draftWarnings).toEqual(['문장 1: 경고 예시']);
    const meta = polishMetaOf(w, 0);
    expect(meta).toBeDefined();

    const text = exportJson();
    replaceState(emptyState());
    importJson(text);
    const w2 = state().works.subj;
    expect(w2.students['0']!.draftWarnings).toEqual(['문장 1: 경고 예시']);
    expect(polishMetaOf(w2, 0)).toEqual(meta);
  });

  it('교정 기록(applied·바뀐 곳)이 저장·복원됨', () => {
    const w = setupWork();
    const meta: PolishMeta = {
      originalDraft: '가.', polishedDraft: '나.', applied: true,
      changes: [{ before: '가', after: '나', reason: '예시' }], factSuspects: [], qualityWarnings: [],
      remainingBlocks: [], unresolved: [], callsUsed: 3, capped: false,
    };
    student(w, 0).polishMeta = meta;
    const text = exportJson();
    replaceState(emptyState());
    importJson(text);
    expect(polishMetaOf(state().works.subj, 0)).toEqual(meta);
  });

  it('예전 작업 파일(두 필드 없음)도 열리고 필드는 비어 있음', () => {
    const w = setupWork();
    student(w, 0).draft = '예전 초안임.';
    const old = JSON.parse(exportJson());
    delete old.works.subj.students['0'].draftWarnings;
    delete old.works.subj.students['0'].polishMeta;
    importJson(JSON.stringify(old));
    const st = state().works.subj.students['0']!;
    expect(st.draft).toBe('예전 초안임.');
    expect(st.draftWarnings).toBeUndefined();
    expect(st.polishMeta).toBeUndefined();
  });

  it('모양이 깨진 교정 기록은 버리고 파일은 열림', () => {
    const w = setupWork();
    student(w, 0).draft = '초안임.';
    const bad = JSON.parse(exportJson());
    bad.works.subj.students['0'].polishMeta = { originalDraft: 1 };
    bad.works.subj.students['0'].draftWarnings = [1, '남는 경고'];
    importJson(JSON.stringify(bad));
    const st = state().works.subj.students['0']!;
    expect(st.polishMeta).toBeUndefined();
    expect(st.draftWarnings).toEqual(['남는 경고']);
  });
});
