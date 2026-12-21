/**
 * 임시 AI 고르기 모듈(합칠 때 r20-pack의 진짜 aiChoice.ts로 교체됨).
 * 화면 파일에 임시 자료를 두지 않도록 약속된 모양 그대로만 구현.
 */
export type AiId = 'codex' | 'claude' | 'antigravity';
export type AiState = 'ready' | 'login' | 'install' | 'checking';
export interface AiInfo {
  id: AiId;
  label: string;
  state: AiState;
  hint: string;
}
export interface AiStatus {
  local: boolean;
  chosen: AiId | null;
  list: AiInfo[];
}

const DEFAULT_LIST: AiInfo[] = [
  { id: 'codex', label: 'GPT', state: 'ready', hint: '바로 쓸 수 있습니다.' },
  { id: 'claude', label: '클로드', state: 'login', hint: '공식 로그인 창에서 한 번 로그인해 주세요.' },
  { id: 'antigravity', label: '구글', state: 'install', hint: '이 컴퓨터에 먼저 설치해야 합니다.' },
];

function isLocalHost(): boolean {
  return typeof location !== 'undefined' && location.hostname === '127.0.0.1';
}

let cachedStatus: AiStatus | null = null;
const listeners = new Set<() => void>();

function currentFallback(): AiStatus {
  const local = isLocalHost();
  if (cachedStatus && cachedStatus.local === local) return cachedStatus;
  cachedStatus = {
    local,
    chosen: null,
    list: DEFAULT_LIST.map((x) => ({ ...x })),
  };
  return cachedStatus;
}

function isValidStatus(v: unknown): v is AiStatus {
  if (!v || typeof v !== 'object') return false;
  const o = v as Partial<AiStatus>;
  return typeof o.local === 'boolean' && Array.isArray(o.list);
}

export function peekAiStatus(): AiStatus {
  const base = currentFallback();
  return { ...base, list: base.list.map((x) => ({ ...x })) };
}

export function onAiStatus(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export async function getAiStatus(refresh = false): Promise<AiStatus> {
  const local = isLocalHost();
  if (!local) {
    cachedStatus = { local: false, chosen: null, list: [] };
    return peekAiStatus();
  }
  if (!refresh && cachedStatus && cachedStatus.local === local) return peekAiStatus();
  if (typeof fetch === 'function') {
    try {
      const res = await fetch('/api/status');
      if (res.ok) {
        const data = await res.json();
        if (isValidStatus(data)) {
          cachedStatus = data;
          listeners.forEach((fn) => fn());
          return peekAiStatus();
        }
      }
    } catch {
      // 임시 파일: 로컬 서버 API가 아직 붙지 않은 시험 환경에서는 현재 상태 유지
    }
  }
  return peekAiStatus();
}

export async function chooseAi(id: AiId): Promise<AiStatus> {
  const cur = currentFallback();
  if (!cur.local) return peekAiStatus();
  if (typeof fetch === 'function') {
    try {
      const res = await fetch('/api/choose', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      if (res.ok) {
        const data = await res.json();
        if (isValidStatus(data)) {
          cachedStatus = data;
          listeners.forEach((fn) => fn());
          return peekAiStatus();
        }
      } else {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        if (err?.error) throw new Error(err.error);
      }
    } catch (e) {
      if (e instanceof Error && !/fetch|Failed|Invalid URL|Network/i.test(e.message)) throw e;
    }
  }
  const info = cur.list.find((x) => x.id === id);
  if (!info) throw new Error('알 수 없는 AI입니다.');
  if (info.state === 'login') throw new Error(`${info.label} 로그인이 먼저 필요합니다.`);
  if (info.state === 'install') throw new Error(`${info.label} 프로그램 설치가 먼저 필요합니다.`);
  if (info.state === 'checking') throw new Error(`${info.label} 연결 상태를 확인하고 있습니다.`);
  cur.chosen = id;
  listeners.forEach((fn) => fn());
  return peekAiStatus();
}

export async function openAiLogin(id: AiId): Promise<void> {
  const cur = currentFallback();
  if (!cur.local) return;
  if (typeof fetch === 'function') {
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      if (res.ok) return;
    } catch {
      // 시험 환경에서는 아래 상태 전환만 반영
    }
  }
  const info = cur.list.find((x) => x.id === id);
  if (info && info.state === 'login') {
    info.state = 'ready';
    info.hint = '로그인되었습니다. 이제 바로 쓸 수 있습니다.';
    listeners.forEach((fn) => fn());
  }
}

/** 시험용 상태 설정·초기화(화면 파일에서는 쓰지 않음) */
export function _setAiStatusForTest(status: AiStatus | null): void {
  cachedStatus = status ? { ...status, list: status.list.map((x) => ({ ...x })) } : null;
}
