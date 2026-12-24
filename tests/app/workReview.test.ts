/** 작업 표의 검토 기능: 확인 진행·봤음, 걸러 보기, 순서, 같은 지적 묶음, 겹치는 문장, 쌓인 지시 */
import { describe, it, expect, beforeEach } from 'vitest';
import '../../src/app/screens/work';
import '../../src/app/screens/export';
import '../../src/app/screens/settings';
import { mountShell, show } from '../../src/app/router';
import { replaceState, emptyState, clearAll, update, work, student, exportJson, importJson, state } from '../../src/app/store';
import { setMock } from '../../src/app/ai';
import { setMockDelay } from '../../src/app/mockAi';
import { detectSurvey } from '../../src/survey/detect';
import {
  reviewInfo, visible, groups, overlapWords, FILTERS, OVERLAP_NAME, FRAME_NAME, FIX_INSTRUCTION,
  type WorkWithActivities, type StudentWithActivities,
} from '../../src/app/screens/work.logic';
import type { SheetTable } from '../../src/survey/types';

const A = '엘니뇨로 인한 기후 이상 뉴스를 여러 번 봤는데 원인과 결과를 인과관계에 맞춰 배우니 이해가 쉬웠다';
const B = '무역풍이 약해지면서 해수 온도가 바뀌고 그것이 다른 나라의 날씨까지 바꾼다는 점이 흥미로웠다';
const SAME = '기후 변화의 원인과 결과를 차례로 정리하여 발표함.';

function seed(): void {
  const t: SheetTable = {
    sheetName: 's',
    sheetNames: ['s'],
    headers: ['응답일시', '자신의 학번과 이름을 쓰시오.(*)', '기억에 남는 단원과 이유(*)', '흥미로웠던 개념과 이유(*)'],
    rows: [
      ['2026-12-01', '20201 가나다', A, B],
      ['2026-12-01', '20202 라마바', B, A],
      ['2026-12-01', '20203 사아자', A, A],
      ['2026-12-01', '20204 차카타', '없음', '-'],
    ],
  };
  const detected = detectSurvey(t);
  update((w) => {
    w.survey = { fileName: 'a.xlsx', table: t, detected, useQuestions: detected.questions.map((q) => q.no), title: '통합과학2', common: false, firstSemester: '' };
    // 0·1번은 같은 문장이 겹치고, 1번은 문장 끝도 어김, 2번은 깨끗함, 3번은 근거 부족
    Object.assign(student(w, 0), { draft: `해수 온도 자료를 찾아 표로 정리함. ${SAME}`, status: '초안', review: [], reviewedDraft: `해수 온도 자료를 찾아 표로 정리함. ${SAME}` });
    Object.assign(student(w, 1), { draft: `${SAME} 무역풍의 변화를 설명했다`, status: '초안', review: [{ stage: 3, quote: '설명했다', message: '응답에 없는 말' }], reviewedDraft: `${SAME} 무역풍의 변화를 설명했다` });
    Object.assign(student(w, 2), { draft: '엘니뇨 뉴스를 수업 내용과 연결하여 이해함.', status: '초안', review: [], reviewedDraft: '엘니뇨 뉴스를 수업 내용과 연결하여 이해함.' });
    student(w, 3).status = '근거 부족';
  });
}
const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[];

beforeEach(async () => {
  setMock(true);
  setMockDelay(0);
  await clearAll();
  replaceState(emptyState());
  seed();
  document.body.innerHTML = '<div id="app"></div>';
  mountShell(document.getElementById('app')!);
  show('work');
});

