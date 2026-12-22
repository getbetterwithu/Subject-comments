import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Survey } from '../ai/knowledge';
import { FileError } from './files';
import { formItems } from './survey';

// 구글 설문 만들기(Forms API v1)와 응답 시트 읽기(Sheets API v4). fetch만 씀.
// 토큰은 선생님 화면이 구글 로그인 창에서 받아 요청마다 넘겨 줌. 이 서버는 토큰을 저장하거나 기록하지 않음.
// 클라이언트 ID는 비밀값이 아니며 환경변수 HAENGTEUK_GOOGLE_CLIENT_ID나 자료 폴더의 google.json에서 읽음.

export const FORMS_API = 'https://forms.googleapis.com/v1/forms';
export const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets';
/** 필요한 최소 권한. 설문 만들기와 시트 읽기를 따로 받음 */
export const GOOGLE_SCOPES = {
  form: 'https://www.googleapis.com/auth/forms.body',
  sheet: 'https://www.googleapis.com/auth/spreadsheets.readonly',
} as const;

export type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

/** 선생님에게 그대로 보일 실패 */
export class GoogleError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/* ───── 클라이언트 ID ───── */

const CLIENT_ID = /^[\w.-]{10,200}\.apps\.googleusercontent\.com$/;
export const isClientId = (v: unknown): v is string => typeof v === 'string' && CLIENT_ID.test(v.trim());

/** 환경변수가 먼저, 없으면 자료 폴더에 저장한 값. 없으면 빈 글 */
export function readClientId(root: string, env: NodeJS.ProcessEnv = process.env): string {
  const fromEnv = (env.HAENGTEUK_GOOGLE_CLIENT_ID ?? '').trim();
  if (isClientId(fromEnv)) return fromEnv;
  const file = join(root, 'google.json');
  if (!existsSync(file)) return '';
  try {
    const { clientId } = JSON.parse(readFileSync(file, 'utf8')) as { clientId?: unknown };
    return isClientId(clientId) ? clientId.trim() : '';
  } catch {
    return '';
  }
}

export function saveClientId(root: string, clientId: string): void {
  writeFileSync(join(root, 'google.json'), JSON.stringify({ clientId: clientId.trim() }), { encoding: 'utf8', mode: 0o600 });
}

/** 화면이 받은 토큰. 모양만 보고 그대로 씀 */
export function tokenIn(v: unknown): string {
  if (typeof v !== 'string' || !/^[\w.~+/=-]{20,4096}$/.test(v)) throw new GoogleError(401, '구글 로그인을 마치지 못했습니다. 단추를 다시 눌러 주세요.');
  return v;
}

/* ───── 부르기 ───── */

type Kind = 'form' | 'sheet';

function failMessage(kind: Kind, status: number): string {
  const what = kind === 'form' ? '설문을 만들' : '응답 시트를 읽을';
  if (status === 401) return '구글 로그인이 끝났습니다. 단추를 다시 눌러 주세요.';
  if (status === 403) {
    return kind === 'form'
      ? '설문을 만들 권한이 없습니다. 구글 권한 창에서 허용을 눌렀는지 확인해 주세요.'
      : '이 시트를 읽을 권한이 없습니다. 선생님 계정에 있는 응답 시트인지, 권한 창에서 허용을 눌렀는지 확인해 주세요.';
  }
  if (status === 404) return kind === 'form' ? '만든 설문을 다시 찾지 못했습니다.' : '시트를 찾지 못했습니다. 주소를 확인해 주세요.';
  if (status === 429) return '구글이 요청을 잠시 막았습니다. 조금 뒤에 다시 해 주세요.';
  if (status >= 500) return `구글 쪽 문제로 ${what}지 못했습니다. 조금 뒤에 다시 해 주세요.`;
  return `${what}지 못했습니다(${status}). 조금 뒤에 다시 해 주세요.`;
}

