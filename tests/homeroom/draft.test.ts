// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  canDismiss, checkClass, draftShapeErrors, isBareAnswer, checkDraft, checkSurveyText, COMPETENCIES, decideExport, dismissKey, draftText, niceBytes, splitSentences, yearBudget,
  type Draft, type DraftContext, type DraftSentence, type Finding,
} from '../../src/homeroom';

// 모두 지어낸 학생
const sources = [
  { id: 'q1', text: '점심시간에 혼자 먹는 친구에게 같이 먹자고 하고 2학기 내내 같이 먹음.' },
  { id: 'q4', text: '체육 시간에 팀 나누다가 다퉜을 때 내가 번갈아 고르는 방법을 내서 해결함.' },
  { id: 'q9', text: '사서가 되고 싶어 도서관 일을 조사함. 도서관에서 일하고 싶음.' },
  { id: 'q6', text: '아침마다 운동장을 달림. 처음에는 한 바퀴도 힘들었는데 두 달 뒤 세 바퀴를 달리게 됨.' },
  { id: 'q11', text: '나는 조용한 편임.' },
  { id: 'q12', text: '내년에는 아침 독서를 매일 하고 싶음.' },
  { id: 'M1', text: '방법을 낸 건 다른 학생임. 이 학생은 양쪽 말을 차례로 듣고 다들 따르자고 설득함.' },
  { id: 'M2', text: '학기 초 학급 회의에서는 말이 거의 없었는데 10월부터 먼저 손을 들고 의견을 냄.' },
];
const ctx: DraftContext = {
  sources, remainingBytes: 900, targetMax: 300, selfId: 'a',
  roster: [{ id: 'a', name: '강민준' }, { id: 'b', name: '윤서연' }],
};
const S = (text: string, src: string, quote: string, role: DraftSentence['role'] = 'strength1'): DraftSentence => ({
  role, text, sources: [src], evidence: [{ source: src, quote }],
});
const good: DraftSentence[] = [
  S('점심시간에 혼자 먹는 친구에게 함께 먹자고 말을 건네고 2학기 내내 같이 먹음.', 'q1', '2학기 내내 같이 먹음'),
  {
    role: 'strength2', sources: ['q4', 'M1'],
    text: '체육 시간에 팀을 나누다 편이 갈리자 양쪽의 말을 차례로 듣고 정한 방법을 다 함께 따르자고 설득함.',
    evidence: [{ source: 'q4', quote: '체육 시간에 팀 나누다가 다퉜을 때' }, { source: 'M1', quote: '양쪽 말을 차례로 듣고' }],
  },
  S('학기 초 학급 회의에서는 말이 거의 없었으나 2학기 들어 먼저 손을 들고 의견을 냄.', 'M2', '먼저 손을 들고 의견을 냄', 'change'),
  S('아침마다 운동장을 달려 처음에는 한 바퀴도 힘들었으나 두 달 뒤 세 바퀴를 달리게 됨.', 'q6', '두 달 뒤 세 바퀴를 달리게 됨', 'potential'),
];
const draft = (over: Partial<Draft> = {}): Draft => ({
  status: 'ok', competencies: ['배려·공감', '협력·리더십'], sentences: good, missing: [], blocked: [], notes: [],
  conflicts: [{ memo: 'M1', item: 'q4', dropped: '내가 번갈아 고르는 방법을 내서 해결함' }],
  ...over,
});
const rules = (d: Draft, c: Partial<DraftContext> = {}): string[] => [...new Set(checkDraft(d, { ...ctx, ...c }).map((f) => f.rule))].sort();
/** 좋은 초안의 첫 문장만 바꿔 봄 */
const withFirst = (s: DraftSentence): Draft => draft({ sentences: [s, ...good.slice(1)] });

