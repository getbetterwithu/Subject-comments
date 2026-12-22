/** 종합의견 화면들이 같이 쓰는 작은 부품(불러오기·오류 줄·바쁨 표시). 모양은 세특 class 이름을 씀 */
import { refresh } from '../../app/router';
import { html, type Safe } from '../../app/ui';
import { HrError } from '../api';
import { hrLoaded, hrLoadError, loadHr } from '../session';

/** 처음 열 때 자료를 불러오는 동안의 화면. 다 불러왔으면 true */
export function ensureHr(root: HTMLElement, title: string): boolean {
  if (hrLoaded()) return true;
  const err = hrLoadError();
  root.innerHTML = html`<h2 class="h2">${title}</h2>${
    err
      ? html`<div class="card"><p class="err" role="alert">${err}</p><p class="dim">행동특성 및 종합의견 작성기는 이 컴퓨터에 설치한 앱에서만 쓸 수 있습니다.</p><button type="button" class="btn" data-hr-retry>다시 불러오기</button></div>`
      : html`<div class="card"><p class="dim" role="status">반 자료를 불러오고 있습니다.</p></div>`
  }`.s;
  root.querySelector('[data-hr-retry]')?.addEventListener('click', () => void loadHr().then(refresh));
  if (!err) void loadHr().then(refresh);
  return false;
}

/** 실패를 화면에 보일 한 줄로 */
export const failText = (e: unknown, fallback: string): string => (e instanceof HrError || e instanceof Error) && e.message ? e.message : fallback;

export const errLine = (text: string): Safe => (text ? html`<p class="err" role="alert">${text}</p>` : html``);
export const noteLine = (text: string): Safe => (text ? html`<p class="up-note" role="status">${text}</p>` : html``);

/** 단추를 누르는 동안 다시 누르지 못하게 하고 글을 바꿔 둠 */
export async function busy<T>(b: HTMLElement | null, text: string, run: () => Promise<T>): Promise<T> {
  const btn = b as HTMLButtonElement | null;
  const before = btn?.textContent ?? '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = text;
  }
  try {
    return await run();
  } finally {
    if (btn?.isConnected) {
      btn.disabled = false;
      btn.textContent = before;
    }
  }
}
