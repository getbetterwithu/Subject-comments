// 설정 정리 1안: 가림 스위치 하나(예전 저장본 옮기기 포함), 「쓰지 않을 말」 한 목록(예전 목록 옮기기, 초안에서 잡기),
// 작업 시트에는 저장·불러오기·되돌리기만, 설문 화면 오른쪽 기둥에서 개인정보·이 브라우저 정리 뺌. 합성 자료만 씀.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import '../../src/app/screens/start';
import '../../src/app/screens/upload';
import '../../src/app/screens/work';
import '../../src/app/screens/settings';
import { mountShell, show } from '../../src/app/router';
import { mountManage } from '../../src/app/screens/manage';
import {
  clearAll, emptyState, replaceState, state, update, student, importJson, exportJson, loadSaved, saveNow, setMemoryOnly, work,
} from '../../src/app/store';
import { settings, saveSettings, resetSettingsCache } from '../../src/app/settings';
import { setMock } from '../../src/app/ai';
import { setMockDelay } from '../../src/app/mockAi';
import { ruleCheck, AVOID_CATEGORY } from '../../src/app/workLogic';
import { reviewInfo, ISSUE_NAME } from '../../src/app/screens/work.logic';
import type { Work } from '../../src/types';

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const flush = async (n = 6) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
const LONG = '철이 녹스는 산화 반응을 실험으로 관찰하고 원리를 정리함';

function survey(n = 2): NonNullable<Work['survey']> {
  const students = Array.from({ length: n }, (_, i) => ({ row: i, studentId: `9030${i + 1}`, name: `학생${'가나다'[i]}`, answers: { 1: LONG } }));
  return {
    fileName: 'sample.xlsx',
    table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '활동'], rows: students.map((s) => [s.studentId, s.name, s.answers[1]]) },
    detected: { columns: [], questions: [{ no: 1, col: 2, title: '활동', short: false }], students, missingIdentity: false },
    useQuestions: [1],
    title: '통합과학',
    common: false,
    firstSemester: '',
  } as never;
}

beforeEach(async () => {
  localStorage.clear();
  resetSettingsCache();
  await clearAll();
  replaceState(emptyState());
  setMock(true);
  setMockDelay(0);
  document.body.innerHTML = '<div id="app"></div>';
  mountShell(document.getElementById('app')!);
  update((w) => void (w.survey = survey()));
});
afterEach(() => {
  setMock(false);
  localStorage.clear();
  resetSettingsCache();
});

describe('학번·이름 가림: 설정의 스위치 하나', () => {
  it('설정 스위치가 두 탭 모든 작업의 가림을 함께 바꾸고, 「가림 켜짐/꺼짐」 표시도 따름', () => {
    expect(settings().maskDefault).toBe(true);
    show('settings');
    const t = $('[data-act="maskDefault"]')!;
    expect(t.textContent).toContain('AI에 보낼 때 학번·이름 가리기');
    expect(t.getAttribute('aria-pressed')).toBe('true');
    t.click();
    expect(settings().maskDefault).toBe(false);
    expect(state().works.subj.mask).toBe(false);
    expect(state().works.club.mask).toBe(false);
    const host = document.createElement('div');
    document.body.append(host);
    mountManage(host);
    expect(host.querySelector('.sc-tag')?.textContent).toBe('가림 꺼짐');
    $('[data-act="maskDefault"]')!.click();
    expect(state().works.subj.mask).toBe(true);
    expect(state().works.club.mask).toBe(true);
  });

  it('예전 저장본: 작업 가운데 하나라도 가림이 켜져 있었으면 설정이 꺼져 있어도 켜짐으로 옮김', () => {
    saveSettings({ maskDefault: false });
    update((_w, s) => {
      s.works.subj.mask = false;
      s.works.club.mask = true;
    });
    const old = exportJson();
    importJson(old, false);
    expect(settings().maskDefault).toBe(true);
    expect(state().works.subj.mask).toBe(true);
    expect(state().works.club.mask).toBe(true);
  });

  it('예전 저장본: 설정 기본값이 켜져 있으면 작업이 모두 꺼져 있어도 켜짐', () => {
    update((_w, s) => {
      s.works.subj.mask = false;
      s.works.club.mask = false;
    });
    const old = exportJson();
    expect(settings().maskDefault).toBe(true);
    importJson(old);
    expect(state().works.subj.mask).toBe(true);
    expect(state().works.club.mask).toBe(true);
  });

  it('설정과 작업이 모두 꺼져 있으면 꺼진 채로 둠', () => {
    saveSettings({ maskDefault: false });
    update((_w, s) => {
      s.works.subj.mask = false;
      s.works.club.mask = false;
    });
    importJson(exportJson(), false);
    expect(settings().maskDefault).toBe(false);
    expect(state().works.subj.mask).toBe(false);
  });

  it('브라우저에 남은 작업을 열 때도 같은 규칙(설정 꺼짐 + 작업 켜짐 → 켜짐)', async () => {
    setMemoryOnly(false);
    update((_w, s) => {
      s.works.subj.mask = true;
      s.works.club.mask = false;
    });
    await saveNow();
    saveSettings({ maskDefault: false });
    replaceState(emptyState(false));
    expect(await loadSaved(false)).toBe('loaded');
    expect(settings().maskDefault).toBe(true);
    expect(state().works.club.mask).toBe(true);
  });
});

