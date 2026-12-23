import * as XLSX from 'xlsx';
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, beforeEach } from 'vitest';
import '../../src/app/screens/start';
import '../../src/app/screens/subject';
import '../../src/app/screens/questions';
import '../../src/app/screens/formMake';
import '../../src/app/screens/upload';
import '../../src/app/screens/cup';
import '../../src/app/screens/pairs';
import '../../src/app/screens/toneCheck';
import '../../src/app/screens/work';
import '../../src/app/screens/export';
import '../../src/app/screens/settings';
import { mountShell, show } from '../../src/app/router';
import { replaceState, emptyState, clearAll, update, work, student } from '../../src/app/store';
import { setMock, setRealAi } from '../../src/app/ai';
import { mockAi, setMockDelay } from '../../src/app/mockAi';
import { takeFile } from '../../src/app/screens/upload';
import { PAST_TEMPLATES } from '../../src/forms/templates';
import { detectSurvey, applyAiColumnRoles, buildColumnRoleQuery, type SheetTable, type DetectedSurvey } from '../../src/survey';
import { checkQuality } from '../../src/rules/qualityRules';
import { reviewSummary } from '../../src/app/workLogic';
import { reviewInfo } from '../../src/app/screens/work.logic';
import { stepState } from '../../src/app/steps.logic';
import { diffWords } from '../../src/app/toneFlow';

const flush = () => new Promise((r) => setTimeout(r, 0));
const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[];

function xlsxOf(name: string, aoa: string[][]): File {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '설문');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new File([buf], name);
}

