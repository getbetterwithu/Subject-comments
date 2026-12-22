/**
 * 종합의견 2단계 화면(생활역량 순서·표현 정하기·항목·메모·초안·내보내기)이 함께 쓰는 값.
 * 반 자료는 서버 반 파일에만 있고, 여기에는 받은 값을 잠깐 들고 있을 뿐이다(IndexedDB·세특 store를 쓰지 않음).
 * 1단계 화면(학년·반)이 반을 열 때 openHrClass(id)를 부르면 2단계 화면이 그 반을 그린다.
 * 반 값은 hr.cv 한 벌이 진실이다(session.ts의 hrView()도 이것을 읽음). hr.students는 학생 자세히를 잠깐 들고 있는 곳으로,
 * 요약(hr.cv.summary)의 그 학생 줄이 바뀌면 버리고 다시 받는다.
 */
import { hrApi, HrError, type AppInfo, type ClassView, type StudentReply, type StudentView } from '../api';
import { refresh } from '../../app/router';
import { state } from '../../app/store';
import { html, type Safe } from '../../app/ui';
import type { HrScreenId } from '../../types';

export type HrApi = typeof hrApi;

let api: HrApi = hrApi;
/** 서버 부르기. 시험에서는 setHrApi로 가짜를 끼움 */
export const hrCall = (): HrApi => api;
export function setHrApi(a: HrApi | null): void {
  api = a ?? hrApi;
}

export interface HrState {
  classId: string | null;
  cv: ClassView | null;
  app: AppInfo | null;
  /** 학생 id → 학생 자세히 */
  students: Map<string, StudentView>;
  /** 항목·메모 화면과 초안 화면에서 보고 있는 학생 */
  itemsStudent: string | null;
  draftsStudent: string | null;
  /** 반을 불러오지 못했을 때 보일 말 */
  loadError: string;
  /** 단추를 누른 뒤 실패한 말(화면 위에 한 줄) */
  error: string;
  /** 누른 단추 옆에 보일 실패. place는 단추 자리 이름(예: make:학생id, detail) */
  errorAt: { place: string; text: string } | null;
  /** 잠깐 보이는 안내 한 줄 */
  notice: string;
  /** 서버를 부르는 중인 일(같은 단추를 두 번 누르지 않게) */
  busy: string;
  /** 초안 화면에 들어와 남은 초안 만들기를 이미 시작했는지(다른 2단계 화면을 열면 풀림) */
  draftsAuto: boolean;
}

export const hr: HrState = {
  classId: null, cv: null, app: null, students: new Map(), itemsStudent: null, draftsStudent: null, loadError: '', error: '', errorAt: null, notice: '', busy: '', draftsAuto: false,
};

let loading: Promise<void> | null = null;
/** 학생 자세히를 받는 중·받지 못한 학생 */
const inFlight = new Set<string>();
const failed = new Set<string>();

/** 반을 엶(1단계 화면이 부름). 다른 반이면 들고 있던 값을 버림 */
export function openHrClass(id: string | null, cv?: ClassView): void {
  if (id !== hr.classId) {
    hr.students = new Map();
    hr.itemsStudent = null;
    hr.draftsStudent = null;
    hr.cv = null;
    // 241: 앞 반의 안내 줄(예: 초안을 만들기 시작했습니다)이 다른 반 화면에 따라오지 않게 비움
    hr.notice = '';
    failed.clear();
  }
  hr.classId = id;
  hr.draftsAuto = false;
  hr.loadError = '';
  hr.error = '';
  hr.errorAt = null;
  if (cv && cv.id === id) {
    hr.cv = cv;
    // 반 전체를 새로 받았으니 학생 자세히도 다시 받음
    hr.students = new Map();
  }
}

/** 시험용: 처음 상태로 */
export function resetHr(): void {
  openHrClass(null);
  hr.app = null;
  hr.notice = '';
  hr.busy = '';
  loading = null;
  failed.clear();
}

/** 열린 반과 앱 정보를 받아 둠. 이미 있으면 부르지 않음 */
export function loadHr(redraw: () => void): void {
  if (!hr.classId || (hr.cv && hr.app) || loading) return;
  const id = hr.classId;
  loading = (async () => {
    try {
      const [cv, app] = await Promise.all([hr.cv ? Promise.resolve(hr.cv) : api.getClass(id), hr.app ? Promise.resolve(hr.app) : api.getApp()]);
      if (hr.classId !== id) return;
      hr.cv = cv;
      hr.app = app;
    } catch (e) {
      hr.loadError = messageOf(e);
    } finally {
      loading = null;
      redraw();
    }
  })();
}

export const messageOf = (e: unknown): string => (e instanceof HrError || e instanceof Error) && e.message ? e.message : '서버 요청에 실패했습니다.';

const isClassView = (v: unknown): v is ClassView => !!v && typeof v === 'object' && 'ranks' in v && 'summary' in v && 'id' in v;
const isStudentReply = (v: unknown): v is StudentReply => !!v && typeof v === 'object' && 'student' in v && 'summary' in v;

type Row = ClassView['summary']['students'][number];
const rowKey = (r: Row | undefined): string => JSON.stringify(r ?? null);

/** 요약을 바꾸고, 줄이 바뀐 학생의 자세히는 버림(다음에 그릴 때 새로 받음) */
function setSummary(next: ClassView['summary']): void {
  if (!hr.cv) return;
  const before = new Map(hr.cv.summary.students.map((r) => [r.id, rowKey(r)]));
  for (const r of next.students) if (before.get(r.id) !== rowKey(r)) hr.students.delete(r.id);
  for (const sid of [...hr.students.keys()]) if (!next.students.some((r) => r.id === sid)) hr.students.delete(sid);
  hr.cv = { ...hr.cv, summary: next };
}

