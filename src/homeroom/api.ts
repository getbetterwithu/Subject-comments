/**
 * 종합의견 화면이 서버(같은 4780 서버의 /api/hr/...)를 부르는 곳. 옛 web/app.js 맨 앞 api 부분을 옮김.
 * 반 자료는 서버의 반 파일에만 있고 화면은 받은 값을 그릴 뿐이다(세특 store.ts·IndexedDB를 쓰지 않음).
 * 모든 길(src/homeroom/server/app.ts의 routes)을 하나씩 옮겨 두었으므로 화면은 여기만 부른다.
 */
import type { Survey, TonePair } from './ai/knowledge';
import type { AiId, AiStatusView } from './ai/link';
import type { MadeForm } from './server/google';
import type { classCard, classView, exportView, Settings, studentView, summaryView } from './server/model';
import type { formItems, SCRIPT_STEPS } from './server/survey';
import { HR_PREFIX } from './paths';

/* ───── 받는 모양 ───── */

export type ClassCard = ReturnType<typeof classCard>;
/** 반 전체. 바꾸는 요청은 대개 이것을 돌려줌 */
export type ClassView = ReturnType<typeof classView> & { formItems: ReturnType<typeof formItems> };
export type Summary = ReturnType<typeof summaryView>;
export type StudentView = ReturnType<typeof studentView>;
/** 학생 하나를 바꾼 뒤의 답 */
export interface StudentReply { student: StudentView; summary: Summary }
export type ExportView = ReturnType<typeof exportView>;
/**
 * 근거 약함 표시. 서버(갈래 D)가 학생 요약 줄에 weak, 초안 결과에 weak·weakReasons를 실음.
 * 이 칸이 없는 서버 답도 읽을 수 있게 선택 칸으로 둠(화면은 없으면 fewAnswers로 미룸)
 */
export interface WeakMark { weak?: boolean; weakReasons?: string[] }
export interface UploadNote { students: number; answered: number; notices: unknown[] }
export interface AppInfo { app: 'haengteuk'; competencies: readonly string[]; tonePairs: TonePair[]; dataDir: string }

/** 화면에 그대로 보일 실패. code: 서버가 붙인 종류(already-uploaded, no-ai, old-running 등) */
export class HrError extends Error {
  readonly name = 'HrError';
  constructor(message: string, readonly status: number, readonly code: string) {
    super(message);
  }
}

/* ───── 부르기 ───── */

interface Opts { method?: string; body?: unknown; raw?: Blob }

const c = (id: string): string => `${HR_PREFIX}/classes/${encodeURIComponent(id)}`;
const s = (id: string, sid: string): string => `${c(id)}/students/${encodeURIComponent(sid)}`;

async function call<T>(path: string, o: Opts = {}): Promise<T> {
  const headers: Record<string, string> = {};
  let body: BodyInit | undefined;
  if (o.raw) {
    headers['Content-Type'] = 'application/octet-stream';
    body = o.raw;
  } else if (o.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(o.body);
  }
  let res: Response;
  try {
    res = await fetch(path, { method: o.method ?? 'GET', headers, body });
  } catch {
    throw new HrError('작성기 서버와 이어지지 않았습니다. 바탕화면 아이콘으로 다시 켜 주세요.', 0, 'offline');
  }
  const json = (res.headers.get('content-type') ?? '').includes('application/json');
  const data: unknown = json ? await res.json().catch(() => null) : await res.text().catch(() => '');
  if (!res.ok) {
    const err = (data as { error?: { code?: unknown; message?: unknown } } | null)?.error;
    const message = typeof err?.message === 'string' && err.message ? err.message : `서버 요청에 실패했습니다. (상태 ${res.status})`;
    throw new HrError(message, res.status, typeof err?.code === 'string' ? err.code : '');
  }
  return data as T;
}

