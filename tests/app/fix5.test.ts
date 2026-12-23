// 접수5 결함 고치기: 문항 표 열 폭, 확인할 곳 수(반영·넘김 제외)와 칩 이동, 표현 월드컵 다듬기 실패·요청 지우기·링크 거르기,
// 수업 활동 「모든 학생 공통」(예전 저장본 포함), 초안 칸 높이 자동. 합성 자료만 씀.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import * as XLSX from 'xlsx';
import '../../src/app/screens/upload';
import '../../src/app/screens/cup';
import '../../src/app/screens/tone';
import '../../src/app/screens/expr';
import '../../src/app/screens/work';
import { mountShell, show as routeShow, refresh } from '../../src/app/router';
import { clearAll, emptyState, replaceState, state, update, work, student, importJson, exportJson } from '../../src/app/store';
import { setMock, setRealAi, type AiTasks, type DraftInput } from '../../src/app/ai';
import { mockAi, setMockDelay } from '../../src/app/mockAi';
import { takeFile } from '../../src/app/screens/upload';
import { REFINE_FAILED } from '../../src/app/screens/expr';
import { fitText } from '../../src/app/ui';
import { niceBytes } from '../../src/rules/check';
import { reviewInfo, visible, FIX_INSTRUCTION } from '../../src/app/screens/work.logic';
import {
  acceptPair, asPlay, cleanRequest, keepPairAfterFail, newPlay, refine, removeRequest, choose, undo, type ExprPlay,
} from '../../src/app/screens/expr.logic';
import {
  checkedActivities, commonActivities, setActivities, setActivityCommon, toggleActivityCheck, runDraft, studentActivities,
} from '../../src/app/workLogic';
import type { Work, VirtualStudent } from '../../src/types';

function show(id: import('../../src/types').ScreenId) {
 if (id === 'tone' || id === 'expr') { update((_w,s)=>{s.screen=id});refresh(); }
 else routeShow(id);
}
const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[];
const flush = async (n = 6) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
const CSS = fs.readFileSync('src/app/styles.claude.css', 'utf8');
const LONG = '철이 녹스는 산화 반응을 실험으로 관찰하고 원리를 정리함';

function xlsxFile(name: string): File {
  const aoa = [
    ['응답일시', '자신의 학번과 이름을 쓰시오.(*)', '이번 학기 수업에서 가장 기억에 남는 단원과 그 단원을 고른 이유를 자세히 쓰시오.(*)', '그 단원을 배우며 새로 알게 된 점은?(*)'],
    ['2026-12-07 12:13:38', '90101 학생가', '화학 변화 단원의 산화 환원 실험이 가장 기억에 남음', '산화 환원을 실험으로 이해했기 때문임'],
    ['2026-12-07 12:14:38', '90102 학생나', '생태계와 환경 단원의 먹이 그물', '먹이 그물의 연결을 설명할 수 있게 됨'],
    ['2026-12-07 12:15:38', '90103 학생다', '발전과 신재생 에너지 단원', '신재생 에너지의 장단점을 비교해 보았음'],
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '설문');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new File([buf], name);
}

function survey(n = 3): NonNullable<Work['survey']> {
  const students = Array.from({ length: n }, (_, i) => ({ row: i, studentId: `9010${i + 1}`, name: `학생${'가나다'[i]}`, answers: { 1: LONG } }));
  return {
    fileName: 'sample.xlsx',
    table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '활동'], rows: students.map((s) => [s.studentId, s.name, s.answers[1]]) },
    detected: { columns: [], questions: [{ no: 1, col: 2, title: '활동', short: false }], students, missingIdentity: false },
    useQuestions: [1],
    title: '통합과학',
    common: false,
    firstSemester: '',
  } as never;
}

beforeEach(async () => {
  await clearAll();
  replaceState(emptyState());
  setMock(true);
  setMockDelay(0);
  document.body.innerHTML = '<div id="app"></div>';
  mountShell(document.getElementById('app')!);
});
afterEach(() => {
  vi.restoreAllMocks();
  setRealAi(null);
  setMock(false);
});