describe('초안 한 편', () => {
  it('좋은 초안은 걸리지 않음', () => expect(checkDraft(draft(), ctx)).toEqual([]));

  it('C01: 남은 바이트까지는 통과, 1바이트라도 넘으면 막음', () => {
    const n = niceBytes(draftText(draft()));
    expect(rules(draft(), { remainingBytes: n })).toEqual([]);
    expect(rules(draft(), { remainingBytes: n - 1 })).toEqual(['C01']);
  });

  describe('C02 근거', () => {
    const text = '점심시간에 친구와 함께 먹음.';
    it.each<[string, DraftSentence]>([
      ['근거에 없는 인용', S(text, 'q1', '반 전체와 먹음')],
      ['보내지 않은 번호', S(text, 'q2', '같이 먹음')],
      ['모양이 다른 번호', S(text, 'Q1', '같이 먹음')],
      ['너무 짧은 인용', S(text, 'q1', '먹')],
      ['근거 번호 없음', { role: 'strength1', text, sources: [], evidence: [] }],
      ['인용 없음', { role: 'strength1', text, sources: ['q1'], evidence: [] }],
      ['근거 목록에 없는 인용', { role: 'strength1', text, sources: ['q1'], evidence: [{ source: 'q1', quote: '같이 먹음' }, { source: 'M2', quote: '의견을 냄' }] }],
    ])('걸림: %s', (_n, s) => expect(rules(withFirst(s))).toEqual(['C02']));
    it('통과: 공백만 다른 인용', () => expect(rules(withFirst(S(text, 'q1', '2학기  내내\n같이 먹음')))).toEqual([]));
    it('걸림: 문장이 하나도 없음', () => expect(rules(draft({ sentences: [] }))).toContain('C02'));
  });

  it('C03: 버린 응답이 남은 문장과 인용을 막고, 확인할 수 없으면 주의', () => {
    const bad = { ...good[1]!, text: '양쪽의 말을 듣고 번갈아 고르는 방법을 모두 따르자고 설득함.' };
    expect(rules(draft({ sentences: [good[0]!, bad, ...good.slice(2)] }))).toEqual(['C03']);
    const quoted = { ...good[1]!, evidence: [{ source: 'q4', quote: '내가 번갈아 고르는 방법을 내서' }, good[1]!.evidence[1]!] };
    expect(rules(draft({ sentences: [good[0]!, quoted, ...good.slice(2)] }))).toEqual(['C03']);
    const vague = checkDraft(draft({ conflicts: [{ memo: 'M1', item: 'q4', dropped: '방법을 제안했다는 부분' }] }), ctx);
    expect(vague.map((f) => [f.rule, f.level])).toEqual([['C03', 'warn']]);
  });

  it('C04: 메모나 변화가 없는 단점은 막고, 메모가 근거면 주의', () => {
    expect(rules(withFirst(S('소극적이어서 발표를 꺼림.', 'q11', '조용한 편임')))).toEqual(['C04']);
    expect(rules(withFirst(S('학기 초에는 소극적이었으나 2학기 들어 의견을 냄.', 'M2', '의견을 냄')))).toEqual(['W03']);
    const c = { sources: [...sources, { id: 'q8', text: '처음에는 준비가 부족했는데 이제는 표를 만들어 챙김.' }] };
    expect(rules(withFirst(S('준비가 부족하나 표를 만들어 챙김.', 'q8', '표를 만들어 챙김')), c)).toEqual(['W03']);
  });

  it('C06: 문장, 인용, 버린 말, 알림 어디에 있어도 이름을 막음', () => {
    expect(rules(withFirst({ ...good[0]!, text: '서연이에게 함께 먹자고 말을 건네고 2학기 내내 같이 먹음.' }))).toEqual(['C06']);
    expect(rules(withFirst({ ...good[0]!, evidence: [...good[0]!.evidence, { source: 'q1', quote: '윤서연' }] }))).toContain('C06');
    expect(rules(draft({ notes: ['태윤이에게 한 일을 확인해 주세요'] }))).toEqual(['C06']);
    expect(rules(draft({ notes: ['태윤이에게 한 일을 확인해 주세요'] }), { nameDecisions: [{ text: '태윤이에게', action: 'not-name' }] })).toEqual([]);
    expect(rules(draft({ status: 'blocked', sentences: [], competencies: [], blocked: [{ source: 'q1', reason: '윤서연 이야기' }] }))).toEqual(['C06']);
  });

  it('C06: 근거에 있는 명단 밖 짐작 이름은 warn으로 낮춰 초안을 보여 주고, 이름 아님 결정으로 풂', () => {
    const rareSrc = [...sources, { id: 'q2', text: '친구 연두와 교실 뒤 게시판을 꾸밈.' }];
    const rareSent = S('친구 연두와 교실 뒤 게시판을 꾸밈.', 'q2', '친구 연두와 교실 뒤 게시판을 꾸밈.');
    const warned = checkDraft(withFirst(rareSent), { ...ctx, sources: rareSrc }).filter((f) => f.rule === 'C06');
    expect(warned.length).toBeGreaterThanOrEqual(1);
    expect(warned.every((f) => f.level === 'warn' && f.text === '연두와')).toBe(true);
    const cleared = checkDraft(withFirst(rareSent), { ...ctx, sources: rareSrc, nameDecisions: [{ text: '연두와', action: 'not-name' }] }).filter((f) => f.rule === 'C06');
    expect(cleared).toEqual([]);
  });

  it('C09: 명사형, 특수문자, 문단 번호', () => {
    const f = (text: string) => rules(withFirst({ ...good[0]!, text }));
    expect(f('친구와 같이 먹었습니다.')).toEqual(['C09']);
    expect(f('① 친구와 같이 먹음.')).toEqual(['C09']);
    expect(f('1. 친구와 같이 먹음.')).toEqual(['C09']);
    expect(f('친구와 같이 먹음.')).toEqual([]);
    expect(f('친구를 이끎.')).toEqual([]);
    expect(f('물 1.5리터를 나르는 일을 도움.')).toEqual([]);
  });

  it('C10: 목표만 있는 근거와 희망을 적은 문장을 막고, 한 행동은 통과', () => {
    expect(rules(withFirst(S('아침 독서를 매일 함.', 'q12', '아침 독서를 매일')))).toEqual(['C10']);
    expect(rules(withFirst(S('아침 독서를 매일 함.', 'q10', '내년에는 아침 독서를 매일 하고 싶음')), { sources: [...sources, { id: 'q10', text: '내년에는 아침 독서를 매일 하고 싶음.' }] })).toEqual(['C10']);
    expect(rules(withFirst(S('도서관에서 일함.', 'q9', '도서관에서 일하')))).toEqual(['C10']);
    expect(rules(withFirst(S('사서가 되고 싶어 함.', 'q9', '도서관 일을 조사함')))).toEqual(['C10']);
    expect(rules(withFirst(S('도서관에서 하는 일을 조사함.', 'q9', '도서관 일을 조사함')))).toEqual([]);
  });

  it('C11: 역량 이름은 6묶음만', () => {
    expect(COMPETENCIES).toHaveLength(6);
    expect(new Set(COMPETENCIES).size).toBe(6);
    expect(rules(draft({ competencies: ['성실', '책임감'] }))).toEqual(['C11']);
    expect(rules(draft({ competencies: ['기타', '배려·공감'] }))).toEqual(['C11']);
    expect(rules(draft({ competencies: ['성실·책임', '배려·공감'] }))).toEqual([]);
  });

  it('W04: 근거에 같은 말이 있으면 표시하지 않음', () => {
    const c = { sources: [...sources, { id: 'q5', text: '매일 아침 항상 창문을 엶.' }] };
    expect(rules(withFirst(S('아침마다 항상 창문을 엶.', 'q5', '항상 창문을 엶')), c)).toEqual([]);
    expect(rules(withFirst(S('언제나 창문을 엶.', 'q5', '항상 창문을 엶')), c)).toEqual(['W04']);
  });

  it('W10: 짧거나 역량이 하나 또는 넷 이상', () => {
    expect(rules(draft({ sentences: good.slice(0, 1), conflicts: [] }))).toEqual(['W10']);
    expect(rules(draft({ competencies: ['배려·공감'] }))).toEqual(['W10']);
    expect(rules(draft({ competencies: ['배려·공감', '협력·리더십', '끈기·성장', '자기주도'] }))).toEqual(['W10']);
    expect(rules(draft({ competencies: ['배려·공감', '협력·리더십', '끈기·성장'] }))).toEqual([]);
  });

  describe('3차 검증 B의 실패 사례', () => {
    const run = (text: string, src: string, quote: string) =>
      checkDraft(
        { ...draft({ conflicts: [] }), sentences: [S(text, src, quote)] },
        { ...ctx, sources: [{ id: 'q2', text: '조별 과제' }, { id: 'q3', text: '게시판 구역별로 담당자를 정하고 마감일을 알려 줌.' }, { id: 'q5', text: '학급 도서를 정리함.' }] },
      ).filter((f) => f.rule === 'C02');
    it('낱말뿐인 답에 행동을 붙인 문장을 막음', () => {
      expect(run('조별 과제에 참여함.', 'q2', '조별 과제').map((f) => f.level)).toEqual(['block']);
    });
    it('다른 근거의 꾸밈말을 붙이면 표시함', () => {
      const f = run('게시판 구역별로 도서 담당자를 정하고 마감일을 알려 줌.', 'q3', '게시판 구역별로 담당자를 정하고');
      expect(f.map((x) => [x.level, x.reason.includes('「도서」')])).toEqual([['warn', true]]);
      // 반 전체에 흔한 말(학급)은 섞임으로 보지 않음(작업군51)
      expect(run('학급 게시판 구역별로 담당자를 정하고 마감일을 알려 줌.', 'q3', '게시판 구역별로 담당자를 정하고')).toEqual([]);
      expect(run('게시판 구역별로 담당자를 정하고 마감일을 알려 줌.', 'q3', '게시판 구역별로 담당자를 정하고')).toEqual([]);
    });
    it('한 일이 적힌 짧은 답은 낱말뿐인 답이 아님', () => {
      expect(isBareAnswer('조별 과제')).toBe(true);
      for (const t of ['우유 당번을 했음.', '포스터를 그림', '리더 해 봄', '대화로 해결', '']) expect(isBareAnswer(t)).toBe(false);
    });
  });

  describe('받은 JSON 모양', () => {
    it('약속한 모양이면 통과', () => {
      expect(draftShapeErrors(draft())).toEqual([]);
      expect(draftShapeErrors({ ...draft(), status: 'insufficient', sentences: [], competencies: [] })).toEqual([]);
    });
    it.each<[string, unknown, string]>([
      ['sentences가 객체', { ...draft(), sentences: { strength1: '칠판을 닦음.' } }, 'sentences: 배열이 아님'],
      ['role 대신 slot', { ...draft(), sentences: [{ slot: 'strength1', text: '칠판을 닦음.', sources: ['q5'], evidence: [] }] }, 'sentences[0].role: 정해진 값이 아님'],
      ['evidence가 빠짐', { ...draft(), sentences: [{ role: 'strength1', text: '칠판을 닦음.', sources: ['q5'] }] }, 'sentences[0].evidence: 배열이 아님'],
      ['evidence가 글', { ...draft(), sentences: [{ role: 'strength1', text: '칠판을 닦음.', sources: ['q5'], evidence: ['칠판을 닦음'] }] }, 'sentences[0].evidence: 항목 모양이 다름'],
      ['객체가 아님', [], 'JSON 객체가 아님'],
    ])('%s', (_n, v, e) => expect(draftShapeErrors(v)).toContain(e));
  });

  describe('potential', () => {
    const p = (text: string) => rules(draft({ sentences: [...good.slice(0, 3), { ...good[3]!, text }] }));
    it.each([
      '아침마다 달리기를 이어 간다면 달리는 거리를 더 늘리는 데 도움이 될 것임.',
      '아침마다 운동장을 달리면 세 바퀴를 넘길 것임.',
      '아침마다 달리는 일이 이어지면 더 멀리 달릴 것으로 보임.',
      '아침마다 운동장을 이어 간다면 세 바퀴를 달림.',
    ])('C02: 앞날의 결과를 막음: %s', (t) => expect(p(t)).toContain('C02'));
    it('C02: 다른 자리로 옮겨도 막음', () => {
      expect(rules(withFirst({ ...good[0]!, text: '친구와 같이 먹는 일은 학급에 도움이 될 것임.' }))).toEqual(['C02']);
    });
    it('지난 일을 적은 「것임」은 막지 않음', () => expect(rules(withFirst({ ...good[0]!, text: '친구와 같이 먹은 것임.' }))).toEqual([]));
    it('W14: 능력을 단정하거나 근거에 없는 말이 있음', () => {
      expect(p('아침마다 운동장을 달릴 힘이 있음.')).toEqual(['W14']);
      expect(p('아침마다 운동장을 달려 기록을 줄임.')).toEqual(['W14']);
    });
    it('W14 통과: 근거에 적힌 결과', () => expect(p('두 달 동안 아침마다 달려 세 바퀴를 달리게 됨.')).toEqual([]));
  });

  it('초안에도 낱말 막음을 하고 문장 번호를 붙임', () => {
    const f = checkDraft(withFirst({ ...good[0]!, text: '합창대회에서 친구와 같이 먹음.' }), ctx);
    expect(f.map((x) => [x.rule, x.sentence])).toEqual([['B02', 0]]);
  });
});

