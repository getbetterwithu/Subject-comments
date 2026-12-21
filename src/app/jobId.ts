/** store.ts가 켜질 때 바로 쓰는 것. 다른 파일을 불러오지 않아야 어느 화면을 먼저 불러도 켜짐 */

/** 체험 응답 표의 시트 이름. 파일로 저장했다 불러와도 체험인 줄 알게 함 */
export const DEMO_SHEET = '세특 작업실 체험 응답';

export const newId = (): string => {
  const c = globalThis.crypto as Crypto | undefined;
  return c?.randomUUID ? c.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
};
