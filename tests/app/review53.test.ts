// 접수53: 검수 지적의 무게·선생님 말·확인 완료 없이 5단계 완료
import { describe, expect, it } from 'vitest';
import { emptyWork, student } from '../../src/app/store';
import { stepState } from '../../src/app/steps.logic';
import { byWeight } from '../../src/app/workLogic';
import { reviewLines, teacherText, weightedChecks } from '../../src/app/screens/work.logic';
import type { Work } from '../../src/types';

function workWith(rows: number): Work {
  const w = emptyWork();
  w.survey = {
    fileName: 'a.xlsx',
    table: { sheetName: 's', sheetNames: ['s'], headers: [], rows: [] },
    detected: { columns: [], questions: [], students: Array.from({ length: rows }, (_, row) => ({ row, studentId: '', name: '', answers: {} })), missingIdentity: false },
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