describe('학년 합계', () => {
  it('바이트 셈', () => {
    expect(niceBytes('가 a1.\r\n나')).toBe(3 + 1 + 1 + 1 + 1 + 1 + 3);
    expect(niceBytes('(2학기) ')).toBe(10);
  });
  it('이미 적은 글이 없으면 900바이트, 240~300자', () => {
    expect(yearBudget({ existing: { kind: 'none' } })).toEqual({ ok: true, remainingBytes: 900, targetMin: 240, targetMax: 300 });
  });
  it('다른 학기 500바이트면 389바이트, 103~129자', () => {
    const text = '(1학기)' + '가'.repeat(163) + 'ab'; // 9 + 489 + 2
    expect(niceBytes(text)).toBe(500);
    expect(yearBudget({ existing: { kind: 'text', text }, label: '(2학기) ' })).toEqual({ ok: true, remainingBytes: 389, targetMin: 103, targetMax: 129 });
  });
  it('두 학기를 줄바꿈으로 이으면 정확히 한도가 됨', () => {
    const first = '가'.repeat(100);
    const b = yearBudget({ existing: { kind: 'text', text: first }, label: '(2학기) ' });
    expect(b.ok && niceBytes(`${first}\n(2학기) ${'a'.repeat(b.remainingBytes)}`)).toBe(900);
  });
  it('빈칸은 없음으로 여기지 않음', () => {
    expect(yearBudget({ existing: { kind: 'unknown' } })).toMatchObject({ ok: false, reason: 'existing-unknown' });
    expect(yearBudget({ existing: { kind: 'text', text: ' \n' } })).toMatchObject({ ok: false, reason: 'existing-unknown' });
  });
  it('150바이트보다 적게 남으면 만들지 않고, 넘쳐도 음수가 되지 않음', () => {
    const left = (n: number) => yearBudget({ existing: { kind: 'text', text: 'a'.repeat(n) } });
    expect(left(749)).toMatchObject({ ok: true, remainingBytes: 150 });
    expect(left(750)).toEqual({ ok: false, reason: 'too-little-left', remainingBytes: 149 });
    expect(left(2000)).toEqual({ ok: false, reason: 'too-little-left', remainingBytes: 0 });
  });
  it('한도와 목표를 바꿀 수 있음', () => {
    expect(yearBudget({ existing: { kind: 'none' }, yearLimitBytes: 1500, targetChars: 500 })).toMatchObject({ remainingBytes: 1500, targetMax: 500 });
    expect(() => yearBudget({ existing: { kind: 'none' }, yearLimitBytes: 0 })).toThrow(RangeError);
  });
});

