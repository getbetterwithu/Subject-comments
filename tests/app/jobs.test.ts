import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as jobs from '../../src/app/jobs';
import * as store from '../../src/app/store';
import { idbGet, idbSet } from '../../src/app/storage';
import { classOf, stageOf } from '../../src/app/jobStore';
import { saveSettings, settings } from '../../src/app/settings';
import { TEMPLATES, copyTemplate } from '../../src/forms/templates';
import { demoTable, sampleOf } from '../../src/app/demoJob';
import { assessFidelity, detectSurvey, shouldSkipDraft } from '../../src/survey';
import { needsCheck } from '../../src/app/screens/upload.logic';
import { batchTargets, runBatch, runDraft } from '../../src/app/workLogic';
import { DEMO_LIMIT_MESSAGE, demoCanDraft } from '../../src/app/demoLimit';
import { saveToDrive } from '../../src/app/driveFlow';
import { setMock, setRealAi, type AiTasks } from '../../src/app/ai';
import type { AppState, FormJob, SurveySlice } from '../../src/types';

const { state, update, saveNow, loadSaved, clearAll, student } = store;

/** 지어낸 학생으로 만든 설문. ids로 학년·반을 정함 */
function survey(subject = '한문', ids = ['10301', '10302', '10303'], names = ['김가온', '이다솜', '박라온']): SurveySlice {
  const t = TEMPLATES.find((x) => x.subject === subject)!;
  const table = {
    sheetName: 'S', sheetNames: ['S'],
    headers: ['학번', '이름', ...t.items.map((it) => it.write.question)],
    rows: ids.map((id, i) => [id, names[i % names.length]!, ...t.items.map((_, k) => `${k + 1}번 수업에서 자료를 읽고 새로 알게 된 것을 정리했다 ${id}`)]),
  };
  const detected = detectSurvey(table);
  return { fileName: 'a.xlsx', table, detected, useQuestions: detected.questions.map((q) => q.no), title: subject, common: false, firstSemester: '' };
}
const formJob = (id: string, subject: string, made = true): FormJob => ({
  id, template: copyTemplate(TEMPLATES.find((x) => x.subject === subject)!), createdAt: '2026-12-01T01:00:00.000Z',
  ...(made ? { made: { formId: `g${id}`, editUrl: `https://e/${id}`, shareUrl: `https://s/${id}`, at: '2026-12-02T01:00:00.000Z' } } : {}),
});
const raw = (id: string) => idbGet<AppState>(`job:${id}`);
/** 다른 창: 모듈을 따로 불러 온 것(저장소만 함께 씀) */
async function otherWindow() {
  vi.resetModules();
  const s = await import('../../src/app/store');
  const j = await import('../../src/app/jobs');
  await j.reloadJobs();
  return { s, j };
}
const reopen = async (): Promise<string> => {
  store.setInitial(store.emptyState());
  return loadSaved(settings().maskDefault);
};

beforeEach(async () => {
  vi.restoreAllMocks();
  localStorage.clear();
  saveSettings({ maskDefault: true });
  store.setMemoryOnly(false);
  await clearAll();
});