describe('1. 설문 올리기 「사용할 문항 선택」 표 열 폭', () => {
  it('열 폭을 정해 두고 남는 폭을 「칸」(문항 글)에 줌', async () => {
    show('upload');
    await takeFile(xlsxFile('설문.xlsx'), 'subj');
    show('upload');
    const cols = $$('.qtable colgroup col').map((c) => c.className);
    expect(cols).toEqual(['c-no', 'c-title', 'c-len', 'c-role']);
    expect($$('.qtable tr')[0]!.children.length).toBe(4);
    // 고정 배치: 번호·평균 길이·역할은 정한 폭, 「칸」 열은 폭을 정하지 않음(남는 폭)
    expect(CSS).toMatch(/\.up2 \.qtable\{table-layout:fixed\}/);
    expect(CSS).toMatch(/col\.c-no\{width:/);
    expect(CSS).toMatch(/col\.c-len\{width:/);
    expect(CSS).toMatch(/col\.c-role\{width:/);
    expect(CSS).not.toMatch(/col\.c-title\{width:/);
    // 「칸」 열은 글자 단위로 끊지 않음
    expect(CSS).toMatch(/td:nth-child\(2\)\{word-break:keep-all;overflow-wrap:break-word\}/);
  });
});

describe('2. 작업 표 「확인할 곳 N」', () => {
  const seed = (status: Array<'open' | 'applied' | 'dismissed' | undefined>) => {
    update((w) => {
      // 254: 범위보다 짧은 글은 분량 확인으로 세므로, 이 묶음은 1학기 글을 넣어 남은 분량을 초안 길이에 맞추고 검수 지적 수만 봄
      w.survey = { ...survey(2), common: true, firstSemester: 'a'.repeat(1500 - niceBytes('산화 반응을 관찰함.')) };
      const st = student(w, 0);
      st.draft = '산화 반응을 관찰함.';
      st.status = '초안';
      st.reviewedDraft = st.draft;
      st.review = status.map((s, k) => ({ stage: 2, quote: '관찰함', message: `지적 ${k}`, ...(s ? { status: s } : {}) }));
    });
  };

  it('이미 반영됐거나 넘긴 지적은 세지 않음', () => {
    seed(['applied', 'dismissed', 'applied']);
    const i = reviewInfo('subj', work())[0]!;
    expect(i.todo).toBe(0);
    expect(i.kinds).not.toContain('기재요령');
    expect(i.review).toHaveLength(3);
    expect(visible(reviewInfo('subj', work()), 'rv', 'no', null).map((x) => x.s.row)).not.toContain(0);
  });

  it('남은 지적(상태 없음·open)만 셈', () => {
    seed([undefined, 'open', 'applied']);
    const i = reviewInfo('subj', work())[0]!;
    expect(i.todo).toBe(2);
    // 264: 기재요령 조항 근거가 없는 2단계 지적은 「작성 기준」
    expect(i.kinds).toContain('작성 기준');
    expect(i.kinds).not.toContain('기재요령');
  });

  it('264: 2단계 지적은 조항 근거가 있으면 「기재요령」, 「선생님 기준」(길이·보기 문구·되풀이·끝맺음)이면 「작성 기준」', () => {
    seed([undefined]);
    update(() => {
      const st = student(work(), 0);
      st.review = [
        { stage: 2, quote: '관찰함', message: '한 문장이 120자를 넘음', basis: '선생님 기준' },
        { stage: 2, quote: '관찰함', message: '보기 문구를 풀어 씀', basis: '선생님 기준' },
      ];
    });
    expect(reviewInfo('subj', work())[0]!.kinds).toEqual(['작성 기준']);
    // 화면: 같은 자리에서 지적마다 이름을 붙임
    show('work');
    expect($('#checks')?.textContent).toContain('2단계 기재요령·작성 기준');
    expect($('#checks')?.textContent).toContain('작성 기준: ');
    expect($('#checks')?.textContent).not.toContain('기재요령: ');
    update(() => {
      student(work(), 0).review = [{ stage: 2, quote: '관찰함', message: '교외 수상 실적', basis: 'Ⅳ-2-나' }];
    });
    expect(reviewInfo('subj', work())[0]!.kinds).toEqual(['기재요령']);
    expect(FIX_INSTRUCTION['작성 기준']).toBeTruthy();
  });

  it('반영된 지적만 있으면 칩 대신 「통과」로 보임', () => {
    seed(['applied']);
    show('work');
    expect($('#rows [data-row="0"] .stu-st')?.textContent).toBe('통과');
    expect($('#pills')?.textContent).not.toContain('확인할 곳');
  });

  it('왼쪽 목록에서 학생을 누르고 상세 머리의 「확인할 곳」 칩을 누르면 검수 칸의 남은 지적 줄을 강조', () => {
    seed(['open', 'applied']);
    update((w) => void (w.selected = 1));
    show('work');
    // 접수53 2안: 왼쪽 목록은 학번·이름과 점만, 상태 글은 화면 읽기용으로만 둠
    expect($('#rows [data-row="0"] .stu-st')?.textContent).toBe('확인할 곳 1');
    expect($('#rows [data-row="0"] [data-goto]')).toBeNull();
    $('#rows [data-row="0"]')!.click();
    expect(work().selected).toBe(0);
    $('#pills [data-goto="checks"]')!.click();
    const lit = $$('#checks .row.hl');
    expect(lit.length).toBeGreaterThan(0);
    expect(lit.every((r) => r.querySelector('.st.warn'))).toBe(true);
    expect(document.activeElement?.id).toBe('checks');
    // 상세 머리의 칩도 같은 동작(단추)
    const pill = $('#pills [data-goto="checks"]');
    expect(pill?.tagName).toBe('BUTTON');
    $$('#checks .row.hl').forEach((r) => r.classList.remove('hl'));
    pill!.click();
    expect($$('#checks .row.hl').length).toBeGreaterThan(0);
  });
});

describe('3. 표현 월드컵: 다듬기 실패·요청 지우기·링크 거르기', () => {
  const order = ['가', '나'];
  const vs: VirtualStudent[] = [{ name: '예시1', answers: { 1: 'a' }, comps: ['가', '나'] }];
  const withPair = (p: ExprPlay, a: string, b: string): ExprPlay => acceptPair(p, [a, b])!;

  it('이미지·링크 꼴 요청은 걸러 넣지 않음, 섞여 있으면 말만 남김', () => {
    expect(cleanRequest('[Image](https://example.com/a.png)')).toBe('');
    expect(cleanRequest('![사진](blob:abc)')).toBe('');
    expect(cleanRequest('[Image](C:/tmp/a.png')).toBe('');
    expect(cleanRequest('https://example.com/x')).toBe('');
    expect(cleanRequest('www.example.com')).toBe('');
    expect(cleanRequest('더 짧게 https://example.com/x')).toBe('더 짧게');
    expect(cleanRequest(' 쉬운 말로 ')).toBe('쉬운 말로');
    const p = withPair(newPlay(order, vs), 'A안.', 'B안.');
    expect(refine(p, 0, '[Image](https://example.com/a.png)').play.requests).toEqual([]);
  });

  it('요청 지우기: 앞 요청·이 문장 요청을 각각 목록에서 뺌', () => {
    let p = withPair(newPlay(order, vs), 'A안.', 'B안.');
    p = withPair(refine(p, 0, '더 짧게').play, 'A2.', 'B2.');
    p = choose(p, vs, order, 0);
    p = withPair(p, 'C안.', 'D안.');
    p = withPair(refine(p, 0, '쉬운 말로').play, 'C2.', 'D2.');
    p = withPair(refine(p, 1, '끝을 바꿔').play, 'C3.', 'D3.');
    expect(p.requests).toEqual(['더 짧게', '쉬운 말로', '끝을 바꿔']);
    expect(p.sentReqs).toEqual(['쉬운 말로', '끝을 바꿔']);
    const a = removeRequest(p, 'sent', 0);
    expect(a.requests).toEqual(['더 짧게', '끝을 바꿔']);
    expect(a.sentReqs).toEqual(['끝을 바꿔']);
    expect(a.trail.some((s) => s.request === '쉬운 말로')).toBe(false);
    const b = removeRequest(p, 'global', 0);
    expect(b.requests).toEqual(['쉬운 말로', '끝을 바꿔']);
    expect(b.sentReqs).toEqual(['쉬운 말로', '끝을 바꿔']);
    expect(removeRequest(p, 'global', 5)).toBe(p);
  });

  it('다듬기 실패: 다듬기 전 표현 쌍을 되살리고 요청은 남김', () => {
    const p = withPair(newPlay(order, vs), 'A안.', 'B안.');
    const r = refine(p, 0, '더 짧게');
    const kept = keepPairAfterFail(p, r.play);
    expect(kept.pair).toEqual(['A안.', 'B안.']);
    expect(kept.rejected).toEqual([]);
    expect(kept.requests).toEqual(['더 짧게']);
    expect(kept.sentReqs).toEqual(['더 짧게']);
  });

  it('예전 저장본: 요청 목록에 든 이미지·링크 꼴 글은 걸러서 읽음', () => {
    const p = withPair(newPlay(order, vs), 'A안.', 'B안.');
    const old = { ...p, requests: ['더 짧게', '[Image](https://example.com/a.png)'], sentReqs: ['[Image](https://example.com/a.png)'] } as unknown;
    const got = asPlay(old, order, vs)!;
    expect(got.requests).toEqual(['더 짧게']);
    expect(got.sentReqs).toEqual([]);
  });

  async function exprReady(): Promise<void> {
    show('upload');
    await takeFile(xlsxFile('통합과학.xlsx'), 'subj');
    const names = ['자료 해석', '협업 조율', '탐구 설계'];
    update((w) => {
      w.cup = { candidates: names.map((name) => ({ name, core: '지식정보처리', example: '예' })), play: null, order: [0, 1, 2] };
    });
    show('expr');
    await flush();
  }

  it('화면: 다듬기에 실패해도 표현 A·B가 남아 고를 수 있고, 알림은 한 줄', async () => {
    await exprReady();
    const before = $$('.ver .ver-txt').map((x) => x.textContent);
    expect(before).toHaveLength(2);
    vi.spyOn(mockAi, 'sentencePair').mockRejectedValue(new Error('요청을 모두 지킨 문장을 만들지 못했습니다. 요청을 줄이거나 바꿔 주세요.'));
    $$('.ver')[0]!.click();
    $('[data-act="refine"]')!.click();
    const req = $('[data-role="req"]') as HTMLTextAreaElement;
    req.value = '더 짧게';
    req.dispatchEvent(new Event('input', { bubbles: true }));
    $('[data-act="do-refine"]')!.click();
    await flush();
    expect($$('.ver .ver-txt').map((x) => x.textContent)).toEqual(before);
    const errs = $$('.stage-box .err');
    expect(errs).toHaveLength(1);
    expect(errs[0]!.textContent).toBe(REFINE_FAILED);
    expect($('[data-act="retry"]')).toBeNull();
    // 요청은 칩으로 남아 ✕로 지울 수 있음
    expect($$('#vbar .chip.acc').map((x) => x.textContent)).toEqual(['요청: 더 짧게']);
    expect(work().expr!.requests).toEqual(['더 짧게']);
    // 남은 표현을 그대로 고르면 다음 문장으로 넘어감(알림은 걷힘)
    vi.restoreAllMocks();
    $$('.ver')[1]!.click();
    $('[data-act="choose"]')!.click();
    await flush();
    expect(work().expr!.chosen).toEqual([before[1]]);
    expect($('.stage-box .err')).toBeNull();
    expect($$('.ver').length).toBe(2);
  });

  it('지운 요청은 「이전」으로 되돌려도 돌아오지 않음(지난 시점·고른 이력에서도 빠짐)', () => {
    let p = withPair(newPlay(order, vs), 'A안.', 'B안.');
    p = withPair(refine(p, 0, '더 짧게').play, 'A2.', 'B2.');
    p = withPair(refine(p, 1, '끝을 바꿔').play, 'A3.', 'B3.');
    expect(p.trail[1]?.request).toBe('더 짧게');
    const q = removeRequest(p, 'sent', 0);
    expect(q.requests).toEqual(['끝을 바꿔']);
    expect(q.hist.every((h) => !h.requests.includes('더 짧게') && !h.sentReqs.includes('더 짧게'))).toBe(true);
    expect(q.hist.every((h) => h.trail.every((t) => t.request !== '더 짧게'))).toBe(true);
    const back = undo(q);
    expect(back.requests).toEqual([]);
    expect(back.sentReqs).toEqual([]);
    const back2 = undo(undo(removeRequest(p, 'sent', 1)));
    expect(back2.requests).toEqual([]);
    expect(undo(removeRequest(p, 'sent', 1)).requests).toEqual(['더 짧게']);
  });

  it('화면: 지운 요청은 「이전 문장」 뒤 다시 다듬어도 AI로 가지 않음', async () => {
    await exprReady();
    const sent: Parameters<typeof mockAi.sentencePair>[0][] = [];
    const orig = mockAi.sentencePair.bind(mockAi);
    vi.spyOn(mockAi, 'sentencePair').mockImplementation(async (a) => (sent.push(a), orig(a)));
    const refineWith = async (text: string) => {
      $$('.ver')[0]!.click();
      $('[data-act="refine"]')!.click();
      const req = $('[data-role="req"]') as HTMLTextAreaElement;
      req.value = text;
      req.dispatchEvent(new Event('input', { bubbles: true }));
      $('[data-act="do-refine"]')!.click();
      await flush();
    };
    await refineWith('더 짧게');
    await refineWith('쉬운 말로');
    $$('#vbar .chip.acc [data-req-del]')[0]!.click(); // 「더 짧게」 지움
    expect(work().expr!.requests).toEqual(['쉬운 말로']);
    $('[data-act="undo"]')!.click();
    expect(work().expr!.requests).not.toContain('더 짧게');
    sent.length = 0;
    await refineWith('');
    const last = sent[sent.length - 1]!;
    expect(JSON.stringify([last.requests, last.globalRequests, last.trail])).not.toContain('더 짧게');
  });

  it('가림을 켜면 표현 다듬기·말투 지침에 가는 요청 글에서 이 반 이름이 빠짐', async () => {
    await exprReady();
    update((w) => void (w.mask = true));
    const pairs: Parameters<typeof mockAi.sentencePair>[0][] = [];
    const guides: Parameters<typeof mockAi.styleGuide>[0][] = [];
    const origPair = mockAi.sentencePair.bind(mockAi);
    const origGuide = mockAi.styleGuide.bind(mockAi);
    vi.spyOn(mockAi, 'sentencePair').mockImplementation(async (a) => (pairs.push(a), origPair(a)));
    vi.spyOn(mockAi, 'styleGuide').mockImplementation(async (a) => (guides.push(a), origGuide(a)));
    const refineWith = async (text: string) => {
      $$('.ver')[0]!.click();
      $('[data-act="refine"]')!.click();
      const req = $('[data-role="req"]') as HTMLTextAreaElement;
      req.value = text;
      req.dispatchEvent(new Event('input', { bubbles: true }));
      $('[data-act="do-refine"]')!.click();
      await flush();
    };
    await refineWith('학생가처럼 짧게');
    await refineWith('학생나 말투로');
    let last = pairs[pairs.length - 1]!;
    expect(last.requests.join(' ')).toContain('짧게');
    expect(JSON.stringify([last.requests, last.globalRequests, last.trail])).not.toMatch(/학생가|학생나/);
    // 다음 문장: 앞 요청으로 이어져도 가림
    $$('.ver')[0]!.click();
    $('[data-act="choose"]')!.click();
    await flush();
    last = pairs[pairs.length - 1]!;
    expect(last.globalRequests.length).toBe(2);
    expect(JSON.stringify(last.globalRequests)).not.toMatch(/학생가|학생나/);
    // 끝까지 고른 뒤 말투 지침
    let guard = 0;
    while (!$('[data-act="decide"]') && guard++ < 30) {
      if (!$$('.ver').length) await flush();
      $$('.ver')[0]!.click();
      $('[data-act="choose"]')!.click();
      await flush();
    }
    expect(work().expr!.requests).toEqual(['학생가처럼 짧게', '학생나 말투로']);
    $('[data-act="decide"]')!.click();
    await flush();
    expect(guides).toHaveLength(1);
    expect(guides[0]!.requests).toHaveLength(2);
    expect(JSON.stringify(guides[0]!.requests)).not.toMatch(/학생가|학생나/);
  });

  it('가림을 켜면 초안 요청의 말투 지침 본문에서도 이 반 이름이 빠짐', async () => {
    update((w) => {
      w.survey = survey(3);
      w.mask = true;
      w.styleGuide = '학생가처럼 문장을 짧게 끊을 것';
    });
    const seen: DraftInput[] = [];
    setMock(false);
    setRealAi({
      keywords: async () => [],
      virtualStudents: async () => [],
      sentencePair: async () => ['a', 'b'],
      styleGuide: async () => '',
      columnRoles: async ({ detected }) => detected,
      draft: async (a) => (seen.push(a), { enough: true, comps: [], picked: [], draft: '산화 반응을 관찰함.' }),
      review: async () => [],
    } satisfies AiTasks);
    const w = work();
    await runDraft('subj', w, w.survey!.detected.students[1]!.row);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[0]!.styleGuide).toContain('문장을 짧게');
    expect(seen[0]!.styleGuide).not.toContain('학생가');
    // 가림을 끄면 그대로
    update((x) => void (x.mask = false));
    seen.length = 0;
    await runDraft('subj', work(), w.survey!.detected.students[1]!.row);
    expect(seen[0]!.styleGuide).toContain('학생가');
  });

  it('화면: 요청 칩의 ✕를 누르면 요청 목록에서 빠짐, 링크만 적은 요청은 칩이 생기지 않음', async () => {
    await exprReady();
    $$('.ver')[0]!.click();
    $('[data-act="refine"]')!.click();
    let req = $('[data-role="req"]') as HTMLTextAreaElement;
    req.value = '[Image](https://example.com/a.png)';
    req.dispatchEvent(new Event('input', { bubbles: true }));
    $('[data-act="do-refine"]')!.click();
    await flush();
    expect(work().expr!.requests).toEqual([]);
    expect($('#vbar .chip.acc')).toBeNull();

    $$('.ver')[0]!.click();
    $('[data-act="refine"]')!.click();
    req = $('[data-role="req"]') as HTMLTextAreaElement;
    req.value = '쉬운 말로';
    req.dispatchEvent(new Event('input', { bubbles: true }));
    $('[data-act="do-refine"]')!.click();
    await flush();
    expect(work().expr!.requests).toEqual(['쉬운 말로']);
    const del = $('#vbar .chip.acc [data-req-del]');
    expect(del?.getAttribute('aria-label')).toContain('요청 지우기');
    del!.click();
    expect(work().expr!.requests).toEqual([]);
    expect($('#vbar .chip.acc')).toBeNull();
    // 앞 요청 칩도 ✕로 빠짐
    $$('.ver')[0]!.click();
    $('[data-act="refine"]')!.click();
    req = $('[data-role="req"]') as HTMLTextAreaElement;
    req.value = '끝을 바꿔';
    req.dispatchEvent(new Event('input', { bubbles: true }));
    $('[data-act="do-refine"]')!.click();
    await flush();
    $$('.ver')[0]!.click();
    $('[data-act="choose"]')!.click();
    await flush();
    expect($$('#vbar .chip.keep').length).toBe(1);
    $('#vbar .chip.keep [data-req-del]')!.click();
    expect(work().expr!.requests).toEqual([]);
    expect($('#vbar .chip.keep')).toBeNull();
  });
});

describe('4. 수업 활동 「모든 학생 공통」', () => {
  it('접수43: 새 설문은 남겨 둔 활동이 모두 「모든 학생 공통」으로 켜진 채 시작함(빠진 학생만 작업 표에서 끔)', async () => {
    show('upload');
    await takeFile(xlsxFile('새.xlsx'), 'subj');
    const w = work();
    const names = [...(w.activities ?? [])];
    expect(names.length).toBeGreaterThan(0);
    expect(w.commonActivities).toEqual(names);
    show('upload');
    const off = $$('[data-act-common][aria-pressed="false"]').map((b) => b.dataset.actCommon);
    expect(off).toEqual([]);
    expect($('[data-act-common="발표"]')?.getAttribute('aria-pressed')).toBe('true');
    expect($('[data-act-common="인터뷰"]')?.getAttribute('aria-pressed')).toBe('true');
    // 모든 학생이 체크된 채로 시작함
    for (const s of w.survey!.detected.students) expect(studentActivities(w, w.students[String(s.row)])).toEqual(names);
    expect($('[data-act-common="발표"]')?.textContent).toContain('모든 학생 공통');
    // 「추가」로 더한 활동도 공통으로 켜진 채 들어옴
    ($('#actIn') as HTMLInputElement).value = '모둠 실험';
    $('[data-act="actAdd"]')!.click();
    expect(commonActivities(work())).toContain('모둠 실험');
  });

  it('공통 활동은 모든 학생에게 기본 체크, 학생별로 끌 수 있음', () => {
    update((w) => {
      w.survey = survey(3);
      w.activities = ['모둠 발표', '탐구 보고서', '인터뷰'];
      w.commonActivities = ['모둠 발표'];
    });
    const w = work();
    expect([0, 1, 2].map((r) => checkedActivities(w, r))).toEqual([['모둠 발표'], ['모둠 발표'], ['모둠 발표']]);
    toggleActivityCheck(w, 1, '모둠 발표'); // 결석
    toggleActivityCheck(w, 1, '인터뷰');
    expect(checkedActivities(w, 1)).toEqual(['인터뷰']);
    expect(checkedActivities(w, 0)).toEqual(['모둠 발표']);
    toggleActivityCheck(w, 1, '모둠 발표');
    expect(checkedActivities(w, 1)).toEqual(['모둠 발표', '인터뷰']);
  });

  it('공통 켜고 끄기: 켜면 모두 체크로 새로 시작, 끄면 따로 체크한 것만 남음', () => {
    update((w) => {
      w.survey = survey(2);
      w.activities = ['모둠 발표', '탐구 보고서'];
      w.commonActivities = [];
    });
    const w = work();
    toggleActivityCheck(w, 0, '탐구 보고서');
    setActivityCommon(w, '탐구 보고서', true);
    expect(checkedActivities(w, 1)).toEqual(['탐구 보고서']);
    toggleActivityCheck(w, 1, '탐구 보고서');
    expect(checkedActivities(w, 1)).toEqual([]);
    setActivityCommon(w, '탐구 보고서', false);
    expect(checkedActivities(w, 0)).toEqual(['탐구 보고서']);
    expect(checkedActivities(w, 1)).toEqual([]);
    // 다시 켜도 끈 학생은 저절로 돌아오지 않음
    setActivityCommon(w, '탐구 보고서', true);
    expect(checkedActivities(w, 0)).toEqual(['탐구 보고서']);
    expect(checkedActivities(w, 1)).toEqual([]);
    // 목록에서 지우면 공통 표시·끈 기록도 빠짐
    setActivities(w, ['모둠 발표']);
    expect(w.commonActivities).toEqual([]);
    expect(w.students['1']?.activityOff).toBeUndefined();
  });

  it('설문 화면에서 「모든 학생 공통」을 누르면 켜고 끔', () => {
    update((w) => {
      w.survey = survey(2);
      w.activities = ['모둠 발표', '탐구 보고서'];
      w.commonActivities = [];
    });
    show('upload');
    $('[data-act-common="탐구 보고서"]')!.click();
    expect(work().commonActivities).toEqual(['탐구 보고서']);
    expect($('[data-act-common="탐구 보고서"]')?.getAttribute('aria-pressed')).toBe('true');
    $('[data-act-common="탐구 보고서"]')!.click();
    expect(work().commonActivities).toEqual([]);
  });

  it('작업 표: 공통 활동은 체크된 채로 보이고, 눌러서 이 학생만 끔', () => {
    update((w) => {
      w.survey = survey(2);
      w.activities = ['모둠 발표', '인터뷰'];
      w.commonActivities = ['모둠 발표'];
      w.selected = 0;
    });
    show('work');
    expect($('[data-activity="모둠 발표"]')?.getAttribute('aria-pressed')).toBe('true');
    expect($('[data-activity="인터뷰"]')?.getAttribute('aria-pressed')).toBe('false');
    $('[data-activity="모둠 발표"]')!.click();
    expect($('[data-activity="모둠 발표"]')?.getAttribute('aria-pressed')).toBe('false');
    expect(checkedActivities(work(), 0)).toEqual([]);
    expect(checkedActivities(work(), 1)).toEqual(['모둠 발표']);
  });

  const oldSave = (checks: Record<string, string[]>): void => {
    update((w) => void (w.survey = survey(3)));
    const old = JSON.parse(exportJson());
    old.works.subj.activities = ['발표', '보고서 제출', '인터뷰'];
    delete old.works.subj.commonActivities;
    old.works.subj.students = Object.fromEntries(
      Object.entries(checks).map(([row, c]) => [row, { draft: '', status: '대기', comps: [], picked: [], review: null, reviewedDraft: '', instruction: '', instructions: [], error: '', activityChecks: c }]),
    );
    importJson(JSON.stringify(old));
  };

  it('예전 저장본(공통 표시 없음)도 열림: 기본 공통 활동을 아무도 체크하지 않았거나 전원이 체크했으면 공통', () => {
    oldSave({ '0': ['보고서 제출', '인터뷰'], '1': ['보고서 제출'], '2': ['보고서 제출'] });
    const w = state().works.subj;
    expect(w.activities).toEqual(['발표', '보고서 제출', '인터뷰']);
    expect(w.commonActivities).toBeUndefined();
    // 발표: 체크 0명 → 공통, 보고서 제출: 전원 → 공통, 인터뷰: 기본 공통이 아님
    expect(commonActivities(w)).toEqual(['발표', '보고서 제출']);
    expect(checkedActivities(w, 0)).toEqual(['발표', '보고서 제출', '인터뷰']);
    expect(checkedActivities(w, 1)).toEqual(['발표', '보고서 제출']);
    // 직접 만든 활동 이름은 공통이 아님
    update((x) => void (x.activities = ['모둠 실험']));
    expect(commonActivities(state().works.subj)).toEqual([]);
  });

  it('예전 저장본: 기본 공통 활동을 일부 학생만 체크했으면 공통이 아니고 개별 체크를 그대로 씀', () => {
    oldSave({ '0': ['발표'], '2': ['발표', '보고서 제출'] });
    const w = state().works.subj;
    expect(commonActivities(w)).toEqual([]);
    expect(checkedActivities(w, 0)).toEqual(['발표']);
    expect(checkedActivities(w, 1)).toEqual([]);
    expect(checkedActivities(w, 2)).toEqual(['발표', '보고서 제출']);
    // 학생 체크를 바꾸면 그때의 공통 여부를 적어 두어, 체크 수가 바뀌어도 공통 여부가 저절로 바뀌지 않음
    toggleActivityCheck(w, 1, '발표');
    expect(w.commonActivities).toEqual([]);
    expect(checkedActivities(w, 1)).toEqual(['발표']);
    expect(checkedActivities(w, 2)).toEqual(['발표', '보고서 제출']);
  });

  it('공통 활동에서 끈 학생은 공통을 끄고 다시 켜도 참여로 돌아오지 않음(따로 체크한 기록도 지움)', () => {
    update((w) => {
      w.survey = survey(3);
      w.activities = ['모둠 발표'];
      w.commonActivities = [];
    });
    const w = work();
    // 공통이 아닐 때 따로 체크해 둔 학생 0·1
    toggleActivityCheck(w, 0, '모둠 발표');
    toggleActivityCheck(w, 1, '모둠 발표');
    setActivityCommon(w, '모둠 발표', true);
    expect([0, 1, 2].map((r) => checkedActivities(w, r).length)).toEqual([1, 1, 1]);
    toggleActivityCheck(w, 1, '모둠 발표'); // 결석
    expect(w.students['1']?.activityChecks).toBeUndefined();
    setActivityCommon(w, '모둠 발표', false);
    expect([0, 1, 2].map((r) => checkedActivities(w, r))).toEqual([['모둠 발표'], [], []]);
    setActivityCommon(w, '모둠 발표', true);
    expect([0, 1, 2].map((r) => checkedActivities(w, r))).toEqual([['모둠 발표'], [], ['모둠 발표']]);
    // 공통이 아닐 때 다시 체크하면 끈 기록이 지워져 공통에서도 참여
    setActivityCommon(w, '모둠 발표', false);
    toggleActivityCheck(w, 1, '모둠 발표');
    setActivityCommon(w, '모둠 발표', true);
    expect(checkedActivities(w, 1)).toEqual(['모둠 발표']);
  });

  it('새 필드(공통 표시·학생별 끈 활동)는 저장했다 다시 열어도 그대로', () => {
    update((w) => {
      w.survey = survey(2);
      w.activities = ['모둠 발표'];
      w.commonActivities = ['모둠 발표'];
    });
    toggleActivityCheck(work(), 1, '모둠 발표');
    importJson(exportJson());
    const w = state().works.subj;
    expect(w.commonActivities).toEqual(['모둠 발표']);
    expect(w.students['1']?.activityOff).toEqual(['모둠 발표']);
    expect(checkedActivities(w, 1)).toEqual([]);
  });
});

describe('5. 작업 표 초안 칸 높이', () => {
  it('첫 진입·다시 진입은 연결 뒤 재고 글 변경·창 폭 변경에도 다시 잼', async () => {
    let height = 486;
    const getter = vi.spyOn(HTMLTextAreaElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLTextAreaElement) { return this.isConnected ? height : 0; });
    try {
      update((w) => { w.survey = survey(1); student(w,0).draft = LONG; w.selected = 0; });
      show('work');
      await Promise.resolve();
      expect(($('#dr') as HTMLTextAreaElement).style.height).toBe('486px');
      refresh();
      await Promise.resolve();
      const ta = $('#dr') as HTMLTextAreaElement;
      expect(ta.style.height).toBe('486px');
      height = 650;
      ta.value = LONG.repeat(20);
      ta.dispatchEvent(new Event('input', {bubbles:true}));
      expect(ta.style.height).toBe('650px');
      height = 800;
      window.dispatchEvent(new Event('resize'));
      expect(ta.style.height).toBe('800px');
    } finally { getter.mockRestore(); }
  });

  it('글 길이만큼 높이를 맞춤(칸 안 스크롤 없음)', () => {
    const ta = document.createElement('textarea');
    document.body.append(ta);
    Object.defineProperty(ta, 'scrollHeight', { configurable: true, get: () => 640 });
    fitText(ta);
    expect(ta.style.height).toBe('640px');
    Object.defineProperty(ta, 'scrollHeight', { configurable: true, get: () => 900 });
    fitText(ta);
    expect(ta.style.height).toBe('900px');
    expect(CSS).toMatch(/textarea\.draft#dr\{overflow-y:hidden;resize:none\}/);
  });

  it('작업 표에서 초안을 그리거나 고치면 높이를 다시 맞춤', () => {
    update((w) => {
      w.survey = survey(1);
      const st = student(w, 0);
      st.draft = '산화 반응을 관찰함.';
      st.status = '초안';
      w.selected = 0;
    });
    show('work');
    const ta = $('#dr') as HTMLTextAreaElement;
    expect(ta.style.height).toMatch(/px$/);
    Object.defineProperty(ta, 'scrollHeight', { configurable: true, get: () => 777 });
    ta.value = `${LONG} `.repeat(30);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    expect(ta.style.height).toBe('777px');
  });
});
