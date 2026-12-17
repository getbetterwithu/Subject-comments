/** 드라이브 저장 설정. OAuth 클라이언트 ID는 배포 때 넣음(비어 있으면 「드라이브 저장」 단추를 숨김) */

export interface DriveConfig {
  /** 구글 클라우드 콘솔의 OAuth 클라이언트 ID(웹 애플리케이션). 비밀값이 아님 */
  clientId: string;
  /**
   * 로그인 뒤 돌아올 주소. 콘솔의 「승인된 리디렉션 URI」에 똑같이 등록해야 함.
   * 비우면 지금 페이지 주소(origin + pathname)
   */
  redirectUri: string;
}

/** 이 앱이 만들거나 연 파일만 다루는 권한 */
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

export const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets';

/** 접속 허용 목록에 더할 주소(메인이 vite.config.ts의 CSP_BOOT에 넣음) */
export const DRIVE_CONNECT_ORIGINS = ['https://sheets.googleapis.com'] as const;

/** 배포 기본값 자리(지금은 비어 있음). 설정 화면에 넣은 값이 있으면 그것을 먼저 씀(driveConfig) */
export const DRIVE_CONFIG: DriveConfig = {
  clientId: '',
  redirectUri: '',
};

/** 클라이언트 ID 형식: 구글 OAuth 웹 클라이언트 ID */
export const CLIENT_ID_RE = /^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/i;
export const validClientId = (v: string): boolean => CLIENT_ID_RE.test(v.trim());

/** 설정에 넣은 클라이언트 ID를 읽는 곳(앱이 연결함). 드라이브 모듈이 앱 설정을 직접 가져오지 않게 함 */
let clientIdSource: () => string = () => '';
export function setClientIdSource(fn: () => string): void {
  clientIdSource = fn;
}

/** 지금 쓸 드라이브 설정: 설정 화면 값(형식이 맞을 때) → 배포 기본값 */
export function driveConfig(): DriveConfig {
  const own = clientIdSource().trim();
  return { ...DRIVE_CONFIG, clientId: own && validClientId(own) ? own : DRIVE_CONFIG.clientId };
}

interface LocationLike {
  protocol: string;
  hostname: string;
  origin: string;
  pathname: string;
}

/**
 * 드라이브 저장을 보일지: 클라이언트 ID가 있고, 배포 주소(https)이거나 내 컴퓨터 개발 주소일 때만.
 * file://로 연 파일에서는 구글이 돌아올 주소로 쓸 수 없어 숨김.
 */
export function driveAvailable(cfg: DriveConfig = driveConfig(), loc: LocationLike = location): boolean {
  if (!cfg.clientId.trim()) return false;
  if (loc.protocol === 'https:') return true;
  return loc.protocol === 'http:' && (loc.hostname === 'localhost' || loc.hostname === '127.0.0.1');
}

/** 드라이브 단추를 끌 까닭(쓸 수 있으면 null): 클라이언트 ID가 없거나, 구글이 돌아올 수 없는 주소일 때 */
export function driveBlockReason(cfg: DriveConfig = driveConfig(), loc: LocationLike = location): string | null {
  if (!cfg.clientId.trim()) return '구글 연결 설정(클라이언트 ID)이 아직 없습니다. 설정에서 입력하세요';
  if (!driveAvailable(cfg, loc)) return '이 주소(파일로 연 화면 등)에서는 드라이브에 연결할 수 없습니다. 배포 주소에서 열어 주세요';
  return null;
}

/** 돌아올 주소: 설정값, 없으면 지금 페이지(해시·검색어 뺌) */
export function redirectUriOf(cfg: DriveConfig = driveConfig(), loc: LocationLike = location): string {
  return cfg.redirectUri.trim() || `${loc.origin}${loc.pathname}`;
}