describe('반 전체 겹침', () => {
  const run = (texts: string[], examples?: string[]) => checkClass(texts.map((text, i) => ({ id: String(i + 1), text })), examples);
  it('C05: 공백과 문장부호만 다른 같은 문장', () => {
    const f = run(['칠판을 닦음. 맡은 일을 끝까지 함.', '맡은 일을 끝까지  함!', '화분을 돌봄.']).filter((x) => x.rule === 'C05');
    expect(f).toMatchObject([{ level: 'block', ids: ['1', '2'], text: '맡은 일을 끝까지 함' }]);
    expect(run(['칠판을 닦음.', '창문을 열어 둠.'])).toEqual([]);
  });
  it('한 학생 안에서 되풀이한 문장은 겹침으로 세지 않음', () => expect(run(['칠판을 닦음. 칠판을 닦음.'])).toEqual([]));
  it('W07: 네 어절은 걸리고 세 어절은 통과. 이어진 구절은 하나로 합침', () => {
    const f = run(['맡은 일을 끝까지 챙기며 친구를 도움.', '게시판에서 맡은 일을 끝까지 챙기며 친구를 살핌.']).filter((x) => x.rule === 'W07');
    expect(f).toMatchObject([{ ids: ['1', '2'], text: '맡은 일을 끝까지 챙기며 친구를' }]);
    expect(run(['맡은 일을 끝까지 해내고 분필을 채움.', '교실에서 맡은 일을 끝까지 챙겨 친구들에게 알림.'])).toEqual([]);
  });
  it('W07: 예문을 따라 쓰면 한 명이어도 표시', () => {
    expect(run(['우유 남은 개수를 칠판에 적음.'], ['날마다 우유 남은 개수를 칠판에 적음.'])).toMatchObject([{ rule: 'W07', ids: ['1'], reason: '예문과 같은 구절입니다.' }]);
  });
  it('W08: 첫 문장 앞 두 어절이 세 명 같으면 표시, 두 명은 통과', () => {
    const t = ['맡은 일을 하며 칠판을 닦고 분필을 채움.', '맡은 일을 표로 나누어 순서대로 마침.', '맡은 일을 친구에게 설명하고 화분을 돌봄.'];
    expect(run(t).filter((x) => x.reason.startsWith('첫'))).toMatchObject([{ rule: 'W08', ids: ['1', '2', '3'], text: '맡은 일을' }]);
    expect(run(t.slice(0, 2))).toEqual([]);
  });
  it('W08: 절반 이상 같은 어절', () => {
    expect(run(['칠판을 날마다 깨끗이 닦음.', '칠판을 깨끗이 자주 닦음.']).map((x) => x.rule)).toEqual(['W08']);
  });
});

