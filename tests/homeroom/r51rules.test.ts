// @vitest-environment node
/** 작업군51 종합의견 검사 규칙(A2·A3·A4 섞임·A5·A6). 모두 지어낸 자료 */
import { describe, expect, it } from 'vitest';
import { checkDraft, checkWords, flawOnly, W10_SHORT, type Draft, type DraftContext, type DraftSentence } from '../../src/homeroom';
import { isEmptyAnswer, isVagueAnswer } from '../../src/homeroom/rules/lowEffort';
import { findingsOf, newClass, newStudent, stateOf, summaryView, type SavedDraft } from '../../src/homeroom/server/model';

const sources = [
  { id: 'q1', text: '1학기에는 지각이 잦았는데 2학기에는 알람을 맞춰 조회 전에 옴.' },
  { id: 'q2', text: '혼자 있는 친구에게 먼저 말을 걸었음.' },
  { id: 'q3', text: '반 회비 정산이 3000원 맞지 않자 목록을 다시 셈. 1학기에는 계산을 틀렸는데 2학기에는 고침.' },
  { id: 'q4', text: '게시판 구역별로 담당자를 정하고 마감일을 알려 줌.' },
  { id: 'q5', text: '학급 도서를 정리함.' },
  { id: 'q6', text: '아침마다 운동장을 달림. 두 달 뒤 세 바퀴를 달리게 됨.' },
];
const ctx: DraftContext = { sources, remainingBytes: 900, targetMax: 300, selfId: 'a', roster: [{ id: 'a', name: '강민준' }] };
const S = (text: string, src: string, quote: string): DraftSentence => ({ role: 'strength1', text, sources: [src], evidence: [{ source: src, quote }] });
const one = (s: DraftSentence): Draft => ({ status: 'ok', competencies: ['성실·책임', '끈기·성장'], sentences: [s], missing: [], conflicts: [], blocked: [], notes: [] });
const found = (s: DraftSentence) => checkDraft(one(s), { ...ctx, targetMax: 0 }).map((f) => [f.rule, f.level, f.text.length <= 12 ? f.text : '…']);