describe('작업 여러 개', () => {
  it('새 작업을 만들어도 앞 작업이 그대로 남고, 바꿔 열면 앞 작업을 먼저 저장함', async () => {
    const a = await jobs.createJob({ subject: '한문' });
    expect(a).toMatchObject({ subject: '한문', stage: 'form', screen: 'subject', kind: 'real', version: 1, groupId: a.id, classLabel: '' });
    update((w) => void (w.survey = survey()));
    // 저장을 기다리지 않고 바로 바꿈
    const b = await jobs.createJob({ subject: '수학' });
    expect(state().works.subj.survey).toBeNull();
    expect((await raw(a.id))!.works.subj.survey!.title).toBe('한문');
    update((w) => void (w.survey = survey('수학', ['20101', '20201'])));
    expect(await jobs.openJob(a.id)).toBe('cup');
    expect(state().works.subj.survey!.title).toBe('한문');
    expect(jobs.currentJob()!.id).toBe(a.id);
    expect(jobs.listJobs().map((j) => j.id).sort()).toEqual([a.id, b.id].sort());
    expect(jobs.listJobs().find((j) => j.id === b.id)).toMatchObject({ classLabel: '2학년', students: 2, stage: 'order' });
    await jobs.openJob(b.id);
    expect(state().works.subj.survey!.title).toBe('수학');
  });

  it('단추를 잇달아 눌러도 섞이지 않음', async () => {
    const a = await jobs.createJob({ subject: '한문' });
    update((w) => void (w.survey = survey()));
    const b = await jobs.createJob({ subject: '수학' });
    update((w) => void (w.survey = survey('수학')));
    await Promise.all([jobs.openJob(a.id), jobs.openJob(b.id), jobs.openJob(a.id)]);
    expect(jobs.currentJob()!.id).toBe(a.id);
    await saveNow();
    expect((await raw(a.id))!.works.subj.survey!.title).toBe('한문');
    expect((await raw(b.id))!.works.subj.survey!.title).toBe('수학');
  });

  it('바꾼 뒤에도 앞 작업에서 돌던 글은 앞 작업에 저장됨', async () => {
    const a = await jobs.createJob();
    update((w) => void (w.survey = survey()));
    const wa = state().works.subj;
    const b = await jobs.createJob();
    update((w) => void (w.survey = survey('수학')));
    // 뒤에서 돌던 AI가 끝남
    update(() => void (student(wa, 0).draft = '앞 작업의 글'));
    await saveNow();
    expect((await raw(a.id))!.works.subj.students['0']!.draft).toBe('앞 작업의 글');
    expect((await raw(b.id))!.works.subj.students['0']).toBeUndefined();
    await jobs.openJob(a.id);
    expect(state().works.subj).toBe(wa);
  });

  it('바꾸려고 저장하는 동안 글이 또 들어와도 저장 실패로 보지 않고, 늦게 들어온 글도 앞 작업에 저장됨', async () => {
    const a = await jobs.createJob();
    update((w) => void (w.survey = survey()));
    const wa = state().works.subj;
    const b = jobs.createJob();
    // 저장이 시작된 뒤 여러 번 끼어듦
    for (let i = 0; i < 40; i++) {
      update(() => void (student(wa, 0).draft = `늦은 글 ${i}`));
      await new Promise((r) => setTimeout(r, 0));
    }
    expect((await b).id).not.toBe(a.id);
    await saveNow();
    expect((await raw(a.id))!.works.subj.students['0']!.draft).toBe('늦은 글 39');
  });

  it('저장하지 못하면 작업을 바꾸지 않음', async () => {
    const a = await jobs.createJob();
    update((w) => void (w.survey = survey()));
    await saveNow();
    const b = await jobs.createJob();
    update((w) => void (w.survey = survey('수학')));
    const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => { throw new Error('꽉 참'); });
    await expect(jobs.openJob(a.id)).rejects.toThrow('저장하지 못해');
    expect(jobs.currentJob()!.id).toBe(b.id);
    spy.mockRestore();
    await jobs.openJob(a.id);
    expect((await raw(b.id))!.works.subj.survey!.title).toBe('수학');
  });

  it('만들기만 하고 아무것도 하지 않은 작업은 쌓이지 않음', async () => {
    await jobs.createJob();
    await jobs.createJob();
    const c = await jobs.createJob();
    expect(jobs.listJobs().map((j) => j.id)).toEqual([c.id]);
  });

  it('새로 고침하면 이 창의 작업을 다시 열고, 새 창은 목록에서 시작함', async () => {
    const a = await jobs.createJob({ subject: '한문' });
    update((w) => void (w.survey = survey()));
    await saveNow();
    expect(await reopen()).toBe('loaded');
    expect(jobs.currentJob()!.id).toBe(a.id);
    sessionStorage.clear();
    const w2 = await otherWindow();
    expect(await w2.s.loadSaved()).toBe('none');
    expect(w2.j.currentJob()).toBeNull();
    expect(w2.j.listJobs().map((j) => j.id)).toEqual([a.id]);
  });

  it('작업 파일을 불러오면 한 것이 있는 지금 작업을 덮지 않고 새 작업으로 엶', async () => {
    const a = await jobs.createJob();
    update((w) => void (w.survey = survey()));
    const text = store.exportJson().replaceAll('한문', '도덕');
    store.importJson(text);
    await saveNow();
    expect(jobs.currentJob()!.id).not.toBe(a.id);
    expect(state().works.subj.survey!.title).toBe('도덕');
    expect((await raw(a.id))!.works.subj.survey!.title).toBe('한문');
  });

  it('설정에서 바꾼 가림은 다른 작업을 열 때도 걸림', async () => {
    const a = await jobs.createJob();
    update((w) => void (w.survey = survey()));
    await jobs.createJob();
    update((w) => void (w.survey = survey('수학')));
    store.setMaskAll(false);
    await saveNow();
    const w2 = await otherWindow();
    await w2.j.openJob(a.id);
    expect(w2.s.state().works.subj.mask).toBe(false);
    expect(settings().maskDefault).toBe(false);
  });
});

