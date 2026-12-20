// 접수10: 동아리 특기사항 탭에서 과목 세특 문구(세특·세부능력·과목·수업)가 0건인지 전 화면·내보내기·드라이브·AI 지시문 고정 시험.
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
import { mountShell, show, setTab, setSettingsPane, stepsFor, type SettingsPane } from '../../src/app/router';
import { clearAll, emptyState, replaceState, update, student, state } from '../../src/app/store';
import { ai, setMock, setRealAi } from '../../src/app/ai';
import { setMockDelay } from '../../src/app/mockAi';
import { copyOf } from '../../src/app/copy';
import { lockNotes, lockReason, todoLine } from '../../src/app/steps.logic';
import { ACTIVITY_PRESETS, CLUB_ACTIVITY_PRESETS, takeFile } from '../../src/app/screens/upload';
import { meansPlanOf, reviewSummary, runDraft, setPolishRunner, type PolishRunner } from '../../src/app/workLogic';
import { pasteNote } from '../../src/app/screens/tone.logic';
import { exportXlsx } from '../../src/export/xlsx';
import { summarize } from '../../src/app/screens/export.logic';
import { humanRows, CLUB_HUMAN_HEAD } from '../../src/drive/sheets';
import { saveToDrive } from '../../src/app/driveFlow';
import { detectSurvey } from '../../src/survey/detect';
import {
  keywordsTask, virtualStudentsTask, sentencePairTask, sentencePairReviewTask,
  styleGuideTask, draftTask, reviewTask, columnRolesTask,
} from '../../src/ai/tasks';
import { polishTask } from '../../src/ai/tasks/polish';
import type { SheetTable } from '../../src/survey/types';

const FORBIDDEN_UI = /세특|세부능력|과목|수업/;
const FORBIDDEN_AI = /세특|세부능력|과목/;

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const flush = async (n = 20): Promise<void> => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};

function clubTable(): SheetTable {
  return {
    sheetName: '설문',
    sheetNames: ['설문'],
    headers: ['응답일시', '학번과 이름', '맡은 역할과 활동', '가장 공을 들인 장면', '활동을 통해 달라진 점'],
    rows: [
      [
        '2026-12-01',
        'A01 학생가',
        '행사 연출과 음향 조율을 맡아 큐시트를 직접 작성하고 리허설 전체 진행을 조율함',
        '무대 동선과 마이크 전환 시점을 미리 표로 정리해 팀원들과 여러 차례 맞춰 보며 오류를 줄임',
        '팀원들의 의견을 듣고 역할을 조율하며 끝까지 책임감 있게 행사를 완수하는 태도가 자람',
      ],
      [
        '2026-12-01',
        'A02 학생나',
        '카메라 촬영과 영상 편집을 맡아 행사 기록 영상을 기획하고 자막과 음향을 맞춰 완성함',
        '새 촬영 장비의 초점과 노출 설정을 익혀 처음 다루는 부원들에게 시범을 보이며 알려 줌',
        '예상치 못한 장비 오류가 생겨도 침착하게 원인을 찾아 해결하는 문제 해결력이 크게 자람',
      ],
    ],
  };
}

/** DOM 안의 보이는 텍스트 + aria-label/placeholder/title까지 모두 모음 */
function collectVisibleAndAttrs(el: Element | null): string {
  if (!el) return '';
  const parts: string[] = [el.textContent ?? ''];
  el.querySelectorAll('[aria-label],[placeholder],[title]').forEach((node) => {
    for (const attr of ['aria-label', 'placeholder', 'title']) {
      const v = node.getAttribute(attr);
      if (v) parts.push(v);
    }
  });
  return parts.join('\n');
}

function assertNoSubjectWords(label: string): void {
  expect($('.brand')?.textContent?.trim(), `[${label}] 상단 앱 이름`).toBe('동아리 작업실');
  expect(document.title, `[${label}] 문서 제목`).toBe('동아리 작업실');
  for (const selector of ['#stage', '#manage', '#screen']) {
    const text = collectVisibleAndAttrs($(selector));
    expect(text, `[${label}] ${selector}에 과목 세특 문구가 남음`).not.toMatch(FORBIDDEN_UI);
    expect(text, `[${label}] ${selector}에 단독 「역량」 문구가 남음`).not.toMatch(/(?<!활동\s)역량/);
  }
}

