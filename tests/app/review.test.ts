/** 마지막 검토에서 나온 것: 예전 세특 가리기, 덮어쓰기 확인, 한도 없음 */
import { describe, it, expect, beforeEach } from 'vitest';
import '../../src/app/screens/start';
import '../../src/app/screens/upload';
import '../../src/app/screens/work';
import '../../src/app/screens/export';
import { mountShell, show } from '../../src/app/router';
import { replaceState, emptyState, clearAll, update, work, state, student, importJson, exportJson, hasDrafts, FormatError } from '../../src/app/store';
import { setMock } from '../../src/app/ai';
import { setMockDelay } from '../../src/app/mockAi';
import { detectSurvey } from '../../src/survey/detect';
import { toneSamplesForAi, noRoom, runDraft, batchTargets } from '../../src/app/workLogic';
import { summarize } from '../../src/app/screens/export.logic';
import type { SheetTable } from '../../src/survey/types';

const LONG = '무역풍이 약해지면서 해수 온도가 바뀌고 그것이 다른 나라의 날씨까지 바꾼다는 점이 흥미로웠다';
function seed(common = false, firstSemester = ''): void {
  const t: SheetTable = {
    sheetName: 's',
    sheetNames: ['s'],
    headers: ['응답일시', '자신의 학번과 이름을 쓰시오.(*)', '기억에 남는 단원과 이유(*)', '흥미로웠던 개념과 이유(*)'],
    rows: [
      ['2026-12-01', '20201 가나다', LONG, LONG + ' 그래서 더 찾아보았다'],
      ['2026-12-01', '20202 라마바', LONG + ' 다시 정리했다', LONG],
    ],
  };
  const detected = detectSurvey(t);
  update((w) => {
    w.survey = { fileName: 'a.xlsx', table: t, detected, useQuestions: detected.questions.map((q) => q.no), title: '통합과학2', common, firstSemester };
  });
}
const $ = (s: string) => document.querySelector(s) as HTMLElement | null;

beforeEach(async () => {
  setMock(true);
  setMockDelay(0);
  await clearAll();
  replaceState(emptyState());
  document.body.innerHTML = '<div id="app"></div>';
  mountShell(document.getElementById('app')!);
});

describe('예전 세특을 AI로 보낼 때', () => {
  it('학번·이름 제외가 켜져 있으면 이 반 학생 이름·학번을 가린다', () => {
    seed();
    update((w) => void (w.tone.samples = ['가나다 학생은 실험을 주도함. 20202 학생과 협력함.', '', '나다가 발표를 맡음.']));
    const out = toneSamplesForAi(work());
    expect(out.length).toBe(2);
    expect(out.join(' ')).not.toContain('가나다');
    expect(out.join(' ')).not.toContain('20202');
    expect(out[0]).toContain('실험을 주도함');
  });
  it('꺼져 있으면 그대로 보낸다', () => {
    seed();
    update((w) => {
      w.mask = false;
      w.tone.samples = ['가나다 학생은 실험을 주도함.'];
    });
    expect(toneSamplesForAi(work())).toEqual(['가나다 학생은 실험을 주도함.']);
  });
});

describe('지금 작업을 덮어쓰기 전에', () => {
  it('초안이 있으면 「작업 불러오기」는 한 번 더 눌러야 하고, 백업 단추가 함께 보인다', () => {
    seed();
    update((w) => void (student(w, 0).draft = '초안임.'));
    expect(hasDrafts()).toBe(true);
    show('start');
    expect($('[data-act="save"]')?.textContent).toBe('파일로 저장');
    const b = $('[data-act="load"]')!;
    b.click();
    expect(b.textContent).toBe('지금 작업 바꾸기');
    expect(work().students['0']?.draft).toBe('초안임.');
  });
  it('초안이 없으면 백업 단추가 없다', () => {
    show('start');
    expect($('[data-act="save"]')).toBeNull();
  });
  it('형식이 다른 파일은 지금 작업을 바꾸지 않는다', () => {
    seed();
    update((w) => void (student(w, 0).draft = '초안임.'));
    const good = exportJson();
    expect(() => importJson('{"app":"seteuk-studio","version":99}')).toThrow(FormatError);
    expect(() => importJson('{"app":"x"}')).toThrow(FormatError);
    expect(work().students['0']?.draft).toBe('초안임.');
    importJson(good);
    expect(work().students['0']?.draft).toBe('초안임.');
  });
  it('초안이 있으면 「다른 파일」은 한 번 더 눌러야 함(파일 저장은 설정 「이 작업」에서)', () => {
    seed();
    update((w) => void (student(w, 0).draft = '초안임.'));
    show('upload');
    expect($('[data-act="backup"]')).toBeNull();
    const b = $('[data-act="other"]')!;
    b.click();
    expect(b.textContent).toBe('초안 지우고 다른 파일');
    expect(work().students['0']?.draft).toBe('초안임.');
    expect(work().survey?.fileName).toBe('a.xlsx');
  });
  it('초안이 없어도 설문 화면에 백업 단추가 없다', () => {
    seed();
    show('upload');
    expect($('[data-act="backup"]')).toBeNull();
  });
});

