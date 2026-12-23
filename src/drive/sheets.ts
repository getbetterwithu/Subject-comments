/**
 * 구글 스프레드시트에 작업 저장·이어 하기(Sheets API v4, fetch만 씀).
 * - 첫 시트 「세특」(동아리만 있는 작업으로 새로 만들면 「동아리」): 사람이 보는 표(학번·이름·최종 세특·상태). 저장할 때마다 최신으로 바꿈
 * - 숨긴 시트 「기록」: 저장마다 한 줄씩 쌓음(A 저장 시각, B 조각 수, C부터 작업 JSON 조각)
 *   한 칸에 5만 자까지만 들어가므로 JSON을 조각 내어 옆 칸에 나눠 넣음
 * 키·토큰은 넣지 않음.
 */
import type { AppState, Tab, Work } from '../types';
import { sanitizeStateForSave } from '../app/leakSanitize';
import { SHEETS_API } from './config';
import { DriveError } from './errors';

export const HUMAN_SHEET = '세특';
export const CLUB_HUMAN_SHEET = '동아리';
export const LOG_SHEET = '기록';
export const HUMAN_HEAD = ['학번', '이름', '최종 세특', '상태'] as const;
export const CLUB_HUMAN_HEAD = ['학번', '이름', '최종 특기사항', '상태'] as const;
/** 한 칸에 넣는 JSON 글자 수(구글 한도 50,000보다 작게) */
export const CHUNK = 45000;

export type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  text(): Promise<string>;
}>;

export interface SheetsClient {
  fetch: FetchLike;
  /** 부를 때마다 쓸 토큰(만료되면 새로 받는 쪽은 부르는 쪽 몫) */
  token(): Promise<string> | string;
}

export interface SpreadsheetRef {
  spreadsheetId: string;
  url: string;
}

const enc = (s: string) => encodeURIComponent(s);
const range = (sheet: string, a1: string) => enc(`'${sheet}'!${a1}`);