describe('A2 학생에게 불리한 말', () => {
  it('달라진 일이 있어 통과한 단점에 붙은 횟수는 확인(warn)으로 알림', () => {
    expect(found(S('1학기에 자주 하던 지각을 2학기부터 알람을 맞춰 줄임.', 'q1', '2학기에는 알람을 맞춰 조회 전에 옴'))).toEqual([
      ['W03', 'warn', '지각'],
      ['C04', 'warn', '자주'],
    ]);
    expect(found(S('2학기부터 알람을 맞춰 두고 조회 시간 전에 교실에 들어옴.', 'q1', '2학기에는 알람을 맞춰 조회 전에 옴'))).toEqual([]);
  });
  it('금액·다툼·감정 낮춤말은 막지 않고 확인으로 알림', () => {
    expect(found(S('반 회비 정산이 3000원 맞지 않자 목록을 다시 셈.', 'q3', '목록을 다시 셈'))).toEqual([['C04', 'warn', '3000원']]);
    expect(found(S('반 회비 정산이 맞지 않자 목록을 다시 셈.', 'q3', '목록을 다시 셈'))).toEqual([]);
    expect(found(S('짜증 내며 말하던 1학기와 달리 2학기에는 차례를 기다려 의견을 말함.', 'q3', '목록을 다시 셈'))).toContainEqual(['C04', 'warn', '짜증']);
    // 학생 답 칸(보내기 전)에서는 짜증·다툼을 단점으로 보지 않음. 다툼을 풀어 준 장면이 많기 때문
    expect(checkWords('친구들이 다툴 때 양쪽 말을 들어 줌.', { stage: 'input' })).toEqual([]);
  });
  it('지각·까먹음·깜빡함·잊어버림은 확인(warn)으로만 알리고 막지 않음. 지각하지 않으려 한 일은 단점이 아님', () => {
    const ctx2 = {
      ...ctx,
      targetMax: 0,
      sources: [...sources, { id: 'q7', text: '지각을 함.' }, { id: 'q8', text: '친구가 깜빡한 준비물을 빌려줌.' }, { id: 'q9', text: '숙제를 잊어버린 짝에게 범위를 알려 줌.' }, { id: 'q10', text: '친구가 깜빡하고 못 챙긴 준비물을 빌려줌.' }],
    };
    const of = (s: DraftSentence) => checkDraft(one(s), ctx2).map((f) => [f.rule, f.level]);
    expect(of(S('지각을 함.', 'q7', '지각을 함'))).toEqual([['W03', 'warn']]);
    expect(of(S('친구가 깜빡한 준비물을 빌려줌.', 'q8', '친구가 깜빡한 준비물을 빌려줌'))).toEqual([]);
    expect(of(S('친구가 깜빡하고 못 챙긴 준비물을 빌려줌.', 'q10', '깜빡하고 못 챙긴 준비물을 빌려줌'))).toEqual([['W03', 'warn']]);
    expect(of(S('숙제를 잊어버린 짝에게 범위를 알려 줌.', 'q9', '숙제를 잊어버린 짝에게 범위를 알려 줌'))).toEqual([['W03', 'warn']]);
    expect(checkWords('지각하지 않으려고 알람을 맞춤.', { stage: 'input' })).toEqual([]);
    expect(checkWords('준비물을 까먹지 않도록 적어 둠.', { stage: 'input' })).toEqual([]);
  });
  it('예전부터 있던 단점 말은 달라진 일도 메모도 없으면 지금처럼 막음', () => {
    const ctx3 = { ...ctx, targetMax: 0, sources: [...sources, { id: 'q7', text: '수업 시간에 산만함.' }, { id: 'q8', text: '모둠 활동에 소극적임.' }] };
    expect(checkDraft(one(S('수업 시간에 산만함.', 'q7', '수업 시간에 산만함')), ctx3).map((f) => [f.rule, f.level])).toEqual([['C04', 'block']]);
    expect(checkDraft(one(S('모둠 활동에 소극적임.', 'q8', '모둠 활동에 소극적임')), ctx3).map((f) => [f.rule, f.level])).toEqual([['C04', 'block']]);
  });
});

describe('A3 결과 끝은 모든 문장에서 봄', () => {
  it('답에 없는 결과(「먹게 됨」)는 발전 가능성 문장이 아니어도 확인으로 알림', () => {
    expect(found(S('점심시간에 혼자 있는 친구에게 먼저 말을 걸어 점심을 같이 먹게 됨.', 'q2', '혼자 있는 친구에게 먼저 말을 걸었음'))).toEqual([['W14', 'warn', '먹게 됨']]);
    expect(found(S('점심시간에 혼자 있는 친구에게 먼저 말을 걺.', 'q2', '혼자 있는 친구에게 먼저 말을 걸었음'))).toEqual([]);
  });
  it('답에 적힌 결과는 통과', () => {
    expect(found(S('아침마다 운동장을 달려 두 달 뒤 세 바퀴를 달리게 됨.', 'q6', '두 달 뒤 세 바퀴를 달리게 됨'))).toEqual([]);
  });
});

describe('A4 섞임 경고', () => {
  it('반 전체에 흔한 말(학급)은 섞임으로 보지 않음', () => {
    expect(found(S('학급 게시판 구역별로 담당자를 정하고 마감일을 알려 줌.', 'q4', '게시판 구역별로 담당자를 정하고'))).toEqual([]);
  });
  it('흔하지 않은 말은 몇 번째 문장의 어느 말인지와 누를 단추를 짚어 알림', () => {
    const f = checkDraft(one(S('게시판 구역별로 도서 담당자를 정하고 마감일을 알려 줌.', 'q4', '게시판 구역별로 담당자를 정하고')), { ...ctx, targetMax: 0 });
    expect(f.map((x) => [x.rule, x.level])).toEqual([['C02', 'warn']]);
    expect(f[0]!.reason).toContain('1번째 문장의 「도서」');
    expect(f[0]!.reason).toContain('「근거 다시 고르기」');
  });
});

