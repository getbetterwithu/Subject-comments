import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as XLSX from 'xlsx';
import '../../src/app/screens/start';
import '../../src/app/screens/upload';
import '../../src/app/screens/cup';
import '../../src/app/screens/tone';
import '../../src/app/screens/expr';
import '../../src/app/screens/work';
import '../../src/app/screens/export';
import '../../src/app/screens/settings';
import { mountShell, show, setTab } from '../../src/app/router';
import { createJob } from '../../src/app/jobs';
import { state, replaceState, emptyState, clearAll, update, work, student } from '../../src/app/store';
import { detectSurvey } from '../../src/survey';
import { mountManage } from '../../src/app/screens/manage';
import { resumeStep } from '../../src/app/screens/archive';
import { summarize } from '../../src/app/screens/export.logic';
import { KEPT_DRAFT_NOTE } from '../../src/app/workLogic';
import type { SurveySlice } from '../../src/types';

const LONG = '산화 환원 반응을 배우고 철이 녹스는 과정을 집에서 직접 관찰해 보았고 그 원리를 설명할 수 있게 되었다';

function survey(title: string): SurveySlice {
  const table = {
    sheetName: 's', sheetNames: ['s'],
    headers: ['응답일시', '학번 이름', '배운 점', '느낀 점', '더 알고 싶은 점'],
    rows: [
      ['2026-12-07 10:00:00', '20101 김가나', LONG, LONG + '1', LONG + '2'],
      ['2026-12-07 10:01:00', '20102 박다라', LONG + '3', LONG + '4', LONG + '5'],
      ['2026-12-07 10:02:00', '20103', LONG + '6', LONG + '7', LONG + '8'], // 이름 빈 학생
      ['2026-12-07 10:03:00', '20104 이마바', '없음', '모름', '-'], // 충실도 부족
      ['2026-12-07 10:04:00', '20105 최사아', LONG + '9', LONG + 'a', LONG + 'b'], // 초안 없음
      ['2026-12-07 10:05:00', '20106 정자차', LONG + 'c', LONG + 'd', LONG + 'e'], // AI 근거 부족
    ],
  };
  const detected = detectSurvey(table);
  return { fileName: 'a.xlsx', table, detected, useQuestions: detected.questions.map((q) => q.no), title, common: false, firstSemester: '' };
}

function fill(): void {
  update((w) => {
    w.survey = survey('통합과학');
    student(w, 0).draft = '실험 결과를 정리함.';
    student(w, 0).status = '초안';
    student(w, 1).draft = '가'.repeat(550) + '함.'; // 1,654바이트: 한도(1,500 +10% = 1,650) 초과
    student(w, 1).status = '초안';
    student(w, 2).draft = '교내 대회에 참가함.'; // 금지어
    student(w, 2).status = '초안';
    student(w, 5).status = '근거 부족';
  });
}

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[];

