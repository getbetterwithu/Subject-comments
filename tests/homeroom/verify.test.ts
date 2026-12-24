// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  buildSkeleton, checkBanned, checkLinks, COMPETENCIES, fillLimits, hasRepetition, parseGuides, readPlan, parseBanned, studentVoice, flawOfReason, checkVoice, sameJudgment, JudgmentBook, isNameOnly, parseRemedies, prepareForAi, readGrounding, readQuality, writeVerified, SINGLE_TEACHER_QUESTION,
  type AiCall, type CompetencyGuide, type AiRequest, type Draft, type DraftSentence, type PrepareInput, type VerifyInput,
} from '../../src/homeroom';

// 모두 지어낸 학생. AI는 부르지 않고 정해 둔 답을 돌려주는 가짜로 시험함.

const BANNED = JSON.stringify([
  { id: 'F01', pattern: '성실하고\\s*배려심', regex: true, type: '빈말', reason: '장면 없는 칭찬입니다.', fix: '한 행동을 쓰세요.' },
  { id: 'F02', pattern: '도움이 될 것임', regex: false, type: '추측', reason: '아직 일어나지 않은 일입니다.', fix: '' },
]);
const banned = parseBanned(BANNED);

const input = (over: Partial<PrepareInput> = {}): PrepareInput => ({
  roster: [{ id: 'a', name: '강민준' }, { id: 'b', name: '윤서연' }],
  selfId: 'a',
  items: [
    { id: 'q5', text: '우유 당번을 1년 했음.', selected: true },
    { id: 'q1', text: '필기 못 한 서연이에게 노트를 빌려줌.', selected: true },
    { id: 'q2', text: '조별 과제', selected: true },
    { id: 'q9', text: '고르지 않은 비밀 칸.', selected: false },
  ],
  ...over,
});
const confirm = (i: PrepareInput) => prepareForAi({ ...i, confirmedReadKey: prepareForAi(i).readKey });

const WORD: Record<string, [string, string]> = { '성실·책임': ['맡은 일을 꾸준히 챙기는 책임감이 있는 학생으로', '책임감 있는 모습을 보임'], '배려·공감': ['배려심이 있는 학생으로', '친구를 배려하는 마음이 있어'] };
const guides: CompetencyGuide[] = COMPETENCIES.map((name) => ({ name, behaviors: [`${name}의 행동`], not_this: '구별', wording_repeated: [WORD[name]?.[0] ?? `${name} 태도를 지닌 학생으로`], wording_once: [WORD[name]?.[1] ?? `${name} 모습을 보임`] }));
const plan = (over: object = {}): string =>
  JSON.stringify({
    facts: [
      { source: 'q5', quote: '우유 당번을 1년 했음', competency: '성실·책임', strength: 'repeated' },
      { source: 'q1', quote: '필기 못 한 친구에게 노트를 빌려줌.', competency: '배려·공감', strength: 'once' },
    ],
    skipped: [{ source: 'q2', reason: '행동 없음' }], conflicts: [], ...over,
  });

type Sentence = DraftSentence & { competency: string; judgment: string; strength: string };
const DUTY = '맡은 일을 꾸준히 챙기는 책임감이 있는 학생으로';
const CARE = '친구를 배려하는 마음이 있어';
const S = (text: string, source: string, quote: string, over: Partial<Sentence> = {}): Sentence =>
  ({ role: 'strength1', text, sources: [source], evidence: [{ source, quote }], competency: '성실·책임', judgment: DUTY, strength: 'repeated', ...over });
const good = [
  S(`${DUTY}, 1년 동안 우유 당번을 맡음.`, 'q5', '우유 당번을 1년 했음'),
  S(`${CARE} 필기를 하지 못한 친구에게 노트를 빌려줌.`, 'q1', '노트를 빌려줌', { competency: '배려·공감', judgment: CARE, strength: 'once' }),
];
const draft = (over: Partial<Draft> = {}): string =>
  JSON.stringify({ status: 'ok', competencies: ['성실·책임', '배려·공감'], sentences: good, missing: [], conflicts: [], blocked: [], notes: [], ...over });
const withFirst = (text: string): string => draft({ sentences: [{ ...good[0]!, text: `${DUTY}, ${text}` }, good[1]!] });

const allOk = (n = 2): string => JSON.stringify({ sentences: Array.from({ length: n }, (_, i) => ({ n: i + 1, pass: true, reason: '' })) });
const badAt = (n: number, reason: string): string =>
  JSON.stringify({ sentences: [1, 2].map((k) => ({ n: k, pass: k !== n, reason: k === n ? reason : '' })) });
const fine = '{"pass":true,"reasons":[]}';

type Reply = string | Error;
/** 역할마다 차례로 답함. 마지막 답은 되풀이함 */
function fake(replies: Partial<Record<AiRequest['role'], Reply[]>>): { ai: AiCall; calls: AiRequest[]; count: (r: AiRequest['role']) => number } {
  const calls: AiRequest[] = [];
  const list: Record<AiRequest['role'], Reply[]> = { plan: [plan()], write: [draft()], grounding: [allOk()], quality: [fine], ...replies };
  const count = (r: AiRequest['role']): number => calls.filter((c) => c.role === r).length;
  const ai: AiCall = async (req) => {
    const xs = list[req.role];
    const x = xs[Math.min(count(req.role), xs.length - 1)]!;
    calls.push(req);
    if (x instanceof Error) throw x;
    return x;
  };
  return { ai, calls, count };
}
const run = (ai: AiCall, over: Partial<VerifyInput> = {}) =>
  writeVerified({
    prepared: confirm(input()),
    info: { grade: 2, itemCompetencies: { q5: ['성실·책임'] } },
    context: { remainingBytes: 900, targetMin: 120, targetMax: 180, roster: input().roster, selfId: 'a' },
    prompts: { plan: '판정', write: '쓰기 {{목표_최소}}~{{목표_최대}} {{상한_바이트}}', grounding: '대조', quality: '품질' },
    banned, guides, ai, ...over,
  });

describe('금지표현.json', () => {
  it('문장마다 찾고, 글자 그대로인 항목은 띄어쓰기 차이를 무시함', () => {
    const f = checkBanned(['칠판을 닦음.', '성실하고  배려심이 많음.', '큰 도움이될 것임.'], banned);
    expect(f.map((x) => [x.rule, x.sentence, x.level])).toEqual([['F01', 1, 'block'], ['F02', 2, 'block']]);
  });
  it('걸리는 말이 없으면 빈 목록', () => expect(checkBanned(['도움을 줌.'], banned)).toEqual([]));

  const one = { id: 'F01', pattern: '가', regex: true, type: '빈말', reason: '이유', fix: '' };
  it.each<[string, unknown]>([
    ['빈 목록', []],
    ['배열이 아님', { list: [one] }],
    ['읽을 수 없는 정규식', [{ ...one, pattern: '(가' }]],
    ['빈 글자에 걸림', [{ ...one, pattern: '가*' }]],
    ['빈 pattern', [{ ...one, pattern: ' ' }]],
    ['없는 type', [{ ...one, type: '칭찬' }]],
    ['regex가 글자', [{ ...one, regex: 'true' }]],
    ['겹친 id', [one, one]],
    ['reason 없음', [{ ...one, reason: '' }]],
    ['뒤쪽 항목이 깨짐', [one, null]],
  ])('모양이 다르면 건너뛰지 않고 오류: %s', (_n, v) => expect(() => parseBanned(JSON.stringify(v))).toThrow());
  it('JSON이 아니면 오류', () => expect(() => parseBanned('[')).toThrow());
});

