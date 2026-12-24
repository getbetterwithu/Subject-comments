// 48-13: 분량 하한에 못 미친 초안이 「검수 통과」로만 보이던 것. 작업 표에 「분량 부족」을 따로 보이고 「확인할 곳」 숫자에는 넣지 않음. 모두 지어낸 학생
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { replaceState, emptyState, clearAll, update, work, student } from '../../src/app/store';
import { setMock } from '../../src/app/ai';
import { detectSurvey, type SheetTable } from '../../src/survey';
import { reviewSummary, SHORT_NAME, shortOf } from '../../src/app/workLogic';
import { reviewInfo } from '../../src/app/screens/work.logic';
import { niceBytes } from '../../src/rules/check';

const SHORT = '물질의 상태 변화 실험에서 얼음이 녹는 시간을 측정하고 결과를 표로 정리함.';
// 한 학기 목표 750바이트(허용 675~825) 안에 드는 글
const OK = `${'물질의 상태 변화 실험에서 얼음이 녹는 시간을 모둠에서 1분마다 측정하고 결과를 표로 정리함. '.repeat(5)}온도계 위치를 바꾸어 다시 측정함.`;

beforeEach(async () => {
  await clearAll();
  replaceState(emptyState(true));
  setMock(true);
  const tbl: SheetTable = {
    sheetName: 's',
    sheetNames: ['s'],
    headers: ['응답일시', '학번과 이름', '가장 기억에 남는 실험은?'],
    rows: [['1', '10101 가나다', '얼음이 녹는 시간을 쟀다'], ['2', '10102 라마바', '온도계 위치를 바꿔 다시 쟀다']],
  };
  const detected = detectSurvey(tbl);
  update((w) => {
    w.survey = { fileName: 'sci.csv', table: tbl, detected, useQuestions: detected.questions.map((q) => q.no), title: '과학', common: false, firstSemester: '' };
    Object.assign(student(w, 0), { draft: SHORT, status: '초안', review: [], reviewedDraft: SHORT });
    Object.assign(student(w, 1), { draft: OK, status: '초안', review: [], reviewedDraft: OK });
  });
});

describe('48-13 분량 부족 따로 보임', () => {
  it('하한에 못 미친 글은 short가 붙고, 허용 범위 안의 글은 붙지 않음', () => {
    expect(niceBytes(OK)).toBeGreaterThanOrEqual(675);
    expect(niceBytes(OK)).toBeLessThanOrEqual(825);
    const s0 = reviewSummary('subj', work(), 0, false);
    expect(s0.short).toEqual({ bytes: niceBytes(SHORT), min: 675 });
    expect(reviewSummary('subj', work(), 1, false).short).toBeUndefined();
    expect(shortOf('subj', work(), '')).toBeUndefined();
  });

  it('작업 표 학생 정보에 「분량 부족」이 따로 붙고, 「확인할 곳」 숫자와 걸러 보기에는 들어가지 않음', () => {
    const info = reviewInfo('subj', work());
    const a = info.find((i) => i.s.row === 0)!;
    const b = info.find((i) => i.s.row === 1)!;
    expect(a.short).toBe(true);
    expect(b.short).toBe(false);
    // 걸러 보기 종류(kinds)에는 넣지 않음
    expect(a.kinds).not.toContain(SHORT_NAME);
    expect(a.todo).toBe(reviewSummary('subj', work(), 0, false).items.length + a.overlaps.length + a.frames.length);
  });
});

describe('48-13 작업 표 화면', () => {
  it('고른 학생의 검수 칸에 「분량 부족」 줄이 따로 보이고, 허용 범위 안의 학생은 보이지 않음', async () => {
    await import('../../src/app/screens/work');
    const { mountShell, show } = await import('../../src/app/router');
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.getElementById('app')!);
    update((w) => void (w.selected = 0));
    show('work');
    expect(document.body.textContent).toContain(`${niceBytes(SHORT)}바이트로 하한 675바이트에 못 미칩니다`);
    update((w) => void (w.selected = 1));
    show('work');
    expect(document.body.textContent).not.toContain('하한 675바이트에 못 미칩니다');
  });
});