async function call(fetchImpl: FetchLike, kind: Kind, token: string, method: string, url: string, body?: unknown): Promise<unknown> {
  let res: Awaited<ReturnType<FetchLike>>;
  try {
    res = await fetchImpl(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new GoogleError(502, '구글에 연결하지 못했습니다. 인터넷을 확인한 뒤 다시 해 주세요.');
  }
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  // 구글의 오류 글은 옮기지 않음(토큰·주소가 섞일 수 있음)
  if (!res.ok) throw new GoogleError(res.status === 401 ? 401 : 502, failMessage(kind, res.status));
  return json;
}

/* ───── 설문 만들기 ───── */

interface TextItemRequest {
  createItem: {
    item: { title: string; questionItem: { question: { required: boolean; textQuestion: { paragraph: boolean } } } };
    location: { index: 0 };
  };
}
interface InfoRequest {
  updateFormInfo: { info: { description: string }; updateMask: 'description' };
}

export interface FormPlan {
  createUrl: string;
  createBody: { info: { title: string; documentTitle: string } };
  batchBody: { requests: (InfoRequest | TextItemRequest)[] };
  publishBody: { publishSettings: { publishState: { isPublished: true; isAcceptingResponses: true } }; updateMask: 'publishState' };
  batchUrl(formId: string): string;
  publishUrl(formId: string): string;
}

/**
 * 빈 설문 → 안내문·문항 → 게시(응답 받기). 문항 아래 보조설명은 넣지 않음.
 * 빈 설문에 맨 앞(위치 0)으로 끼워 넣으므로, 보일 차례의 거꾸로 넣어 학번이 맨 위에 오게 함.
 */
export function buildFormPlan(s: Survey, className: string): FormPlan {
  const items = formItems(s).map((q): TextItemRequest => ({
    createItem: {
      item: { title: q.title, questionItem: { question: { required: q.required, textQuestion: { paragraph: q.paragraph } } } },
      location: { index: 0 },
    },
  }));
  const requests: FormPlan['batchBody']['requests'] = [];
  if (s.notice.trim()) requests.push({ updateFormInfo: { info: { description: s.notice.trim() }, updateMask: 'description' } });
  requests.push(...items.reverse());
  return {
    createUrl: `${FORMS_API}?unpublished=true`,
    createBody: { info: { title: s.title, documentTitle: `${className} ${s.title}` } },
    batchBody: { requests },
    publishBody: { publishSettings: { publishState: { isPublished: true, isAcceptingResponses: true } }, updateMask: 'publishState' },
    batchUrl: (id) => `${FORMS_API}/${encodeURIComponent(id)}:batchUpdate`,
    publishUrl: (id) => `${FORMS_API}/${encodeURIComponent(id)}:setPublishSettings`,
  };
}

export interface MadeForm {
  formId: string;
  /** 학생에게 보낼 주소 */
  responderUrl: string;
  /** 선생님이 고치는 주소 */
  editUrl: string;
}

const editUrlOf = (id: string): string => `https://docs.google.com/forms/d/${encodeURIComponent(id)}/edit`;

/** 선생님 드라이브에 설문을 만듦. 도중에 실패하면 이미 생긴 설문 주소를 함께 알림 */
export async function createForm(s: Survey, className: string, token: string, fetchImpl: FetchLike): Promise<MadeForm> {
  const plan = buildFormPlan(s, className);
  const made = ((await call(fetchImpl, 'form', token, 'POST', plan.createUrl, plan.createBody)) ?? {}) as { formId?: unknown; responderUri?: unknown };
  const formId = typeof made.formId === 'string' ? made.formId.trim() : '';
  if (!formId) throw new GoogleError(502, '구글이 설문 번호를 돌려주지 않았습니다. 드라이브에 빈 설문이 생겼는지 확인해 주세요.');
  const editUrl = editUrlOf(formId);
  try {
    await call(fetchImpl, 'form', token, 'POST', plan.batchUrl(formId), plan.batchBody);
  } catch (e) {
    throw new GoogleError(502, `${e instanceof GoogleError ? e.message : ''} 제목만 있는 설문이 드라이브에 생겼습니다. 쓰지 않으면 지워 주세요: ${editUrl}`.trim());
  }
  try {
    await call(fetchImpl, 'form', token, 'POST', plan.publishUrl(formId), plan.publishBody);
  } catch (e) {
    throw new GoogleError(502, `${e instanceof GoogleError ? e.message : ''} 문항은 들어갔지만 아직 응답을 받지 않습니다. 이 주소에서 설문을 열어 「게시」를 눌러 주세요: ${editUrl}`.trim());
  }
  const responderUrl = typeof made.responderUri === 'string' && made.responderUri.startsWith('https://') ? made.responderUri : `https://docs.google.com/forms/d/${encodeURIComponent(formId)}/viewform`;
  return { formId, responderUrl, editUrl };
}

/* ───── 응답 시트 읽기 ───── */

/** 스프레드시트 주소에서 ID와 시트 번호(gid). 주소가 아니면 null */
export function parseSheetUrl(input: string): { id: string; gid: number | null } | null {
  const t = input.trim();
  const m = /^https:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]{20,})/.exec(t);
  if (!m) return null;
  const gid = /[#?&]gid=(\d+)/.exec(t);
  return { id: m[1]!, gid: gid ? Number(gid[1]) : null };
}

/** 응답 시트의 표(첫 줄이 제목)와 파일 이름. 주소에 gid가 있으면 그 시트, 없으면 첫 시트 */
export async function readSheet(address: string, token: string, fetchImpl: FetchLike): Promise<{ name: string; table: string[][] }> {
  const ref = parseSheetUrl(address);
  if (!ref) throw new FileError('구글 스프레드시트 주소가 아닙니다. 응답 시트를 열고 주소창의 주소를 그대로 붙여 넣어 주세요.');
  const base = `${SHEETS_API}/${encodeURIComponent(ref.id)}`;
  const meta = ((await call(fetchImpl, 'sheet', token, 'GET', `${base}?fields=${encodeURIComponent('properties.title,sheets.properties(sheetId,title)')}`)) ?? {}) as {
    properties?: { title?: unknown };
    sheets?: { properties?: { sheetId?: unknown; title?: unknown } }[];
  };
  const sheets = (meta.sheets ?? []).map((x) => x.properties ?? {});
  const sheet = (ref.gid === null ? undefined : sheets.find((x) => x.sheetId === ref.gid)) ?? sheets[0];
  if (!sheet || typeof sheet.title !== 'string') throw new FileError('시트 안에 표를 찾지 못했습니다.');
  const range = encodeURIComponent(`'${sheet.title.replaceAll("'", "''")}'`);
  const got = ((await call(fetchImpl, 'sheet', token, 'GET', `${base}/values/${range}?majorDimension=ROWS&valueRenderOption=FORMATTED_VALUE`)) ?? {}) as { values?: unknown };
  const values = Array.isArray(got.values) ? got.values : [];
  const table = values
    .map((r) => (Array.isArray(r) ? r.map((c) => (c === null || c === undefined ? '' : String(c)).trim()) : []))
    .filter((r) => r.some(Boolean));
  const title = typeof meta.properties?.title === 'string' ? meta.properties.title.slice(0, 150) : '응답 시트';
  return { name: `${title} (구글 시트)`, table };
}