describe('심사 답 읽기', () => {
  it('약속한 모양만 읽음', () => {
    expect(readGrounding(allOk(), 2)?.sentences).toHaveLength(2);
    expect(readGrounding('```json\n' + allOk() + '\n```', 2)).not.toBeNull();
    expect(readQuality(fine)).toEqual({ pass: true, reasons: [] });
    expect(readQuality('{"pass":false,"reasons":["빈말"]}')).toEqual({ pass: false, reasons: ['빈말'] });
  });
  const s = (n: unknown, pass: unknown = true, reason: unknown = '') => ({ n, pass, reason });
  it.each<[string, string]>([
    ['빈 답', ''],
    ['말로 답함', '모두 통과입니다.'],
    ['앞에 설명이 붙음', `결과입니다. ${allOk()}`],
    ['끊긴 답', allOk().slice(0, -3)],
    ['배열만 냄', JSON.stringify([s(1), s(2)])],
    ['문장이 모자람', allOk(1)],
    ['문장이 남음', allOk(3)],
    ['번호가 겹침', JSON.stringify({ sentences: [s(1), s(1)] })],
    ['번호가 0부터', JSON.stringify({ sentences: [s(0), s(1)] })],
    ['번호가 글자', JSON.stringify({ sentences: [s('1'), s(2)] })],
    ['판정이 글자', JSON.stringify({ sentences: [s(1, 'true'), s(2)] })],
    ['판정이 없음', JSON.stringify({ sentences: [{ n: 1, reason: '' }, s(2)] })],
    ['통과인데 이유가 있음', JSON.stringify({ sentences: [s(1, true, '애매함'), s(2)] })],
    ['떨어졌는데 이유가 없음', JSON.stringify({ sentences: [s(1, false), s(2)] })],
    ['칸이 더 있음', JSON.stringify({ sentences: [s(1), s(2)], pass: true })],
  ])('근거 대조: %s', (_n, r) => expect(readGrounding(r, 2)).toBeNull());
  it.each<[string, string]>([
    ['빈 답', ''], ['null', 'null'], ['글자 판정', '{"pass":"true","reasons":[]}'], ['이유 칸 없음', '{"pass":true}'],
    ['통과인데 이유가 있음', '{"pass":true,"reasons":["빈말"]}'], ['떨어졌는데 이유가 없음', '{"pass":false,"reasons":[]}'], ['이유가 글이 아님', '{"pass":false,"reasons":[1]}'],
  ])('품질: %s', (_n, r) => expect(readQuality(r)).toBeNull());
});