describe('검토 계산', () => {
  it('학생별 확인할 곳: 규칙·검수·겹치는 문장을 함께 셈', () => {
    const info = reviewInfo('subj', work());
    // 접수52: 2번은 문장이 깨끗하고 분량만 범위보다 짧음 — 분량은 확인할 곳에 세지 않음
    expect(info.map((i) => i.todo > 0)).toEqual([true, true, false, false]);
    expect(info[2]!.todo).toBe(0);
    expect(info[0]!.kinds).toEqual([OVERLAP_NAME]);
    expect(info[1]!.kinds).toEqual(['명사형 어미 아님', '응답에 없는 말', OVERLAP_NAME]);
    expect(info[0]!.overlaps[0]!.ids).toEqual(['0', '1']);
    expect(info[3]!.thin).toBe(true);
  });
  it('걸러 보기 수와 문제 많은 순, 같은 지적 묶음', () => {
    const info = reviewInfo('subj', work());
    const n = (id: string): number => info.filter(FILTERS.find((f) => f.id === id)!.test).length;
    // 접수53: 「확인 전」 걸러 보기는 없앰(확인 완료를 누르는 흐름이 없음)
    expect(FILTERS.some((f) => f.id === 'unseen')).toBe(false);
    expect([n('all'), n('rv'), n('over'), n('thin')]).toEqual([4, 2, 0, 1]);
    // 접수52: 2번은 분량만 짧아 확인할 곳 0 — 근거 부족(3번)이 앞
    expect(visible(info, 'all', 'todo', null).map((i) => i.s.row)).toEqual([1, 0, 3, 2]);
    expect(visible(info, 'all', 'no', OVERLAP_NAME).map((i) => i.s.row)).toEqual([0, 1]);
    expect(groups(info)).toEqual([{ name: OVERLAP_NAME, rows: [0, 1] }]);
    expect(FIX_INSTRUCTION[OVERLAP_NAME]).toBeTruthy();
  });
  it('학생이 많을수록 더 긴 구절만 겹침으로 봄', () => {
    expect([overlapWords(10), overlapWords(28), overlapWords(56)]).toEqual([4, 5, 6]);
  });
  it('고친 뒤 낡은 검수는 세지 않음', () => {
    update((w) => void (student(w, 1).draft = `${SAME} 무역풍의 변화를 설명함.`));
    expect(reviewInfo('subj', work())[1]!.kinds).toEqual([OVERLAP_NAME]);
  });
});