/** 서버 답을 들고 있는 값에 넣음(반 전체 또는 학생 하나) */
export function take(v: unknown): void {
  if (isClassView(v)) {
    if (v.id !== hr.classId) return;
    hr.cv = v;
    // 반 전체가 바뀌면(순서·문항 등) 학생 자세히도 다시 받음
    hr.students = new Map();
  } else if (isStudentReply(v)) {
    setSummary(v.summary);
    hr.students.set(v.student.id, v.student);
  } else if (v && typeof v === 'object' && 'summary' in v && hr.cv) {
    setSummary((v as { summary: ClassView['summary'] }).summary);
  }
}

/** 요약 줄과 학생 자세히가 어긋나면(초안 상태가 다르면) 자세히를 버림. 버렸으면 true */
export function dropIfStale(sid: string): boolean {
  const s = hr.students.get(sid);
  const row = hr.cv?.summary.students.find((r) => r.id === sid);
  if (!s || !row || s.draft.status === row.draft) return false;
  hr.students.delete(sid);
  return true;
}

/**
 * 서버를 부르고 답을 넣은 뒤 다시 그림. 실패하면 화면 위에 한 줄로 보이고 null.
 * quiet: 이 실패 code는 보이지 않음(예: 새로 만들 학생이 없음)
 * place: 주면 실패를 화면 위가 아니라 그 자리(누른 단추 옆, errAt(place))에 보임
 */
export async function act<T>(label: string, fn: () => Promise<T>, redraw: () => void, quiet: readonly string[] = [], place?: string): Promise<T | null> {
  hr.busy = label;
  hr.error = '';
  hr.errorAt = null;
  try {
    const out = await fn();
    take(out);
    return out;
  } catch (e) {
    if (!(e instanceof HrError && quiet.includes(e.code))) {
      if (place) hr.errorAt = { place, text: messageOf(e) };
      else hr.error = messageOf(e);
    }
    return null;
  } finally {
    hr.busy = '';
    redraw();
  }
}

/** 학생 자세히 받기 */
export async function loadStudent(sid: string, redraw: () => void): Promise<void> {
  if (!hr.classId || inFlight.has(sid) || failed.has(sid)) return;
  const id = hr.classId;
  inFlight.add(sid);
  try {
    const r = await api.getStudent(id, sid);
    if (hr.classId === id) take(r);
  } catch (e) {
    // 같은 학생을 거듭 부르지 않음. 다른 학생을 골랐다 돌아오면 다시 부름
    failed.add(sid);
    hr.error = messageOf(e);
  } finally {
    inFlight.delete(sid);
  }
  redraw();
}
/** 학생을 다시 고를 때 앞 실패를 잊음 */
export const forgetFailed = (): void => failed.clear();

/**
 * 화면 하나의 다시 그리기. 앱에 붙어 지금 보이는 화면이면 라우터로(단계 막대까지), 아니면 그 자리만 다시 그림.
 * 화면이 떠났으면 아무것도 하지 않음
 */
export function redrawer(id: HrScreenId, render: (root: HTMLElement) => void): { bind(root: HTMLElement): void; redraw(): void; current(): HTMLElement | null } {
  let cur: HTMLElement | null = null;
  return {
    current: () => (cur?.isConnected ? cur : null),
    bind(root) {
      cur = root;
    },
    redraw() {
      if (!cur) return;
      if (state().screen === id && document.querySelector('#screen')?.contains(cur)) refresh();
      else if (cur.isConnected) {
        // 같은 자리에 새 칸을 만들어 그림(옛 칸에 걸린 이벤트가 겹치지 않게)
        const next = document.createElement(cur.tagName.toLowerCase());
        next.className = cur.className;
        for (const [k, v] of Object.entries(cur.dataset)) next.dataset[k] = v;
        const old = cur;
        render(next);
        old.replaceWith(next);
        cur = next;
      }
    },
  };
}

/** 반이 열리지 않았거나 불러오는 중일 때 보일 글. 그릴 수 있으면 null */
export function notReady(redraw: () => void): Safe | null {
  if (!hr.classId) return html`<div class="card"><h3 class="h3">열린 반이 없습니다</h3><p class="lead">1단계 「학년·반」에서 반을 먼저 정해 주세요.</p></div>`;
  if (hr.loadError) return html`<div class="card"><p class="err" role="alert">${hr.loadError}</p></div>`;
  if (!hr.cv || !hr.app) {
    loadHr(redraw);
    return html`<div class="card"><p class="lead" role="status">반 자료를 불러오는 중입니다…</p></div>`;
  }
  return null;
}

/** 누른 단추 옆에 보일 실패 한 줄(그 자리의 실패가 없으면 빈 글) */
export function errAt(place: string): Safe {
  return hr.errorAt?.place === place ? html`<p class="err" role="alert">${hr.errorAt.text}</p>` : html``;
}

/** 화면 맨 위 한 줄(실패·안내·하는 중) */
export function banner(): Safe {
  return html`${hr.error ? html`<p class="err" role="alert">${hr.error}</p>` : ''}${hr.notice ? html`<p class="lead" role="status">${hr.notice}</p>` : ''}${
    hr.busy ? html`<p class="dim" role="status">${hr.busy}</p>` : ''
  }`;
}
