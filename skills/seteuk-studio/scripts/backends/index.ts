/**
 * 로컬 CLI 백엔드 선택·점검 진입점.
 * `detect()`로 설치·로그인 상태를 확인하고, `pickBackend()`로 지정 또는 자동 선택한다.
 */
import { claudeBackend, createClaudeBackend, mapClaudeModel } from './claude';
import { codexBackend, createCodexBackend, mapCodexModel } from './codex';
import { antigravityBackend, createAntigravityBackend, mapAntigravityModel, parseAgyModels, pickWriteModel } from './antigravity';
import { geminiBackend, createGeminiBackend, mapGeminiModel } from './gemini';
import {
  BACKEND_NAMES,
  BackendError,
  trackBackend,
  type BackendAdapter,
  type BackendName,
  type BackendPreference,
  type BackendStatus,
  type RunParams,
} from './types';

export * from './types';
export * from './choice';
export { desktopAppDirs, extendCliPath } from './cliPath';
export {
  claudeBackend,
  codexBackend,
  antigravityBackend,
  geminiBackend,
  createClaudeBackend,
  createCodexBackend,
  createAntigravityBackend,
  createGeminiBackend,
  mapClaudeModel,
  mapCodexModel,
  mapAntigravityModel,
  parseAgyModels,
  pickWriteModel,
  mapGeminiModel,
};

/** 서버를 끌 때 모두 같은 방법으로 끊고 뒷정리를 기다리도록 세어 두는 어댑터 */
export const BACKENDS: Record<BackendName, BackendAdapter> = {
  claude: trackBackend(claudeBackend),
  codex: trackBackend(codexBackend),
  antigravity: trackBackend(antigravityBackend),
  gemini: trackBackend(geminiBackend),
};

export function isBackendName(value: string): value is BackendName {
  return (BACKEND_NAMES as readonly string[]).includes(value);
}

export function getBackend(name: BackendName): BackendAdapter {
  return BACKENDS[name];
}

/** 설치·로그인 상태를 모든 백엔드에 대해 점검한다. */
export async function detect(adapters?: readonly BackendAdapter[]): Promise<BackendStatus[]> {
  const list = adapters ?? BACKEND_NAMES.map((name) => BACKENDS[name]);
  return Promise.all(list.map((adapter) => adapter.detect()));
}

/** 바로 쓸 수 있는(설치+로그인 완료) 백엔드 이름 목록을 우선순위대로 돌려준다. */
export async function detectAvailable(adapters?: readonly BackendAdapter[]): Promise<BackendName[]> {
  const statuses = await detect(adapters);
  return statuses.filter((s) => s.available).map((s) => s.name);
}

/**
 * 요청한 백엔드(또는 'auto')를 점검해 실행 가능한 어댑터를 돌려준다.
 * 'auto'는 claude → codex → antigravity → gemini 순으로 첫 번째 사용 가능한 도구를 고른다.
 */
export async function pickBackend(
  preference: BackendPreference = 'auto',
  adapters?: readonly BackendAdapter[],
): Promise<BackendAdapter> {
  const list = adapters ?? BACKEND_NAMES.map((name) => BACKENDS[name]);

  if (preference !== 'auto') {
    const adapter = list.find((a) => a.name === preference);
    if (!adapter) {
      throw new BackendError(preference, 'not_installed', `알 수 없는 백엔드입니다: ${preference}`);
    }
    const status = await adapter.detect();
    if (!status.installed) {
      throw new BackendError(preference, 'not_installed', `${preference} CLI가 설치되어 있지 않습니다.`);
    }
    if (!status.loggedIn && !status.authDeferred) {
      throw new BackendError(preference, 'not_logged_in', status.reason ?? `${preference} 로그인이 필요합니다.`);
    }
    if (!status.available && !status.authDeferred) {
      throw new BackendError(preference, 'guard_failed', status.reason ?? `${preference}를 쓸 수 없습니다.`);
    }
    return adapter;
  }

  // 순서대로 점검하다 처음 쓸 수 있는 도구에서 멈춘다(뒤의 도구는 점검 비용이 들 수 있다).
  const statuses: BackendStatus[] = [];
  for (const adapter of list) {
    const status = await adapter.detect();
    if (status.available) return adapter;
    statuses.push(status);
  }

  const installed = statuses.filter((s) => s.installed);
  if (installed.length > 0) {
    const notes = installed.filter((s) => s.reason).map((s) => `${s.name}: ${s.reason}`).join(' / ');
    throw new BackendError(
      installed[0]!.name,
      'not_logged_in',
      `로그인된 로컬 CLI 도구(claude, codex, antigravity, gemini)가 없습니다. 먼저 로그인하세요.${notes ? ` (${notes})` : ''}`,
    );
  }
  throw new BackendError(
    'claude',
    'not_installed',
    '설치된 로컬 CLI 도구(claude, codex, antigravity, gemini)가 없습니다.',
  );
}

/** 지정 백엔드로 단일 요청을 실행한다. */
export async function run(name: BackendName, params: RunParams): Promise<string> {
  return getBackend(name).run(params);
}
