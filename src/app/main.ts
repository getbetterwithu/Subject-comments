import './styles.css';
import './styles.claude.css';
import './styles.codex.css';
import './styles.studio.css';
import './screens/start';
// 새 화면(과목 고르기 · 단원 고르기 · 문항 고치기 · 설문 만들기 · 문장 고르기 · 말투 확인) 연결 자리:
import './screens/subject';
import './screens/units';
import './screens/questions';
import './screens/formMake';
import './screens/upload';
import './screens/cup';
import './screens/pairs';
import './screens/toneCheck';
import './screens/work';
import './screens/export';
import './screens/settings';
// 대문(AI 확인 → 두 작성기 고르기)
import './screens/home';
// 행동특성 및 종합의견 작성기 화면(1단계: 학년·반 · 문항 고치기 · 설문 만들기 · 응답 올리기 / 2단계: 생활역량 순서 · 표현 정하기 · 항목·메모 · 초안·내보내기)
import '../homeroom/screens/klass';
import '../homeroom/screens/questions';
import '../homeroom/screens/survey';
import '../homeroom/screens/upload';
import { registerHrRank } from '../homeroom/screens/rank';
import { registerHrTone } from '../homeroom/screens/tone';
import { registerHrItems } from '../homeroom/screens/items';
import { registerHrDrafts } from '../homeroom/screens/drafts';

import { mountShell } from './router';
import { mountBootSplash } from './screens/bootSplash';
import { loadSaved, saveNow, setMemoryOnly, replaceState, setInitial, isDirty, emptyState, setScreenQuiet } from './store';
import { settings } from './settings';
import { demoState } from './demo';
import { installRealAi } from './realAi';
import { handleOAuthRedirect } from '../drive';
import { isLocalApp } from './aiChoice';
import { listenForQuit, CLOSE_NOTICE } from './quitSave';

// 종합의견 2단계 네 화면
registerHrRank();
registerHrTone();
registerHrItems();
registerHrDrafts();

/** 접속처를 제한하는 정책이 걸려 있는지(index.html 맨 앞 스크립트가 넣음) */
function hasConnectPolicy(): boolean {
  return [...document.querySelectorAll('meta[http-equiv="Content-Security-Policy"]')].some((m) =>
    /(^|;)\s*connect-src\s+https:\/\//.test((m as HTMLMetaElement).content),
  );
}

async function startApp(): Promise<void> {
  const host = document.getElementById('app')!;
  // 접속 제한이 없으면 키가 새는 길을 막지 못하므로 시작하지 않음(개발 서버는 예외)
  if (!import.meta.env.DEV && !hasConnectPolicy()) {
    host.textContent = '접속 제한을 걸지 못해 시작하지 않습니다';
    return;
  }
  mountBootSplash(host);
  const demo = /(^#|[#&])demo\b/.test(location.hash);
  if (demo) {
    setMemoryOnly(true);
    replaceState(demoState());
  } else {
    const got = await loadSaved(settings().maskDefault);
    // 읽지 못했으면 자동 저장이 멈춘 채 빈 화면으로 시작(시작 화면이 이유를 보임)
    if (got !== 'loaded') setInitial(emptyState(settings().maskDefault));
  }
  installRealAi();
  // 켤 때마다 대문(AI 확인 → 작성기 고르기)부터. 체험 주소(#demo)는 바로 체험으로
  if (!demo) setScreenQuiet('home');
  mountShell(host);
  // 고친 것이 있을 때만 저장(다른 창의 더 새 작업을 덮지 않게)
  window.addEventListener('pagehide', () => {
    if (isDirty()) void saveNow();
  });
  // 알림 영역 「끄기」 전에 서버가 저장을 시키면 저장함(이 컴퓨터에 설치한 화면에서만)
  if (!demo && isLocalApp()) {
    const notice = document.createElement('p');
    notice.textContent = CLOSE_NOTICE + ' 알림 영역 아이콘에서도 끌 수 있습니다.';
    notice.setAttribute('role', 'note');
    host.append(notice);
    void listenForQuit({ fetch: (u, i) => fetch(u, i), isDirty, saveNow, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) });
  }
}

async function boot(): Promise<void> {
  // 토큰이 돌아오면 window.name이 비어도 항상 채널로 넘김.
  // ack를 받은 창만 닫고, ack가 없고 팝업 이름이 없는 창(앱 본 창)이면 startApp()으로 계속 그림.
  if (handleOAuthRedirect(undefined, () => void startApp())) return;
  await startApp();
}

void boot();
