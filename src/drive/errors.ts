export type DriveErrorKind =
  /** 클라이언트 ID 없음 */
  | 'config'
  /** 팝업이 막힘 */
  | 'popup'
  /** 로그인 창을 닫거나 시간 초과 */
  | 'timeout'
  /** 로그인 창이 거절·오류로 돌아옴 */
  | 'cancelled'
  /** 로그인 실패, 토큰 만료(401) */
  | 'auth'
  /** 이 앱이 만들지 않은 파일 등 권한 없음(403) */
  | 'forbidden'
  /** 주소가 틀렸거나 지워진 파일(404) */
  | 'notFound'
  /** 기록 시트가 없거나 기록이 비었거나 형식이 다름 */
  | 'noRecord'
  /** 주소에서 스프레드시트 ID를 못 찾음 */
  | 'badUrl'
  /** 연결 실패 */
  | 'network'
  | 'unknown';

/** 드라이브 저장 오류. 문구는 선생님에게 그대로 보여도 되는 말, 토큰은 담지 않음 */
export class DriveError extends Error {
  readonly kind: DriveErrorKind;
  readonly status?: number;
  constructor(kind: DriveErrorKind, message: string, status?: number) {
    super(message);
    this.name = 'DriveError';
    this.kind = kind;
    if (status !== undefined) this.status = status;
  }
}
