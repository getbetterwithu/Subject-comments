/** 마지막으로 쓴 스프레드시트(ID·주소만, 비밀값 아님). 다음 저장도 같은 파일에 쌓음 */
import type { SpreadsheetRef } from './sheets';

export const DRIVE_SHEET_KEY = 'seteuk.drive.sheet';

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function rememberSpreadsheet(ref: SpreadsheetRef, store: StorageLike = localStorage): void {
  try {
    store.setItem(DRIVE_SHEET_KEY, JSON.stringify({ spreadsheetId: ref.spreadsheetId, url: ref.url }));
  } catch {
    /* 저장소를 못 쓰면 이번 창에서만 */
  }
}

export function rememberedSpreadsheet(store: StorageLike = localStorage): SpreadsheetRef | null {
  try {
    const v = JSON.parse(store.getItem(DRIVE_SHEET_KEY) ?? 'null') as Partial<SpreadsheetRef> | null;
    if (v && typeof v.spreadsheetId === 'string' && typeof v.url === 'string') return { spreadsheetId: v.spreadsheetId, url: v.url };
  } catch {
    /* 깨진 값은 없는 것으로 */
  }
  return null;
}

export function forgetSpreadsheet(store: StorageLike = localStorage): void {
  try {
    store.removeItem(DRIVE_SHEET_KEY);
  } catch {
    /* 무시 */
  }
}
