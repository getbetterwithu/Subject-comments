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
import { state, replaceState, emptyState, clearAll, work } from '../../src/app/store';
import { setMock } from '../../src/app/ai';
import { setMockDelay } from '../../src/app/mockAi';
import { takeFile } from '../../src/app/screens/upload';
import { guessTitle } from '../../src/app/screens/upload.logic';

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
    expect($('.drop-meta')?.textContent).toContain('응답 3명 · 문항 4개 · 학번·이름 칸 찾음');
    const rows = $$('.qtable tr');
    expect(rows.length).toBe(1 + 1 + 1 + 3); // 머리, 메타, 학번·이름, 문항 3
    expect(rows[1]!.textContent).toContain('응답일시 · 참여자');
    expect(rows[3]!.textContent).toContain('짧은 답');
    expect(rows[3]!.textContent).toContain('역할 참고');
    expect(rows[4]!.textContent).toContain('초안 근거');
    expect($('[data-act=mask]')?.classList.contains('on')).toBe(true);
    // 문항 끄기
    const box = $('input[data-q="3"]') as HTMLInputElement;
    box.checked = false;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    expect(work().survey!.useQuestions).toEqual([2, 4]);
    expect($$('.qtable tr')[4]!.classList.contains('off')).toBe(true);
    // 공통과목, 1학기 세특 → 남은 한도
    $('[data-act=common]')!.click();
    const ta = $('[data-act=first]') as HTMLTextAreaElement;
    ta.value = '가'.repeat(250);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    expect($('.drop .chip')?.textContent).toBe('남은 한도 750바이트');
    // 다음 → 역량 월드컵
    $('[data-act=next]')!.click();
    expect(state().screen).toBe('cup');
  });

  it('읽을 수 없는 파일', async () => {
    await takeFile(new File(['아무 글'], 'x.csv'), 'subj');
    expect(work().survey).toBeNull();
    expect($('.err')?.textContent).toBe('읽을 수 없는 파일입니다');
  });

  it('파일 이름 짐작', () => {
    expect(guessTitle('TalkFile_2026 2학기 방송반 활동.xlsx.xlsx')).toBe('방송반');
    expect(guessTitle('물리학Ⅰ 설문.csv')).toBe('물리학Ⅰ');
  });
});


// 받은 실제 설문으로 화면 확인(파일이 없는 컴퓨터에서는 건너뜀). 이름은 출력하지 않음
import fs from 'node:fs';
const SCI = '/Users/cholhohuh/Downloads/TalkFile_2026 2학기 통합과학 수업 돌아보기!.xlsx.xlsx';
describe.runIf(fs.existsSync(SCI))('실제 통합과학 설문', () => {
  it('응답 56명 · 문항 13개, 문항 표 12줄 + 학번·이름', async () => {
    setMock(true);
    await clearAll();
    replaceState(emptyState());
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.getElementById('app')!);
    show('upload');
    const b = fs.readFileSync(SCI);
    await takeFile(new File([b], 'TalkFile_2026 2학기 통합과학 수업 돌아보기!.xlsx.xlsx'), 'subj');
    expect(document.querySelector('.drop-meta')?.textContent).toBe('응답 56명 · 문항 13개 · 학번·이름 칸 찾음');
    expect(document.querySelectorAll('.qtable input[data-q]').length).toBe(12);
    expect(work().survey!.title).toBe('통합과학');
    const names = work().survey!.detected.students.map((s) => s.name).filter(Boolean);
    const { aiInputs } = await import('../../src/app/screens/cup.logic');
    const sent = JSON.stringify(aiInputs(work()));
    expect(names.filter((n) => sent.includes(n)).length).toBe(0);
  });
});
