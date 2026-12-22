import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import '../../src/app/screens/start';
import '../../src/app/screens/upload';
import '../../src/app/screens/cup';
import '../../src/app/screens/tone';
import '../../src/app/screens/expr';
import '../../src/app/screens/work';
import '../../src/app/screens/export';
import '../../src/app/screens/settings';
import { mountShell, show as routeShow, refresh, setTab } from '../../src/app/router';
import { state, replaceState, emptyState, clearAll, work, update } from '../../src/app/store';
import { setMock } from '../../src/app/ai';
import { setMockDelay } from '../../src/app/mockAi';
import { isBusy } from '../../src/app/ui';
import { takeFile } from '../../src/app/screens/upload';
import type { VirtualStudent } from '../../src/types';
import {
  acceptPair, allPicks, asPlay, carriedPicks, choose, current, globalRequests, newPlay, ownPicks, refine, studentComps, undo,
  type ExprPlay,
} from '../../src/app/screens/expr.logic';

// 예전 저장본에 남는 구형 표현 계산·편집 부품은 새 이동 경로와 별도로 시험한다.
function show(id: import('../../src/types').ScreenId) {
 if (id === 'tone' || id === 'expr') {
   update((_w,s)=>{s.screen=id});refresh();
 } else routeShow(id);
}
const order = ['가', '나', '다', '라', '마'];
const vs: VirtualStudent[] = [
  { name: '가상1', answers: { 1: 'a' }, comps: ['다', '가', '나'] },
  { name: '가상2', answers: { 1: 'b' }, comps: ['라', '나'] },
  { name: '가상3', answers: { 1: 'c' }, comps: ['마', '가', '없는역량'] },
];
const withPair = (p: ExprPlay, a: string, b: string): ExprPlay => acceptPair(p, [a, b])!;