describe('내보내기', () => {
  beforeEach(async () => {
    await clearAll();
    replaceState(emptyState());
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.getElementById('app')!);
    fill();
  });

  it('숫자 요약: 받을 3, 근거 부족 2(AI 1 + 충실도 1), 초안 없음 1, 이름 빈 1, 바이트 초과 1', () => {
    const s = summarize('subj', work(), new Date(2026, 11, 16));
    expect({ exported: s.exported, notEnough: s.notEnough, noDraft: s.noDraft, noName: s.noName, over: s.over }).toEqual({
      exported: 3, notEnough: 2, noDraft: 1, noName: 1, over: 1,
    });
    expect(s.flagged.map((f) => [f.studentId, f.over, f.issues])).toEqual([['20102', true, 0], ['20103', false, 1]]);
    expect(s.input.subject!.map((r) => r.studentId)).toEqual(['20101', '20102', '20103']);
  });

  it('화면: 라벨+숫자, 검토할 학생과 작업 파일 저장', () => {
    show('export');
    const labels = $$('.label').map((e) => e.textContent);
    expect(labels).toEqual(expect.arrayContaining(['내보낼 학생', '답이 모자람', '초안 없음', '이름 미입력', '분량 초과']));
    expect($$('.rowline').length).toBe(2);
    expect($('[data-act=save]')?.textContent).toBe('파일로 저장');
    expect(document.body.textContent).not.toContain('초안 작성 완료');
  });

  it('273a2: 답이 모자라 빠지는 학생을 작업 표와 같은 표시로 보이고, 누르면 작업 표에서 그 학생을 엶', () => {
    const s = summarize('subj', work());
    expect(s.thin.map((t) => t.row)).toEqual([3, 5]);
    expect(s.notEnough).toBe(s.thin.length);
    show('export');
    const btns = $$('#thinList [data-thin-row]');
    expect(btns.map((b) => b.textContent)).toEqual(['이마바', '정자차']);
    expect($('#thinList')?.textContent).toContain('답이 모자람');
    // 검토할 학생 목록의 단추 수는 그대로
    expect($$('[data-go-row]').length).toBe(2);
    btns[1]!.click();
    expect(state().screen).toBe('work');
    expect(work().selected).toBe(5);
  });

  it('273a2: 모두 초안이 있으면 빠지는 학생 줄이 없음', () => {
    update((w) => {
      for (const s of w.survey!.detected.students) student(w, s.row).draft = '결과를 정리함.';
    });
    show('export');
    expect($('#thinList')).toBeNull();
  });

  it('273a2: 다시 만들기가 「답이 모자람」이라 앞 초안을 둔 학생은 작업 표 초안 위에 그 사실을 한 줄로 알림', () => {
    update((w) => { w.selected = 0; });
    show('work');
    expect($('#keptDraft')).toBeNull();
    update((w) => { student(w, 0).status = '근거 부족'; });
    show('work');
    expect($('#keptDraft')?.textContent).toBe(KEPT_DRAFT_NOTE);
    expect(($('#dr') as HTMLTextAreaElement | null)?.value).toBe('실험 결과를 정리함.');
  });

  it('「작업 표」 단추 → 그 학생을 고른 작업 표', () => {
    show('export');
    $$('[data-go-row]')[1]!.click();
    expect(state().screen).toBe('work');
    expect(work().selected).toBe(2);
  });

  it('모든 학생의 초안이 있으면 완료 표시', () => {
    update((w) => {
      for (const s of w.survey!.detected.students) student(w, s.row).draft = '결과를 정리함.';
    });
    show('export');
    expect($('#screen .sc-tag')?.textContent).toBe('초안 작성 완료');
  });

  it('마지막 단계는 작업별로 분리하고 교체 시 작업 표로 돌아감', async () => {
    const j = await createJob({ subject: '통합과학' });
    fill();
    const host = document.createElement('div');
    show('export');
    mountManage(host);
    show('start');
    expect(resumeStep('subj')).toBe('export');
    expect(resumeStep('club')).toBe('upload');
    $(`[data-job-open="${j.id}"]`)!.click();
    await vi.waitFor(() => expect(state().screen).toBe('export'));
    show('start');
    replaceState({ ...state(), works: { ...state().works, subj: { ...work() } } });
    expect(resumeStep('subj')).toBe('work');
  });

  it('위 막대에 가림 상태, 설정 「이 작업」에 작업 범위를 표시하고 직전 초안을 복원함', () => {
    const host = document.createElement('div');
    document.body.append(host);
    update((w) => { w.selected = 0; w.mask = false; student(w, 0).prevDraft = '앞선 초안'; });
    mountManage(host);
    mountManage(host);
    // 누르는 단추가 아닌 상태 글자
    expect(host.querySelectorAll('button')).toHaveLength(0);
    expect(host.querySelector('[role="status"]')).not.toBeNull();
    expect(host.querySelector('dialog')).toBeNull();
    expect(host.textContent).toContain('개인정보 가리지 않음');
    expect(host.textContent).not.toContain('작업 관리');
    // 위 막대의 같은 단추(앱 틀 안에 있어야 화면 이동이 걸림)
    ($('#setBtn') as HTMLElement).click();
    expect(state().screen).toBe('settings');
    const pane = $('#screen [data-p="work"]')!;
    expect(pane.textContent).toContain('세부능력 및 특기사항 6명');
    expect(pane.querySelector('[data-act=clearWork]')).toBeNull();
    expect(pane.querySelector('[data-act=clearKeys]')).toBeNull();
    pane.querySelector<HTMLButtonElement>('[data-act=restore]')!.click();
    expect(work().students['0']?.draft).toBe('앞선 초안');
    expect($('#screen [data-p="work"] .sc-message')?.textContent).toBe('직전 초안으로 되돌렸습니다.');
  });

  it('엑셀 내려받기: 과목 탭 열과 파일 이름', async () => {
    const blobs: Blob[] = [];
    URL.createObjectURL = vi.fn((b: Blob) => (blobs.push(b), 'blob:x')) as typeof URL.createObjectURL;
    URL.revokeObjectURL = vi.fn();
    let name = '';
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      name = this.download;
    });
    show('export');
    $('[data-act=xlsx]')!.click();
    expect(name).toMatch(/^통합과학_세특_\d{8}\.xlsx$/);
    const wb = XLSX.read(new Uint8Array(await blobs[0]!.arrayBuffer()), { type: 'array' });
    expect(wb.SheetNames).toEqual(['통합과학']);
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['통합과학']!, { header: 1 });
    expect(aoa[0]).toEqual(['학번', '이름', '최종 세특', '바이트']);
    expect(aoa.length).toBe(4);
    click.mockRestore();
  });

  it('동아리 탭: 동아리명 열', () => {
    update((_w,s)=>{s.tab='club';s.works.club=emptyState().works.club});
    update((w) => {
      w.survey = survey('방송반');
      student(w, 0).draft = '촬영을 맡음.';
      student(w, 0).status = '초안';
    });
    const s = summarize('club', work());
    expect(s.input.club).toEqual([{ studentId: '20101', name: '김가나', text: '촬영을 맡음.', clubName: '방송반' }]);
    expect(s.input.subject).toBeUndefined();
  });

  it('다시 만들기에서 근거 부족이 나와 앞 초안이 남은 학생도 받음', () => {
    update(() => {
      student(work(), 5).draft = '관찰 결과를 정리함.';
      student(work(), 5).status = '근거 부족';
    });
    const s = summarize('subj', work());
    expect(s.input.subject!.map((r) => r.studentId)).toContain('20106');
    expect(s.notEnough).toBe(1);
  });

  it('받을 학생이 없으면 엑셀 단추 꺼짐', () => {
    update((w) => {
      w.cup = { candidates: [{ name: '가', core: '', example: '' }], play: null, order: [0] };
      for (const k of Object.keys(w.students)) w.students[k]!.draft = '';
    });
    show('export');
    expect(($('[data-act=xlsx]') as HTMLButtonElement).disabled).toBe(true);
  });
});
