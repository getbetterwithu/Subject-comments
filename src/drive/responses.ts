/**
 * 구글 설문 응답 시트를 주소로 읽기(Sheets API v4, 읽기만, fetch만 씀).
 * 주소에 시트 번호(gid)가 있으면 그 시트, 없으면 첫 시트(구글 설문이 만든 응답 시트는 첫 시트에 응답이 쌓임).
 * 읽은 표는 파일 올리기와 같은 길(tableFromRows → detectSurvey)로 들어감. 키·토큰은 남기지 않음.
 */
import type { SheetTable } from '../survey/types';
import { tableFromRows } from '../survey/parse';
import { SHEETS_API } from './config';
import { DriveError } from './errors';
import type { SheetsClient } from './sheets';

export interface SheetAddress {
  id: string;
  /** 주소의 #gid= 시트 번호. 없으면 null */
  gid: number | null;
}

/** 스프레드시트 주소 → ID와 시트 번호. 구글 스프레드시트 주소가 아니면 null */
export function parseSheetAddress(input: string): SheetAddress | null {
  const t = input.trim();
  const m = /^https:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]{20,})/.exec(t);
  if (!m) return null;
  const gid = /[#?&]gid=(\d+)/.exec(t);
  return { id: m[1]!, gid: gid ? Number(gid[1]) : null };
}

export const NOT_SHEET_ADDRESS = '구글 스프레드시트 주소가 아닙니다. 응답 시트를 열고 주소창의 주소를 그대로 붙여 넣어 주세요.';

async function get<T>(c: SheetsClient, path: string): Promise<T> {
  const token = await c.token();
  let res: Awaited<ReturnType<SheetsClient['fetch']>>;
  try {
    res = await c.fetch(`${SHEETS_API}${path}`, { method: 'GET', headers: { Authorization: `Bearer ${token}` } });
  } catch {
    throw new DriveError('network', '구글에 연결하지 못했습니다.');
  }
  if (res.ok) return (await res.json()) as T;
  if (res.status === 401) throw new DriveError('auth', '구글 로그인이 끝났습니다. 다시 눌러 주세요.', 401);
  if (res.status === 403)
    throw new DriveError('forbidden', '이 시트를 열 수 없습니다. 시트를 볼 수 있는 구글 계정으로 로그인했는지, 로그인할 때 「스프레드시트 보기」를 허용했는지 확인해 주세요.', 403);
  if (res.status === 404) throw new DriveError('notFound', '스프레드시트를 찾지 못했습니다. 주소를 확인해 주세요.', 404);
  throw new DriveError('unknown', `시트를 읽지 못했습니다(${res.status}).`, res.status);
}

export interface ReadSheet {
  /** 화면에 보일 이름(「파일 제목 (구글 시트)」) */
  name: string;
  table: SheetTable;
}

/** 응답 시트를 읽어 시트 표로. 주소에 gid가 있으면 그 시트, 없으면 첫 시트 */
export async function readResponseSheet(c: SheetsClient, address: string): Promise<ReadSheet> {
  const ref = parseSheetAddress(address);
  if (!ref) throw new DriveError('unknown', NOT_SHEET_ADDRESS);
  const base = `/${encodeURIComponent(ref.id)}`;
  const meta = (await get<{ properties?: { title?: unknown }; sheets?: { properties?: { sheetId?: unknown; title?: unknown } }[] }>(
    c,
    `${base}?fields=${encodeURIComponent('properties.title,sheets.properties(sheetId,title)')}`,
  )) ?? {};
  const sheets = (meta.sheets ?? []).map((x) => x.properties ?? {});
  const sheet = (ref.gid === null ? undefined : sheets.find((x) => x.sheetId === ref.gid)) ?? sheets[0];
  if (!sheet || typeof sheet.title !== 'string') throw new DriveError('unknown', '시트 안에 표를 찾지 못했습니다.');
  const range = encodeURIComponent(`'${sheet.title.replaceAll("'", "''")}'`);
  const got = (await get<{ values?: unknown }>(c, `${base}/values/${range}?majorDimension=ROWS&valueRenderOption=FORMATTED_VALUE`)) ?? {};
  const values = Array.isArray(got.values) ? got.values : [];
  const rows = values.map((r) => (Array.isArray(r) ? r.map((x) => (x === null || x === undefined ? '' : String(x))) : []));
  const names = sheets.map((x) => (typeof x.title === 'string' ? x.title : '')).filter(Boolean);
  const title = typeof meta.properties?.title === 'string' && meta.properties.title.trim() ? meta.properties.title.trim().slice(0, 150) : '응답 시트';
  return { name: `${title} (구글 시트)`, table: tableFromRows(rows, sheet.title, names.length ? names : [sheet.title]) };
}
