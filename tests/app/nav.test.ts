/** 설정 닫기, 브라우저 뒤로·앞으로 가기 */
import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import '../../src/app/screens/start';
import '../../src/app/screens/upload';
import '../../src/app/screens/settings';
import { mountShell, show } from '../../src/app/router';
import { state, replaceState, emptyState, clearAll } from '../../src/app/store';
import { setMock } from '../../src/app/ai';

async function setup() {
  setMock(true);
  await clearAll();
  replaceState(emptyState());
  document.body.innerHTML = '<div id="app"></div>';
  mountShell(document.getElementById('app')!);
}
const setBtn = () => document.querySelector('#setBtn') as HTMLButtonElement;

describe('화면 이동', () => {
  it('설정에서는 같은 자리 단추가 「닫기」, 누르면 앞 화면으로', async () => {
    await setup();
    show('upload');
    setBtn().click();
    expect(state().screen).toBe('settings');
    expect(setBtn().textContent).toBe('닫기');
    // 닫기는 history.go(-1)로 뒤로 감. jsdom은 이 popstate를 타이머 뒤에 보내므로, 받을 때까지 기다려야
    // 다음 시험에 건너뛸 popstate 하나가 남지 않음(남으면 다음 시험의 뒤로 가기가 그것으로 먹힘. 느린 CI에서 실패)
    const back = new Promise<void>((ok) => window.addEventListener('popstate', () => ok(), { once: true }));
    setBtn().click();
    expect(state().screen).toBe('upload');
    expect(setBtn().textContent).toBe('설정');
    await back;
    // 앱이 스스로 뒤로 간 것이라 화면은 그대로
    expect(state().screen).toBe('upload');
  });

  it('브라우저 뒤로 가기로 앞 화면에 돌아감', async () => {
    await setup();
    show('upload');
    show('settings');
    expect(history.state?.screen).toBe('settings');
    window.dispatchEvent(new PopStateEvent('popstate', { state: { screen: 'upload' } }));
    expect(state().screen).toBe('upload');
    // 뒤로 가기로 옮긴 것은 기록을 새로 쌓지 않음
    expect(history.state?.screen).toBe('settings');
  });
});
