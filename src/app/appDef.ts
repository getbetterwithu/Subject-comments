/**
 * 앱 정의 표: 세특 작성기와 종합의견 작성기가 갈리는 값을 한곳에 둔다.
 * 껍데기(router.ts)는 앱을 모르고 이 표만 읽는다. 「종합의견이면」 갈래를 화면 곳곳에 두지 않는다.
 *
 * - 이름: 두 작성기를 아우르는 앱 이름(APP_NAME)은 아직 정하지 않았다(지금 값은 예전 이름 그대로). 바꿀 곳은 appName.ts 한 곳.
 * - 색: 값만 둔다. 화면 색을 실제로 바꾸는 일은 다음 차례(색 고리)에서 한다.
 * - 단계 판단: 세특은 steps.logic.ts, 종합의견은 homeroom/nav.ts가 계산한다. 이 표는 그 함수를 부르기만 한다.
 */
import type { ScreenId, Tab } from '../types';
import { BYTE_LIMIT } from '../rules/check';
import { DEFAULT_TARGET_CHARS, DEFAULT_YEAR_LIMIT_BYTES } from '../homeroom/rules/budget';
import { HR_GROUP_LABEL, hrGroupSteps, hrHeadline, hrLockReason, hrStepState } from '../homeroom/nav';
import { hrView, isPracticeView } from '../homeroom/session';
import { hrGroupOf, isHrScreen } from '../homeroom/steps';
import { copyOf } from './copy';
import { STEP_GROUPS, formSteps, lockReason, stepGroupOf, stepState, todoLine, type StepGroup, type StepState } from './steps.logic';
import { state, work } from './store';

export type AppKind = 'seteuk' | 'hr';

/** 두 작성기를 아우르는 앱 이름(소유자가 정함). 값은 appName.ts 한 곳 */
export { APP_NAME } from './appName';
import { APP_NAME } from './appName';

export interface AppDef {
  kind: AppKind;
  /** 위쪽 줄 앱 이름 자리와 브라우저 탭 제목 */
  brandName: string;
  /** 작성기 정식 이름(대문 카드 제목과 같은 말) */
  writerName: string;
  /** 위쪽 줄 앱 이름 옆 작성기 표시(이 화면이 어느 기록인지) */
  tagName: string;
  /** 앱 색(주 색·옅은 색). 아직 화면에 걸지 않음 */
  color: { primary: string; soft: string };
  /** 글자 한도: 세특 최대 1,500바이트(1·2학기 합산. 한 학기는 750), 종합의견 300자(900바이트) */
  limit: { chars: number | null; bytes: number };
  /** 위쪽 줄 묶음 단추 이름 */
  groupLabel: Record<StepGroup, string>;
  /** 이 앱의 단계 화면인지 */
  owns(id: ScreenId): boolean;
  groupOf(id: ScreenId): StepGroup | null;
  /** 묶음의 단계 목록 */
  steps(group: StepGroup, t?: Tab): { id: ScreenId; label: string }[];
  /** 완료 조건(계산은 각 앱 파일이 함) */
  stepState(id: ScreenId): StepState;
  /** 잠긴 이유(열 수 있으면 null) */
  lockReason(id: ScreenId): string | null;
  /** 「지금 할 일」 줄 */
  headline(id: ScreenId): string;
  /** 위쪽 줄 오른쪽의 이 작업 이름(세특 작업 이름 / 반 이름). 작업이 없으면 '' */
  workTitle(): string;
}

const groupSteps = (g: StepGroup): { id: ScreenId; label: string }[] => STEP_GROUPS.find((x) => x.id === g)?.steps ?? [];

const SETEUK: AppDef = {
  kind: 'seteuk',
  brandName: APP_NAME,
  writerName: '세부능력 및 특기사항 작성기',
  tagName: '세부능력 및 특기사항',
  color: { primary: '#134E55', soft: '#DCF0EE' },
  limit: { chars: null, bytes: BYTE_LIMIT.commonSubject },
  groupLabel: Object.fromEntries(STEP_GROUPS.map((g) => [g.id, g.label])) as Record<StepGroup, string>,
  owns: (id) => stepGroupOf(id) !== null,
  groupOf: (id) => stepGroupOf(id),
  steps(group, t) {
    if (group === 'form') return formSteps(state());
    const cupTitle = copyOf(t ?? state().tab).cupTitle;
    return groupSteps('write').map((s) => (s.id === 'cup' ? { ...s, label: cupTitle } : s));
  },
  stepState: (id) => stepState(work(), id, state()),
  lockReason: (id) => lockReason(work(), id, state().tab, state()),
  headline: (id) => todoLine(work(), id, state().tab),
  workTitle: () => '',
};

/** 반 이름: 「1학년 3반」, 연습 반은 「연습 반」 */
export function hrClassTitle(): string {
  const v = hrView();
  if (!v) return '';
  if (isPracticeView(v)) return '연습 반';
  const { grade, classNo } = v.settings;
  return classNo ? `${grade}학년 ${classNo}반` : '';
}

const HR: AppDef = {
  kind: 'hr',
  brandName: APP_NAME,
  writerName: '행동특성 및 종합의견 작성기',
  tagName: '행동특성 및 종합의견',
  color: { primary: '#1E3A5F', soft: '#E8EEF6' },
  limit: { chars: DEFAULT_TARGET_CHARS, bytes: DEFAULT_YEAR_LIMIT_BYTES },
  groupLabel: HR_GROUP_LABEL,
  owns: (id) => isHrScreen(id),
  groupOf: (id) => hrGroupOf(id),
  steps: (group) => hrGroupSteps(group),
  stepState: (id) => (isHrScreen(id) ? hrStepState(id, hrView()) : 'todo'),
  lockReason: (id) => (isHrScreen(id) ? hrLockReason(id, hrView()) : null),
  headline: (id) => (isHrScreen(id) ? hrHeadline(id) : ''),
  workTitle: hrClassTitle,
};

export const APP_DEFS: Record<AppKind, AppDef> = { seteuk: SETEUK, hr: HR };

export const appDef = (k: AppKind): AppDef => APP_DEFS[k];

/** 화면 id로 그 화면을 가진 앱 찾기(대문·설정처럼 두 앱이 같이 쓰는 화면은 null) */
export function ownerOf(id: ScreenId): AppKind | null {
  return (Object.values(APP_DEFS).find((d) => d.owns(id))?.kind) ?? null;
}