describe('휴지통과 이름', () => {
  it('휴지통으로 보내고 되돌림. 지금 연 작업이면 아무 작업도 열지 않은 상태가 됨', async () => {
    const a = await jobs.createJob();
    update((w) => void (w.survey = survey()));
    await jobs.removeJob(a.id);
    expect(jobs.listJobs()).toEqual([]);
    expect(jobs.currentJob()).toBeNull();
    expect(state().works.subj.survey).toBeNull();
    expect(jobs.listRemoved().map((j) => j.id)).toEqual([a.id]);
    await expect(jobs.openJob(a.id)).rejects.toThrow('휴지통');
    await jobs.restoreJob(a.id);
    await jobs.openJob(a.id);
    expect(state().works.subj.survey!.title).toBe('한문');
  });

  it('휴지통에 있는 작업에 뒤늦게 저장돼도 목록에 되살아나지 않음', async () => {
    const a = await jobs.createJob();
    update((w) => void (w.survey = survey()));
    const w = state().works.subj;
    await jobs.removeJob(a.id);
    update(() => void (student(w, 0).draft = '늦은 글'));
    await saveNow();
    expect((await raw(a.id))!.works.subj.students['0']!.draft).toBe('늦은 글');
    expect(jobs.listJobs()).toEqual([]);
  });

  it('이름은 날짜와 차수. 새 작업은 과목이 붙고, 고친 이름은 남고, 비우면 자동 이름으로 돌아감', async () => {
    const a = await jobs.createJob();
    const now = new Date();
    const auto = `${now.getMonth() + 1}월 ${now.getDate()}일 · 1차`;
    expect(a).toMatchObject({ name: auto, autoName: true });
    await jobs.renameJob(a.id, '  우리 반  세특 ');
    update((w) => void (w.survey = survey()));
    await saveNow();
    expect(jobs.currentJob()).toMatchObject({ name: '우리 반 세특', autoName: false, classLabel: '1학년 3반' });
    await jobs.renameJob(a.id, ' ');
    expect(jobs.currentJob()).toMatchObject({ name: `한문 · ${auto}`, autoName: true });
  });

  it('해가 바뀐 작업은 이름에 연도가 붙음(작업군48: 과목을 붙인 이름)', async () => {
    const { autoNameOf } = await import('../../src/app/jobStore');
    const at = new Date(2026, 11, 21, 23, 30).toISOString();
    expect(autoNameOf(at, 2, new Date(2026, 11, 31))).toBe('12월 21일 · 2차');
    expect(autoNameOf(at, 1, new Date(2027, 0, 2))).toBe('2026년 12월 21일 · 1차');
    expect(autoNameOf(at, 1, new Date(2026, 11, 31), 'real', '국어')).toBe('국어 · 12월 21일 · 1차');
    expect(autoNameOf(at, 1, new Date(2027, 0, 2), 'real', '국어')).toBe('국어 · 2026년 12월 21일 · 1차');
    expect(autoNameOf(at, 1, new Date(2026, 11, 31), 'real', '기술가정')).toBe('기술·가정 · 12월 21일 · 1차');
  });

  it('반 이름: 한 반, 여러 반, 학년이 섞임, 학번을 잘못 쓴 한 명, 학년·반 칸이 따로', () => {
    const of = (ids: string[]) => {
      const s = survey('한문', ids);
      return classOf(s.table.rows, s.detected);
    };
    const cls = (p: string, n: number) => Array.from({ length: n }, (_, i) => `${p}${String(i + 1).padStart(2, '0')}`);
    expect(of(cls('103', 5))).toBe('1학년 3반');
    expect(of(cls('13', 5))).toBe('1학년 3반');
    expect(of([...cls('103', 5), ...cls('104', 5)])).toBe('1학년');
    expect(of([...cls('103', 5), ...cls('204', 5)])).toBe('2개 반');
    expect(of([...cls('103', 27), '10931'])).toBe('1학년 3반');
    expect(of(['20261234', '20261235'])).toBe('');
    const table = { sheetName: 'S', sheetNames: ['S'], headers: ['학년', '반', '번호', '이름', '느낀 점'], rows: [['2', '5', '1', '김가온', '좋았다'], ['2', '5', '2', '이다솜', '재미있었다']] };
    expect(classOf(table.rows, detectSurvey(table))).toBe('2학년 5반');
  });

  it('과목 이름에 학생 이름·학번이 들어 있으면 쓰지 않음', async () => {
    await jobs.createJob();
    update((w) => void (w.survey = { ...survey(), title: '김가온 10301' }));
    expect(jobs.currentJob()!.subject).toBe('');
    expect(JSON.stringify(jobs.listJobs())).not.toMatch(/김가온|10301/);
    expect(jobs.exportBase()).not.toMatch(/김가온|10301/);
  });
});

