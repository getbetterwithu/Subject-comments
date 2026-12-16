// @vitest-environment node
// 칸 역할 AI(접수 2): Opus A의 ColumnRoleQuery를 그대로 받아 ColumnRoleAnswer 모양으로 돌려줌.
import { describe, expect, it } from 'vitest';
import {
  columnRolesSchema, columnRolesTask, needsColumnRoles, runTask, validateSchema, type GenerateJSONParams, type Provider,
} from '../../src/ai';
import { AI_COLUMN_ROLES, type ColumnRoleAnswer, type ColumnRoleQuery } from '../../src/survey/roles';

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
      return { data: data as T, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }, model: 'fake' };
    },
  };
}

const query: ColumnRoleQuery = {
  allTitles: ['타임스탬프', '학년', '구분', '응답자', '가장 기억에 남는 활동은?'],
  columns: [
    { col: 2, title: '구분', samples: ['3', '1', '2'], current: 'unsure', filled: 30, distinct: 3, avgLen: 1 },
    { col: 3, title: '응답자', samples: ['○○○', '○○○'], current: 'unsure', filled: 30, distinct: 30, avgLen: 3 },
  ],
};

describe('칸 역할 AI', () => {
  it('역할 낱말은 Opus A의 목록과 같음', () => {
    const schemaRoles = ((columnRolesSchema.properties as Record<string, { items: { properties: { role: { enum: string[] } } } }>).columns.items.properties.role.enum);
    expect(schemaRoles).toEqual([...AI_COLUMN_ROLES]);
  });

  it('받은 칸만 보내고, 답은 applyAiColumnRoles가 받는 모양', async () => {
    const ans = { columns: [
      { col: 2, role: 'class', confidence: 'high', reason: '값이 모두 1~3 숫자' },
      { col: 3, role: 'name', confidence: 'low', reason: '가린 이름 자리' },
    ] };
    const p = seqProvider([ans]);
    const res = await runTask(p, columnRolesTask, query);
    const typed: ColumnRoleAnswer = res.data;
    expect(typed.columns.map((c) => c.role)).toEqual(['class', 'name']);
    const u = p.calls[0]!.user;
    expect(u).toContain('<칸 2> 제목: 구분');
    expect(u).toContain('○○○');
    expect(u).toContain('4. 가장 기억에 남는 활동은?');
    expect(u).not.toContain('<칸 4>');
    expect(p.calls[0]!.effort).toBe('low');
  });

  it('칸이 빠지거나 겹치거나 묻지 않은 칸이면 다시 요청', async () => {
    const bad = { columns: [
      { col: 2, role: 'class', confidence: 'high', reason: 'r' },
      { col: 2, role: 'grade', confidence: 'low', reason: 'r' },
      { col: 9, role: 'meta', confidence: 'high', reason: 'r' },
    ] };
    const good = { columns: [
      { col: 2, role: 'class', confidence: 'high', reason: 'r' },
      { col: 3, role: 'name', confidence: 'high', reason: 'r' },
    ] };
    const p = seqProvider([bad, good]);
    await runTask(p, columnRolesTask, query);
    expect(p.calls).toHaveLength(2);
    const why = p.calls[1]!.user;
    for (const x of ['묻지 않은 칸 9', '칸 3의 답이 빠짐', '칸 2의 답이 2개']) expect(why).toContain(x);
  });

  it('끝내 틀리면 요청 문장이 아닌 공통 문장', async () => {
    const p = seqProvider([{ columns: [] }]);
    const err = await runTask(p, columnRolesTask, query).catch((e) => e);
    expect(err.message).toBe('AI가 낸 글이 맞지 않아 받지 않았습니다. 다시 시도해 주세요.');
    expect(err.message).not.toMatch(/columnRoles|규칙/);
  });

  it('없는 역할 낱말은 형식 오류', () => {
    expect(validateSchema(columnRolesSchema, { columns: [{ col: 1, role: 'student', confidence: 'high', reason: '' }] }).join()).toContain('허용 값');
  });

  it('묻는 칸이 없으면 부르지 않음', () => {
    expect(needsColumnRoles({ allTitles: ['a'], columns: [] })).toBe(false);
    expect(needsColumnRoles(query)).toBe(true);
  });
});
