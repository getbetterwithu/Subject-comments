/** 작업군51: 판단 문구·끝맺음(A1, B2 종합의견, C8, C10). 모두 지어낸 자료 */
import { describe, expect, it } from 'vitest';
import { KNOWLEDGE } from '../../src/homeroom/ai/knowledge';
import {
  checkLinks, COMPETENCIES, JudgmentBook, parseBanned, prepareForAi, studentVoice, writeVerified, writerMessage,
  type AiCall, type AiRequest, type CompetencyGuide, type Draft, type Outgoing, type PrepareInput, type SkeletonRow,
} from '../../src/homeroom';

const kinds = (t: string) => studentVoice(t).map((x) => `${x.kind}:${x.word}`);

describe('C10: 「~하려고」 뒤의 시도 꼴을 한 묶음으로 봄', () => {
  it.each([
    '쉬는 시간에 먼저 말하려고 해 봄.',
    '쉬는 시간에 먼저 말하려고 해 봤어요.',
    '쉬는 시간에 먼저 말하려고 해 보았다.',
    '쉬는 시간에 먼저 말하려고 시도함.',
    '쉬는 시간에 먼저 말하려고 힘씀.',
    '쉬는 시간에 먼저 말하려고 했다.',
  ])('해 보려 한 일: %s', (t) => expect(kinds(t)).toEqual(['tried:말하려고']));
  it('목적으로 쓴 「~하려고」는 그대로 생각으로 봄', () => {
    expect(kinds('지각을 줄이려고 알람을 맞춤.')).toEqual(['thought:줄이려고']);
  });
});

const guides = KNOWLEDGE.guides;
const quote = '반 행사 물건 값 계산이 달라 의견이 부딪혔을 때 양쪽 말을 듣고 영수증 목록을 같이 확인해 정리함';
const coop: SkeletonRow = { competency: '협력·리더십', strength: 'once', facts: [{ source: 'q3', quote, competency: '협력·리더십', strength: 'once' }] };
const sentence = (text: string, judgment: string, competency = '협력·리더십') => ({ role: 'strength1', text, sources: ['q3'], evidence: [{ source: 'q3', quote }], competency, judgment, strength: 'once' });
const links = (sentences: object[], last = false) => checkLinks({ sentences } as unknown as Draft, [coop], guides, last);

describe('A1: 판정표 문구는 고를 후보, 맞는 판단이 없으면 판단 없이 맺음', () => {
  it('판단을 뺀 문장(judgment 빈 글)은 「행동만 있음」으로 막지 않음', () => {
    expect(links([sentence('반 행사 물건 값이 달라 의견이 부딪혔을 때 양쪽 말을 듣고 영수증 목록을 같이 확인해 정리함.', '')])).toEqual([]);
  });
  it('판단에 근거에 없는 행동 말(해결책)이 들면 막음', () => {
    const j = '양쪽 주장을 듣고 해결책을 찾는 모습을 보임';
    const found = links([sentence(`반 행사 물건 값이 달라 영수증 목록을 같이 확인해 정리하며 ${j}.`, j)]);
    expect(found).toContainEqual(expect.objectContaining({ rule: 'L07', level: 'block' }));
    expect(found.find((f) => f.rule === 'L07')!.reason).toContain('「해결책」');
  });
  it('근거에 있는 행동 말(듣다)은 막지 않음', () => {
    const j = '양쪽 입장을 고루 살피는 태도로';
    expect(links([sentence(`${j} 반 행사 물건 값이 달라 의견이 부딪혔을 때 양쪽 말을 듣고 영수증 목록을 같이 확인해 정리함.`, j)]).filter((f) => f.rule === 'L07')).toEqual([]);
  });
  it('판정표 문구에 붙일 문장처럼 들던 행동 말을 뺌', () => {
    const all = guides.flatMap((g) => [...g.wording_repeated, ...g.wording_once]);
    expect(all.filter((w) => /해결책|점검|예의|목록|일정표|다툼/.test(w))).toEqual([]);
  });
  it('지시문이 판단 생략을 허용하고, 품질 심사가 빈 판단을 「행동만 있음」으로 보지 않음', () => {
    expect(KNOWLEDGE.prompts.write).toContain('판단 없이 한 일로 맺어도 된다');
    expect(KNOWLEDGE.prompts.quality).toContain('일부러 판단을 뺀 것이므로 여기에 걸리지 않는다');
  });
  it('장부는 빈 판단을 겹침으로 보지 않음', () => {
    const book = new JudgmentBook([{ id: 'zz', judgments: [''] }]);
    expect(book.claim('a', ['', '배려하는 모습을 보임'])).toEqual([]);
    expect(book.entries()).toEqual([{ id: 'a', judgments: ['배려하는 모습을 보임'] }]);
  });
});

