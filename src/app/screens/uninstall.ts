/**
 * 설정 「이 브라우저 정리」 아래의 「학생부 작업실 지우기」(설치한 윈도우 앱에서만 보임).
 * 1안 · 차분한 설정형: 설정 카드 → 확인 창 → 지우는 중 → 지우기를 시작했습니다(서버가 꺼지지 않으면 지우지 못했습니다).
 * 서버(skills/seteuk-studio/scripts/uninstall.ts)가 지울 수 있다고 답할 때만 카드를 그린다.
 */
import { APP_NAME } from '../appName';
import { isLocalApp } from '../aiChoice';
import { trackModal } from '../navHistory';
import { html, on, type Safe } from '../ui';
import { bindArchive, fileSave } from './archive';
import { SCREEN_POLL_MS, SCREEN_WAIT_MS } from '../uninstallWait';

/** null: 아직 모름 */
let available: boolean | null = null;
let asking = false;

/** 서버에 지울 수 있는지 한 번 묻는다. 답이 오면 done()으로 다시 그리게 함 */
export function checkUninstall(done: () => void): void {
  if (available !== null || asking || !isLocalApp()) return;
  asking = true;
  void fetch('/api/uninstall', { cache: 'no-store' })
    .then(async (r) => (r.ok ? ((await r.json()) as { available?: unknown }).available === true : false))
    .catch(() => false)
    .then((v) => {
      available = v;
      asking = false;
      if (v) done();
    });
}

/** 설정 카드(장면 1). 지울 수 없는 곳(개발·웹·맥)에서는 빈칸 */
export function uninstallCard(): Safe | '' {
  if (!available) return '';
  return html`<div class="line col uninstall-entry"><h4 class="set-h4">${APP_NAME} 지우기</h4>
    <p class="set-note">이 컴퓨터에 설치한 ${APP_NAME} 프로그램, 설정, 기록과 바탕화면 아이콘을 지웁니다. 지우기 전에 다음 화면에서 작업 파일을 먼저 저장할 수 있습니다.</p>
    <div class="sc-actions"><button type="button" class="btn danger" data-act="open-uninstall">지우기</button></div></div>`;
}

const REMOVED = [
  `${APP_NAME} 프로그램과 설정, 실행 기록`,
  '함께 설치한 실행 도구(작업실 폴더 안에 설치한 경우만)',
  `바탕화면 「${APP_NAME}」 아이콘`,
];
const KEPT = [
  '내보낸 엑셀·HTML 파일과 저장한 작업 파일: 내려받을 때 저장된 「다운로드」 폴더(또는 직접 고른 폴더)에 그대로 있습니다.',
  '종합의견 반 자료: 이 컴퓨터에 그대로 남아, 다시 설치하면 이어서 볼 수 있습니다.',
  '이 브라우저에 저장된 작업: 그대로 남습니다.',
  'ChatGPT(Codex), Claude, Antigravity 같은 AI 프로그램: 지우지 않습니다.',
];

const list = (items: string[]): Safe => html`<ul class="set-steps">${items.map((t) => html`<li>${t}</li>`)}</ul>`;