describe('검증 파이프라인', () => {
  it('셋 다 통과한 글을 돌려줌', async () => {
    const f = fake({});
    const r = await run(f.ai);
    expect(r).toMatchObject({ status: 'passed', text: `${good[0]!.text} ${good[1]!.text}`, writes: 1, unused: [{ source: 'q2', reason: '행동 없음' }] });
    expect(f.calls.map((c) => c.role)).toEqual(['plan', 'write', 'grounding', 'quality']);
    // 짧다는 표시는 알리기만 하고 떨어뜨리지 않음
    expect(r.status === 'passed' && r.findings.map((x) => [x.rule, x.level])).toEqual([['W10', 'warn']]);
  });

  it('두 심사를 동시에 부름', async () => {
    const waiting: (() => void)[] = [];
    const ai: AiCall = (req) => {
      if (req.role === 'plan') return Promise.resolve(plan());
      if (req.role === 'write') return Promise.resolve(draft());
      return new Promise((done) => {
        waiting.push(() => done(req.role === 'grounding' ? allOk() : fine));
        // 둘 다 불려야 답함. 하나씩 부르면 시간 초과로 떨어짐
        if (waiting.length === 2) waiting.forEach((go) => go());
      });
    };
    expect((await run(ai, { timeoutMs: 500 })).status).toBe('passed');
  });

  it('확인하지 않은 글은 AI를 부르기 전에 멈춤', async () => {
    const f = fake({});
    await expect(run(f.ai, { prepared: prepareForAi(input()) })).rejects.toThrow('확인');
    expect(f.calls).toEqual([]);
  });

  it('AI에는 확인한 글만 나감', async () => {
    const f = fake({});
    await run(f.ai, { context: { remainingBytes: 900, targetMin: 240, targetMax: 300, roster: input().roster, selfId: 'a' } });
    const sent = f.calls.map((c) => c.system + c.user).join('\n');
    expect(sent).toContain('필기 못 한 친구에게 노트를 빌려줌.');
    expect(sent).toContain('q5 (성실·책임) 우유 당번을 1년 했음.');
    // 뼈대에 들지 않은 근거는 쓰는 AI에 가지 않음
    expect(f.calls.find((c) => c.role === 'write')!.user).not.toContain('조별 과제');
    expect(sent).toContain('쓰기 240~300 900');
    expect(sent).not.toMatch(/서연|민준|비밀/);
  });

  it.each<[string, Parameters<typeof fake>[0], string]>([
    ['근거 대조', { grounding: [badAt(1, '[부풀림] 「매일」이 근거에 없음'), allOk()] }, '1번 문장 [부풀림] 「매일」이 근거에 없음'],
    ['품질', { quality: ['{"pass":false,"reasons":["칭찬으로 끝맺음"]}', fine] }, '칭찬으로 끝맺음'],
    ['금지표현', { write: [withFirst('성실하고 배려심이 많음.'), draft()] }, '장면 없는 칭찬입니다.'],
    ['말끝', { write: [withFirst('1년 동안 우유 당번을 맡았다.'), draft()] }, '「~함」'],
['앞날', { write: [withFirst('우유 당번이 큰 도움이 될 것임.'), draft()] }, '아직 일어나지 않은'],
    ['지어낸 대회', { write: [withFirst('1년 동안 우유 당번을 맡고 합창대회에 나감.'), draft()] }, '대회 결과와 상은'],
    ['깨진 모양', { write: ['초안입니다.', draft()] }, 'JSON 하나로만'],
  ])('떨어지면 이유를 넣어 다시 씀: %s', async (_n, replies, reason) => {
    const f = fake(replies);
    expect(await run(f.ai)).toMatchObject({ status: 'passed', writes: 2 });
    const again = f.calls.filter((c) => c.role === 'write')[1]!.user;
    expect(again).toContain('[고칠 점]');
    expect(again).toContain(reason);
  });

  it('여러 검사에서 떨어진 이유를 한 번에 모음', async () => {
    const f = fake({ write: [withFirst('성실하고 배려심이 많음.'), draft()], grounding: [badAt(1, '근거에 없음'), allOk()], quality: ['{"pass":false,"reasons":["알맹이 없음"]}', fine] });
    await run(f.ai);
    const again = f.calls.filter((c) => c.role === 'write')[1]!.user;
    for (const x of ['장면 없는 칭찬', '근거에 없음', '알맹이 없음']) expect(again).toContain(x);
  });

  it('지어낸 이름은 다시 쓰게 하되 이름을 옮겨 적은 이유는 만들지 않음', async () => {
    const f = fake({ write: [withFirst('1년 동안 태윤과 우유 당번을 맡음.'), draft()] });
    expect((await run(f.ai)).status).toBe('passed');
    const again = f.calls.filter((c) => c.role === 'write')[1]!.user;
    expect(again.slice(again.indexOf('[고칠 점]'))).toContain('사람 이름으로 보입니다.');
    expect(again.slice(again.indexOf('[고칠 점]'))).not.toContain('태윤');
  });

  it('다시 쓰기는 두 번까지. 끝까지 걸린 문장은 빼고, 어느 문장인지 적지 않은 품질 이유는 주의로 붙여 냄(고정 문장 없음)', async () => {
    const f = fake({ grounding: [badAt(1, '「1년」이 근거에 없음')], quality: ['{"pass":false,"reasons":["[나열] 이어지지 않음"]}'] });
    const r = await run(f.ai);
    expect(f.count('write')).toBe(3);
    expect(r).toMatchObject({ status: 'passed', writes: 3, text: good[1]!.text });
    expect(r.status === 'passed' && r.findings.map((x) => [x.rule, x.level, x.reason])).toContainEqual(['Q01', 'warn', '품질 심사: 이어지지 않음']);
    expect(JSON.stringify(r)).not.toContain('발전 가능성');
  });

  it.each([draft({ status: 'insufficient', sentences: [], competencies: [] }), draft({ sentences: [] })])('쓸 근거가 없다고 하면 다시 시키지 않고 글 없이 근거 부족과 한 줄 질문을 돌려줌', async (reply) => {
    const f = fake({ write: [reply] });
    expect(await run(f.ai)).toMatchObject({ status: 'insufficient', writes: 1, questions: [SINGLE_TEACHER_QUESTION] });
    expect(f.calls).toHaveLength(2);
  });

  it('짧은 글은 길이 때문에 떨어뜨리지 않고 첫 번에 냄. 짧다는 것은 주의로만 알림', async () => {
    const f = fake({ write: [draft({ sentences: [good[0]!], competencies: ['성실·책임'] })], grounding: [allOk(1)] });
    const r = await run(f.ai, { context: { remainingBytes: 900, targetMin: 240, targetMax: 300, roster: input().roster, selfId: 'a' } });
    expect(r).toMatchObject({ status: 'passed', writes: 1, flaws: [] });
    expect(f.count('write')).toBe(1);
    expect(r.status === 'passed' && r.findings.some((x) => x.rule === 'W10' && x.level === 'warn')).toBe(true);
  });

  describe('심사 답이 깨지면 통과시키지 않음', () => {
    it.each(['grounding', 'quality'] as const)('%s가 거듭 깨지면 글을 내지 않음', async (role) => {
      for (const bad of ['통과', '', '{"pass":true}', new Error('끊김')]) {
        const f = fake({ [role]: [bad] });
        const r = await run(f.ai);
        expect(r).toEqual({ flaws: [], status: 'failed', stage: role, writes: 1 });
        expect(f.count(role)).toBe(2);
        expect(f.count('write')).toBe(1);
      }
    });
    it('한 번 깨지면 같은 글로 한 번만 더 물음', async () => {
      const f = fake({ grounding: ['통과', allOk()] });
      expect(await run(f.ai)).toMatchObject({ status: 'passed', writes: 1 });
      expect(f.count('grounding')).toBe(2);
    });
    it('한쪽이 깨져도 다른 쪽에서 떨어졌으면 다시 씀', async () => {
      const f = fake({ grounding: ['통과', '통과', allOk()], quality: ['{"pass":false,"reasons":["빈말"]}', fine] });
      expect(await run(f.ai)).toMatchObject({ status: 'passed', writes: 2 });
    });
    it('답이 없으면 시간이 지나 끊음', async () => {
      const aborted = vi.fn();
      const ai: AiCall = (req) => {
        if (req.role !== 'quality') return Promise.resolve(req.role === 'plan' ? plan() : req.role === 'write' ? draft() : allOk());
        req.signal.addEventListener('abort', aborted);
        return new Promise(() => {});
      };
      expect(await run(ai, { timeoutMs: 20 })).toEqual({ flaws: [], status: 'failed', stage: 'quality', writes: 1 });
      expect(aborted).toHaveBeenCalledTimes(2);
    });
  });

  it('초안 AI가 거듭 읽을 수 없는 답을 내면 근거 탓으로 돌리지 않음', async () => {
    expect(await run(fake({ write: ['초안입니다.'] }).ai)).toMatchObject({ status: 'failed', stage: 'write', writes: 3 });
    expect(await run(fake({ write: [new Error('끊김')] }).ai)).toMatchObject({ status: 'failed', stage: 'write', writes: 1 });
  });

  it('근거에 있는 짐작 이름은 원문 수정 필요로 막지 않고 주의(warn)로 초안을 보여 줌', async () => {
    const p = confirm(input());
    p.send!.sources[0]!.text = '태윤과 우유 당번을 1년 했음.';
    const f = fake({ write: [draft({ sentences: [S(`${DUTY}, 1년 동안 태윤과 우유 당번을 맡음.`, 'q5', '우유 당번을 1년 했음'), good[1]!] })] });
    const r = await run(f.ai, { prepared: p });
    expect(r).toMatchObject({ status: 'passed', writes: 1 });
    expect(r.status === 'passed' && r.findings.some((x) => x.rule === 'C06' && x.level === 'warn')).toBe(true);
  });
  it('명단 실명이 근거에 남아 초안에도 나오면 다시 쓰지 않고 fix-source로 막음', async () => {
    const p = confirm(input());
    p.send!.sources[0]!.text = '윤서연과 우유 당번을 1년 했음.';
    const f = fake({ write: [draft({ sentences: [S(`${DUTY}, 1년 동안 윤서연과 우유 당번을 맡음.`, 'q5', '우유 당번을 1년 했음'), good[1]!] })] });
    expect(await run(f.ai, { prepared: p })).toEqual({ flaws: [], status: 'fix-source', sources: [{ id: 'q5', reason: '사람 이름으로 보입니다.' }], writes: 1 });
  });
  it('담임이 「이름 아님」으로 정한 말은 조사가 달라져도 떨어뜨리지 않음', async () => {
    const i = input({ items: [{ id: 'q5', text: '선율은 내가 짓고 우유 당번을 1년 했음.', selected: true, decisions: [{ text: '선율은', action: 'not-name' }] }, input().items[1]!] });
    const f = fake({ plan: [plan({ skipped: [] })], write: [draft({ sentences: [S(`${DUTY}, 선율을 짓고 1년 동안 우유 당번을 맡음.`, 'q5', '우유 당번을 1년 했음'), good[1]!] })] });
    expect((await run(f.ai, { prepared: confirm(i) })).status).toBe('passed');
  });
  it('missing과 notes의 자리 이름이나 이름처럼 보이는 말로는 떨어뜨리지 않음', async () => {
    const f = fake({ write: [draft({ missing: ['strength2', 'change', 'potential'], notes: ['potential은 결과가 없어 비움', 'change 근거 없음'] })] });
    expect(await run(f.ai)).toMatchObject({ status: 'passed', writes: 1, flaws: [] });
  });

  describe('유형별 처방', () => {
    const remedy = (type: string, over = {}) => ({ type, how: `${type} 첫 방법`, again: `${type} 다른 방법`, evidence: '한 번 함', before: '늘 함', after: '한 번 함', first: false, ...over });
    const remedies = parseRemedies(JSON.stringify([remedy('부풀림', { first: true }), remedy('나열'), remedy('섞음')]));
    it('첫 쓰기에는 first 처방을, 다시 쓰기에는 걸린 유형의 처방만 보냄', async () => {
      const f = fake({ quality: ['{"pass":false,"reasons":["[나열] 2번 문장: 일의 이름만 있음"]}', fine] });
      const r = await run(f.ai, { remedies });
      const writes = f.calls.filter((c) => c.role === 'write');
      expect(writes[0]!.system).toContain('부풀림 첫 방법');
      expect(writes[0]!.system).not.toContain('나열 첫 방법');
      expect(writes[1]!.user).toContain('2번 문장 [나열] 일의 이름만 있음');
      expect(writes[1]!.user).toContain('나열 첫 방법');
      expect(writes[1]!.user).not.toContain('섞음 첫 방법');
      expect(r.flaws).toEqual([{ write: 1, type: '나열', by: 'quality' }]);
    });
    it('같은 유형이 또 나오면 다른 방법을 보냄', async () => {
      const f = fake({ grounding: [badAt(1, '[섞음] 가'), badAt(1, '[섞음] 나'), allOk()] });
      expect(await run(f.ai, { remedies })).toMatchObject({ status: 'passed', writes: 3 });
      const last = f.calls.filter((c) => c.role === 'write')[2]!.user;
      expect(last).toContain('섞음 다른 방법');
      expect(last).not.toContain('섞음 첫 방법');
    });
    it('기록에는 유형만 남고 학생 글은 남지 않음', async () => {
      const r = await run(fake({ grounding: [badAt(1, '[부풀림] 「우유 당번」을 키움')] }).ai);
      expect(JSON.stringify(r.flaws)).not.toMatch(/우유|당번/);
      expect(r.flaws).toHaveLength(3);
    });
    it.each([[[remedy('없는 유형')]], [[remedy('섞음'), remedy('섞음')]], [[{ type: '섞음', how: '가' }]], [{}]])('모양이 다른 처방표는 받지 않음', (v) =>
      expect(() => parseRemedies(JSON.stringify(v))).toThrow('처방표'));
  });

  it('AI가 막힌 내용을 알리면 그 사실만 빼고 다시 쓰게 하고, 끝까지 막히면 그 칸을 보게 함. 모르는 번호면 받지 않음', async () => {
    // 소유자 지시(2026-12-22): 금지 사실이 든 칸은 담임에게 고치라 하지 않고 AI가 그 사실만 빼고 씀
    const blocked = (source: string) => draft({ status: 'blocked', sentences: [], blocked: [{ source, reason: '대회 이야기' }] });
    const f = fake({ write: [blocked('q1'), draft()] });
    expect(await run(f.ai)).toMatchObject({ status: 'passed', writes: 2 });
    expect(f.calls.filter((c) => c.role === 'write')[1]!.user).toContain('쓸 수 없는 사실');
    expect(await run(fake({ write: [blocked('q1')] }).ai)).toMatchObject({ status: 'fix-source', sources: [{ id: 'q1' }], writes: 3 });
    expect(await run(fake({ write: [blocked('q9')] }).ai)).toMatchObject({ status: 'failed', stage: 'write' });
  });

  it('금지표현이나 지시문이 비었거나 본보기에 이름이 있으면 시작하지 않음', async () => {
    const f = fake({});
    await expect(run(f.ai, { banned: [] })).rejects.toThrow('금지표현');
    await expect(run(f.ai, { guides: [] })).rejects.toThrow('역량판정표');
    await expect(run(f.ai, { prompts: { plan: '다', write: '가', grounding: ' ', quality: '나' } })).rejects.toThrow('지시문');
    await expect(run(f.ai, { info: { grade: 2, styleSample: '윤서연과 청소함.' } })).rejects.toThrow('본보기');
    expect(f.calls).toEqual([]);
  });
  it('작성지침에 모르는 자리가 남으면 오류', () => {
    expect(() => fillLimits('{{목표_최소}} {{학년}}', { targetMin: 1, targetMax: 2, remainingBytes: 3 })).toThrow('{{학년}}');
  });
});