describe('B2: 「~하는 모습을 보임」은 한 글에 둘까지', () => {
  const s = (text: string) => sentence(text, '');
  const four = [
    s('영수증을 같이 보며 친구를 돕는 모습을 보임.'),
    s('함께하는 일에 힘을 보태는 태도로 영수증을 정리함.'),
    s('행사 물건을 나르며 힘을 보태는 모습을 보임.'),
    s('목록을 같이 확인하며 협력하는 모습을 보임.'),
  ];
  it('셋째부터 막고 한 일로 맺으라고 알림', () => {
    const found = links(four).filter((f) => f.rule === 'L05');
    expect(found).toEqual([expect.objectContaining({ sentence: 3, level: 'block' })]);
    expect(found[0]!.reason).toContain('한 일로 맺습니다');
  });
  it('둘까지는 막지 않음', () => {
    expect(links(four.slice(0, 3)).filter((f) => f.rule === 'L05')).toEqual([]);
  });
  it('마지막 쓰기에서는 담임에게 알리기만 함(문장을 버리지 않음)', () => {
    expect(links(four, true).filter((f) => f.rule === 'L05')).toEqual([expect.objectContaining({ level: 'warn' })]);
  });

  const send: Outgoing = { sources: [{ id: 'q1', text: '쉬는 시간에 친구 필통을 같이 주워 줌.' }, { id: 'q2', text: '청소 시간에 칠판을 닦음.' }, { id: 'q3', text: '모둠 발표 자료를 같이 붙임.' }], request: '' };
  const row = (competency: string, source: string, strength: 'once' | 'repeated' = 'once'): SkeletonRow => ({ competency, strength, facts: [{ source, quote: send.sources.find((x) => x.id === source)!.text, competency, strength }] });
  const places = (rows: SkeletonRow[], variant: number) => writerMessage(send, { grade: 1, variant }, rows, guides).split('\n').filter((l) => l.trim().startsWith('자리:'));
  it('한 학생 안에서 「~하는 모습을 보임」으로 맺는 자리는 한 줄까지, 나머지는 판단을 앞에 짧게 두고 한 일로 맺음', () => {
    const rows = [row('배려·공감', 'q1'), row('성실·책임', 'q2'), row('협력·리더십', 'q3')];
    expect(places(rows, 0).filter((l) => l.includes('「~하는 모습을 보임」으로 맺음'))).toHaveLength(1);
    expect(places(rows, 1).filter((l) => l.includes('「~하는 모습을 보임」으로 맺음'))).toHaveLength(1);
    expect(places(rows, 0).filter((l) => l.includes('「~하는 태도로」'))).toHaveLength(2);
  });
  it('지시문이 끝맺음 목표(한 번까지)와 판단 생략을 알림', () => {
    const msg = writerMessage(send, { grade: 1 }, [row('배려·공감', 'q1')], guides);
    expect(msg).toContain('「~하는 모습을 보임」은 한 글에 한 번까지만 쓴다');
    expect(msg).toContain('judgment는 빈 글("")로 둔다');
  });
  it('판정표 한 번 문구의 끝맺음이 「~모습을 보임」에 몰리지 않음', () => {
    for (const g of guides) expect(g.wording_once.filter((w) => /태도로$/.test(w)).length).toBeGreaterThanOrEqual(g.wording_once.length / 2);
  });
});

