/**
 * 갈래 A 껍데기(접수27·28): 본문 틀, 앱 정의 표, 위쪽 줄 글자·동작, 설정 겹쳐 뜨는 창, 이동 기록, 단계 상자 CSS.
 * 화면 파일 대신 시험용 화면을 등록해 껍데기만 봄. 합성 자료만 씀(실제 학생·반 아님).
 */
import 'fake-indexeddb/auto';
import fs from 'node:fs';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import '../../src/app/screens/start';
import '../../src/app/screens/upload';
import '../../src/app/screens/settings';
import '../../src/app/screens/home';
import { mountShell, registerScreen, show, stepsFor } from '../../src/app/router';
import { APP_DEFS, APP_NAME, appDef, ownerOf } from '../../src/app/appDef';
import { clearAll, emptyState, replaceState, state } from '../../src/app/store';
import { setMock } from '../../src/app/ai';
import { setHrView } from '../../src/homeroom/session';
import { hrStepState } from '../../src/homeroom/nav';
import { HR_FORM_STEPS, HR_WRITE_STEPS } from '../../src/homeroom/steps';
import { resetNavHistoryForTest, trackModal } from '../../src/app/navHistory';
import type { ClassView } from '../../src/homeroom/api';
import type { ScreenId } from '../../src/types';

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;

// 종합의견 화면 자리에 시험용 화면(본문 틀을 스스로 붙이지 않음)
const HR_IDS = [...HR_FORM_STEPS, ...HR_WRITE_STEPS].map((s) => s.id);
for (const id of HR_IDS) registerScreen({ id, render: (root) => void (root.innerHTML = `<h2 class="h2">${id}</h2>`) });

function fakeClass(id: string, classNo = '3'): ClassView {
  return {
    id,
    settings: { level: 'ms', grade: 1, semester: '학년 전체', classNo, charLimit: 300, hasPrevTerm: 'none' },
    survey: { title: '생활 설문' },
    tone: { confirmed: false },
    summary: { students: [{ id: 's1' }], counts7: { checked: 0 } },
  } as unknown as ClassView;
}

async function setup(): Promise<void> {
  setMock(true);
  await clearAll();
  replaceState(emptyState());
  resetNavHistoryForTest();
  setHrView(null);
  document.body.innerHTML = '<div id="app"></div>';
  mountShell(document.getElementById('app')!);
}

// 실제 뒤로 가기는 나중에 popstate를 보내 다음 시험에 섞이므로 막아 둠(부른 것만 셈)
beforeEach(async () => {
  vi.restoreAllMocks();
  vi.spyOn(history, 'go').mockImplementation(() => {});
  vi.spyOn(history, 'back').mockImplementation(() => {});
  await setup();
});

describe('본문 틀: 껍데기가 모든 화면에 body를 씌움', () => {
  it('화면이 body를 붙이지 않아도 뿌리에 body가 있음(대문만 자기 틀)', () => {
    setHrView(fakeClass('c1'));
    for (const id of ['hrClass', 'hrSurvey', 'hrUpload', 'start', 'upload'] as ScreenId[]) {
      show(id);
      const root = $(`#screen > section[data-screen="${state().screen}"]`)!;
      expect(root.classList.contains('body'), id).toBe(true);
    }
  });
});

describe('앱 정의 표', () => {
  it('이름·글자 수·묶음 이름이 한곳에 있음', () => {
    expect(appDef('seteuk').limit.bytes).toBe(1500);
    expect(appDef('hr').limit).toEqual({ chars: 300, bytes: 900 });
    expect(appDef('hr').groupLabel.write).toBe('종합의견 쓰기');
    expect(appDef('seteuk').groupLabel.write).toBe('세특 쓰기');
    expect(Object.values(APP_DEFS).map((d) => d.brandName)).toEqual([APP_NAME, APP_NAME]);
    expect(ownerOf('hrDrafts')).toBe('hr');
    expect(ownerOf('work')).toBe('seteuk');
    expect(ownerOf('settings')).toBeNull();
  });

  it('완료 조건은 종합의견 쪽 hrStepState를 그대로 부름', () => {
    const v = fakeClass('c1');
    setHrView(v);
    for (const id of HR_IDS) expect(appDef('hr').stepState(id)).toBe(hrStepState(id, v));
  });

  it('종합의견 화면에서 단계 목록은 표의 값', () => {
    setHrView(fakeClass('c1'));
    show('hrSurvey');
    expect(stepsFor().map((s) => s.id)).toEqual(HR_FORM_STEPS.map((s) => s.id));
  });
});

