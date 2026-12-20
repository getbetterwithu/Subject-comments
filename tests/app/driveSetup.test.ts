// 드라이브(스프레드시트) 저장: 구글 연결 ID(DRIVE_CONFIG.clientId)가 비어 있으면 드라이브 줄·단추·안내를 아예 그리지 않음.
// 설정에는 ID 입력 칸이 없고, 배포 설정에 ID 한 줄을 넣으면 켜짐. 합성 값만 씀(실제 ID 아님).
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import '../../src/app/screens/work';
import '../../src/app/screens/export';
import '../../src/app/screens/start';
import '../../src/app/screens/settings';
import { mountShell, show, setSettingsPane } from '../../src/app/router';
import { clearAll, emptyState, replaceState, update } from '../../src/app/store';
import { resetSettingsCache } from '../../src/app/settings';
import { driveConfig, driveAvailable, DRIVE_CONFIG } from '../../src/drive';

const FAKE_ID = '123456789012-abcdefghijk.apps.googleusercontent.com';
/** 배포 설정에 들어 있는 값(각 시험이 바꾸기 전에 읽어 둠) */
const SHIPPED_ID = DRIVE_CONFIG.clientId;
const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const screenText = () => $('#screen')!.textContent ?? '';
const loc = (protocol: string, hostname = 'example.org') => ({ protocol, hostname, origin: `${protocol}//${hostname}`, pathname: '/' });

/** 화면에 보이면 안 되는 개발 용어·주소 안내 */
const DEV_WORDS = ['클라이언트 ID', '설정에서 입력하세요', '배포 주소', '구글 연결', 'OAuth', '리디렉션'];

beforeEach(async () => {
  localStorage.clear();
  resetSettingsCache();
  DRIVE_CONFIG.clientId = '';
  await clearAll();
  replaceState(emptyState());
  if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
  }
  document.body.innerHTML = '<div id="app"></div>';
  mountShell(document.getElementById('app')!);
  update((w) => {
    w.survey = {
      fileName: 'a.xlsx', table: { sheetName: 's', sheetNames: ['s'], headers: [], rows: [] },
      detected: { columns: [], questions: [{ no: 1, col: 2, title: '활동', short: false }], students: [{ row: 0, studentId: '10101', name: '학생가', answers: { 1: '산화 반응을 관찰함' } }], missingIdentity: false },
      useQuestions: [1], title: '과학', common: false, firstSemester: '',
    } as never;
  });
});
afterEach(() => {
  DRIVE_CONFIG.clientId = SHIPPED_ID;
});

describe('드라이브 설정 값', () => {
  it('배포 설정에 웹 클라이언트 ID가 들어 있음(드라이브 켜짐)', () => {
    expect(SHIPPED_ID.trim()).not.toBe('');
    expect(SHIPPED_ID).toMatch(/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/);
  });
  it('배포 설정 한 줄(DRIVE_CONFIG.clientId)만 씀', () => {
    expect(DRIVE_CONFIG.clientId).toBe('');
    expect(driveConfig().clientId).toBe('');
    // 예전에 설정 화면에 넣어 둔 값은 더 이상 쓰지 않음
    localStorage.setItem('seteuk.settings', JSON.stringify({ driveClientId: FAKE_ID }));
    resetSettingsCache();
    expect(driveConfig().clientId).toBe('');
    DRIVE_CONFIG.clientId = FAKE_ID;
    expect(driveConfig().clientId).toBe(FAKE_ID);
  });
  it('쓸 수 있는 주소: ID가 있고 https 또는 내 컴퓨터 주소', () => {
    expect(driveAvailable({ clientId: '', redirectUri: '' }, loc('https:'))).toBe(false);
    expect(driveAvailable({ clientId: FAKE_ID, redirectUri: '' }, loc('file:', ''))).toBe(false);
    expect(driveAvailable({ clientId: FAKE_ID, redirectUri: '' }, loc('https:'))).toBe(true);
  });
});

describe('ID가 없으면 드라이브 줄·단추를 그리지 않음', () => {
  it.each(['export', 'work', 'start'] as const)('%s 화면: 드라이브 단추·안내 없음, 개발 용어 없음', (id) => {
    show(id);
    expect($('#screen [data-act="drive"]')).toBeNull();
    expect($('#screen [data-act="driveLoad"]')).toBeNull();
    expect($('#screen .sc-drive')).toBeNull();
    expect(screenText()).not.toContain('드라이브');
    for (const w of DEV_WORDS) expect(screenText()).not.toContain(w);
  });
  it('설정: 「구글 연결」 칸과 ID 입력 칸이 없고, 모든 칸에 드라이브 말이 없음', () => {
    for (const p of ['work', 'ai', 'priv', 'ban', 'wipe'] as const) {
      setSettingsPane(p);
      show('settings');
      expect($('#screen [data-pane="google"]')).toBeNull();
      expect($('#screen [data-p="google"]')).toBeNull();
      expect($('#driveId')).toBeNull();
      expect($('#screen [data-act="drive"]')).toBeNull();
      expect($('#screen [data-act="driveLoad"]')).toBeNull();
      expect(screenText()).not.toContain('드라이브');
      for (const w of DEV_WORDS) expect(screenText()).not.toContain(w);
    }
    // 「이 작업」 칸의 파일 저장·불러오기는 그대로
    setSettingsPane('work');
    show('settings');
    expect($('#screen [data-p="work"] [data-act="save"]')).not.toBeNull();
    expect($('#screen [data-p="work"] [data-act="load"]')).not.toBeNull();
    expect($('#screen [data-p="work"]')!.textContent).toContain('저장한 작업 파일을 엽니다.');
  });
});

describe('ID 한 줄을 넣으면 켜짐', () => {
  it('작업·내보내기·시작·설정 「이 작업」에 드라이브 단추가 켜진 채 보이고, 안내 문구는 없음', () => {
    DRIVE_CONFIG.clientId = FAKE_ID;
    for (const id of ['export', 'work'] as const) {
      show(id);
      const b = $('#screen [data-act="drive"]') as HTMLButtonElement;
      expect(b.textContent).toBe('드라이브(스프레드시트)에 저장');
      expect(b.disabled).toBe(false);
      for (const w of DEV_WORDS) expect(screenText()).not.toContain(w);
    }
    show('start');
    expect(($('#screen [data-act="driveLoad"]') as HTMLButtonElement).disabled).toBe(false);
    setSettingsPane('work');
    show('settings');
    const pane = $('#screen [data-p="work"]')!;
    const drive = pane.querySelector('[data-act="drive"]')!;
    expect(drive.parentElement).toBe(pane.querySelector('[data-act="save"]')!.parentElement);
    expect(pane.querySelector('[data-act="driveLoad"]')).not.toBeNull();
    expect(pane.textContent).toContain('저장한 작업 파일이나 드라이브 스프레드시트를 엽니다.');
    expect($('#screen [data-pane="google"]')).toBeNull();
  });
});
