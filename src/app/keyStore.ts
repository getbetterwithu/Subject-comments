/**
 * API 키 보관. 「이 컴퓨터에 기억」을 끄면 sessionStorage(창을 닫으면 사라짐), 켜면 localStorage.
 * 키 값은 여기에만 있고, 작업 상태·JSON·엑셀·로그에는 넣지 않습니다.
 */
import type { GatewayConfig, KeyStatus } from '../ai';
import { settings, saveSettings } from './settings';
import { local, session } from './safeStorage';
import { redactSecrets } from '../ai/errors';

export type KeyKind = 'anthropic' | 'gemini' | 'gateway';

export interface KeyEntry {
  id: string;
  /** 사용자가 붙인 이름 */
  name: string;
  value: string;
  kind: KeyKind;
  /** kind가 gateway일 때: 「직접 설정」으로 넣은 접속 설정 */
  gateway?: GatewayConfig;
  status: KeyStatus;
  /** 마지막 오류 한 줄(키 값 없음) */
  lastError?: string;
}

const KEYS = 'seteuk.keys';
const GATEWAYS = 'seteuk.gateways';

function box(): Storage {
  return settings().remember ? local() : session();
}

function read(s: Storage): KeyEntry[] {
  try {
    const v = JSON.parse(s.getItem(KEYS) ?? '[]') as KeyEntry[];
    return Array.isArray(v) ? v.filter((k) => k && typeof k.value === 'string' && typeof k.id === 'string') : [];
  } catch {
    return [];
  }
}

function originOf(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? u.origin : null;
  } catch {
    return null;
  }
}

function write(list: KeyEntry[]): void {
  const s = box();
  s.setItem(KEYS, JSON.stringify(list));
  const origins = [...new Set(list.map((k) => (k.gateway ? originOf(k.gateway.baseUrl) : null)).filter((o): o is string => !!o))];
  s.setItem(GATEWAYS, JSON.stringify(origins));
  listeners.forEach((f) => f());
}

const listeners = new Set<() => void>();
/** 키 목록이 바뀔 때 불림 */
export function onKeysChange(fn: () => void): void {
  listeners.add(fn);
}

/** 로컬 서버(skills/seteuk-studio/scripts/serve.ts)가 맨 위에 넣는 「내 컴퓨터」 연결의 id. 키가 아니므로 등록한 키 수에 세지 않음 */
export const LOCAL_BRIDGE_ID = 'local-bridge';

/** 넣은 순서(= 쓰는 순서)대로 */
export function listKeys(): KeyEntry[] {
  return read(box());
}

export const last4 = (k: KeyEntry): string => k.value.trim().slice(-4);

function newId(): string {
  return `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function addKey(k: Omit<KeyEntry, 'id' | 'status'>): KeyEntry {
  const entry: KeyEntry = { ...k, value: k.value.trim(), id: newId(), status: 'ok' };
  write([...listKeys(), entry]);
  return entry;
}

export function removeKey(id: string): void {
  write(listKeys().filter((k) => k.id !== id));
}

/** 순서 바꾸기: dir -1은 위로, 1은 아래로 */
export function moveKey(id: string, dir: -1 | 1): void {
  const list = listKeys();
  const i = list.findIndex((k) => k.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j]!, list[i]!];
  write(list);
}

export function setKeyStatus(id: string, status: KeyStatus, lastError?: string): void {
  const list = listKeys();
  const k = list.find((x) => x.id === id);
  if (!k) return;
  k.status = status;
  if (lastError) k.lastError = safeError(lastError);
  else delete k.lastError;
  write(list);
}

/** 오류 문구를 저장·표시하기 전에: 넣어 둔 키 값이 섞여 있으면 가림 */
export function safeError(text: string): string {
  return redactSecrets(text, listKeys().map((k) => k.value));
}

/** 키 모두 지우기(두 저장소 모두) */
export function clearKeys(): void {
  for (const s of [session(), local()]) {
    s.removeItem(KEYS);
    s.removeItem(GATEWAYS);
  }
  listeners.forEach((f) => f());
}

/** 「이 컴퓨터에 기억」 바꾸기: 키를 새 저장소로 옮기고 옛 저장소에서는 지움 */
export function setRemember(v: boolean): void {
  const list = listKeys();
  for (const s of [session(), local()]) {
    s.removeItem(KEYS);
    s.removeItem(GATEWAYS);
  }
  saveSettings({ remember: v });
  write(list);
}

/* ───── 게이트웨이 주소와 접속 허용(CSP) ───── */

/** 페이지를 열 때 허용된 게이트웨이 주소(index.html 맨 앞 스크립트가 읽은 것과 같은 값) */
const allowedAtBoot: string[] = (() => {
  const out: string[] = [];
  for (const s of [session(), local()]) {
    try {
      const v = JSON.parse(s.getItem(GATEWAYS) ?? '[]') as unknown;
      if (Array.isArray(v)) out.push(...v.filter((x): x is string => typeof x === 'string'));
    } catch {
      /* 무시 */
    }
  }
  return out;
})();

/** 새로 넣은 게이트웨이가 있어, 새로 고쳐야 접속이 허용되는지 */
export function needsReload(): boolean {
  return listKeys().some((k) => {
    const o = k.gateway ? originOf(k.gateway.baseUrl) : null;
    return !!o && !allowedAtBoot.includes(o);
  });
}