describe('표현 월드컵 계산', () => {
  it('학생마다 역량 순서대로 문장 하나씩, 세 학생을 거쳐 끝남', () => {
    expect(studentComps(vs[0]!, order)).toEqual(['가', '나', '다']);
    expect(studentComps(vs[2]!, order)).toEqual(['가', '마', '없는역량']);
    let p = newPlay(order, vs);
    const seen: string[] = [];
    let n = 0;
    while (!p.done && n < 20) {
      const cur = current(p, vs, order)!;
      seen.push(`${cur.si}:${cur.comp}`);
      p = choose(withPair(p, `${n}a`, `${n}b`), vs, order, 0);
      n++;
    }
    expect(n).toBe(8);
    expect(seen).toEqual(['0:가', '0:나', '0:다', '1:나', '1:라', '2:가', '2:마', '2:없는역량']);
    expect(allPicks(p)).toEqual(['0a', '1a', '2a', '3a', '4a', '5a', '6a', '7a']);
    expect(p.picks.map((x) => x.length)).toEqual([3, 2, 3]);
    expect(current(p, vs, order)).toBeNull();
  });

  it('떨어진 표현은 다시 받지 않음(띄어쓰기 달라도)', () => {
    let p = withPair(newPlay(order, vs), '첫 표현임.', '둘째 표현임.');
    p = choose(p, vs, order, 1);
    expect(p.rejected).toEqual(['첫 표현임.']);
    expect(acceptPair(p, ['첫  표현임. ', '새 표현임.'])).toBeNull();
    expect(acceptPair(p, ['같음.', '같음.'])).toBeNull();
    expect(acceptPair(p, ['새 표현임.', '또 새 표현임.'])?.pair).toEqual(['새 표현임.', '또 새 표현임.']);
  });

  it('다듬기: 두 표현 모두 떨어지고 요청을 모음, 이전으로 되돌림', () => {
    const p0 = withPair(newPlay(order, vs), 'A안.', 'B안.');
    const r = refine(p0, 0, ' 더 짧게 ');
    expect(r.base).toBe('A안.');
    expect(r.request).toBe('더 짧게');
    expect(r.play.pair).toBeNull();
    expect(r.play.rejected).toEqual(['A안.', 'B안.']);
    expect(r.play.requests).toEqual(['더 짧게']);
    expect(r.play.refines).toBe(1);
    const back = undo(r.play);
    expect(back.pair).toEqual(['A안.', 'B안.']);
    expect(back.requests).toEqual([]);
    expect(back.hist.length).toBe(0);
    // 빈 요청은 모으지 않음
    expect(refine(p0, 1, '  ').play.requests).toEqual([]);
  });

  it('누적 맥락: 이 문장 요청·고른 이력이 쌓이고, 다음 문장에서는 앞 요청으로 이어짐', () => {
    let p = withPair(newPlay(order, vs), 'A안.', 'B안.');
    let r = refine(p, 0, '더 짧게');
    expect(r.play.sentReqs).toEqual(['더 짧게']);
    expect(r.play.trail).toEqual([{ chosen: 'A안.', notChosen: ['B안.'] }]);
    p = withPair(r.play, 'A2.', 'B2.');
    r = refine(p, 1, '끝을 바꿔');
    expect(r.play.sentReqs).toEqual(['더 짧게', '끝을 바꿔']);
    expect(r.play.trail[1]).toEqual({ chosen: 'B2.', notChosen: ['A2.'], request: '더 짧게' });
    p = withPair(r.play, 'A3.', 'B3.');
    r = refine(p, 0, '쉬운 말로');
    // 세 번째 다듬기: 이 문장 요청 셋이 순서대로
    expect(r.play.sentReqs).toEqual(['더 짧게', '끝을 바꿔', '쉬운 말로']);
    expect(globalRequests(r.play)).toEqual([]);
    // 고르면 다음 문장: 문장 요청·이력은 비고, 앞 요청은 이어지는 요청이 됨
    const next = choose(withPair(r.play, 'A4.', 'B4.'), vs, order, 0);
    expect(next.sentReqs).toEqual([]);
    expect(next.trail).toEqual([]);
    expect(globalRequests(next)).toEqual(['더 짧게', '끝을 바꿔', '쉬운 말로']);
    expect(ownPicks(next)).toEqual(['A4.']);
    // 다음 문장에서 새 요청: 이어진 요청 + 이 문장 요청으로 나뉨
    const r2 = refine(withPair(next, 'C.', 'D.'), 0, '협업 장면을 넣어');
    expect(globalRequests(r2.play)).toEqual(['더 짧게', '끝을 바꿔', '쉬운 말로']);
    expect(r2.play.sentReqs).toEqual(['협업 장면을 넣어']);
    // 다음 가상 학생으로: 앞 학생 고른 문장이 이어짐
    let q = r2.play;
    while (!q.done && q.si === 0) q = choose(withPair(q, `${q.step}x.`, `${q.step}y.`), vs, order, 0);
    expect(q.si).toBe(1);
    expect(carriedPicks(q)).toEqual(allPicks(q).slice(0, carriedPicks(q).length));
    expect(carriedPicks(q)).toContain('A4.');
    expect(ownPicks(q)).toEqual([]);
    expect(globalRequests(q)).toEqual(['더 짧게', '끝을 바꿔', '쉬운 말로', '협업 장면을 넣어']);
    // 이전으로 되돌리면 문장 요청·이력도 돌아감
    expect(undo(r.play).sentReqs).toEqual(['더 짧게', '끝을 바꿔']);
  });

  it('예전 저장본의 진행 상태(문장별 요청 없음)도 읽음', () => {
    const old = JSON.parse(JSON.stringify(newPlay(order, vs)));
    delete old.sentReqs;
    delete old.trail;
    old.requests = ['예전 요청'];
    old.hist = [{ ...old, hist: undefined }];
    const p = asPlay(old, order, vs)!;
    expect(p.sentReqs).toEqual([]);
    expect(p.trail).toEqual([]);
    expect(p.hist[0]!.sentReqs).toEqual([]);
    expect(globalRequests(p)).toEqual(['예전 요청']);
  });

  it('끝난 뒤 이전 → 마지막 문장으로 돌아감', () => {
    let p = newPlay(order, vs);
    while (!p.done) p = choose(withPair(p, `${p.si}${p.step}a`, `${p.si}${p.step}b`), vs, order, 0);
    const back = undo(p);
    expect(back.done).toBe(false);
    expect(current(back, vs, order)?.comp).toBe('없는역량');
    expect(back.pair).toEqual(['22a', '22b']);
  });

  it('저장된 진행은 역량 순서가 같을 때만 이어 씀', () => {
    const p = newPlay(order, vs);
    const json = JSON.parse(JSON.stringify(p));
    expect(asPlay(json, order, vs)).not.toBeNull();
    expect(asPlay(json, ['나', '가'], vs)).toBeNull();
    expect(asPlay(null, order, vs)).toBeNull();
  });
});

