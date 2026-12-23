// 「작업 관리」 시트를 없애고 설정 맨 위 「이 작업」 칸으로 옮김: 위 막대에는 작업 이름·저장 표시·가림 표시만.
// 옮긴 기능(파일로 저장, 드라이브에 저장, 파일 불러오기, 드라이브에서 불러오기, 직전 초안 되돌리기)과
// 「작업 모두 지우기」(이 브라우저 정리 칸에 하나만)를 확인. 합성 자료만 씀(실제 학생·키·ID 아님).
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('../../src/app/driveFlow', () => ({
  saveToDrive: vi.fn(async () => ({ url: 'https://docs.google.com/spreadsheets/d/test/edit', title: '작업', created: true, savedAt: '' })),
  continueFromDrive: vi.fn(async () => {}),
}));

import '../../src/app/screens/start';
import '../../src/app/screens/upload';
import '../../src/app/screens/work';
import '../../src/app/screens/export';
import '../../src/app/screens/settings';
import { mountShell, show } from '../../src/app/router';
import { clearAll, emptyState, exportJson, replaceState, state, student, update, work } from '../../src/app/store';
import { resetSettingsCache } from '../../src/app/settings';
import { DRIVE_CONFIG } from '../../src/drive';
import { continueFromDrive, saveToDrive } from '../../src/app/driveFlow';
import type { Work } from '../../src/types';

const FAKE_ID = '123456789012-abcdefghijk.apps.googleusercontent.com';
const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const flush = async (n = 6) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};

function survey(title: string): NonNullable<Work['survey']> {
  const students = [
    { row: 0, studentId: '90101', name: '가상학생가', answers: { 1: '산화 반응을 관찰함' } },
    { row: 1, studentId: '90102', name: '가상학생나', answers: { 1: '원리를 정리함' } },
  ];
  return {
    fileName: 'sample.xlsx',
    table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '활동'], rows: students.map((s) => [s.studentId, s.name, s.answers[1]]) },
    detected: { columns: [], questions: [{ no: 1, col: 2, title: '활동', short: false }], students, missingIdentity: false },
    useQuestions: [1],
    title,
    common: false,
    firstSemester: '',
  } as never;
}

const pane = (id: string) => $(`#screen [data-p="${id}"]`)!;

beforeEach(async () => {
  localStorage.clear();
  resetSettingsCache();
  DRIVE_CONFIG.clientId = '';
  await clearAll();
  replaceState(emptyState());
  vi.mocked(saveToDrive).mockClear();
  vi.mocked(continueFromDrive).mockClear();
  document.body.innerHTML = '<div id="app"></div>';
  mountShell(document.getElementById('app')!);
  update((w) => void (w.survey = survey('가상 과학')));
});
afterEach(() => {
  DRIVE_CONFIG.clientId = '';
  vi.restoreAllMocks();
});

describe('위 막대', () => {
  it('작업 이름·저장 표시·가림 표시만 있고 「작업 관리」 단추와 시트가 없음(누르는 단추가 아닌 글자)', () => {
    show('work');
    const slot = $('#manage')!;
    expect(slot.textContent).toContain('가상 과학');
    expect(slot.querySelector('[data-sc-time]')).not.toBeNull();
    expect(slot.querySelector('.sc-mask')?.textContent).toBe('개인정보 가려짐');
    expect(slot.querySelector('button, [data-go]')).toBeNull();
    expect(slot.textContent).not.toContain('작업 관리');
    expect(slot.querySelector('[aria-haspopup]')).toBeNull();
    expect(document.querySelector('dialog')).toBeNull();
    expect(document.querySelector('.topbar')!.textContent).not.toContain('작업 관리');
  });

  it('「설정」을 누르면 설정의 첫 칸 「이 작업」이 열림(다른 칸을 보던 중이어도)', () => {
    show('work');
    show('settings');
    ($('.set-nav [data-pane="ai"]') as HTMLElement).click();
    expect(pane('ai').hidden).toBe(false);
    ($('#setBtn') as HTMLElement).click();
    expect(state().screen).toBe('work');
    ($('#setBtn') as HTMLElement).click();
    expect(state().screen).toBe('settings');
    expect(pane('work').hidden).toBe(false);
    expect(pane('ai').hidden).toBe(true);
    expect($('.set-nav [data-pane="work"]')!.getAttribute('aria-current')).toBe('true');
    // 설정의 「닫기」는 설정을 열기 전 화면으로
    expect($('#setBtn')!.textContent).toBe('닫기');
    ($('#setBtn') as HTMLElement).click();
    expect(state().screen).toBe('work');
  });
});

describe('설정 왼쪽 목록', () => {
  it('목록을 누르면 그 칸만 보이고, 다시 그려도 고른 칸이 남음', () => {
    show('settings');
    expect(pane('work').hidden).toBe(false);
    ($('.set-nav [data-pane="ban"]') as HTMLElement).click();
    expect(pane('ban').hidden).toBe(false);
    expect([...document.querySelectorAll<HTMLElement>('#screen .set-main [data-p]')].filter((x) => !x.hidden)).toHaveLength(1);
    show('settings');
    expect(pane('ban').hidden).toBe(false);
  });
});

