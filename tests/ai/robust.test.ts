/** 실제 AI가 개수를 어기거나 새 형식 키를 넣었을 때 */
import { describe, expect, it } from 'vitest';
import { decodeStructured } from '../../src/ai/providers/common';
import { detectProvider } from '../../src/ai/providers/detect';
import { redactSecrets } from '../../src/ai/errors';
import { keywordsSchema, keywordsTask, runTask } from '../../src/ai/tasks';
import { AiError } from '../../src/ai/errors';
import type { GenerateJSONParams, Provider } from '../../src/ai/types';

const one = (i: number) => ({ name: `역량${i}`, description: 'd', coreCompetency: '공동체 역량', examples: [{ student: '학생 A', questionNo: 1, quote: 'q' }] });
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
  it('넘치면 앞에서부터 잘라 받음(역량 17개, 예 4개)', () => {
    const many = Array.from({ length: 17 }, (_, i) => one(i));
    many[0]!.examples = Array.from({ length: 4 }, () => ({ student: '학생 A', questionNo: 1, quote: 'q' }));
    const out = decodeStructured<{ candidates: unknown[] }>(JSON.stringify({ candidates: many }), keywordsSchema);
    expect(out.candidates.length).toBe(16);
    expect((out.candidates[0] as { examples: unknown[] }).examples.length).toBe(3);
  });

  it('모양이 안 맞으면 까닭을 알려 한 번 더 받음', async () => {
    const users: string[] = [];
    let n = 0;
    const p: Provider = {
      id: 'anthropic',
      model: 'fake',
      async generateJSON<T>(params: GenerateJSONParams) {
        users.push(params.user);
        n += 1;
        const data = n === 1 ? { candidates: [one(0)] } : { candidates: Array.from({ length: 16 }, (_, i) => one(i)) };
        return { data: decodeStructured<T>(JSON.stringify(data), params.schema), usage, model: 'fake' };
      },
    };
    const students = [{ label: '학생 A', answers: [{ no: 1, text: '실험함' }] }];
    const res = await runTask(p, keywordsTask, { mode: 'subject', subjectName: '통합과학', questions: [{ no: 1, text: '활동' }], students } as never);
    expect(res.data.candidates.length).toBe(16);
    expect(n).toBe(2);
    expect(users[1]).toContain('최소 8개');
  });

  it('두 번 다 안 맞으면 오류', async () => {
    const p: Provider = {
      id: 'anthropic',
      model: 'fake',
      async generateJSON<T>(params: GenerateJSONParams) {
        return { data: decodeStructured<T>(JSON.stringify({ candidates: [one(0)] }), params.schema), usage, model: 'fake' };
      },
    };
    const err = await runTask(p, keywordsTask, { mode: 'subject', subjectName: '통합과학', questions: [{ no: 1, text: '활동' }], students: [{ label: '학생 A', answers: [{ no: 1, text: 'x' }] }] } as never).catch((e) => e);
    expect(err).toBeInstanceOf(AiError);
    expect((err as AiError).kind).toBe('schema');
  });
});
