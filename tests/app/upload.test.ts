import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import * as XLSX from 'xlsx';
import '../../src/app/screens/start';
import '../../src/app/screens/upload';
import '../../src/app/screens/cup';
import '../../src/app/screens/tone';
import '../../src/app/screens/expr';
import '../../src/app/screens/work';
import '../../src/app/screens/export';
import '../../src/app/screens/settings';
import { mountShell, show } from '../../src/app/router';
import { state, replaceState, emptyState, clearAll, work, saveNow, loadSaved, exportJson, importJson } from '../../src/app/store';
import { setMock } from '../../src/app/ai';
import { setMockDelay } from '../../src/app/mockAi';
import { takeFile } from '../../src/app/screens/upload';
import { extractActivityNamesFromQuestions, guessTitle } from '../../src/app/screens/upload.logic';
import { runDraft, runBatch } from '../../src/app/workLogic';
import { reviewInfo } from '../../src/app/screens/work.logic';
import { summarize } from '../../src/app/screens/export.logic';
import { buildWorkbook } from '../../src/export/xlsx';
import type { SheetTable, DetectedSurvey } from '../../src/survey';

function xlsxFile(name: string): File {
  const aoa = [
    ['응답일시', '참여자', '자신의 학번과 이름을 쓰시오.(*)', '과학부장으로 활동했나요?(*)', '기억에 남는 단원은?(*)', '2번에서 그 단원을 고른 이유는?(*)'],
    ['2026-12-07 12:13:38', '1', '20101 김가나', '예', '화학 변화 단원의 산화 환원', '박다라와 함께 실험하며 산화 환원을 이해했기 때문임'],
    ['2026-12-07 12:14:38', '2', '20102 박다라', '아니오', '생태계와 환경 단원', '가나가 먹이 그물을 설명해 줘서 흥미가 생김'],
    ['2026-12-07 12:15:38', '3', '20103 이마바', '아니오', '발전과 신재생 에너지 단원', '신재생 에너지의 장단점을 비교해 보았음'],
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '설문');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new File([buf], name);
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[];

describe('설문 올리기 화면', () => {
  beforeEach(async () => {
    setMock(true);
    setMockDelay(0);
    await clearAll();
    replaceState(emptyState());
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.getElementById('app')!);
    show('upload');
  });

  it('빈 화면: 파일 선택, 다음 비활성', () => {
    expect($('.drop-title')?.textContent).toBe('설문 결과 파일 선택');
    expect(($('.btn.primary') as HTMLButtonElement).disabled).toBe(true);
  });

  it('파일을 읽어 문항 표·학번 칸·가리기 스위치를 보여 줌', async () => {
    await takeFile(xlsxFile('TalkFile_2026 2학기 통합과학 수업 돌아보기!.xlsx.xlsx'), 'subj');
    const sv = work().survey!;
    expect(sv.title).toBe('통합과학');
    expect(sv.useQuestions).toEqual([2, 3, 4]);
    // 파일 칸의 문항 수는 학번·이름 칸을 빼고 셈(아래 「선택한 문항」과 같은 기준)
    expect($('.drop-meta')?.textContent).toContain('응답 3명 · 문항 3개 · 학번·이름 칸 찾음');
    const rows = $$('.qtable tr');
    expect(rows.length).toBe(1 + 6); // 머리 + 칸 6개(메타 2, 학번·이름, 문항 3)
    const sel = (col: number) => $(`select[data-col="${col}"]`) as HTMLSelectElement;
    expect(rows[1]!.textContent).toContain('응답일시');
    expect(rows[1]!.querySelector('.qn')!.textContent).toBe('—');
    expect(rows[1]!.classList.contains('off')).toBe(true);
    expect(sel(0).value).toBe('exclude');
    expect(sel(2).value).toBe('idName');
    expect(rows[3]!.querySelector('.qn')!.textContent).toBe('1');
    expect(rows[4]!.textContent).toContain('짧은 답');
    expect(sel(4).value).toBe('question');
    expect($$('.qtable .chip.warn').length).toBe(0);
    // 가림 스위치는 설정 한 곳(설문 화면 오른쪽 기둥에는 없음)
    expect($('[data-act=mask]')).toBeNull();
    // 문항 빼기 → 다시 문항으로
    const change = (col: number, v: string) => {
      const el = sel(col);
      el.value = v;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    change(4, 'exclude');
    expect(work().survey!.useQuestions).toEqual([2, 4]);
    expect(work().survey!.detected.questions.map((q) => q.no)).toEqual([2, 4]);
    expect($$('.qtable tr')[5]!.classList.contains('off')).toBe(true);
    change(4, 'choice');
    expect(work().survey!.useQuestions).toEqual([2, 3, 4]);
    expect(work().survey!.detected.questions.find((q) => q.no === 3)!.choice).toBe(true);
    // 학번·이름 칸을 문항으로 바꾸면 「학번·이름 칸 없음」
    change(2, 'question');
    expect($('.drop-meta')?.textContent).toContain('학번·이름 칸 없음');
    change(2, 'idName');
    expect($('.drop-meta')?.textContent).toContain('학번·이름 칸 찾음');
    expect(work().survey!.useQuestions).toEqual([2, 3, 4]);
    // 280: 새로 올린 설문은 중학교가 기본. 분량은 학교급과 상관없이 한 학기 675~825, 「1·2학기 합산」이면 1,350~1,650
    expect(work().survey!.level).toBe('middle');
    expect($('[data-act=level]')?.getAttribute('aria-pressed')).toBe('true');
    expect($('#limitChip .chip')?.textContent).toBe('한 학기 675~825바이트');
    $('[data-act=level]')!.click();
    expect(work().survey!.level).toBe('high');
    expect($('#limitChip .chip')?.textContent).toBe('한 학기 675~825바이트');
    $('[data-act=level]')!.click();
    expect(work().survey!.level).toBe('middle');
    // 1·2학기 합산(중학교와 함께 켜도 됨): 1학기 세특 없음 → 1,350~1,650바이트, 입력 → 1,500에서 뺀 남은 분량
    $('[data-act=common]')!.click();
    expect($('[data-act=common]')?.textContent).toContain('1·2학기 합산(통년·공통과목)');
    expect(work().survey!.level).toBe('middle');
    expect($('#limitChip .chip')?.textContent).toBe('1·2학기 합산 1,350~1,650바이트');
    $('[data-act=level]')!.click(); // 고등학교로 바꿔도 같음
    expect(work().survey!.level).toBe('high');
    expect($('#limitChip .chip')?.textContent).toBe('1·2학기 합산 1,350~1,650바이트');
    $('[data-act=level]')!.click();
    const ta = $('[data-act=first]') as HTMLTextAreaElement;
    ta.value = '가'.repeat(100); // 1학기 300B → 남은 1,200
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    expect($('#limitChip .chip')?.textContent).toBe('남은 분량 1,080~1,320바이트');
    ta.value = '가'.repeat(300); // 1학기 900B → 600
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    expect($('#limitChip .chip')?.textContent).toBe('남은 분량 540~660바이트');
    ta.value = '';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    expect($('#limitChip .chip')?.textContent).toBe('1·2학기 합산 1,350~1,650바이트');
    // 다음 → 역량 월드컵
    $('.task-nav [data-nav="next"]')!.click();
    expect(state().screen).toBe('cup');
  });

  it('확신 낮은 칸은 「확인 필요」, AI가 정한 칸은 「AI 판단」, 번호 없는 칸은 「—」', async () => {
    const aoa = [
      ['응답일시', '누구', '오늘 실험에서 알게 된 점', '더 궁금한 점'],
      ['2026-12-07 12:13', '김가나', '지시약 색이 바뀌는 이유를 알게 됨', '다른 지시약도 같은지'],
      ['2026-12-07 12:14', '박다라', '중화 반응에서 열이 나는 것을 봄', '열이 얼마나 나는지'],
      ['2026-12-07 12:15', '이마바', '산과 염기의 세기를 비교함', '없음'],
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '설문');
    const file = () => new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer], '과학 실험.xlsx');
    // 가짜 연결: 코드 판별 그대로 → 「누구」 칸 확인 필요
    await takeFile(file(), 'subj');
    const row = () => $('tr[data-row-col="1"]')!;
    expect(row().querySelector('.chip.warn')?.textContent).toBe('확인 필요');
    expect($('.drop-meta')?.textContent).toContain('학번·이름 칸 없음');
    // 선생님이 이름으로 고르면 표시가 사라짐
    const sel = row().querySelector('select') as HTMLSelectElement;
    sel.value = 'name';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    expect(row().querySelector('.chip.warn')).toBeNull();
    expect(work().survey!.detected.students[0]!.name).toBe('김가나');

    // 실제 연결 자리에 AI 답을 꽂으면 그 칸을 바꾸고 「AI 판단」
    const { setRealAi } = await import('../../src/app/ai');
    const { applyAiColumnRoles, buildColumnRoleQuery } = await import('../../src/survey');
    setMock(false);
    setRealAi({
      columnRoles: async ({ table, detected }: { table: SheetTable; detected: DetectedSurvey }) =>
        applyAiColumnRoles(table, detected, { columns: [{ col: 1, role: 'name', confidence: 'high' }] }, buildColumnRoleQuery(table, detected)),
    } as never);
    try {
      await takeFile(file(), 'subj');
    } finally {
      setRealAi(null);
      setMock(true);
    }
    expect(row().querySelector('.chip.line')?.textContent).toBe('AI 판단');
    expect(row().querySelector('.chip.warn')).toBeNull();
    expect((row().querySelector('select') as HTMLSelectElement).value).toBe('name');
    expect($('.drop-meta')?.textContent).toContain('학번·이름 칸 찾음');
  });

  it('AI를 쓸 수 없어도 파일은 읽힘', async () => {
    const { setRealAi } = await import('../../src/app/ai');
    setMock(false);
    setRealAi(null);
    try {
      await takeFile(xlsxFile('통합과학.xlsx'), 'subj');
    } finally {
      setMock(true);
    }
    expect(work().survey!.detected.students.length).toBe(3);
  });

  it('읽을 수 없는 파일', async () => {
    await takeFile(new File(['아무 글'], 'x.csv'), 'subj');
    expect(work().survey).toBeNull();
    expect($('.err')?.textContent).toBe('읽을 수 없는 파일입니다');
  });

  it('옛 설문으로 돌던 초안이 다른 파일을 올린 뒤 끝나도 새 설문 학생에 들어가지 않음', async () => {
    const L = '산화 환원 반응을 배우고 철이 녹스는 과정을 집에서 직접 관찰해 보았고 그 원리를 설명할 수 있게 되었다';
    const aoa = [
      ['응답일시', '학번 이름', '배운 점', '느낀 점', '더 알고 싶은 점'],
      ['2026-12-07 10:00:00', '20101 김가나', L, L + '1', L + '2'],
      ['2026-12-07 10:01:00', '20102 박다라', L + '3', L + '4', L + '5'],
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '설문');
    await takeFile(new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer], '통합과학.xlsx'), 'subj');
    const old = work();
    setMockDelay(500);
    const p = runDraft('subj', old, old.survey!.detected.students[0]!.row);
    setMockDelay(0);
    await takeFile(xlsxFile('통합과학 2.xlsx'), 'subj');
    await p;
    expect(work().survey!.fileName).toBe('통합과학 2.xlsx');
    expect(work().students).toEqual({});
  });

  it('파일 이름 짐작', () => {
    expect(guessTitle('TalkFile_2026 2학기 방송반 활동.xlsx.xlsx')).toBe('방송반');
    expect(guessTitle('물리학Ⅰ 설문.csv')).toBe('물리학Ⅰ');
  });

  it('같은 학번 2줄: 칸 표 옆 표시·기본값(마지막 응답)·고르기 반영, 엑셀에 한 줄만', async () => {
    const L1 = '산화 환원 실험에서 철이 녹스는 과정을 직접 관찰하고 산화와 환원의 관계를 정리해 발표하였다';
    const L2 = '전기 분해 실험에서 전극에 생기는 기체를 확인하고 화학 반응식으로 나타내며 원리를 이해하였다';
    const L3 = '생태계 먹이 그물 모형을 만들어 생물 다양성이 줄어들 때 일어나는 변화를 친구들과 토론하였다';
    const aoa = [
      ['응답일시', '학번 이름', '배운 점', '느낀 점', '더 알고 싶은 점'],
      ['2026-12-07 10:00:00', '20101 김가나', L1, L1 + ' 1', L1 + ' 2'],
      ['2026-12-07 10:05:00', '20102 박다라', L3, L3 + ' 1', L3 + ' 2'],
      ['2026-12-07 10:10:00', '20101 김가나', L2, L2 + ' 1', L2 + ' 2'],
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '설문');
    const file = new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer], '통합과학.xlsx');
    await takeFile(file, 'subj');

    // 칸 표 옆에 「같은 학번 1명」, 응답 2명, 기본값은 마지막 응답(row 2)
    expect($('.dup-layout .qtable')).not.toBeNull();
    expect($('.dup-panel .chip.warn')?.textContent).toBe('같은 학번 1명');
    expect($('.drop-meta')?.textContent).toContain('응답 2명');
    const opts = $$('[data-dup-row]');
    expect(opts).toHaveLength(2);
    expect(opts[0]!.dataset.dupRow).toBe('0');
    expect(opts[0]!.getAttribute('aria-pressed')).toBe('false');
    expect(opts[0]!.textContent).toContain('산화 환원 실험');
    expect(opts[1]!.dataset.dupRow).toBe('2');
    expect(opts[1]!.getAttribute('aria-pressed')).toBe('true');
    expect(opts[1]!.textContent).toContain('전기 분해 실험');
    expect(work().survey!.detected.students.map((s) => [s.studentId, s.row])).toEqual([['20102', 1], ['20101', 2]]);

    // 앞 응답(row 0)으로 바꾸기
    opts[0]!.click();
    expect(work().survey!.dupPicks).toEqual({ '20101': 0 });
    expect(work().survey!.detected.students.map((s) => [s.studentId, s.row])).toEqual([['20101', 0], ['20102', 1]]);
    expect($('[data-dup-row="0"]')?.getAttribute('aria-pressed')).toBe('true');
    expect($('[data-dup-row="2"]')?.getAttribute('aria-pressed')).toBe('false');

    // 다른 칸 역할을 바꿔도 고른 응답 유지
    const sel = $('select[data-col="4"]') as HTMLSelectElement;
    sel.value = 'exclude';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    expect(work().survey!.detected.students.map((s) => [s.studentId, s.row])).toEqual([['20101', 0], ['20102', 1]]);
    expect($('[data-dup-row="0"]')?.getAttribute('aria-pressed')).toBe('true');

    // 문항 다시 포함 → 전체 초안 → 작업 표·엑셀에 같은 학번은 고른 한 줄(row 0)만
    const sel2 = $('select[data-col="4"]') as HTMLSelectElement;
    sel2.value = 'question';
    sel2.dispatchEvent(new Event('change', { bubbles: true }));
    await runBatch('subj', work());
    const infos = reviewInfo('subj', work());
    expect(infos.map((i) => [i.s.studentId, i.s.row])).toEqual([['20101', 0], ['20102', 1]]);
    expect(work().students['2']).toBeUndefined();

    const sum = summarize('subj', work(), new Date(2026, 11, 17));
    expect(sum.exported).toBe(2);
    expect(sum.input.subject!.map((r) => r.studentId)).toEqual(['20101', '20102']);
    const outWb = buildWorkbook(sum.input);
    const outAoa = XLSX.utils.sheet_to_json<unknown[]>(outWb.Sheets['통합과학']!, { header: 1 });
    expect(outAoa.length).toBe(3); // 머리 + 2명
    expect(outAoa.slice(1).map((r) => r[0])).toEqual(['20101', '20102']);

    // JSON 저장·이어하기에서 고른 결과 유지
    const json = exportJson();
    replaceState(emptyState());
    importJson(json);
    show('upload');
    expect(work().survey!.dupPicks).toEqual({ '20101': 0 });
    expect(work().survey!.detected.students.map((s) => [s.studentId, s.row])).toEqual([['20101', 0], ['20102', 1]]);
    expect($('[data-dup-row="0"]')?.getAttribute('aria-pressed')).toBe('true');

    // IndexedDB 저장·이어하기에서 고른 결과 유지 및 다시 뒤 응답으로 변경 가능
    await saveNow();
    replaceState(emptyState());
    expect(await loadSaved()).toBe('loaded');
    show('upload');
    expect(work().survey!.detected.students.map((s) => [s.studentId, s.row])).toEqual([['20101', 0], ['20102', 1]]);
    expect($('[data-dup-row="0"]')?.getAttribute('aria-pressed')).toBe('true');
    // 초안이 있으면 한 번 더 눌러야 바뀜
    $('[data-dup-row="2"]')!.click();
    expect(work().survey!.detected.students.map((s) => [s.studentId, s.row])).toEqual([['20101', 0], ['20102', 1]]);
    expect($('[data-dup-row="2"] .dup-meta')?.textContent).toBe('초안 두고 이 응답 쓰기');
    $('[data-dup-row="2"]')!.click();
    expect(work().survey!.detected.students.map((s) => [s.studentId, s.row])).toEqual([['20102', 1], ['20101', 2]]);
  });

  it('학번 없이 이름만 있는 동명이인은 같은 학번 표시 없이 두 줄 모두 유지', async () => {
    const aoa = [
      ['응답일시', '이름', '배운 점'],
      ['2026-12-07 10:00:00', '김가나', '첫 번째 학생의 활동 내용'],
      ['2026-12-07 10:05:00', '김가나', '두 번째 학생의 활동 내용'],
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '설문');
    await takeFile(new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer], '과학.xlsx'), 'subj');
    expect($('.dup-panel')).toBeNull();
    expect(work().survey!.detected.students).toHaveLength(2);
    expect($('.drop-meta')?.textContent).toContain('응답 2명');
  });

  it('271b #3·#4: 저장된 설문과 맞지 않아도 문항 제목 「… 활동에서 …」를 목록에 넣고(접수43: 공통으로 켜진 채) 안내문도 현재 기본값과 맞음', async () => {
    const qs = [
      { no: 1, col: 2, title: '설명하는 글을 읽고 중심 내용을 골라 요약하기 활동에서 가장 기억에 남는 것은 무엇인가요?', short: false, choice: true, confidence: 'high' as const },
      { no: 2, col: 3, title: '설명하는 글을 읽고 중심 내용을 골라 요약하기 활동에서 배운 점과 느낀 점을 써 주세요.', short: false, choice: false, confidence: 'high' as const },
      { no: 3, col: 4, title: '논설문의 논증 방법을 찾고 근거가 타당한지 따지기 활동에서 배운 점을 써 주세요.', short: false, choice: false, confidence: 'high' as const },
      { no: 4, col: 5, title: '수업 활동에서 한 일은?', short: false, choice: false, confidence: 'high' as const },
    ];
    expect(extractActivityNamesFromQuestions(qs)).toEqual([
      '설명하는 글을 읽고 중심 내용을 골라 요약하기',
      '논설문의 논증 방법을 찾고 근거가 타당한지 따지기',
    ]);
    const aoa = [
      ['응답일시', '학번 이름', qs[0]!.title, qs[2]!.title],
      ['2026-12-07 10:00:00', '10101 가나다', '요약 기준', '근거와 주장을 구분함'],
      ['2026-12-07 10:01:00', '10102 라마바', '핵심 문장', '타당한 근거를 찾음'],
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '설문');
    await takeFile(new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer], '국어.xlsx'), 'subj');
    const acts = work().activities ?? [];
    expect(acts).toContain('설명하는 글을 읽고 중심 내용을 골라 요약하기');
    expect(acts).toContain('논설문의 논증 방법을 찾고 근거가 타당한지 따지기');
    expect(acts.filter((a) => a === '설명하는 글을 읽고 중심 내용을 골라 요약하기')).toHaveLength(1);
    // 접수43: 문항 제목에서 뽑은 활동도 기본 활동과 같이 모든 학생 공통으로 켜진 채 들어옴
    expect(work().commonActivities ?? []).toEqual(acts);
    const hint = document.getElementById('actCard')?.textContent ?? '';
    expect(hint).not.toContain('미리 체크해 두었습니다');
    expect(hint).toContain('남겨 둔 활동은 모든 학생에게 켜집니다');
  });

  it('271b3: 이름·앞절·지시어·번호·중간 활동 등 실패 제목 10개는 거르고, 국어·과학 12개 활동은 모두 뽑음', () => {
    const fakeSurvey = {
      students: [
        { row: 1, studentId: '10101', name: '김가나', answers: {} },
        { row: 2, studentId: '10102', name: '박다라', answers: {} },
      ],
    } as unknown as DetectedSurvey;
    const badTitles = [
      '김가나 활동에서 가장 기억에 남는 것은?',
      '김가나 실험 정리하기 활동에서 배운 점은?',
      '1) 박다라 실험 활동에서 배운 점은?',
      '핵심만 남김. 화장실 비누 활동에서 배운 점은?',
      '핵심만 남김. 화장실 비누 관찰하기 활동에서 배운 점은?',
      '이번 활동에서 배운 점은?',
      '수업 활동에서 배운 점은?',
      '다음 중 이 활동에서 기억에 남는 것은?',
      '우리 반 활동에서 기억에 남는 것은?',
      '친구 활동에서 기억에 남는 것은?',
      '아래 활동을 한 뒤 실험 활동에서 배운 점은?',
      '아래 활동을 한 뒤 실험하기 활동에서 배운 점은?',
      '다음 중 이 요약하기 활동에서 기억에 남는 것은?',
      '우리 반 정리하기 활동에서 배운 점은?',
      '물음표 앞? 실험 관찰하기 활동에서 배운 점은?',
    ];
    const badQs = badTitles.map((title, i) => ({ no: i + 1, col: i + 2, title, short: false, choice: false }));
    expect(extractActivityNamesFromQuestions(badQs, fakeSurvey)).toEqual([]);

    const realTitles = [
      // 국어 6개
      '설명하는 글을 읽고 중심 내용을 골라 요약하기 활동에서 가장 기억에 남는 것은 무엇인가요?',
      '논설문의 논증 방법을 찾고 근거가 타당한지 따지기 활동에서 배운 점은?',
      '학교에 바라는 점을 근거를 들어 건의하는 글 쓰기 활동에서 가장 기억에 남는 것은?',
      '친구의 의견을 듣고 내 글의 초고 고쳐 쓰기 활동에서 배운 점은?',
      '소설 속 인물의 갈등이 풀리는 과정 정리하기 활동에서 기억에 남는 것은?',
      '소설의 서술자를 바꾸어 한 장면 다시 쓰기 활동에서 배운 점은?',
      // 과학 6개(앞 번호·괄호 포함)
      '1) 양파 표피와 입안 상피세포를 현미경으로 관찰하기 활동에서 기억에 남는 것은?',
      '(2) 생물 카드를 기준을 세워 다섯 계로 분류하기 활동에서 배운 점은?',
      '[3] 「따뜻한 물과 찬물의 온도 변화를 그래프로 그리기」 활동에서 배운 점은?',
      '생활 속에서 비열과 열팽창이 쓰인 예 찾기 활동에서 기억에 남는 것은?',
      '구슬로 고체, 액체, 기체의 입자 모형 만들기 활동에서 배운 점은?',
      '물이 어는 동안의 온도 그래프에서 규칙 찾기 활동에서 기억에 남는 것은?',
    ];
    const realQs = realTitles.map((title, i) => ({ no: i + 1, col: i + 2, title, short: false, choice: false }));
    expect(extractActivityNamesFromQuestions(realQs, fakeSurvey)).toEqual([
      '설명하는 글을 읽고 중심 내용을 골라 요약하기',
      '논설문의 논증 방법을 찾고 근거가 타당한지 따지기',
      '학교에 바라는 점을 근거를 들어 건의하는 글 쓰기',
      '친구의 의견을 듣고 내 글의 초고 고쳐 쓰기',
      '소설 속 인물의 갈등이 풀리는 과정 정리하기',
      '소설의 서술자를 바꾸어 한 장면 다시 쓰기',
      '양파 표피와 입안 상피세포를 현미경으로 관찰하기',
      '생물 카드를 기준을 세워 다섯 계로 분류하기',
      '따뜻한 물과 찬물의 온도 변화를 그래프로 그리기',
      '생활 속에서 비열과 열팽창이 쓰인 예 찾기',
      '구슬로 고체, 액체, 기체의 입자 모형 만들기',
      '물이 어는 동안의 온도 그래프에서 규칙 찾기',
    ]);
  });
});