beforeEach(async () => {
  await clearAll();
  replaceState(emptyState());
  setMock(true);
  setMockDelay(0);
  document.body.innerHTML = '<div id="app"></div>';
  mountShell(document.getElementById('app')!);
  setTab('club');
});

describe('접수10: 동아리 특기사항 탭 전 화면 문구 검증(세특·세부능력·과목·수업 0건)', () => {
  it('빈 상태(start · upload · settings 6개 칸)에서 과목 세특 문구가 0건임', () => {
    show('start');
    assertNoSubjectWords('start(빈 상태)');

    show('upload');
    assertNoSubjectWords('upload(빈 상태)');

    const panes: SettingsPane[] = ['work', 'ai', 'priv', 'ban', 'google', 'wipe'];
    for (const p of panes) {
      setSettingsPane(p);
      show('settings');
      assertNoSubjectWords(`settings(${p})`);
    }
  });

  it('1~6단계 전체 흐름(설문 올리기 → 역량 월드컵 → 말투 → 표현 월드컵 → 작업 표 → 내보내기)에서 과목 세특 문구가 0건임', async () => {
    const table = clubTable();
    const detected = detectSurvey(table);
    update((w) => {
      w.survey = {
        fileName: '방송반_활동.xlsx',
        table,
        detected,
        useQuestions: detected.questions.map((q) => q.no),
        title: '방송반',
        common: false,
        firstSemester: '',
      };
      w.activities = ['발표', '보고서 제출'];
      w.commonActivities = ['발표'];
    });

    // 0. start (최근 작업에 동아리만 있음)
    show('start');
    assertNoSubjectWords('start(동아리 작업 있음)');

    // 1. upload (설문 올림, 활동 있음 & 활동 비움)
    show('upload');
    assertNoSubjectWords('upload(설문 올림)');
    expect($('#actCard')?.textContent).toContain('동아리 활동');
    update((w) => { w.activities = []; });
    show('upload');
    assertNoSubjectWords('upload(활동 비움)');
    update((w) => { w.activities = ['발표', '보고서 제출']; });

    // 2. cup (대결 중 & 완료)
    show('cup');
    await flush();
    assertNoSubjectWords('cup(대결 중)');
    expect($('.h2')?.textContent).toBe('활동 역량 월드컵');
    expect($('#todo')?.textContent).toContain('두 활동 역량 가운데 특기사항에 먼저 담고 싶은 쪽');
    expect($('.pick-foot')?.textContent).toContain('이 활동 역량 선택');
    // 결승까지 자동 선택해 완료 화면 확인
    let guard = 0;
    while ($('.pick') && guard++ < 40) {
      $('.pick')!.click();
    }
    assertNoSubjectWords('cup(순위 확정 전)');
    expect($('.card .label')?.textContent).toContain('특기사항에 쓰는 활동 역량 순서');
    $('[data-act="save"]')!.click();
    assertNoSubjectWords('cup 확정 직후 tone');

    // 3. tone (빈 상태 · 표 붙여넣기 안내 · 말투 분석 결과)
    show('tone');
    assertNoSubjectWords('tone(빈 상태)');
    expect($('.tone-paste-help')?.textContent).toContain('예전 특기사항');
    expect(pasteNote(3, 1, 1, 30, copyOf('club').pastRecord)).not.toMatch(FORBIDDEN_UI);
    const ta = $('textarea[data-i="0"]') as HTMLTextAreaElement;
    ta.value = '행사 연출을 맡아 대본과 동선을 정리하며 부원들과 원활히 소통함.';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    $('[data-act="analyze"]')!.click();
    await flush();
    assertNoSubjectWords('tone(말투 분석 완료)');
    expect($('.tone-result')?.textContent).toContain('예전 특기사항 1편 분석');

    // 4. expr (표현 고르기 중 & 완료)
    show('expr');
    await flush();
    assertNoSubjectWords('expr(선택 중)');
    guard = 0;
    while (!$('[data-act="decide"]') && guard++ < 40) {
      if ($('.ver')) {
        $('.ver')!.click();
        $('[data-act="choose"]')!.click();
      }
      await flush(5);
    }
    assertNoSubjectWords('expr(선택 완료)');
    $('[data-act="decide"]')!.click();
    await flush();

    // 5. work (초안 없음 · 초안 있음 · 다시 만들기 후 수정 이력)
    show('work');
    assertNoSubjectWords('work(초안 없음)');
    $('[data-act="draft"]')!.click();
    await flush();
    assertNoSubjectWords('work(초안 있음)');
    const inst = $('#inst') as HTMLInputElement;
    inst.value = '더 간결하게';
    inst.dispatchEvent(new Event('input', { bubbles: true }));
    $('[data-act="draft"]')!.click();
    await flush();
    assertNoSubjectWords('work(수정 이력 포함)');

    // 6. export
    show('export');
    assertNoSubjectWords('export');
    expect($('#todo')?.textContent).toContain('동아리 특기사항 초안을 엑셀로 내려받으세요');

    // settings (작업 있는 상태의 모든 칸)
    const panes: SettingsPane[] = ['work', 'ai', 'priv', 'ban', 'google', 'wipe'];
    for (const p of panes) {
      setSettingsPane(p);
      show('settings');
      assertNoSubjectWords(`settings-loaded(${p})`);
    }
  });
});

