// 231 C: 처음 선택(모든 답), 옛 추천으로 쓴 초안 지킴, 단계 완료 판단, 상태 한 벌. 지어낸 학생만 씀.
import { describe, expect, it } from 'vitest';
import { basisOf, draftStatus, newClass, newStudent, prepare, stateOf, stepFacts, summaryView, type ClassRec, type SavedDraft } from '../../src/homeroom/server/model';
import { hrDraftsDone, hrStepState } from '../../src/homeroom/nav';
import type { ClassView } from '../../src/homeroom/api';
import { hrView, setHrSummary, setHrView } from '../../src/homeroom/session';
import { hr, resetHr } from '../../src/homeroom/screens/hrState';

const ANSWERS = { q2: '필기를 놓친 친구에게 공책을 빌려 주고 모르는 문제를 같이 풀어 줌.', q5: '게시판 글씨가 틀어져 세 번 다시 써서 끝냄.', q3: '없음', q4: '기억 안 남' };

function klass(): ClassRec {
  const c = newClass('c1', { level: 'hs', grade: 2, semester: '학년 전체', classNo: '3', charLimit: 300, hasPrevTerm: 'none' });
  c.students = [newStudent('s1', '99301', '가온별', ANSWERS), newStudent('s2', '99302', '나린솔', { q2: '청소 시간에 맡은 구역을 끝까지 닦음.' })];
  return c;
}

const draftOf = (basis: string): SavedDraft => ({
  status: 'ok', basis, message: '', questions: [], fixItems: [], text: '맡은 일을 끝까지 해냄.', original: '맡은 일을 끝까지 해냄.', sentences: [], sources: [], unused: [], warnings: [], dismissed: [], checkedText: null, previousText: '',
});

describe('처음 선택: 모든 답을 고른 상태(28-⑦)', () => {
  it('선생님이 고르기 전에는 짧은 답까지 막히지 않은 답을 모두 고름', () => {
    const c = klass();
    const p = prepare(c, c.students[0]!);
    expect([...p.selected].sort()).toEqual(['q2', 'q3', 'q4', 'q5']);
    expect(p.initial).toEqual(p.selected);
    // 추천(옛 규칙)은 짧은 답을 빼므로 모두 고른 것과 다름
    expect(p.recommended).not.toContain('q3');
  });

  it('선생님이 이미 고른 학생은 그 선택을 덮지 않음', () => {
    const c = klass();
    c.students[0]!.selected = ['q2'];
    expect(prepare(c, c.students[0]!).selected).toEqual(['q2']);
  });

  it('옛 추천 기준으로 이미 초안을 쓴 학생은 추천 선택으로 읽어 초안이 숨지 않음', () => {
    const c = klass();
    const s = c.students[0]!;
    // 옛 규칙의 재료로 쓴 초안 만들기
    s.selected = prepare(c, s).recommended;
    const oldBasis = basisOf(s, prepare(c, s));
    s.selected = null;
    s.draft = draftOf(oldBasis);
    const p = prepare(c, s);
    expect(p.selected).toEqual(p.recommended);
    expect(draftStatus(s, stateOf(c))).toBe('ok');
  });

  it('새 규칙(모두 고름)으로 쓴 초안도 그대로 「통과」로 읽음', () => {
    const c = klass();
    const s = c.students[0]!;
    s.draft = draftOf(basisOf(s, prepare(c, s)));
    expect(draftStatus(s, stateOf(c))).toBe('ok');
    expect([...prepare(c, s).selected].sort()).toEqual(['q2', 'q3', 'q4', 'q5']);
  });

  it('처음 선택 그대로면 「바꿈」으로 세지 않음', () => {
    const c = klass();
    const s = c.students[0]!;
    s.selected = [...prepare(c, s).initial];
    expect(summaryView(c, stateOf(c)).counts6.modified).toBe(0);
    s.selected = ['q2'];
    expect(summaryView(c, stateOf(c)).counts6.modified).toBe(1);
  });
});

describe('단계 완료에 쓰는 반 파일 사실', () => {
  it('옛 파일(칸 없음)은 남은 자료로 읽고, 새 칸이 있으면 그것으로 읽음', () => {
    const c = klass();
    expect(stepFacts(c)).toEqual({ surveyMade: false, ranksSaved: false, itemsSaved: false });
    c.ranksTouched = true;
    c.students[1]!.memo.text = '보신 일';
    expect(stepFacts(c)).toMatchObject({ ranksSaved: true, itemsSaved: true });
    const d = klass();
    d.ranksSaved = true;
    d.itemsSaved = true;
    d.form = { formId: 'f1', shareUrl: 'https://example.com/s', editUrl: 'https://example.com/e', madeAt: '' };
    expect(stepFacts(d)).toEqual({ surveyMade: true, ranksSaved: true, itemsSaved: true });
    expect(summaryView(d, stateOf(d)).steps).toMatchObject({ surveyMade: true, ranksSaved: true, itemsSaved: true });
  });
  it('236: 옛 반 파일(ranksSaved 칸 없음, ranksTouched 거짓)은 다음 단계로 간 흔적이 있으면 순서 완료, 칸이 false면 흔적이 있어도 아님', () => {
    const c = klass();
    expect(stepFacts(c).ranksSaved).toBe(false);
    c.students[0]!.memo.text = '보신 일';
    expect(stepFacts(c).ranksSaved).toBe(true);
    const t = klass();
    t.tone.confirmed = true;
    expect(stepFacts(t).ranksSaved).toBe(true);
    const n = klass();
    n.ranksSaved = false;
    n.students[0]!.memo.text = '보신 일';
    expect(stepFacts(n).ranksSaved).toBe(false);
  });
});

