/**
 * 구글 로그인(OAuth 2.0 토큰 흐름, 외부 스크립트 없음).
 * 1. 팝업으로 구글 로그인 주소를 엶(response_type=token, drive.file 권한, 무작위 state)
 * 2. 구글이 등록된 주소(이 앱)로 돌려보내며 주소 뒤 #access_token=…&state=…를 붙임
 * 3. 팝업 안에서 앱이 시작되자마자 handleOAuthRedirect()가 그 값을 같은 출처 BroadcastChannel로
 *    원래 창에 넘기고 팝업을 닫음(구글 로그인 페이지의 창 격리 때문에 window.opener는 끊길 수 있어 쓰지 않음)
 * 4. 원래 창이 state를 맞춰 보고 토큰을 메모리에만 둠(저장소·파일에 쓰지 않음)
 */
import { driveConfig, DRIVE_SCOPE, GOOGLE_AUTH_URL, redirectUriOf, type DriveConfig } from './config';
import { DriveError } from './errors';
import { APP_NAME } from '../app/appName';

export const OAUTH_CHANNEL = 'seteuk.drive.oauth';
/** 구글 로그인 작은 창 이름(창 격리로 window.opener가 끊겨도 window.name으로 팝업 여부를 구분함) */
export const OAUTH_POPUP_NAME = 'seteuk-drive-login';
/** 로그인 창을 기다리는 시간(15분) */
export const OAUTH_TIMEOUT_MS = 15 * 60 * 1000;
/** 원래 창의 응답 신호를 기다리는 시간(2초) */
export const OAUTH_ACK_TIMEOUT_MS = 2000;
/** 로그인 창이 닫혔는지 보는 간격 */
export const POPUP_POLL_MS = 500;
/** 창이 닫힌 뒤 결과를 더 기다리는 횟수(간격 × 횟수). 결과를 넘기고 닫히는 정상 경우를 가르려고 둠 */
export const POPUP_CLOSED_TICKS = 3;
/** 로그인을 끝내지 못했을 때 선생님이 보는 한 줄(이유와 관계없이 같음) */
export const LOGIN_FAILED = '구글 로그인을 마치지 못했습니다. 다시 눌러 주세요.';
/** 원래 창에서 신호가 없을 때 로그인 창에 띄우는 안내(성공 / 실패·취소) */
export const OAUTH_ORPHAN_MESSAGE =
  `구글 로그인은 됐지만 기다리던 화면이 닫혔거나 시간이 지났습니다. ${APP_NAME}에서 단추를 다시 눌러 주세요.`;
export const OAUTH_ERROR_ORPHAN_MESSAGE =
  `구글 로그인을 마치지 못했습니다. ${APP_NAME}에서 단추를 다시 눌러 주세요.`;
/** 만료 이 시간 전부터는 새로 받음 */
const EXPIRY_MARGIN_MS = 60 * 1000;

export interface DriveToken {
  accessToken: string;
  /** 만료 시각(ms) */
  expiresAt: number;
  /** 받을 때 더 청한 권한(drive.file 말고). 없으면 drive.file만 */
  scopes?: string[];
}

/** 팝업이 원래 창에 넘기는 값 */
export interface OAuthMessage {
  state: string;
  accessToken?: string;
  expiresIn?: number;
  error?: string;
}

/** 원래 창이 팝업에 돌려주는 수신 확인 신호(토큰을 넣지 않음) */
export interface OAuthAckMessage {
  type: 'ack';
  state: string;
}

export interface ChannelLike {
  postMessage(msg: unknown): void;
  close(): void;
  onmessage: ((ev: { data: unknown }) => void) | null;
}

/** 시험에서 바꿔 끼우는 바깥 세계 */
export interface OAuthEnv {
  open(url: string): unknown;
  channel(name: string): ChannelLike;
  random(): string;
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(id: unknown): void;
  /** 원래 창이 지금 앞에 있는지(로그인 창에서 돌아왔는지) */
  hasFocus(): boolean;
  /** 지금 창이 구글 로그인 팝업 작은 창인지(앱 창이면 false → 닫지 않고 계속 그림) */
  isPopup?(): boolean;
  location: { protocol: string; hostname: string; origin: string; pathname: string; hash: string };
  replaceUrl(url: string): void;
  closeWindow(): void;
  showNotice?(text: string): void;
}

