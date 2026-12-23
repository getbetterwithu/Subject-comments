// 접수43: 평가 활동은 모든 학생에게 기본으로 켜짐. 초안에 넘기는 활동은 지금의 근거 규칙(activityGround) 그대로. 지어낸 학생만 씀
import { describe, expect, it } from 'vitest';
import { emptyWork, student } from '../../src/app/store';
import { ACTIVITY_PRESET_DATA } from '../../src/app/activityPresets';
import { answeredActivities, checkedActivities, commonActivities, meansPlanOf, toggleActivityCheck } from '../../src/app/workLogic';
import type { Work } from '../../src/types';

const NAMES = ACTIVITY_PRESET_DATA.map((p) => p.name);

/** 0번은 답에 발표가 드러난 학생, 1번은 활동 이야기가 없는 학생 */
function work(): Work {
  const w = emptyWork();
  const answers = ['모둠에서 조사한 내용을 반 친구들 앞에서 발표했어요.', '분수의 나눗셈을 그림으로 그려 보니 규칙이 보였어요.'];
  w.survey = {
    fileName: 'a.xlsx',
    table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '배운 점'], rows: answers.map((a, i) => [`1010${i + 1}`, `학생${i}`, a]) },
    detected: {
      columns: [],
      questions: [{ no: 1, col: 2, title: '수업에서 배운 점', short: false }],
      students: answers.map((a, row) => ({ row, studentId: `1010${row + 1}`, name: `학생${row}`, answers: { 1: a } })),
      missingIdentity: false,
    },
    useQuestions: [1],
    title: '수학',
    common: false,
    firstSemester: '',
  };
  w.activities = [...NAMES];
  w.commonActivities = ACTIVITY_PRESET_DATA.filter((p) => p.common).map((p) => p.name);
  return w;
}

describe('평가 활동 일괄 기본 켜기(접수43)', () => {
  it('기본 활동은 모두 「모든 학생 공통」이고, 모든 학생이 체크된 채 시작함', () => {
    expect(ACTIVITY_PRESET_DATA.every((p) => p.common)).toBe(true);
    const w = work();
    expect(commonActivities(w)).toEqual(NAMES);
    expect(checkedActivities(w, 0)).toEqual(NAMES);
    expect(checkedActivities(w, 1)).toEqual(NAMES);
  });

  it('빠진 학생만 칩을 끄면 그 학생에게서만 빠짐', () => {
    const w = work();
    toggleActivityCheck(w, 1, '인터뷰');
    expect(checkedActivities(w, 1)).not.toContain('인터뷰');
    expect(checkedActivities(w, 0)).toContain('인터뷰');
    expect(student(w, 1).activityOff).toEqual(['인터뷰']);
  });

  it('모두 켜져 있어도 초안에 넘기는 것은 답에 붙일 수 있는 활동뿐: 방식이 정해진 활동은 답에 드러날 때만, 발표·보고서 제출은 답에 없어도 남음', () => {
    const w = work();
    // 인터뷰·동료평가·설명하기 등은 두 학생 답에 없으므로 빠짐. 발표·보고서 제출은 주제가 열린 활동이라 남음(소유자 결정 2026-12-21)
    expect(answeredActivities(w, 0)).toEqual(['발표', '보고서 제출']);
    expect(answeredActivities(w, 1)).toEqual(['발표', '보고서 제출']);
    expect(meansPlanOf(w, 1).first.sort()).toEqual(['발표', '보고서 제출'].sort());
    expect(meansPlanOf(w, 1).second).toEqual([]);
    // 답에 「발표는 못 했어요」처럼 하지 않았다고 쓴 학생에게는 붙이지 않음
    w.survey!.detected.students[1]!.answers[1] = '발표는 못 했어요. 대신 그림으로 정리했어요.';
    expect(answeredActivities(w, 1)).toEqual(['보고서 제출']);
  });

  it('동아리 탭은 체크한 그대로(동아리 기본 공통은 꺼진 채)', () => {
    const w = work();
    expect(answeredActivities(w, 1, 'club')).toEqual(checkedActivities(w, 1));
  });

  it('이미 저장된 작업은 저장된 공통 표시와 학생별 체크를 그대로 엶', () => {
    const w = work();
    // 접수43 전에 만든 작업: 공통이 비어 있고 학생마다 고른 활동만 있음
    w.commonActivities = [];
    student(w, 0).activityChecks = ['발표'];
    expect(commonActivities(w)).toEqual([]);
    expect(checkedActivities(w, 0)).toEqual(['발표']);
    expect(checkedActivities(w, 1)).toEqual([]);
    // 264 이전 저장본(공통 표시 자체가 없음)은 그때 기본값(발표·보고서 제출) 규칙 그대로
    delete w.commonActivities;
    delete student(w, 0).activityChecks;
    expect(commonActivities(w)).toEqual(['발표', '보고서 제출']);
  });
});
