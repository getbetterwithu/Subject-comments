/**
 * 지금 연 종합의견 반. 화면들이 같이 씀(반 자료는 서버 반 파일에 있고 여기에는 받은 값만 둠).
 * 반 값은 한 벌뿐: screens/hrState.ts의 hr.cv가 진실이고, 여기 hrView()·setHrView()는 그것을 읽고 씀.
 * 연 반의 번호만 이 브라우저에 기억함(학생 글은 기억하지 않음).
 */
import { local } from '../app/safeStorage';
import { hrApi, type ClassCard, type ClassView } from './api';
import { hr, openHrClass as openForWriteScreens, take } from './screens/hrState';

const KEY = 'haengteuk.classId';
/** 「연습 반」 표시. 반 이름(반 번호 칸)에 이 말이 있으면 연습 반 */
export const PRACTICE_CLASS_NO = '연습';

let classes: ClassCard[] | null = null;
let loading: Promise<void> | null = null;
let loadErr = '';
const listeners = new Set<() => void>();

const notify = (): void => [...listeners].forEach((fn) => fn());
export function onHr(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** 지금 반(hr.cv 한 벌). 반을 바꾸는 중이라 아직 받지 못했으면 null */
export const hrView = (): ClassView | null => (hr.cv && hr.cv.id === hr.classId ? hr.cv : null);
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
  remember(v?.id ?? null);
  // 같은 반이면 학생 값은 요약과 대어 보고 낡은 것만 버림, 다른 반이면 모두 버림
  if (v && v.id === hr.classId) take(v);
  else openForWriteScreens(v?.id ?? null, v ?? undefined);
  notify();
}

/** 학생 하나를 바꾼 뒤 받은 요약만 지금 반에 반영 */
export function setHrSummary(summary: ClassView['summary']): void {
  if (!hrView()) return;
  take({ summary });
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
      if (id && !hrView() && classes?.some((c) => c.id === id)) await openHrClass(id);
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
  openForWriteScreens(null);
  classes = null;
  loading = null;
  loadErr = '';
  listeners.clear();
}
