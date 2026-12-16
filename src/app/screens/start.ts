/** 시작 화면 (메인 담당). 규칙은 docs/UI.md */
import type { Tab } from '../../types';
import { registerScreen, show, setTab, refresh } from '../router';
import { html, on, pickFile, pressTwice, flash, download, type Safe } from '../ui';
import { state, update, importJson, exportJson, emptyWork, tab, hasDrafts, saveBlock, unblockSave } from '../store';
import { settings } from '../settings';
import { listKeys } from '../keyStore';
import { isMock } from '../ai';
import { driveAvailable } from '../../drive';
import { continueFromDrive } from '../driveFlow';

/** 드라이브에서 이어 하기의 결과 한 줄 */
let driveErr = '';

const TAB_NAME: Record<Tab, string> = { subj: '과목 세특', club: '동아리 특기사항' };

function savedRow(t: Tab): Safe | '' {
  const w = state().works[t];
  if (!w.survey) return '';
  const n = w.survey.detected.students.length;
  const drafts = Object.values(w.students).filter((s) => s.draft).length;
  return html`<div class="line"><div class="grow"><b class="resume-t">${w.survey.title || w.survey.fileName}</b><span class="dim resume-m num">${TAB_NAME[t]} · ${n}명 · 초안 ${drafts}</span></div>
    <button type="button" class="btn primary" data-act="resume" data-t="${t}">이어 하기</button></div>`;
}

registerScreen({
  id: 'start',
  render(root) {
    root.classList.add('body');
    const has = !!state().works[tab()].survey;
    const block = saveBlock();
    const noKey = !isMock() && listKeys().length === 0;
    root.innerHTML = html`<div class="narrow">
      <h2 class="h2">${TAB_NAME[tab()]}</h2>
      ${block === 'load' ? html`<p class="err">이 브라우저에 남은 작업을 읽지 못해 자동 저장을 멈췄습니다</p>` : ''}
      ${block === 'newer' ? html`<div class="rowline"><span class="err">다른 창에서 더 새로 저장해 자동 저장을 멈췄습니다</span><button type="button" class="btn primary" data-act="reload">새로 고침</button></div>` : ''}
      ${state().works.subj.survey || state().works.club.survey ? html`<div class="set-panel">${savedRow('subj')}${savedRow('club')}</div>` : ''}
      <div class="btns start-btns">
        <button type="button" class="btn ${has ? '' : 'primary'}" data-act="new">새 작업</button>
        <button type="button" class="btn" data-act="load">작업 불러오기</button>
        ${hasDrafts() ? html`<button type="button" class="btn" data-act="save">파일로 저장</button>` : ''}
        ${noKey ? html`<button type="button" class="btn" data-act="keys">API 키 넣기</button>` : ''}
      </div>
      ${driveAvailable()
        ? html`<div class="drive-go"><input class="input" id="driveUrl" inputmode="url" aria-label="드라이브 스프레드시트 주소" placeholder="드라이브 스프레드시트 주소" autocomplete="off"><button type="button" class="btn" data-act="driveLoad">드라이브에서 이어 하기</button></div>
            ${driveErr ? html`<p class="err" style="margin-top:8px">${driveErr}</p>` : ''}`
        : ''}
    </div>`.s;

    on(root, 'click', '[data-act="resume"]', (b) => {
      setTab(b.dataset.t as Tab);
      show('work');
    });
    on(root, 'click', '[data-act="keys"]', () => show('settings'));
    on(root, 'click', '[data-act="new"]', (b) => {
      if (saveBlock() === 'load') {
        // 읽지 못한 남은 작업을 덮어쓰게 되므로 한 번 더 누르게 함
        if (!pressTwice(b, '남은 작업 덮어쓰고 새로')) return;
        unblockSave();
      }
      if (state().works[tab()].survey) {
        if (!pressTwice(b, hasDrafts(tab()) ? '초안 지우고 새로' : '지금 작업 지우고 새로')) return;
        update((_w, s) => void (s.works[s.tab] = emptyWork(settings().maskDefault)));
      }
      show('upload');
    });
    on(root, 'click', '[data-act="reload"]', () => location.reload());
    on(root, 'click', '[data-act="driveLoad"]', (b) => {
      const address = (root.querySelector('#driveUrl') as HTMLInputElement).value.trim();
      if (!address) return void (root.querySelector('#driveUrl') as HTMLInputElement).focus();
      // 지금 작업에 초안이 있으면 한 번 더 눌러야 바꿈
      if (hasDrafts() && !pressTwice(b, '지금 작업 바꾸기')) return;
      driveErr = '';
      (b as HTMLButtonElement).disabled = true;
      void continueFromDrive(address).then(
        () => {
          update((_w, s) => void (s.screen = 'start'));
          if (state().works[tab()].survey) show('work');
          else refresh();
        },
        (e: Error) => {
          driveErr = e.message || '드라이브에서 불러오지 못했습니다';
          refresh();
        },
      );
    });
    on(root, 'click', '[data-act="save"]', () => download('세특_작업.json', new Blob([exportJson()], { type: 'application/json' })));
    on(root, 'click', '[data-act="load"]', (b) => {
      // 지금 작업에 초안이 있으면 한 번 더 눌러야 바꿈
      if (hasDrafts() && !pressTwice(b, '지금 작업 바꾸기')) return;
      void pickFile('.json,application/json').then(async (f) => {
        if (!f) return;
        try {
          importJson(await f.text(), settings().maskDefault);
          update((_w, s) => void (s.screen = 'start'));
          if (state().works[tab()].survey) show('work');
          else refresh();
        } catch {
          flash(b, '불러오기 실패');
        }
      });
    });
  },
});