describe('근거 정리와 역량 판정', () => {
  const src = [{ id: 'q5', text: '우유 당번을 1년 했음.' }, { id: 'q1', text: '노트를 빌려줌.' }, { id: 'q12', text: '매일 책을 읽는 것이 목표임.' }, { id: 'q4', text: '내가 투표를 하자고 해서 정함.' }, { id: 'M1', text: '투표를 하자고 한 것은 다른 학생임. 이 학생은 의견을 칠판에 적음.' }];
  const f = (source: string, quote: string, strength = 'once', competency = '성실·책임') => ({ source, quote, competency, strength });
  const skip = (source: string, reason = '행동 없음') => ({ source, reason });
  const read = (facts: unknown[], skipped: unknown[], conflicts: unknown[] = [], sources = src) => readPlan(JSON.stringify({ facts, skipped, conflicts }), sources);
  const rest = [skip('q12', '목표만 있음'), skip('q4'), skip('M1')];

  it.each<[string, boolean]>([
    ['우유 당번을 1년 했음', true], ['아침마다 날짜를 넘김', true], ['일주일에 한 번 화분에 물을 줌', true], ['3월부터 화분을 돌봄', true], ['두 달 동안 달림', true], ['다섯 번 발표함', true], ['일주일에 세 번 달림', true], ['2학기에 일주일 동안 매일 닦고 한 학기 동안 이어 감', true], ['한 학기 동안 맡음', true], ['한 번도 빠지지 않음', true],
    ['다섯 번 다시 접음', false], ['세 번 풀고 다시 해서 완성함', false], ['일주일 동안 점심시간마다 같이 가 줌', false], ['2주 동안 매일 물을 줌', false], ['며칠 내내 도움', false], ['급식 도우미를 한 번 함', false], ['노트를 빌려줌', false], ['두 번 도움', false], ['하루 봉사함', false], ['1학기에 칠판을 닦음', false], ['3월에 청소함', false], ['세 번째 줄을 맡음', false], ['그늘에서 쉼', false], ['5월 1일에 심음', false],
  ])('되풀이를 나타내는 말: %s → %s', (t, want) => expect(hasRepetition(t)).toBe(want));

  it('근거에 되풀이하는 말이 없으면 AI가 반복이라 해도 한 번으로 봄', () => {
    const p = read([f('q5', '우유 당번', 'repeated'), f('q1', '노트를 빌려줌', 'repeated', '배려·공감')], rest)!;
    expect(p.facts.map((x) => x.strength)).toEqual(['repeated', 'once']);
  });
  it('목표는 AI가 골라도 쓰지 않음', () => {
    expect(read([f('q5', '우유 당번'), f('q12', '매일 책을 읽는')], [skip('q1'), skip('q4'), skip('M1')])!.skipped).toContainEqual(skip('q12', '목표만 있음'));
    expect(read([f('q5', '우유 당번'), f('q12', '매일 책을 읽는 것이 목표임')], [skip('q1'), skip('q4'), skip('M1')])!.skipped).toContainEqual(skip('q12', '목표만 있음'));
  });
  it.each<[string, unknown[], unknown[], unknown[]?]>([
    ['근거를 말없이 빠뜨림', [f('q5', '우유 당번')], rest],
    ['근거에 없는 인용', [f('q5', '우유 당번을 매일'), f('q1', '노트를 빌려줌')], rest],
    ['모르는 번호', [f('q9', '우유 당번'), f('q5', '우유 당번'), f('q1', '노트를 빌려줌')], rest],
    ['없는 역량', [f('q5', '우유 당번', 'once', '근면'), f('q1', '노트를 빌려줌')], rest],
    ['없는 이유', [f('q5', '우유 당번')], [skip('q1', '그냥'), ...rest]],
    ['버렸다는 말을 다시 씀', [f('q5', '우유 당번'), f('q4', '투표를 하자고 해서')], [skip('q1'), skip('q12'), skip('M1')], [{ memo: 'M1', item: 'q4', dropped: '내가 투표를 하자고 해서 정함' }]],
    ['버린 말이 근거에 없음', [f('q5', '우유 당번')], [skip('q1'), ...rest], [{ memo: 'M1', item: 'q4', dropped: '제비뽑기' }]],
  ])('믿지 않음: %s', (_n, facts, skipped, conflicts) => expect(read(facts, skipped, conflicts)).toBeNull());

  it('앞말은 근거에 있는 것만 받아 쓰는 AI에 알림', async () => {
    const src2 = [{ id: 'q1', text: '전학 온 친구가 급식실을 몰라서 물 마시고 같이 가 줌.' }];
    const at = (context: string) => read([{ ...f('q1', '같이 가 줌', 'once', '배려·공감'), context }], [], [], src2)!.facts[0]!.context;
    expect(at('전학 온 친구가 급식실을 몰라서')).toBe('전학 온 친구가 급식실을 몰라서');
    expect(at('체육관에')).toBeUndefined();
    const ai = fake({ plan: [plan({ facts: [{ ...f('q1', '같이 가 줌', 'once', '배려·공감'), context: '전학 온 친구가 급식실을 몰라서' }], skipped: [] })] });
    await run(ai.ai, { prepared: confirm(input({ items: [{ ...src2[0]!, selected: true }] })) });
    expect(ai.calls.find((c) => c.role === 'write')!.user).toContain('(전학 온 친구가 급식실을 몰라서) 「같이 가 줌」');
  });

  it('뼈대: 뽑을 줄은 오래·반복 한 일이 먼저, 같은 세기일 때 담임의 역량 순서. 셋까지 뽑고 고른 줄의 차례는 담임 순서대로(작업군49)', () => {
    const facts = [['q1', '배려·공감', 'once'], ['q3', '협력·리더십', 'once'], ['q5', '성실·책임', 'repeated'], ['q7', '끈기·성장', 'once'], ['q10', '성실·책임', 'once']].map(([source, competency, strength], i) => ({ source: source!, quote: `한 일 ${'가'.repeat(9 - i)}`, competency: competency!, strength: strength as 'once' }));
    const p = { facts, skipped: [], conflicts: [] };
    const names = (order?: string[]) => buildSkeleton(p, order).rows.map((r) => r.competency);
    expect(names()).toEqual(['성실·책임', '배려·공감', '협력·리더십']);
    // 뽑히는 세 줄은 예전과 같고, 고른 줄의 문장 차례만 담임 순서(끈기 → 배려 → 성실)를 따름
    expect(names(['끈기·성장', '배려·공감'])).toEqual(['끈기·성장', '배려·공감', '성실·책임']);
    const s = buildSkeleton(p);
    expect(s.rows[0]).toMatchObject({ strength: 'repeated', facts: [{ source: 'q5' }, { source: 'q10' }] });
    expect(s.spare).toEqual([{ source: 'q7', reason: '고른 역량에 들지 않음' }]);
  });

  it('역량판정표는 6묶음이 모두 있고 모양이 맞아야 함', () => {
    expect(parseGuides(JSON.stringify(guides))).toHaveLength(6);
    for (const bad of [guides.slice(1), [...guides, guides[0]], [{ ...guides[0], wording_once: [] }, ...guides.slice(1)], [{ ...guides[0], name: '근면' }, ...guides.slice(1)], {}]) {
      expect(() => parseGuides(JSON.stringify(bad))).toThrow('역량판정표');
    }
  });
});