async function call<T>(c: SheetsClient, method: string, path: string, body?: unknown): Promise<T> {
  const token = await c.token();
  let res: Awaited<ReturnType<FetchLike>>;
  try {
    res = await c.fetch(`${SHEETS_API}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new DriveError('network', '구글에 연결하지 못했습니다.');
  }
  if (res.ok) return (await res.json()) as T;
  if (res.status === 401) throw new DriveError('auth', '구글 로그인이 끝났습니다. 다시 로그인해 주세요.', 401);
  if (res.status === 403) throw new DriveError('forbidden', '이 앱으로 만든 스프레드시트만 열 수 있습니다.', 403);
  if (res.status === 404) throw new DriveError('notFound', '스프레드시트를 찾지 못했습니다.', 404);
  throw new DriveError('unknown', `구글 저장에 실패했습니다(${res.status}).`, res.status);
}

/** 스프레드시트 주소나 ID → ID. 못 찾으면 null */
export function parseSpreadsheetId(input: string): string | null {
  const t = input.trim();
  const m = /\/spreadsheets\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]{20,})/.exec(t);
  if (m) return m[1];
  if (/^[a-zA-Z0-9_-]{25,}$/.test(t)) return t;
  return null;
}

export const spreadsheetUrl = (id: string): string => `https://docs.google.com/spreadsheets/d/${id}/edit`;

export async function spreadsheetTitle(c: SheetsClient, id: string): Promise<string> {
  const r = await call<{ properties: { title: string } }>(c, 'GET', `/${enc(id)}?fields=properties.title`);
  return r.properties.title;
}

/** 과목 설문 없이 동아리 탭으로 하는 작업이면 첫 시트 이름은 「동아리」 */
export function humanSheetFor(state: AppState): string {
  return !state.works.subj.survey && (state.works.club.survey || state.tab === 'club') ? CLUB_HUMAN_SHEET : HUMAN_SHEET;
}

/** 새 스프레드시트(첫 시트 humanSheet, 숨긴 시트 「기록」) */
export async function createSpreadsheet(c: SheetsClient, title: string, humanSheet: string = HUMAN_SHEET): Promise<SpreadsheetRef> {
  const r = await call<{ spreadsheetId: string; spreadsheetUrl?: string }>(c, 'POST', '', {
    properties: { title, locale: 'ko_KR' },
    sheets: [
      { properties: { sheetId: 0, title: humanSheet, index: 0, gridProperties: { frozenRowCount: 1 } } },
      { properties: { sheetId: 1, title: LOG_SHEET, index: 1, hidden: true } },
    ],
  });
  return { spreadsheetId: r.spreadsheetId, url: r.spreadsheetUrl ?? spreadsheetUrl(r.spreadsheetId) };
}

const TAB_NAME: Record<Tab, string> = { subj: '과목', club: '동아리' };

function workRows(w: Work): string[][] {
  const list = w.survey?.detected.students ?? [];
  return list.map((s) => {
    const st = w.students[String(s.row)];
    return [s.studentId, s.name, (st?.draft ?? '').trim(), st?.status ?? '대기'];
  });
}

/**
 * 사람용 표. 설문이 있는 탭만, 두 탭 모두 있으면 탭마다 「과목: 통합과학」 같은 머리 줄을 둠.
 * 숫자처럼 보이는 학번이 숫자로 바뀌지 않게 RAW로 넣음.
 */
export function humanRows(state: AppState): string[][] {
  const tabs = (['subj', 'club'] as Tab[]).filter((t) => state.works[t].survey);
  const head = tabs.length === 1 && tabs[0] === 'club' ? CLUB_HUMAN_HEAD : HUMAN_HEAD;
  const out: string[][] = [[...head]];
  for (const t of tabs) {
    const w = state.works[t];
    if (tabs.length > 1) {
      if (out.length > 1) out.push(['', '', '', '']);
      out.push([`${TAB_NAME[t]}: ${w.survey?.title.trim() || TAB_NAME[t]}`, '', '', '']);
    }
    out.push(...workRows(w));
  }
  return out;
}

/** 키·토큰처럼 보이는 이름의 칸을 빼고, 넘겨받은 비밀값 원문이 섞여 있으면 가림 */
export function stateJson(state: AppState, secrets: readonly string[] = []): string {
  let json = JSON.stringify(sanitizeStateForSave(state), (k, v) => (/^(api[-_]?key|keys?|access[-_]?token|token|secret|password)$/i.test(k) ? undefined : v));
  for (const s of secrets) {
    const t = s?.trim();
    if (t && t.length >= 8) json = json.split(t).join('[가림]');
  }
  return json;
}

function chunks(s: string, n = CHUNK): string[] {
  const out: string[] = [];
  for (let i = 0; i < s.length; i += n) out.push(s.slice(i, i + n));
  return out.length ? out : [''];
}

export interface SaveResult {
  savedAt: string;
  /** 사람용 표에 넣은 학생 줄 수 */
  rows: number;
  /** 기록 조각 수 */
  parts: number;
}

/**
 * 저장: 사람용 표를 최신으로 바꾸고, 기록 시트를 비운 뒤 최신 한 줄만 씀(예전 저장본이 구글 파일에 쌓이지 않게).
 * secrets: 혹시 섞였을 때 가릴 키 원문(부르는 쪽이 넣어 둔 키 목록을 넘김)
 */
export async function saveToSpreadsheet(
  c: SheetsClient,
  spreadsheetId: string,
  state: AppState,
  opts: { secrets?: readonly string[]; now?: Date } = {},
): Promise<SaveResult> {
  const savedAt = (opts.now ?? new Date()).toISOString();
  const id = enc(spreadsheetId);
  const rows = humanRows(state);
  // 첫 시트 이름은 만들 때 정해짐(예전 파일과 과목 작업은 「세특」). 지금 작업에 맞는 이름부터 쓰고, 그 시트가 없으면(400) 다른 이름
  const first = humanSheetFor(state);
  let sheet = first;
  try {
    await call(c, 'POST', `/${id}/values/${range(sheet, 'A:Z')}:clear`, {});
  } catch (e) {
    if (!(e instanceof DriveError && e.status === 400)) throw e;
    sheet = first === HUMAN_SHEET ? CLUB_HUMAN_SHEET : HUMAN_SHEET;
    await call(c, 'POST', `/${id}/values/${range(sheet, 'A:Z')}:clear`, {});
  }
  await call(c, 'PUT', `/${id}/values/${range(sheet, 'A1')}?valueInputOption=RAW`, { values: rows });
  const parts = chunks(stateJson(state, opts.secrets));
  // 시트 이름만 쓴 범위는 그 시트 전체(예전 방식으로 여러 줄 쌓인 파일도 한 번에 비움)
  await call(c, 'POST', `/${id}/values/${enc(`'${LOG_SHEET}'`)}:clear`, {});
  await call(c, 'PUT', `/${id}/values/${range(LOG_SHEET, 'A1')}?valueInputOption=RAW`, {
    values: [[savedAt, String(parts.length), ...parts]],
  });
  return { savedAt, rows: rows.length - 1, parts: parts.length };
}

/** 열 번호(0부터) → A, B, … Z, AA */
export function colName(i: number): string {
  let n = i;
  let s = '';
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

export interface LatestRecord {
  savedAt: string;
  /** 작업 JSON(store.importJson에 그대로 넘김) */
  json: string;
  /** 기록 줄 수 */
  count: number;
}

/**
 * 이어 하기: 기록 시트의 마지막 줄을 읽어 작업 JSON을 되살림.
 * 먼저 A열(저장 시각)만 읽어 마지막 줄을 찾고, 그 줄만 읽음. 지금은 저장할 때 한 줄만 남기지만,
 * 예전 방식으로 여러 줄 쌓인 파일도 마지막 줄을 읽음.
 */
export async function loadLatest(c: SheetsClient, spreadsheetId: string): Promise<LatestRecord> {
  const id = enc(spreadsheetId);
  let times: { values?: string[][] };
  try {
    times = await call<{ values?: string[][] }>(c, 'GET', `/${id}/values/${range(LOG_SHEET, 'A:A')}`);
  } catch (e) {
    // 기록 시트가 없는 스프레드시트는 400(범위를 못 읽음)
    if (e instanceof DriveError && e.status === 400) throw new DriveError('noRecord', '이 스프레드시트에는 저장 기록이 없습니다.', 400);
    throw e;
  }
  const col = times.values ?? [];
  let last = col.length - 1;
  while (last >= 0 && !(col[last]?.[0] ?? '').trim()) last--;
  if (last < 0) throw new DriveError('noRecord', '이 스프레드시트에는 저장 기록이 없습니다.');
  const rowNo = last + 1;
  const head = await call<{ values?: string[][] }>(c, 'GET', `/${id}/values/${range(LOG_SHEET, `A${rowNo}:B${rowNo}`)}`);
  const n = Number(head.values?.[0]?.[1]);
  if (!Number.isInteger(n) || n < 1) throw new DriveError('noRecord', '저장 기록의 형식이 다릅니다.');
  const body = await call<{ values?: string[][] }>(c, 'GET', `/${id}/values/${range(LOG_SHEET, `C${rowNo}:${colName(1 + n)}${rowNo}`)}`);
  const parts = body.values?.[0] ?? [];
  if (parts.length !== n) throw new DriveError('noRecord', '저장 기록 일부가 없습니다.');
  const json = parts.join('');
  try {
    const v = JSON.parse(json) as { app?: unknown };
    if (v?.app !== 'seteuk-studio') throw new Error();
  } catch {
    throw new DriveError('noRecord', '저장 기록의 형식이 다릅니다.');
  }
  return { savedAt: col[last][0], json, count: col.filter((r) => (r?.[0] ?? '').trim()).length };
}
