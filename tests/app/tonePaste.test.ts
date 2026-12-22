// 말투 화면: 엑셀·구글 시트·한글 표에서 여러 칸을 붙이면 칸 하나를 예전 세특 하나로 나눔. 합성 자료만 씀.
import { describe, it, expect, beforeEach } from 'vitest';
import '../../src/app/screens/upload';
import '../../src/app/screens/tone';
import { mountShell, show as routeShow, refresh } from '../../src/app/router';
import { clearAll, emptyState, replaceState, state, update } from '../../src/app/store';
import { cellsFromTsv, mergeIntoSamples, MAX_TONE_SAMPLES, pasteCells, sortCells } from '../../src/app/screens/tone.logic';

const A = '실험 결과를 표로 정리하여 변인 사이의 관계를 설명함.';
const B = '조사한 사례를 바탕으로 에너지 전환 과정을 도식으로 나타냄.';
const C = '모둠 토의에서 근거를 들어 자신의 의견을 논리적으로 주장함.';
const D = '그래프의 기울기 의미를 축의 단위와 연결하여 해석함.';

function show(id: import('../../src/types').ScreenId) {
 if(id === 'tone'){ update((_w,s)=>{s.screen=id});refresh(); }else routeShow(id);
}
const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[];
const samples = () => state().works.subj.tone.samples;

/** jsdom에는 ClipboardEvent가 없어 Event에 clipboardData를 붙여 보냄 */
function paste(target: Element, data: { html?: string; plain?: string }): Event {
  const e = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'clipboardData', {
    value: { getData: (t: string) => (t === 'text/html' ? data.html ?? '' : t === 'text/plain' ? data.plain ?? '' : '') },
  });
  target.dispatchEvent(e);
  return e;
}

beforeEach(async () => {
  await clearAll();
  replaceState(emptyState());
  document.body.innerHTML = '<div id="app"></div>';
  mountShell(document.getElementById('app')!);
  update((w) => {
    w.survey = { fileName: 'a.xlsx', table: { sheetName: 's', sheetNames: ['s'], headers: [], rows: [] }, detected: { columns: [], questions: [], students: [], missingIdentity: false }, useQuestions: [1], title: '과학', common: false, firstSemester: '' };
  });
  show('tone');
});

describe('표 붙여넣기(화면)', () => {
  it('표 html 세 칸 → 상자 세 개, 칸 안 줄바꿈 유지, 안내 한 줄', () => {
    const html = `<table><tr><td>${A}</td></tr><tr><td>${B}<br>${D}</td></tr><tr><td>${C}</td></tr></table>`;
    const e = paste($('textarea[data-i="0"]')!, { html, plain: `${A}\n"${B}\n${D}"\n${C}` });
    expect(e.defaultPrevented).toBe(true);
    expect(samples()).toEqual([A, `${B}\n${D}`, C]);
    expect($$('textarea.big')).toHaveLength(3);
    expect($('.tone-paste-note')?.textContent).toContain('칸 3개를 예전에 작성한 세부능력 및 특기사항 3개로 나눠 넣었습니다');
    expect($('.tone-paste-note')?.getAttribute('role')).toBe('status');
  });

  it('평범한 글(한 칸·줄바꿈만)은 나누지 않고 기본 붙여넣기', () => {
    const e = paste($('textarea[data-i="0"]')!, { plain: `${A}\n${B}` });
    expect(e.defaultPrevented).toBe(false);
    expect(samples()).toEqual(['']);
  });

  it('채워진 상자에 붙이면 그 아래에 새 상자로 이어 붙임', () => {
    update((w) => void (w.tone.samples = [D]));
    show('tone');
    paste($('textarea[data-i="0"]')!, { plain: `${A}\t${B}` });
    expect(samples()).toEqual([D, A, B]);
  });

  it('짧은 칸·제목·숫자뿐인 칸은 건너뛰고 건너뛴 수를 알림, 되돌리기 가능', () => {
    paste($('textarea[data-i="0"]')!, { plain: `과목\t2025\n${A}\t네\n${B}\t` });
    expect(samples()).toEqual([A, B]);
    expect($('.tone-paste-note')?.textContent).toContain('3개는 건너뛰었습니다');
    $('[data-act="undoPaste"]')!.click();
    expect(samples()).toEqual(['']);
  });

  it('위 칸과 합치기', () => {
    paste($('textarea[data-i="0"]')!, { plain: `${A}\t${B}` });
    $('[data-join="1"]')!.click();
    expect(samples()).toEqual([`${A}\n${B}`]);
  });

  it('상한을 넘으면 넘친 개수를 알리고 넣지 않음', () => {
    const many = Array.from({ length: MAX_TONE_SAMPLES + 3 }, (_, i) => `${A.slice(0, -1)} ${i + 1}번째임.`).join('\t');
    paste($('textarea[data-i="0"]')!, { plain: many });
    expect(samples()).toHaveLength(MAX_TONE_SAMPLES);
    expect($('.tone-paste-note')?.textContent).toContain(`넘친 3개는 넣지 않았습니다`);
  });
});

describe('붙여넣기 해석(순수 함수)', () => {
  it('TSV 두 열 두 행 → 칸 네 개(행 → 열 순서)', () => {
    expect(pasteCells('', `${A}\t${B}\n${C}\t${D}\n`)).toEqual([A, B, C, D]);
  });
  it('엑셀식 따옴표 칸: 칸 안 줄바꿈·탭과 「""」', () => {
    expect(cellsFromTsv(`"${A}\n둘째 줄"\t"따옴표 ""안""\t탭"`)).toEqual([`${A}\n둘째 줄`, '따옴표 "안"\t탭']);
  });
  it('표 html이 있으면 plain보다 먼저 씀', () => {
    expect(pasteCells(`<table><tr><td>${A}</td><td>${B}</td></tr></table>`, 'x')).toEqual([A, B]);
  });
  it('칸이 하나뿐이면 나누지 않음', () => {
    expect(pasteCells(`<table><tr><td>${A}</td></tr></table>`, A)).toBeNull();
    expect(pasteCells('', A)).toBeNull();
  });
  it('건너뛸 칸 분류', () => {
    expect(sortCells(['', '  ', '1,234', '제목', '네', A])).toEqual({ kept: [A], skipped: 3 });
  });
  it('빈 상자에 붙이면 그 자리부터 채움', () => {
    expect(mergeIntoSamples(['', D], 0, [A, B]).samples).toEqual([A, B, D]);
  });
});