describe('접수10: 동아리 모드 저장·내보내기·드라이브·AI 지시문', () => {
  it('JSON 저장 파일 이름, 엑셀 머리글·파일 이름, 드라이브 제목·머리글에 과목 세특 문구가 없음', async () => {
    const table = clubTable();
    const detected = detectSurvey(table);
    update((w) => {
      w.survey = {
        fileName: '방송반_활동.xlsx',
        table,
        detected,
        useQuestions: detected.questions.map((q) => q.no),
        title: '방송반',
        common: false,
        firstSemester: '',
      };
      student(w, 0).draft = '행사 연출을 맡아 동선을 정리하고 팀원과 협력하여 진행함.';
      student(w, 0).status = '초안';
    });

    // JSON 파일 저장 이름
    show('export');
    let downloadedName = '';
    const origClick = HTMLAnchorElement.prototype.click;
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloadedName = this.download;
    });
    const origCreateUrl = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = () => 'blob:test';
    URL.revokeObjectURL = () => {};
    try {
      $('[data-act="save"]')!.click();
      expect(downloadedName).toBe('동아리_특기사항_작업.json');
      expect(downloadedName).not.toMatch(FORBIDDEN_UI);
    } finally {
      clickSpy.mockRestore();
      HTMLAnchorElement.prototype.click = origClick;
      URL.createObjectURL = origCreateUrl;
      URL.revokeObjectURL = origRevoke;
    }

    // 엑셀 내보내기
    const sum = summarize('club', state().works.club, new Date('2026-12-19'));
    const { fileName, data } = exportXlsx(sum.input);
    expect(fileName).toBe('방송반_동아리_20261219.xlsx');
    expect(fileName).not.toMatch(FORBIDDEN_UI);
    const wb = XLSX.read(data, { type: 'array' });
    expect(wb.SheetNames).toEqual(['동아리']);
    const aoa = XLSX.utils.sheet_to_json<string[]>(wb.Sheets['동아리']!, { header: 1 });
    expect(aoa[0]).toEqual(['학번', '이름', '동아리명', '최종 특기사항', '바이트']);
    expect(aoa[0]!.join(' ')).not.toMatch(FORBIDDEN_UI);

    // 드라이브 시트 머리글 & 스프레드시트 제목
    const rows = humanRows(state());
    expect(rows[0]).toEqual([...CLUB_HUMAN_HEAD]);
    expect(rows[0]!.join(' ')).not.toMatch(FORBIDDEN_UI);

    let createdTitle = '';
    const fakeFetch = async (url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === 'POST' && url.endsWith('/spreadsheets')) {
        createdTitle = JSON.parse(init.body ?? '{}').properties.title;
        return { ok: true, status: 200, json: async () => ({ spreadsheetId: 'sheet12345678901234567890' }), text: async () => '' };
      }
      return { ok: true, status: 200, json: async () => ({}), text: async () => '' };
    };
    const mem = new Map<string, string>();
    await saveToDrive({
      fetch: fakeFetch,
      requestToken: async () => ({ accessToken: 'tok', expiresAt: Date.now() + 60000 }),
      storage: {
        getItem: (k) => mem.get(k) ?? null,
        setItem: (k, v) => void mem.set(k, v),
        removeItem: (k) => void mem.delete(k),
      },
    });
    expect(createdTitle).toBe('방송반 동아리 특기사항 작업');
    expect(createdTitle).not.toMatch(FORBIDDEN_UI);
  });

  it('AI 작업 9종의 club 모드 지시문(system·user)에 세특·세부능력·과목이 없음', () => {
    const questions = [{ no: 1, title: '맡은 역할', text: '맡은 역할' }];
    const stu = { label: '학생 A', answers: [{ no: 1, text: '행사 연출을 맡아 진행함.' }] };
    const vStu = { label: '가상 학생 1', competencies: ['역할 수행'], answers: [{ questionNo: 1, text: '행사 연출을 맡아 진행함.', sourceStudents: ['학생 A', '학생 B'] }] };

    const built = [
      ['keywords', keywordsTask.build({ mode: 'club', subjectName: '방송반', questions, students: [stu] })],
      ['virtualStudents', virtualStudentsTask.build({ mode: 'club', subjectName: '방송반', questions, students: [stu], competencyOrder: ['역할 수행'] })],
      ['sentencePair', sentencePairTask.build({ mode: 'club', subjectName: '방송반', student: vStu, questions, competency: '역할 수행', chosenSentences: [], rejectedSentences: [] })],
      ['sentencePairReview', sentencePairReviewTask.build({ mode: 'club', competency: '역할 수행', studentAnswers: '문항 1: 행사 연출을 맡음.', options: ['표현 1.', '표현 2.'] })],
      ['styleGuide', styleGuideTask.build({ mode: 'club', subjectName: '방송반', chosenSentences: ['행사 연출을 맡아 진행함.'], pastWritings: [], requests: [] })],
      ['draft', draftTask.build({ mode: 'club', subjectName: '방송반', questions, student: stu, competencyOrder: ['역할 수행'], styleGuide: '', targetBytes: 750, maxBytes: 1500, classActivities: ['발표'] })],
      ['review', reviewTask.build({ mode: 'club', subjectName: '방송반', questions, student: stu, draft: '행사 연출을 맡아 발표함.', classActivities: ['발표'] })],
      ['polish', polishTask.build({ mode: 'club', subjectName: '방송반', questions, student: stu, draft: '행사 연출을 맡아 발표함.', maxBytes: 1500, targetBytes: 750, codeIssues: [], reviewIssues: [], classActivities: ['발표'] })],
      ['columnRoles', columnRolesTask.build({ allTitles: ['응답일시', '학번', '역할'], columns: [{ col: 1, title: '학번', current: 'id', filled: 10, distinct: 10, avgLen: 5, samples: ['10101'] }] })],
    ] as const;

    for (const [name, req] of built) {
      expect(req.system, `${name}.system에 과목 세특 문구가 남음`).not.toMatch(FORBIDDEN_AI);
      expect(req.user, `${name}.user에 과목 세특 문구가 남음`).not.toMatch(FORBIDDEN_AI);
    }
  });

  it('과목 세특 탭의 기존 문구는 한 글자도 바뀌지 않고 그대로 유지됨', async () => {
    const w = emptyState().works.subj;
    expect(copyOf('subj')).toMatchObject({
      appName: '세특 작업실',
      tabName: '과목 세특',
      recordShort: '세특',
      competency: '역량',
      cupTitle: '역량 월드컵',
      titleLabel: '과목명',
      defaultTitle: '과목',
      activityLabel: '수업 활동',
      activityGroupLabel: '참여한 수업 활동',
      pastRecord: '예전 세특',
      todoUploadLoaded: '사용할 문항을 선택하고 수업 활동을 입력해 주세요',
      todoCupPick: '두 역량 가운데 세특에 먼저 담고 싶은 쪽을 누르세요',
      todoTone: '예전 세특을 붙여 넣으면 같은 말투로 초안을 씁니다',
      todoExport: '세특 초안을 엑셀로 내려받으세요',
      cupOrderLabel: '세특에 쓰는 역량 순서',
      saveFileName: '세특_작업.json',
      driveTitleSuffix: '세특 작업',
    });
    expect(stepsFor('subj').map((s) => s.label)).toEqual([
      '설문 올리기', '역량 월드컵', '말투', '표현 월드컵', '작업 표', '내보내기',
    ]);
    expect(todoLine(w, 'cup', 'subj')).toBe('두 역량 가운데 세특에 먼저 담고 싶은 쪽을 누르세요');
    expect(todoLine(w, 'tone', 'subj')).toBe('예전 세특을 붙여 넣으면 같은 말투로 초안을 씁니다');
    expect(todoLine(w, 'export', 'subj')).toBe('세특 초안을 엑셀로 내려받으세요');

    const table = clubTable();
    const detected = detectSurvey(table);
    const loadedSubj = {
      ...w,
      survey: { fileName: '통합과학.xlsx', table, detected, useQuestions: detected.questions.map((q) => q.no), title: '통합과학', common: false, firstSemester: '' },
    };
    expect(lockReason(loadedSubj, 'expr', 'subj')).toBe('역량 월드컵에서 순서를 먼저 확정해 주세요');
    expect(lockNotes(loadedSubj, true, 'subj')).toEqual(['표현 월드컵은 역량 월드컵 순서를 확정하면 열립니다']);

    setTab('subj');
    update((cur) => {
      cur.survey = loadedSubj.survey;
    });
    show('cup');
    await flush();
    expect($('.brand')?.textContent?.trim()).toBe('세특 작업실');
    expect(document.title).toBe('세특 작업실');
    expect($('.h2')?.textContent).toBe('역량 월드컵');
    expect($('.lead')?.textContent).toBe('두 역량 가운데 세특에 먼저 담고 싶은 쪽을 누르세요.');
    expect($('.pick-foot')?.textContent).toContain('이 역량 선택');
  });
});

