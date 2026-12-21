/**
 * 작업 목록·열기·만들기·새 차수·체험·이름 고치기·휴지통·되살리기 비동기 동작 공통 도우미:
 * - 같은 작업이 처리 중일 때는 두 번 눌러도 한 번만 실행한다.
 * - 실패하면 누른 영역(또는 현재 화면)에 짧은 오류 한 줄을 띄운다.
 */

const activeLocks = new Set<string>();

function actionControls(trigger: HTMLElement | null | undefined): HTMLButtonElement[] {
  if (!trigger) return [];
  if (trigger instanceof HTMLButtonElement) return [trigger];
  if (trigger instanceof HTMLFormElement) {
    return [...trigger.querySelectorAll<HTMLButtonElement>('button[type="submit"], button:not([type])')];
  }
  return [];
}

function findOrCreateErrorBox(trigger: HTMLElement | null | undefined, slot: HTMLElement | null | undefined): HTMLElement | null {
  if (slot?.isConnected) return slot;
  const screen = trigger?.closest<HTMLElement>('.screen') ?? document.querySelector<HTMLElement>('#screen .screen');
  const existing = screen?.querySelector<HTMLElement>('[data-job-err]') ?? document.querySelector<HTMLElement>('[data-job-err]');
  if (existing) return existing;
  const host = trigger?.closest<HTMLElement>('.demo-cta, .demo-bar, .card, .screen') ?? screen ?? trigger?.parentElement;
  if (!host) return null;
  const el = document.createElement('p');
  el.className = 'err job-action-err';
  el.setAttribute('data-job-err', '');
  el.setAttribute('role', 'alert');
  if (host.classList.contains('screen')) host.prepend(el);
  else host.append(el);
  return el;
}

export function clearJobError(root?: ParentNode): void {
  const scope = root ?? document;
  scope.querySelectorAll<HTMLElement>('[data-job-err]').forEach((el) => {
    el.textContent = '';
    el.classList.add('hide');
  });
}

export interface JobActionOptions<T> {
  key: string;
  trigger?: HTMLElement | null;
  errorText: string;
  errorSlot?: HTMLElement | null;
  run: () => Promise<T>;
  onSuccess?: (result: T) => void;
}

export async function runJobAction<T>(opts: JobActionOptions<T>): Promise<boolean> {
  if (activeLocks.has(opts.key)) return false;
  activeLocks.add(opts.key);
  clearJobError(opts.trigger?.closest('.screen') ?? undefined);
  const controls = actionControls(opts.trigger);
  const prevDisabled = controls.map((c) => c.disabled);
  controls.forEach((c) => {
    c.disabled = true;
    c.setAttribute('aria-busy', 'true');
  });
  try {
    const res = await opts.run();
    opts.onSuccess?.(res);
    return true;
  } catch {
    const box = findOrCreateErrorBox(opts.trigger, opts.errorSlot);
    if (box) {
      box.textContent = opts.errorText;
      box.classList.remove('hide');
    }
    return false;
  } finally {
    activeLocks.delete(opts.key);
    controls.forEach((c, i) => {
      if (!c.isConnected) return;
      c.disabled = prevDisabled[i]!;
      c.removeAttribute('aria-busy');
    });
  }
}
