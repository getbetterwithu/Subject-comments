/** AI 고르기 공통 부품(첫 화면 · 설정 화면 · 위 막대 AI 표시). */
import { chooseAi, chooseModelMode, getAiStatus, installAi, openAiLogin, type AiId, type AiInfo, type AiStatus, type ModelMode } from '../aiChoice';
import { AI_TEXT } from '../aiText';
import { html, on, type Safe } from '../ui';

let cached: AiStatus | null = null;
let aiErr = '';
let aiNote = '';
let loading = false;
let checking = false;
const listeners = new Set<() => void>();
/** 창 없이 설치하는 동안 상태를 다시 읽는 타이머 */
let watchTimer: ReturnType<typeof setTimeout> | undefined;
const WATCH_MS = 4000;
const WATCH_LIMIT_MS = 20 * 60_000;

/** 설치 안내는 설정 한 곳에만 있음. 어느 화면에서든 이 신호를 보내면 설정 화면(settings.ts openAiInstall)이 받아 엶 */
export const AI_INSTALL_EVENT = 'seteuk:open-ai-install';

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
  aiNote = '';
  loading = false;
  checking = false;
  clearTimeout(watchTimer);
  watchTimer = undefined;
  listeners.clear();
}

const STATE_CHIP: Record<AiInfo['state'], { text: string; cls: string }> = {
  ready: { text: AI_TEXT.ready, cls: 'ok' },
  login: { text: AI_TEXT.login, cls: 'warn' },
  install: { text: AI_TEXT.install, cls: 'bad' },
  checking: { text: AI_TEXT.checking, cls: '' },
};

/** installHere: 설정 화면이면 「설치하기」, 다른 화면이면 설정의 설치 안내로 가는 단추 */
function aiCard(info: AiInfo, chosen: AiId | null, installHere: boolean): Safe {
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
  } else if (info.state === 'install' && info.installing) {
    action = html`<button type="button" class="btn" disabled>설치하는 중</button>`;
  } else if (info.state === 'install') {
    action = html`<div class="ai-card-acts">
      ${installHere
        ? html`<button type="button" class="btn primary" data-ai-install="${info.id}" ${loading ? 'disabled' : ''}>설치하기</button>`
        : html`<button type="button" class="btn sm" data-ai-guide>${AI_TEXT.installGuide}</button>`}
      <button type="button" class="btn sm" data-ai-refresh ${loading ? 'disabled' : ''}>${AI_TEXT.recheck}</button>
    </div>`;
  } else {
    action = html`<button type="button" class="btn" disabled>확인 중</button>`;
  }
  const hintText = info.state === 'ready'
    ? info.hint.replace(/^바로 쓸 수 있습니다\.\s*/, '').trim()
    : info.state === 'install' && !installHere && !info.installing ? '이 컴퓨터에 아직 없습니다. 설정에서 설치할 수 있습니다.' : info.hint;
  return html`<article class="ai-card ${isChosen ? 'chosen' : ''}" data-ai-id="${info.id}">
    <div class="ai-card-head">
      <h3>${info.label}</h3>
      <span class="chip ${badge.cls}">${badge.text}</span>
    </div>
    ${hintText ? html`<p class="ai-hint">${hintText}</p>` : ''}
    <div class="ai-card-foot">${action}</div>
  </article>`;
}

let modelGroupSeq = 0;

export function renderAiCards(status: AiStatus, compact = false, showGlobalRefresh = false, installHere = false): Safe {
  const mode: ModelMode = status.modelMode === 'careful' ? 'careful' : 'fast';
  const group = `aiModelMode-${++modelGroupSeq}`;
  return html`<div class="ai-picker ${compact ? 'compact' : ''}">
    <div class="ai-grid">${status.list.map((x) => aiCard(x, status.chosen, installHere))}</div>
    <fieldset class="ai-model-mode" ${loading ? 'disabled' : ''}>
      <legend class="sr-only">모델 방식</legend>
      <label class="ai-mode-opt"><input type="radio" name="${group}" value="fast" data-ai-mode="fast" ${mode === 'fast' ? 'checked' : ''}><span><strong>빠르게(기본)</strong> — 가벼운 모델로 빨리 씁니다.</span></label>
      <label class="ai-mode-opt"><input type="radio" name="${group}" value="careful" data-ai-mode="careful" ${mode === 'careful' ? 'checked' : ''}><span><strong>꼼꼼하게</strong> — 상위 모델로 더 공들여 씁니다. 사용량이 더 빨리 줄어듭니다.</span></label>
    </fieldset>
    <p class="ai-hint">Claude는 유료 요금제(Pro 이상)에 가입한 계정이어야 쓸 수 있습니다.</p>
    ${showGlobalRefresh ? html`<div class="ai-required-foot"><button type="button" class="btn sm" data-ai-refresh ${loading ? 'disabled' : ''}>${AI_TEXT.recheck}</button></div>` : ''}
    ${aiNote ? html`<p class="ai-hint ai-note" role="status">${aiNote}</p>` : ''}
    ${aiErr ? html`<p class="err ai-err" role="alert">${aiErr}</p>` : ''}
  </div>`;
}

/** 설치가 도는 동안 몇 초마다 상태를 다시 읽어, 끝나면 카드가 저절로 바뀜 */
function watchInstall(until = Date.now() + WATCH_LIMIT_MS): void {
  clearTimeout(watchTimer);
  if (!cached?.list.some((x) => x.installing) || Date.now() > until) return;
  watchTimer = setTimeout(async () => {
    try {
      cached = await getAiStatus();
      if (!cached.list.some((x) => x.installing)) aiNote = '';
      notify();
    } catch {
      /* 다음에 다시 봄 */
    }
    watchInstall(until);
  }, WATCH_MS);
}

export function bindAiPicker(root: HTMLElement, onChanged: () => void): void {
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

  on(root, 'click', '[data-ai-guide]', () => {
    document.dispatchEvent(new CustomEvent(AI_INSTALL_EVENT));
  });

  on(root, 'click', '[data-ai-install]', async (b) => {
    const id = b.dataset.aiInstall as AiId | undefined;
    if (!id || loading) return;
    loading = true;
    aiErr = '';
    aiNote = '';
    onChanged();
    try {
      await installAi(id);
      aiNote = '설치를 시작했습니다. 끝나면 이 칸이 저절로 바뀝니다. 로그인 창이 뜨면 로그인하고 「허용」을 눌러 주세요.';
      cached = await getAiStatus();
      notify();
      watchInstall();
    } catch (e) {
      aiErr = e instanceof Error ? e.message : '설치를 시작하지 못했습니다.';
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

  on(root, 'change', '[data-ai-mode]', async (el) => {
    const mode = el.dataset.aiMode as ModelMode | undefined;
    if ((mode !== 'fast' && mode !== 'careful') || loading) return;
    loading = true;
    aiErr = '';
    onChanged();
    try {
      cached = await chooseModelMode(mode);
      notify();
    } catch (e) {
      aiErr = e instanceof Error ? e.message : '모델 방식을 바꾸지 못했습니다.';
    } finally {
      loading = false;
      onChanged();
    }
  });
}
