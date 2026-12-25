import { describe, expect, it } from 'vitest';
import {
  type DraftInput, type DraftOutput, type ToneAxisId, type ToneDecisionInput, type ToneDecisionRaw, type TonePair, type TonePairsOutput, type TonePick,
  AXIS_COUNTS, TONE_AXES, TONE_PAIR_BANK, addToneRequest, draftRequests, draftRetryNote, draftSoftCheck, draftTask, encodeAxis, finalizeToneDecision,
  finalizeTonePairs, parseAxis, planTonePairs, readToneDecision, renderToneDecision, runTask, toneDecisionTask, tonePairProblems, tonePairsTask,
  tonePreviewTask, toneTargets,
} from '../../src/ai/tasks';
import { type Provider, emptyUsage } from '../../src/ai/types';

const AXES = Object.keys(AXIS_COUNTS) as ToneAxisId[];

/** 미리 정한 답을 차례로 돌려주는 가짜 프로바이더 */
function fake(replies: unknown[]): { provider: Provider; users: string[] } {
  const users: string[] = [];
  return {
    users,
    provider: {
      id: 'anthropic', model: 'fake',
      async generateJSON<T>(p: { user: string }) {
        users.push(p.user);
        return { data: replies[Math.min(users.length - 1, replies.length - 1)] as T, usage: emptyUsage(), model: 'fake' };
      },
    },
  };
}

const pairsInput = { mode: 'subject' as const, subjectName: '과학', seed: 3 };
const EMPTY: ToneDecisionRaw = { readings: [], rules: [], past: [], requestRules: [] };

/** 미리 써 둔 10문제에서 축마다 정한 쪽을 고름(둘째 값이 있으면 두 번째 문제는 그쪽) */
function pickBy(want: Partial<Record<ToneAxisId, [string, string?]>>): { pairs: TonePair[]; picks: TonePick[] } {
  const { pairs } = finalizeTonePairs(pairsInput, null);
  const seen = new Map<string, number>();
  const picks = pairs.flatMap((p): TonePick[] => {
    const ax = parseAxis(p.axis)!;
    const i = seen.get(ax.axis) ?? 0;
    seen.set(ax.axis, i + 1);
    const w = want[ax.axis];
    if (!w) return [];
    const side = (i ? w[1] : undefined) ?? w[0];
    return [{ no: p.no, picked: ax.a === side ? 'a' : 'b' }];
  });
  return { pairs, picks };
}

const ALL: Record<ToneAxisId, [string, string?]> = {
  opening: ['activity'], join: ['split'], ending: ['act'], focus: ['act'], wording: ['easy'], modifier: ['plain'],
};
const decisionInput = (want: Partial<Record<ToneAxisId, [string, string?]>>, more: Partial<ToneDecisionInput> = {}): ToneDecisionInput => ({
  mode: 'subject', subjectName: '과학', ...pickBy(want), ...more,
});
const nosOf = (input: ToneDecisionInput, axis: ToneAxisId): number[] => input.pairs.filter((p) => parseAxis(p.axis)?.axis === axis).map((p) => p.no);

