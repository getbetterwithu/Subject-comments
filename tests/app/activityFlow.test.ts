// 종단: 설문 화면에서 수업 활동 입력 → 작업 표에서 학생별 활동 칩 체크 → 초안 요청에 체크한 활동만 감. 합성 자료만 씀.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import '../../src/app/screens/upload';
import '../../src/app/screens/work';
import { mountShell, show } from '../../src/app/router';
import { clearAll, emptyState, replaceState, state, update } from '../../src/app/store';
import { setRealAi, setMock, type AiTasks, type DraftInput } from '../../src/app/ai';
import { runDraft, setPolishRunner } from '../../src/app/workLogic';

const ANSWER = '철이 녹스는 산화 반응을 실험으로 관찰하고 원리를 정리해 탐구 보고서로 냄';
const $ = (s: string) => document.querySelector(s) as HTMLElement | null;

describe('수업 활동: 설문 화면 입력 → 작업 표 체크 → 초안 요청', () => {
  beforeEach(async () => {
    await clearAll();
    replaceState(emptyState());
    setMock(false);
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.getElementById('app')!);
    update((w) => {
      w.survey = {
        fileName: 'sample.xlsx',
        table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '활동'], rows: [['10101', '학생가', ANSWER]] },
        detected: {
          columns: [],
          questions: [{ no: 1, col: 2, title: '활동', short: false }],
          students: [{ row: 0, studentId: '10101', name: '학생가', answers: { 1: ANSWER } }],
          missingIdentity: false,
        },
        useQuestions: [1],
        title: '통합과학',
        common: true,
        firstSemester: '',
      };
    });
  });
  afterEach(() => {
    setRealAi(null);
    setPolishRunner(null);
  });

  it('켜진 활동만 초안 요청에 가고, 설문 화면에서 지운 활동은 체크에서도 빠짐', async () => {
    show('upload');
    for (const name of ['모둠 발표', '탐구 보고서']) {
      ($('#actIn') as HTMLInputElement).value = name;
      $('[data-act="actAdd"]')!.click();
    }
    expect(state().works.subj.activities).toEqual(['모둠 발표', '탐구 보고서']);
    // 접수43: 더한 활동은 모든 학생에게 켜진 채 들어옴. 이 학생은 모둠 발표에 빠져 칩을 끔
    expect(state().works.subj.commonActivities).toEqual(['모둠 발표', '탐구 보고서']);

    show('work');
    expect($('[data-activity="탐구 보고서"]')!.getAttribute('aria-pressed')).toBe('true');
    const chip = $('[data-activity="모둠 발표"]')!;
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    chip.click();
    expect(state().works.subj.students['0']!.activityOff).toEqual(['모둠 발표']);
    expect($('[data-activity="모둠 발표"]')!.getAttribute('aria-pressed')).toBe('false');

    const seen: DraftInput[] = [];
    const stub: AiTasks = {
      keywords: async () => [],
      virtualStudents: async () => [],
      sentencePair: async () => ['a', 'b'],
      styleGuide: async () => '',
      columnRoles: async ({ detected }) => detected,
      draft: async (a) => (seen.push(a), { enough: true, comps: [], picked: [], draft: '철이 산소와 결합하는 산화 반응을 관찰함.' }),
      review: async () => [],
    };
    setRealAi(stub);
    await runDraft('subj', state().works.subj, 0);
    expect(seen[0]!.classActivities).toEqual(['탐구 보고서']);

    show('upload');
    $('[data-act-del="탐구 보고서"]')!.click();
    expect(state().works.subj.activities).toEqual(['모둠 발표']);
    expect(state().works.subj.students['0']!.activityOff).toEqual(['모둠 발표']);
    await runDraft('subj', state().works.subj, 0);
    expect(seen[seen.length - 1]!.classActivities).toEqual([]);
  });
});
