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

/** 응답 시트 읽기 권한(읽기만). 학생 설문 응답 시트는 구글 설문이 만든 파일이라 drive.file로는 열 수 없음. 시트 주소로 올릴 때만 더 받음 */
export const SHEETS_READ_SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly';

export const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets';

/** 접속 허용 목록에 더할 주소(메인이 vite.config.ts의 CSP_BOOT에 넣음) */
export const DRIVE_CONNECT_ORIGINS = ['https://sheets.googleapis.com', 'https://forms.googleapis.com'] as const;

/** 배포 설정. clientId 한 줄을 넣으면 드라이브 저장·불러오기가 켜짐(비어 있으면 드라이브 줄·단추를 모두 숨김) */
export const DRIVE_CONFIG: DriveConfig = {
  clientId: '1012349860196-tjum57h2lqr641bg7e6bn71b0l6nbgln.apps.googleusercontent.com',
  redirectUri: '',
};

/** 지금 쓸 드라이브 설정 */
export function driveConfig(): DriveConfig {
  return DRIVE_CONFIG;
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

/** 돌아올 주소: 설정값, 없으면 지금 페이지(해시·검색어 뺌) */
export function redirectUriOf(cfg: DriveConfig = driveConfig(), loc: LocationLike = location): string {
  return cfg.redirectUri.trim() || `${loc.origin}${loc.pathname}`;
}