describe('위쪽 줄', () => {
  it('종합의견 화면: 작성기 이름이 보이고 「과목 세특」·세특 저장 상태·「가림 켜짐」이 없음', () => {
    setHrView(fakeClass('c1'));
    show('hrSurvey');
    const bar = $('.topbar')!;
    expect($('#appKindTag')!.textContent).toBe('행동특성 및 종합의견');
    expect(bar.textContent).not.toContain('과목 세특');
    expect(bar.textContent).not.toContain('저장 전');
    expect(bar.textContent).not.toContain('가림 켜짐');
    expect($('#manage')!.textContent).toContain('1학년 3반');
    expect($('#tabs')!.textContent).toContain('종합의견 쓰기');
    expect($('.app')!.getAttribute('data-app')).toBe('hr');
  });

  it('세특 화면: 상태는 누르는 단추가 아닌 글자, 가림은 평범한 「개인정보 가려짐」', () => {
    show('upload');
    expect($('#appKindTag')!.textContent).toBe('세부능력 및 특기사항');
    const slot = $('#manage')!;
    expect(slot.querySelector('button, [data-go]')).toBeNull();
    expect(slot.textContent).not.toContain('가림 켜짐');
    expect($('.topbar')!.textContent).not.toContain('작업 목록');
  });

  it('대문에서는 묶음 단추 자리(빈 고리)와 작성기 이름을 숨김', () => {
    show('home');
    expect($('#tabs')!.classList.contains('hide')).toBe(true);
    expect($('#appKindTag')!.classList.contains('hide')).toBe(true);
  });

  it('AI 이름 → 설정의 AI 칸, 「설정」 → 늘 첫 칸', () => {
    show('upload');
    expect($('#aiBadge')!.dataset.pane).toBe('ai');
    expect($('#setBtn')!.dataset.pane).toBe('work');
    $('#aiBadge')!.classList.remove('hide');
    $('#aiBadge')!.click();
    expect(state().screen).toBe('settings');
    expect(($('#screen [data-p="ai"]') as HTMLElement).hidden).toBe(false);
    ($('[data-set-close]') as HTMLElement).click();
    expect(state().screen).toBe('upload');
    $('#setBtn')!.click();
    expect(($('#screen [data-p="work"]') as HTMLElement).hidden).toBe(false);
  });
});

describe('설정: 보던 화면 위에 겹쳐 뜨는 창', () => {
  it('보던 화면은 남고(누를 수 없게), 닫으면 그 화면으로', () => {
    show('upload');
    show('settings');
    const under = $('#screen > section[data-screen="upload"]');
    expect(under).not.toBeNull();
    expect(under!.hasAttribute('inert')).toBe(true);
    expect($('#screen .set-overlay [role="dialog"] section[data-screen="settings"]')).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(state().screen).toBe('upload');
    expect($('.set-overlay')).toBeNull();
  });
});

