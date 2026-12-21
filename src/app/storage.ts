/** IndexedDB에 값 하나씩 넣고 꺼내기(진행 작업 자동 저장용) */

const DB = 'seteuk-studio';
const STORE = 'kv';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** 한 묶음 안에서 쓰는 읽기·쓰기. 묶음 밖의 일(fetch 등)을 기다리면 묶음이 먼저 끝나 버리므로 이것들만 await 함 */
export interface Kv {
  get<T>(key: string): Promise<T | undefined>;
  /** 이 말로 시작하는 열쇠의 값 모두 */
  all<T>(prefix: string): Promise<T[]>;
  put(key: string, value: unknown): Promise<unknown>;
  del(key: string | IDBKeyRange): Promise<unknown>;
}

const starts = (prefix: string): IDBKeyRange => IDBKeyRange.bound(prefix, `${prefix}\uffff`);
const wait = <T>(r: IDBRequest<T>): Promise<T> =>
  new Promise((ok, no) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });

/** 여러 읽기·쓰기를 한 묶음으로. body가 던지면 아무것도 바뀌지 않고 그 오류로 끝남 */
export async function idbTx<T>(mode: IDBTransactionMode, body: (k: Kv) => Promise<T>): Promise<T> {
  const db = await open();
  try {
    const tx = db.transaction(STORE, mode);
    const s = tx.objectStore(STORE);
    const ended = new Promise<void>((ok, no) => {
      tx.oncomplete = () => ok();
      tx.onerror = tx.onabort = () => no(tx.error ?? new Error('저장소 오류'));
    });
    ended.catch(() => undefined);
    let out: T;
    try {
      out = await body({
        get: <V>(key: string) => wait(s.get(key) as IDBRequest<V | undefined>),
        all: <V>(prefix: string) => wait(s.getAll(starts(prefix)) as IDBRequest<V[]>),
        put: (key, value) => wait(s.put(value, key)),
        del: (key) => wait(s.delete(key)),
      });
    } catch (e) {
      try {
        tx.abort();
      } catch {
        /* 이미 끝난 묶음 */
      }
      throw e;
    }
    await ended;
    return out;
  } finally {
    db.close();
  }
}

export const idbGet = <T>(key: string): Promise<T | undefined> => idbTx('readonly', (k) => k.get<T>(key));
export const idbSet = (key: string, value: unknown): Promise<unknown> => idbTx('readwrite', (k) => k.put(key, value));
/** 열쇠 하나와, 이 말들로 시작하는 열쇠를 모두 한 번에 지움 */
export const idbDel = (key: string, ...prefixes: string[]): Promise<unknown> =>
  idbTx('readwrite', async (k) => {
    await k.del(key);
    for (const p of prefixes) await k.del(starts(p));
  });