describe('판단과 근거의 연결', () => {
  const rows = buildSkeleton(readPlan(plan(), prepareForAi(input()).preview.sources)!).rows;
  const link = (...sentences: Sentence[]) => checkLinks({ ...(JSON.parse(draft()) as Draft), sentences }, rows, guides).map((x) => [x.rule, x.sentence]);
  const care = (over: Partial<Sentence>) => ({ ...good[1]!, ...over });

  it('판단과 근거가 이어진 글은 통과', () => expect(link(...good)).toEqual([]));
  it('소유자가 맞다고 한 예도 통과', () => {
    const q = { q1: '아침마다 학급 달력의 날짜를 넘김. 1년 동안 함', q2: '급식 줄을 같이 서며 학교 지도를 그려 줌', q3: '학급 대청소 날에 친구와 구역을 바꾸어 창틀 닦기를 끝까지 함' };
    const mk = (competency: string, id: keyof typeof q, strength: 'repeated' | 'once') => ({ competency, strength, facts: [{ source: id, quote: q[id], competency, strength }] });
    const s = [
      S('맡은 일을 꾸준히 챙기는 책임감이 있는 학생으로, 1년 동안 아침마다 학급 달력의 날짜를 넘김.', 'q1', q.q1),
      S('친구를 배려하는 마음이 있어 급식 줄을 같이 서며 학교 지도를 그려 줌.', 'q2', q.q2, { competency: '배려·공감', judgment: CARE, strength: 'once' }),
      S('학급 대청소 날에 친구와 구역을 바꾸어 창틀 닦기를 끝까지 하는 등 협력하는 태도를 보임.', 'q3', q.q3, { competency: '협력·리더십', judgment: '협력하는 태도를 보임', strength: 'once' }),
    ];
    const g = guides.map((x) => (x.name === '협력·리더십' ? { ...x, wording_once: ['친구와 힘을 모아 협력하는 태도를 보임'] } : x));
    expect(checkLinks({ ...(JSON.parse(draft()) as Draft), sentences: s }, [mk('성실·책임', 'q1', 'repeated'), mk('배려·공감', 'q2', 'once'), mk('협력·리더십', 'q3', 'once')], g)).toEqual([]);
  });
  it.each<[string, Partial<Sentence>, string]>([
    ['판단이 문장과 다르게 적힘', { judgment: '배려하는 모습을 보임' }, 'L01'],
    ['행동만 있음', { text: '필기를 하지 못한 친구에게 노트를 빌려줌.' }, 'L01'],
    ['판단 칸이 빔', { judgment: '' }, 'L01'],
    ['행동을 판단이라고 적음', { text: '노트를 빌려줌.', judgment: '노트를 빌려줌' }, 'L02'],
    ['판단만 있음', { text: `${CARE} 늘 따뜻함.` }, 'L02'],
    ['다른 역량을 말함', { text: '협력·리더십을 보이며 필기를 못 한 친구에게 노트를 빌려줌.', judgment: '협력·리더십을 보이며' }, 'L03'],
    ['뼈대에 없는 역량', { competency: '자기주도' }, 'L03'],
    ['다른 줄의 근거', { sources: ['q1', 'q5'] }, 'L03'],
    ['세기를 올림', { strength: 'repeated' }, 'L04'],
    ['한 번을 성향으로 말함', { text: '배려심이 있는 학생으로, 친구에게 노트를 빌려줌.', judgment: '배려심이 있는 학생으로' }, 'L04'],
    ['한 번을 늘로 부풀림', { text: `${CARE} 친구에게 항상 노트를 빌려줌.` }, 'L04'],
  ])('떨어뜨림: %s', (_n, over, rule) => expect(link(good[0]!, care(over))).toContainEqual([rule, 1]));
  it('세 문장이 이어서 같은 말로 끝나면 떨어뜨림', () => {
    const s = care({ text: '친구에게 노트를 빌려주는 등 배려하는 모습을 보임.', judgment: '배려하는 모습을 보임' });
    expect(link(s, s)).toEqual([]);
    expect(link(s, s, s)).toEqual([['L05', 2]]);
  });
  it('떨어진 유형을 붙여 다시 쓰게 함', async () => {
    const f = fake({ write: [draft({ sentences: [good[0]!, care({ text: '친구에게 노트를 빌려줌.' })] }), draft()] });
    expect(await run(f.ai)).toMatchObject({ status: 'passed', writes: 2, flaws: [{ type: '행동만 있음', rule: 'L01' }] });
    expect(f.calls.filter((c) => c.role === 'write')[1]!.user).toContain('2번 문장 [행동만 있음]');
  });
  it('세 칸이 없으면 모양이 다른 것으로 봄', async () => {
    const { judgment: _j, ...bare } = good[0]!;
    expect(await run(fake({ write: [draft({ sentences: [bare] as never }), draft()] }).ai)).toMatchObject({ status: 'passed', writes: 2, flaws: [{ type: '모양' }] });
  });
  it('심사 AI에는 역량, 판단, 세기와 그 역량의 기준이 감', async () => {
    const f = fake({});
    await run(f.ai);
    const m = JSON.parse(f.calls.find((c) => c.role === 'quality')!.user);
    expect(m.sentences[0]).toEqual({ n: 1, text: good[0]!.text, sources: ['q5'], competency: '성실·책임', judgment: DUTY, strength: 'repeated' });
    expect(m.competencies.map((x: { name: string }) => x.name)).toEqual(['배려·공감', '성실·책임']);
  });
  it('고른 근거가 모두 낱말뿐이면 AI를 부르지 않고 글 없이 근거 부족을 돌려줌', async () => {
    const f = fake({});
    expect(await run(f.ai, { prepared: confirm(input({ items: [input().items[2]!] })) })).toMatchObject({ status: 'insufficient', writes: 0, questions: [SINGLE_TEACHER_QUESTION] });
    expect(f.calls).toEqual([]);
  });
  it('근거 판정이 빠뜨린 근거를 알려 다시 묻고, 또 빠뜨리면 담임에게 알림', async () => {
    const f = fake({ plan: [plan({ skipped: [] }), plan()] });
    expect(await run(f.ai)).toMatchObject({ status: 'passed', unused: [{ source: 'q2', reason: '행동 없음' }] });
    expect(f.calls[1]!.user).toContain('[앞 답에서 빠진 근거]\nq2.');
    expect(await run(fake({ plan: [plan({ skipped: [] })] }).ai)).toMatchObject({ status: 'passed', unused: [{ source: 'q2', reason: '판정에서 빠짐' }] });
  });
  it('근거 판정이 거듭 깨지면 쓰지 않음', async () => {
    const f = fake({ plan: ['모름'] });
    expect(await run(f.ai)).toEqual({ flaws: [], status: 'failed', stage: 'plan', writes: 0 });
    expect(f.count('plan')).toBe(2);
    expect(f.count('write')).toBe(0);
  });
  it('쓰는 AI가 받은 달에는 바꿀 학기가 적힘', async () => {
    const f = fake({ plan: [plan({ facts: [{ source: 'q5', quote: '4월에 화분을 옮김', competency: '성실·책임', strength: 'once' }], skipped: [] })] });
    await run(f.ai, { prepared: confirm(input({ items: [{ id: 'q5', text: '4월에 화분을 옮김.', selected: true }] })) });
    expect(f.calls.find((c) => c.role === 'write')!.user).toContain('4월은 「1학기」로 씀');
  });
});

