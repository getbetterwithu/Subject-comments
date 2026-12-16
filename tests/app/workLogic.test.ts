import { describe, it, expect } from 'vitest';
import { emptyStudent, emptyWork, importJson, exportJson, replaceState, emptyState, work } from '../../src/app/store';
import { targetBytes, limitBytes, commitInstruction } from '../../src/app/workLogic';
import type { Work } from '../../src/types';

function w(common: boolean, firstSemester = ''): Work {
  const x = emptyWork();
  x.survey = {
    fileName: 'a.xlsx',
    table: { sheetName: 's', sheetNames: ['s'], headers: [], rows: [] },
    detected: { columns: [], questions: [], students: [], missingIdentity: false },
    useQuestions: [],
    title: '과목',
    common,
    firstSemester,
  };
  return x;
}

describe('기본 분량', () => {
  it('일반 과목 1,500', () => {
    expect(targetBytes('subj', w(false))).toBe(1500);
    expect(limitBytes('subj', w(false))).toBe(1500);
  });
  it('공통과목: 1학기 세특이 없으면 750, 한도는 1,500', () => {
    expect(targetBytes('subj', w(true))).toBe(750);
    expect(limitBytes('subj', w(true))).toBe(1500);
  });
  it('공통과목: 1학기 세특이 있으면 1,500에서 뺀 남은 양', () => {
    const first = '가'.repeat(200); // 600바이트
    expect(targetBytes('subj', w(true, first))).toBe(900);
    expect(limitBytes('subj', w(true, first))).toBe(900);
    expect(targetBytes('subj', w(true, '가'.repeat(600)))).toBe(0);
  });
  it('동아리 1,500(공통과목 표시가 켜져 있어도)', () => {
    expect(targetBytes('club', w(false))).toBe(1500);
    expect(targetBytes('club', w(true))).toBe(1500);
  });
});

describe('다시 만들기 지시 누적', () => {
  it('입력칸 지시를 목록 끝에 쌓고, 비었거나 바로 앞과 같으면 그대로', () => {
    const st = emptyStudent();
    st.instruction = ' 더 짧게 ';
    commitInstruction(st);
    commitInstruction(st);
    st.instruction = '협업 장면을 넣어';
    commitInstruction(st);
    st.instruction = '';
    commitInstruction(st);
    expect(st.instructions).toEqual(['더 짧게', '협업 장면을 넣어']);
  });
  it('예전 작업 파일의 글 하나짜리 지시는 지시 목록으로 옮김', () => {
    replaceState(emptyState());
    const saved = JSON.parse(exportJson());
    saved.works.subj.students = {
      '0': { draft: '초안임.', status: '초안', comps: [], picked: [], review: null, reviewedDraft: '', instruction: '더 짧게', error: '' },
      '1': { draft: '', status: '대기', comps: [], picked: [], review: null, reviewedDraft: '', instruction: '', error: '' },
      '2': { draft: '', status: '대기', comps: [], picked: [], review: null, reviewedDraft: '', instruction: '새 지시', instructions: ['가', 3, ' '], error: '' },
    };
    importJson(JSON.stringify(saved));
    const s = work().students;
    expect(s['0']!.instructions).toEqual(['더 짧게']);
    expect(s['1']!.instructions).toEqual([]);
    expect(s['2']!.instructions).toEqual(['가']);
  });
});