describe('설문과 내보내기', () => {
  it('C08', () => {
    expect(checkSurveyText('생기부에 들어갔으면 하는 내용을 적어 주세요.')).toMatchObject([{ rule: 'C08', level: 'block' }]);
    expect(checkSurveyText('행동특성에 써 줄 말을 적어 주세요.')).toHaveLength(1);
    expect(checkSurveyText('학급에서 맡은 일을 해낸 경험을 사례를 들어 적어 주세요.')).toEqual([]);
    expect(checkSurveyText('이 글은 학생부에 그대로 들어가지 않습니다.')).toEqual([]);
  });

  const block: Finding = { rule: 'B02', level: 'block', reason: '', basis: '', text: '우승', start: 0, end: 2, sentence: 0 };
  const one = (over: object) => decideExport([{ id: '1', text: '글.', confirmedText: '글.', findings: [], ...over }], [])[0]!;
  it('C07: 확인한 글만 내보내고, 고치면 확인이 풀림', () => {
    expect(one({}).ok).toBe(true);
    expect(one({ confirmedText: null }).reasons).toEqual(['not-confirmed']);
    expect(one({ text: '고친 글.' }).reasons).toEqual(['not-confirmed']);
    expect(one({ text: '', confirmedText: '' }).ok).toBe(false);
  });
  it('주의는 내보내고 막음은 멈춤. 「잘못 걸림」은 낱말 규칙과 그 글에만 통함', () => {
    expect(one({ findings: [{ ...block, rule: 'W01', level: 'warn' }] }).ok).toBe(true);
    expect(one({ findings: [block] }).reasons).toEqual(['blocked']);
    expect(one({ findings: [block], dismissed: [dismissKey(block, '글.')] }).ok).toBe(true);
    expect(one({ findings: [block], dismissed: [dismissKey(block, '다른 글.')] }).ok).toBe(false);
    const c02 = { ...block, rule: 'C02' };
    expect(one({ findings: [c02], dismissed: [dismissKey(c02, '글.')] }).ok).toBe(false);
  });
  it.each(['B05', 'B07', 'B08', 'B09', 'B10'])('%s는 「잘못 걸림」으로 풀 수 없음', (rule) => {
    const f = { ...block, rule };
    expect(canDismiss(f)).toBe(false);
    expect(one({ findings: [f], dismissed: [dismissKey(f, '글.')] }).reasons).toEqual(['blocked']);
  });
  it.each(['B01', 'B02', 'B06'])('%s는 풀 수 있음', (rule) => expect(canDismiss({ ...block, rule })).toBe(true));
  it('같은 문장이 있는 학생만 멈춤', () => {
    const docs = ['칠판을 닦음.', '칠판을 닦음.', '화분을 돌봄.'].map((text, i) => ({ id: String(i), text }));
    const r = decideExport(docs.map((d) => ({ ...d, confirmedText: d.text, findings: [] })), checkClass(docs));
    expect(r.map((x) => x.ok)).toEqual([false, false, true]);
  });
  it('문장 나누기는 소수점을 나누지 않음', () => expect(splitSentences('물 1.5리터를 나름. 끝까지 함')).toEqual(['물 1.5리터를 나름', '끝까지 함']));
});