// 소유자 지시(2026-12-22): 금지어가 든 답은 막지 않고 행사 이름만 바꿔 살림. 수상·순위·성적 같은 사실은 어떤 말로도 글에 남지 않음
describe('금지 사실은 다른 말로도 남지 않음', () => {
  const sports = '체육대회 계주에서 바통 연습을 맡았고 우리 반이 1등을 함.';
  const withSports = () => confirm(input({ items: [...input().items, { id: 'q3', text: sports, selected: true }] }));

  it('보낼 때 행사 이름만 「체육 행사」로 바꾸고, 순위는 칸을 막지 않은 채 AI가 빼라는 안내로 남김', async () => {
    const p = withSports();
    expect(p.notReady).toEqual([]);
    expect(p.send!.sources.find((x) => x.id === 'q3')!.text).toBe('체육 행사 계주에서 바통 연습을 맡았고 우리 반이 1등을 함.');
    expect(p.items.find((x) => x.id === 'q3')!.findings.map((f) => [f.rule, f.level])).toEqual([['B02', 'warn']]);
    const f = fake({});
    await run(f.ai, { prepared: p });
    const plan = f.calls.find((c) => c.role === 'plan')!.user;
    expect(plan).toContain('체육 행사 계주');
    expect(plan).not.toContain('대회');
  });

  it.each([
    ['순위', '1년 동안 우유 당번을 맡고 체육 행사에서 반이 1등을 하도록 도움.'],
    ['상', '1년 동안 우유 당번을 맡아 봉사상을 받음.'],
    ['대회라는 말', '1년 동안 우유 당번을 맡고 체육대회를 준비함.'],
    ['성적', '1년 동안 우유 당번을 맡고 성적이 크게 오름.'],
  ])('초안에 %s이 남으면 담임에게 넘기지 않고 다시 쓰게 함', async (_n, bad) => {
    const f = fake({ write: [withFirst(bad), draft()] });
    const r = await run(f.ai, { prepared: withSports() });
    expect(r).toMatchObject({ status: 'passed', writes: 2 });
    expect(f.calls.filter((c) => c.role === 'write')[1]!.user).toContain('[고칠 점]');
  });

  it('끝까지 남으면 그 문장을 빼고, 남은 글에는 금지 사실이 없음', async () => {
    const r = await run(fake({ write: [withFirst('1년 동안 우유 당번을 맡고 체육 행사에서 반이 1등을 하도록 도움.')] }).ai, { prepared: withSports() });
    expect(r.status).toBe('passed');
    if (r.status === 'passed') expect(r.text).not.toMatch(/1등|대회|상을|순위/);
  });

  it('지시문에도 같은 규칙이 있음: 행사 이름은 바꿔 쓰고 결과·상은 빼며, 돌려 쓰지 않음', async () => {
    const { readFileSync } = await import('node:fs');
    const read = (f: string) => readFileSync(new URL(`../../src/homeroom/ai/knowledge/${f}`, import.meta.url), 'utf8');
    const write = read('작성지침.md');
    expect(write).toContain('「체육 행사」');
    expect(write).toContain('다른 말로 돌려 쓰지 않는다');
    expect(write).not.toContain('「대회」를 「행사」로 바꾸어 우회 기재할 수 없음');
    expect(read('심사_품질.md')).toContain('돌려 쓴 것도 떨어뜨린다');
    expect(read('근거판정.md')).toContain('버리지 않는다');
  });
});

describe('실제 AI 시험에서 나온 흠', () => {
  const only = (id: string, text: string, sentence: string, over: Partial<Sentence>, extra: Partial<VerifyInput> = {}) => {
    const p = plan({ facts: [{ source: id, quote: text, competency: '성실·책임', strength: 'once' }], skipped: [] });
    const s = S(sentence, id, text, { strength: 'once', ...over });
    return run(fake({ plan: [p], write: [draft({ sentences: [s] as never })], grounding: [allOk(1)] }).ai, { prepared: confirm(input({ items: [{ id, text, selected: true }] })), ...extra });
  };
  const J = '책임감 있는 모습을 보임';
  it.each([
    ['할 일을 세 개씩 적고 지움', '할 일을 세 개씩 적고 지우는 등 책임감 있는 모습을 보임.'],
    ['글씨가 작대서 그림으로 바꿔 설명함', '글씨가 작다는 말에 그림으로 바꾸어 설명하며 알기 쉽게 전하려는 책임감 있는 모습을 보임.'],
    ['짝이 책이 없대서 같이 보자고 함', '책이 없다는 짝에게 같이 보자고 하는 등 책임감 있는 모습을 보임.'],
    ['서로 하고 싶은 자리가 겹쳐서 바꿔 하자고 말함', '서로 원하는 자리가 겹치자 바꿔 하자고 말하는 등 책임감 있는 모습을 보임.'],
  ])('근거에 있는 보통 말을 이름이나 목표로 보지 않음: %s', async (text, sentence) => expect(await only('q5', text, sentence, { judgment: J })).toMatchObject({ status: 'passed', writes: 1, flaws: [] }));
  it('판정표에 있는 말은 이름으로 보지 않고, 지어낸 이름은 그대로 막음', async () => {
    const g = guides.map((x) => (x.name === '성실·책임' ? { ...x, wording_once: ['주변을 살피고 알리는 책임감 있는 모습을 보임'] } : x));
    expect(await only('q5', '깨진 컵을 보고 말함', '깨진 컵을 보고 말하며 알리는 책임감 있는 모습을 보임.', { judgment: J }, { guides: g })).toMatchObject({ status: 'passed', flaws: [] });
    expect(await only('q5', '깨진 컵을 보고 말함', '깨진 컵을 보고 태윤에게 말하며 책임감 있는 모습을 보임.', { judgment: J }, { guides: g })).toMatchObject({ status: 'rejected', writes: 3, flaws: [{ type: '이름' }, { type: '이름' }, { type: '이름' }] });
  });
  it('인용은 AI가 바꾸어 적어도 뼈대의 것으로 채움', async () => {
    const s = { ...good[0]!, evidence: [{ source: 'q5', quote: '우유 당번을 함' }] };
    const r = await run(fake({ write: [draft({ sentences: [s, good[1]!] })] }).ai);
    expect(r).toMatchObject({ status: 'passed', writes: 1 });
    expect(r.status === 'passed' && r.draft.sentences[0]!.evidence).toEqual([{ source: 'q5', quote: '우유 당번을 1년 했음' }]);
  });
  it('judgment 칸만 다르게 적었으면 문장의 판단으로 바로잡고, 판단이 없으면 떨어뜨림', async () => {
    const bad = (text: string) => draft({ sentences: [good[0]!, { ...good[1]!, text, judgment: '배려심을 보여 줌' }] as never });
    const r = await run(fake({ write: [bad('친구에게 노트를 빌려주며 친구를 배려하는 모습을 보임.')] }).ai);
    expect(r).toMatchObject({ status: 'passed', writes: 1, draft: { sentences: [{}, { judgment: '친구를 배려하는 모습을 보임' }] } });
    expect(await run(fake({ write: [bad('친구에게 노트를 빌려줌.'), draft()] }).ai)).toMatchObject({ writes: 2, flaws: [{ type: '행동만 있음' }] });
    expect(await run(fake({ write: [bad('친구에게 노트를 빌려주며 이끄는 모습을 보임.'), draft()] }).ai)).toMatchObject({ writes: 2, flaws: [{ rule: 'L01' }] });
  });
  it('끝까지 걸린 문장은 빼고, 통과한 문장만 내며, 뺀 근거를 알림', async () => {
    const r = await run(fake({ grounding: [badAt(2, '[부풀림] 큼')] }).ai);
    expect(r).toMatchObject({ status: 'passed', writes: 3, text: good[0]!.text });
    expect(r.status === 'passed' && r.unused).toEqual([{ source: 'q2', reason: '행동 없음' }, { source: 'q1', reason: '검사에 걸려 뺌' }]);
  });
  it('어느 문장인지 모르는 품질 이유만 남으면 근거 대조를 통과한 문장을 모두 내고 그 이유를 주의로 붙임', async () => {
    const r = await run(fake({ quality: ['{"pass":false,"reasons":["[나열] 이어지지 않음"]}'] }).ai);
    expect(r).toMatchObject({ status: 'passed', writes: 3 });
    expect(r.status === 'passed' && r.draft.sentences).toHaveLength(2);
    expect(r.status === 'passed' && r.findings.some((x) => x.rule === 'Q01')).toBe(true);
  });
  it.each([
    ['[없는 사실] 근거에 없는 장면을 지어냄'],
    ['[부풀림] 행동보다 큰 칭찬'],
    ['[어색한 말] 근거에 없는 내용이 섞여 어색함'],
    ['내용이 과장됨'],
  ])('어느 문장인지 적지 않은 품질 이유가 지어냄·과장이면 주의로 낮추지 않고 통과시키지 않음: %s', async (reason) => {
    const r = await run(fake({ quality: [JSON.stringify({ pass: false, reasons: [reason] })] }).ai);
    expect(r.status).toBe('rejected');
  });
  it('유형 없이 말씨만 지적한 품질 이유는 주의로 붙여 냄', async () => {
    const r = await run(fake({ quality: ['{"pass":false,"reasons":["문장 호흡이 어색함"]}'] }).ai);
    expect(r).toMatchObject({ status: 'passed', writes: 3 });
  });
  it.each<[string, Parameters<typeof fake>[0]]>([
    ['모든 문장이 걸림', { grounding: [badAt(1, '큼')], quality: ['{"pass":false,"reasons":["[어색한 말] 2번 문장: 걸림"]}'] }],
    ['다른 심사 답이 깨짐', { grounding: [badAt(1, '큼')], quality: ['통과'] }],
  ])('남길 문장이 없거나 알 수 없으면 글 없이 검사 미통과와 걸린 점을 돌려줌(근거 부족으로 돌리지 않음): %s', async (_n, x) => {
    const r = await run(fake(x).ai);
    expect(r).toMatchObject({ status: 'rejected', writes: 3 });
    expect(r.status === 'rejected' && r.reasons.length).toBeGreaterThan(0);
  });
  it('「딱히 없음」은 되묻지 않음', async () => {
    const r = await run(fake({}).ai, { prepared: confirm(input({ items: [{ id: 'q2', text: '없음', selected: true }, { id: 'q3', text: '조별 과제', selected: true }] })) });
    // 「없음」은 낱말뿐인 답으로 보지 않으므로 근거 판정까지는 감
    expect(r.status === 'insufficient' ? r.questions.join() : r.status).not.toContain('없음');
  });
});

