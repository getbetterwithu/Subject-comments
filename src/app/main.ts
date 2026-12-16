import './styles.css';
import './screens/start';
import './screens/upload';
import './screens/cup';
import './screens/tone';
import './screens/expr';
import './screens/work';
import './screens/export';
import './screens/settings';
import { mountShell } from './router';
import { loadSaved, saveNow, setMemoryOnly, replaceState, emptyState } from './store';
import { settings } from './settings';
import { demoState } from './demo';
import { installRealAi } from './realAi';

/** 접속처를 제한하는 정책이 걸려 있는지(index.html 맨 앞 스크립트가 넣음) */
function hasConnectPolicy(): boolean {
  return [...document.querySelectorAll('meta[http-equiv="Content-Security-Policy"]')].some((m) =>
    /(^|;)\s*connect-src\s+https:\/\//.test((m as HTMLMetaElement).content),
  );
}

async function boot(): Promise<void> {
  // 접속 제한이 없으면 키가 새는 길을 막지 못하므로 시작하지 않음(개발 서버는 예외)
  if (!import.meta.env.DEV && !hasConnectPolicy()) {
    document.getElementById('app')!.textContent = '접속 제한을 걸지 못해 시작하지 않습니다';
    return;
  }
  const demo = /(^#|[#&])demo\b/.test(location.hash);
  if (demo) {
    setMemoryOnly(true);
    replaceState(demoState());
  } else {
    const had = await loadSaved(settings().maskDefault);
    if (!had) replaceState(emptyState(settings().maskDefault));
  }
  installRealAi();
  mountShell(document.getElementById('app')!);
  window.addEventListener('pagehide', () => void saveNow());
}

void boot();
