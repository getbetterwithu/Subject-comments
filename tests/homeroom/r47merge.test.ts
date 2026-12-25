/** 작업군47 합치기: 검토에서 나온 꼭 고칠 것과 고치면 좋은 것. 모두 지어낸 자료 */
import { describe, expect, it } from 'vitest';
import { KNOWLEDGE } from '../../src/homeroom/ai/knowledge';
import { writerMessage, type Outgoing, type SkeletonRow } from '../../src/homeroom';
import { isEmptyAnswer } from '../../src/homeroom/rules/lowEffort';
import { basisOf, countAnswers, draftStatus, newClass, newStudent, prepare, restyleOf, stateOf, studentView, styleBasisOf, summaryView, type SavedDraft } from '../../src/homeroom/server/model';
import { tidyReasons } from '../../src/homeroom/server/drafts';
import { doneNotice } from '../../src/homeroom/screens/drafts';

const guides = KNOWLEDGE.guides;
const send: Outgoing = { sources: [{ id: 'q1', text: '1년 동안 칠판 지우개를 매일 털어 둠.' }, { id: 'q2', text: '쉬는 시간에 친구 필통을 같이 주워 줌.' }, { id: 'q3', text: '친구 얘기 들어 줌.' }], request: '' };
const row = (competency: string, strength: 'repeated' | 'once', source: string): SkeletonRow => ({ competency, strength, facts: [{ source, quote: send.sources.find((s) => s.id === source)!.text, competency, strength }] });
const placeLines = (msg: string): string[] => msg.split('\n').filter((l) => l.trim().startsWith('자리:'));

