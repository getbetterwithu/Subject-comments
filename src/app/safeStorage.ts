/** 브라우저 저장소를 못 쓰는 환경(차단, 일부 file:// 등)에서도 멈추지 않게: 못 쓰면 이번 창 메모리에만 둠 */

class MemoryStorage implements Storage {
  private m = new Map<string, string>();
  get length(): number {
    return this.m.size;
  }
  clear(): void {
    this.m.clear();
  }
  getItem(k: string): string | null {
    return this.m.get(k) ?? null;
  }
  key(i: number): string | null {
    return [...this.m.keys()][i] ?? null;
  }
  removeItem(k: string): void {
    this.m.delete(k);
  }
  setItem(k: string, v: string): void {
    this.m.set(k, String(v));
  }
}

function pick(name: 'localStorage' | 'sessionStorage'): Storage {
  try {
    const s = globalThis[name];
    const probe = '__seteuk_probe__';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    return new MemoryStorage();
  }
}

let localBox: Storage | null = null;
let sessionBox: Storage | null = null;

export const local = (): Storage => (localBox ??= pick('localStorage'));
export const session = (): Storage => (sessionBox ??= pick('sessionStorage'));

/** 시험용: 저장소를 다시 고름 */
export function resetStorage(): void {
  localBox = sessionBox = null;
}