function randomState(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

function showDomNotice(text: string): void {
  if (typeof document === 'undefined') return;
  const host = document.getElementById('app') ?? document.body;
  if (!host) return;
  const p = document.createElement('p');
  p.setAttribute('role', 'status');
  p.style.cssText = 'max-width:420px;margin:48px auto;padding:20px;font:15px/1.6 sans-serif;color:#111827';
  p.textContent = text;
  host.replaceChildren(p);
}

export function browserEnv(): OAuthEnv {
  return {
    open: (url) => window.open(url, OAUTH_POPUP_NAME, 'width=500,height=650'),
    channel: (name) => new BroadcastChannel(name) as unknown as ChannelLike,
    random: randomState,
    now: () => Date.now(),
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (id) => window.clearTimeout(id as number),
    setInterval: (fn, ms) => window.setInterval(fn, ms),
    clearInterval: (id) => window.clearInterval(id as number),
    hasFocus: () => document.hasFocus(),
    isPopup: () => window.name === OAUTH_POPUP_NAME,
    location: window.location,
    replaceUrl: (url) => history.replaceState(null, '', url),
    closeWindow: () => window.close(),
    showNotice: showDomNotice,
  };
}

/** 구글 로그인 주소 */
export function buildAuthUrl(
  cfg: DriveConfig,
  redirectUri: string,
  state: string,
  hint?: { prompt?: 'consent' | 'select_account'; scopes?: readonly string[] },
): string {
  const p = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: redirectUri,
    response_type: 'token',
    scope: [DRIVE_SCOPE, ...(hint?.scopes ?? []).filter((x) => x !== DRIVE_SCOPE)].join(' '),
    state,
    include_granted_scopes: 'true',
  });
  if (hint?.prompt) p.set('prompt', hint.prompt);
  return `${GOOGLE_AUTH_URL}?${p.toString()}`;
}

