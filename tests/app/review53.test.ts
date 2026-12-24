// 접수53: 검수 지적의 무게·선생님 말·확인 완료 없이 5단계 완료
import { describe, expect, it } from 'vitest';
import { emptyWork, student } from '../../src/app/store';
import { stepState } from '../../src/app/steps.logic';
import { byWeight, reviewSummary } from '../../src/app/workLogic';
import { reviewLines, teacherText, weightedChecks } from '../../src/app/screens/work.logic';
import type { Work } from '../../src/types';

function workWith(rows: number): Work {
  const w = emptyWork();
  w.survey = {
    fileName: 'a.xlsx',
    table: { sheetName: 's', sheetNames: ['s'], headers: [], rows: [] },
    // 작업군48: 응답이 모자란 학생은 단계 완료에서 끝난 것으로 보므로, 여기 학생은 충분히 답한 것으로 둠
    detected: { columns: [], questions: [{ no: 1, col: 0, title: '탐구 내용', short: false }], students: Array.from({ length: rows }, (_, row) => ({ row, studentId: '', name: '', answers: { 1: '모둠에서 측정한 값을 표로 정리하고 그래프의 변화 원인을 두 가지로 나누어 설명한 뒤 다른 자료와 비교해 결론을 고쳤다' } })), missingIdentity: false },
    useQuestions: [1],
    title: 't',
    common: false,
    firstSemester: '',
  } as unknown as Work['survey'];
  return w;
}

describe('5단계 작업 표 완료', () => {
  it('초안을 만들었으면 학생을 열어 보지 않아도 「완료」, 근거 부족 학생도 끝난 것으로 봄', () => {
    const w = workWith(3);
    expect(stepState(w, 'work')).toBe('todo');
    student(w, 0).draft = '첫째 초안.';
    student(w, 1).draft = '둘째 초안.';
    expect(stepState(w, 'work')).toBe('todo');
    student(w, 2).status = '근거 부족';
    expect(stepState(w, 'work')).toBe('done');
    expect(Object.values(w.students).some((st) => st.seen)).toBe(false);
  });
});

describe('지적의 무게', () => {
  it('무게 순으로 늘어놓고, 같은 무게는 들어온 순서', () => {
    const xs = [
      { quote: '', reason: 'a', weight: 'should' as const },
      { quote: '', reason: 'b', weight: 'must' as const },
      { quote: '', reason: 'c', weight: 'info' as const },
      { quote: '', reason: 'd', weight: 'must' as const },
      { quote: '', reason: 'e' },
    ];
    expect(byWeight(xs).map((x) => x.reason)).toEqual(['b', 'd', 'a', 'e', 'c']);
  });

  it('겹치는 구절은 「다른 학생 n명」으로, 보면 좋은 것', () => {
    const list = weightedChecks({ overlaps: [{ phrase: '같은 구절', ids: ['0', '1', '2'] }], frames: [], st: undefined }, [{ quote: '말', reason: '응답에 없는 말', weight: 'must' }]);
    expect(list).toEqual([
      { quote: '말', reason: '응답에 없는 말', weight: 'must' },
      { quote: '같은 구절', reason: '다른 학생 2명의 초안에도 같은 구절이 있습니다', weight: 'should' },
    ]);
  });
});

describe('선생님 말', () => {
  it('무엇이 문제인지 · 고쳤는지 · 할 일을 한 줄씩', () => {
    expect(reviewLines([], 0)).toEqual({ problem: '걸린 곳이 없습니다.', fixed: 'AI가 고쳐 쓴 문장은 없습니다.', todo: '따로 할 일은 없습니다.' });
    const two = reviewLines([{ quote: '', reason: '', weight: 'must' }, { quote: '', reason: '', weight: 'should' }], 2);
    expect(two.problem).toBe('꼭 고칠 것 1곳, 보면 좋은 것 1곳이 남아 있습니다.');
    expect(two.fixed).toBe('AI가 걸린 문장 2곳을 고쳐 다시 썼습니다.');
    expect(two.todo).toContain('「꼭 고칠 것」');
    expect(reviewLines([{ quote: '', reason: '', weight: 'should' }], 0).todo).toBe('「보면 좋은 것」은 읽어 보고 필요할 때만 고치세요.');
  });

  it('내부 말·기호를 내보내지 않음', () => {
    expect(teacherText('{"quote": "실험함", "reason": "응답에 없는 말"}')).toBe('실험함, 응답에 없는 말');
    expect(teacherText('2번 문장(fact-suspect-cue): 교과 사실과 다를 수 있음')).toBe('2번 문장: 교과 사실과 다를 수 있음');
    expect(teacherText('부풀림(exaggerated): 넓은 판단')).toBe('부풀림: 넓은 판단');
    expect(teacherText('분량: 분량 부족(284바이트)')).toBe('분량: 분량 부족(284바이트)');
  });
});

describe('407 교차 검토: 무게와 선생님 말', () => {
  it('4. 기재요령 금지어(대회·수상 등)는 「꼭 고칠 것」', () => {
    const w = workWith(1);
    const draft = '교내 과학 경진대회에 나가 실험 결과를 정리하여 최우수상을 수상함.';
    const st = student(w, 0);
    st.draft = draft;
    st.reviewedDraft = draft;
    st.review = [];
    const sum = reviewSummary('subj', w, 0, false);
    const banned = sum.items.filter((x) => /대회|수상/.test(x.quote));
    expect(banned.length).toBeGreaterThan(0);
    expect(banned.every((x) => x.weight === 'must')).toBe(true);
  });

  it('8. 보통 글의 따옴표·대괄호는 지우지 않고, JSON 꼴일 때만 걷어 냄', () => {
    expect(teacherText('「"열심히"라고 적음」 [참고] 표현을 고칠 것')).toBe('「"열심히"라고 적음」 [참고] 표현을 고칠 것');
    expect(teacherText('{"quote": "실험함", "reason": "응답에 없는 말"}')).toBe('실험함, 응답에 없는 말');
    expect(teacherText('quote: 실험함')).toBe('실험함');
  });
});
