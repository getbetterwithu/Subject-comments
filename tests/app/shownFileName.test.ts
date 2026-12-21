// 설문 파일 이름의 확장자 겹침: 받은 파일 이름 자체가 「….xlsx.xlsx」일 때 화면에는 확장자 하나만 보임(저장본 값은 그대로)
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import '../../src/app/screens/start';
import '../../src/app/screens/upload';
import { mountShell, show } from '../../src/app/router';
import { _resetJobsForTest, createJob } from '../../src/app/jobs';
import { emptyState, replaceState, update, work } from '../../src/app/store';
import { shownFileName, guessTitle } from '../../src/app/screens/upload.logic';
import { workTitle } from '../../src/app/screens/manage';

const DOUBLE = 'TalkFile_2026 2학기 통합과학 수업 돌아보기!.xlsx.xlsx';

describe('shownFileName', () => {
  it('겹친 확장자는 마지막 하나만 남기고, 하나뿐이거나 없으면 그대로', () => {
    expect(shownFileName(DOUBLE)).toBe('TalkFile_2026 2학기 통합과학 수업 돌아보기!.xlsx');
    expect(shownFileName('a.xlsx.xlsx.xlsx')).toBe('a.xlsx');
    expect(shownFileName('a.csv.XLSX')).toBe('a.XLSX');
    expect(shownFileName('설문.xlsx')).toBe('설문.xlsx');
    expect(shownFileName('설문.csv')).toBe('설문.csv');
    expect(shownFileName('설문')).toBe('설문');
    expect(shownFileName('보고서.xlsx 정리.xlsx')).toBe('보고서.xlsx 정리.xlsx');
  });
  it('과목명 짐작은 전과 같음', () => {
    expect(guessTitle(DOUBLE)).toBe('통합과학');
  });
});

describe('화면', () => {
  beforeEach(async () => {
    _resetJobsForTest();
    replaceState(emptyState());
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.getElementById('app')!);
    await createJob();
    update((w) => {
      w.survey = {
        fileName: DOUBLE, table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '활동'], rows: [['10101', '학생가', '관찰함']] },
        detected: { columns: [], questions: [{ no: 1, col: 2, title: '활동', short: false }], students: [{ row: 0, studentId: '10101', name: '학생가', answers: { 1: '관찰함' } }], missingIdentity: false },
        useQuestions: [1], title: '', common: false, firstSemester: '',
      } as never;
    });
  });
  it('제목이 비어 파일 이름을 대신 보일 때 확장자는 한 번(작업 이름·위 막대), 저장본 값은 그대로', () => {
    expect(workTitle()).toBe('TalkFile_2026 2학기 통합과학 수업 돌아보기!.xlsx');
    show('start');
    const manageText = document.querySelector('#manage')!.textContent ?? '';
    expect(manageText).toContain('돌아보기!.xlsx');
    expect(manageText).not.toContain('.xlsx.xlsx');
    expect(document.querySelectorAll('.job-row')).toHaveLength(1);
    expect(work().survey!.fileName).toBe(DOUBLE);
  });
  it('설문 올리기 화면의 파일 이름도 확장자 한 번', () => {
    show('upload');
    const name = document.querySelector('#screen .file-name');
    expect(name?.textContent).toBe('TalkFile_2026 2학기 통합과학 수업 돌아보기!.xlsx');
  });
});