describe('한도 없음', () => {
  it('공통과목 1학기 세특이 한도를 다 쓰면 AI를 부르지 않고 「한도 없음」으로 보인다', async () => {
    seed(true, '가'.repeat(480)); // 1,440바이트 → 남은 양 60
    const w = work();
    expect(noRoom('subj', w)).toBe(true);
    expect(batchTargets(w, 'subj')).toEqual([]);
    await runDraft('subj', w, 0);
    expect(w.students['0']?.draft ?? '').toBe('');
    show('work');
    expect($('#pills')?.textContent).toContain('한도 없음');
    expect($('#meta')?.textContent).toContain('한도 없음 2');
    expect(($('#batchBtn') as HTMLButtonElement).disabled).toBe(true);
    expect($('[data-act="draft"]')).toBeNull();
    const sum = summarize('subj', w);
    expect(sum.noRoom).toBe(2);
    expect(sum.noDraft).toBe(0);
    show('export');
    expect($('#screen')?.textContent).toContain('한도 없음');
  });
  it('남은 양이 충분하면 평소대로', () => {
    seed(true, '가'.repeat(200));
    expect(noRoom('subj', work())).toBe(false);
    expect(summarize('subj', work()).noRoom).toBe(0);
    expect(state().works.subj.survey?.common).toBe(true);
  });
});

import { saveNow, loadSaved, saveBlock, isDirty, currentSession } from '../../src/app/store';
import { idbSet, idbGet } from '../../src/app/storage';
import { runReview, restoreDraft, maskTexts } from '../../src/app/workLogic';
import { addKey, clearKeys, setKeyStatus, listKeys, safeError } from '../../src/app/keyStore';
import { mockAi } from '../../src/app/mockAi';
import { vi } from 'vitest';

describe('자동 저장이 남의 작업을 덮지 않게', () => {
  it('남은 작업을 읽지 못하면 failed를 돌려주고 저장을 멈춘다', async () => {
    await idbSet('state', { app: 'seteuk-studio', version: 99, works: { precious: true } });
    expect(await loadSaved()).toBe('failed');
    expect(saveBlock()).toBe('load');
    update((w) => void (w.mask = false));
    await saveNow();
    expect((await idbGet<{ version: number }>('state'))?.version).toBe(99);
    show('start');
    expect($('#screen .err')?.textContent).toContain('읽지 못해');
    expect($('#saved')?.textContent).toBe('저장 멈춤');
  });
  it('남은 작업이 없으면 none, 있으면 loaded', async () => {
    expect(await loadSaved()).toBe('none');
    seed();
    await saveNow();
    expect(await loadSaved()).toBe('loaded');
    expect(saveBlock()).toBeNull();
  });
  it('다른 창이 더 새로 저장했으면 덮어쓰지 않고 멈춘다', async () => {
    seed();
    await saveNow();
    const { id } = currentSession();
    const mine = (await idbGet<{ savedAt: string }>(`job:${id}`))!;
    const meta = (await idbGet<object>(`meta:${id}`))!;
    const savedAt = new Date(Date.now() + 60_000).toISOString();
    await idbSet(`job:${id}`, { ...mine, savedAt, tab: 'club' });
    await idbSet(`meta:${id}`, { ...meta, saved: savedAt });
    update((w) => void (student(w, 0).draft = '이 창의 옛 초안'));
    await saveNow();
    expect(saveBlock()).toBe('newer');
    expect((await idbGet<{ tab: string }>(`job:${id}`))?.tab).toBe('club');
    expect(isDirty()).toBe(true);
  });
  it('고친 것이 없으면 고친 것 없음으로 남는다(닫을 때 저장하지 않음)', async () => {
    seed();
    await saveNow();
    expect(isDirty()).toBe(false);
  });
});

describe('다시 검수·다시 만들기', () => {
  it('다시 검수는 고친 초안 속 이름을 가려 보낸다', async () => {
    seed();
    const w = work();
    update(() => void (student(w, 0).draft = '가나다 학생이 라마바와 함께 실험을 정리함.'));
    const spy = vi.spyOn(mockAi, 'review');
    await runReview('subj', w, 0);
    const sent = spy.mock.calls[0]![0].draft;
    spy.mockRestore();
    expect(sent).not.toContain('가나다');
    expect(sent).not.toContain('라마바');
    expect(sent).toContain('실험을 정리함');
    expect(w.students['0']!.reviewedDraft).toContain('가나다');
    expect(maskTexts(w, ['가나다']).table.length).toBeGreaterThan(0);
  });
  it('다시 만들기는 직전 초안을 보관하고 「되돌리기」로 돌아온다', async () => {
    seed();
    const w = work();
    await runDraft('subj', w, 0);
    update(() => void (student(w, 0).draft = '선생님이 고친 초안임.'));
    update(() => void (student(w, 0).instruction = '더 짧게'));
    await runDraft('subj', w, 0);
    expect(w.students['0']!.draft).not.toBe('선생님이 고친 초안임.');
    expect(w.students['0']!.prevDraft).toBe('선생님이 고친 초안임.');
    show('work');
    expect($('[data-act="restore"]')?.textContent).toBe('되돌리기');
    $('[data-act="restore"]')!.click();
    expect(work().students['0']!.draft).toBe('선생님이 고친 초안임.');
    expect(($('#dr') as HTMLTextAreaElement).value).toBe('선생님이 고친 초안임.');
    restoreDraft(w, 0);
    expect(work().students['0']!.draft).not.toBe('선생님이 고친 초안임.');
  });
});

describe('오류 문구', () => {
  it('저장하기 전에 키 값을 가린다', () => {
    clearKeys();
    const secret = 'sk-ant-' + 'x'.repeat(40);
    const k = addKey({ name: '시험', value: secret, kind: 'anthropic' });
    expect(safeError(`401 invalid x-api-key ${secret}`)).not.toContain(secret);
    setKeyStatus(k.id, 'invalid', `bad key ${secret}`);
    expect(listKeys()[0]!.lastError).not.toContain(secret);
    clearKeys();
  });
});