function xlsxFile(name: string): File {
  const aoa = [
    ['응답일시', '참여자', '자신의 학번과 이름을 쓰시오.(*)', '기억에 남는 단원은?(*)', '그 단원을 고른 이유는?(*)'],
    ['2026-12-07 12:13:38', '1', '20101 김가나', '화학 변화 단원의 산화 환원 실험', '박다라와 함께 실험하며 산화 환원을 이해했기 때문임'],
    ['2026-12-07 12:14:38', '2', '20102 박다라', '생태계와 환경 단원의 먹이 그물', '가나가 먹이 그물을 설명해 줘서 흥미가 생김'],
    ['2026-12-07 12:15:38', '3', '20103 이마바', '발전과 신재생 에너지 단원', '신재생 에너지의 장단점을 비교해 보았음'],
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '설문');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new File([buf], name);
}
const flush = async (n = 4) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[];

async function setup(t: 'subj' | 'club' = 'subj') {
  // 앞 시험이 띄운 표현 월드컵 AI 일(뒤에서 도는 중)이 끝나기를 기다림: 남아 있으면 새 화면이 예시 학생을 부르지 않음
  for (let i = 0; i < 400 && ['expr.students', 'expr.pair', 'expr.guide'].some(isBusy); i++) await new Promise((r) => setTimeout(r, 5));
  setMock(true);
  setMockDelay(0);
  await clearAll();
  replaceState(emptyState());
  document.body.innerHTML = '<div id="app"></div>';
  mountShell(document.getElementById('app')!);
  if (t === 'club') update((_w,s)=>{s.tab='club'});
  show('upload');
  await takeFile(xlsxFile(t === 'club' ? '방송반.xlsx' : '통합과학.xlsx'), t);
  const names = ['자료 해석', '협업 조율', '탐구 설계', '진로 연결', '끈기'];
  update((w) => {
    w.cup = {
      candidates: names.map((name) => ({ name, core: '지식정보처리', example: '예' })),
      play: null,
      order: [0, 1, 2, 3, 4],
    };
  });
}

