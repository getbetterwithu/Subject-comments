/** 시작 화면: 이어 하기, 응답을 기다리는 설문, 새 설문 만들기, 받은 응답 파일로 바로 시작. */
import type { FormJob } from '../../types';
import { registerScreen, show, stepsFor, openSettings } from '../router';
import { html, on, pressTwice, flash, type Safe } from '../ui';
import { state, update, emptyWork, hasDrafts, saveBlock, unblockSave } from '../store';
import { settings } from '../settings';
import { listKeys, LOCAL_BRIDGE_ID } from '../keyStore';
import { isMock } from '../ai';
import { art, bindArchive, driveLoad, driveOn, fileLoad, fileSave, icon, message, resumeStep } from './archive';
import { shownFileName } from './upload.logic';

function formatDate(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  return new Date(t).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
}

function savedRow(): Safe | '' {
  const w = state().works.subj;
  if (!w.survey) return '';
  const n = w.survey.detected.students.length;
  const drafts = w.survey.detected.students.filter((s) => w.students[String(s.row)]?.draft.trim()).length;
  const target = resumeStep('subj');
  const stage = stepsFor('write').find((step) => step.id === target)?.label ?? '응답 올리기';
  return html`<div class="sc-recent">
    <span class="sc-tag">마지막 단계 · ${stage}</span>
    <h3>${w.survey.title || shownFileName(w.survey.fileName)}</h3>
    <p>${n}명 중 ${drafts}명 작성 완료</p>
    <div class="sc-actions"><button type="button" class="btn primary" data-act="resume">이어 하기</button></div>
  </div>`;
}

function waitingFormCard(f: FormJob): Safe {
  const made = f.made!;
  const title = f.template.title.trim() || `${f.template.subject} 수업 설문`;
  const when = formatDate(made.at);
  return html`<div class="sc-form-item" data-form-id="${f.id}">
    <div class="sc-form-head">
      <div>
        <div class="sc-form-title">${title}</div>
        <div class="sc-form-meta">${f.template.subject}${when ? ` · ${when} 만듦` : ''}</div>
      </div>
      <span class="sc-tag">응답 대기</span>
    </div>
    <div class="sc-actions">
      <button type="button" class="btn sm" data-act="copyForm" data-url="${made.shareUrl}">학생 주소 복사</button>
      <button type="button" class="btn sm" data-act="openForm" data-id="${f.id}">설문 보기</button>
      <button type="button" class="btn sm primary" data-act="goUpload">응답 올리기</button>
    </div>
  </div>`;
}

function isSkillLocal(): boolean {
  if (typeof location !== 'undefined' && location.hostname === '127.0.0.1') return true;
  return listKeys().some((k) => k.id === LOCAL_BRIDGE_ID);
}

registerScreen({
  id: 'start',
  render(root) {
    root.classList.add('body');
    const s = state();
    const hasSurveyWork = !!s.works.subj.survey;
    const waitingForms = (s.forms ?? []).filter((f) => !!f.made);
    const block = saveBlock();
    const noKey = !isMock() && !isSkillLocal() && listKeys().length === 0;

    root.innerHTML = html`<div class="sc-page">
      ${block === 'load' ? html`<p class="err">이 브라우저에 남은 작업을 읽지 못해 자동 저장을 멈췄습니다</p>` : ''}
      ${block === 'newer' ? html`<div class="rowline"><span class="err">다른 창에서 더 새로 저장해 자동 저장을 멈췄습니다</span><button type="button" class="btn primary" data-act="reload">새로 고침</button></div>` : ''}
      <div class="sc-grid">
        <section class="sc-card">
          <h2>새로 시작하기</h2>
          <div class="sc-entry">${icon('plus')}<div><b>새 설문 만들기</b><p>과목 기본판 문항을 고쳐 구글 설문을 만듭니다.</p></div>
            <button type="button" class="btn ${hasSurveyWork ? '' : 'primary'}" data-act="newForm">새 설문 만들기</button></div>
          <div class="sc-entry">${icon('file')}<div><b>받은 응답 파일로 바로 시작</b><p>이미 받은 설문 결과(.xlsx · .csv)를 바로 올립니다.</p></div>
            <button type="button" class="btn ${hasSurveyWork ? '' : 'primary'}" data-act="startUpload">응답 올리기</button></div>
          <div class="sc-entry">${icon('folder')}<div><b>저장한 작업 열기</b><p>내 컴퓨터에 보관한 작업 파일(.json)을 불러옵니다.</p></div>${fileLoad()}</div>
          ${driveOn() ? html`<div class="sc-entry">${icon('cloud')}<div><b>구글 드라이브</b>${driveLoad()}</div></div>` : ''}
          ${noKey ? html`<div class="sc-entry">${icon('key')}<div><b>인공지능 연결</b><p>등록된 API 키가 없습니다.</p></div>
            <button type="button" class="btn" data-act="keys">API 키 등록</button></div>` : ''}
          ${message()}
        </section>
        <div class="sc-side-col">
          <section class="sc-card sc-hero">
            <h2>이어 하기</h2>${art(false)}
            ${hasSurveyWork ? savedRow() : html`<p>이 브라우저에 진행 중인 세특 작업이 없습니다.</p>`}
            ${hasDrafts('subj') ? html`<div class="sc-actions">${fileSave()}</div>` : ''}
          </section>
          <section class="sc-card">
            <div class="sc-card-head">
              <h2>응답을 기다리는 설문</h2>
              ${waitingForms.length ? html`<span class="chip acc">${waitingForms.length}건</span>` : ''}
            </div>
            ${waitingForms.length
              ? html`<div class="sc-form-list">${waitingForms.map(waitingFormCard)}</div>`
              : html`<p>만들어 둔 구글 설문이 아직 없습니다.</p>`}
          </section>
        </div>
      </div>
    </div>`.s;

    bindArchive(root);

    on(root, 'click', '[data-act="resume"]', () => {
      show(resumeStep('subj'));
    });

    on(root, 'click', '[data-act="keys"]', () => openSettings('ai'));

    on(root, 'click', '[data-act="newForm"]', (b) => {
      if (saveBlock() === 'load') {
        if (!pressTwice(b, '기존 작업 덮어쓰기')) return;
        unblockSave();
      }
      show('subject');
    });

    on(root, 'click', '[data-act="startUpload"]', (b) => {
      if (saveBlock() === 'load') {
        if (!pressTwice(b, '기존 작업 덮어쓰기')) return;
        unblockSave();
      }
      if (state().works.subj.survey) {
        if (!pressTwice(b, '현재 작업 새로 시작')) return;
        update((_w, st) => void (st.works.subj = emptyWork(settings().maskDefault)));
      }
      show('upload');
    });

    on(root, 'click', '[data-act="goUpload"]', () => show('upload'));

    on(root, 'click', '[data-act="openForm"]', (b) => {
      const id = b.dataset.id ?? null;
      update((_w, st) => void (st.formId = id));
      show('formMake');
    });

    on(root, 'click', '[data-act="copyForm"]', (b) => {
      const url = b.dataset.url ?? '';
      if (!url) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        void navigator.clipboard.writeText(url).catch(() => {});
      }
      flash(b, '복사됨');
    });

    on(root, 'click', '[data-act="reload"]', () => location.reload());
  },
});
