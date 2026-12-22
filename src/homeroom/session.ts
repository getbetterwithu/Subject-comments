/**
 * 지금 연 종합의견 반. 화면들이 같이 씀(반 자료는 서버 반 파일에 있고 여기에는 받은 값만 둠).
 * 연 반의 번호만 이 브라우저에 기억함(학생 글은 기억하지 않음).
 */
import { local } from '../app/safeStorage';
import { hrApi, type ClassCard, type ClassView } from './api';
import { hr, openHrClass as openForWriteScreens } from './screens/hrState';

const KEY = 'haengteuk.classId';
/** 「연습 반」 표시. 반 이름(반 번호 칸)에 이 말이 있으면 연습 반 */
export const PRACTICE_CLASS_NO = '연습';

let view: ClassView | null = null;
let classes: ClassCard[] | null = null;
let loading: Promise<void> | null = null;
let loadErr = '';
const listeners = new Set<() => void>();

const notify = (): void => [...listeners].forEach((fn) => fn());
export function onHr(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** 지금 반. 2단계 화면(screens/hrState.ts)이 같은 반을 더 새로 받아 두었으면 그것 */
export const hrView = (): ClassView | null => (view && hr.cv?.id === view.id ? hr.cv : view);
export const hrClasses = (): ClassCard[] | null => classes;
export const hrLoadError = (): string => loadErr;
export const isPracticeView = (v: { settings: { classNo: string } } | null): boolean => v?.settings.classNo === PRACTICE_CLASS_NO;

function remember(id: string | null): void {
  try {
    if (id) local().setItem(KEY, id);
    else local().removeItem(KEY);
  } catch {
    // 기억하지 못해도 이번 창에서는 이어 씀
  }
}

/** 서버가 돌려준 반 전체를 지금 반으로 둠 */
export function setHrView(v: ClassView | null): void {
  view = v;
  remember(v?.id ?? null);
  // 2단계 화면이 이 반을 그리도록 알림
  openForWriteScreens(v?.id ?? null, v ?? undefined);
  notify();
}

/** 학생 하나를 바꾼 뒤 받은 요약만 지금 반에 반영 */
export function setHrSummary(summary: ClassView['summary']): void {
  if (!view) return;
  view = { ...view, summary };
  notify();
}

export async function refreshHrClasses(): Promise<ClassCard[]> {
  classes = (await hrApi.getClasses()).classes;
  notify();
  return classes;
}

export async function openHrClass(id: string): Promise<ClassView> {
  const v = await hrApi.getClass(id);
  setHrView(v);
  return v;
}

/** 처음 한 번: 반 목록과 지난번에 연 반을 불러옴. 화면은 이것이 끝나면 다시 그림 */
export function loadHr(): Promise<void> {
  loading ??= (async () => {
    loadErr = '';
    try {
      await refreshHrClasses();
      const id = (() => {
        try {
          return local().getItem(KEY);
        } catch {
          return null;
        }
      })();
      if (id && !view && classes?.some((c) => c.id === id)) await openHrClass(id);
    } catch (e) {
      loadErr = e instanceof Error ? e.message : '종합의견 자료를 불러오지 못했습니다.';
      notify();
    }
  })().finally(() => {
    loading = null;
  });
  return loading;
}

export const hrLoaded = (): boolean => classes !== null;

/** 시험용 */
export function resetHrForTest(): void {
  view = null;
  classes = null;
  loading = null;
  loadErr = '';
  listeners.clear();
}