/** 장면 2~4를 한 창에서 바꿔 그림 */
export function openUninstallModal(): void {
  const prev = document.activeElement as HTMLElement | null;
  document.querySelector('#uninstallModal')?.remove();
  let busy = false;
  const wrap = document.createElement('div');
  wrap.className = 'qr-modal-backdrop';
  wrap.id = 'uninstallModal';
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-modal', 'true');
  wrap.setAttribute('aria-labelledby', 'uninstallTitle');
  const box = document.createElement('div');
  box.className = 'qr-modal quit-modal uninstall-modal';
  wrap.appendChild(box);

  const confirmView = (err = ''): void => {
    box.innerHTML = html`<h2 class="qr-modal-title" id="uninstallTitle">${APP_NAME}을 지울까요?</h2>
      <p class="quit-modal-desc">지우기를 시작하면 실행 중인 ${APP_NAME}이 종료되고 아래 항목이 컴퓨터에서 지워집니다.</p>
      <div class="line col"><strong>지우기 전에 작업을 파일로 보관해 두세요</strong>
        <p class="set-note">내보낸 엑셀과 저장한 작업 파일은 컴퓨터에 그대로 남습니다. 아직 보관하지 않은 작업이 있다면 지금 저장할 수 있습니다.</p>
        <div class="sc-actions">${fileSave()}</div><p class="sc-message" role="status"></p></div>
      <div class="line col"><h4 class="set-h4">컴퓨터에서 지우는 것</h4>${list(REMOVED)}</div>
      <div class="line col"><h4 class="set-h4">그대로 남는 것</h4>${list(KEPT)}</div>
      <p class="quit-modal-err ${err ? '' : 'hide'}" role="alert">${err}</p>
      <div class="quit-modal-btns">
        <button type="button" class="btn" data-act="un-cancel">취소</button>
        <button type="button" class="btn danger" data-act="un-run">${APP_NAME} 지우기</button>
      </div>`.s;
  };
  const runningView = (): void => {
    box.innerHTML = html`<h2 class="qr-modal-title" id="uninstallTitle">${APP_NAME}을 지우고 있습니다</h2>
      <p class="quit-modal-desc" role="status">설치된 프로그램 파일과 바로가기를 차례대로 정리하고 있습니다. 지우는 동안 창을 닫지 마세요. 보통 몇 초 안에 끝납니다.</p>`.s;
  };
  /** 서버가 꺼진 뒤: 지우기는 따로 도는 정리 작업이 마치므로 끝났다고 단정하지 않음 */
  const startedView = (): void => {
    box.innerHTML = html`<h2 class="qr-modal-title" id="uninstallTitle">지우기를 시작했습니다</h2>
      <p class="quit-modal-desc" role="status">${APP_NAME}을 종료했습니다. 몇 초 뒤 바탕화면의 「${APP_NAME}」 바로가기가 사라지면 끝난 것입니다. 지우는 파일은 휴지통으로 옮겨지므로 필요하면 휴지통에서 되살릴 수 있습니다.</p>
      <div class="line col"><h4 class="set-h4">지우는 것</h4>${list(REMOVED)}</div>
      <div class="line col"><h4 class="set-h4">남은 것과 있는 곳</h4>${list(KEPT)}</div>
      <p class="set-note">다시 쓰고 싶을 때는 안내받은 설치 파일을 두 번 누르면 언제든 다시 설치할 수 있습니다. 이 창은 이제 닫으셔도 됩니다.</p>
      <div class="quit-modal-btns"><button type="button" class="btn" data-act="un-cancel">닫기</button></div>`.s;
  };

  const hide = (): void => {
    document.removeEventListener('keydown', onKey);
    wrap.remove();
    prev?.focus?.();
  };
  const untrack = trackModal('uninstall', hide);
  const close = (): void => {
    if (busy) return;
    hide();
    untrack();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };
  /** 서버가 꺼질 때까지(최대 SCREEN_WAIT_MS, 스크립트보다 김) 기다림. 꺼졌으면 true */
  const waitGone = async (): Promise<boolean> => {
    for (let waited = 0; waited < SCREEN_WAIT_MS; waited += SCREEN_POLL_MS) {
      await new Promise((r) => setTimeout(r, SCREEN_POLL_MS));
      try {
        await fetch('/api/version', { cache: 'no-store' });
      } catch {
        return true;
      }
    }
    return false;
  };
  const failView = (): void => {
    box.innerHTML = html`<h2 class="qr-modal-title" id="uninstallTitle">지우지 못했습니다</h2>
      <p class="quit-modal-desc" role="alert">${APP_NAME}이 아직 켜져 있어 아무것도 지우지 않았습니다. ${APP_NAME}을 닫고 다시 해 주세요.</p>
      <div class="quit-modal-btns"><button type="button" class="btn" data-act="un-cancel">닫기</button></div>`.s;
  };
  const run = async (): Promise<void> => {
    busy = true;
    runningView();
    let res: Response | null = null;
    try {
      res = await fetch('/api/uninstall', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-seteuk-control': '1' },
        body: JSON.stringify({ confirm: 'uninstall' }),
      });
    } catch {
      res = null;
    }
    if (!res?.ok) {
      busy = false;
      const busyAi = res?.status === 409 && ((await res.json().catch(() => ({}))) as { busy?: unknown }).busy === true;
      confirmView(busyAi
        ? '진행 중인 AI 요청이 있어 지금은 지울 수 없습니다. 작업이 끝난 뒤 다시 눌러 주세요.'
        : `${APP_NAME}을 지우지 못했습니다. 아무것도 지우지 않았습니다. 다시 눌러 주세요.`);
      return;
    }
    const gone = await waitGone();
    busy = false;
    if (gone) startedView();
    else failView();
  };

  confirmView();
  // 「작업 파일 저장」(한 번만 묶음: 창 안 글을 바꿔 그려도 이어짐)
  bindArchive(box);
  document.addEventListener('keydown', onKey);
  on(box, 'click', '[data-act="un-cancel"]', close);
  on(box, 'click', '[data-act="un-run"]', () => {
    if (!busy) void run();
  });
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) close();
  });
  document.body.appendChild(wrap);
  box.querySelector<HTMLElement>('[data-act="un-cancel"]')?.focus();
}
