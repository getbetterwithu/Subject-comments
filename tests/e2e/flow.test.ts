/**
 * 처음부터 끝까지(모의 AI): 시작 → 설문 올리기(실제 통합과학 파일) → 역량 월드컵 → 말투(건너뛰기)
 * → 표현 월드컵 → 작업 표 전체 초안 → 엑셀 내보내기.
 * 화면이 아직 없는 단계는 it.todo. 화면이 나오면 todo를 it으로 바꿔 채움(단계끼리 상태를 이어 씀).
 * 실제 파일은 레포에 복사하지 않고 Downloads에서 읽음. 없으면 건너뜀. 학생 이름은 출력하지 않음.
 */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll, vi } from 'vitest';
import fs from 'node:fs';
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
import { batchOf, ruleCheck } from '../../src/app/workLogic';
import { setMockDelay } from '../../src/app/mockAi';
import { takeFile } from '../../src/app/screens/upload';
import { aiInputs } from '../../src/app/screens/cup.logic';

import { SCI_NAME, loadBuffer, realFile, responseRows, skipNoFile } from '../realSurvey';

const SCI = realFile(SCI_NAME);
const FILE_NAME = SCI_NAME;
// 컴퓨터마다 받은 파일의 응답 수가 다름(56명, 55명). 파일에서 센 줄 수를 기대값으로 씀
const ROWS = SCI ? responseRows(loadBuffer(SCI)) : 0;

const flush = async (n = 3): Promise<void> => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
/** 조건이 맞을 때까지 기다림(모의 AI 지연 0) */
async function until(cond: () => boolean, max = 400): Promise<void> {
  for (let i = 0; i < max && !cond(); i++) await new Promise((r) => setTimeout(r, 0));
  if (!cond()) throw new Error('기다린 조건이 끝내 맞지 않음');
}
const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[];
/** 원래 이름이 글에 몇 번 나오는지(이름 자체는 출력하지 않음) */
const nameHits = (text: string): number => {
  const names = work().survey!.detected.students.map((s) => s.name).filter(Boolean);
  return names.filter((n) => text.includes(n)).length;
};

// 일괄 작성이 다시 켜진 경우의 기존 동작도 검증한다.
vi.mock('../../src/app/features', () => ({ SHOW_BATCH_DRAFT: true }));

/** 다른 시험과 함께 돌 때 느려지는 단계(4 표현 월드컵, 5 전체 초안)의 시간 제한 */
const SLOW_MS = 20_000;

