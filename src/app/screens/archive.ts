import type { ScreenId, Tab, Work } from '../../types';
import { copyOf } from '../copy';
import { driveBlockReason } from '../../drive';
import { continueFromDrive, saveToDrive } from '../driveFlow';
import { STEPS, show } from '../router';
import { settings } from '../settings';
import { exportJson, hasDrafts, importJson, state, tab, work } from '../store';
import { download, flash, html, on, pickFile, pressTwice, raw } from '../ui';

const lastSteps = new WeakMap<Work, ScreenId>();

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
/**
 * 드라이브 단추를 못 쓸 때 까닭 한 줄과 설정의 「구글 연결」로 가는 링크(숨기지 않음).
 * 설정 안(「이 작업」 칸)에서는 같은 화면의 칸만 바꾸므로 링크 이름을 「구글 연결 열기」로 둠(inSettings=true)
 */
const driveWhy = (why: string | null, inSettings = false) =>
  why
    ? html`<p class="drive-why" role="note">${inSettings ? why.replace(/\s*설정에서 입력하세요\.?$/, '') : why} <button type="button" class="linkbtn" data-go="settings" data-pane="google">${inSettings ? '구글 연결 열기' : '설정 열기'}</button></p>`
    : '';
/** 칸 안에 안내문을 한 번만 둘 때(설정 「이 작업」): 단추만 그리고 안내문은 driveNote로 따로 */
export const driveNote = (inSettings = false) => driveWhy(driveBlockReason(), inSettings);
export const driveSave = (inSettings = false, withWhy = true) => {
  const why = driveBlockReason();
  if (!withWhy) return html`<button type="button" class="btn" data-act="drive" ${why ? raw('disabled') : ''}>드라이브(스프레드시트)에 저장</button>`;
  return html`<span class="drive-act"><button type="button" class="btn" data-act="drive" ${why ? raw('disabled') : ''}>드라이브(스프레드시트)에 저장</button>${driveWhy(why, inSettings)}</span>`;
};
export const driveLoad = (inSettings = false, withWhy = true) => {
  const why = driveBlockReason();
  return html`<div class="sc-drive">
  <input class="input" type="url" aria-label="드라이브 스프레드시트 주소" placeholder="스프레드시트 주소" autocomplete="off" ${why ? raw('disabled') : ''}>
  <button type="button" class="btn" data-act="driveLoad" ${why ? raw('disabled') : ''}>드라이브에서 불러오기</button></div>${withWhy ? driveWhy(why, inSettings) : ''}`;
};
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
      ? JSON.stringify({ ...snapshot, screen: resumeStep(tab()), exportedAt: new Date().toISOString() }, null, 2)
      : exportJson();
    download(copyOf(tab()).saveFileName, new Blob([data], { type: 'application/json' }));
  });
  on(root, 'click', '[data-act="load"]', async (b) => {
    if (hasDrafts() && !pressTwice(b, '지금 작업 바꾸기')) return;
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
    if (load && hasDrafts() && !pressTwice(b, '지금 작업 바꾸기')) return;
    b.setAttribute('disabled', '');
    notify(load ? '작업을 불러오는 중입니다.' : '드라이브에 저장하는 중입니다.');
    try {
      if (load) {
        await continueFromDrive(url);
        resume();
      } else {
        await saveToDrive();
        notify('드라이브에 저장했습니다.');
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : '드라이브 연결을 확인하세요.');
    } finally {
      b.removeAttribute('disabled');
    }
  });
}
