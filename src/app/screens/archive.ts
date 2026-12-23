import type { ScreenId, Tab, Work } from '../../types';
import { copyOf } from '../copy';
import { sanitizeStateForSave } from '../leakSanitize';
import { driveAvailable } from '../../drive';
import { continueFromDrive, saveToDrive } from '../driveFlow';
import { STEPS, show } from '../router';
import { settings } from '../settings';
import { exportJson, hasDrafts, importJson, state, tab, work } from '../store';
import { download, flash, html, on, pickFile, pressTwice } from '../ui';

const lastSteps = new WeakMap<Work, ScreenId>();

export const driveResumeNote = (t: Tab): string => `나중에 이어서 하려면: ${t === 'subj' ? '「세특 작성」 첫 화면 또는 ' : `「${copyOf(t).appName}」의 `}「설정」의 「드라이브에서 불러오기」 칸에 이 주소를 넣으세요. 같은 작업을 다시 저장하면 같은 스프레드시트에 덮어씁니다.`;
export async function copyDriveAddress(button: HTMLButtonElement, url: string): Promise<void> {
  try { await navigator.clipboard.writeText(url); button.textContent = '복사했습니다'; }
  catch { button.textContent = '주소를 직접 복사해 주세요'; }
  setTimeout(() => { button.textContent = '주소 복사'; }, 2000);
}

export function rememberStep(): void {
  const { screen } = state();
  if (work().survey && STEPS.some((step) => step.id === screen)) lastSteps.set(work(), screen);
}

export function resumeStep(t: Tab): ScreenId {
  const w = state().works[t];
  if (!w.survey) return 'upload';
  const current = state().screen;
  if (t === tab() && STEPS.some((step) => step.id === current)) return current;
  return lastSteps.get(w) ?? 'work';
}

const paths = {
  file: 'M5 2h9l5 5v15H5z M14 2v6h5 M8 12h8 M8 16h6',
  cloud: 'M6 18a5 5 0 0 1 0-10 7 7 0 0 1 13 2 4 4 0 0 1 0 8H6 M12 15V8m-3 3 3-3 3 3',
  folder: 'M2 5h8l2 3h10v12H2z M2 10h20',
  plus: 'M12 4v16 M4 12h16',
  undo: 'M10 4 3 11l7 7M3 11h11a6 6 0 0 1 6 6v3',
  key: 'M10 13a5 5 0 1 1 2 2L6 21H3v-3z M16 8h1',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  ban: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M5.6 5.6l12.8 12.8',
};
export const icon = (name: keyof typeof paths) => html`<svg class="sc-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;

export const art = (done: boolean) => html`<svg class="sc-art" viewBox="0 0 160 120" aria-hidden="true">
  <circle cx="80" cy="60" r="56" fill="currentColor" opacity=".1"/>
  <g stroke="currentColor" stroke-width="2" stroke-linejoin="round" fill="var(--surface)">
    <rect x="31" y="23" width="72" height="83" rx="6" transform="rotate(-10 67 64)"/>
    <rect x="49" y="12" width="72" height="90" rx="6"/>
    <path d="M61 28h34M61 41h48v40H61zM61 54h48M61 67h48M77 41v40" fill="none"/>
    <circle cx="116" cy="85" r="20" fill="currentColor"/>
    <path d="${done ? 'M106 85l7 7 13-15' : 'M116 72v13l9 5'}" fill="none" stroke="var(--surface)" stroke-width="3"/>
  </g></svg>`;

export const fileSave = () => html`<button type="button" class="btn" data-act="save">파일로 저장</button>`;
export const fileLoad = () => html`<button type="button" class="btn" data-act="load">작업 불러오기</button>`;
/** 드라이브 저장·불러오기를 쓸 수 있는지(구글 연결 ID가 있고 구글이 돌아올 수 있는 주소일 때). 못 쓰면 드라이브 줄·단추를 아예 그리지 않음 */
export const driveOn = (): boolean => driveAvailable();
export const driveSave = () =>
  driveOn() ? html`<button type="button" class="btn" data-act="drive">드라이브(스프레드시트)에 저장</button>` : '';
export const driveLoad = () =>
  driveOn()
    ? html`<div class="sc-drive">
  <input class="input" type="url" aria-label="드라이브 스프레드시트 주소" placeholder="스프레드시트 주소" autocomplete="off">
  <button type="button" class="btn" data-act="driveLoad">드라이브에서 불러오기</button></div>`
    : '';
export const message = () => html`<p class="sc-message" role="status"></p>`;

export function bindArchive(root: HTMLElement, close = () => {}): void {
  const notify = (text: string) => {
    const status = root.querySelector('.sc-message');
    if (status) status.textContent = text;
  };
  const resume = () => {
    close();
    rememberStep();
    show(work().survey ? resumeStep(tab()) : 'start');
  };
  on(root, 'click', '[data-act="save"]', () => {
    const snapshot = state();
    const data = work().survey && ['start', 'settings'].includes(snapshot.screen) && lastSteps.has(work())
      ? JSON.stringify({ ...sanitizeStateForSave(snapshot), screen: resumeStep(tab()), exportedAt: new Date().toISOString() }, null, 2)
      : exportJson();
    download(copyOf(tab()).saveFileName, new Blob([data], { type: 'application/json' }));
    notify(`${copyOf(tab()).saveFileName} 파일을 내려받도록 보냈습니다. 나중에 「작업 불러오기」로 이 파일을 고르세요.`);
  });
  on(root, 'click', '[data-act="load"]', async (b) => {
    if (hasDrafts() && !pressTwice(b, '새 작업으로 열기')) return;
    try {
      const file = await pickFile('.json,application/json');
      if (!file) return;
      importJson(await file.text(), settings().maskDefault);
      resume();
    } catch {
      flash(b, '불러오기 실패');
    }
  });
  on(root, 'click', '[data-act="drive"],[data-act="driveLoad"]', async (b) => {
    const load = b.dataset.act === 'driveLoad';
    const input = root.querySelector<HTMLInputElement>('.sc-drive input');
    const url = input?.value.trim() ?? '';
    if (load && !url) return input?.focus();
    if (load && hasDrafts() && !pressTwice(b, '새 작업으로 열기')) return;
    b.setAttribute('disabled', '');
    notify(load ? '작업을 불러오는 중입니다.' : '드라이브에 저장하는 중입니다.');
    try {
      if (load) {
        await continueFromDrive(url);
        resume();
      } else {
        const saved = await saveToDrive();
        const status = root.querySelector('.sc-message');
        if (status) {
          status.replaceChildren();
          const link = document.createElement('a');
          link.href = saved.url; link.target = '_blank'; link.rel = 'noopener noreferrer';
          link.textContent = saved.title ? `${saved.title} 바로 열기` : '저장한 스프레드시트 바로 열기';
          const copy = document.createElement('button'); copy.type = 'button'; copy.className = 'btn sm'; copy.textContent = '주소 복사';
          copy.onclick = () => { void copyDriveAddress(copy, saved.url); };
          status.append(document.createTextNode('드라이브에 저장했습니다. '), link, document.createTextNode(' '), copy, document.createTextNode(` ${driveResumeNote(tab())}`));
        }
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : '드라이브 연결을 확인하세요.');
    } finally {
      b.removeAttribute('disabled');
    }
  });
}