describe('10문제 만들기', () => {
  it('미리 써 둔 쌍은 모두 한 축만 다른 문장', () => {
    for (const axis of AXES) {
      expect(TONE_PAIR_BANK[axis].length).toBeGreaterThanOrEqual(AXIS_COUNTS[axis]);
      for (const [f, s] of TONE_PAIR_BANK[axis]) expect(tonePairProblems(axis, f, s), `${axis}: ${f}`).toEqual([]);
    }
  });

  it('어느 씨앗이든 10문제, 두 번 묻는 축은 A·B 자리를 바꾸고 다섯 문제 떨어짐', () => {
    for (let seed = 0; seed < 50; seed++) {
      const plan = planTonePairs(seed);
      expect(plan.map((s) => s.no)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      expect(plan.filter((s) => s.aSide === 0)).toHaveLength(5);
      for (const axis of AXES) {
        const mine = plan.filter((s) => s.axis === axis);
        expect(mine).toHaveLength(AXIS_COUNTS[axis]);
        if (mine.length === 2) {
          expect(mine[1]!.no - mine[0]!.no).toBe(5);
          expect(mine[0]!.aSide).not.toBe(mine[1]!.aSide);
        }
      }
    }
  });

  it('두 가지가 함께 달라진 쌍을 걸러냄', () => {
    const [f, s] = TONE_PAIR_BANK.ending[0]!;
    expect(tonePairProblems('ending', f, s.replace('비교하고', '꼼꼼히 비교하고')).join()).toMatch(/꾸미는 말/);
    expect(tonePairProblems('ending', f, f)).toEqual(['두 문장이 같음']);
    const [o1] = TONE_PAIR_BANK.opening[0]!;
    expect(tonePairProblems('opening', o1, o1.replace('나란히', '함께')).join()).toMatch(/순서가 바뀌지 않음/);
    const [m1, m2] = TONE_PAIR_BANK.modifier[0]!;
    expect(tonePairProblems('modifier', m2, m1).length).toBeGreaterThan(0);
  });

  const bankOut = (): TonePairsOutput => {
    const used = new Map<string, number>();
    return {
      pairs: planTonePairs(3).map((s) => {
        const i = used.get(s.axis) ?? 0;
        used.set(s.axis, i + 1);
        const [first, second] = TONE_PAIR_BANK[s.axis][i]!;
        return { no: s.no, topic: '소재', first, second };
      }),
    };
  };

  it('맞는 답은 그대로 쓰고, 두 개까지 틀리면 다시 부르지 않고 채움', async () => {
    const out = bankOut();
    expect(finalizeTonePairs(pairsInput, out).replaced).toEqual([]);
    out.pairs[0]!.second = out.pairs[0]!.first;
    const f = fake([out]);
    const res = await runTask(f.provider, tonePairsTask, pairsInput);
    expect(f.users).toHaveLength(1);
    const done = finalizeTonePairs(pairsInput, res.data);
    expect(done.replaced).toEqual([1]);
    expect(done.pairs).toHaveLength(10);
  });

  it('많이 틀려도 한 번만 더 부름', async () => {
    const out = bankOut();
    for (const p of out.pairs.slice(0, 4)) p.second = p.first;
    const f = fake([out]);
    await runTask(f.provider, tonePairsTask, pairsInput);
    expect(f.users).toHaveLength(2);
    expect(f.users[1]).toContain('1, 2, 3, 4번만 새로');
  });
});

describe('말투 결정', () => {
  it('두 번 같으면 높음, 한 번이면 낮음, 엇갈리면 정하지 않음', () => {
    const input = decisionInput({ ...ALL, opening: ['activity', 'learned'] });
    const { decision } = finalizeToneDecision(input, null);
    const by = new Map(decision.rules.map((r) => [r.axis, r]));
    expect(by.get('ending')).toMatchObject({ side: 'act', confidence: 'high', evidenceNos: nosOf(input, 'ending') });
    expect(by.get('wording')).toMatchObject({ side: 'easy', confidence: 'low' });
    expect(by.has('opening')).toBe(false);
    expect(decision.undecided.map((u) => u.axis)).toEqual(['opening']);
    expect(toneTargets(decision)).toEqual({ join: 'split', ending: 'act', focus: 'act' });
    expect(toneTargets(decision, 'low').modifier).toBe('plain');
  });

  it('근거 없는 규칙, 센 결과와 다른 규칙, 지어낸 인용은 버림', () => {
    const input = decisionInput({ ...ALL, opening: ['activity', 'learned'] });
    const [end1] = nosOf(input, 'ending');
    const { decision, dropped } = finalizeToneDecision(input, {
      ...EMPTY,
      rules: [
        { axis: 'ending', side: 'act', rule: '문장 끝을 한 일로 맺을 것', evidence: [{ no: end1!, quote: '설명함' }] },
        { axis: 'join', side: 'joined', rule: '길게 이을 것', evidence: [{ no: nosOf(input, 'join')[0]!, quote: '' }] },
        { axis: 'opening', side: 'activity', rule: '활동을 먼저 쓸 것', evidence: [{ no: nosOf(input, 'opening')[0]!, quote: '' }] },
        { axis: 'focus', side: 'act', rule: '근거 번호가 틀린 규칙', evidence: [{ no: 99, quote: '' }] },
        { axis: '어려움', side: '따로', rule: '어려움을 한 문장으로 쓸 것', evidence: [{ no: 1, quote: '' }] },
        { axis: '', side: '', rule: '지어낸 공통점', evidence: [1, 2, 3].map((no) => ({ no, quote: '없는 구절' })) },
      ],
    });
    expect(dropped).toHaveLength(5);
    expect(decision.rules.find((r) => r.axis === 'ending')!.rule).toBe('문장 끝을 한 일로 맺을 것');
    expect(decision.rules.find((r) => r.axis === 'join')!.side).toBe('split');
    expect(renderToneDecision(decision)).not.toMatch(/어려움|지어낸|길게 이을 것|근거 번호가 틀린/);
    for (const r of decision.rules) expect(r.evidenceNos.length + r.requestNos.length).toBeGreaterThan(0);
  });

  it('말로 고친 것은 고른 것을 덮고, 다시 결정해도 남음', () => {
    const requests = addToneRequest([], '드러남으로 끝내는 문장도 섞어 주세요');
    const ask: ToneDecisionRaw = { ...EMPTY, requestRules: [{ requestNo: 1, rule: '드러난 모습으로도 맺을 것', axis: 'ending', side: 'shown' }] };
    const input = decisionInput(ALL, { requests });
    const one = finalizeToneDecision(input, ask).decision;
    expect(one.rules.filter((r) => r.axis === 'ending')).toMatchObject([{ side: 'shown', requestNos: [1], confidence: 'high' }]);
    const next = { ...input, requests: addToneRequest(one.requests, '문장을 더 짧게 써 주세요') };
    expect(toneDecisionTask.build(next).user).toContain('1. 드러남으로 끝내는 문장도 섞어 주세요\n2. 문장을 더 짧게');
    // AI가 요청을 풀어 쓰지 못해도 원문은 남아 초안에 들어감
    const two = finalizeToneDecision(next, null).decision;
    expect(renderToneDecision(two)).toContain('드러남으로 끝내는 문장도 섞어 주세요');
    expect(addToneRequest(next.requests, '드러남으로 끝내는 문장도 섞어 주세요')).toEqual(['문장을 더 짧게 써 주세요', '드러남으로 끝내는 문장도 섞어 주세요']);
  });

  it('섞어 달라는 요청은 정하지 않음, 뒤 요청이 앞섬', () => {
    const input = decisionInput(ALL, { requests: ['드러남으로 끝내 주세요', '끝맺음은 섞어 주세요'] });
    const { decision } = finalizeToneDecision(input, {
      ...EMPTY,
      requestRules: [
        { requestNo: 1, rule: '드러난 모습으로 맺을 것', axis: 'ending', side: 'shown' },
        { requestNo: 2, rule: '끝맺음을 섞을 것', axis: 'ending', side: 'none' },
      ],
    });
    expect(toneTargets(decision, 'low').ending).toBeUndefined();
    expect(decision.undecided.some((u) => u.axis === 'ending')).toBe(true);
    expect(decision.rules.some((r) => r.rule === '드러난 모습으로 맺을 것')).toBe(false);
  });

  it('모르는 이름표의 문제는 AI가 읽고 세는 일은 코드가 함', () => {
    const pairs: TonePair[] = [1, 2, 3].map((no) => ({ no, axis: no < 3 ? '가나' : '다라', a: `첫째 문장 ${no}을 씀.`, b: `둘째 문장 ${no}을 적음.` }));
    const input: ToneDecisionInput = { mode: 'subject', subjectName: '과학', pairs, picks: [{ no: 1, picked: 'a' }, { no: 2, picked: 'b' }, { no: 3, picked: 'a' }] };
    const raw: ToneDecisionRaw = {
      ...EMPTY,
      readings: [
        { no: 1, axis: '바뀐 이름', picked: '첫째', other: '둘째' }, { no: 2, axis: '가나', picked: '둘째', other: '첫째' },
        { no: 3, axis: '다라', picked: '첫째', other: '둘째' },
      ],
      rules: [{ axis: '다라', side: '첫째', rule: '첫째처럼 쓸 것', evidence: [{ no: 3, quote: '첫째' }] }],
    };
    expect(toneDecisionTask.softCheck!(raw, input).fix).toEqual([]);
    expect(toneDecisionTask.softCheck!(EMPTY, input).fix).toHaveLength(3);
    const { decision } = finalizeToneDecision(input, raw);
    expect(decision.undecided.map((u) => u.axis)).toEqual(['가나']);
    expect(decision.rules).toMatchObject([{ axis: '다라', side: '첫째', rule: '첫째처럼 쓸 것', confidence: 'low' }]);
  });

  it('저장했다 읽어도 같고, 옛 저장본은 null', () => {
    const { decision } = finalizeToneDecision(decisionInput(ALL, { requests: ['짧게 써 주세요'] }), { ...EMPTY, requestRules: [{ requestNo: 1, rule: '짧게 쓸 것', axis: '', side: '' }] });
    expect(readToneDecision(JSON.parse(JSON.stringify(decision)))).toEqual(decision);
    for (const old of [undefined, null, '', {}, { version: 1 }, { text: '예전 말투 요약' }]) expect(readToneDecision(old)).toBeNull();
  });

  it('축마다 쪽 이름이 둘이고 설명이 있음', () => {
    for (const a of AXES) {
      const [x, y] = TONE_AXES[a].sides;
      expect(parseAxis(encodeAxis(a, y.id, x.id))).toEqual({ axis: a, a: y.id, b: x.id });
    }
    expect(parseAxis('ending|act|act')).toBeNull();
    expect(parseAxis('끝맺음')).toBeNull();
  });
});

describe('초안에 적용', () => {
  const tone = finalizeToneDecision(decisionInput(ALL), null).decision;
  const base: DraftInput = {
    mode: 'subject', subjectName: '과학', questions: [{ no: 1, text: '한 일은?' }],
    student: { label: '학생 A', answers: [{ no: 1, text: '식초와 비눗물에 지시약을 넣고 색을 비교했고 색이 다르게 변하는 것을 표로 적었다' }] },
    competencyOrder: ['자료 비교'], styleGuide: '요약 글', targetBytes: 300, maxBytes: 600, sampleSentences: ['예전 샘플 문장을 비교하여 설명함.'],
  };
  const other: DraftInput = { ...base, tone, student: { label: '학생 B', answers: [{ no: 1, text: '빛의 굴절을 물컵으로 실험해 그림으로 그렸다' }] } };
  const block = (i: DraftInput): string => /## 이 선생님의 말투[\s\S]*?(?=\n\n## 교실)/.exec(draftTask.build(i).user)![0];
  const out = (texts: string[]): DraftOutput => ({
    status: 'ok', evidencedCompetencies: [{ name: '자료 비교', reason: '색을 비교함', questionNos: [1] }], selected: ['자료 비교'],
    sentences: texts.map((text) => ({ text, questionNos: [1], evidence: '지시약을 넣고 색을 비교했고' })), insufficientReason: '', compliance: [],
  });

  it('모든 학생에게 같은 규칙, 옛 샘플과 요약은 넣지 않음', () => {
    expect(block({ ...base, tone })).toBe(block(other));
    const p = draftTask.build({ ...base, tone });
    expect(draftTask.build(other).system).toBe(p.system);
    expect(p.user).not.toMatch(/예전 샘플 문장|요약 글|샘플 말투 측정값/);
    expect(p.system).toContain('선생님이 말로 고친 것 > 자연스러운 우리말 > 정한 규칙');
  });

  it('결정이 없으면 예전 글 그대로', () => {
    const p = draftTask.build(base);
    expect(p.system).toContain('공통 작성 규칙 > 고른 샘플 문장 > 요청 목록 > 말투 요약 순으로 따른다.');
    expect(p.user).toContain('예전 샘플 문장');
    expect(p.system + p.user).not.toMatch(/이 선생님의 말투|undefined/);
  });

  it('말로 고친 것이 초안 요청의 맨 앞에 들어감', () => {
    expect(draftRequests({ ...base, tone: { ...tone, requests: ['짧게 써 주세요'] }, instructions: ['실험을 앞에'] })).toEqual(['짧게 써 주세요', '실험을 앞에']);
  });

  const GOOD = '식초와 비눗물에 지시약을 넣고 색을 비교하여 달라진 색을 표에 적어 설명함.';
  const BAD = '식초와 비눗물에 지시약을 넣고 색을 비교하여 달라진 색을 표에 적는 모습이 돋보임.';

  it('말투만 어긋나면 한 번만 다시 부르고 남으면 받음', async () => {
    const input = { ...base, tone, targetBytes: 200 };
    const soft = draftSoftCheck(out([BAD]), input);
    expect(soft.fix).toEqual([]);
    expect(soft.once!.join()).toMatch(/^문장 1\(.*한 일로 맺는/);
    const f = fake([out([BAD])]);
    const res = await runTask(f.provider, draftTask, input);
    expect(f.users).toHaveLength(2);
    expect(res.warnings.join()).toMatch(/한 일로 맺는/);
    const g = fake([out([BAD]), out([GOOD])]);
    expect((await runTask(g.provider, draftTask, input)).data.sentences[0]!.text).toBe(GOOD);
    expect(g.users).toHaveLength(2);
  });

  it('다시 받은 글이 더 나쁘면 또 부르지 않고 앞 글을 받음', async () => {
    const worse = out([GOOD]);
    worse.sentences[0]!.evidence = '응답에 전혀 없는 다른 이야기';
    const f = fake([out([BAD]), worse]);
    const res = await runTask(f.provider, draftTask, { ...base, tone, targetBytes: 200 });
    expect(f.users).toHaveLength(2);
    expect(res.data.sentences[0]!.text).toBe(BAD);
  });

  it('나누라는 이유가 있을 때만 문장 수를 바꾸게 함', () => {
    expect(draftRetryNote(out([GOOD]), ['문장 1: 이 문장은 둘로 나눌 것'])).not.toContain('문장 수와 순서도');
    expect(draftRetryNote(out([GOOD]), ['문장 1: 근거 없음'])).toContain('문장 수와 순서도 바꾸지 않는다');
  });

  it('미리보기도 같은 말투 글을 씀', () => {
    const p = tonePreviewTask.build({ mode: 'subject', subjectName: '과학', tone, material: ['지시약 실험을 함'] });
    expect(p.user).toContain(renderToneDecision(tone));
    expect(tonePreviewTask.softCheck!({ sentences: [BAD] }, { mode: 'subject', subjectName: '과학', tone }).fix.join()).toMatch(/한 일로 맺는/);
  });
});

describe('자연스러움이 말투보다 먼저', () => {
  const { decision } = finalizeToneDecision(decisionInput(ALL), null);
  const material = ['활동: 흙을 깔때기에 담아 물을 붓고 나온 양을 비교함', '배운 점: 알갱이가 큰 흙일수록 물이 빨리 빠진다는 것'];
  const input = { mode: 'subject' as const, subjectName: '과학', tone: decision, material };

  it('규칙은 경향으로, 보기는 하나씩만 주고 고른 문장 목록은 따로 넣지 않음', () => {
    const text = renderToneDecision(decision);
    expect(text).toContain('글 전체의 경향');
    expect(text).not.toContain('모든 문장에서 지킴');
    expect((text.match(/고른 문장:/g) ?? []).length).toBeLessThanOrEqual(decision.rules.length);
    const p = tonePreviewTask.build(input);
    expect(p.system).toContain('자연스러운 우리말이 말투보다 먼저');
    expect(p.system).toContain('한 일은 자료에 있는 그대로');
    expect(p.user).not.toContain('고른 문장 원문');
  });

  it('차례를 정한 규칙은 보기 문장 없이 말로만 알림(틀이 옮겨지지 않게)', () => {
    const opening = decision.rules.find((r) => r.axis === 'opening')!;
    const text = renderToneDecision(decision);
    expect(text).toContain(opening.axisName);
    const shown = decision.samples.find((s) => s.no === opening.evidenceNos[0])!.text;
    const other = { ...decision, rules: [{ ...opening, axis: '근거 위치', axisName: '근거 위치', sideName: '판단 먼저', rule: '판단을 먼저 쓴다.' }] };
    expect(renderToneDecision({ ...decision, rules: [opening] })).not.toContain(shown);
    expect(renderToneDecision(other)).not.toContain(shown);
    expect(text).toContain('고른 문장:');
  });

  it('초안: 보기에서 고른 문항과 적은 분량을 알리고, 고른 문구를 옮기거나 부풀리면 한 번 다시 씀', () => {
    const d: DraftInput = {
      mode: 'subject', subjectName: '과학', competencyOrder: ['탐구'], styleGuide: '', targetBytes: 1500, maxBytes: 1650, tone: decision,
      questions: [{ no: 1, text: '한 일', choice: true }, { no: 2, text: '알게 된 것' }],
      student: { label: '학생 A', answers: [{ no: 1, text: '측정 결과를 표에 옮겨 적었다' }, { no: 2, text: '흙마다 물이 빠지는 빠르기가 달랐다' }] },
    };
    const { user } = draftTask.build(d);
    expect(user).toContain('### 보기에서 고른 답');
    expect(user).toContain('## 이 학생의 분량');
    const out = {
      status: 'ok', insufficientReason: '', evidencedCompetencies: [], selected: [], compliance: [],
      sentences: [{ text: '측정 결과를 표에 옮겨 적고 흙마다 물이 빠지는 빠르기가 다름을 알아냄.', questionNos: [1, 2], evidence: '' }],
    } as unknown as DraftOutput;
    expect(draftSoftCheck(out, d).note.join()).toContain('보기 문구');
    // 「카드뉴스」는 수업에서 만든 것이지 교실 밖 출처가 아님
    const src = (text: string): string => JSON.stringify(draftSoftCheck({ ...out, sentences: [{ ...out.sentences[0]!, text }] }, d).note);
    expect(src('카드뉴스를 만들어 물 빠짐을 알림.')).not.toContain('뉴스');
    expect(src('뉴스를 보고 물 빠짐을 알아봄.')).toContain('뉴스');
    const { tone: _, ...old } = d;
    expect(draftTask.build(old as DraftInput).user).not.toContain('보기에서 고른 답');
    // 작업군51 B1: 말투를 정하지 않은 글에도 적은 분량을 알림(하한에 맞추려고 부풀리지 않게)
    expect(draftTask.build(old as DraftInput).user).toContain('## 이 학생의 분량');
  });

  it('미리보기: 토막 문장과 자료에 없는 「설명함」은 다시 쓸 이유, 자료가 없으면 서술어는 보지 않음', () => {
    const out = { sentences: ['흙을 깔때기에 담음.', '물을 부음.', '알갱이가 큰 흙일수록 물이 빨리 빠지는 원리를 설명함.'] };
    const fix = tonePreviewTask.softCheck!(out, input).fix.join('\n');
    expect(fix).toContain('토막 문장');
    expect(fix).toContain('자료에 없는 행위 「설명함」');
    expect(tonePreviewTask.softCheck!(out, { ...input, material: [] }).fix.join('\n')).not.toContain('자료에 없는 행위');
  });
});
