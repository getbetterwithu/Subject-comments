/** 280 체험 화면의 학교급·분량 버튼(1안): 설문 올리기 화면과 같은 설정을 쓰고, 고른 분량이 체험 초안 생성에 실제로 들어감. 지어낸 자료만 씀. */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../src/app/screens/start';
import '../../src/app/screens/subject';
import '../../src/app/screens/upload';
import '../../src/app/screens/cup';
import '../../src/app/screens/pairs';
import '../../src/app/screens/toneCheck';
import '../../src/app/screens/work';
import '../../src/app/screens/export';
import { mountShell, show } from '../../src/app/router';
import { clearAll, emptyState, replaceState, state, update, work } from '../../src/app/store';
import { restoreJob, startDemo } from '../../src/app/jobs';
import { setMock } from '../../src/app/ai';
import { mockAi, setMockDelay } from '../../src/app/mockAi';
import { runDraft } from '../../src/app/workLogic';

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const settle = async () => {
  await new Promise((r) => setTimeout(r, 0));
  await restoreJob('없는 작업').catch(() => undefined);
  await new Promise((r) => setTimeout(r, 0));
};
const val = () => $('#demoSize #demoSizeVal')?.textContent;
const pressed = (sel: string) => $(sel)?.getAttribute('aria-pressed');

beforeEach(async () => {
  await clearAll();
  replaceState(emptyState());
  setMock(true);
  setMockDelay(0);
  document.body.innerHTML = '<div id="app"></div>';
  mountShell(document.getElementById('app')!);
});
afterEach(() => vi.restoreAllMocks());

async function openDemoWork(): Promise<number> {
  await startDemo('과학');
  await settle();
  const row = work().survey!.detected.students[0]!.row;
  update((w) => void (w.selected = row));
  show('work');
  expect(state().screen).toBe('work');
  return row;
}

describe('체험 화면 학교급·분량 버튼', () => {
  it('체험 안내 띠 아래에 학교급 두 개·합산 스위치·분량 표시가 있고, 중학교·한 학기 675~825가 기본', async () => {
    await openDemoWork();
    expect($('#demoBanner')?.classList.contains('has-size')).toBe(true);
    // 기존 안내와 「내 작업으로 돌아가기」는 그대로
    expect($('#demoBanner .demo-top .demo-bar-text')?.textContent).toContain('까지만');
    expect($('#demoBanner .demo-top [data-act="demo-exit"]')).not.toBeNull();
    expect(work().survey!.level).toBe('middle');
    expect(pressed('[data-act="demo-level"][data-level="middle"]')).toBe('true');
    expect(pressed('[data-act="demo-level"][data-level="high"]')).toBe('false');
    expect(pressed('[data-act="demo-common"]')).toBe('false');
    expect($('[data-act="demo-common"]')?.textContent).toContain('1·2학기 합산(통년·공통과목)');
    expect(val()).toBe('한 학기 675~825바이트');
    expect($('#demoSize .lv-note')?.textContent).toBe('바꾸면 다음에 만드는 초안부터 이 분량으로 씁니다.');
  });

  it('학교급 × 합산 4가지를 눌러 고르면 설문 설정이 바뀌고, 고른 분량이 체험 초안 생성(AI 요청)에 그대로 들어감', async () => {
    const row = await openDemoWork();
    const spy = vi.spyOn(mockAi, 'draft');
    const cases: [level: 'middle' | 'high', common: boolean, shown: string, target: number, limit: number][] = [
      ['middle', false, '한 학기 675~825바이트', 750, 825],
      ['high', false, '한 학기 675~825바이트', 750, 825],
      ['high', true, '1,350~1,650바이트', 1500, 1650],
      ['middle', true, '1,350~1,650바이트', 1500, 1650],
    ];
    for (const [level, common, shown, target, limit] of cases) {
      const tag = `${level}·${common ? '합산' : '한 학기'}`;
      $(`[data-act="demo-level"][data-level="${level}"]`)!.click();
      if (work().survey!.common !== common) $('[data-act="demo-common"]')!.click();
      expect(work().survey!.level, tag).toBe(level);
      expect(work().survey!.common, tag).toBe(common);
      expect(pressed(`[data-act="demo-level"][data-level="${level}"]`), tag).toBe('true');
      expect(pressed('[data-act="demo-common"]'), tag).toBe(common ? 'true' : 'false');
      expect(val(), tag).toBe(shown);
      spy.mockClear();
      await runDraft('subj', work(), row);
      expect(spy, tag).toHaveBeenCalled();
      const args = spy.mock.calls[0]![0];
      expect(args.targetBytes, tag).toBe(target);
      expect(args.limitBytes, tag).toBe(limit);
      // 초안 칸의 바이트 한도 표시도 같은 분량
      show('work');
      expect($('#drb')?.textContent, tag).toContain(`/ ${limit.toLocaleString('ko-KR')} 바이트`);
    }
  });

  it('화면의 「초안 만들기」 단추로 만들 때도 고른 분량이 들어감', async () => {
    await openDemoWork();
    const spy = vi.spyOn(mockAi, 'draft');
    $('[data-act="demo-common"]')!.click();
    expect(val()).toBe('1,350~1,650바이트');
    $('[data-act="draft"]')!.click();
    await vi.waitFor(() => expect(spy).toHaveBeenCalled());
    expect(spy.mock.calls[0]![0].targetBytes).toBe(1500);
    expect(spy.mock.calls[0]![0].limitBytes).toBe(1650);
  });

});