describe('이동 기록', () => {
  it('설정 칸을 바꾸면 기록 한 칸, 「닫기」는 기록을 쌓지 않고 뒤로 감', () => {
    show('upload');
    show('settings');
    const go = vi.mocked(history.go);
    go.mockClear();
    const push = vi.spyOn(history, 'pushState');
    ($('.set-nav [data-pane="ban"]') as HTMLElement).click();
    expect(push).toHaveBeenCalledTimes(1);
    expect(history.state.pane).toBe('ban');
    expect(history.state.setDepth).toBe(2);
    push.mockClear();
    $('#setBtn')!.click();
    expect(state().screen).toBe('upload');
    expect(push).not.toHaveBeenCalled();
    expect(go).toHaveBeenCalledWith(-2);
    push.mockRestore();
  });

  it('뒤로 가기로 설정 칸 기록에 오면 그 칸이 열림', () => {
    show('upload');
    show('settings');
    window.dispatchEvent(new PopStateEvent('popstate', { state: { screen: 'settings', jobId: null, pane: 'ban' } }));
    expect(state().screen).toBe('settings');
    expect(($('#screen [data-p="ban"]') as HTMLElement).hidden).toBe(false);
  });

  it('반을 바꾸면 같은 화면이어도 새 기록, 다른 반의 기록으로 뒤로 가면 학년·반으로', () => {
    setHrView(fakeClass('c1'));
    show('hrSurvey');
    expect(history.state.classId).toBe('c1');
    setHrView(fakeClass('c2', '4'));
    const push = vi.spyOn(history, 'pushState');
    show('hrSurvey');
    expect(push).toHaveBeenCalledTimes(1);
    expect(history.state.classId).toBe('c2');
    push.mockRestore();
    window.dispatchEvent(new PopStateEvent('popstate', { state: { screen: 'hrSurvey', jobId: null, classId: 'c1' } }));
    expect(state().screen).toBe('hrClass');
  });

  it('겹쳐 뜨는 창: 열 때 기록 한 칸, 뒤로 = 창만 닫기', () => {
    show('upload');
    const closed = vi.fn();
    const push = vi.spyOn(history, 'pushState');
    trackModal('t', closed);
    expect(push).toHaveBeenCalledTimes(1);
    push.mockRestore();
    window.dispatchEvent(new PopStateEvent('popstate', { state: { screen: 'upload', jobId: null } }));
    expect(closed).toHaveBeenCalledTimes(1);
    expect(state().screen).toBe('upload');
  });

  it('창 안 단추로 닫으면 남긴 칸을 지움(뒤로 한 칸, 그 popstate는 건너뜀)', () => {
    show('upload');
    const back = vi.mocked(history.back);
    back.mockClear();
    const done = trackModal('t', () => {});
    done();
    expect(back).toHaveBeenCalledTimes(1);
    show('settings');
    // 건너뛸 popstate 하나가 오면 화면은 그대로
    window.dispatchEvent(new PopStateEvent('popstate', { state: { screen: 'upload', jobId: null } }));
    expect(state().screen).toBe('settings');
  });
});

describe('단계 상자 CSS(27-8, 글자 잘림)', () => {
  const css = fs.readFileSync('src/app/styles.studio.css', 'utf8');
  const rules = (sel: RegExp): string[] => [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter((m) => sel.test(m[1]!)).map((m) => m[2]!);

  it('단계 이름은 세로로 자르지 않고 줄 높이가 넉넉함(맑은 고딕 받침 잘림 방지)', () => {
    const label = rules(/\.step-label\b/);
    expect(label.length).toBeGreaterThan(0);
    for (const body of label) {
      expect(body).not.toMatch(/(^|[;\s])overflow\s*:\s*(hidden|clip|auto|scroll)/);
      expect(body).not.toMatch(/overflow-y\s*:\s*(hidden|clip|auto|scroll)/);
      const lh = body.match(/line-height\s*:\s*([\d.]+)\s*;/);
      if (lh) expect(Number(lh[1])).toBeGreaterThanOrEqual(1.45);
    }
  });

  it('칸은 고정 높이·자르기 없음, 「하는 중」 칸도 위로 뜨지 않음, 같은 폭', () => {
    for (const body of rules(/\.step\.step-btn(?![.\w-])/)) {
      expect(body).not.toMatch(/(^|[;\s])height\s*:\s*\d+px/);
      expect(body).not.toMatch(/(^|[;\s])overflow\s*:\s*hidden/);
    }
    for (const body of rules(/\.step\.step-btn\.cur\b/)) expect(body).not.toMatch(/translateY\(-/);
    expect(rules(/^\s*\.app \.stage \.steps\s*$/).join('')).toMatch(/grid-auto-columns:\s*minmax\(0,\s*240px\)/);
  });
});
