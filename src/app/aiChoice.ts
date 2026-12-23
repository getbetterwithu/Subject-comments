import { APP_NAME } from './appName';
/**
 * 어떤 AI로 쓸지 고르기(GPT · 클로드 · 구글). 이 컴퓨터에 설치한 학생부 작업실에서만 쓰인다.
 * 서버: skills/seteuk-studio/scripts/serve.ts의 GET /api/status, POST /api/choose, POST /api/login, POST /api/install
 */
export type AiId = 'codex' | 'claude' | 'antigravity';
export type AiState = 'ready' | 'login' | 'install' | 'checking';
/** fast(기본): 모든 단계 가벼운 모델 / careful: 쓰기 단계만 상위 모델 */
export type ModelMode = 'fast' | 'careful';
/** installing: 「설치하기」로 시작한 설치가 아직 도는 중(창 없이 설치함) */
export interface AiInfo { id: AiId; label: string; state: AiState; hint: string; installing?: boolean }
/** local=false: 이 컴퓨터에 설치한 것이 아닌 공개 웹사이트(list는 빈 목록) */
export interface AiStatus { local: boolean; chosen: AiId | null; list: AiInfo[]; modelMode?: ModelMode }

/** 접수45: 마지막으로 본 모델 방식(초안을 생성 1번 + 검증 1번으로 쓸지 정할 때 씀) */
let knownMode: ModelMode | null = null;
function remember(s: AiStatus): AiStatus {
  if (s.local && (s.modelMode === 'fast' || s.modelMode === 'careful')) knownMode = s.modelMode;
  return s;
}

const OFF_MESSAGE = `${APP_NAME}이 꺼져 있습니다. 바탕화면의 「${APP_NAME}」을 다시 눌러 주세요.`;
/** 도구 확인이 끝나기를 기다리는 상한. 넘기면 'checking'이 남은 채로 돌려준다 */
const CHECK_LIMIT_MS = 70_000;
const POLL_MS = 700;

/** 설치한 학생부 작업실의 화면인지: 그 서버만 자기 자신('self')으로의 접속을 여는 정책을 넣는다 */
export function isLocalApp(): boolean {
  return typeof location !== 'undefined' && location.protocol === 'http:' && [...document.querySelectorAll<HTMLMetaElement>('meta[http-equiv="Content-Security-Policy"]')]
    .some((m) => /(^|;)\s*connect-src [^;]*'self'/.test(m.content));
}

async function call(path: string, body?: Record<string, unknown>): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new Error(OFF_MESSAGE);
  }
  const data = (await res.json().catch(() => null)) as { error?: unknown } | null;
  if (!res.ok) throw new Error(typeof data?.error === 'string' ? data.error : 'AI 상태를 확인하지 못했습니다. 잠시 뒤 다시 해 주세요.');
  return data;
}

/** 지금 상태. refresh면 도구를 새로 확인한다. 확인이 모두 끝난 뒤에 돌려준다 */
export async function getAiStatus(refresh = false): Promise<AiStatus> {
  if (!isLocalApp()) return { local: false, chosen: null, list: [] };
  const until = Date.now() + CHECK_LIMIT_MS;
  let status = (await call(refresh ? '/api/status?refresh=1' : '/api/status')) as AiStatus;
  while (status.list.some((x) => x.state === 'checking') && Date.now() < until) {
    await new Promise((r) => setTimeout(r, POLL_MS));
    status = (await call('/api/status')) as AiStatus;
  }
  return remember(status);
}

/** 쓸 AI를 바꾼다. 다음 요청부터 바뀐다. 준비되지 않았으면 이유를 담아 던진다 */
export async function chooseAi(id: AiId): Promise<AiStatus> {
  return (await call('/api/choose', { id })) as AiStatus;
}

/** 모델 방식을 바꾼다(fast: 빠르게/기본, careful: 꼼꼼하게). 다음 요청부터 바뀐다. */
export async function chooseModelMode(mode: ModelMode): Promise<AiStatus> {
  return remember((await call('/api/model-mode', { mode })) as AiStatus);
}

/**
 * 지금 모델 방식. 이 컴퓨터의 학생부 작업실이 아니면 null. 한 번 본 값은 기억하고, 처음이면 상태를 한 번만 물음(도구 확인을 기다리지 않음).
 * 서버가 방식을 알려 주지 않는 예전 판은 기본값(fast)으로 봄
 */
export async function currentModelMode(): Promise<ModelMode | null> {
  if (!isLocalApp()) return null;
  if (knownMode) return knownMode;
  const s = remember((await call('/api/status')) as AiStatus);
  return s.local ? (knownMode ?? 'fast') : null;
}

/** 그 AI의 공식 로그인 창을 새 창으로 띄운다. 로그인을 마친 뒤 getAiStatus(true)로 다시 확인한다 */
export async function openAiLogin(id: AiId): Promise<void> {
  await call('/api/login', { id });
}

/** 그 AI의 설치를 시작한다(공식 설치 → 로그인 창, 윈도우는 창 없이). 도는 동안 상태에 installing이 실린다 */
export async function installAi(id: AiId): Promise<void> {
  await call('/api/install', { id });
}
