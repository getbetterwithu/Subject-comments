/**
 * 「드라이브에 저장」과 「드라이브에서 이어 하기」 흐름. 단추는 메인이 붙임.
 * 실패하면 선생님이 읽을 한 줄을 message로 가진 Error를 던짐.
 */
import {
  requestToken as realRequestToken,
  forgetToken,
  createSpreadsheet,
  humanSheetFor,
  saveToSpreadsheet,
  loadLatest,
  parseSpreadsheetId,
  spreadsheetUrl,
  spreadsheetTitle,
  rememberSpreadsheet,
  rememberedSpreadsheet,
  readResponseSheet,
  parseSheetAddress,
  NOT_SHEET_ADDRESS,
  SHEETS_READ_SCOPE,
  DriveError,
  type ReadSheet,
  type DriveToken,
  type FetchLike,
  type SheetsClient,
  type SpreadsheetRef,
} from '../drive';
import { copyOf } from './copy';
import { listKeys } from './keyStore';
import { state, importJson, currentSession, FormatError } from './store';
import { isDemo } from './jobs';
import { OLD_MAIN } from './jobStore';
import type { AppState } from '../types';
import { settings } from './settings';

export interface DriveFlowDeps {
  fetch?: FetchLike;
  requestToken?: () => Promise<DriveToken>;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  now?: Date;
}

export interface DriveSaved {
  title?: string;
  url: string;
  savedAt: string;
  /** 이번에 새 스프레드시트를 만들었는지 */
  created: boolean;
}

export interface DriveLoaded {
  url: string;
  savedAt: string;
}

function client(deps: DriveFlowDeps, need: readonly string[] = []): SheetsClient {
  const get = deps.requestToken ?? (() => realRequestToken(undefined, undefined, need));
  const f: FetchLike = deps.fetch ?? ((u, i) => fetch(u, i) as unknown as ReturnType<FetchLike>);
  return { fetch: f, token: async () => (await get()).accessToken };
}

/** 401(로그인 끝남)이면 토큰을 버리고 한 번 더 */
async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof DriveError && e.kind === 'auth') {
      forgetToken();
      return fn();
    }
    throw e;
  }
}

/** 오류를 선생님이 읽을 한 줄로 */
function plain(e: unknown, fallback: string): Error {
  if (e instanceof DriveError) return new Error(e.message);
  if (e instanceof FormatError) return new Error('이 스프레드시트의 저장 기록을 읽을 수 없습니다.');
  return new Error(fallback);
}

/** 작업마다 스프레드시트를 따로 기억함(다른 작업의 파일에 덮어쓰지 않게) */
function jobStorage(id: string, base: DriveFlowDeps['storage'] = localStorage): NonNullable<DriveFlowDeps['storage']> {
  return {
    getItem(key) {
      const mine = base.getItem(`${key}:${id}`);
      if (mine || id !== OLD_MAIN) return mine;
      // 작업이 하나뿐이던 때 기억한 파일은 그때의 작업 것
      const old = base.getItem(key);
      return old?.includes('"job":') ? null : old;
    },
    setItem(key, value) {
      base.setItem(`${key}:${id}`, value);
      base.setItem(key, JSON.stringify({ ...(JSON.parse(value) as object), job: id }));
    },
    removeItem: (key) => base.removeItem(`${key}:${id}`),
  };
}

function sheetTitle(s: AppState): string {
  const subjName = s.works.subj.survey?.title.trim();
  const clubName = s.works.club.survey?.title.trim();
  if (!s.works.subj.survey && (s.works.club.survey || s.tab === 'club')) {
    const c = copyOf('club');
    return `${clubName || c.defaultTitle} ${c.driveTitleSuffix}`;
  }
  const names = [subjName, clubName].filter(Boolean);
  return `${names.join('·') || copyOf('subj').recordShort} ${copyOf('subj').driveTitleSuffix}`;
}

/**
 * 드라이브에 저장: 로그인 → 처음이면 스프레드시트 만들기 → 사람용 표 바꾸고 기록 한 줄 더함.
 * 기억한 스프레드시트가 지워졌거나 열 수 없으면 새로 만들어 저장.
 */
export async function saveToDrive(deps: DriveFlowDeps = {}): Promise<DriveSaved> {
  if (isDemo()) throw new Error('체험 자료는 드라이브에 저장하지 않습니다.');
  const c = client(deps);
  const secrets = listKeys().map((k) => k.value);
  // 로그인을 기다리는 동안 다른 작업을 열어도 단추를 누른 작업을 그 작업의 파일에 저장
  const s = state();
  const storage = jobStorage(currentSession().id, deps.storage);
  try {
    return await withRetry(async () => {
      let ref: SpreadsheetRef | null = rememberedSpreadsheet(storage);
      let created = false;
      const save = (r: SpreadsheetRef) => saveToSpreadsheet(c, r.spreadsheetId, s, { secrets, now: deps.now });
      if (ref) {
        try {
          const r = await save(ref);
          const title = await spreadsheetTitle(c, ref.spreadsheetId).catch(() => undefined);
          return { url: ref.url, savedAt: r.savedAt, created, title };
        } catch (e) {
          if (!(e instanceof DriveError && (e.kind === 'notFound' || e.kind === 'forbidden'))) throw e;
          ref = null;
        }
      }
      ref = await createSpreadsheet(c, sheetTitle(s), humanSheetFor(s));
      created = true;
      rememberSpreadsheet(ref, storage);
      const r = await save(ref);
      return { url: ref.url, savedAt: r.savedAt, created, title: sheetTitle(s) };
    });
  } catch (e) {
    throw plain(e, '드라이브에 저장하지 못했습니다.');
  }
}

/**
 * 드라이브에서 이어 하기: 스프레드시트 주소 → 마지막 기록 → 지금 작업으로 바꿈 → 다음 저장도 그 파일에.
 * 읽기에 실패하면 지금 작업은 그대로.
 */
export async function continueFromDrive(address: string, deps: DriveFlowDeps = {}): Promise<DriveLoaded> {
  const id = parseSpreadsheetId(address);
  if (!id) throw new Error('스프레드시트 주소를 확인해 주세요.');
  const c = client(deps);
  try {
    const latest = await withRetry(() => loadLatest(c, id));
    importJson(latest.json, settings().maskDefault);
    const ref = { spreadsheetId: id, url: spreadsheetUrl(id) };
    rememberSpreadsheet(ref, jobStorage(currentSession().id, deps.storage));
    return { url: ref.url, savedAt: latest.savedAt };
  } catch (e) {
    throw plain(e, '드라이브에서 불러오지 못했습니다.');
  }
}

/**
 * 응답 시트 주소로 응답 읽기: 로그인(처음이면 「스프레드시트 보기」 권한을 더 청함) → 시트 표.
 * 단추를 누른 그 자리에서 불러야 로그인 창이 막히지 않음. 작업은 바꾸지 않음(올리기 화면이 넣음)
 */
export async function readSheetResponses(address: string, deps: DriveFlowDeps = {}): Promise<ReadSheet> {
  if (!parseSheetAddress(address)) throw new Error(NOT_SHEET_ADDRESS);
  const c = client(deps, [SHEETS_READ_SCOPE]);
  try {
    return await withRetry(() => readResponseSheet(c, address));
  } catch (e) {
    throw plain(e, '응답 시트를 읽지 못했습니다.');
  }
}
