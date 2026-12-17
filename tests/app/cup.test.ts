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
import { newPlay, choose, ranking, undo, matchesLeft, curPair, bracketSize, aiInputs, roundByeIndex } from '../../src/app/screens/cup.logic';

function xlsxFile(name: string): File {
  const aoa = [
    ['응답일시', '참여자', '자신의 학번과 이름을 쓰시오.(*)', '과학부장으로 활동했나요?(*)', '기억에 남는 단원은?(*)', '2번에서 그 단원을 고른 까닭은?(*)'],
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

describe('역량 월드컵', () => {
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

  it('화면: 가짜 AI로 후보를 받아 끝까지 고르고 순서를 정함', async () => {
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
    expect($$('.pick').length).toBe(2);
    expect($('.sample-note')?.textContent).toBe('후보 16개 · 응답 3명');
    expect($('.lead')?.textContent).toBe('두 역량 가운데 세특에 먼저 담고 싶은 쪽을 누르세요.');
    for (let i = 0; i < 16; i++) $$('.pick')[0]!.click();
    expect($('.final')).not.toBeNull();
    expect($$('.final li').length).toBe(16);
    expect($('[data-act=save]')?.textContent).toBe('이 순서로 확정');
    $('[data-act=save]')!.click();
    expect(work().cup!.order!.length).toBe(16);
    expect(state().screen).toBe('tone');
    // 돌아오면 정한 순서가 보임
    show('cup');
    expect($$('.final li').length).toBe(16);
    expect($$('.ap-t').map((e) => e.textContent)).toEqual(['역량 5개가 보이는 학생', '역량 2개가 보이는 학생']);
  });

  it('후보가 8개면 적용 예 제목도 보이는 수(3개)대로', async () => {
    setMock(true);
    setMockDelay(0);
    await clearAll();
    replaceState(emptyState());
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.getElementById('app')!);
    await takeFile(xlsxFile('통합과학.xlsx'), 'subj');
    const cands = Array.from({ length: 8 }, (_, i) => ({ name: `역량${i}`, core: '지식정보처리', example: '' }));
    let p = newPlay(8, cands);
    while (!p.b.done) {
      const [a, b] = curPair(p.b);
      p = choose(p, a, b);
    }
    update((w) => void (w.cup = { candidates: cands, play: p, order: null }));
    show('cup');
    expect($$('.ap-t').map((e) => e.textContent)).toEqual(['역량 3개가 보이는 학생']);
    expect($$('.ap .chip').length).toBe(3);
  });

  it('홀수 후보(7개)는 부전승 표시와 라운드 흐름 SVG를 보이고 7개 순위를 모두 확정함', async () => {
    setMock(true);
    setMockDelay(0);
    await clearAll();
    replaceState(emptyState());
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.getElementById('app')!);
    await takeFile(xlsxFile('통합과학.xlsx'), 'subj');
    const cands = Array.from({ length: 7 }, (_, i) => ({ name: `역량${i + 1}`, core: '지식정보처리', example: `예시 ${i + 1}` }));
    const p0 = newPlay(7, cands);
    expect(roundByeIndex(p0.b)).toBe(6);
    update((w) => void (w.cup = { candidates: cands, play: p0, order: null }));
    show('cup');
    expect($('.round')?.textContent).toContain('부전승: 역량7');
    expect($('.brk-svg-wrap svg')).not.toBeNull();
    expect($('.brk li.bye')?.textContent).toContain('부전승');
    expect($('[data-act="undo"]')?.textContent).toBe('이전 대결');
    expect($('[data-act="reset"]')?.textContent).toBe('대결 다시 시작');
    let guard = 0;
    while (!$('.final') && guard++ < 20) $$('.pick')[0]!.click();
    expect($$('.final li').length).toBe(7);
    expect($('[data-act="save"]')?.textContent).toBe('이 순서로 확정');
  });
});