describe('속마음을 행동의 원인으로 세우는 꼴을 쓰지 않음', () => {
  it('역량판정표의 한 번 문구에 「~마음이 있어」가 없음', () => {
    for (const g of guides) expect(g.wording_once.filter((w) => w.includes('마음이 있어'))).toEqual([]);
  });
  it('문단속 한 가지에 붙던 넓은 판단(「학급의 약속과 절차」)을 좁힘', () => {
    expect(guides.flatMap((g) => g.wording_once).some((w) => w.includes('학급의 약속과 절차'))).toBe(false);
  });
  it('한 번 한 일은 행동을 앞에 두거나 「~태도로」를 짧게 앞에 두고 한 일로 맺으며, 자리 안내가 「~마음이 있어」를 권하지 않음', () => {
    // 작업군51 B2: 「~모습을 보임」이 반 전체에 몰리지 않게, 반 안의 차례에 따라 두 자리를 엇갈려 줌
    for (const variant of [0, 1, 2, 3]) {
      const lines = placeLines(writerMessage(send, { grade: 1, variant }, [row('배려·공감', 'once', 'q3')], guides));
      expect(lines[0]).toMatch(variant % 2 ? /「~하는 태도로」로 짧게 두고 바로 이어 행동으로 맺음/ : /자리: 행동을 앞에/);
      expect(lines[0]).not.toContain('마음이 있어」나');
    }
  });
  it('「보임」이 셋 이어질 때만 판단을 앞에 두되 「~태도로」로 둠', () => {
    const rows = [row('배려·공감', 'once', 'q2'), row('배려·공감', 'once', 'q3'), row('성실·책임', 'once', 'q1')];
    const lines = placeLines(writerMessage(send, { grade: 1 }, rows, guides));
    expect(lines[2]).toContain('「~하는 태도로」');
    expect(lines[2]).toContain('속마음을 행동의 원인으로 세우지 않음');
  });
  it('지시문과 심사 지침이 「~하려는 마음이 있어」를 본보기로 들지 않음', () => {
    expect(KNOWLEDGE.prompts.write).not.toMatch(/judgment": "[^"]*마음이 있어"/);
    expect(KNOWLEDGE.prompts.write).toContain('속마음을 행동의 원인으로 세우지 않는다');
  });
});

describe('5단계 완료 안내', () => {
  it('완료 / 검사·연결 실패 / 근거 부족 / 아직 없음을 따로 셈', () => {
    const xs = ['ok', 'ok', 'error', 'rejected', 'fix-source', 'insufficient', 'insufficient', 'none'].map((draft) => ({ draft }));
    expect(doneNotice(xs)).toBe('초안 만들기를 마쳤습니다. 완료 2명 · 검사·연결 실패 3명 · 근거 부족 2명 · 아직 없음 1명');
  });
});

describe('검사 미통과 안내', () => {
  it('문장 번호와 유형만 남기고 심사 AI가 옮겨 적은 글은 싣지 않음', () => {
    expect(tidyReasons(['1번 문장 [없는 사실] 「지어낸 장면」이 근거에 없음', '2번 문장 [어색한 말] 「친구 와」', '1번 문장 [없는 사실] 또 걸림'])).toBe('1번 문장(없는 사실), 2번 문장(어색한 말)');
    expect(tidyReasons(['[나열] 이어지지 않음'])).toBe('나열');
    expect(tidyReasons(['알 수 없는 꼴'])).toBe('검사 미통과');
  });
});

const makeClass = () => newClass('c1', { level: 'ms', grade: 2, semester: '2학기', classNo: '1', charLimit: 300, hasPrevTerm: 'none' });
const saved = (basis: string, over: Partial<SavedDraft>): SavedDraft => ({
  status: 'ok', basis, message: '', questions: [], fixItems: [], text: '초안.', original: '초안.', sentences: [], sources: [{ id: 'q1', text: '1년 동안 학급 달력을 매일 넘김.' }],
  unused: [], warnings: [], dismissed: [], checkedText: null, previousText: '', ...over,
});

describe('어느 기준으로 썼는지 모르는 예전 초안', () => {
  it('설정 지문이 없거나 고정 문장(weak) 초안은 예전 기준으로 가려내고, 직접 고친 글은 따로 셈', () => {
    const c = makeClass();
    const a = newStudent('a', '10101', '가학생', { q1: '1년 동안 학급 달력을 매일 아침 넘김.' });
    const b = newStudent('b', '10102', '나학생', { q1: '한 학기 동안 우유 당번을 맡아 매일 반납함.' });
    const d = newStudent('d', '10103', '다학생', { q1: '두 달 동안 창문 닫기를 종례마다 확인함.' });
    const e = newStudent('e', '10104', '라학생', { q1: '한 학기 동안 화분에 물을 줌.' });
    c.students = [a, b, d, e];
    const cur = styleBasisOf(c);
    a.draft = saved(basisOf(a, prepare(c, a)), {});
    b.draft = saved(basisOf(b, prepare(c, b)), { styleBasis: cur, weak: true });
    d.draft = saved(basisOf(d, prepare(c, d)), { text: '선생님이 고친 글.' });
    e.draft = saved(basisOf(e, prepare(c, e)), { styleBasis: cur });
    const st = stateOf(c);
    expect(restyleOf(a, 'ok', cur)).toBe('legacy');
    expect(restyleOf(b, 'ok', cur)).toBe('legacy');
    expect(restyleOf(e, 'ok', cur)).toBeNull();
    expect(restyleOf(a, 'insufficient', cur)).toBeNull();
    expect(summaryView(c, st).styleSync).toEqual({ stale: 0, edited: 0, legacy: 2, legacyEdited: 1 });
    // 알리기만 하고 글은 그대로 둠
    expect(d.draft.text).toBe('선생님이 고친 글.');
  });
});

describe('빈 답 기준을 기본 선택과 응답 수가 같이 씀', () => {
  it('짧아도 한 일이 있는 답은 남기고, 없음·모름·빈말은 뺌', () => {
    for (const t of ['문단속 담당', '우유 상자 정리', '친구 얘기 들어 줌']) expect(isEmptyAnswer(t)).toBe(false);
    for (const t of ['', '없음', '모름', '기억 안 남', '생각 안 남', '글쎄', 'ㅇㅇ', '?', '그냥 열심히 함', '딱히 없음']) expect(isEmptyAnswer(t)).toBe(true);
  });
  it('「문단속 담당」만 적은 학생도 역량 응답 수에 들어가고 기본 선택에도 들어감', () => {
    const c = makeClass();
    const q = c.survey.questions.find((x) => x.competencies.includes('성실·책임'))!;
    const s = newStudent('s1', '10101', '가학생', { [q.id]: '문단속 담당' });
    const t = newStudent('s2', '10102', '나학생', { [q.id]: '없음' });
    c.students = [s, t];
    expect(countAnswers(c).get('성실·책임')).toBe(1);
    expect(prepare(c, s).selected).toContain(q.id);
    expect(prepare(c, t).selected).not.toContain(q.id);
  });
});

describe('4·5단계가 같은 빈 답 기준을 씀(화면 확인 재수정)', () => {
  const qOf = (c: ReturnType<typeof makeClass>, name: string) => c.survey.questions.find((x) => x.competencies.includes(name))!.id;
  it('「없음」「모름」「기억 안 남」은 처음 선택에서 빠지고 「빈 답」으로 표시됨. 짧아도 한 일이 있는 답은 고른 채 둠', () => {
    const c = makeClass();
    const [q1, q2, q3] = [qOf(c, '성실·책임'), qOf(c, '배려·공감'), qOf(c, '자기주도')];
    const s = newStudent('s1', '10101', '가학생', { [q1]: '칠판 닦음', [q2]: '친구 얘기 들어 줌', [q3]: '없음' });
    const t = newStudent('s2', '10102', '나학생', { [q1]: '1년 동안 학급 달력을 매일 넘김.', [q2]: '기억 안 남', [q3]: '모름' });
    c.students = [s, t];
    const st = stateOf(c);
    const items = (x: typeof s) => Object.fromEntries(studentView(c, x, st).items.map((it) => [it.text, { on: it.selected, low: it.lowEffort }]));
    expect(items(s)).toMatchObject({ '칠판 닦음': { on: true, low: false }, '친구 얘기 들어 줌': { on: true, low: false }, 없음: { on: false, low: true } });
    expect(items(t)).toMatchObject({ '기억 안 남': { on: false, low: true }, 모름: { on: false, low: true } });
  });
  it('예전 처음 선택(빈 답까지 모두)으로 쓴 초안은 처음 선택이 바뀌어도 숨지 않음', () => {
    const c = makeClass();
    const [q1, q3] = [qOf(c, '성실·책임'), qOf(c, '자기주도')];
    const s = newStudent('s1', '10101', '가학생', { [q1]: '한 학기 동안 우유 당번을 맡아 매일 반납함.', [q3]: '없음' });
    c.students = [s];
    // 예전 기준의 재료: 빈 답까지 모두 고름
    s.selected = [q1, q3];
    const oldBasis = basisOf(s, prepare(c, s));
    s.selected = null;
    s.draft = saved(oldBasis, { styleBasis: styleBasisOf(c) });
    const st = stateOf(c);
    expect(prepare(c, s).selected).toEqual([q1]);
    expect(st.basis.get('s1')).not.toBe(oldBasis);
    expect(draftStatus(s, st)).toBe('ok');
    // 선생님이 직접 고르면 예전 재료로 보지 않음
    s.selected = [q1];
    expect(draftStatus(s, stateOf(c))).toBe('none');
  });
  it('4단계 근거 부족 = 고른 답에 쓸 장면이 없음(5단계가 글 없이 장면을 묻는 기준)', () => {
    const c = makeClass();
    const [q1, q2, q3] = [qOf(c, '성실·책임'), qOf(c, '배려·공감'), qOf(c, '끈기·성장')];
    const seoa = newStudent('a', '10117', '가학생', { [q1]: '교실 문단속 담당. 종례 후 잠김 확인함.', [q3]: '그냥 열심히 함' });
    const chae = newStudent('b', '10108', '나학생', { [q1]: '우유 상자 정리', [q2]: 'ㅇㅇ' });
    const jun = newStudent('d', '10109', '다학생', { [q1]: '없음' });
    const min = newStudent('e', '10113', '라학생', { [q2]: '친구 얘기 들어 줌', [q1]: '칠판 닦음' });
    c.students = [seoa, chae, jun, min];
    const st = stateOf(c);
    const few = Object.fromEntries(summaryView(c, st).students.map((x) => [x.no, x.fewAnswers]));
    // 역할 이름만 있는 「우유 상자 정리」는 지금처럼 장면이 아닌 쪽(소유자 답 대기)
    expect(few).toEqual({ '10117': false, '10108': true, '10109': true, '10113': false });
    // 메모에 장면을 적으면 근거 부족이 풀림
    chae.memo.text = '쉬는 시간에 우유 상자를 혼자 정리함.';
    expect(summaryView(c, stateOf(c)).students.find((x) => x.no === '10108')!.fewAnswers).toBe(false);
  });
});

describe('저장된 선택은 선생님이 고른 것으로 따름(재확인 뒤)', () => {
  it('selected가 저장돼 있으면 빈 답이 아닌 답도 빠진 채로 두고 「빈 답」이 아닌 「뺀 답」으로만 보임. selected가 없으면 같은 답이 ✓', () => {
    const c = makeClass();
    const q1 = c.survey.questions.find((x) => x.competencies.includes('성실·책임'))!.id;
    const q2 = c.survey.questions.find((x) => x.competencies.includes('배려·공감'))!.id;
    const s = newStudent('s1', '10113', '가학생', { [q1]: '칠판 닦음', [q2]: '친구 얘기 들어 줌' });
    c.students = [s];
    s.selected = [q2];
    const item = () => studentView(c, s, stateOf(c)).items.find((x) => x.id === q1)!;
    expect(item()).toMatchObject({ selected: false, lowEffort: false });
    s.selected = null;
    expect(item()).toMatchObject({ selected: true, lowEffort: false });
  });
});