describe('차수', () => {
  it('새 차수는 응답·활동·순서·말투를 가져오고 초안은 비움. 앞 차수는 그대로', async () => {
    const a = await jobs.createJob({ subject: '한문' });
    update((w) => {
      w.survey = survey();
      w.cup = { candidates: [{ name: '탐구', core: '', example: '' }], play: null, order: [0] } as never;
      w.activities = ['발표'];
      w.styleGuide = '짧게';
      student(w, 0).draft = '앞 글';
      student(w, 0).activityChecks = ['발표'];
      student(w, 1).draft = '다른 글';
    });
    const v2 = await jobs.newVersion(a.id);
    expect(v2).toMatchObject({ version: 2, groupId: a.id, drafted: 0, students: 3, classLabel: '1학년 3반' });
    expect(v2.name).toMatch(/ · 2차$/);
    const w = state().works.subj;
    expect(w).toMatchObject({ activities: ['발표'], styleGuide: '짧게', cup: { order: [0] } });
    expect(w.students).toEqual({ '0': { ...store.emptyStudent(), activityChecks: ['발표'] } });
    student(w, 0).draft = '새 글';
    update(() => undefined);
    await saveNow();
    expect((await raw(a.id))!.works.subj.students['0']!.draft).toBe('앞 글');
    // 지운 차수의 번호는 다시 쓰지 않고, 남은 번호도 그대로
    await jobs.removeJob(v2.id);
    const v3 = await jobs.newVersion(a.id);
    expect(v3.version).toBe(3);
    expect(jobs.listJobs().map((j) => j.version)).toEqual([3, 1]);
  });

  it('같은 응답의 차수끼리 붙고, 최근에 만진 묶음이 위', async () => {
    const a = await jobs.createJob();
    update((w) => void (w.survey = survey()));
    const b = await jobs.createJob();
    update((w) => void (w.survey = survey('수학')));
    await saveNow();
    // 저장 시각이 같으면 순서를 가릴 수 없음
    await new Promise((r) => setTimeout(r, 5));
    const a2 = await jobs.newVersion(a.id);
    expect(jobs.listJobs().map((j) => j.id)).toEqual([a2.id, a.id, b.id]);
  });

  it('내보내는 파일 이름과 고른 과목', async () => {
    const seen = vi.fn();
    const off = jobs.onJobs(seen);
    expect(jobs.mySubject()).toBe('');
    await jobs.setMySubject('한문');
    expect(seen).toHaveBeenCalled();
    off();
    expect(await jobs.createJob()).toMatchObject({ subject: '한문' });
    update((w) => void (w.survey = survey()));
    const d = new Date();
    const day = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    expect(jobs.exportBase()).toBe(`세특_한문_1학년3반_${day}_1차`);
    await jobs.createJob({ subject: '기술가정' });
    expect(jobs.exportBase()).toBe(`세특_기술·가정_${day}_1차`);
  });
});

