/** 연습 반 「체험 처음부터」: 응답을 기다리는 동안 다른 화면으로 옮기면 끌어오지 않음(작업군47 화면 확인). 지어낸 자료만 씀 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../src/app/screens/start';
import '../../src/app/screens/home';
import { mountShell, show } from '../../src/app/router';
import { practiceRestartLanding } from '../../src/app/practiceRestart';
import { clearAll, emptyState, replaceState, setScreenQuiet, state } from '../../src/app/store';
import { hrApi, type ClassView } from '../../src/homeroom/api';
import { hr } from '../../src/homeroom/screens/hrState';
import { PRACTICE_CLASS_NO, setHrView } from '../../src/homeroom/session';

// 반을 바꾸는 함수만 갈아 끼워, 응답이 왔을 때 연습 반을 다시 열었는지(끌어왔는지) 셈
vi.mock('../../src/homeroom/session', async (orig) => ({ ...(await orig<typeof import('../../src/homeroom/session')>()), setHrView: vi.fn() }));

describe('practiceRestartLanding', () => {
  const at = { screen: 'hrItems', classId: 'p1' };
  it('누른 때와 같은 화면·같은 반이면 옮겨 감', () => {
    expect(practiceRestartLanding(at, { screen: 'hrItems', classId: 'p1' }, true)).toBe('go');
  });
  it('첫 화면으로 옮겼으면 반이 그대로여도 끌어오지 않음', () => {
    expect(practiceRestartLanding(at, { screen: 'home', classId: 'p1' }, false)).toBe('stay');
  });
  it('같은 반의 다른 단계로 옮겼으면 화면은 두고 자료만 새로 받음', () => {
    expect(practiceRestartLanding(at, { screen: 'hrDrafts', classId: 'p1' }, true)).toBe('refresh');
  });
  it('다른 반으로 옮겼으면 아무것도 하지 않음', () => {
    expect(practiceRestartLanding(at, { screen: 'hrItems', classId: 'c2' }, true)).toBe('stay');
    expect(practiceRestartLanding(at, { screen: 'home', classId: null }, false)).toBe('stay');
  });
});

describe('체험 처음부터 → 곧바로 첫 화면', () => {
  beforeEach(async () => {
    await clearAll();
    replaceState(emptyState());
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.getElementById('app')!);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.mocked(setHrView).mockClear();
    hr.cv = null;
    hr.classId = null;
  });

  const practice = { id: 'p1', settings: { classNo: PRACTICE_CLASS_NO } } as unknown as ClassView;
  /** 연습 반 화면에서 「체험 처음부터」를 두 번 누름. 응답은 answer를 부를 때 옴 */
  const pressTwice = () => {
    hr.cv = practice;
    hr.classId = 'p1';
    setScreenQuiet('hrItems');
    const box: { answer?: (v: ClassView) => void } = {};
    const upload = vi.spyOn(hrApi, 'uploadResponses').mockImplementation(() => new Promise((r) => (box.answer = r as (v: ClassView) => void)) as ReturnType<typeof hrApi.uploadResponses>);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.act = 'demo-restart';
    btn.textContent = '체험 처음부터';
    document.getElementById('app')!.append(btn);
    btn.click();
    btn.click();
    return { btn, upload, answer: (v: ClassView) => box.answer!(v) };
  };
  const flush = async () => {
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
  };

  it('같은 화면에서 기다리면 새 연습 반을 엶', async () => {
    const { answer } = pressTwice();
    answer({ ...practice } as ClassView);
    await flush();
    expect(setHrView).toHaveBeenCalledTimes(1);
  });

  it('응답이 오기 전에 첫 화면으로 가면 연습 반으로 끌려오지 않음', async () => {
    const { btn, upload, answer } = pressTwice();
    expect(upload).toHaveBeenCalledTimes(1);
    // 기다리는 동안 다시 눌러도 또 보내지 않음
    btn.click();
    btn.click();
    expect(upload).toHaveBeenCalledTimes(1);
    show('home');
    expect(state().screen).toBe('home');
    vi.mocked(setHrView).mockClear();
    answer({ ...practice } as ClassView);
    await flush();
    expect(state().screen).toBe('home');
    expect(setHrView).not.toHaveBeenCalled();
  });
});
