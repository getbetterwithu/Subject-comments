import { describe, it, expect } from 'vitest';
import { emptyStudent, emptyWork, importJson, exportJson, replaceState, emptyState, work } from '../../src/app/store';
import { targetBytes, limitBytes, ruleCheck, commitInstruction, clubNameMissing, runDraft, batchTargets } from '../../src/app/workLogic';
import { sizeRange } from '../../src/rules/activityUse';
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
  // 280b 소유자 결정: 목표는 기준 분량, 한도(넘으면 줄이는 선)는 기준 +10%. 동아리는 기준 그대로
  it('일반 과목 목표 1,500, 한도 1,650', () => {
    expect(targetBytes('subj', w(false))).toBe(1500);
    expect(limitBytes('subj', w(false))).toBe(1650);
    expect(sizeRange(1500, 1650)).toEqual({ min: 1350, max: 1650 });
  });
  it('통년·공통과목: 1학기 세특이 없으면 목표 750, 한도 825', () => {
    expect(targetBytes('subj', w(true))).toBe(750);
    expect(limitBytes('subj', w(true))).toBe(825);
    expect(targetBytes('subj', w(true, '   '))).toBe(750);
    expect(limitBytes('subj', w(true, '   '))).toBe(825);
    expect(ruleCheck('subj', w(true), '가'.repeat(275) + '함').issues.map((i) => i.kind)).toContain('bytes'); // 828
    expect(ruleCheck('subj', w(true), '가'.repeat(274) + '함').issues.map((i) => i.kind)).not.toContain('bytes'); // 825
  });
  it('통년·공통과목: 1학기 세특이 있으면 목표 min(750, 1,500 − 1학기), 한도는 그 +10%', () => {
    const short = '가'.repeat(100); // 300바이트 → 750
    expect(targetBytes('subj', w(true, short))).toBe(750);
    expect(limitBytes('subj', w(true, short))).toBe(825);
    const over = '가'.repeat(300); // 900바이트 → 600
    expect(targetBytes('subj', w(true, over))).toBe(600);
    expect(limitBytes('subj', w(true, over))).toBe(660);
    expect(targetBytes('subj', w(true, '가'.repeat(500)))).toBe(0); // 1,500바이트 → 0
    expect(limitBytes('subj', w(true, '가'.repeat(500)))).toBe(0);
    expect(targetBytes('subj', w(true, '가'.repeat(600)))).toBe(0);
  });
  it('동아리 1,500(공통과목 표시가 켜져 있어도, 여유 없음)', () => {
    expect(targetBytes('club', w(false))).toBe(1500);
    expect(targetBytes('club', w(true))).toBe(1500);
    expect(limitBytes('club', w(false))).toBe(1500);
  });
  it('280: 중학교를 고르면 한 학기 목표 750, 맞는 범위 675~825. 고등학교·예전 저장본은 1,500', () => {
    const mid = w(false);
    mid.survey!.level = 'middle';
    expect(targetBytes('subj', mid)).toBe(750);
    expect(limitBytes('subj', mid)).toBe(825);
    expect(sizeRange(targetBytes('subj', mid), limitBytes('subj', mid))).toEqual({ min: 675, max: 825 });
    expect(ruleCheck('subj', mid, '가'.repeat(275) + '함').issues.map((i) => i.kind)).toContain('bytes');
    expect(ruleCheck('subj', mid, '가'.repeat(274) + '함').issues.map((i) => i.kind)).not.toContain('bytes');
    const high = w(false);
    high.survey!.level = 'high';
    expect(targetBytes('subj', high)).toBe(1500);
    expect(targetBytes('subj', w(false))).toBe(1500);
    // 동아리는 학교급과 상관없이 지금 한도
    expect(targetBytes('club', mid)).toBe(1500);
    // 280b: 중학교와 합산을 함께 켜도 됨. 한 학기 분량은 합산 규칙(1학기 글에 따라 남은 양)
    const midCommon = w(true, '가'.repeat(300));
    midCommon.survey!.level = 'middle';
    expect(targetBytes('subj', midCommon)).toBe(600);
    expect(limitBytes('subj', midCommon)).toBe(660);
    for (const first of ['', '   ', '가'.repeat(10), '가'.repeat(100), '가'.repeat(400)]) {
      const mc = w(true, first);
      mc.survey!.level = 'middle';
      expect(targetBytes('subj', mc)).toBeLessThanOrEqual(750);
      expect(limitBytes('subj', mc)).toBeLessThanOrEqual(825);
    }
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

describe('동아리명이 비면 초안·검수를 부르지 않음', () => {
  it('동아리 탭에서 이름이 비었을 때만 막음', () => {
    const x = w(false);
    x.survey!.title = '  ';
    expect(clubNameMissing('club', x)).toBe(true);
    expect(clubNameMissing('subj', x)).toBe(false);
    x.survey!.title = '방송반';
    expect(clubNameMissing('club', x)).toBe(false);
    expect(clubNameMissing('club', emptyWork())).toBe(false);
  });
  it('막히면 초안 호출도 일괄 대상도 없음', async () => {
    const x = w(false);
    x.survey!.title = '';
    x.survey!.detected.students = [{ row: 0, studentId: '10101', name: '가나다', answers: { 1: '응답' } } as never];
    expect(await runDraft('club', x, 0)).toBe(true);
    expect(x.students['0']).toBeUndefined();
    expect(batchTargets(x, 'club')).toEqual([]);
  });
});

describe('다시 만들기 지시도 가려서 보냄', () => {
  it('가리기가 켜져 있으면 지시·요청 속 학생 이름을 가림', async () => {
    const { detectSurvey } = await import('../../src/survey');
    const { setRealAi, setMock } = await import('../../src/app/ai');
    const L = '산화 환원 반응을 배우고 철이 녹스는 과정을 집에서 직접 관찰해 보았고 그 원리를 설명할 수 있게 되었다';
    const table = {
      sheetName: 's', sheetNames: ['s'],
      headers: ['응답일시', '학번 이름', '배운 점', '느낀 점'],
      rows: [
        ['2026-12-07 10:00:00', '20101 김가나', L, L + '1'],
        ['2026-12-07 10:01:00', '20102 박다라', L + '2', L + '3'],
      ],
    };
    const x = w(false);
    const detected = detectSurvey(table);
    x.survey = { ...x.survey!, table, detected, useQuestions: detected.questions.map((q) => q.no) };
    x.mask = true;
    x.expr = { students: [], play: null, chosen: [], requests: ['박다라 이야기는 빼 줘'] };
    x.students['0'] = { ...emptyStudent(), instructions: ['김가나 이름은 쓰지 말 것'] };
    let sent: { instructions: string[]; requests: string[] } | null = null;
    setMock(false);
    setRealAi({
      draft: async (a: { instructions: string[]; requests: string[] }) => {
        sent = a;
        return { enough: false, comps: [], picked: [], draft: '' };
      },
    } as never);
    try {
      await runDraft('subj', x, 0);
    } finally {
      setRealAi(null);
      setMock(true);
    }
    const out = JSON.stringify(sent);
    expect(out).not.toContain('김가나');
    expect(out).not.toContain('박다라');
    expect(sent!.instructions[0]).toContain('학생 A');
  });
});