describe('창 두 개', () => {
  it('서로 다른 작업을 열면 서로 멈추지 않음', async () => {
    const a = await jobs.createJob();
    update((w) => void (w.survey = survey()));
    await saveNow();
    const w2 = await otherWindow();
    const b = await w2.j.createJob();
    w2.s.update((w) => void (w.survey = survey('수학')));
    update((w) => void (student(w, 0).draft = '첫 창 글'));
    await Promise.all([saveNow(), w2.s.saveNow()]);
    w2.s.update((w) => void (w2.s.student(w, 0).draft = '둘째 창 글'));
    await w2.s.saveNow();
    expect([store.saveBlock(), w2.s.saveBlock()]).toEqual([null, null]);
    expect((await raw(a.id))!.works.subj.students['0']!.draft).toBe('첫 창 글');
    expect((await raw(b.id))!.works.subj.students['0']!.draft).toBe('둘째 창 글');
    await jobs.reloadJobs();
    expect(jobs.listJobs()).toHaveLength(2);
  });

  it('같은 작업을 열면 늦은 쪽만 멈추고, 멈춘 창에서도 다른 작업은 열고 저장할 수 있음', async () => {
    const a = await jobs.createJob();
    update((w) => void (w.survey = survey()));
    await saveNow();
    const w2 = await otherWindow();
    await w2.j.openJob(a.id);
    w2.s.update((w) => void (w2.s.student(w, 0).draft = '둘째 창 글'));
    await w2.s.saveNow();
    update((w) => void (student(w, 0).draft = '첫 창 글'));
    await saveNow();
    expect(store.saveBlock()).toBe('newer');
    expect((await raw(a.id))!.works.subj.students['0']!.draft).toBe('둘째 창 글');
    const b = await jobs.createJob();
    expect(store.saveBlock()).toBeNull();
    update((w) => void (w.survey = survey('수학')));
    await saveNow();
    expect((await raw(b.id))!.works.subj.survey).toBeTruthy();
    // 다시 열면 둘째 창이 저장한 것이 열림
    await jobs.openJob(a.id);
    expect(store.saveBlock()).toBeNull();
    expect(state().works.subj.students['0']!.draft).toBe('둘째 창 글');
  });

  it('결함 1: removeJob은 뒤에서 쓰던 작업도 먼저 저장하고, 현재 작업 저장이 실패하면 비우지 않으며, newer 멈춤 작업은 버릴 수 있음', async () => {
    const a = await jobs.createJob();
    update((w) => void (w.survey = survey()));
    const wa = state().works.subj;
    const b = await jobs.createJob();
    update((w) => void (w.survey = survey('수학')));
    await saveNow();
    // 뒤에서 도는 작업 A가 끝난 직후 곧바로 A를 휴지통으로 보냄
    update(() => void (student(wa, 0).draft = '뒤에서 쓴 글'));
    await jobs.removeJob(a.id);
    expect((await raw(a.id))!.works.subj.students['0']!.draft).toBe('뒤에서 쓴 글');

    // 지금 연 작업(b) 저장이 실패하면 비우지 않고 오류를 던짐
    update((w) => void (student(w, 0).draft = '저장 전 글'));
    const putSpy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => { throw new Error('꽉 참'); });
    await expect(jobs.removeJob(b.id)).rejects.toThrow('저장하지 못해');
    expect(jobs.currentJob()?.id).toBe(b.id);
    expect(student(state().works.subj, 0).draft).toBe('저장 전 글');
    expect(jobs.listRemoved().some((m) => m.id === b.id)).toBe(false);
    putSpy.mockRestore();

    // 다른 창이 더 새로 저장해 멈춘(newer) 작업은 휴지통으로 버릴 수 있음
    await saveNow();
    const w2 = await otherWindow();
    await w2.j.openJob(b.id);
    w2.s.update((w) => void (w2.s.student(w, 0).draft = '둘째 창 글'));
    await w2.s.saveNow();
    update((w) => void (student(w, 0).draft = '늦은 글'));
    await saveNow();
    expect(store.saveBlock()).toBe('newer');
    await jobs.removeJob(b.id);
    expect(jobs.currentJob()).toBeNull();
    expect(jobs.listRemoved().some((m) => m.id === b.id)).toBe(true);
  });

  it('결함 2: 지금 작업이 비었거나 멈춰 있어도 saveNow와 떠날 때 뒤 작업의 저장 완료를 기다림', async () => {
    const a = await jobs.createJob();
    update((w) => void (w.survey = survey()));
    const wa = state().works.subj;
    const b = await jobs.createJob();
    update((w) => void (w.survey = survey('수학')));
    await saveNow();

    // 현재 작업을 휴지통에 넣어 빈 세션으로 만든 뒤 뒤 작업 변경 → saveNow()가 바로 기다림
    await jobs.removeJob(b.id);
    expect(jobs.currentJob()).toBeNull();
    update(() => void (student(wa, 0).draft = '빈 세션 뒤 저장'));
    await saveNow();
    expect((await raw(a.id))!.works.subj.students['0']!.draft).toBe('빈 세션 뒤 저장');

    // 현재 작업이 newer로 멈춘 뒤 뒤 작업 변경 → saveNow()와 leave(createJob) 모두 멈추지 않고 저장 완료
    const c = await jobs.createJob();
    update((w) => void (w.survey = survey('도덕')));
    await saveNow();
    const w2 = await otherWindow();
    await w2.j.openJob(c.id);
    w2.s.update((w) => void (w2.s.student(w, 0).draft = '남의 창 글'));
    await w2.s.saveNow();
    update((w) => void (student(w, 0).draft = '내 창 글'));
    await saveNow();
    expect(store.saveBlock()).toBe('newer');
    update(() => void (student(wa, 1).draft = '멈춘 뒤 저장'));
    await jobs.createJob({ subject: '영어' });
    expect((await raw(a.id))!.works.subj.students['1']!.draft).toBe('멈춘 뒤 저장');
  });

  it('결함 3: importJson은 멈춘 상태(newer)에서 기존 작업을 덮지 않고 새 작업으로 엶', async () => {
    const a = await jobs.createJob();
    const w2 = await otherWindow();
    await w2.j.openJob(a.id);
    w2.s.update((w) => void (w.survey = survey('수학')));
    await w2.s.saveNow();

    // 창 1은 아무 work도 없지만 같은 id에 저장 시도로 blocked === 'newer'
    update((_w, s) => void (s.screen = 'upload'));
    await saveNow();
    expect(store.saveBlock()).toBe('newer');
    expect(store.hasAnyWork()).toBe(false);

    const moral = store.emptyState();
    moral.works.subj.survey = survey('도덕');
    store.importJson(JSON.stringify(moral));
    expect(store.currentSession().id).not.toBe(a.id);
    expect(store.saveBlock()).toBeNull();
    await saveNow();
    expect((await raw(a.id))!.works.subj.survey!.title).toBe('수학');
  });

  it('같은 때 저장해도 하나만 들어감', async () => {
    const a = await jobs.createJob();
    update((w) => void (w.survey = survey()));
    await saveNow();
    const w2 = await otherWindow();
    await w2.j.openJob(a.id);
    w2.s.update((w) => void (w2.s.student(w, 0).draft = '둘'));
    update((w) => void (student(w, 0).draft = '하나'));
    await Promise.all([saveNow(), w2.s.saveNow()]);
    expect([store.saveBlock(), w2.s.saveBlock()].filter(Boolean)).toEqual(['newer']);
  });

  it('다른 창에서 모두 지운 작업을 되살리지 않음', async () => {
    const a = await jobs.createJob();
    update((w) => void (w.survey = survey()));
    await saveNow();
    const w2 = await otherWindow();
    await w2.s.clearAll();
    update((w) => void (student(w, 0).draft = '늦은 글'));
    await saveNow();
    expect(store.saveBlock()).toBe('newer');
    expect(await raw(a.id)).toBeUndefined();
  });

  it('다른 창에서 고친 이름은 이 창이 저장해도 남음', async () => {
    const a = await jobs.createJob();
    update((w) => void (w.survey = survey()));
    await saveNow();
    const w2 = await otherWindow();
    await w2.j.renameJob(a.id, '새 이름');
    update((w) => void (student(w, 0).draft = '글'));
    await saveNow();
    expect(store.saveBlock()).toBeNull();
    expect(jobs.currentJob()!.name).toBe('새 이름');
  });
});