describe('말투 화면', () => {
  it('문구, 칸 추가·지우기, 글 치면 크기만 고침', async () => {
    await setup();
    show('tone');
    expect($('.tone1 .label')?.textContent).toContain('예전에 작성한 세부능력 및 특기사항');
    expect($$('textarea.big').length).toBe(1);
    $('[data-act="add"]')!.click();
    expect($$('textarea.big').length).toBe(2);
    const ta = $$('textarea.big')[0] as HTMLTextAreaElement;
    ta.value = '실험을 설계함.';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    expect(work().tone.samples[0]).toBe('실험을 설계함.');
    expect(document.activeElement === ta || $$('textarea.big')[0] === ta).toBe(true); // 다시 그리지 않음
    expect($('[data-size="0"]')?.textContent).toBe('20바이트 · 8자');
    $('[data-x="1"]')!.click();
    expect($$('textarea.big').length).toBe(1);
  });

  it('동아리 탭에서는 「세특」 대신 「특기사항」', async () => {
    await setup('club');
    show('tone');
    expect($('.tone1 .label')?.textContent).toContain('예전 특기사항');
    expect($('textarea.big')?.getAttribute('aria-label')).toBe('예전 특기사항 1');
  });

  it('말투 분석: 결과를 같은 화면에서 보인 뒤 「다음 단계」로 표현 월드컵', async () => {
    await setup();
    show('tone');
    expect($('.task-nav [data-nav="next"]')).toBeNull();
    const ta = $('textarea.big') as HTMLTextAreaElement;
    ta.value = '산화 환원 실험에서 변인을 통제하여 결과를 정리함.';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    show('tone');
    $('[data-act="analyze"]')!.click();
    expect($('.ai-load')?.textContent).toContain('AI가 표현을 분석하고 있어요');
    expect($('.task-nav [data-nav="next"]')).toBeNull();
    await flush();
    expect(work().tone.used).toBe(true);
    expect(work().styleGuide).toContain('명사형');
    expect(state().screen).toBe('tone');
    expect($('.tone-result:not(.empty)')).not.toBeNull();
    expect(work().tone.samples[0]).toContain('산화 환원');
    expect(state().screen).toBe('tone');
  });

  it('구형 부품은 새 단계 이동을 제공하지 않고 저장된 동아리 지침을 보존', async () => {
    await setup('club');
    update((w) => {
      w.styleGuide = '예전 지침';
    });
    show('tone');
    $('[data-act="skip"]')!.click();
    expect(work().tone.used).toBe(false);
    expect(work().tone.skipped).toBeUndefined();
    expect(work().styleGuide).toBe('예전 지침');
    expect(state().screen).toBe('tone');
    expect(($('[data-act="skip"]') as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('표현 월드컵 화면', () => {
  it('예시 학생 → 두 표현 → 선택·다듬기·이전 → 이 말투로 확정', async () => {
    await setup();
    show('expr');
    await Promise.resolve();
    expect($('.ai-load')?.textContent).toContain('예시 학생');
    await flush();
    const e = work().expr!;
    expect(e.students.length).toBe(3);
    // AI로 보낸 학생 응답에 이름·학번이 없음(가짜 AI가 받은 것으로 만든 가상 학생)
    expect(JSON.stringify(e.students)).not.toMatch(/김가나|박다라|이마바|20101/);
    expect($$('.ver').length).toBe(2);
    expect($('[data-act="decide"]')).toBeNull();
    expect($('#sampleLead')?.textContent).toContain(`예시 학생(${e.students[0]!.name})의 응답을 보고`);
    expect($('#sampleLead')?.textContent).toContain('더 마음에 드는 쪽을 누르세요.');

    // 카드를 고르면 카드 안에 두 단추
    $$('.ver')[0]!.click();
    expect($('[data-act="choose"]')?.textContent).toBe('이 표현 선택');
    expect($('[data-act="refine"]')?.textContent).toBe('표현 다듬기');

    // 표현 다듬기 → 요청 입력 → 요청 반영
    const before = [...(asPlay(work().expr!.play, ['자료 해석', '협업 조율', '탐구 설계', '진로 연결', '끈기'], e.students)!.pair!)];
    $('[data-act="refine"]')!.click();
    expect($('[data-act="do-refine"]')?.textContent).toBe('요청 반영');
    const req = $('[data-role="req"]') as HTMLTextAreaElement;
    req.value = '더 짧게';
    req.dispatchEvent(new Event('input', { bubbles: true }));
    $('[data-act="do-refine"]')!.click();
    expect($('.ai-load')?.textContent).toContain('AI가 다듬고 있어요');
    await flush();
    expect(work().expr!.requests).toEqual(['더 짧게']);
    expect($('.chip.acc')?.textContent).toContain('요청: 더 짧게');
    const after = $$('.ver .ver-txt').map((x) => x.textContent);
    for (const t of before) expect(after).not.toContain(t);

    // 이전 문장 → 다듬기 전 표현으로
    $('[data-act="undo"]')!.click();
    expect($$('.ver .ver-txt').map((x) => x.textContent)).toEqual(before);
    expect(work().expr!.requests).toEqual([]);

    // 한 문장을 고르면 왼쪽 패널에 접이식 「선택한 문장」이 나타남
    $$('.ver')[0]!.click();
    $('[data-act="choose"]')!.click();
    await flush();
    expect($('details.chosen-fold summary')?.textContent).toContain('선택한 문장 (1개)');
    expect($('[data-act="decide"]')).toBeNull();

    // 끝까지 고르기
    let guard = 0;
    while (!$('[data-act="decide"]') && guard++ < 20) {
      if (!$$('.ver').length) await flush();
      $$('.ver')[1]!.click();
      $('[data-act="choose"]')!.click();
      await flush();
    }
    const total = e.students.reduce((a, s) => a + new Set(s.comps).size, 0);
    expect(work().expr!.chosen.length).toBe(total);
    expect($('.chosen-box')).not.toBeNull();
    expect($('[data-act="decide"]')?.textContent).toBe('이 표현으로 확정');
    $('[data-act="decide"]')!.click();
    expect($('.ai-load')?.textContent).toContain('AI가 표현을 살피고 있어요');
    await flush();
    expect(work().styleGuide).toContain('문장 끝');
    expect(state().screen).toBe('expr');
  });

  it('요청 칩: 이 문장 요청과 앞에서 이어진 요청을 나눠 보임, 다듬기 취소', async () => {
    await setup();
    show('expr');
    await flush();
    // 다듬기를 열었다가 취소하면 카드의 두 단추로 돌아옴
    $$('.ver')[0]!.click();
    $('[data-act="refine"]')!.click();
    expect($('[data-act="cancel-refine"]')?.textContent).toBe('취소');
    $('[data-act="cancel-refine"]')!.click();
    expect($('[data-role="req"]')).toBeNull();
    expect($('[data-act="choose"]')).toBeTruthy();
    // 요청 하나로 다듬기
    $('[data-act="refine"]')!.click();
    const req = $('[data-role="req"]') as HTMLTextAreaElement;
    req.value = '협업 장면을 더 구체적으로 넣어 주세요';
    req.dispatchEvent(new Event('input', { bubbles: true }));
    $('[data-act="do-refine"]')!.click();
    await flush();
    expect($$('#vbar .chip.acc').map((x) => x.textContent)).toEqual(['요청: 협업 장면을 더 구체적…']);
    expect($('#vbar .chip.acc')?.getAttribute('title')).toBe('협업 장면을 더 구체적으로 넣어 주세요');
    expect($('#vbar .chip.keep')).toBeNull();
    // 고르면 다음 문장: 같은 요청이 「앞 요청」 칩으로
    $$('.ver')[0]!.click();
    $('[data-act="choose"]')!.click();
    await flush();
    expect($('#vbar .chip.acc')).toBeNull();
    expect($$('#vbar .chip.keep').map((x) => x.textContent)).toEqual(['앞 요청: 협업 장면을 더 구체적…']);
  });

  it('역량 순서가 없으면 표현 월드컵은 잠기고 역량 월드컵으로 감(단계 막대에 이유)', async () => {
    await setup();
    update((w) => {
      w.cup = null;
    });
    routeShow('pairs');
    expect(state().screen).toBe('work');
    const exprBtn = $('#steps [data-go="pairs"]') as HTMLButtonElement;
    expect(exprBtn.disabled).toBe(true);
    expect(exprBtn.getAttribute('title')).toBe('역량 순서 정하기에서 순서를 먼저 확정해 주세요');
  });
});
