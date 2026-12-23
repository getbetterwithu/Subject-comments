import 'fake-indexeddb/auto';
import * as XLSX from 'xlsx';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../src/app/screens/upload';
import '../../src/app/screens/work';
import '../../src/app/screens/export';
import { mountShell, show } from '../../src/app/router';
import { clearAll, emptyState, replaceState, student, update, work } from '../../src/app/store';
import { setMock, setRealAi, type AiTasks } from '../../src/app/ai';
import { mockAi, setMockDelay } from '../../src/app/mockAi';
import { AI_LATE_SEC, aiClockStop } from '../../src/app/ui';
import { detectSurvey, type SheetTable } from '../../src/survey';
import { exportSheetName, exportXlsx } from '../../src/export/xlsx';
import { runDraft, setPolishRunner } from '../../src/app/workLogic';
import { FILTERS } from '../../src/app/screens/work.logic';

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[];

function seedWork() {
  const tbl: SheetTable = {
    sheetName: '설문',
    sheetNames: ['설문'],
    headers: ['응답일시', '학번과 이름', '가장 기억에 남는 활동과 배운 점은?'],
    rows: [
      ['1', '10101 가온솔', '모둠 발표에서 자료를 비교해 핵심 원리를 설명하고 친구들의 질문에 답함.'],
      ['2', '10102 나루빛', '토론 활동에서 근거를 들어 주장을 정리하고 반대 의견을 경청하며 생각을 다듬음.'],
      ['3', '10103 다온별', '실험 결과를 표와 그래프로 정리해 변화 양상을 설명하고 보고서로 제출함.'],
      ['4', '10104 바람찬', '없음'],
    ],
  };
  const detected = detectSurvey(tbl);
  update((w) => {
    w.survey = {
      fileName: 'kor.csv',
      table: tbl,
      detected,
      useQuestions: detected.questions.map((q) => q.no),
      title: '국어',
      common: false,
      firstSemester: '',
    };
    w.activities = ['발표', '보고서 제출'];
    w.commonActivities = ['발표', '보고서 제출'];
  });
}