// 받은 실제 설문으로 화면 확인(파일이 없는 컴퓨터에서는 건너뜀). 이름은 출력하지 않음
import fs from 'node:fs';
import { SCI_NAME, loadBuffer, realFile, responseRows, skipNoFile } from '../realSurvey';
const SCI = realFile(SCI_NAME);
describe('실제 통합과학 설문', () => {
  if (!SCI) return void skipNoFile(SCI_NAME);
  // 컴퓨터마다 받은 파일의 응답 수가 다름(56명, 55명). 파일에서 센 줄 수를 기대값으로 씀
  const rows = responseRows(loadBuffer(SCI));
  it('파일의 응답 수 · 문항 13개, 문항 표 12줄 + 학번·이름', async () => {
    setMock(true);
    await clearAll();
    replaceState(emptyState());
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.getElementById('app')!);
    show('upload');
    const b = fs.readFileSync(SCI);
    await takeFile(new File([b], 'TalkFile_2026 2학기 통합과학 수업 돌아보기!.xlsx.xlsx'), 'subj');
    expect(document.querySelector('.drop-meta')?.textContent).toBe(`응답 ${rows}명 · 문항 13개 · 학번·이름 칸 찾음`);
    expect([...document.querySelectorAll('.qtable select[data-col]')].filter((x) => ['question', 'choice'].includes((x as HTMLSelectElement).value)).length).toBe(12);
    expect(work().survey!.title).toBe('통합과학');
    const names = work().survey!.detected.students.map((s) => s.name).filter(Boolean);
    const { aiInputs } = await import('../../src/app/screens/cup.logic');
    const sent = JSON.stringify(aiInputs(work()));
    expect(names.filter((n) => sent.includes(n)).length).toBe(0);
  });
});
