/** 실제 AI가 개수를 어기거나 새 형식 키를 넣었을 때 */
import { describe, expect, it } from 'vitest';
import { decodeStructured } from '../../src/ai/providers/common';
import { detectProvider } from '../../src/ai/providers/detect';
import { redactSecrets } from '../../src/ai/errors';
import { keywordsSchema, keywordsTask, runTask, surveyKeywordsTask, type KeywordCandidate, type KeywordsInput } from '../../src/ai/tasks';
import { AiError } from '../../src/ai/errors';
import type { GenerateJSONParams, Provider } from '../../src/ai/types';

const one = (i: number) => ({ id: i + 1, action: `행동${i}`, criterion: `기준${i}`, name: `역량${i}`, description: 'd', coreCompetency: '공동체 역량', examples: [{ student: '학생 A', questionNo: 1, quote: '실험' }] });
const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

describe('Gemini 새 키(AQ.)', () => {
  it('Gemini 키로 알아봄', () => {
    expect(detectProvider(' AQ.Ab8RN6TESTONLYxxxxxxxxxxxxxxxx ')).toEqual({ provider: 'gemini', ready: true });
  });
  it('오류 문구에서 가림', () => {
    expect(redactSecrets('key AQ.Ab8RN6TESTONLYxxxxxxxx9999 bad')).not.toContain('TESTONLY');
  });
});

describe('개수를 어긴 응답', () => {
  it('역량은 모두 보존하고 예시만 제한(역량 17개, 예 4개)', () => {
    const many = Array.from({ length: 17 }, (_, i) => one(i));
    many[0]!.examples = Array.from({ length: 4 }, () => ({ student: '학생 A', questionNo: 1, quote: '실험' }));
    const out = decodeStructured<{ candidates: unknown[] }>(JSON.stringify({ candidates: many }), keywordsSchema);
    expect(out.candidates.length).toBe(17);
    expect((out.candidates[0] as { examples: unknown[] }).examples.length).toBe(3);
  });

  it('모양이 안 맞으면 이유를 알려 한 번 더 받음', async () => {
    const users: string[] = [];
    let n = 0;
    const p: Provider = {
      id: 'anthropic',
      model: 'fake',
      async generateJSON<T>(params: GenerateJSONParams) {
        users.push(params.user);
        n += 1;
        const data = n === 1 ? { candidates: [{ ...one(0), examples: [] }] } : { candidates: Array.from({ length: 16 }, (_, i) => one(i)) };
        return { data: decodeStructured<T>(JSON.stringify(data), params.schema), usage, model: 'fake' };
      },
    };
    const students = [{ label: '학생 A', answers: [{ no: 1, text: '실험함' }] }];
    const res = await runTask(p, keywordsTask, { mode: 'subject', subjectName: '통합과학', questions: [{ no: 1, text: '활동' }], students } as never);
    expect(res.data.candidates.length).toBe(16);
    expect(n).toBe(2);
    expect(users[1]).toContain('최소 1개');
  });

  it('두 번 다 안 맞으면 오류', async () => {
    const p: Provider = {
      id: 'anthropic',
      model: 'fake',
      async generateJSON<T>(params: GenerateJSONParams) {
        return { data: decodeStructured<T>(JSON.stringify({ candidates: [{ ...one(0), examples: [] }] }), params.schema), usage, model: 'fake' };
      },
    };
    const err = await runTask(p, keywordsTask, { mode: 'subject', subjectName: '통합과학', questions: [{ no: 1, text: '활동' }], students: [{ label: '학생 A', answers: [{ no: 1, text: 'x' }] }] } as never).catch((e) => e);
    expect(err).toBeInstanceOf(AiError);
    expect((err as AiError).kind).toBe('schema');
  });
});

describe('설문별 후보 검증', () => {
  const input: KeywordsInput = { mode: 'subject', subjectName: '과학', questions: [{ no: 1, text: '활동' }],
    students: [{ label: '학생 A', answers: [{ no: 1, text: '자료를 비교하고 원인을 설명하고 실험을 설계함' }] }] };
  const valid = ['비교', '설명', '설계'].map((action, i): KeywordCandidate => ({
    ...one(i), action, criterion: action + ' 근거', coreCompetency: '공동체 역량',
    examples: [{ student: '학생 A', questionNo: 1, quote: action }],
  }));
  it.each([1, 2, 3])('상위 분류가 같아도 행동이 다른 %i개 허용', (n) => {
    expect(keywordsTask.check!({ candidates: valid.slice(0, n) }, input)).toEqual([]);
  });
  it.each([
    { id: 1 }, { id: 999 }, { action: '비 교함', criterion: '비교 근거' },
    { examples: [{ student: '학생 A', questionNo: 1, quote: '발표' }] },
    { examples: [{ student: '학생 A', questionNo: 9, quote: '설명' }] },
  ])('잘못된 후보 차단 %o', (bad) => {
    expect(keywordsTask.check!({ candidates: [valid[0]!, { ...valid[1]!, ...bad }] }, input).length).toBeGreaterThan(0);
  });
  it('보충이 빈 목록이면 이미 통과한 후보로 확정하고 번호를 1부터 다시 매김(억지로 채우지 않음)', () => {
    const task = surveyKeywordsTask();
    const first = task.check!({ candidates: [valid[0]!, valid[0]!, valid[2]!] }, input);
    expect(first.join()).toContain('빈 번호 2');
    const empty = { candidates: [] as typeof valid };
    expect(task.check!(empty, input)).toEqual([]);
    expect(empty.candidates.map((c) => c.name)).toEqual([valid[0]!.name, valid[2]!.name]);
    expect(empty.candidates.map((c) => c.id)).toEqual([1, 2]);
  });
  it('보충이 빈 번호를 채우면 원래 순서 복구', () => {
    const task = surveyKeywordsTask();
    expect(task.check!({ candidates: [valid[0]!, valid[0]!, valid[2]!] }, input).join()).toContain('빈 번호 2');
    const last = { candidates: [valid[1]!] };
    expect(task.check!(last, input)).toEqual([]);
    expect(last.candidates).toEqual(valid);
  });
  it('첫 응답이 빈 목록이면 후보 없음으로 받음(화면이 안내)', () => {
    const task = surveyKeywordsTask();
    const out = { candidates: [] as typeof valid };
    expect(task.check!(out, input)).toEqual([]);
    expect(out.candidates).toEqual([]);
  });
  it('마지막 보충까지 빈 번호가 남아도 통과한 후보는 버리지 않음', () => {
    const task = surveyKeywordsTask();
    task.check!({ candidates: [valid[0]!, valid[0]!, valid[2]!] }, input);
    task.check!({ candidates: [valid[0]!] }, input);
    const out = { candidates: [valid[0]!] };
    expect(task.check!(out, input)).toEqual([]);
    expect(out.candidates.map((c) => c.id)).toEqual([1, 2]);
  });
});