export const hrApi = {
  /* 앱·AI. AI 고르기는 세특과 같은 것을 씀(대문에서 확인) */
  getApp: () => call<AppInfo>(`${HR_PREFIX}/app`),
  getAi: (refresh = false) => call<AiStatusView>(`${HR_PREFIX}/ai${refresh ? '?refresh=1' : ''}`),
  chooseAi: (id: AiId) => call<AiStatusView>(`${HR_PREFIX}/ai`, { method: 'POST', body: { id } }),
  loginAi: (id: AiId) => call<AiStatusView>(`${HR_PREFIX}/ai/login`, { method: 'POST', body: { id } }),

  /* 반(1단계: 학년·반) */
  getClasses: () => call<{ classes: ClassCard[] }>(`${HR_PREFIX}/classes`),
  createClass: (settings: Partial<Settings>) => call<ClassView>(`${HR_PREFIX}/classes`, { method: 'POST', body: settings }),
  getClass: (id: string) => call<ClassView>(c(id)),
  patchClass: (id: string, partial: Partial<Settings>) => call<ClassView>(c(id), { method: 'PATCH', body: partial }),

  /* 설문 만들기(1단계) */
  putSurvey: (id: string, survey: Survey) => call<ClassView>(`${c(id)}/survey`, { method: 'PUT', body: survey }),
  getSurveyScript: (id: string) => call<{ script: string; steps: typeof SCRIPT_STEPS }>(`${c(id)}/survey/script`),
  getGoogle: () => call<{ clientId: string; scopes: string[] }>(`${HR_PREFIX}/google`),
  putGoogle: (clientId: string) => call<{ clientId: string; scopes: string[] }>(`${HR_PREFIX}/google`, { method: 'PUT', body: { clientId } }),
  /** 만든 설문은 반 파일의 form 칸에 남고, 반 전체(ClassView)를 함께 돌려받음 */
  makeGoogleForm: (id: string, token: string) => call<ClassView & { form: MadeForm }>(`${c(id)}/survey/google`, { method: 'POST', body: { token } }),

  /* 응답 올리기(1단계). 이미 올린 반이면 replace 없이 부를 때 code 'already-uploaded'로 막힘 */
  uploadResponses: (id: string, file: File, replace = false) =>
    call<ClassView & { upload: UploadNote }>(`${c(id)}/responses?name=${encodeURIComponent(file.name)}${replace ? '&replace=1' : ''}`, { method: 'POST', raw: file }),
  uploadSheet: (id: string, url: string, token: string, replace = false) =>
    call<ClassView & { upload: UploadNote }>(`${c(id)}/responses/sheet`, { method: 'POST', body: { url, token, replace } }),
  /** 이름처럼 보이는 말: 가리기(mask) 또는 이름 아님(not-name) */
  decideName: (id: string, sid: string, p: { itemId: string; text: string; action: 'mask' | 'not-name' }) =>
    call<StudentReply>(`${s(id, sid)}/names`, { method: 'POST', body: p }),

  /* 2단계: 생활역량 순서. order가 null이면 응답 많은 순으로 되돌림 */
  putRanks: (id: string, order: string[] | null, cutoff: number) => call<ClassView>(`${c(id)}/ranks`, { method: 'PUT', body: { order, cutoff } }),

  /* 2단계: 표현 정하기 */
  putTone: (id: string, p: { picks?: Record<string, 'a' | 'b'>; sample?: string; confirmed?: boolean }) => call<ClassView>(`${c(id)}/tone`, { method: 'PUT', body: p }),
  rewriteTone: (id: string, note: string, sample: string) => call<{ sample: string }>(`${c(id)}/tone/rewrite`, { method: 'POST', body: { note, sample } }),

  /* 2단계: 항목·메모 */
  getSummary: (id: string) => call<{ summary: Summary }>(`${c(id)}/summary`),
  getStudent: (id: string, sid: string) => call<StudentReply>(s(id, sid)),
  /** selected: 고른 칸 id(null이면 처음 고른 대로). existingText: 이미 적은 다른 학기 글(옛 화면용. 서버는 받아 두기만 하고 분량에 넣지 않음) */
  patchStudent: (id: string, sid: string, p: { selected?: string[] | null; memo?: string; existingText?: string; freeCompetency?: string }) =>
    call<StudentReply>(s(id, sid), { method: 'PATCH', body: p }),
  putStudentItem: (id: string, sid: string, itemId: string, text: string) =>
    call<StudentReply>(`${s(id, sid)}/items/${encodeURIComponent(itemId)}`, { method: 'PUT', body: { text } }),

  /* 2단계: 초안·내보내기. 학생을 고르지 않으면 반 전체(이미 지금 재료로 쓴 글은 덮지 않음). fresh면 실패한 학생은 다시 부르지 않음. forceStyle이면 순서·표현 변경 전 미수정 초안만 다시 씀 */
  postDrafts: (id: string, studentIds?: string[], fresh = false, forceStyle = false) =>
    call<{ started: number; summary: Summary }>(`${c(id)}/drafts`, { method: 'POST', body: { ...(studentIds ? { studentIds } : {}), ...(fresh ? { fresh: true } : {}), ...(forceStyle ? { forceStyle: true } : {}) } }),
  putDraft: (id: string, sid: string, text: string) => call<StudentReply>(`${s(id, sid)}/draft`, { method: 'PUT', body: { text } }),
  restoreDraft: (id: string, sid: string) => call<StudentReply>(`${s(id, sid)}/draft/restore`, { method: 'POST' }),
  resolveOverlap: (id: string, sid: string, sentence: number) => call<StudentReply>(`${s(id, sid)}/draft/overlap`, { method: 'POST', body: { sentence } }),
  dismissProblem: (id: string, sid: string, key: string, dismissed: boolean) =>
    call<StudentReply>(`${s(id, sid)}/draft/dismiss`, { method: 'POST', body: { key, dismissed } }),
  /** text가 null이면 「읽고 확인함」을 풂 */
  checkDraft: (id: string, sid: string, text: string | null) => call<StudentReply>(`${s(id, sid)}/draft/check`, { method: 'POST', body: { text } }),
  getExportPreview: (id: string) => call<ExportView>(`${c(id)}/export`),
  /** 내려받기 주소(a href로 엶) */
  exportCsvUrl: (id: string) => `${c(id)}/export.csv`,
};
