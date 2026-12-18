/** 설정(키 제외). localStorage에 둠 */
import type { Settings } from '../types';
import { local } from './safeStorage';
import { setClientIdSource } from '../drive/config';

const KEY = 'seteuk.settings';

export const DEFAULT_SETTINGS: Settings = {
  remember: false,
  modelWrite: 'claude-opus-5-5',
  modelLight: 'claude-sonnet-5-5',
  geminiWrite: '',
  geminiLight: '',
  maskDefault: true,
  avoidWords: [],
};

let cache: Settings | null = null;

export function settings(): Settings {
  if (cache) return cache;
  let saved: Partial<Settings> = {};
  try {
    saved = JSON.parse(local().getItem(KEY) ?? '{}') as Partial<Settings>;
  } catch {
    saved = {};
  }
  const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()) : []);
  cache = {
    remember: saved.remember === true,
    modelWrite: typeof saved.modelWrite === 'string' && saved.modelWrite ? saved.modelWrite : DEFAULT_SETTINGS.modelWrite,
    modelLight: typeof saved.modelLight === 'string' && saved.modelLight ? saved.modelLight : DEFAULT_SETTINGS.modelLight,
    geminiWrite: typeof saved.geminiWrite === 'string' ? saved.geminiWrite.trim() : '',
    geminiLight: typeof saved.geminiLight === 'string' ? saved.geminiLight.trim() : '',
    maskDefault: saved.maskDefault !== false,
    // 예전 설정의 학교명·축제명 두 목록은 「쓰지 않을 말」 한 목록으로 옮김
    avoidWords: [...new Set(Array.isArray(saved.avoidWords)
      ? list(saved.avoidWords).map((x) => x.trim())
      : [...list((saved as { schoolNames?: unknown }).schoolNames), ...list((saved as { festivalNames?: unknown }).festivalNames)].map((x) => x.trim()))],
    driveClientId: typeof saved.driveClientId === 'string' ? saved.driveClientId.trim() : '',
  };
  return cache;
}

export function saveSettings(patch: Partial<Settings>): Settings {
  cache = { ...settings(), ...patch };
  try {
    local().setItem(KEY, JSON.stringify(cache));
  } catch {
    /* 저장소를 못 쓰는 환경에서는 이번 창에서만 유지 */
  }
  return cache;
}

/** 시험용 */
export function resetSettingsCache(): void {
  cache = null;
}

// 드라이브 연결은 설정에 넣은 클라이언트 ID를 먼저 씀
setClientIdSource(() => settings().driveClientId ?? '');
