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

export const OAUTH_CHANNEL = 'seteuk.drive.oauth';
/** 로그인 창을 기다리는 시간 */
export const OAUTH_TIMEOUT_MS = 5 * 60 * 1000;
/** 로그인 창이 닫혔는지 보는 간격 */
export const POPUP_POLL_MS = 500;
/** 창이 닫힌 뒤 결과를 더 기다리는 횟수(간격 × 횟수). 결과를 넘기고 닫히는 정상 경우를 가르려고 둠 */
export const POPUP_CLOSED_TICKS = 3;
/** 로그인을 끝내지 못했을 때 선생님이 보는 한 줄(이유와 관계없이 같음) */
export const LOGIN_FAILED = '구글 로그인을 마치지 못했습니다. 다시 눌러 주세요.';
/** 만료 이 시간 전부터는 새로 받음 */
const EXPIRY_MARGIN_MS = 60 * 1000;

export interface DriveToken {
  accessToken: string;
  /** 만료 시각(ms) */
  expiresAt: number;
}

/** 팝업이 원래 창에 넘기는 값 */
export interface OAuthMessage {
  state: string;
  accessToken?: string;
  expiresIn?: number;
  error?: string;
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
  location: { protocol: string; hostname: string; origin: string; pathname: string; hash: string };
  replaceUrl(url: string): void;
  closeWindow(): void;
}

function randomState(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export function browserEnv(): OAuthEnv {
  return {
    open: (url) => window.open(url, 'seteuk-drive-login', 'width=500,height=650'),
    channel: (name) => new BroadcastChannel(name) as unknown as ChannelLike,
    random: randomState,
    now: () => Date.now(),
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (id) => window.clearTimeout(id as number),
    setInterval: (fn, ms) => window.setInterval(fn, ms),
    clearInterval: (id) => window.clearInterval(id as number),
    hasFocus: () => document.hasFocus(),
    location: window.location,
    replaceUrl: (url) => history.replaceState(null, '', url),
    closeWindow: () => window.close(),
  };
}

/** 구글 로그인 주소 */
export function buildAuthUrl(cfg: DriveConfig, redirectUri: string, state: string, hint?: { prompt?: 'consent' | 'select_account' }): string {
  const p = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: redirectUri,
    response_type: 'token',
    scope: DRIVE_SCOPE,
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
 * 앱이 시작할 때 맨 먼저 부름. 이 창이 로그인 팝업으로 돌아온 창이면 토큰을 원래 창에 넘기고,
 * 주소에서 토큰을 지운 뒤 창을 닫고 true(앱을 그리지 않음). 아니면 false.
 */
export function handleOAuthRedirect(env: OAuthEnv = browserEnv()): boolean {
  const msg = parseRedirectHash(env.location.hash);
  if (!msg) return false;
  // 토큰이 주소창·방문 기록에 남지 않게 먼저 지움
  env.replaceUrl(`${env.location.origin}${env.location.pathname}`);
  const ch = env.channel(OAUTH_CHANNEL);
  ch.postMessage(msg);
  ch.close();
  env.closeWindow();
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
export function currentToken(now = Date.now()): DriveToken | null {
  return cached && cached.expiresAt - EXPIRY_MARGIN_MS > now ? cached : null;
}

/** 토큰 버림(401을 받았을 때, 로그아웃) */
export function forgetToken(): void {
  cached = null;
}

/**
 * 토큰 받기: 메모리에 쓸 만한 것이 있으면 그것, 없으면 팝업 로그인.
 * 단추를 누른 그 순간에 불러야 팝업이 막히지 않음.
 */
export function requestToken(cfg: DriveConfig = driveConfig(), env: OAuthEnv = browserEnv()): Promise<DriveToken> {
  const have = currentToken(env.now());
  if (have) return Promise.resolve(have);
  if (!cfg.clientId.trim()) return Promise.reject(new DriveError('config', '드라이브 저장이 설정되지 않았습니다.'));
  const state = env.random();
  const url = buildAuthUrl(cfg, redirectUriOf(cfg, env.location), state);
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
      // 다른 로그인 시도의 답은 무시
      if (!m || typeof m !== 'object' || m.state !== state) return;
      done();
      if (m.error || !m.accessToken) {
        // 'auth'로 두면 부르는 쪽이 401로 보고 로그인 창을 한 번 더 열어서 'cancelled'로 끝냄
        reject(new DriveError('cancelled', LOGIN_FAILED));
        return;
      }
      cached = { accessToken: m.accessToken, expiresAt: env.now() + (m.expiresIn ?? 3600) * 1000 };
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
