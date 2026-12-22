/** AI 고르기 공통 부품(첫 화면 · 설정 화면 · 위 막대 AI 표시). */
import { chooseAi, getAiStatus, openAiLogin, type AiId, type AiInfo, type AiStatus } from '../aiChoice';
import { AI_TEXT } from '../aiText';
import { openSettings } from '../router';
import { html, on, type Safe } from '../ui';

let cached: AiStatus | null = null;
let aiErr = '';
let loading = false;
let checking = false;
const listeners = new Set<() => void>();

export function onAiPickerChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function notify(): void {
  [...listeners].forEach((fn) => fn());
}

export function currentAiStatus(): AiStatus | null {
  if (!cached) return null;
  if (typeof location !== 'undefined' && location.hostname !== '127.0.0.1' && cached.local) return { local: false, chosen: null, list: [] };
  return cached;
}

export async function refreshAiStatus(force = false): Promise<AiStatus> {
  checking = true;
  notify();
  try {
    const next = await getAiStatus(force);
    cached = next;
    aiErr = '';
    return next;
  } catch (e) {
    aiErr = e instanceof Error ? e.message : 'AI 상태를 확인하지 못했습니다.';
    return cached ?? { local: false, chosen: null, list: [] };
  } finally {
    checking = false;
    notify();
  }
}

export const isAiChecking = (): boolean => checking;
export const hasReadyAi = (status: AiStatus | null): boolean => !!status?.list.some((x) => x.state === 'ready');

export function activeAiLabel(): string | null {
  const st = currentAiStatus();
  if (!st?.local || !st.chosen) return null;
  return st.list.find((x) => x.id === st.chosen)?.label ?? null;
}

export function resetAiPickerForTest(): void {
  cached = null;
  aiErr = '';
  loading = false;
  checking = false;
  listeners.clear();
}

/**
 * 「설치 안내 보기」: 바깥 주소로 바로 가지 않고 설정 화면의 설치 안내 한 곳으로 감.
 * 설정 화면이 설치 안내 부분을 여는 함수를 내보내면 setAiInstallOpener로 바꿔 끼움(없으면 설정의 AI 칸)
 */
let openInstall: (id: AiId) => void = () => openSettings('ai');
export function setAiInstallOpener(fn: (id: AiId) => void): void {
  openInstall = fn;
}
export const openAiInstallGuide = (id: AiId): void => openInstall(id);

const STATE_CHIP: Record<AiInfo['state'], { text: string; cls: string }> = {
  ready: { text: AI_TEXT.ready, cls: 'ok' },
  login: { text: AI_TEXT.login, cls: 'warn' },
  install: { text: AI_TEXT.install, cls: 'bad' },
  checking: { text: AI_TEXT.checking, cls: '' },
};

function aiCard(info: AiInfo, chosen: AiId | null): Safe {
  const badge = STATE_CHIP[info.state];
  const isChosen = chosen === info.id;
  let action: Safe;
  if (info.state === 'ready') {
    action = html`<button type="button" class="btn ${isChosen ? '' : 'primary'}" data-ai-choose="${info.id}" ${loading ? 'disabled' : ''}>${isChosen ? '선택됨' : '이 AI로 쓰기'}</button>`;
  } else if (info.state === 'login') {
    action = html`<div class="ai-card-acts">
      <button type="button" class="btn primary" data-ai-login="${info.id}" ${loading ? 'disabled' : ''}>${AI_TEXT.loginBtn}</button>
      <button type="button" class="btn sm" data-ai-refresh ${loading ? 'disabled' : ''}>${AI_TEXT.recheck}</button>
    </div>`;
  } else if (info.state === 'install') {
    action = html`<div class="ai-card-acts">
      <button type="button" class="btn sm" data-ai-install="${info.id}">${AI_TEXT.installGuide}</button>
      <button type="button" class="btn sm" data-ai-refresh ${loading ? 'disabled' : ''}>${AI_TEXT.recheck}</button>
    </div>`;
  } else {
    action = html`<button type="button" class="btn" disabled>확인 중</button>`;
  }
  const hintText = info.state === 'ready'
    ? info.hint.replace(/^바로 쓸 수 있습니다\.\s*/, '').trim()
    : info.hint;
  return html`<article class="ai-card ${isChosen ? 'chosen' : ''}" data-ai-id="${info.id}">
    <div class="ai-card-head">
      <h3>${info.label}</h3>
      <span class="chip ${badge.cls}">${badge.text}</span>
    </div>
    ${hintText ? html`<p class="ai-hint">${hintText}</p>` : ''}
    <div class="ai-card-foot">${action}</div>
  </article>`;
}

export function renderAiCards(status: AiStatus, compact = false, showGlobalRefresh = false): Safe {
  return html`<div class="ai-picker ${compact ? 'compact' : ''}">
    <div class="ai-grid">${status.list.map((x) => aiCard(x, status.chosen))}</div>
    <p class="ai-hint">클로드는 무료 계정으로는 쓸 수 없습니다. 유료 계정으로 로그인해 주세요.</p>
    ${showGlobalRefresh ? html`<div class="ai-required-foot"><button type="button" class="btn sm" data-ai-refresh ${loading ? 'disabled' : ''}>${AI_TEXT.recheck}</button></div>` : ''}
    ${aiErr ? html`<p class="err ai-err" role="alert">${aiErr}</p>` : ''}
  </div>`;
}

export function bindAiPicker(root: HTMLElement, onChanged: () => void): void {
  on(root, 'click', '[data-ai-install]', (b) => {
    const id = b.dataset.aiInstall as AiId | undefined;
    if (!id) return;
    // 「AI를 골라 주세요」 창 안에서 눌렀으면 창을 닫고 설정으로 감
    root.closest('#aiGate')?.querySelector<HTMLElement>('[data-gate-close]')?.click();
    openAiInstallGuide(id);
  });
  on(root, 'click', '[data-ai-choose]', async (b) => {
    const id = b.dataset.aiChoose as AiId | undefined;
    if (!id || loading) return;
    loading = true;
    aiErr = '';
    onChanged();
    try {
      cached = await chooseAi(id);
      notify();
    } catch (e) {
      aiErr = e instanceof Error ? e.message : 'AI를 고르지 못했습니다.';
    } finally {
      loading = false;
      onChanged();
    }
  });

  on(root, 'click', '[data-ai-login]', async (b) => {
    const id = b.dataset.aiLogin as AiId | undefined;
    if (!id || loading) return;
    loading = true;
    aiErr = '';
    onChanged();
    try {
      await openAiLogin(id);
      cached = await getAiStatus(true);
      notify();
    } catch (e) {
      aiErr = e instanceof Error ? e.message : '로그인 창을 열지 못했습니다.';
    } finally {
      loading = false;
      onChanged();
    }
  });

  on(root, 'click', '[data-ai-refresh]', async () => {
    if (loading) return;
    loading = true;
    aiErr = '';
    onChanged();
    try {
      cached = await getAiStatus(true);
      notify();
    } catch (e) {
      aiErr = e instanceof Error ? e.message : '상태를 다시 확인하지 못했습니다.';
    } finally {
      loading = false;
      onChanged();
    }
  });
}