/** 「#access_token=…&expires_in=…&state=…」 또는 「#error=…&state=…」 읽기. 해당 없으면 null */
export function parseRedirectHash(hash: string): OAuthMessage | null {
  const h = hash.replace(/^#/, '');
  if (!h) return null;
  const p = new URLSearchParams(h);
  const state = p.get('state');
  if (!state) return null;
  const accessToken = p.get('access_token') ?? undefined;
  const error = p.get('error') ?? undefined;
  if (!accessToken && !error) return null;
  const msg: OAuthMessage = { state };
  if (accessToken) msg.accessToken = accessToken;
  const exp = Number(p.get('expires_in'));
  if (accessToken && Number.isFinite(exp) && exp > 0) msg.expiresIn = exp;
  if (error) msg.error = error;
  return msg;
}

/**
 * 앱이 시작할 때 맨 먼저 부름. 주소 뒤에 #access_token 또는 #error가 있으면:
 * 1. 주소창·방문 기록에서 토큰을 먼저 지움.
 * 2. window.name이 비었더라도(타 출처 이동 중 브라우저가 비우는 경우 대비) 항상 같은 출처 BroadcastChannel로 넘김.
 * 3. 2초 안에 수신 신호(ack)가 오면(기다리던 원래 창이 있음) 창을 닫음.
 * 4. 수신 신호가 없으면 창을 닫지 않고:
 *    - 팝업 이름(OAUTH_POPUP_NAME)이 없는 창이고 onContinue가 주어졌으면 앱 화면을 계속 그림(앱 본 창 보호).
 *    - 그 외(원래 창이 닫힌 팝업 등)에는 안내 문구만 보임.
 */
export function handleOAuthRedirect(env: OAuthEnv = browserEnv(), onContinue?: () => void): boolean {
  const msg = parseRedirectHash(env.location.hash);
  if (!msg) return false;
  // 토큰이 주소창·방문 기록에 남지 않게 먼저 지움
  env.replaceUrl(`${env.location.origin}${env.location.pathname}`);
  const popup = env.isPopup ? env.isPopup() : true;
  const ch = env.channel(OAUTH_CHANNEL);
  let settled = false;
  let timer: unknown = null;
  const finish = () => {
    ch.onmessage = null;
    ch.close();
    if (timer !== null) {
      env.clearTimeout(timer);
      timer = null;
    }
  };
  ch.onmessage = (ev) => {
    if (settled) return;
    const d = ev.data as Partial<OAuthAckMessage> | null;
    if (!d || typeof d !== 'object' || d.type !== 'ack' || d.state !== msg.state) return;
    settled = true;
    finish();
    env.closeWindow();
  };
  timer = env.setTimeout(() => {
    if (settled) return;
    settled = true;
    finish();
    if (!popup && onContinue) {
      onContinue();
      return;
    }
    (env.showNotice ?? showDomNotice)(msg.error ? OAUTH_ERROR_ORPHAN_MESSAGE : OAUTH_ORPHAN_MESSAGE);
  }, OAUTH_ACK_TIMEOUT_MS);
  ch.postMessage(msg);
  if (settled && timer !== null) {
    env.clearTimeout(timer);
    timer = null;
  }
  return true;
}

/** 열어 둔 로그인 창이 닫혔는지(읽을 수 없으면 열린 것으로 봄) */
function popupClosed(win: unknown): boolean {
  try {
    return !!(win as { closed?: boolean }).closed;
  } catch {
    return false;
  }
}

let cached: DriveToken | null = null;

/** 메모리에 있는 토큰(만료가 가까우면 null) */
export function currentToken(now = Date.now(), need: readonly string[] = []): DriveToken | null {
  if (!cached || cached.expiresAt - EXPIRY_MARGIN_MS <= now) return null;
  return need.every((x) => x === DRIVE_SCOPE || cached!.scopes?.includes(x)) ? cached : null;
}

/** 토큰 버림(401을 받았을 때, 로그아웃) */
export function forgetToken(): void {
  cached = null;
}

/**
 * 토큰 받기: 메모리에 쓸 만한 것이 있으면 그것, 없으면 팝업 로그인.
 * 단추를 누른 그 순간에 불러야 팝업이 막히지 않음.
 */
export function requestToken(cfg: DriveConfig = driveConfig(), env: OAuthEnv = browserEnv(), need: readonly string[] = []): Promise<DriveToken> {
  const have = currentToken(env.now(), need);
  if (have) return Promise.resolve(have);
  if (!cfg.clientId.trim()) return Promise.reject(new DriveError('config', '드라이브 저장이 설정되지 않았습니다.'));
  const state = env.random();
  // 전에 받은 권한도 함께 청함(include_granted_scopes와 같이, 새 토큰으로 앞 권한을 잃지 않게)
  const scopes = [...new Set([...(cached?.scopes ?? []), ...need])].filter((x) => x !== DRIVE_SCOPE);
  const url = buildAuthUrl(cfg, redirectUriOf(cfg, env.location), state, scopes.length ? { scopes } : undefined);
  return new Promise<DriveToken>((resolve, reject) => {
    const ch = env.channel(OAUTH_CHANNEL);
    let timer: unknown = null;
    let poll: unknown = null;
    const done = () => {
      ch.onmessage = null;
      ch.close();
      if (timer !== null) env.clearTimeout(timer);
      if (poll !== null) env.clearInterval(poll);
    };
    ch.onmessage = (ev) => {
      const m = ev.data as OAuthMessage | null;
      // 다른 로그인 시도의 답이나 수신 신호는 무시(신호도 보내지 않음)
      if (!m || typeof m !== 'object' || m.state !== state || (!m.accessToken && !m.error)) return;
      const ack: OAuthAckMessage = { type: 'ack', state };
      ch.postMessage(ack);
      done();
      if (m.error || !m.accessToken) {
        // 'auth'로 두면 부르는 쪽이 401로 보고 로그인 창을 한 번 더 열어서 'cancelled'로 끝냄
        reject(new DriveError('cancelled', LOGIN_FAILED));
        return;
      }
      cached = { accessToken: m.accessToken, expiresAt: env.now() + (m.expiresIn ?? 3600) * 1000, ...(scopes.length ? { scopes } : {}) };
      resolve(cached);
    };
    const win = env.open(url);
    if (!win) {
      done();
      reject(new DriveError('popup', '로그인 창이 막혔습니다. 이 사이트의 팝업을 허용해 주세요.'));
      return;
    }
    timer = env.setTimeout(() => {
      done();
      reject(new DriveError('timeout', LOGIN_FAILED));
    }, OAUTH_TIMEOUT_MS);
    // 구글 오류 화면(테스트 사용자 아님 등)은 이 앱으로 돌아오지 않으므로, 창이 닫히고 원래 창이 앞에 오면 끝냄.
    // 구글 로그인 화면의 창 격리 때문에 열린 채로도 closed가 true일 수 있어, 원래 창이 앞에 있을 때만 셈
    let closedTicks = 0;
    poll = env.setInterval(() => {
      if (!popupClosed(win) || !env.hasFocus()) {
        closedTicks = 0;
        return;
      }
      if (++closedTicks < POPUP_CLOSED_TICKS) return;
      done();
      reject(new DriveError('timeout', LOGIN_FAILED));
    }, POPUP_POLL_MS);
  });
}