type C7 = ClassView['summary']['counts7'];
const c7 = (o: Partial<C7>): C7 => ({ total: 3, ok: 0, checked: 0, issue: 0, unchecked: 0, pending: 0, writing: 0, insufficient: 0, editedPending: 0, charLimit: 300, ...o });
function viewOf(o: { students?: number; steps?: Partial<ClassView['summary']['steps']>; confirmed?: boolean; counts7?: Partial<C7>; id?: string } = {}): ClassView {
  const n = o.students ?? 3;
  return {
    id: o.id ?? 'c1', tone: { picks: {}, sample: '', confirmed: !!o.confirmed },
    summary: {
      steps: { namesLeft: 0, toneLeft: 0, surveyMade: false, ranksSaved: false, itemsSaved: false, ...o.steps },
      students: Array.from({ length: n }, (_, i) => ({ id: `s${i}`, draft: 'none' })),
      counts7: c7({ total: n, ...o.counts7 }),
    },
  } as unknown as ClassView;
}

describe('단계 완료 판단(nav.ts): 각 단계 자기 자료로', () => {
  it('설문 만들기: 만든 기록이 있거나, 옛 파일이면 응답이 있으면 완료', () => {
    expect(hrStepState('hrSurvey', viewOf({ students: 0 }))).toBe('todo');
    expect(hrStepState('hrSurvey', viewOf({ students: 0, steps: { surveyMade: true } }))).toBe('done');
    expect(hrStepState('hrSurvey', viewOf({ students: 2 }))).toBe('done');
  });
  it('역량 순서·답 고르기: 한 번이라도 저장해야 완료', () => {
    expect(hrStepState('hrRank', viewOf())).toBe('todo');
    expect(hrStepState('hrRank', viewOf({ steps: { ranksSaved: true } }))).toBe('done');
    expect(hrStepState('hrItems', viewOf())).toBe('todo');
    expect(hrStepState('hrItems', viewOf({ steps: { itemsSaved: true } }))).toBe('done');
    expect(hrStepState('hrTone', viewOf({ confirmed: true }))).toBe('done');
  });
  it('초안: 초안이 있는 학생을 모두 확인하면 완료. 근거 부족으로 초안이 없는 학생 때문에 막히지 않음', () => {
    expect(hrDraftsDone(c7({ ok: 2, checked: 2, insufficient: 1 }))).toBe(true);
    expect(hrDraftsDone(c7({ ok: 2, checked: 1, unchecked: 1 }))).toBe(false);
    expect(hrDraftsDone(c7({ ok: 2, checked: 2, writing: 1 }))).toBe(false);
    expect(hrDraftsDone(c7({ ok: 2, checked: 2, pending: 1 }))).toBe(false);
    expect(hrDraftsDone(c7({}))).toBe(false);
    expect(hrStepState('hrDrafts', viewOf({ counts7: { ok: 2, checked: 2, insufficient: 1 } }))).toBe('done');
  });
});

describe('종합의견 상태 한 벌', () => {
  it('1단계가 넣은 반과 2단계가 읽는 반이 같은 값이고, 반을 바꾸면 학생 값을 버림', () => {
    resetHr();
    const a = viewOf({ id: 'cA' });
    setHrView(a);
    expect(hrView()).toBe(hr.cv);
    hr.students.set('s0', { id: 's0' } as never);
    // 요약만 바뀌어도 같은 값을 읽음
    const next = { ...a.summary, students: [{ id: 's0', draft: 'ok' }] } as unknown as ClassView['summary'];
    setHrSummary(next);
    expect(hrView()!.summary).toBe(next);
    expect(hr.cv!.summary).toBe(next);
    // 그 학생 줄이 바뀌었으니 학생 값은 버림
    expect(hr.students.has('s0')).toBe(false);
    hr.students.set('s0', { id: 's0' } as never);
    setHrView(viewOf({ id: 'cB' }));
    expect(hrView()!.id).toBe('cB');
    expect(hr.students.size).toBe(0);
    setHrView(null);
    expect(hrView()).toBeNull();
    resetHr();
  });
});