function makeXlsxFile(name: string, table: SheetTable): File {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([table.headers, ...table.rows]);
  XLSX.utils.book_append_sheet(wb, ws, '설문');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new File([buf], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

describe('접수12: 동아리 탭 상단 이름·활동 역량·동아리 기본 활동 목록', () => {
  it('동아리 탭에서는 상단 앱 이름·단계 막대·잠금 안내가 모두 동아리 용어로 바뀜', () => {
    expect($('.brand')?.textContent?.trim()).toBe('동아리 작업실');
    expect(document.title).toBe('동아리 작업실');
    expect(stepsFor('club').map((s) => s.label)).toEqual([
      '설문 올리기', '활동 역량 월드컵', '말투', '표현 월드컵', '작업 표', '내보내기',
    ]);

    const table = clubTable();
    const detected = detectSurvey(table);
    update((w) => {
      w.survey = {
        fileName: '방송반_활동.xlsx',
        table,
        detected,
        useQuestions: detected.questions.map((q) => q.no),
        title: '방송반',
        common: false,
        firstSemester: '',
      };
    });
    show('upload');
    expect($('#steps')?.textContent).toContain('활동 역량 월드컵');
    expect(lockReason(state().works.club, 'expr', 'club')).toBe('활동 역량 월드컵에서 순서를 먼저 확정해 주세요');
    expect(lockNotes(state().works.club, true, 'club')).toEqual(['표현 월드컵은 활동 역량 월드컵 순서를 확정하면 열립니다']);
    expect($('.nav-sub')?.textContent).toContain('활동 역량 후보를 찾습니다');

    // start 최근 작업 단계 이름도 활동 역량 월드컵으로 표시됨
    show('cup');
    show('start');
    expect($('.sc-recent .sc-tag')?.textContent).toContain('활동 역량 월드컵');
  });

  it('설문 업로드 시 동아리 탭은 동아리 기본 활동 목록, 과목 탭은 기존 과목 기본 활동 목록이 채워짐', async () => {
    await takeFile(makeXlsxFile('방송반.xlsx', clubTable()), 'club');
    expect(state().works.club.activities).toEqual([...CLUB_ACTIVITY_PRESETS]);
    expect(state().works.club.commonActivities).toEqual([]);
    for (const subjOnly of ['구술 수행평가', '교사에게 설명하기', '친구에게 설명하기', '문제 만들기', '보고서 제출', '동료평가', '인터뷰']) {
      expect(state().works.club.activities).not.toContain(subjOnly);
    }

    setTab('subj');
    await takeFile(makeXlsxFile('통합과학.xlsx', clubTable()), 'subj');
    expect(state().works.subj.activities).toEqual([...ACTIVITY_PRESETS]);
    expect(state().works.subj.activities).toEqual([
      '발표', '보고서 제출', '구술 수행평가', '인터뷰', '동료평가', '친구에게 설명하기', '교사에게 설명하기', '문제 만들기',
    ]);
    expect(state().works.subj.commonActivities).toEqual(['발표', '보고서 제출']);
  });

  it('동아리 탭에서는 수단 순위 규칙(meansPlan·meansProblems)이 적용되지 않고 과목 탭은 기존대로 동작함', async () => {
    const table = clubTable();
    const detected = detectSurvey(table);
    const subjActs = ['발표', '보고서 제출', '교사에게 설명하기', '친구에게 설명하기', '문제 만들기'];

    const setupWork = (t: 'club' | 'subj') => {
      setTab(t);
      update((w) => {
        w.survey = {
          fileName: t === 'club' ? '방송반.xlsx' : '통합과학.xlsx',
          table,
          detected,
          useQuestions: detected.questions.map((q) => q.no),
          title: t === 'club' ? '방송반' : '통합과학',
          common: false,
          firstSemester: '',
        };
        w.activities = [...subjActs];
        w.commonActivities = [];
        student(w, 0).activityChecks = [...subjActs];
      });
      return state().works[t];
    };

    const clubWork = setupWork('club');
    expect(meansPlanOf(clubWork, 0, 'club')).toBeUndefined();

    // 동아리 초안에서 「발표」·「보고서 제출」·「문제 만들기」가 체크·사용돼도 수단 순위 경고·막음이 뜨지 않음
    const clubDraft = '행사 연출을 맡아 큐시트를 직접 작성해 보고서로 제출하고 발표하였으며 부원들과 리허설을 조율함.';
    update((w) => {
      const st = student(w, 0);
      st.draft = clubDraft;
      st.reviewedDraft = clubDraft;
      st.review = [];
      st.status = '초안';
    });
    const clubRev = reviewSummary('club', clubWork, 0);
    expect(clubRev.items.some((i) => i.reason.includes('수단 순위'))).toBe(false);

    // 동아리에서 「발표」만 체크하고 본문에 안 써도 과목 1순위 경고가 아니라 일반 활동 미반영만 봄
    update((w) => {
      student(w, 0).activityChecks = ['발표'];
      const noActDraft = '행사 연출을 맡아 큐시트를 직접 작성하고 부원들과 리허설 동선을 조율함.';
      student(w, 0).draft = noActDraft;
      student(w, 0).reviewedDraft = noActDraft;
    });
    const clubRevNoAct = reviewSummary('club', clubWork, 0);
    expect(clubRevNoAct.items.some((i) => i.reason.includes('수단 순위'))).toBe(false);
    expect(clubRevNoAct.items.some((i) => i.reason.includes('1순위 수단'))).toBe(false);

    // runDraft('club') 호출 시 draft·polish 모두 meansPlan이 undefined로 넘어가 과목용 「3순위(문제 만들기)」 줄이 들어가지 않음
    update((w) => {
      student(w, 0).activityChecks = ['기획', '발표', '보고서 제출'];
      student(w, 0).draft = '';
      student(w, 0).reviewedDraft = '';
      student(w, 0).review = null;
    });
    const seenDraftPlans: unknown[] = [];
    const seenPolishPlans: unknown[] = [];
    const toStuResp = (s: { label: string; answers: Record<number, string> }) => ({
      label: s.label,
      answers: Object.entries(s.answers).map(([no, text]) => ({ no: Number(no), text })),
    });
    const baseAi = ai();
    setRealAi({
      ...baseAi,
      draft: async (args) => {
        seenDraftPlans.push(args.meansPlan);
        // built 지시문에 수단 계획/3순위 문구가 없는지 직접 검증
        const req = draftTask.build({
          mode: 'club',
          subjectName: '방송반',
          questions: args.questions.map((q) => ({ no: q.no, text: q.title })),
          student: toStuResp(args.student),
          competencyOrder: args.order,
          styleGuide: args.styleGuide,
          targetBytes: args.targetBytes,
          maxBytes: args.limitBytes,
          classActivities: args.classActivities,
          meansPlan: args.meansPlan,
        });
        expect(req.system).not.toContain('3순위(문제 만들기)');
        expect(req.user).not.toContain('수단 계획(순위 규칙)');
        expect(req.user).not.toContain('3순위(문제 만들기)');
        return {
          enough: true,
          draft: '행사 연출을 기획하고 큐시트를 작성해 발표하였으며 보고서 제출까지 마쳐 팀원들과 원활히 협업함.',
          comps: [],
          picked: [],
          sentences: [{ text: '행사 연출을 기획하고 큐시트를 작성해 발표하였으며 보고서 제출까지 마쳐 팀원들과 원활히 협업함.', questionNos: [1, 2], evidence: '행사 연출' }],
          calls: 1,
        };
      },
      review: async () => [],
    });
    setMock(false);
    const fakePolish: PolishRunner = async (args) => {
      seenPolishPlans.push(args.meansPlan);
      const req = polishTask.build({
        mode: 'club',
        subjectName: '방송반',
        questions: args.questions.map((q) => ({ no: q.no, text: q.title })),
        student: toStuResp(args.student),
        draft: args.draft,
        maxBytes: args.limitBytes,
        targetBytes: args.targetBytes,
        codeIssues: args.codeIssues,
        reviewIssues: args.reviewIssues,
        classActivities: args.classActivities,
        meansPlan: args.meansPlan,
      });
      expect(req.user).not.toContain('수단 계획(순위 규칙)');
      expect(req.user).not.toContain('3순위(문제 만들기)');
      return { polished: args.draft, changes: [], factSuspects: [], unresolved: [], calls: 1 };
    };
    setPolishRunner(fakePolish);
    try {
      await runDraft('club', clubWork, 0);
      expect(seenDraftPlans).toEqual([undefined]);
      for (const p of seenPolishPlans) expect(p).toBeUndefined();

      // 과목 탭에서는 기존과 동일하게 meansPlanOf·meansProblems가 동작함
      const subjWork = setupWork('subj');
      expect(meansPlanOf(subjWork, 0)).toMatchObject({ first: ['보고서 제출', '발표'] });
      expect(meansPlanOf(subjWork, 0, 'subj')).toMatchObject({ first: ['보고서 제출', '발표'] });
      update((w) => {
        const st = student(w, 0);
        st.draft = clubDraft;
        st.reviewedDraft = clubDraft;
        st.review = [];
        st.status = '초안';
      });
      const subjRev = reviewSummary('subj', subjWork, 0);
      expect(subjRev.items.some((i) => i.reason.includes('수단 순위: 1순위 수단 중복'))).toBe(true);

      const seenSubjPlans: unknown[] = [];
      setRealAi({
        ...baseAi,
        draft: async (args) => {
          seenSubjPlans.push(args.meansPlan);
          return { enough: true, draft: '실험 원리를 분석해 보고서 제출을 마치고 친구에게 설명함.', comps: [], picked: [], sentences: [], calls: 1 };
        },
        review: async () => [],
      });
      await runDraft('subj', subjWork, 0);
      expect(seenSubjPlans[0]).toMatchObject({ first: ['보고서 제출', '발표'] });
    } finally {
      setPolishRunner(null);
      setMock(true);
    }
  });
});