describe('옛 저장본 옮기기', () => {
  function old(o: { survey?: string; forms?: FormJob[]; formId?: string | null } = {}): AppState {
    const s = store.emptyState();
    if (o.survey) s.works.subj.survey = survey(o.survey);
    if (o.survey) s.works.subj.students = { '0': { ...store.emptyStudent(), draft: '옛 글', status: '초안' } };
    s.forms = o.forms ?? [];
    s.formId = o.formId ?? null;
    s.savedAt = '2026-12-19T03:00:00.000Z';
    return s;
  }

  it('응답 작업 하나, 나머지 설문마다 하나. 같은 설문의 응답이면 하나로. 옛 것은 그대로 남음', async () => {
    const before = old({ survey: '한문', forms: [formJob('m1', '수학'), formJob('h1', '한문'), formJob('d1', '도덕', false)], formId: 'm1' });
    await idbSet('state', before);
    expect(await reopen()).toBe('none');
    const list = jobs.listJobs();
    expect(list.map((j) => [j.subject, j.stage, j.formId, j.version])).toEqual([
      ['한문', 'write', 'h1', 1], ['수학', 'waiting', 'm1', 1], ['도덕', 'form', 'd1', 1],
    ]);
    expect(list[1]!.formUrl).toBe('https://s/m1');
    for (const j of list) expect(j.createdAt.slice(0, 10)).toBe('2026-12-19' === j.createdAt.slice(0, 10) ? '2026-12-19' : '2026-12-19');
    expect(await idbGet('state')).toEqual(before);
    await jobs.openJob(list[0]!.id);
    expect(state().works.subj.students['0']!.draft).toBe('옛 글');
  });

  it('두 번 옮기지 않음(다시 켜기, 창 둘이 함께 켜짐, 옮긴 작업을 지운 뒤)', async () => {
    await idbSet('state', old({ survey: '한문', forms: [formJob('m1', '수학')] }));
    const w2 = await otherWindow();
    await Promise.all([loadSaved(), w2.s.loadSaved()]);
    await loadSaved();
    expect(jobs.listJobs()).toHaveLength(2);
    await jobs.removeJob(jobs.listJobs()[0]!.id);
    await loadSaved();
    expect(jobs.listJobs()).toHaveLength(1);
  });

  it('옮기다 저장에 실패하면 아무것도 바뀌지 않고 옛 작업을 그대로 쓰며, 다음에 켤 때 옮김', async () => {
    await idbSet('state', old({ survey: '한문' }));
    const real = IDBObjectStore.prototype.put;
    const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, v: unknown, k?: IDBValidKey) {
      if (String(k).startsWith('meta:')) throw new Error('꽉 참');
      return real.call(this, v, k);
    });
    expect(await loadSaved()).toBe('loaded');
    expect(await idbGet('jobs-moved')).toBeUndefined();
    expect(await raw('old-main')).toBeUndefined();
    expect(state().works.subj.students['0']!.draft).toBe('옛 글');
    update((w) => void (student(w, 0).draft = '이어 쓴 글'));
    await saveNow();
    expect((await idbGet<AppState>('state'))!.works.subj.students['0']!.draft).toBe('이어 쓴 글');
    spy.mockRestore();
    const w2 = await otherWindow();
    await w2.s.loadSaved();
    expect(w2.j.listJobs()).toHaveLength(1);
    await w2.j.openJob('old-main');
    expect(w2.s.state().works.subj.students['0']!.draft).toBe('이어 쓴 글');
  });

  it('읽을 수 없는 옛 저장본은 건드리지 않고, 새로 시작하면 다음부터는 막지 않음', async () => {
    const bad = { app: 'seteuk-studio', version: 99 };
    await idbSet('state', bad);
    expect(await loadSaved()).toBe('failed');
    expect(store.saveBlock()).toBe('load');
    store.unblockSave();
    update((w) => void (w.survey = survey()));
    await saveNow();
    expect(await idbGet('state')).toEqual(bad);
    sessionStorage.clear();
    expect(await loadSaved()).toBe('none');
    expect(jobs.listJobs()).toHaveLength(1);
  });

  it('동아리 자료만 있던 저장본도 잃지 않고, 가림이 켜진 작업이 있었으면 켜진 채 옮김', async () => {
    const s = old();
    s.works.club.survey = survey('도덕');
    s.works.subj.mask = false;
    s.works.club.mask = true;
    await idbSet('state', s);
    saveSettings({ maskDefault: false });
    await loadSaved(false);
    expect(settings().maskDefault).toBe(true);
    await jobs.openJob('old-main');
    expect(state().works.club.survey!.title).toBe('도덕');
    expect(state().works.subj.mask).toBe(true);
  });
});