describe('「이 작업」: 작업 저장', () => {
  it('파일로 저장 → 작업 파일을 내려받음', () => {
    const made: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => (made.push(b as Blob), 'blob:x'));
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    show('settings');
    const b = pane('work').querySelector('[data-act="save"]') as HTMLButtonElement;
    expect(b.textContent).toBe('파일로 저장');
    b.click();
    expect(made).toHaveLength(1);
    expect(made[0]!.type).toBe('application/json');
  });

  it('드라이브(스프레드시트)에 저장 → 드라이브 저장을 부르고 결과를 한 줄로 알림', async () => {
    DRIVE_CONFIG.clientId = FAKE_ID;
    show('settings');
    const b = pane('work').querySelector('[data-act="drive"]') as HTMLButtonElement;
    expect(b.disabled).toBe(false);
    b.click();
    await flush();
    expect(saveToDrive).toHaveBeenCalledTimes(1);
    expect(pane('work').querySelector('.sc-message')!.textContent).toContain('드라이브에 저장했습니다.');
  });
});

describe('「이 작업」: 작업 불러오기', () => {
  it('파일 불러오기 → 고른 작업 파일로 바뀌고 작업 화면으로 감', async () => {
    update((w) => void (w.survey = survey('불러올 작업')));
    const saved = exportJson();
    update((w) => void (w.survey = survey('지금 작업')));
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
      if (this.type !== 'file') return;
      Object.defineProperty(this, 'files', { value: [new File([saved], 'w.json', { type: 'application/json' })] });
      this.onchange?.(new Event('change'));
    });
    show('settings');
    const b = pane('work').querySelector('[data-act="load"]') as HTMLButtonElement;
    expect(b.textContent).toBe('작업 불러오기');
    b.click();
    for (let i = 0; i < 50 && work().survey?.title !== '불러올 작업'; i++) await flush();
    expect(work().survey?.title).toBe('불러올 작업');
    expect(state().screen).not.toBe('settings');
  });

  it('드라이브에서 불러오기 → 넣은 주소로 불러오고 작업 화면으로 감', async () => {
    DRIVE_CONFIG.clientId = FAKE_ID;
    show('settings');
    const input = pane('work').querySelector('.sc-drive input') as HTMLInputElement;
    input.value = 'https://docs.google.com/spreadsheets/d/fake-sheet/edit';
    (pane('work').querySelector('[data-act="driveLoad"]') as HTMLButtonElement).click();
    await flush();
    expect(continueFromDrive).toHaveBeenCalledWith('https://docs.google.com/spreadsheets/d/fake-sheet/edit');
    expect(state().screen).not.toBe('settings');
  });
});

describe('「이 작업」: 직전 초안 되돌리기', () => {
  it('직전 초안이 없으면 꺼져 있고, 있으면 눌러 되돌림', () => {
    show('settings');
    expect((pane('work').querySelector('[data-act="restore"]') as HTMLButtonElement).disabled).toBe(true);
    update((w) => {
      w.selected = 1;
      student(w, 1).draft = '새 초안임.';
      student(w, 1).prevDraft = '앞선 초안임.';
    });
    show('settings');
    const b = pane('work').querySelector('[data-act="restore"]') as HTMLButtonElement;
    expect(b.disabled).toBe(false);
    expect(b.textContent).toContain('직전 초안 되돌리기');
    b.click();
    expect(work().students['1']?.draft).toBe('앞선 초안임.');
    expect(pane('work').querySelector('.sc-message')!.textContent).toBe('직전 초안으로 되돌렸습니다.');
  });

  it('가림이 켜져 있으면 단추에 이름 없이 학번만, 꺼져 있으면 이름', () => {
    update((w) => {
      w.selected = 1;
      student(w, 1).draft = '새 초안임.';
      student(w, 1).prevDraft = '앞선 초안임.';
    });
    expect(work().mask).toBe(true);
    show('settings');
    const on = pane('work').querySelector('[data-act="restore"]')!.textContent!;
    expect(on).not.toContain('가상학생나');
    expect(on).toContain('(90102)');
    update((w) => void (w.mask = false));
    show('settings');
    expect(pane('work').querySelector('[data-act="restore"]')!.textContent).toContain('(가상학생나)');
  });
});

describe('작업 모두 지우기', () => {
  it('「이 브라우저 정리」 칸에 하나만 있고 두 번 눌러야 지움', async () => {
    show('settings');
    const all = document.querySelectorAll('[data-act="clearWork"]');
    expect(all).toHaveLength(1);
    expect(pane('wipe').contains(all[0]!)).toBe(true);
    expect($('#manage [data-act="clearWork"]')).toBeNull();
    (all[0] as HTMLElement).click();
    await flush();
    expect(state().works.subj.survey).not.toBeNull();
    ($('[data-act="clearWork"]') as HTMLElement).click();
    for (let i = 0; i < 200 && state().works.subj.survey; i++) await flush();
    expect(state().works.subj.survey).toBeNull();
  });
});
