// 드라이브(스프레드시트) 저장: 클라이언트 ID가 없어도 단추를 숨기지 않고 꺼 두며 까닭·설정 링크를 보임.
// 설정에 ID를 넣으면 켜짐, 잘못된 형식은 거절, 지우면 다시 꺼짐. 합성 값만 씀(실제 ID 아님).
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import '../../src/app/screens/work';
import '../../src/app/screens/export';
import '../../src/app/screens/start';
import '../../src/app/screens/settings';
import { mountShell, show } from '../../src/app/router';
import { clearAll, emptyState, replaceState, update } from '../../src/app/store';
import { resetSettingsCache, saveSettings } from '../../src/app/settings';
import { driveBlockReason, driveConfig, validClientId, DRIVE_CONFIG } from '../../src/drive';

const FAKE_ID = '123456789012-abcdefghijk.apps.googleusercontent.com';
const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const loc = (protocol: string, hostname = 'example.org') => ({ protocol, hostname, origin: `${protocol}//${hostname}`, pathname: '/' });

beforeEach(async () => {
  localStorage.clear();
  resetSettingsCache();
  saveSettings({ driveClientId: '' });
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
afterEach(() => saveSettings({ driveClientId: '' }));

describe('드라이브 설정 값', () => {
  it('배포 기본값은 비어 있고, 설정 값(형식이 맞을 때)을 먼저 씀', () => {
    expect(DRIVE_CONFIG.clientId).toBe('');
    expect(driveConfig().clientId).toBe('');
    saveSettings({ driveClientId: FAKE_ID });
    expect(driveConfig().clientId).toBe(FAKE_ID);
    saveSettings({ driveClientId: 'not-an-id' });
    expect(driveConfig().clientId).toBe('');
  });
  it('형식 검사', () => {
    expect(validClientId(FAKE_ID)).toBe(true);
    expect(validClientId('abc')).toBe(false);
    expect(validClientId('123-abc.apps.google.com')).toBe(false);
  });
  it('막는 까닭: ID 없음 / 파일로 연 주소', () => {
    expect(driveBlockReason({ clientId: '', redirectUri: '' }, loc('https:'))).toContain('클라이언트 ID');
    expect(driveBlockReason({ clientId: FAKE_ID, redirectUri: '' }, loc('file:', ''))).toContain('배포 주소');
    expect(driveBlockReason({ clientId: FAKE_ID, redirectUri: '' }, loc('https:'))).toBeNull();
  });
});

describe('화면: 숨기지 않고 꺼 둠', () => {
  it.each(['export', 'work'] as const)('%s 화면에 드라이브 저장 단추가 보이고 꺼져 있으며 까닭과 설정 링크', (id) => {
    show(id);
    const b = $('#screen [data-act="drive"]') as HTMLButtonElement;
    expect(b).not.toBeNull();
    expect(b.textContent).toBe('드라이브(스프레드시트)에 저장');
    expect(b.disabled).toBe(true);
    // 작업 화면은 단추 옆에, 내보내기는 「파일로 저장」과 같은 줄 아래에 안내문 한 번
    const why = (b.parentElement!.querySelector('.drive-why') ?? b.parentElement!.parentElement!.querySelector('.drive-why'))!;
    if (id === 'export') {
      expect(b.parentElement!.querySelector('[data-act="save"]')).not.toBeNull();
      expect(b.parentElement!.nextElementSibling).toBe(why);
      expect(document.querySelectorAll('#screen .drive-why')).toHaveLength(1);
    }
    expect(why.textContent).toContain('구글 연결 설정(클라이언트 ID)이 아직 없습니다');
    (why.querySelector('[data-go="settings"]') as HTMLElement).click();
    expect(document.querySelector('#screen .sc-settings')).not.toBeNull();
  });
  it('설정 「이 작업」에도 저장·불러오기 단추가 보이고 꺼져 있으며, 링크는 「구글 연결」 칸을 엶', () => {
    show('work');
    ($('.sc-trigger') as HTMLElement).click();
    const pane = $('#screen [data-p="work"]')!;
    expect(pane.hidden).toBe(false);
    expect((pane.querySelector('[data-act="drive"]') as HTMLButtonElement).disabled).toBe(true);
    expect((pane.querySelector('[data-act="driveLoad"]') as HTMLButtonElement).disabled).toBe(true);
    const link = pane.querySelector('.drive-why [data-pane="google"]') as HTMLElement;
    expect(link.textContent).toBe('구글 연결 열기');
    link.click();
    expect(($('#screen [data-p="google"]') as HTMLElement).hidden).toBe(false);
    expect(($('#screen [data-p="work"]') as HTMLElement).hidden).toBe(true);
  });
  it('설정 「이 작업」: 안내문은 칸 안에 한 번만, 저장 단추 둘은 같은 줄, 「설정에서 입력하세요」 없이 링크만', () => {
    show('settings');
    const pane = $('#screen [data-p="work"]')!;
    const whys = pane.querySelectorAll('.drive-why');
    expect(whys).toHaveLength(1);
    expect(whys[0]!.textContent).toContain('클라이언트 ID)이 아직 없습니다.');
    expect(whys[0]!.textContent).not.toContain('설정에서 입력하세요');
    const drive = pane.querySelector('[data-act="drive"]')!;
    const file = pane.querySelector('[data-act="save"]')!;
    expect(drive.parentElement).toBe(file.parentElement);
    expect(drive.parentElement!.classList.contains('sc-actions')).toBe(true);
    expect(drive.parentElement!.nextElementSibling).toBe(whys[0]);
  });
  it('시작 화면의 드라이브에서 불러오기도 보이고 꺼져 있음', () => {
    show('start');
    expect(($('#screen [data-act="driveLoad"]') as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('설정에서 클라이언트 ID 넣기·지우기', () => {
  it('잘못된 형식은 거절, 맞는 ID를 넣으면 단추가 켜지고, 지우면 다시 꺼짐', () => {
    show('settings');
    const input = () => $('#driveId') as HTMLInputElement;
    input().value = 'abc';
    $('[data-act="driveIdSave"]')!.click();
    expect($('.drive-id-err')?.textContent).toContain('형식이 맞지 않습니다');
    expect(driveConfig().clientId).toBe('');

    input().value = FAKE_ID;
    $('[data-act="driveIdSave"]')!.click();
    expect(driveConfig().clientId).toBe(FAKE_ID);
    show('export');
    expect(($('#screen [data-act="drive"]') as HTMLButtonElement).disabled).toBe(false);
    expect($('#screen .drive-why')).toBeNull();

    show('settings');
    $('[data-act="driveIdClear"]')!.click();
    expect(driveConfig().clientId).toBe('');
    show('export');
    expect(($('#screen [data-act="drive"]') as HTMLButtonElement).disabled).toBe(true);
  });
});