describe('체험', () => {
  it('14과목 모두 응답 10명이 올라온 작업으로 열리고, 확인할 칸이 없으며 맨 위 3명은 바로 쓸 수 있고 첫 학생이 선택된다', async () => {
    expect([...jobs.demoSubjects()].sort()).toEqual(TEMPLATES.map((t) => t.subject).sort());
    for (const subject of jobs.demoSubjects()) {
      const m = await jobs.startDemo(subject);
      const t = sampleOf(subject)!;
      expect(m).toMatchObject({ kind: 'demo', name: `체험 · ${subject === '기술가정' ? '기술·가정' : subject}`, subject, students: 10, stage: 'order', screen: 'cup', classLabel: '1학년 1반' });
      const w = state().works.subj;
      const sv = w.survey!;
      expect(sv.detected.questions).toHaveLength(t.items.length * 2);
      expect(sv.detected.columns.filter(needsCheck)).toEqual([]);
      expect(new Set(sv.detected.students.map((s) => s.name)).size).toBe(10);
      expect(new Set(sv.detected.students.map((s) => s.studentId)).size).toBe(10);
      // 5번: 맨 위 3명은 근거가 충분해 바로 초안을 쓸 수 있고 첫 학생이 선택됨
      expect(w.selected).toBe(sv.detected.students[0]!.row);
      const usedQs = sv.detected.questions.filter((q) => sv.useQuestions.includes(q.no));
      for (const st of sv.detected.students.slice(0, 3)) {
        expect(shouldSkipDraft(assessFidelity(st.answers, usedQs))).toBe(false);
      }
      // 접수39: 단원마다 가장 기억에 남는 활동 고르기와 그 활동에 대한 쓰기
      expect(t.items.every((it) => it.choice?.other)).toBe(true);
      expect(sv.detected.questions.map((q) => !!q.choice)).toEqual(t.items.flatMap(() => [true, false]));
    }
    expect(jobs.listJobs()).toHaveLength(14);
  }, 60_000);

  it('과목마다 하나. 체험 이름은 「체험 · 과목」이고 진짜 작업 차수에 세지 않는다', async () => {
    const a = await jobs.createJob();
    update((w) => void (w.survey = survey()));
    const d = await jobs.startDemo('한문');
    expect(d.name).toBe('체험 · 한문');
    expect(jobs.isDemo()).toBe(true);
    update((w) => void (student(w, 0).draft = '체험 글'));
    await jobs.openJob(a.id);
    expect(jobs.isDemo()).toBe(false);
    const a2 = await jobs.newVersion(a.id);
    expect(a2.version).toBe(2);
    expect(a2.name).toMatch(/· 2차$/);
    expect((await jobs.startDemo('한문')).id).toBe(d.id);
    expect(state().works.subj.students['0']!.draft).toBe('체험 글');
    const again = await jobs.restartDemo(d.id);
    expect(again.id).toBe(d.id);
    expect(again.name).toBe('체험 · 한문');
    expect(state().works.subj.students).toEqual({});
    await expect(jobs.restartDemo(a.id)).rejects.toThrow('체험');
    expect((await raw(a.id))!.works.subj.survey!.title).toBe('한문');
    // 휴지통에 버린 체험을 다시 시작하면 새로 열림
    await jobs.removeJob(d.id);
    expect((await jobs.startDemo('한문')).id).toBe(d.id);
    expect(jobs.listRemoved()).toEqual([]);
    await expect(jobs.startDemo('없는 과목')).rejects.toThrow('체험 자료');
  });

  it('체험을 다시 시작해도 같은 학생', () => {
    expect(demoTable(sampleOf('수학')!)).toEqual(demoTable(sampleOf('수학')!));
  });

  it('초안은 세 명까지: 한꺼번에 쓰기도, 한 명씩 쓰기도. 이미 쓴 학생은 다시 쓸 수 있음', async () => {
    await jobs.startDemo('한문');
    const w = state().works.subj;
    const wrote: number[] = [];
    setMock(false);
    setRealAi({
      draft: async (a: { student: { label: string } }) => {
        wrote.push(1);
        return { enough: true, comps: [], picked: [], draft: `${a.student.label.length}번째 자료를 읽고 새로 알게 된 것을 정리함.` };
      },
      review: async () => [],
    } as unknown as AiTasks);
    expect(batchTargets(w)).toHaveLength(3);
    await runBatch('subj', w);
    const done = Object.values(w.students).filter((s) => s.draft).length;
    expect(done).toBe(3);
    expect(batchTargets(w)).toEqual([]);
    const rest = w.survey!.detected.students.find((s) => !w.students[String(s.row)]?.draft && w.students[String(s.row)]?.status !== '근거 부족')!;
    const calls = wrote.length;
    await runDraft('subj', w, rest.row);
    expect(wrote).toHaveLength(calls);
    expect(w.students[String(rest.row)]).toMatchObject({ draft: '', error: DEMO_LIMIT_MESSAGE });
    const first = Number(Object.keys(w.students).find((k) => w.students[k]!.draft)!);
    await runDraft('subj', w, first);
    expect(wrote.length).toBeGreaterThan(calls);
  });

  it('한 명씩 잇달아 눌러도 세 명을 넘지 않고, 진짜 작업에는 걸리지 않음', async () => {
    await jobs.startDemo('한문');
    const w = state().works.subj;
    expect(demoCanDraft(w, 9, new Set([1, 2]))).toBe(true);
    expect(demoCanDraft(w, 9, new Set([1, 2, 3]))).toBe(false);
    await jobs.createJob();
    update((x) => void (x.survey = survey()));
    expect(demoCanDraft(state().works.subj, 9, new Set([1, 2, 3]))).toBe(true);
  });

  it('드라이브로 올라가지 않고, 파일로 저장했다 불러와도 체험', async () => {
    await jobs.startDemo('한문');
    const f = vi.fn();
    await expect(saveToDrive({ fetch: f, requestToken: f })).rejects.toThrow('체험 자료');
    expect(f).not.toHaveBeenCalled();
    store.importJson(store.exportJson());
    expect(jobs.isDemo()).toBe(true);
  });

  it('closeDemoSession은 대기열에서 저장 후 체험 세션만 닫고(기록 보존), 체험 표본이 든 real 세션은 닫지 않으며, 복원 조건 거짓이면 복원하지 않음', async () => {
    const real = await jobs.createJob({ subject: '한문' });
    update((w) => void (w.survey = survey('한문')));
    await saveNow();
    const demo = await jobs.startDemo('한문');
    update((w) => void (student(w, 0).draft = '저장되어야 할 체험 글'));
    // 대기열 안에서 저장 후 빈 실제 세션으로 바꾸고, shouldRestore가 false면 real을 복원하지 않음
    const closed = await jobs.closeDemoSession({ restoreId: real.id, shouldRestore: () => false });
    expect(closed).not.toBeNull();
    expect(jobs.currentJob()).toBeNull();
    expect(jobs.isDemo()).toBe(false);
    expect((await raw(demo.id))!.works.subj.students['0']!.draft).toBe('저장되어야 할 체험 글');
    expect(jobs.listJobs().some((j) => j.id === demo.id && j.kind === 'demo')).toBe(true);

    // 체험 표본 시트가 들어 있더라도 kind === 'real'인 세션은 닫지 않음
    await jobs.createJob({ subject: '과학' });
    update((w) => void (w.survey = { ...survey('과학'), table: demoTable(sampleOf('과학')!) }));
    expect(store.currentSession().kind).toBe('real');
    expect(jobs.isDemo()).toBe(true);
    const keepId = jobs.currentJob()!.id;
    expect(await jobs.closeDemoSession()).toBeNull();
    expect(jobs.currentJob()?.id).toBe(keepId);
  });
});