describe('검토 화면', () => {
  it('세 학생의 글이 같은 문장 꼴이면 확인할 곳에 세고 상세에 보임. 없으면 줄도 없음', () => {
    expect(document.querySelector('#checks')?.textContent).not.toContain(FRAME_NAME);
    const texts = ['물의 높이가 다르다고 판단하며 눈금의 차이를 근거로 듦.', '햇빛이 더 세다고 판단하며 그림자의 길이를 근거로 듦.', '소리가 작아졌다고 판단하며 종이의 떨림을 근거로 듦.'];
    update((w) => texts.forEach((draft, i) => Object.assign(student(w, i), { draft, status: '초안', review: [], reviewedDraft: draft })));
    const info = reviewInfo('subj', work());
    expect(info.map((i) => i.kinds)).toEqual([[FRAME_NAME], [FRAME_NAME], [FRAME_NAME], []]);
    // 같은 문장 꼴 1건(분량은 세지 않음, 접수52)
    expect(info[0]!.todo).toBe(1);
    expect(FIX_INSTRUCTION[FRAME_NAME]).toContain('없는 내용을 더하지 말 것');
    show('work');
    expect(document.querySelector('#checks')?.textContent).toContain('3명의 초안이 첫 문장에서 「판단하며 … 근거로 … 듦」 틀을 되풀이함');
  });
  it('확인 진행, 왼쪽 학생 목록 표시, 겹치는 문장 경고, 조건부 버튼 자리 고정(비활성)', () => {
    // 작업군48: 진행은 초안 글이 있는 학생 수. 답이 모자라 쓰지 않은 학생은 머리 줄에 따로 셈(둘이 같은 기준)
    expect($('#prog')?.textContent).toContain('초안 완료');
    // 딥시크 검토: 막대 글에 두 숫자를 함께 보임
    expect($('#prog')?.textContent?.replace(/\s+/g, ' ')).toContain('3 · 답이 모자람 1 / 4');
    expect($('#meta')?.textContent).toContain('초안 완료 3');
    expect($('#meta')?.textContent).toContain('답이 모자람 1');
    const tiles = $$('#rows [data-row]');
    expect(tiles.map((t) => t.querySelector('.stu-nm')?.textContent)).toEqual(['가나다', '라마바', '사아자', '차카타']);
    expect(tiles.map((t) => t.classList.contains('has'))).toEqual([true, true, false, false]);
    expect(tiles[3]!.classList.contains('thin')).toBe(true);
    expect($$('#checks .rv-more .row')[3]!.textContent).toContain('2명에게 같은 문장');
    // 접수52: 겹침·문장 끝 3건만 세고, 분량 부족은 안내로만 보임
    expect($('#pills')?.textContent).toContain('확인할 곳 3');
    expect($('#checks')?.textContent).toContain('확인할 곳 3곳');
    expect($('#shortNote')?.textContent).toContain('분량 부족');
    // 접수53: 무게 표시와 선생님 말 세 줄(1번 학생: 응답에 없는 말 = 꼭 고칠 것, 문장 끝·겹침 = 보면 좋은 것)
    $('#rows [data-row="1"]')!.click();
    expect($$('#checks .wt').map((x) => x.textContent).slice(0, 3)).toEqual(['꼭 고칠 것', '보면 좋은 것', '보면 좋은 것']);
    expect($('#checks .wt-must')?.textContent).toBe('꼭 고칠 것');
    expect($('#checks .wt-should')?.textContent).toBe('보면 좋은 것');
    expect($('#checks .wt-info')?.textContent).toBe('안내');
    expect($('#reviewSay')?.textContent).toMatch(/꼭 고칠 것 1곳, 보면 좋은 것 \d+곳이 남아 있습니다\./);
    expect($('#reviewSay')?.textContent).toContain('「꼭 고칠 것」 문장을 학생 답과 맞추어 읽고 고쳐 주세요.');
    // 조건부 버튼(다시 검수·되돌리기)은 자리에 두고 필요 없으면 비활성
    expect(($('[data-act="review"]') as HTMLButtonElement).disabled).toBe(true);
    expect(($('[data-act="restore"]') as HTMLButtonElement).disabled).toBe(true);
  });
  it('접수53: 「확인 완료」 단추 없이 「다음 학생」「다음 단계: 내보내기」로 넘어감', () => {
    expect($('[data-act="seen"]')).toBeNull();
    expect($('.actionbar-prog')?.textContent).toBe('확인할 곳이 남은 학생 2명');
    // 예전 저장본의 확인 완료 표시는 그대로 읽힘
    update((w) => void (student(w, 0).seen = true));
    const text = exportJson();
    replaceState(emptyState());
    importJson(text);
    expect(state().works.subj.students['0']!.seen).toBe(true);
    show('work');
    // 다음 단계: 내보내기
    expect($('.task-nav [data-nav="next"]')?.textContent).toContain('다음 단계: 내보내기');
    $('.task-nav [data-nav="next"]')!.click();
    expect(state().screen).toBe('export');
  });
  it('걸러 보면 해당 없는 학생은 흐려지고 이전·다음 학생은 걸러 본 학생 안에서 움직임', () => {
    $('[data-f="rv"]')!.click();
    expect($$('#rows .dim .stu-nm').map((t) => t.textContent)).toEqual(['사아자', '차카타']);
    $('[data-act="next"]')!.click();
    expect(work().selected).toBe(1);
    expect(($('[data-act="next"]') as HTMLButtonElement).disabled).toBe(true);
    document.querySelector('.screen')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(work().selected).toBe(0);
    $('[data-f="all"]')!.click();
    $('[data-sort="todo"]')!.click();
    expect($$('#rows [data-row] .stu-nm').map((t) => t.textContent)).toEqual(['라마바', '가나다', '차카타', '사아자']);
    $('[data-sort="no"]')!.click();
  });
  it('같은 지적 묶음을 고르면 「n명 한 번에 다시 만들기」가 활성화되고 지적 지시가 쌓임', async () => {
    expect(($('[data-act="bulk"]') as HTMLButtonElement).disabled).toBe(true);
    $(`[data-g="${OVERLAP_NAME}"]`)!.click();
    expect(($('[data-act="bulk"]') as HTMLButtonElement).disabled).toBe(false);
    expect($('[data-act="bulk"]')?.textContent).toBe('2명 한 번에 다시 만들기');
    $('[data-act="bulk"]')!.click();
    expect($('#batchLoad')?.textContent).toContain('AI가 초안을 다시 쓰고 있어요');
    for (let i = 0; i < 60; i++) await new Promise((r) => setTimeout(r, 0));
    for (const row of ['0', '1']) {
      expect(work().students[row]!.instructions).toEqual([FIX_INSTRUCTION[OVERLAP_NAME]]);
      expect(work().students[row]!.instruction).toBe('');
    }
    expect(work().students['2']!.instructions).toEqual([]);
    expect($('#batchLoad')?.classList.contains('hide')).toBe(true);
  });
  it('수업 활동 목록이 있으면 학생별 활동 체크 칩이 보이고 토글 저장됨(없으면 숨김)', () => {
    expect($('.act-strip')).toBeNull();
    update((w) => {
      (w as WorkWithActivities).activities = ['모둠 발표', '탐구 보고서', '구술 평가'];
    });
    show('work');
    const chips = $$('[data-activity]');
    expect(chips.map((c) => c.dataset.activity)).toEqual(['모둠 발표', '탐구 보고서', '구술 평가']);
    $('[data-activity="모둠 발표"]')!.click();
    $('[data-activity="구술 평가"]')!.click();
    expect((work().students['0'] as StudentWithActivities).activityChecks).toEqual(['모둠 발표', '구술 평가']);
    expect($('[data-activity="모둠 발표"]')?.getAttribute('aria-pressed')).toBe('true');
    $('[data-activity="모둠 발표"]')!.click();
    expect((work().students['0'] as StudentWithActivities).activityChecks).toEqual(['구술 평가']);
  });
  it('쌓인 지시는 칩으로 보이고 하나씩 뺄 수 있음', () => {
    update((w) => void (student(w, 0).instructions = ['더 짧게', '협업 장면을 넣어']));
    show('work');
    expect($$('.insts .word').map((x) => x.textContent)).toEqual(['더 짧게', '협업 장면을 넣어']);
    $('[data-inst="0"]')!.click();
    expect(work().students['0']!.instructions).toEqual(['협업 장면을 넣어']);
    expect($$('.insts .word').length).toBe(1);
  });
  it('동아리 탭: 동아리명이 없으면 입력칸이 보이고 초안 단추가 꺼짐', () => {
    const sv = work().survey!;
    update((_w, s) => {
      s.tab = 'club';
      s.works.club.survey = { ...sv, title: '' };
    });
    show('work');
    expect($('#clubName')?.classList.contains('hide')).toBe(false);
    expect(($('#batchBtn') as HTMLButtonElement).disabled).toBe(true);
    expect(($('[data-act="draft"]') as HTMLButtonElement).disabled).toBe(true);
    ($('#clubNameIn') as HTMLInputElement).value = '과학 탐구반';
    $('[data-act="clubName"]')!.click();
    expect(work().survey!.title).toBe('과학 탐구반');
    expect($('#clubName')?.classList.contains('hide')).toBe(true);
    expect(($('[data-act="draft"]') as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('틀', () => {
  it('실제로 끝낸 단계만 체크·건너뛴 단계는 건너뜀, 폰 폭용 「작업 표 5 / 6」이 있으며, 설정에서도 단계가 꺼져 보이지 않음', () => {
    const cls = (): string[] => $$('#steps .step').map((b) =>
      b.classList.contains('cur') ? 'cur' : b.classList.contains('done') ? 'done' : b.classList.contains('skip') ? 'skip' : 'next');
    // 역량 월드컵·표현 월드컵을 아직 안 끝냈으면 체크하지 않음
    expect(cls()[1]).toBe('next');
    update((w) => {
      w.cup = { candidates: [{ name: '가', core: '지식정보처리', example: '' }], play: null, order: [0] };
      w.tone.skipped = true;
      w.expr = { students: [], play: { done: true }, chosen: ['고른 문장임.'], requests: [] };
    });
    show('work');
    expect(cls()).toEqual(['done', 'done', 'done', 'skip', 'cur', 'next']);
    expect($('#mstep')?.textContent).toBe('5/6 작업 표');
    show('settings');
    expect(cls()).toEqual(['done', 'done', 'done', 'skip', 'cur', 'next']);
    expect($('#steps .step.on')).toBeNull();
    expect($('#setBtn')?.classList.contains('on')).toBe(true);
  });
});

describe('273b2: 반 전체 맺음 쏠림 화면 경고', () => {
  it('272 과학 20편(가상 학생 번호)에서 쏠린 맺음 학생에게만 선생님 확인 경고가 뜨고, 내부 규칙 이름은 보이지 않음', () => {
    const drafts = [
      '의심을 다른 모둠 자료와 비교하여 규칙으로 굳히는 눈을 지님. 열린 자세를 갖춤.',
      '차이를 짚어 내는 눈을 지님. 되찾는 방식을 익힘.',
      '겉모습이 달라도 구분하는 눈을 지님. 움직임을 살펴봄.',
      '원인을 다시 세우는 눈을 지님. 받아들이는 방식을 익힘.',
      '자료를 확인해 보는 눈을 지님. 차이를 읽어 내는 감각을 드러냄.',
      '대상을 가려내는 눈을 지님. 규칙을 파악하는 감각을 드러냄.',
      '양파 표피와 입안 상피세포를 현미경으로 직접 관찰함.',
      '이상한 값을 읽는 방법에서 이유를 찾아내는 눈을 지님. 변화를 정리하는 감각을 보임.',
      '차이를 짚어 내는 눈을 지님. 한 그래프에서 비교하는 방식을 택함.',
      '양파 표피와 입안 상피세포를 현미경으로 들여다보며 관찰함.',
      '잘못된 분류를 바로잡는 눈을 지님. 흐름을 짚어 내는 감각을 드러냄.',
      '핵의 위치를 짚어 내는 눈을 지님. 경험을 기록함.',
      '기준을 바로잡는 눈을 지님. 유연함을 갖춤.',
      '변화를 짝지어 보는 눈을 지님. 규칙을 포착하는 감각을 드러냄.',
      '오차를 읽어 내는 눈을 지님. 성질을 구분하는 감각을 드러냄.',
      '평평한 구간을 짚어 내는 눈을 지님. 다섯 묶음으로 나눔.',
      '기준을 더하려는 눈을 지님. 한 그래프에서 비교하는 방식을 택함.',
      '고칠 방법을 세우는 눈을 지님. 규칙으로 읽어 내는 감각을 드러냄.',
      '렌즈를 닦고 김이 나는 것을 알아냄.',
      '생물 카드를 다섯 계로 분류하며 어려움을 겪음.',
    ];
    const t: SheetTable = {
      sheetName: 's',
      sheetNames: ['s'],
      headers: ['응답일시', '학번', '이름', '배운 점(*)'],
      rows: drafts.map((_, idx) => ['2026-12-22', `S${String(idx + 1).padStart(2, '0')}`, `가상${String(idx + 1).padStart(2, '0')}`, '실험을 관찰하고 원리를 정리함']),
    };
    const detected = detectSurvey(t);
    update((w) => {
      w.survey = { fileName: 'sci.xlsx', table: t, detected, useQuestions: detected.questions.map((q) => q.no), title: '통합과학', common: false, firstSemester: '' };
      w.students = {};
      drafts.forEach((draft, idx) => {
        Object.assign(student(w, idx), { draft, status: '초안', review: [], reviewedDraft: draft });
      });
    });

    const infos = reviewInfo('subj', work());
    // 0번(눈을 지님): 경고 있음 / 4번(눈을 지님 + 감각을 드러냄): 둘 다 경고 / 6번(직접 관찰함): 경고 없음
    expect(infos[0]!.frames.some((f) => f.reason.includes('「눈을 지님」'))).toBe(true);
    expect(infos[0]!.frames.some((f) => f.reason.includes('「감각을 드러냄」'))).toBe(false);
    expect(infos[4]!.frames.some((f) => f.reason.includes('「눈을 지님」'))).toBe(true);
    expect(infos[4]!.frames.some((f) => f.reason.includes('「감각을 드러냄」'))).toBe(true);
    for (const cleanIdx of [6, 9, 18, 19]) {
      expect(infos[cleanIdx]!.frames.filter((f) => f.reason.includes('같은 맺음'))).toEqual([]);
    }
    // 내부 용어·규칙 ID 미노출 확인
    const allReasons = infos.flatMap((i) => i.frames.map((f) => f.reason)).join('\n');
    expect(allReasons).not.toMatch(/judgment-noun-repeat|CLASS_PAIR|JEOM_FRAME|findClassJudgmentPairRepeats/);
    expect(allReasons).toContain('반에서 여러 학생 글이 같은 맺음(「눈을 지님」)으로 끝납니다(20명 중 16명).');
    expect(allReasons).toContain('반에서 여러 학생 글이 같은 맺음(「감각을 드러냄」)으로 끝납니다(20명 중 6명).');

    // 화면 렌더링 확인: 0번 학생은 #checks에 경고가 보이고, 6번 학생은 보이지 않음
    update((w) => { w.selected = 0; });
    show('work');
    expect($('#checks')?.textContent).toContain('반에서 여러 학생 글이 같은 맺음(「눈을 지님」)으로 끝납니다');
    update((w) => { w.selected = 6; });
    show('work');
    expect($('#checks')?.textContent).not.toContain('같은 맺음');
  });

  it('소규모 반(5명 이하)은 반 전체 맺음 쏠림 경고를 띄우지 않음', () => {
    const drafts = [
      '차이를 짚어 내는 눈을 지님.',
      '규칙으로 굳히는 눈을 지님.',
      '고칠 방법을 세우는 눈을 지님.',
      '이유를 찾아내는 눈을 지님.',
      '양파 표피 세포를 현미경으로 직접 관찰함.',
    ];
    const t: SheetTable = {
      sheetName: 's',
      sheetNames: ['s'],
      headers: ['응답일시', '학번', '이름', '배운 점(*)'],
      rows: drafts.map((_, idx) => ['2026-12-22', `T${idx + 1}`, `가상${idx + 1}`, '실험을 관찰하고 원리를 정리함']),
    };
    const detected = detectSurvey(t);
    update((w) => {
      w.survey = { fileName: 'small.xlsx', table: t, detected, useQuestions: detected.questions.map((q) => q.no), title: '통합과학', common: false, firstSemester: '' };
      w.students = {};
      drafts.forEach((draft, idx) => {
        Object.assign(student(w, idx), { draft, status: '초안', review: [], reviewedDraft: draft });
      });
    });
    const infos = reviewInfo('subj', work());
    expect(infos.flatMap((i) => i.frames.filter((f) => f.reason.includes('같은 맺음')))).toEqual([]);
  });
});
