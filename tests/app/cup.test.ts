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
import { state, replaceState, emptyState, clearAll, work, update } from '../../src/app/store';
import { setMock } from '../../src/app/ai';
import { setMockDelay } from '../../src/app/mockAi';
import { takeFile } from '../../src/app/screens/upload';
import { newPlay, choose, ranking, undo, matchesLeft, curPair, bracketSize, aiInputs } from '../../src/app/screens/cup.logic';
import { compOrder } from '../../src/app/workLogic';
import { compOrder as exprCompOrder } from '../../src/app/screens/expr.logic';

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

describe('역량 순서 화면', () => {
  it('16강 대진: 16번 대결, 이전, 최종 순서 16개', () => {
    let p = newPlay(16);
    expect(matchesLeft(p.b)).toBe(16);
    let guard = 0;
    while (!p.b.done && guard++ < 40) {
      const [a, b] = curPair(p.b);
      p = choose(p, Math.min(a, b), Math.max(a, b)); // 번호 작은 쪽이 이김
    }
    expect(guard).toBe(16);
    const r = ranking(p.b);
    expect(r.length).toBe(16);
    expect(new Set(r).size).toBe(16);
    expect(r[0]).toBe(0);
    expect(r[1]).toBe(8);
    const back = undo(p);
    expect(back.b.done).toBe(false);
    expect(matchesLeft(back.b)).toBe(1);
  });

  it('지난 대결 단추는 무시', () => {
    const p = newPlay(16);
    const p2 = choose(p, 0, 1);
    expect(choose(p2, 0, 1)).toBe(p2);
  });

  it('후보 수를 자르지 않고 모두 보존', () => {
    expect(bracketSize(16)).toBe(16);
    expect(bracketSize(20)).toBe(20);
    expect(bracketSize(12)).toBe(12);
    expect(bracketSize(5)).toBe(5);
    let p = newPlay(8);
    while (!p.b.done) {
      const [a, b] = curPair(p.b);
      p = choose(p, a, b);
    }
    expect(ranking(p.b).length).toBe(8);
  });

  it('화면: 후보를 받으면 한 목록에 받은 순서로 놓이고 바로 저장됨', async () => {
    setMock(true);
    setMockDelay(0);
    await clearAll();
    replaceState(emptyState());
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.getElementById('app')!);
    show('upload');
    await takeFile(xlsxFile('통합과학.xlsx'), 'subj');
    // AI로 가는 입력에 이름·학번이 없음
    const inp = aiInputs(work());
    const sent = JSON.stringify(inp);
    for (const x of ['김가나', '박다라', '이마바', '20101', '가나가']) expect(sent).not.toContain(x);
    expect(inp.students.map((s) => s.label)).toEqual(['학생 A', '학생 B', '학생 C']);
    show('cup');
    expect($('.ai-load')).not.toBeNull();
    await flush();
    await flush();
    // 받자마자 처음 순서(받은 순서)가 저장되어 따로 확정하지 않아도 다음 단계가 열림
    expect($$('.rk-row').length).toBe(16);
    expect($$('.rk-row').map((r) => r.dataset.cand)).toEqual(Array.from({ length: 16 }, (_, i) => String(i)));
    expect(work().cup!.order).toBeNull();
    expect(work().cup!.used).toBeUndefined();
    expect($('#todo')?.textContent).not.toContain('확정한 역량 순서를 확인하세요');
    expect(($('[data-nav="next"]') as HTMLButtonElement).disabled).toBe(false);
    // 횟수를 모르므로 지어 보이지 않음
    expect($('.rk-wrap')?.textContent).not.toMatch(/응답 \d+명/);
    expect($('.rk-sub')?.textContent).toContain('처음 순서는 받은 순서입니다');
    expect($('.rk-wrap')?.textContent).not.toContain('월드컵');
    expect($('.h2')?.textContent).toBe('역량 순서 정하기');
    expect($('.rk-cut-badge')?.textContent).toBe('이 선 아래는 세특에 쓰지 않음');
  });

  const setup = async (n: number, extra: { order?: number[] | null; used?: number; play?: unknown } = {}) => {
    setMock(true);
    setMockDelay(0);
    await clearAll();
    replaceState(emptyState());
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.getElementById('app')!);
    await takeFile(xlsxFile('통합과학.xlsx'), 'subj');
    const cands = Array.from({ length: n }, (_, i) => ({ name: `역량${i}`, core: '지식정보처리', example: '' }));
    update((w) => void (w.cup = { candidates: cands, play: extra.play ?? null, order: extra.order ?? null, ...(extra.used !== undefined ? { used: extra.used } : {}) }));
    show('cup');
    return cands;
  };
  const names = () => $$('.rk-row .rk-name').map((e) => e.textContent);

  it('단추: 맨 위로·▲▼·쓰지 않음/다시 쓰기가 바뀔 때마다 저장되고, 마지막 하나는 내릴 수 없음', async () => {
    await setup(3);
    $$('.rk-row')[2]!.querySelector<HTMLElement>('[data-act=top]')!.click();
    expect(names()).toEqual(['역량2', '역량0', '역량1']);
    expect(work().cup!.order).toEqual([2, 0, 1]);
    $$('.rk-row')[0]!.querySelector<HTMLElement>('[data-act=down]')!.click();
    expect(work().cup!.order).toEqual([0, 2, 1]);
    $$('.rk-row')[2]!.querySelector<HTMLElement>('[data-act=toggle]')!.click();
    expect(work().cup!.used).toBe(2);
    expect($$('.rk-row.unused').map((r) => r.querySelector('.rk-name')?.textContent)).toEqual(['역량1']);
    expect($$('.rk-row.unused')[0]!.querySelector('.rk-no')?.textContent).toBe('제외');
    // 기준선은 쓰는 역량과 쓰지 않는 역량 사이에 있음
    const kids = [...$('#rkList')!.children].map((e) => e.classList.contains('rk-cut') ? '선' : e.querySelector('.rk-name')?.textContent);
    expect(kids).toEqual(['역량0', '역량2', '선', '역량1']);
    $$('.rk-row')[0]!.querySelector<HTMLElement>('[data-act=toggle]')!.click();
    expect(work().cup!.used).toBe(1);
    expect($$('.rk-row')[0]!.querySelector<HTMLButtonElement>('[data-act=toggle]')!.disabled).toBe(true);
    $$('.rk-row')[2]!.querySelector<HTMLElement>('[data-act=toggle]')!.click();
    expect(work().cup!.used).toBe(2);
    expect(compOrder(work())).toEqual(['역량2', '역량1']);
    expect(exprCompOrder(work())).toEqual(['역량2', '역량1']);
  });

  it('방향키(↑↓)와 Home으로 옮기고 같은 역량에 초점이 남음', async () => {
    await setup(4);
    const key = (pos: number, k: string) => $$('.rk-row')[pos]!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    key(1, 'ArrowDown');
    expect(work().cup!.order).toEqual([0, 2, 1, 3]);
    await flush();
    expect((document.activeElement as HTMLElement).dataset.cand).toBe('1');
    key(2, 'ArrowUp');
    expect(work().cup!.order).toEqual([0, 1, 2, 3]);
    key(3, 'Home');
    expect(work().cup!.order).toEqual([3, 0, 1, 2]);
    key(0, 'ArrowUp');
    expect(work().cup!.order).toEqual([3, 0, 1, 2]);
  });

  it('끌기: 기준선을 넘기면 쓰지 않음으로, 되돌려 놓으면 다시 씀', async () => {
    await setup(3);
    const drag = (pos: number, toY: number) => {
      const rows = $$('.rk-row');
      rows.forEach((r, i) => { r.getBoundingClientRect = () => ({ top: i * 50, height: 40, bottom: i * 50 + 40, left: 0, right: 0, width: 0, x: 0, y: 0, toJSON: () => '' }) as DOMRect; });
      const cut = $('[data-cut]');
      if (cut) cut.getBoundingClientRect = () => ({ top: 160, height: 20, bottom: 180, left: 0, right: 0, width: 0, x: 0, y: 0, toJSON: () => '' }) as DOMRect;
      const h = rows[pos]!.querySelector<HTMLElement>('[data-handle]')!;
      const ev = (type: string, y: number) => { const e = new Event(type, { bubbles: true, cancelable: true }); Object.assign(e, { clientY: y, button: 0, pointerId: 1 }); h.dispatchEvent(e); };
      const y0 = pos * 50 + 20;
      ev('pointerdown', y0);
      ev('pointermove', toY);
      ev('pointerup', toY);
    };
    drag(0, 190); // 선(160~180) 아래
    expect(work().cup!.used).toBe(2);
    expect(work().cup!.order).toEqual([1, 2, 0]);
    expect($$('.rk-row')[2]!.classList.contains('unused')).toBe(true);
    drag(2, 5); // 선 위 맨 위
    expect(work().cup!.used).toBe(3);
    expect(work().cup!.order![0]).toBe(0);
  });

  it('옛 저장본: 대결을 끝낸 순서는 그대로 열고, 쓰지 않음 수가 있으면 따름', async () => {
    await setup(3, { order: [2, 0, 1], used: 2 });
    expect(names()).toEqual(['역량2', '역량0', '역량1']);
    expect($$('.rk-row.unused').length).toBe(1);
    expect(work().cup!.order).toEqual([2, 0, 1]);
  });

  it('옛 저장본: 보기만 해서는 보존하고 다음 단계에서 받은 순서를 저장', async () => {
    const cands = Array.from({ length: 3 }, (_, i) => ({ name: `역량${i}`, core: '지식정보처리', example: '' }));
    const p = choose(newPlay(3, cands), 0, 1);
    await setup(3, { play: p, order: null });
    expect(names()).toEqual(['역량0', '역량1', '역량2']);
    expect(work().cup!.order).toBeNull();
    expect(work().cup!.play).toEqual(p);
    $('[data-nav="next"]')!.click();
    expect(work().cup!.order).toEqual([0, 1, 2]);
    expect(work().cup!.used).toBe(3);
  });

  it('쓰지 않음으로 내린 역량은 초안 쪽(compOrder)에 넘어가지 않음', async () => {
    await setup(3, { order: [1, 0, 2], used: 1 });
    expect(compOrder(work())).toEqual(['역량1']);
  });
});