const makeClass = () => newClass('c1', { level: 'ms', grade: 2, semester: '2학기', classNo: '1', charLimit: 300, hasPrevTerm: 'none' });
const qOf = (c: ReturnType<typeof makeClass>, name: string): string => c.survey.questions.find((x) => x.competencies.includes(name))!.id;

describe('A5 짧은 글 이유를 나눠 알림', () => {
  const w10 = { rule: 'W10', level: 'warn' as const, reason: W10_SHORT, basis: '운영 규칙', text: '짧은 글.', start: 0, end: 5 };
  const saved = (unused: SavedDraft['unused']): SavedDraft => ({
    status: 'ok', basis: '', message: '', questions: [], fixItems: [], text: '짧은 글.', original: '짧은 글.', sentences: [], sources: [],
    unused, warnings: [w10], dismissed: [], checkedText: null, previousText: '',
  });
  it('답이 적은 학생은 메모를 보태라고 함', () => {
    expect(checkDraft(one(S('혼자 있는 친구에게 먼저 말을 걺.', 'q2', '혼자 있는 친구에게 먼저 말을 걸었음')), ctx).find((f) => f.rule === 'W10')!.reason).toBe(W10_SHORT);
  });
  it('검사로 뺀 답이 있으면 메모를 보태라고 하지 않고 뺀 근거를 짚음', () => {
    const c = makeClass();
    const q = qOf(c, '성실·책임');
    const s = newStudent('a', '10101', '가학생', { [q]: '1년 동안 칠판을 닦음.' });
    c.students = [s];
    const [f] = findingsOf(c, s, saved([{ source: q, reason: '검사에 걸려 뺌' }]));
    expect(f!.reason).toMatch(/^검사에 걸린 문장을 빼서 글이 짧아졌습니다\(뺀 근거: \d+번\)/);
    expect(f!.reason).not.toContain('메모');
    expect(findingsOf(c, s, saved([{ source: q, reason: '목표만 적힘' }]))[0]!.reason).toBe(W10_SHORT);
  });
});

describe('A6 초안이 짧거나 안 나올 학생을 항목 단계에서 알림', () => {
  it('활동 이름에 빈말만 붙은 답과 단점만 적힌 답을 가려냄(기본 선택 기준은 그대로)', () => {
    expect(isVagueAnswer('청소 열심히 함')).toBe(true);
    expect(isVagueAnswer('모둠 활동 잘 했음')).toBe(true);
    expect(isEmptyAnswer('청소 열심히 함')).toBe(false);
    for (const t of ['열심히 노력해서 반장 역할을 함', '친구를 도와서 열심히 했다', '교실 문단속 담당. 종례 후 잠김 확인함.']) expect(isVagueAnswer(t)).toBe(false);
    expect(flawOnly('칠판 지우기 가끔 까먹음')).toBe(true);
    expect(flawOnly('준비가 부족하나 표를 만들어 챙김.')).toBe(false);
    expect(flawOnly('1학기에는 자주 까먹었는데 2학기에는 매일 챙김.')).toBe(false);
  });
  it('그런 답만 고른 학생은 「근거 부족」으로 미리 표시하고, 메모에 장면을 적으면 풀림', () => {
    const c = makeClass();
    const [q1, q2] = [qOf(c, '성실·책임'), qOf(c, '배려·공감')];
    const a = newStudent('a', '10101', '가학생', { [q1]: '칠판 지우기 가끔 까먹음', [q2]: '청소 열심히 함' });
    const b = newStudent('b', '10102', '나학생', { [q1]: '쉬는 시간마다 칠판을 닦고 분필을 채움.' });
    c.students = [a, b];
    const few = () => Object.fromEntries(summaryView(c, stateOf(c)).students.map((x) => [x.no, x.fewAnswers]));
    expect(few()).toEqual({ '10101': true, '10102': false });
    a.memo.text = '2학기에 칠판 당번을 맡아 쉬는 시간마다 칠판을 닦음.';
    expect(few()['10101']).toBe(false);
  });
});