describe('학생 입장의 말', () => {
  const words = (t: string) => studentVoice(t).map((x) => x.word);
  it.each<[string, string]>([
    ['뜀틀이 무서웠지만 계속 시도해 4단을 넘음.', '무서웠지만'],
    ['반 회의 사회를 처음으로 맡아 떨렸지만 끝까지 함.', '떨렸지만'],
    ['떨리는 상황에서도 끝까지 함.', '떨리는'],
    ['떨림을 안고도 사회를 봄.', '떨림을'],
    ['연습이 힘들었으나 이어 감.', '힘들었으나'],
    ['발표가 어려웠지만 마침.', '어려웠지만'],
    ['긴장됐지만 노래를 부름.', '긴장됐지만'],
    ['궁금해서 책을 찾아봄.', '궁금해서'],
    ['작품을 완성해 뿌듯했음.', '뿌듯했음'],
    ['계속해서 이제 조금 들림.', '들림'],
    ['치수를 두 번 재야 한다는 것을 알게 됨.', '알게 됨'],
    ['친구 말도 옳다고 보고 가위바위보를 하자고 함.', '옳다고 보고'],
    ['습관을 줄이려고 필기를 색으로 나눔.', '줄이려고'],
    ['서로 하고 싶은 자리가 겹치자 바꿈.', '하고 싶은'],
    ['친구 말도 맞는다는 생각에 둘 다 해 봄.', '맞는다는 생각에'],
    ['정리를 잘하고픈 마음에 색으로 나눔.', '잘하고픈'],
    ['제가 우리 반을 이끎.', '제가'],
    ['말이 적은 편이나 정리를 잘함.', '적은 편이나'],
  ])('찾음: %s', (t, w) => expect(words(t)).toEqual([w]));
  it.each([
    '처음에는 뜀틀을 무서워하는 모습을 보였으나 계속 시도해 4단을 넘음.', '떨리는 모습을 보였지만 끝까지 함.', '긴장한 모습을 보였으나 노래를 부름.', '무서워하던 뜀틀을 넘음.', '떨리는 목소리로 발표를 마침.',
    '속상해하는 친구의 말을 끝까지 들음.', '친구를 배려하는 마음이 있어 짐을 들어 줌.', '진로를 알아보려는 태도를 보이며 책을 읽음.', '환경을 생각해 분리배출을 함.', '환경을 생각하는 태도를 보임.',
    '어려움에도 물러서지 않는 모습을 보임.', '어려운 과제를 다시 풂.', '들리는지 묻고 다시 발표함.', '같이 보자고 함.', '친구 편을 들어 줌.', '종이를 떨어뜨리지 않고 옮김.', '안내문을 읽고 보고서를 씀.', '의견을 듣고 보고함.', '깨진 컵을 알림.',
  ])('교사가 본 말은 그대로 둠: %s', (t) => expect(words(t)).toEqual([]));

  const at = async (text: string, sentence: string, more: Reply[] = []) => {
    const p = plan({ facts: [{ source: 'q5', quote: text, competency: '끈기·성장', strength: 'once' }], skipped: [] });
    const s = (x: string) => draft({ sentences: [S(x, 'q5', text, { competency: '끈기·성장', judgment: '끈기 있는 모습을 보임', strength: 'once' })] as never });
    const f = fake({ plan: [p], write: [s(sentence), ...more.map((m) => s(m as string))], grounding: [allOk(1)] });
    return { r: await run(f.ai, { prepared: confirm(input({ items: [{ id: 'q5', text, selected: true }] })) }), f };
  };
  it('걸리면 교사가 본 모습으로 고치게 하고, 뼈대에도 미리 알림', async () => {
    const { r, f } = await at('뜀틀 무서웠는데 계속 해서 4단 넘음', '뜀틀이 무서웠지만 계속 해서 4단을 넘으며 끈기 있는 모습을 보임.', ['처음에는 뜀틀을 무서워하는 모습을 보였으나 계속 해서 4단을 넘으며 끈기 있는 모습을 보임.']);
    expect(r).toMatchObject({ status: 'passed', writes: 2, flaws: [{ type: '학생 입장', rule: 'L06' }] });
    const [first, again] = f.calls.filter((c) => c.role === 'write').map((c) => c.user);
    expect(first).toContain('말투: 「무서웠는데」');
    expect(again).toContain('1번 문장 [학생 입장]');
  });
  it('근거에 없는 감정을 더하면 떨어뜨림', async () => {
    const { r } = await at('줄넘기를 연습해 열 번 넘음', '처음에는 줄넘기를 어려워하는 모습을 보였으나 연습해 열 번을 넘으며 끈기 있는 모습을 보임.', ['줄넘기를 연습해 열 번을 넘으며 끈기 있는 모습을 보임.']);
    expect(r).toMatchObject({ status: 'passed', writes: 2, flaws: [{ type: '없는 사실', rule: 'L07' }] });
  });
  it('뜻이 같은 꾸밈말이 겹치면 떨어뜨림', () => {
    const c = (t: string) => checkVoice({ sentences: [S(t, 'q7', '짝에게 풀을 빌려줌')] } as never).map((x) => x.rule);
    expect(c('상대의 필요를 살펴 돕는 배려하는 모습을 보임.')).toEqual(['L08']);
    expect(c('짝을 돕는 등 배려하는 모습을 보임.')).toEqual([]);
  });
  it('「처음에는」 뒤에 달라진 행동이 없으면 떨어뜨림', async () => {
    const { r } = await at('뜀틀을 연습함', '처음에는 뜀틀을 연습하며 끈기 있는 모습을 보임.', ['뜀틀을 연습하며 끈기 있는 모습을 보임.']);
    expect(r).toMatchObject({ status: 'passed', writes: 2, flaws: [{ rule: 'L06' }] });
  });
});

describe('이름만 있는 답', () => {
  it.each(['급식 당번 한 번', '도서관 봉사를 하루 함', '체육 부장', '급식 도우미를 한 번 함.'])('쓰지 않음: %s', (t) => expect(isNameOnly(t)).toBe(true));
  it.each(['우유 당번을 1년 했음', '체육 부장이라 공 챙김', '쓰레기 줍는 봉사 함', '영상 만들때 자막 담당', '반장을 도와 의자를 나름', '학급 행사에서 풍선을 붙임'])('씀: %s', (t) => expect(isNameOnly(t)).toBe(false));
});

