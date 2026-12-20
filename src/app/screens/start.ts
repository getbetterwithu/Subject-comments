/** 시작 화면 (메인 담당). 규칙은 docs/UI.md */
import type { Tab } from '../../types';
import { copyOf } from '../copy';
import { registerScreen, show, setTab, stepsFor, openSettings } from '../router';
import { html, on, pressTwice, type Safe } from '../ui';
import { state, update, emptyWork, tab, hasDrafts, saveBlock, unblockSave } from '../store';
import { settings } from '../settings';
import { listKeys } from '../keyStore';
import { isMock } from '../ai';
import { art, bindArchive, driveLoad, driveOn, fileLoad, fileSave, icon, message, resumeStep } from './archive';
import { shownFileName } from './upload.logic';

function savedRow(t: Tab): Safe | '' {
  const w = state().works[t];
  if (!w.survey) return '';
  const n = w.survey.detected.students.length;
  const drafts = w.survey.detected.students.filter((s) => w.students[String(s.row)]?.draft.trim()).length;
  const stage = stepsFor(t).find((step) => step.id === resumeStep(t))?.label;
  return html`<div class="sc-recent">
    <span class="sc-tag">마지막 단계 · ${stage}</span>
    <h3>${w.survey.title || shownFileName(w.survey.fileName)}</h3>
    <p>${copyOf(t).tabName} · ${n}명 중 ${drafts}명 작성 완료</p>
    <div class="sc-actions"><button type="button" class="btn primary" data-act="resume" data-t="${t}">이어 하기</button></div>
  </div>`;
}

registerScreen({
  id: 'start',
  render(root) {
    root.classList.add('body');
    const has = !!(state().works.subj.survey || state().works.club.survey);
    const block = saveBlock();
    const noKey = !isMock() && listKeys().length === 0;
    root.innerHTML = html`<div class="sc-page">
      ${block === 'load' ? html`<p class="err">이 브라우저에 남은 작업을 읽지 못해 자동 저장을 멈췄습니다</p>` : ''}
      ${block === 'newer' ? html`<div class="rowline"><span class="err">다른 창에서 더 새로 저장해 자동 저장을 멈췄습니다</span><button type="button" class="btn primary" data-act="reload">새로 고침</button></div>` : ''}
      <div class="sc-grid">
        <section class="sc-card">
          <h2>작업 열기</h2>
          <div class="sc-entry">${icon('plus')}<div><b>처음부터</b><p>새 설문을 올려 시작하세요.</p></div>
            <button type="button" class="btn ${has ? '' : 'primary'}" data-act="new">새 작업 시작</button></div>
          <div class="sc-entry">${icon('file')}<div><b>저장한 작업</b><p>컴퓨터에서 파일을 선택하세요.</p></div>${fileLoad()}</div>
          ${driveOn() ? html`<div class="sc-entry">${icon('cloud')}<div><b>구글 드라이브</b>${driveLoad()}</div></div>` : ''}
          ${noKey ? html`<div class="sc-entry">${icon('key')}<div><b>인공지능 연결</b><p>등록된 API 키가 없습니다.</p></div>
            <button type="button" class="btn" data-act="keys">API 키 등록</button></div>` : ''}
          ${message()}
        </section>
        <section class="sc-card sc-hero">
          <h2>최근 작업</h2>${art(false)}
          ${has ? html`${savedRow(tab())}${savedRow(tab() === 'subj' ? 'club' : 'subj')}` : html`<p>이 브라우저에 저장된 작업이 없습니다.</p>`}
          ${hasDrafts() ? html`<div class="sc-actions">${fileSave()}</div>` : ''}
        </section>
      </div>
    </div>`.s;
    bindArchive(root);

    on(root, 'click', '[data-act="resume"]', (b) => {
      const t = b.dataset.t as Tab;
      const target = resumeStep(t);
      setTab(t);
      show(target);
    });
    on(root, 'click', '[data-act="keys"]', () => openSettings('ai'));
    on(root, 'click', '[data-act="new"]', (b) => {
      if (saveBlock() === 'load') {
        // 읽지 못한 남은 작업을 덮어쓰게 되므로 한 번 더 누르게 함
        if (!pressTwice(b, '기존 작업 덮어쓰기')) return;
        unblockSave();
      }
      if (state().works[tab()].survey) {
        if (!pressTwice(b, '현재 작업 덮어쓰기')) return;
        update((_w, s) => void (s.works[s.tab] = emptyWork(settings().maskDefault)));
      }
      show('upload');
    });
    on(root, 'click', '[data-act="reload"]', () => location.reload());
  },
});