if (!SCI) describe('처음부터 끝까지(모의 AI, 통합과학)', () => skipNoFile(SCI_NAME));
describe.runIf(!!SCI)('처음부터 끝까지(모의 AI, 통합과학)', () => {
  beforeAll(async () => {
    setMock(true);
    setMockDelay(0);
    await clearAll();
    replaceState(emptyState());
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.getElementById('app')!);
  });

  it('0 시작 화면이 열림', () => {
    show('start');
    expect(state().screen).toBe('start');
    expect($('#screen h2')).not.toBeNull();
  });
  it('0 시작 화면 「새 작업」 → 설문 올리기', () => {
    $('[data-act="new"]')!.click();
    expect(state().screen).toBe('upload');
  });

  it('1 설문 올리기: 파일의 응답 수 · 13문항, 학번·이름 칸, 가리기 켬', async () => {
    await takeFile(new File([fs.readFileSync(SCI!)], FILE_NAME), 'subj');
    expect($('.drop-meta')?.textContent).toBe(`응답 ${ROWS}명 · 문항 13개 · 학번·이름 칸 찾음`);
    expect(work().survey!.title).toBe('통합과학');
    expect(work().mask).toBe(true);
    $('[data-act=next]')!.click();
    expect(state().screen).toBe('cup');
    console.log('[e2e] 1 설문: 응답', work().survey!.detected.students.length, '명, 쓸 문항', work().survey!.useQuestions.length, '개');
  });

  it('2 역량 월드컵: 후보 16개, 16번 고르고 순서 정함 → 말투', async () => {
    await flush();
    expect($$('.pick').length).toBe(2);
    let n = 0;
    while ($$('.pick').length && n < 40) {
      $$('.pick')[n % 2]!.click(); // 왼쪽·오른쪽 번갈아
      n++;
    }
    expect(n).toBe(16);
    $('[data-act=save]')!.click();
    expect(work().cup!.order!.length).toBe(16);
    expect(state().screen).toBe('tone');
    const top = work().cup!.order!.slice(0, 3).map((i) => work().cup!.candidates[i]!.name);
    console.log('[e2e] 2 역량 순서 1~3위:', top.join(', '));
  });

  it('3 말투: 예전 세특 없이 「건너뛰기」 → 표현 월드컵', () => {
    $('[data-act="skip"]')!.click();
    expect(work().tone.used).toBe(false);
    expect(state().screen).toBe('expr');
  });

  it('4 표현 월드컵: 다듬기 요청 1번, 떨어진 표현 재등장 없음, 「이 틀로 정하기」 → 말투 지침', async () => {
    const play = () => work().expr?.play as { pair: [string, string] | null; rejected: string[]; done: boolean; requests: string[] } | undefined;
    await until(() => !!play()?.pair || !!$('.err'));
    expect($('.err')).toBeNull();
    expect($('#sampleLead')?.textContent).toContain('더 마음에 드는 표현을 골라주세요.');
    let refined = false;
    let picks = 0;
    let reappear = 0;
    for (let guard = 0; guard < 60 && !play()!.done; guard++) {
      await until(() => !!play()!.pair && $$('.ver').length === 2);
      const pair = play()!.pair!;
      reappear += pair.filter((t) => play()!.rejected.includes(t)).length;
      $$('.ver')[0]!.click();
      if (!refined) {
        refined = true;
        $('[data-act="refine"]')!.click();
        const ta = $('[data-role="req"]') as HTMLTextAreaElement;
        ta.value = '더 짧게';
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        $('[data-act="do-refine"]')!.click();
        continue;
      }
      $('[data-act="choose"]')!.click();
      picks++;
    }
    expect(play()!.done).toBe(true);
    expect(reappear).toBe(0);
    expect(work().expr!.requests).toEqual(['더 짧게']);
    expect(work().expr!.chosen.length).toBe(picks);
    $('[data-act="decide"]')!.click();
    await until(() => state().screen === 'work');
    expect(work().styleGuide).toContain('요청: 더 짧게');
    console.log(`[e2e] 4 표현 월드컵: 고른 문장 ${picks}개, 다듬기 1번, 떨어진 표현 ${play()!.rejected.length}개 재등장 ${reappear}`);
  }, SLOW_MS);

  it('5 작업 표: 전체 초안 → 모두 초안 또는 근거 부족, 1단계 검수 표시', async () => {
    const w = work();
    $('[data-act="batch"]')!.click();
    await until(() => !batchOf(w).running, 2000);
    const list = w.survey!.detected.students;
    const st = list.map((s) => w.students[String(s.row)]?.status ?? '대기');
    const n = (x: string) => st.filter((y) => y === x).length;
    expect(n('초안') + n('근거 부족')).toBe(list.length);
    expect($('#meta')?.textContent).toContain(`초안 ${n('초안')}`);
    expect($$('#rows [data-row]').length).toBe(list.length);
    // 초안 문장에 원래 이름이 없음
    const drafts = list.map((s) => w.students[String(s.row)]?.draft ?? '').join('\n');
    expect(nameHits(drafts)).toBe(0);
    console.log(`[e2e] 5 전체 초안: 초안 ${n('초안')}명, 근거 부족 ${n('근거 부족')}명, 오류 ${n('오류')}명`);
  }, SLOW_MS);

  it('5 학생 상세: 초안 고치기 → 바이트·1단계 바로 다시, 「다시 검수」 → 3단계 지적', async () => {
    const w = work();
    const row = w.survey!.detected.students.find((s) => w.students[String(s.row)]?.draft)!.row;
    $(`#rows [data-row="${row}"]`)!.click();
    await until(() => !!$('#dr'));
    const ta = $('#dr') as HTMLTextAreaElement;
    const text = `교내 대회에서 매우 뛰어남. ${ta.value}`;
    ta.value = text;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    expect(w.students[String(row)]!.draft).toBe(text);
    expect($('#drb .bnum')?.textContent).toBe(ruleCheck('subj', w, text).bytes.toLocaleString('ko-KR'));
    expect($('#checks')?.textContent).toContain('대회');
    expect($('[data-act="review"]')).not.toBeNull();
    $('[data-act="review"]')!.click();
    await until(() => w.students[String(row)]!.reviewedDraft === text);
    expect(w.students[String(row)]!.review!.some((r) => r.stage === 3)).toBe(true);
    await until(() => !!$('#checks .st.warn'));
    expect($('#checks')?.textContent).toContain('응답에 없는 정도 표현');
  });

  it('6 내보내기: 엑셀 내려받기 → 과목 탭, 파일 이름, 받을 학생 수', async () => {
    $('#steps [data-go="export"]')!.click();
    expect(state().screen).toBe('export');
    const blobs: Blob[] = [];
    URL.createObjectURL = vi.fn((b: Blob) => (blobs.push(b), 'blob:x')) as typeof URL.createObjectURL;
    URL.revokeObjectURL = vi.fn();
    let name = '';
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      name = this.download;
    });
    $('[data-act=xlsx]')!.click();
    click.mockRestore();
    expect(name).toMatch(/^통합과학_세특_\d{8}\.xlsx$/);
    const wb = XLSX.read(new Uint8Array(await blobs[0]!.arrayBuffer()), { type: 'array' });
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['통합과학']!, { header: 1 });
    expect(aoa[0]).toEqual(['학번', '이름', '최종 세특', '바이트']);
    const w = work();
    const withDraft = Object.values(w.students).filter((x) => x.draft && x.status !== '근거 부족').length;
    expect(aoa.length - 1).toBe(withDraft);
    const summary = $$('.label').map((e) => e.textContent).filter(Boolean).join(',');
    console.log(`[e2e] 6 내보내기: 엑셀 줄 ${aoa.length - 1}, 다시 볼 학생 ${$$('.rowline').length}명, 요약 칸 ${summary}`);
  });
});
