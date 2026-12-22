/**
 * 브라우저 뒤로·앞으로와 겹쳐 뜨는 창.
 * 창을 열면 이동 기록에 한 칸을 남기고, 뒤로를 누르면 화면은 그대로 두고 창만 닫는다.
 * 창 안의 「닫기」로 닫으면 남긴 한 칸을 지워(뒤로 한 칸) 기록에 빈 칸이 쌓이지 않게 한다.
 * router.ts의 popstate 처리가 먼저 이 파일을 묻는다(takeSkip → closeTopModal).
 */

interface Open {
  name: string;
  close: () => void;
}

let open: Open | null = null;
let skip = 0;

/** 다음 popstate 하나를 건너뜀(이 앱이 스스로 뒤로 간 경우) */
export function skipNextPop(): void {
  skip++;
}

/** popstate를 건너뛸 차례면 true(한 번 쓰면 줄어듦) */
export function takeSkip(): boolean {
  if (skip <= 0) return false;
  skip--;
  return true;
}

/** 기록을 다룰 수 있는지(테스트처럼 history가 없으면 아무 일도 안 함) */
const canUse = (): boolean => typeof history !== 'undefined' && typeof history.pushState === 'function';

/**
 * 겹쳐 뜨는 창을 열 때 부름. close는 화면에서 창을 치우는 일만 해야 함(뒤로 갈 때 이 함수가 불림).
 * 돌려준 함수는 창 안의 단추로 닫을 때 부름. navigating이 true면 바로 다른 화면으로 가는 경우라 기록만 고침.
 */
export function trackModal(name: string, close: () => void): (navigating?: boolean) => void {
  const me: Open = { name, close };
  open = me;
  if (canUse()) history.pushState({ ...(history.state ?? {}), modal: name }, '');
  return (navigating = false) => {
    if (open !== me) return;
    open = null;
    if (!canUse() || (history.state as { modal?: string } | null)?.modal !== name) return;
    const { modal: _m, ...rest } = history.state as Record<string, unknown>;
    if (navigating) {
      history.replaceState(rest, '');
      return;
    }
    skipNextPop();
    history.back();
  };
}

/** 뒤로를 눌렀을 때 열린 창이 있으면 닫고 true */
export function closeTopModal(): boolean {
  const o = open;
  if (!o) return false;
  open = null;
  o.close();
  return true;
}

export const openModalName = (): string | null => open?.name ?? null;

/** 시험용: 남은 상태 비우기 */
export function resetNavHistoryForTest(): void {
  open = null;
  skip = 0;
}