describe('더미 시험 후속 수정 회귀 테스트', () => {
  beforeEach(async () => {
    setMock(true);
    setMockDelay(0);
    await clearAll();
    replaceState(emptyState());
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.getElementById('app')!);
  });

  it('1. 과목 이어 주기: 국어 설문 문항과 맞으면 파일명이 달라도 국어를 넣고, 선생님이 고친 제목은 유지함', async () => {
    // 이미 나눠 준 예전 국어 설문(고르기 문항이 있던 틀)
    const kor = PAST_TEMPLATES.find((t) => t.subject === '국어')!;
    const picked = kor.items.slice(0, 4);
    const headers = ['응답일시', '학번과 이름을 쓰세요', ...picked.flatMap((x) => [x.choice!.question, x.write.question])];
    const mkRow = (id: string, nm: string, extra: string) => [
      '2026-12-21',
      `${id} ${nm}`,
      ...picked.flatMap((x) => [x.choice!.options[0] ?? '예', `${extra} 근거를 찾아 정리하며 토론에 참여함`]),
    ];
    const aoa = [
      headers,
      mkRow('10101', '김가나', '소설의 인물을 분석하고'),
      mkRow('10102', '박다라', '비평문의 주장을 비교하고'),
      mkRow('10103', '이마바', '발표 자료의 출처를 확인하고'),
    ];

    show('upload');
    await takeFile(xlsxOf('resp_2026.xlsx', aoa), 'subj');
    expect($('.err')).toBeNull();
    expect(work().survey?.title).toBe('국어');
    // 우리 틀에서 온 고르기/쓰기 문항 구분도 그대로 이어지는지 확인
    const firstQ = work().survey!.detected.questions[0]!;
    const secondQ = work().survey!.detected.questions[1]!;
    expect(firstQ.choice).toBe(true);
    expect(secondQ.choice).toBeFalsy();

    const titleInput = $('[data-act="title"]') as HTMLInputElement;
    titleInput.value = '화법과 작문';
    titleInput.dispatchEvent(new Event('input', { bubbles: true }));
    expect(work().survey?.title).toBe('화법과 작문');

    await takeFile(xlsxOf('resp_2026_2.xlsx', aoa), 'subj');
    expect(work().survey?.title).toBe('화법과 작문');
  });

  it('2. 객관식 알아보기 & AI 판단 이유: 소규모 반복 선택형과 우리 틀 선택형을 객관식으로 잡고 AI 이유를 표시함', async () => {
    const tbl: SheetTable = {
      sheetName: '설문',
      sheetNames: ['설문'],
      headers: [
        '응답일시',
        '누구',
        '11. 어떤 갈래의 글을 읽었나요?',
        '13. 어떤 방식으로 표현했나요?',
        '14. 활동에서 새롭게 알게 된 점을 쓰세요.',
      ],
      rows: [
        ['1', '김가나', '인물의 말과 행동에 밑줄을 그음', '직접 영상이나 카드뉴스를 만듦', '첫 번째 학생의 느낀 점은 매우 구체적이다'],
        ['2', '박다라', '인물의 말과 행동에 밑줄을 그음', '직접 영상이나 카드뉴스를 만듦', '두 번째 학생은 발표 자료를 스스로 조사해 정리함'],
        ['3', '이마바', '인물의 말과 행동에 밑줄을 그음', '직접 영상이나 카드뉴스를 만듦', '세 번째 학생은 질문지를 직접 만들어 토의함'],
        ['4', '정사아', '글의 핵심 문장을 따로 표시함', '발표 대본을 작성함', '네 번째 학생은 친구 의견을 듣고 관점을 넓힘'],
        ['5', '최자차', '서술 방식의 차이를 비교함', '포스터를 제작함', '다섯 번째 학생은 근거 문장을 비교하며 읽음'],
        ['6', '한카타', '비유와 상징의 뜻을 풀어 적음', '토론 개요서를 작성함', '여섯 번째 학생은 글의 구조를 도표로 정리함'],
      ],
    };
    const detected = detectSurvey(tbl);
    expect(detected.questions.find((q) => q.no === 11)?.choice).toBe(true);
    expect(detected.questions.find((q) => q.no === 13)?.choice).toBe(true);
    expect(detected.questions.find((q) => q.no === 14)?.choice).toBeFalsy();

    setMock(false);
    setRealAi({
      ...mockAi,
      columnRoles: async ({ table, detected: d }: { table: SheetTable; detected: DetectedSurvey }) =>
        applyAiColumnRoles(
          table,
          d,
          { columns: [{ col: 1, role: 'name', confidence: 'high', reason: '학생 이름으로 판단함' }] },
          buildColumnRoleQuery(table, d),
        ),
    } as never);
    try {
      show('upload');
      await takeFile(xlsxOf('kor.xlsx', [tbl.headers, ...tbl.rows]), 'subj');
    } finally {
      setRealAi(null);
      setMock(true);
    }
    const aiBadge = $$('.chip.line').find((el) => el.textContent === 'AI 판단');
    expect(aiBadge).toBeTruthy();
    expect(aiBadge!.closest('tr')?.textContent).toContain('학생 이름으로 판단함');
  });

  it('3. 확인할 곳 숫자 일치 & 검수 전 통과 방지', () => {
    const tbl: SheetTable = {
      sheetName: 's',
      sheetNames: ['s'],
      headers: ['응답일시', '학번과 이름', '가장 기억에 남는 토의 활동과 배운 점은?'],
      rows: [
        ['1', '10101 가나다', '모둠 토의에서 근거를 들어 주장하고 친구의 질문에 답하며 생각을 정리함. 이 과정에서 자료 해석 능력이 자람.'],
        ['2', '10102 라마바', '독서 토의에서 글의 주장을 비교하고 반론 근거를 정리함. 상대 의견을 경청하며 타당한 근거를 세우는 태도를 보임.'],
      ],
    };
    const detected = detectSurvey(tbl);
    update((w) => {
      w.survey = { fileName: 'kor.csv', table: tbl, detected, useQuestions: detected.questions.map((q) => q.no), title: '국어', common: false, firstSemester: '' };
      Object.assign(student(w, 0), {
        draft: '모둠 토의에서 근거를 들어 주장함.',
        status: '초안',
        review: null,
        reviewedDraft: undefined,
      });
      Object.assign(student(w, 1), {
        draft: '독서 토의에서 자료를 정리했다',
        status: '초안',
        review: [{ stage: 3, quote: '정리했다', message: '응답에 없는 표현' }],
        reviewedDraft: '독서 토의에서 자료를 정리했다',
      });
    });

    show('work');
    const info = reviewInfo('subj', work());
    expect(info[0]!.reviewDone).toBe(false);
    expect(info[1]!.reviewDone).toBe(true);

    const rows = $$('#rows [data-row]');
    expect(rows[0]!.textContent).not.toContain('통과');
    expect(rows[0]!.textContent).toContain('검수 전');

    rows[1]!.click();
    const listChip = $$('#rows [data-row]')[1]!.textContent ?? '';
    const detailChecks = $('#checks')?.textContent ?? '';
    expect(listChip).toContain(`확인할 곳 ${info[1]!.todo}`);
    expect(detailChecks).toContain(`확인할 곳 ${info[1]!.todo}곳`);
  });

  it('4. 헛경고 제거: 질문·응답에 있는 활동(토의)은 제외하고, 짧은 응답 학생은 분량 경고 대신 차분한 안내를 띄움', () => {
    const issues = checkQuality('모둠 토의에서 자료를 분석하고 발표함.', {
      samples: [],
      activities: ['발표'],
      questionTexts: ['가장 기억에 남는 토의 활동은?'],
      studentAnswers: ['토의 과정에서 의견을 조율함.'],
    });
    expect(issues.some((x) => x.id === 'activity-outside-list')).toBe(false);

    const tbl: SheetTable = {
      sheetName: 's',
      sheetNames: ['s'],
      headers: ['응답일시', '학번과 이름', '가장 인상 깊었던 수업 활동은?'],
      rows: [['1', '10101 가나다', '토론에 참여함']],
    };
    const detected = detectSurvey(tbl);
    update((w) => {
      w.survey = { fileName: 'kor.csv', table: tbl, detected, useQuestions: detected.questions.map((q) => q.no), title: '국어', common: false, firstSemester: '' };
      Object.assign(student(w, 0), {
        draft: '수업 중 토론에 성실히 참여함.',
        status: '초안',
        review: [],
        reviewedDraft: '수업 중 토론에 성실히 참여함.',
      });
    });

    const sum = reviewSummary('subj', work(), 0, false);
    // 접수52: 분량은 품질 기준이 아니므로 확인할 곳이 아니라 안내로만 보이고, 짧은 응답 안내를 함께 띄움
    expect(sum.notes.some((x) => x.reason.includes('분량: 분량 부족'))).toBe(true);
    expect(sum.items.some((x) => x.reason.includes('분량'))).toBe(false);
    expect(sum.shortNote).toBe('답이 짧아 글도 짧습니다');

    show('work');
    expect($('#shortNote')?.textContent).toContain('답이 짧아 글도 짧습니다');
  });

  it('5. 역량 순서 화면: 처음 열었을 때 완료가 아니라 순서를 정하라는 안내와 todo 상태를 유지함', async () => {
    const tbl: SheetTable = {
      sheetName: 's',
      sheetNames: ['s'],
      headers: ['응답일시', '학번과 이름', '수업에서 배우고 느낀 점은?'],
      rows: [['1', '10101 가나다', '모둠 토의에서 근거를 찾아 주장을 펼치며 적극적으로 참여함']],
    };
    const detected = detectSurvey(tbl);
    update((w) => {
      w.survey = { fileName: 'kor.csv', table: tbl, detected, useQuestions: detected.questions.map((q) => q.no), title: '국어', common: false, firstSemester: '' };
    });

    show('cup');
    await flush();
    await flush();

    expect(work().cup?.order).toBeNull();
    expect(stepState(work(), 'cup')).toBe('todo');
    expect($('.step.cur')?.classList.contains('done')).toBe(false);
    expect($('#todo')?.textContent).not.toContain('확정한 역량 순서를 확인하세요');
    $('[data-nav="next"]')?.click();
    expect(work().cup?.order).not.toBeNull();
    expect(stepState(work(), 'cup')).toBe('done');
  });

  it('6·7. 설문 만들기 중앙 정렬과 단계 막대 현재 칸 명암비 규칙 유지', () => {
    show('subject');
    $('[data-pick="국어"]')?.click();
    update((_w, s) => {
      s.forms![0]!.made = { formId: 'f1', editUrl: 'https://example.invalid/e', shareUrl: 'https://example.invalid/s', at: '2026-12-21' };
    });
    show('formMake');
    expect($('.fm')?.parentElement?.classList.contains('body')).toBe(true);

    const formMakeCss = readFileSync(resolve('src/app/screens/formMake.css'), 'utf8');
    expect(formMakeCss).toMatch(/\.fm\s*\{[\s\S]*margin:\s*0 auto/);

    const studioCss = readFileSync(resolve('src/app/styles.studio.css'), 'utf8');
    expect(studioCss).toContain('.app .stage .step:not(:disabled):not(.cur):hover');
    expect(studioCss).toContain('.app .stage .step.cur:hover');
    expect(studioCss).toContain('.app .stage .step.cur:focus-visible');
  });

  it('8. 쉬운 한국어 성실도 라벨, 내보내기 제외 안내·완료 알림, 문장 고르기 단추 설명 및 지어낸 보기 안내', () => {
    const tbl: SheetTable = {
      sheetName: 's',
      sheetNames: ['s'],
      headers: ['응답일시', '학번과 이름', '1. 느낀 점'],
      rows: [
        ['1', '10101 가나다', '없음'],
        ['2', '10102 라마바', '모둠 발표에서 근거 자료를 비교하고 친구 의견을 경청하며 핵심 개념을 체계적으로 설명함'],
      ],
    };
    const detected = detectSurvey(tbl);
    update((w) => {
      w.survey = { fileName: 'kor.csv', table: tbl, detected, useQuestions: detected.questions.map((q) => q.no), title: '국어', common: false, firstSemester: '' };
      student(w, 0).status = '근거 부족';
      Object.assign(student(w, 1), {
        draft: '모둠 발표에서 근거 자료를 비교하며 핵심 개념을 설명함.',
        status: '초안',
        review: [],
        reviewedDraft: '모둠 발표에서 근거 자료를 비교하며 핵심 개념을 설명함.',
      });
    });

    show('work');
    expect($('#detail')?.textContent).toContain('「없음·모름」 답');
    expect($('#detail')?.textContent).not.toContain('없음류');
    expect($('#thinGuide')?.textContent).toContain('「없음·모름」 답 때문에 초안을 쓰지 않았습니다.');
    expect($('#thinGuide')?.textContent).not.toContain('이 학생은 답이 짧아');
    expect($('#thinGuide')?.textContent).toContain('답을 더 받거나 선생님이 직접 써 주세요');

    // 저장된 막힌 이유(draftWarnings)가 있으면 고정 문구 대신 실제 이유를 보임
    update((w) => {
      student(w, 0).draftWarnings = ['장면으로 삼을 내용이 없어 쓰지 않음'];
    });
    show('work');
    expect($('#thinGuide')?.textContent).toContain('장면으로 삼을 내용이 없어 쓰지 않음.');
    expect($('#thinGuide')?.textContent).toContain('답을 더 받거나 선생님이 직접 써 주세요');

    // 이유도 표시도 없는 예전 저장본은 짧은 답이라고 단정하지 않고 기록 없음으로 알림
    update((w) => {
      delete student(w, 0).draftWarnings;
      w.survey!.table.rows[0]![2] = '실험에서 길이를 바꾸고 높이를 같게 두어 떨어지는 시간을 세 번씩 비교함';
      w.survey!.detected.students[0]!.answers[w.survey!.detected.questions[0]!.no] = '실험에서 길이를 바꾸고 높이를 같게 두어 떨어지는 시간을 세 번씩 비교함';
    });
    show('work');
    expect($('#thinGuide')?.textContent).toContain('자세한 이유가 기록되어 있지 않습니다.');
    expect($('#thinGuide')?.textContent).not.toContain('이 학생은 답이 짧아');

    // 12번·13번: 500자가 넘는 초안에는 「응답이 적어 글이 짧습니다」를 띄우지 않고, 검수·겹치는 문장 설명을 보임
    const longDraft = `${'가나다라 '.repeat(102)}정리함.`;
    expect([...longDraft].length).toBeGreaterThan(500);
    update((w) => {
      Object.assign(student(w, 1), { draft: longDraft, reviewedDraft: longDraft, review: [] });
      w.selected = 1;
    });
    expect(reviewSummary('subj', work(), 1, false).shortNote).toBeUndefined();
    show('work');
    // 짧은 답 안내는 없고(분량 안내만 남을 수 있음)
    expect($('#shortNote')?.textContent ?? '').not.toContain('답이 짧아');
    expect($('#reviewGuide')?.textContent).toContain('학생 답과 기재요령');
    expect($('#checks')?.textContent).toContain('여러 학생의 초안에 같은 문장이 되풀이되는지 확인합니다');

    show('export');
    expect($('#view')?.textContent ?? document.body.textContent).toContain('답이 모자람 1명은 빠집니다');
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = () => 'blob:mock';
    URL.revokeObjectURL = () => {};
    try {
      $('[data-act="xlsx"]')?.click();
      expect($('#exportMsg')?.textContent).toContain('내려받았습니다');
      expect($('#exportMsg')?.textContent).toContain('답이 모자람 1명은 빠졌습니다');
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });

  it('9. 문장 고르기: 어순만 바뀐 쌍은 앞으로 온 덩어리 하나만 묶어 표시하고 지어낸 보기 안내를 보임', () => {
    const [a, b] = diffWords(
      '실험에서 변인을 통제하고 결론을 도출함.',
      '결론을 도출하고 실험에서 변인을 통제함.',
    );
    expect(a.filter((p) => p.diff).map((p) => p.text)).toEqual(['결론을', '도출함.']);
    expect(b.filter((p) => p.diff).map((p) => p.text)).toEqual(['결론을', '도출하고']);

    const [pa, pb] = diffWords('자료를 정리하고, 발표함.', '자료를 정리하고. 발표함.');
    expect(pa.filter((p) => p.diff).map((p) => p.text)).toEqual(['정리하고,']);
    expect(pb.filter((p) => p.diff).map((p) => p.text)).toEqual(['정리하고.']);

    const tbl: SheetTable = {
      sheetName: 's',
      sheetNames: ['s'],
      headers: ['응답일시', '학번과 이름', '1. 활동'],
      rows: [['1', '10101 가나다', '실험에서 변인을 통제하고 결론을 도출하며 탐구 보고서를 작성함']],
    };
    const detected = detectSurvey(tbl);
    update((w) => {
      w.survey = { fileName: 'kor.csv', table: tbl, detected, useQuestions: detected.questions.map((q) => q.no), title: '국어', common: false, firstSemester: '' };
      w.cup = { candidates: [{ name: '탐구 역량', core: '과학적 탐구 능력', example: '' }], play: null, order: [0], used: 1 };
      w.pairs = {
        pairs: [
          {
            no: 1,
            axis: '어순',
            a: '실험에서 변인을 통제하고 결론을 도출함.',
            b: '결론을 도출하고 실험에서 변인을 통제함.',
          },
        ],
        seed: 1,
        picks: [],
        decision: null,
        decidedKey: '',
        preview: '',
        requests: [],
        confirmed: false,
      };
    });
    show('pairs');
    expect($('#pairsSampleNote')?.textContent).toContain('샘플 문장');
    expect($('#pairsSampleNote')?.textContent).toContain('우리 반 학생의 실제 기록이 아닙니다');
    expect($('[data-act="diff"]')?.getAttribute('title')).toBeTruthy();
    expect($('[data-act="fresh"]')?.getAttribute('title')).toBeTruthy();
    expect($$('.pr-diff').map((el) => el.textContent)).toEqual(['결론을 도출함.', '결론을 도출하고']);
  });
});
