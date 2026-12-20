import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

// 이 Node는 내장 localStorage가 jsdom 것을 가려 메서드가 없음 → 메모리 저장소로 바꿔 끼움(가져오기보다 먼저)
vi.hoisted(() => {
  class MemStorage {
    private m = new Map<string, string>();
    get length() { return this.m.size; }
    key(i: number) { return [...this.m.keys()][i] ?? null; }
    getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
    setItem(k: string, v: string) { this.m.set(k, String(v)); }
    removeItem(k: string) { this.m.delete(k); }
    clear() { this.m.clear(); }
  }
  for (const name of ['localStorage', 'sessionStorage']) {
    Object.defineProperty(globalThis, name, { value: new MemStorage(), configurable: true, writable: true });
  }
});

import '../../src/app/screens/start';
import '../../src/app/screens/settings';
import { mountShell, show } from '../../src/app/router';
import { clearAll, emptyState, exportJson, importJson, loadSaved, replaceState, saveNow, setMemoryOnly, state } from '../../src/app/store';
import { resetSettingsCache } from '../../src/app/settings';
import { addKey, clearKeys, LOCAL_BRIDGE_ID } from '../../src/app/keyStore';
import { ACTIVITY_PRESET_DATA, CLUB_ACTIVITY_PRESET_DATA } from '../../src/app/workLogic';
import { bootScript } from '../../skills/seteuk-studio/scripts/serve';

const OLD = ACTIVITY_PRESET_DATA.map((p) => p.name);
const CLUB = CLUB_ACTIVITY_PRESET_DATA.map((p) => p.name);

/** 저장본 JSON: 과목·동아리 활동 목록과 동아리 학생 체크를 넣음 */
function saved(subj: string[], club: string[]): string {
  const s = JSON.parse(exportJson()) as Record<string, any>;
  s.works.subj.activities = subj;
  s.works.club.activities = club;
  s.works.club.commonActivities = ['발표', '보고서 제출'];
  s.works.club.students = { 0: { activityChecks: ['인터뷰', '문제 만들기'], activityOff: ['발표'] } };
  return JSON.stringify(s);
}

describe('저장본의 옛 동아리 활동 목록을 동아리 기본 목록으로 교체', () => {
  beforeEach(() => {
    replaceState(emptyState());
  });

  it('옛 기본 8개와 똑같으면 동아리 기본 8개로 바꾸고, 옛 이름의 체크·공통 표시는 뺌. 과목 탭은 그대로', () => {
    importJson(saved([...OLD], [...OLD]));
    const club = state().works.club;
    expect(club.activities).toEqual(CLUB);
    expect(club.commonActivities).toEqual([]);
    expect(club.students['0']?.activityChecks).toBeUndefined();
    expect(club.students['0']?.activityOff).toBeUndefined();
    expect(state().works.subj.activities).toEqual(OLD);
  });

  it('교사가 고치거나 더하거나 순서를 바꾼 목록은 그대로 둠', () => {
    const edited = [...OLD.slice(0, 7), '축제 준비'];
    const added = [...OLD, '축제 준비'];
    const reordered = [OLD[1]!, OLD[0]!, ...OLD.slice(2)];
    for (const list of [edited, added, reordered, OLD.slice(0, 7)]) {
      importJson(saved([...OLD], list));
      expect(state().works.club.activities).toEqual(list);
      expect(state().works.club.students['0']?.activityChecks).toEqual(['인터뷰', '문제 만들기']);
    }
  });

  it('브라우저에 남은 작업을 열 때도 바꿈', async () => {
    setMemoryOnly(false);
    await clearAll();
    replaceState(emptyState());
    // 옛 목록 그대로 저장한 뒤 다시 읽음
    replaceState(JSON.parse(saved([...OLD], [...OLD])));
    await saveNow();
    replaceState(emptyState());
    expect(await loadSaved(true)).toBe('loaded');
    expect(state().works.club.activities).toEqual(CLUB);
    expect(state().works.subj.activities).toEqual(OLD);
  });
});

describe('「이 브라우저 정리」의 등록한 API 키 수', () => {
  const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
  const wipeText = () => $('[data-p="wipe"]')!.textContent ?? '';
  const putBridge = () => {
    for (const s of [sessionStorage, localStorage]) {
      const v = JSON.parse(s.getItem('seteuk.keys') ?? '[]') as unknown[];
      s.setItem('seteuk.keys', JSON.stringify([{ id: LOCAL_BRIDGE_ID, name: '내 컴퓨터', value: LOCAL_BRIDGE_ID, kind: 'gateway', status: 'ok' }, ...v]));
    }
  };

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    resetSettingsCache();
    clearKeys();
    replaceState(emptyState());
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.getElementById('app')!);
  });

  it('「내 컴퓨터」 연결만 있으면 줄을 두지 않음', () => {
    putBridge();
    show('settings');
    expect(wipeText()).not.toContain('등록한 API 키');
    expect($('[data-act="clearKeys"]')).toBeNull();
    expect($('[data-p="wipe"] [data-act="clearWork"]')).not.toBeNull();
  });

  it('키가 하나도 없어도 줄을 두지 않음', () => {
    show('settings');
    expect(wipeText()).not.toContain('등록한 API 키');
    expect($('[data-act="clearKeys"]')).toBeNull();
  });

  it('「내 컴퓨터」와 키 하나가 있으면 키만 세어 1개', () => {
    addKey({ name: '', kind: 'anthropic', value: 'sk-ant-api03-TESTONLYzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzAB12' });
    putBridge();
    show('settings');
    expect(wipeText()).toContain('등록한 API 키 1개');
    expect($('[data-act="clearKeys"]')).not.toBeNull();
  });

  it('로컬 서버가 넣는 연결의 id와 앱이 빼고 세는 id가 같음', () => {
    expect(bootScript()).toContain(`"id":"${LOCAL_BRIDGE_ID}"`);
  });
});