describe('단계', () => {
  it('저장되기 전에 처음 화면으로 옮겨도 보던 단계로 이어 엶', async () => {
    const a = await jobs.createJob();
    update((w, s) => {
      w.survey = survey();
      student(w, 0).draft = '글';
      s.screen = 'export';
    });
    update((_w, s) => void (s.screen = 'start'));
    expect(jobs.currentJob()!.screen).toBe('export');
    await jobs.createJob();
    expect(await jobs.openJob(a.id)).toBe('export');
  });

  it('자료를 보고 단계와 이어 열 화면을 정함', () => {
    const s = store.emptyState();
    const at = (last: AppState['screen'] | null = null) => stageOf(s, last);
    expect(at()).toEqual({ stage: 'form', screen: 'subject' });
    expect(at('upload')).toEqual({ stage: 'waiting', screen: 'upload' });
    s.forms = [formJob('h', '한문', false)];
    s.formId = 'h';
    expect(at()).toEqual({ stage: 'form', screen: 'questions' });
    expect(at('formMake')).toEqual({ stage: 'form', screen: 'formMake' });
    s.forms = [formJob('h', '한문')];
    expect(at('formMake')).toEqual({ stage: 'waiting', screen: 'upload' });
    const w = s.works.subj;
    w.survey = survey();
    expect(at('upload')).toEqual({ stage: 'order', screen: 'upload' });
    expect(at()).toEqual({ stage: 'order', screen: 'cup' });
    w.students = { '0': { ...store.emptyStudent(), draft: '글' } };
    expect(at('cup')).toEqual({ stage: 'write', screen: 'work' });
    w.students = Object.fromEntries([0, 1, 2].map((r) => [r, { ...store.emptyStudent(), draft: '글', seen: true }]));
    expect(at()).toEqual({ stage: 'done', screen: 'export' });
  });
});

describe('AI에 이름이 나가는 것을 막는 명부', () => {
  it('작업을 막 바꾼 직후에도 지금 연 작업의 명부가 있고, 앞 작업의 명부도 남음', async () => {
    const a = await jobs.createJob();
    update((w) => void (w.survey = survey('한문', ['10301'], ['김가온'])));
    const b = await jobs.createJob();
    expect(JSON.stringify(store.openedSurveys().surveys)).toContain('김가온');
    // 저장을 기다리지 않음
    update((w) => void (w.survey = survey('수학', ['20102'], ['이다솜'])));
    const now = store.openedSurveys();
    expect(JSON.stringify(now.surveys[0])).toContain('이다솜');
    expect(JSON.stringify(now.surveys)).toContain('김가온');
    await jobs.openJob(a.id);
    expect(JSON.stringify(store.openedSurveys().surveys[0])).toContain('김가온');
    expect(store.openedSurveys().key).not.toBe(now.key);
    expect(b.id).not.toBe(a.id);
  });
});
