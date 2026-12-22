/**
 * 종합의견의 구글 연결은 세특과 같은 구글 로그인(src/drive/oauth.ts, 같은 클라이언트)을 씀.
 * 설문 만들기는 세특 설문 만들기와 같은 권한(drive.file)만, 시트 주소로 올리기는 시트 읽기 권한을 더 받음.
 * 받은 토큰은 이 창의 메모리에만 두고 서버에는 그 요청 한 번에만 넘김(서버는 저장하지 않음).
 */
import { driveAvailable, SHEETS_READ_SCOPE } from '../drive/config';
import { forgetToken, requestToken } from '../drive/oauth';

/** 구글 로그인을 쓸 수 있는 주소인지(설치한 앱 127.0.0.1에서는 됨) */
export const hrGoogleReady = (): boolean => {
  try {
    return driveAvailable();
  } catch {
    return false;
  }
};

/** 단추를 누른 그 순간에 불러야 로그인 창이 막히지 않음 */
export const formToken = (): Promise<string> => requestToken().then((t) => t.accessToken);
export const sheetToken = (): Promise<string> => requestToken(undefined, undefined, [SHEETS_READ_SCOPE]).then((t) => t.accessToken);

/** 구글이 토큰을 받지 않았을 때(만료 등) 다음에 새로 받게 함 */
export function dropGoogleToken(status: number): void {
  if (status === 401 || status === 403) forgetToken();
}