describe('C8: 겹침으로 다시 쓸 때 대체 문구 후보는 한 벌', () => {
  const text = '짝에게 노트를 빌려줌';
  const care = ['짝의 불편을 덜어 주는 모습을 보임', '가진 것을 나누는 모습을 보임', '곁의 친구를 챙기는 모습을 보임', '필요를 살펴 돕는 모습을 보임', '처지를 헤아리는 모습을 보임'];
  const mine: CompetencyGuide[] = COMPETENCIES.map((name) => ({ name, behaviors: [`${name}의 행동`], not_this: '구별', wording_repeated: [`${name} 태도를 지닌 학생으로`], wording_once: name === '배려·공감' ? care : [`${name} 모습을 보임`] }));
  const input: PrepareInput = { roster: [{ id: 'a', name: '가나다' }], selfId: 'a', items: [{ id: 'q1', text, selected: true }] };
  const draftOf = (j: string) => JSON.stringify({ status: 'ok', competencies: ['배려·공감'], sentences: [{ role: 'strength1', text: `짝에게 노트를 빌려주며 ${j}.`, sources: ['q1'], evidence: [{ source: 'q1', quote: text }], competency: '배려·공감', judgment: j, strength: 'once' }], missing: [], conflicts: [], blocked: [], notes: [] });
  const replies: Record<AiRequest['role'], string[]> = {
    plan: [JSON.stringify({ facts: [{ source: 'q1', quote: text, competency: '배려·공감', strength: 'once' }], skipped: [], conflicts: [] })],
    write: [draftOf('짝의 불편을 덜어 주는 모습을 보임'), draftOf('처지를 헤아리는 모습을 보임')],
    grounding: [JSON.stringify({ sentences: [{ n: 1, pass: true, reason: '' }] })],
    quality: ['{"pass":true,"reasons":[]}'],
  };
  it('겹침 안내에 적은 후보와 다시 쓰기 지시문의 판단 문구가 같음', async () => {
    const calls: AiRequest[] = [];
    const ai: AiCall = async (req) => {
      const xs = replies[req.role];
      const x = xs[Math.min(calls.filter((c) => c.role === req.role).length, xs.length - 1)]!;
      calls.push(req);
      return x;
    };
    const book = new JudgmentBook([{ id: 'zz', judgments: ['짝의 불편을 덜어 주는 태도를 보임'] }]);
    const prepared = prepareForAi({ ...input, confirmedReadKey: prepareForAi(input).readKey });
    const r = await writeVerified({
      prepared, info: { grade: 2 }, judgments: book,
      context: { remainingBytes: 900, targetMin: 120, targetMax: 180, roster: input.roster, selfId: 'a' },
      prompts: { plan: '판정', write: '쓰기 {{목표_최소}}~{{목표_최대}} {{상한_바이트}}', grounding: '대조', quality: '품질' },
      banned: parseBanned(JSON.stringify([{ id: 'F02', pattern: '도움이 될 것임', regex: false, type: '추측', reason: '아직 일어나지 않은 일입니다.', fix: '' }])), guides: mine, ai,
    });
    expect(r).toMatchObject({ status: 'passed', writes: 2 });
    const again = calls.filter((c) => c.role === 'write')[1]!.user;
    const told = /이런 문구 가운데 어울리는 것으로 바꿉니다: ([^\n(]+)/.exec(again)![1]!.trim().split(' / ');
    const given = /판단 문구: ([^\n]+)/.exec(again)![1]!.split(' / ');
    expect(told.length).toBeGreaterThan(0);
    expect([...given].sort()).toEqual([...told].sort());
  });
});