describe('쓰지 않을 말: 한 목록', () => {
  it('예전 설정의 학교명·축제명 목록을 그대로 옮겨 받음', () => {
    localStorage.setItem('seteuk.settings', JSON.stringify({ schoolNames: ['한빛고', '까닭'], festivalNames: ['한빛제', '한빛고'] }));
    resetSettingsCache();
    expect(settings().avoidWords).toEqual(['한빛고', '까닭', '한빛제']);
    // 새로 저장하면 한 목록으로 남고, 작업을 지워도 그대로
    saveSettings({ avoidWords: [...settings().avoidWords, '거듭 보며'] });
    resetSettingsCache();
    expect(settings().avoidWords).toEqual(['한빛고', '까닭', '한빛제', '거듭 보며']);
  });

  it('설정 화면: 「쓰지 않을 말」 한 칸에서 넣고 빼며, 작업이 바뀌어도 남음', async () => {
    show('settings');
    expect($('.sc-settings')?.textContent).toContain('쓰지 않을 말');
    expect($('.sc-settings')?.textContent).not.toContain('초안에서 제외할 표현');
    const input = $('#wvalue') as HTMLInputElement;
    input.value = '까닭, 거듭 보며';
    $('[data-act="addWord"]')!.click();
    expect(settings().avoidWords).toEqual(['까닭', '거듭 보며']);
    $('[data-word="까닭"]')!.click();
    expect(settings().avoidWords).toEqual(['거듭 보며']);
    await clearAll();
    expect(settings().avoidWords).toEqual(['거듭 보며']);
  });

  it('초안에 쓰지 않을 말이 있으면 1단계 규칙에서 잡혀 「확인할 곳」이 되고, 무엇이 걸렸는지 보임', () => {
    saveSettings({ avoidWords: ['거듭 보며'] });
    update((w) => {
      const st = student(w, 0);
      st.draft = '실험 결과를 거듭 보며 원리를 정리함.';
      st.status = '초안';
      w.selected = 0;
    });
    const res = ruleCheck('subj', work(), work().students['0']!.draft);
    const hit = res.issues.find((i) => i.kind === 'custom');
    expect(hit?.text).toBe('거듭 보며');
    expect(hit?.category).toBe(AVOID_CATEGORY);
    const info = reviewInfo('subj', work())[0]!;
    expect(info.todo).toBeGreaterThan(0);
    expect(info.kinds).toContain(ISSUE_NAME.custom);
    show('work');
    expect($('#checks')?.textContent).toContain('쓰면 안 되는 말');
    expect($('#checks')?.textContent).toContain('거듭 보며');
    expect($('#rows [data-row="0"] .stu-st')?.textContent).toContain('확인할 곳');
  });
});

describe('자리 정리', () => {
  it('설문 올리기 오른쪽 기둥에 개인정보·이 브라우저 정리가 없음', () => {
    show('upload');
    const side = $('.up2-side')!;
    expect(side.textContent).not.toContain('개인정보');
    expect(side.textContent).not.toContain('이 브라우저 정리');
    expect($('[data-act="mask"]')).toBeNull();
    expect($('[data-act="clearAll"]')).toBeNull();
  });

  it('작업 관리 시트: 저장·불러오기·되돌리기만, 설정 열기·지우기 없음', () => {
    const proto = HTMLDialogElement.prototype;
    const open = proto.showModal;
    proto.showModal = function () { this.open = true; };
    try {
      const host = document.createElement('div');
      document.body.append(host);
      mountManage(host);
      host.querySelector('button')!.click();
      const d = host.querySelector('dialog')!;
      expect(d.querySelector('[data-act="save"]')).not.toBeNull();
      expect(d.querySelector('[data-act="load"]')).not.toBeNull();
      expect(d.querySelector('[data-act="restore"]')).not.toBeNull();
      expect(d.querySelector('[data-act="settings"]')).toBeNull();
      expect(d.querySelector('[data-go="settings"]')).toBeNull();
      expect(d.querySelector('[data-act="clearWork"]')).toBeNull();
      expect(d.querySelector('[data-act="clearKeys"]')).toBeNull();
      expect(d.textContent).not.toContain('설정 열기');
      expect(d.textContent).not.toContain('이 브라우저 정리');
    } finally {
      proto.showModal = open;
    }
  });

  it('설정 한 곳에 AI 연결·개인정보·쓰지 않을 말·구글 드라이브 연결·이 브라우저 정리(두 번 누르기 그대로)', async () => {
    show('settings');
    const titles = [...document.querySelectorAll('.sc-settings .set-lab h3')].map((h) => h.textContent);
    expect(titles).toEqual(['AI 연결', '개인정보', '쓰지 않을 말', '구글 드라이브 연결', '이 브라우저 정리']);
    $('[data-act="clearWork"]')!.click();
    await flush();
    expect(state().works.subj.survey).not.toBeNull();
    $('[data-act="clearWork"]')!.click();
    // 저장소에서 먼저 지운 뒤에 작업을 비우므로 끝나기를 기다림
    for (let i = 0; i < 200 && state().works.subj.survey; i++) await flush();
    expect(state().works.subj.survey).toBeNull();
  });

  it('시작 화면의 키 바로가기는 설정으로 감', () => {
    show('start');
    const k = $('[data-act="keys"]');
    if (k) {
      k.click();
      expect(state().screen).toBe('settings');
    }
  });
});