describe('화면 확인에서 남은 작은 것들', () => {
  beforeEach(async () => {
    aiClockStop();
    setMock(true);
    setMockDelay(0);
    setPolishRunner(null);
    setRealAi(null);
    await clearAll();
    replaceState(emptyState());
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.getElementById('app')!);
    seedWork();
  });

  afterEach(async () => {
    aiClockStop();
    if (vi.isFakeTimers()) {
      await vi.runOnlyPendingTimersAsync();
      vi.useRealTimers();
    }
    setPolishRunner(null);
    setRealAi(null);
    setMock(true);
  });

  it('1. 되돌리기: 자동 수정 뒤 선생님이 손으로 고친 뒤 누르면 2차 자동 수정본으로, 한 번 더 누르면 1차 처음 초안으로 감', async () => {
    const w = work();
    update((wk) => {
      const st = student(wk, 0);
      st.draft = '자동 수정된 2차 초안임.';
      st.prevDraft = '처음 만든 1차 초안임.';
      st.history = [
        { kind: 'initial', request: '', draft: '처음 만든 1차 초안임.', at: '2026-12-21T01:00:00Z' },
        { kind: 'auto', request: '문장 다듬기', draft: '자동 수정된 2차 초안임.', at: '2026-12-21T01:00:05Z' },
      ];
      st.status = '초안';
      st.review = [];
      st.reviewedDraft = st.draft;
    });
    show('work');

    const ta = $('#dr') as HTMLTextAreaElement;
    ta.value = '선생님이 손으로 고친 3차 초안임.';
    ta.dispatchEvent(new Event('input', { bubbles: true }));

    // 1번째 되돌리기 -> 손으로 고치기 직전(2차 자동 수정본)
    $('[data-act="restore"]')!.click();
    expect(student(w, 0).draft).toBe('자동 수정된 2차 초안임.');
    expect(($('#dr') as HTMLTextAreaElement).value).toBe('자동 수정된 2차 초안임.');

    // 2번째 되돌리기 -> 그 앞(1차 처음 초안)
    $('[data-act="restore"]')!.click();
    expect(student(w, 0).draft).toBe('처음 만든 1차 초안임.');
    expect(($('#dr') as HTMLTextAreaElement).value).toBe('처음 만든 1차 초안임.');
    expect(($('[data-act="restore"]') as HTMLButtonElement).disabled).toBe(true);
  });

  it('2·3. 단계마다 시간을 새로 세고 검수 중에는 확인 완료 단추가 비활성화됨', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-21T03:00:00Z'));

    let resolveReview!: (v: never[]) => void;
    setMock(false);
    setRealAi({
      ...mockAi,
      draft: async () => {
        // 초안 단계가 45초(AI_LATE_SEC 초과) 걸린 상황을 만듦
        vi.advanceTimersByTime((AI_LATE_SEC + 5) * 1000);
        return { enough: true, comps: [], picked: [], draft: '모둠 발표에서 자료를 비교해 핵심 원리를 설명하고 보고서로 제출함.' };
      },
      review: () => new Promise((ok) => { resolveReview = ok; }),
    } satisfies AiTasks);

    show('work');
    const running = runDraft('subj', work(), 0);
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));

    // 이제 검수 중: 초안 단계에서 45초를 썼어도 검수 단계 시간은 0:00부터 시작해야 하며, 늦음 안내가 바로 뜨면 안 됨
    expect($('.ai-msg')?.textContent).toBe('AI가 초안을 검수하고 있어요');
    expect($('.ai-time')?.textContent).toBe('0:00');
    expect($('.ai-late')).toBeNull();

    // 검수 중에는 「확인 완료」 단추가 꺼져 있고 눌리지 않음
    const seenBtn = $('[data-act="seen"]') as HTMLButtonElement;
    expect(seenBtn.disabled).toBe(true);
    expect($('#seenWhy')?.textContent).toContain('검수가 끝나면');
    seenBtn.click();
    expect(work().students['0']?.seen).toBeUndefined();

    resolveReview([]);
    await running;
    expect(($('[data-act="seen"]') as HTMLButtonElement).disabled).toBe(false);
  });

  it('4·5. 내보내기 안내에 근거 부족·초안 없음·다시 검수 수를 적고, 엑셀 시트 이름은 과목명으로(금지어·31자 처리) 함', async () => {
    update((w) => {
      Object.assign(student(w, 0), { draft: '초안 1번임.', status: '초안', review: [], reviewedDraft: '초안 1번임.' });
      Object.assign(student(w, 1), {
        draft: '수정 후 아직 다시 검수 안 한 초안 2번임.',
        status: '초안',
        review: [],
        reviewedDraft: '예전 검수된 초안 2번임.',
      });
      student(w, 3).status = '근거 부족';
    });

    show('export');
    const heroText = $('.sc-hero')?.textContent ?? '';
    expect(heroText).toContain('답이 모자람 1명');
    expect(heroText).toContain('초안 없음 1명');
    expect(heroText).toContain('다시 검수하기 전 글입니다');

    const blobs: Blob[] = [];
    URL.createObjectURL = vi.fn((b: Blob) => (blobs.push(b), 'blob:x')) as typeof URL.createObjectURL;
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    $('[data-act="xlsx"]')!.click();
    click.mockRestore();

    const msg = $('#exportMsg')?.textContent ?? '';
    expect(msg).toContain('답이 모자람 1명');
    expect(msg).toContain('초안 없음 1명');
    expect(msg).toContain('다시 검수 전 글 1명 포함');

    const wb = XLSX.read(new Uint8Array(await blobs[0]!.arrayBuffer()), { type: 'array' });
    expect(wb.SheetNames).toEqual(['국어']);

    // 시트 이름 특수문자 제거·31자 한도
    const longTitle = "'물리/화학?*:[실험]\\123456789012345678901234567890'";
    const clean = exportSheetName(longTitle);
    expect(clean.length).toBeLessThanOrEqual(31);
    expect(clean).not.toMatch(/[\\/?*[\]:]/);
    expect(clean).not.toMatch(/^'|'$/);
    const { data } = exportXlsx({ subjectName: longTitle, subject: [{ studentId: '10101', name: '홍길동', text: '실험함.' }] });
    const wbLong = XLSX.read(data, { type: 'array' });
    expect(wbLong.SheetNames[0]).toBe(clean);
  });

  it('6·7. 걸러 보기 칩 「확인할 학생」 표기와 활동 체크 안내(예시·초안 전 확인·학생별 변경·다시 만들기)를 표시함', () => {
    expect(FILTERS.find((f) => f.id === 'rv')?.label).toBe('확인할 학생');
    show('work');
    expect($('#filters [data-f="rv"]')?.textContent).toContain('확인할 학생');
    const guide = $('#actGuide')?.textContent ?? '';
    // 접수43: 과목은 활동이 모든 학생에게 켜져 있고, 빠진 학생만 끈다는 안내. 발표·보고서 제출은 답에 없어도 들어갈 수 있다는 안내
    expect(guide).toContain('모든 학생에게 켜져 있습니다');
    expect(guide).not.toContain('미리 체크해 두었습니다');
    expect(guide).toContain('빠진 활동만');
    expect(guide).toContain('답에 쓰지 않았어도');
    expect(guide).toContain('응답 올리기');
    expect(guide).toContain('다시 만들기');

    show('upload');
    const upHint = $('#actCard .up-hint')?.textContent ?? '';
    expect(upHint).toContain('남겨 둔 활동은 모든 학생에게 켜집니다');
    expect(upHint).toContain('답에 쓰지 않았어도');
    expect(upHint).toContain('다시 만들기');
  });
});
