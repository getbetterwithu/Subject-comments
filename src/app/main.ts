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

async function boot(): Promise<void> {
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