describe('한 반의 판단 문구 겹침', () => {
  it.each<[string, string, boolean]>([
    ['배려하는 모습을 보임', '친구를 배려하는 마음이 있어', true],
    ['정한 일을 거르지 않고 이어 가는 성실한 태도를 지닌 학생으로', '정한 일을 거르지 않고 이어 가는 성실한 학생으로', true],
    ['상대의 필요를 살펴 돕는 모습을 보임', '친구의 불편을 덜어 주는 태도를 보임', false],
    ['배려하는 모습을 보임', '상대의 필요를 살펴 돕는 배려를 보임', false],
  ])('%s / %s → %s', (a, b, want) => expect(sameJudgment(a, b)).toBe(want));

  it('장부는 먼저 맡은 학생의 문구를 지키고, 자기 글을 다시 쓸 때는 걸리지 않음', () => {
    const book = new JudgmentBook();
    expect(book.claim('1', ['배려하는 모습을 보임'])).toEqual([]);
    expect(book.claim('2', ['끈기 있는 모습을 보임', '친구를 배려하는 마음이 있어'])).toEqual([1]);
    expect(book.claim('1', ['배려하는 태도를 보임'])).toEqual([]);
    book.set('1', []);
    expect(book.claim('2', ['친구를 배려하는 마음이 있어'])).toEqual([]);
  });

  const text = '짝에게 노트를 빌려줌';
  const p = plan({ facts: [{ source: 'q1', quote: text, competency: '배려·공감', strength: 'once' }], skipped: [] });
  const s = (j: string) => draft({ sentences: [S(`짝에게 노트를 빌려주며 ${j}.`, 'q1', text, { competency: '배려·공감', judgment: j, strength: 'once' })] as never });
  const go = (book: JudgmentBook, js: string[]) => {
    const f = fake({ plan: [p], write: js.map(s), grounding: [allOk(1)] });
    const i = input({ items: [{ id: 'q1', text, selected: true }] });
    return run(f.ai, { prepared: confirm(i), judgments: book }).then((r) => ({ r, f }));
  };
  it('겹치면 다른 문구를 알려 주고 고쳐 쓰게 함. 다른 학생의 판단은 AI에 보내지 않음', async () => {
    const book = new JudgmentBook([{ id: 'zz', judgments: ['배려하는 태도를 보임'] }, { id: 'yy', judgments: ['우산을 씌워 주는 배려를 보임'] }]);
    const { r, f } = await go(book, ['배려하는 모습을 보임', '짝을 배려하고 돕는 모습을 보임']);
    expect(r).toMatchObject({ status: 'passed', writes: 2, flaws: [{ type: '같은 판단', rule: 'L09' }] });
    expect(f.calls.map((c) => c.user).join()).not.toContain('우산');
    expect(book.entries()).toHaveLength(3);
  });
  it('겹친 것만 흠이던 문장은, 고쳐 쓰다 다른 흠이 생기면 되살림', async () => {
    const book = new JudgmentBook([{ id: 'zz', judgments: ['배려하는 태도를 보임'] }]);
    const { r } = await go(book, ['배려하는 모습을 보임', '늘 짝을 배려하며 돕는 모습을 보임', '늘 짝을 배려하며 돕는 모습을 보임']);
    expect(r).toMatchObject({ status: 'passed', writes: 3, text: '짝에게 노트를 빌려주며 배려하는 모습을 보임.' });
  });
  it('끝까지 겹쳐도 글을 버리지 않고 주의로 알림', async () => {
    const book = new JudgmentBook([{ id: 'zz', judgments: ['배려하는 태도를 보임'] }]);
    const { r } = await go(book, ['배려하는 모습을 보임', '배려하는 모습을 보임', '배려하는 모습을 보임']);
    expect(r).toMatchObject({ status: 'passed', writes: 3 });
    expect((r as { findings: { rule: string; level: string }[] }).findings).toContainEqual(expect.objectContaining({ rule: 'L09', level: 'warn' }));
  });
});

it('심사 AI의 이유에 쓰지 않기로 한 말이 있으면 바꿈', () => {
  const g = '\uacac';
  expect(flawOfReason('quality', `[부풀림] 1번 문장: 남과 ${g}준 칭찬. 다른 일과 ${g}주어 큼. 그 \uae4c\ub2ed이 없음`).reason).toBe('남과 비교한 칭찬. 다른 일과 비교해 큼. 그 이유가 없음');
});

describe('작업군49: 근거 심사와 문장 검사가 같은 꼴을 같게 봄', () => {
  const kinds = (t: string) => studentVoice(t).map((x) => `${x.kind}:${x.word}`);
  it('「~하려고 했다」 근거를 「~하려 함」 「~하고자 함」으로 쓴 문장은 학생 입장의 말로 막지 않음', () => {
    expect(kinds('2학기에는 친구의 잘한 점만 말하려 하며 칭찬하는 모습을 보임.')).toEqual([]);
    expect(kinds('2학기에는 친구의 잘한 점만 말하고자 함.')).toEqual([]);
  });
  it('초안에 「~하려고 했다·노력함」을 그대로 옮기면 시도 꼴로 고치라고 알림. 목적으로 쓴 「~하려고」는 예전처럼 빼라고 함', () => {
    expect(kinds('잘한 것만 말하려고 노력함.')).toEqual(['tried:말하려고']);
    expect(kinds('잘한 것만 말하려고 했음.')).toEqual(['tried:말하려고']);
    expect(kinds('습관을 줄이려고 필기를 색으로 나눔.')).toEqual(['thought:줄이려고']);
    const draft = { status: 'ok', sentences: [{ text: '잘한 것만 말하려고 노력함.', evidence: [] }] } as never;
    expect(checkVoice(draft).map((f) => f.reason).join()).toContain('「~하려 함」');
  });
  it('근거에 「~하려고」가 적혀 있으면 뼈대 안내도 시도 꼴로 쓰라고 함', () => {
    // voiceHint는 messages.ts가 뼈대에 붙임. 여기서는 studentVoice의 종류로 확인
    expect(kinds('9월부터는 잘한 것만 말하려고 했다.')).toEqual(['tried:말하려고']);
  });
  it('두 심사 지시문이 같은 기준을 적고, 지어냄을 막는 기준은 그대로 남음', async () => {
    const { readFileSync } = await import('node:fs');
    const read = (f: string) => readFileSync(new URL(`../../src/homeroom/ai/knowledge/${f}`, import.meta.url), 'utf8');
    const grounding = read('심사_근거대조.md');
    const quality = read('심사_품질.md');
    // 8-3: 시도 꼴은 두 심사 모두 통과, 단정은 근거 심사에서 막음
    expect(grounding).toContain('「~하려 함」, 「~하고자 함」, 「~하려 애씀」처럼 해 보려 한 일로 쓴 것');
    expect(grounding).toContain('「잘한 것만 말하려고 했다」를 「잘한 것만 말함」으로 쓴 것');
    expect(quality).toContain('「~하려 함」, 「~하고자 함」, 「~하려 애씀」처럼 해 보려 한 일로 쓴 것');
    // 8-4: 같은 학생의 다른 답에 있는 장소로 채운 것은 두 심사 모두 근거에 있는 말
    expect(grounding).toContain('같은 학생이 다른 답에 적은 사실로 같은 일의 장소, 때, 상대를 채운 것');
    expect(quality).toContain('같은 학생의 다른 답에 적힌 장소나 상대로 채운 것은 근거에 있는 말이다');
    // 지어냄 기준: 응답에 없는 결과·장소는 여전히 떨어짐
    expect(grounding).toContain('- **없는 사실**: 근거에 없는 장면, 역할, 장소, 때, 방법, 결과, 주변의 반응, 속마음, 배운 점.');
    expect(grounding).toContain('「줄이 빨리 줄어듦」이 근거에 없다');
    expect(grounding).toContain('받은 근거 어디에도 없는 장소나 상대를 넣었으면 [없는 사실]이다');
    expect(grounding).toContain('근거에 「~하려고」가 없는데 이런 말을 더했으면 [없는 사실]이다');
  });
});
