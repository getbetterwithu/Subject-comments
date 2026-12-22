/** store.ts가 켜질 때 바로 쓰는 것. 다른 파일을 불러오지 않아야 어느 화면을 먼저 불러도 켜짐 */

/** 체험 응답 표의 시트 이름. 파일로 저장했다 불러와도 체험인 줄 알게 함 */
export const DEMO_SHEET = '학생부 작업실 체험 응답';
/** 앞 판에서 만든 체험 작업의 시트 이름. 저장된 체험 작업을 계속 체험으로 알아보려고 남김 */
export const OLD_DEMO_SHEETS: readonly string[] = ['세특 작업실 체험 응답'];
/** 체험 작업의 시트 이름인지(옛 이름 포함) */
export const isDemoSheet = (name: string | undefined | null): boolean => !!name && (name === DEMO_SHEET || OLD_DEMO_SHEETS.includes(name));

export const newId = (): string => {
  const c = globalThis.crypto as Crypto | undefined;
  return c?.randomUUID ? c.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
};
