/** 설정(키 제외). localStorage에 둠 */
import type { Settings } from '../types';
import { local } from './safeStorage';

const KEY = 'seteuk.settings';

export const DEFAULT_SETTINGS: Settings = {
  remember: false,
  modelWrite: 'claude-sonnet-5-5',
  modelLight: 'claude-haiku-5-5',
  geminiWrite: '',
  geminiLight: '',
  targetBytes: 750,
  maskDefault: true,
  schoolNames: [],
  festivalNames: [],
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
    targetBytes:
      typeof saved.targetBytes === 'number' && saved.targetBytes >= 150 && saved.targetBytes <= 1500
        ? Math.round(saved.targetBytes)
        : DEFAULT_SETTINGS.targetBytes,
    maskDefault: saved.maskDefault !== false,
    schoolNames: list(saved.schoolNames),
    festivalNames: list(saved.festivalNames),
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
