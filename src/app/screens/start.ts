/**
 * 첫 화면(1안 목록형 · 날짜·차수 · 내 과목 · QR 보기 · 새 차수로 다시 쓰기):
 * - 로컬 환경에서 고른 AI가 없으면 AI 고르기, 그다음 고른 과목이 없으면 과목 고르기
 * - 작업 목록(응답 대기 · 쓰는 중 · 다 됨 · 체험), 차수별 묶음, 인라인 이름 고치기, 휴지통·되살리기
 * - 작업이 하나도 없을 때는 빈 처음 화면
 * - 기존 진입점(받은 응답 파일로 바로 시작, 작업 파일 열기, 구글 드라이브)과 저장 멈춤 알림 유지
 */
import type { FormJob } from '../../types';
import {
  createJob, demoSubjects, listJobs, listRemoved, mySubject, newVersion, openJob, removeJob, renameJob, restoreJob, startDemo,
  type JobMeta,
} from '../jobs';
import { registerScreen, show, stepsFor, openSettings } from '../router';
import { runJobAction } from '../jobAction';
import { html, on, pressTwice, flash, type Safe } from '../ui';
import { state, update, hasDrafts, saveBlock, unblockSave } from '../store';
import { listKeys, LOCAL_BRIDGE_ID } from '../keyStore';
import { isMock } from '../ai';
import { bindAiCardsIfNeeded } from './startAiHelper';
import { bindArchive, driveLoad, driveOn, fileLoad, fileSave, icon, message, resumeStep } from './archive';
import { openQrModal } from './qr';
import { shownFileName } from './upload.logic';

function formatDate(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  return new Date(t).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
}

function isSkillLocal(): boolean {
  if (typeof location !== 'undefined' && location.hostname === '127.0.0.1') return true;
  return listKeys().some((k) => k.id === LOCAL_BRIDGE_ID);
}

function legacySavedRow(): Safe | '' {
  const w = state().works.subj;
  if (!w.survey) return '';
  const n = w.survey.detected.students.length;
  const drafts = w.survey.detected.students.filter((s) => w.students[String(s.row)]?.draft.trim()).length;
  const target = resumeStep('subj');
  const stage = stepsFor('write').find((step) => step.id === target)?.label ?? '응답 올리기';
  const pct = n ? Math.round((drafts / n) * 100) : 0;
  return html`<div class="job-list"><div class="job-row">
    <div class="job-status"><span class="chip ok">${drafts >= n && n > 0 ? '다 됨' : '쓰는 중'}</span></div>
    <div class="job-main">
      <div class="job-name-wrap"><span class="job-name">${w.survey.title || shownFileName(w.survey.fileName)}</span></div>
      <div class="job-meta">마지막 단계 · ${stage}</div>
    </div>
    <div class="job-prog num"><span class="prog-bar"><i style="width:${pct}%"></i></span><b>${drafts} / ${n}명</b></div>
    <div class="job-row-acts">
      <button type="button" class="btn sm primary" data-act="resume">이어 하기</button>
    </div>
  </div></div>`;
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
      <button type="button" class="btn sm" data-form-qr="${made.shareUrl}" data-qr-title="${title}" data-qr-subj="${f.template.subject}">QR 보기</button>
      <button type="button" class="btn sm" data-act="copyForm" data-url="${made.shareUrl}">학생 주소 복사</button>
      <button type="button" class="btn sm" data-act="openForm" data-id="${f.id}">설문 보기</button>
      <button type="button" class="btn sm primary" data-act="goUpload">응답 올리기</button>
    </div>
  </div>`;
}

function jobBadge(j: JobMeta): { text: string; cls: string; cta: string } {
  if (j.kind === 'demo') return { text: '체험', cls: 'demo', cta: '체험 이어서' };
  if (j.stage === 'waiting') return { text: '응답 대기', cls: 'warn', cta: '응답 올리기' };
  if (j.stage === 'form') return { text: '설문 작성 중', cls: 'warn', cta: '이어 만들기' };
  if (j.stage === 'done' || (j.students > 0 && j.drafted >= j.students)) {
    return { text: '다 됨', cls: 'ok', cta: j.screen === 'export' ? '내보내기' : '이어 보기' };
  }
  return { text: '쓰는 중', cls: 'ok', cta: '이어 쓰기' };
}

/** 같은 응답·설문 그룹(groupId)끼리 묶되, 최근 그룹이 위, 그룹 안에서는 가장 새 차수가 위 */
function groupJobsForList(jobs: JobMeta[]): { job: JobMeta; older: boolean }[] {
  const byGroup = new Map<string, JobMeta[]>();
  for (const j of jobs) {
    const g = j.groupId || j.id;
    const arr = byGroup.get(g) ?? [];
    arr.push(j);
    byGroup.set(g, arr);
  }
  const groups = [...byGroup.values()].map((items) => {
    const sorted = [...items].sort((a, b) => b.version - a.version || b.updatedAt.localeCompare(a.updatedAt));
    const latestTs = sorted.reduce((m, x) => (x.updatedAt > m ? x.updatedAt : m), '');
    return { sorted, latestTs };
  });
  groups.sort((a, b) => b.latestTs.localeCompare(a.latestTs));
  const flat: { job: JobMeta; older: boolean }[] = [];
  for (const g of groups) {
    g.sorted.forEach((job, idx) => flat.push({ job, older: idx > 0 }));
  }
  return flat;
}

function jobSubline(j: JobMeta, showSubject: boolean): string {
  const parts: string[] = [];
  if (showSubject && j.subject.trim()) parts.push(j.subject.trim());
  if (j.students > 0) {
    if (j.classLabel.trim()) parts.push(j.classLabel.trim());
    parts.push(`${j.students}명`);
  } else if (j.stage === 'form') {
    parts.push('설문 만드는 중');
  } else {
    parts.push('설문 응답 기다리는 중');
  }
  return parts.join(' · ');
}

function jobRow(j: JobMeta, older: boolean, showSubject: boolean, editingId: string | null): Safe {
  const badge = jobBadge(j);
  const pct = j.students > 0 ? Math.min(100, Math.round((j.drafted / j.students) * 100)) : 0;
  const editing = editingId === j.id;
  return html`<div class="job-row ${j.kind === 'demo' ? 'is-demo' : ''} ${older ? 'is-older-version' : ''}" data-job-id="${j.id}">
    <div class="job-status"><span class="chip ${badge.cls}">${badge.text}</span></div>
    <div class="job-main">
      ${editing
        ? html`<form class="job-rename-form" data-job-rename-form="${j.id}">
            <input class="input sm" type="text" value="${j.name}" aria-label="작업 이름" maxlength="40" data-rename-input="${j.id}">
            <button type="submit" class="btn sm primary">저장</button>
            <button type="button" class="btn sm" data-rename-cancel>취소</button>
          </form>`
        : html`<div class="job-name-wrap">
            <span class="job-name">${j.name}</span>
            ${j.kind === 'real' ? html`<button type="button" class="icon-btn" data-job-edit="${j.id}" title="이름 고치기" aria-label="${j.name} 이름 고치기">✎</button>` : ''}
          </div>`}
      <div class="job-meta">${jobSubline(j, showSubject)}</div>
    </div>
    <div class="job-prog num">
      ${j.students > 0
        ? html`<span class="prog-bar"><i style="width:${pct}%"></i></span><b>${j.drafted} / ${j.students}명</b>`
        : html`<span class="dim">${j.stage === 'waiting' ? '응답 대기' : '문항 준비'}</span>`}
    </div>
    <div class="job-row-acts">
      <button type="button" class="btn sm primary" data-job-open="${j.id}">${badge.cta}</button>
      ${j.formUrl ? html`<button type="button" class="btn sm" data-job-qr="${j.id}">QR 보기</button><button type="button" class="btn sm" data-act="copyForm" data-url="${j.formUrl}">주소 복사</button>` : ''}
      ${j.students > 0 && j.kind === 'real' ? html`<button type="button" class="btn sm" data-job-new-ver="${j.id}">새 차수로 다시 쓰기</button>` : ''}
      <button type="button" class="btn sm ghost" data-job-remove="${j.id}">휴지통</button>
    </div>
  </div>`;
}

registerScreen({
  id: 'start',
  render(root) {
    root.classList.add('body');
    let editingId: string | null = null;
    let trashOpen = false;
    let recentTrash: { id: string; name: string } | null = null;
    let trashTimer: ReturnType<typeof setTimeout> | null = null;

    const clearTrashToast = (): void => {
      if (trashTimer) clearTimeout(trashTimer);
      trashTimer = null;
      recentTrash = null;
    };

    const setTrashToast = (item: { id: string; name: string }): void => {
      clearTrashToast();
      recentTrash = item;
      trashTimer = setTimeout(() => {
        trashTimer = null;
        recentTrash = null;
        if (!root.isConnected || state().screen !== 'start') return;
        if (!editingId) draw();
        else root.querySelector('#trashToast')?.remove();
      }, 6000);
    };

    const draw = (): void => {
      const s = state();
      const block = saveBlock();
      const blockBanner = html`
        ${block === 'load' ? html`<p class="err">이 브라우저에 남은 작업을 읽지 못해 자동 저장을 멈췄습니다</p>` : ''}
        ${block === 'newer' ? html`<div class="rowline"><span class="err">다른 창에서 더 새로 저장해 자동 저장을 멈췄습니다</span><button type="button" class="btn primary" data-act="reload">새로 고침</button></div>` : ''}
      `;
      const errBanner = html`<p class="err job-action-err hide" data-job-err role="alert"></p>`;

      const jobs = listJobs();
      const hasLegacyWork = !!s.works.subj.survey;
      const allWaitingForms = (s.forms ?? []).filter((f) => !!f.made);
      const extraWaitingForms = allWaitingForms.filter((f) => !jobs.some((j) => j.formId === f.id));
      const hasAnything = jobs.length > 0 || hasLegacyWork || extraWaitingForms.length > 0;

      const gateHtml = bindAiCardsIfNeeded(root, draw, !hasAnything);
      if (gateHtml) {
        root.innerHTML = html`<div class="sc-page">${blockBanner}${errBanner}${gateHtml}</div>`.s;
        return;
      }

      const removed = listRemoved();
      const noKey = !isMock() && !isSkillLocal() && listKeys().length === 0;
      const subj = mySubject();
      const demoSubj = subj || demoSubjects()[0] || '과학';
      const distinctSubjects = new Set(jobs.map((j) => j.subject.trim()).filter(Boolean));
      const showSubject = distinctSubjects.size > 1;
      const ordered = groupJobsForList(jobs);

      const mainBody = hasAnything
        ? html`
          <div class="page-head">
            <div>
              <h1>내 세특 작업</h1>
              <p>${subj ? `${subj} · 이어 할 작업을 누르거나 새 작업을 시작하세요.` : '이어 할 작업을 누르거나 새 작업을 시작하세요.'}</p>
            </div>
            <div class="head-acts">
              <button type="button" class="btn" data-act="startDemo" data-subj="${demoSubj}">체험해 보기</button>
              <button type="button" class="btn primary" data-act="newForm">새 설문 만들기</button>
            </div>
          </div>
          ${jobs.length > 0
            ? html`<div class="job-list">${ordered.map(({ job, older }) => jobRow(job, older, showSubject, editingId))}</div>`
            : hasLegacyWork
              ? legacySavedRow()
              : html`<section class="card" style="margin-bottom:16px"><h2>이어 하기</h2><p class="dim">이 브라우저에 진행 중인 세특 작업이 없습니다.</p></section>`}
          ${extraWaitingForms.length
            ? html`<section class="card waiting-card">
                <div class="sc-card-head">
                  <h2>응답을 기다리는 설문</h2>
                  <span class="chip acc">${extraWaitingForms.length}건</span>
                </div>
                <div class="sc-form-list">${extraWaitingForms.map(waitingFormCard)}</div>
              </section>`
            : ''}
        `
        : html`
          <section class="card empty-hero">
            <h1>세특 작업실에 오신 것을 환영합니다</h1>
            <p>${subj ? `${subj} 과목으로 시작할 수 있습니다.` : '아직 시작한 작업이 없습니다.'} 설문부터 만들거나, 이미 모은 응답 파일을 바로 올려 시작하세요.</p>
            <div class="empty-choices">
              <div class="choice-box">
                <b>새 설문 만들기</b>
                <p>과목 기본판 문항을 수업에 맞게 고치고 학생에게 보낼 구글 설문을 만듭니다.</p>
                <button type="button" class="btn primary" data-act="newForm">새 설문 만들기</button>
              </div>
              <div class="choice-box">
                <b>받은 응답 파일로 바로 시작</b>
                <p>이미 받아 둔 설문 결과(.xlsx · .csv)가 있으면 바로 올려 세특 초안을 씁니다.</p>
                <button type="button" class="btn" data-act="startUpload">응답 올리기</button>
              </div>
            </div>
            <div class="empty-demo-row">
              <button type="button" class="btn sm" data-act="startDemo" data-subj="${demoSubj}">지어낸 응답으로 먼저 체험해 보기</button>
            </div>
          </section>
        `;

      const trashPanel = trashOpen
        ? html`<section class="card trash-panel" id="trashDrawer">
            <div class="sc-card-head">
              <h2>휴지통</h2>
              <button type="button" class="btn sm ghost" data-act="toggleTrash">닫기</button>
            </div>
            ${removed.length
              ? html`<div class="trash-list">${removed.map((r) => html`<div class="trash-row" data-removed-id="${r.id}">
                  <div><b>${r.name}</b><span class="job-meta">${r.subject ? ` · ${r.subject}` : ''}</span></div>
                  <button type="button" class="btn sm" data-job-restore="${r.id}">되살리기</button>
                </div>`)}</div>`
              : html`<p class="dim">휴지통에 있는 작업이 없습니다.</p>`}
          </section>`
        : '';

      const utilityBar = html`<div class="quiet-bar">
        <div class="quiet-links">
          ${hasAnything ? html`<button type="button" class="btn sm" data-act="startUpload">받은 응답 파일로 바로 시작</button>` : ''}
          ${fileLoad()}
          ${hasDrafts('subj') ? fileSave() : ''}
          ${driveOn() ? driveLoad() : ''}
          ${noKey ? html`<button type="button" class="btn sm" data-act="keys">API 키 등록</button>` : ''}
        </div>
        <div class="quiet-links">
          ${removed.length ? html`<button type="button" class="btn sm ghost" data-act="toggleTrash">휴지통 (${removed.length})</button>` : ''}
        </div>
      </div>
      ${trashPanel}
      ${message()}`;

      const trashToast = recentTrash
        ? html`<div class="trash-toast" id="trashToast" role="status" aria-live="polite">
            <span>「${recentTrash.name}」 휴지통으로 옮겼습니다 ·</span>
            <button type="button" class="btn sm" data-job-restore="${recentTrash.id}">되돌리기</button>
          </div>`
        : '';

      root.innerHTML = html`<div class="sc-page">${blockBanner}${errBanner}${trashToast}${mainBody}${utilityBar}</div>`.s;
      if (editingId) root.querySelector<HTMLInputElement>(`[data-rename-input="${editingId}"]`)?.focus();
    };

    draw();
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
      const subj = mySubject();
      if (listJobs().length > 0 || subj) {
        void runJobAction({
          key: 'job:switch',
          trigger: b,
          errorText: '새 설문 작업을 만들지 못했습니다. 다시 눌러 주세요.',
          run: () => createJob(subj ? { subject: subj } : undefined),
          onSuccess: (m) => show(m.screen),
        });
      } else {
        show('subject');
      }
    });

    on(root, 'click', '[data-act="startUpload"]', (b) => {
      if (saveBlock() === 'load') {
        if (!pressTwice(b, '기존 작업 덮어쓰기')) return;
        unblockSave();
      }
      const subj = mySubject();
      void runJobAction({
        key: 'job:switch',
        trigger: b,
        errorText: '새 작업을 시작하지 못했습니다. 다시 눌러 주세요.',
        run: () => createJob(subj ? { subject: subj } : undefined),
        onSuccess: () => show('upload'),
      });
    });

    on(root, 'click', '[data-act="startDemo"]', (b) => {
      const subj = b.dataset.subj || mySubject() || demoSubjects()[0] || '과학';
      void runJobAction({
        key: 'job:switch',
        trigger: b,
        errorText: '체험을 시작하지 못했습니다. 다시 눌러 주세요.',
        run: () => startDemo(subj),
        onSuccess: (m) => show(m.screen),
      });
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
      const writeText = navigator.clipboard?.writeText;
      if (typeof writeText !== 'function') {
        flash(b, '복사 실패');
        return;
      }
      void Promise.resolve(writeText.call(navigator.clipboard, url)).then(
        () => flash(b, '복사됨'),
        () => flash(b, '복사 실패'),
      );
    });

    on(root, 'click', '[data-job-open]', (b) => {
      const id = b.dataset.jobOpen;
      if (!id) return;
      void runJobAction({
        key: 'job:switch',
        trigger: b,
        errorText: '작업을 열지 못했습니다. 다시 눌러 주세요.',
        run: () => openJob(id),
        onSuccess: (screen) => show(screen),
      });
    });

    on(root, 'click', '[data-job-qr]', (b) => {
      const id = b.dataset.jobQr;
      const found = listJobs().find((x) => x.id === id);
      if (!found?.formUrl) return;
      openQrModal({ url: found.formUrl, title: found.name, subject: found.subject });
    });

    on(root, 'click', '[data-form-qr]', (b) => {
      const url = b.dataset.formQr;
      if (!url) return;
      openQrModal({ url, title: b.dataset.qrTitle ?? '학생 설문', subject: b.dataset.qrSubj });
    });

    on(root, 'click', '[data-job-new-ver]', (b) => {
      const id = b.dataset.jobNewVer;
      if (!id) return;
      void runJobAction({
        key: 'job:switch',
        trigger: b,
        errorText: '새 차수 작업을 만들지 못했습니다. 다시 눌러 주세요.',
        run: () => newVersion(id),
        onSuccess: (m) => show(m.screen),
      });
    });

    on(root, 'click', '[data-job-edit]', (b) => {
      editingId = b.dataset.jobEdit ?? null;
      draw();
    });

    on(root, 'click', '[data-rename-cancel]', () => {
      editingId = null;
      draw();
    });

    on(root, 'submit', '[data-job-rename-form]', (f, ev) => {
      ev.preventDefault();
      const id = f.dataset.jobRenameForm;
      const val = (f.querySelector('input') as HTMLInputElement | null)?.value ?? '';
      if (!id) return;
      void runJobAction({
        key: `job:rename:${id}`,
        trigger: f,
        errorText: '작업 이름을 바꾸지 못했습니다. 다시 눌러 주세요.',
        run: () => renameJob(id, val),
        onSuccess: () => {
          editingId = null;
          draw();
        },
      });
    });

    on(root, 'click', '[data-job-remove]', (b) => {
      const id = b.dataset.jobRemove;
      if (!id) return;
      const target = listJobs().find((j) => j.id === id);
      void runJobAction({
        key: `job:remove:${id}`,
        trigger: b,
        errorText: '작업을 휴지통으로 옮기지 못했습니다. 다시 눌러 주세요.',
        run: () => removeJob(id),
        onSuccess: () => {
          setTrashToast({ id, name: target?.name || '작업' });
          draw();
        },
      });
    });

    on(root, 'click', '[data-job-restore]', (b) => {
      const id = b.dataset.jobRestore;
      if (!id) return;
      void runJobAction({
        key: `job:restore:${id}`,
        trigger: b,
        errorText: '작업을 되살리지 못했습니다. 다시 눌러 주세요.',
        run: () => restoreJob(id),
        onSuccess: () => {
          if (recentTrash?.id === id) clearTrashToast();
          draw();
        },
      });
    });

    on(root, 'click', '[data-act="toggleTrash"]', () => {
      trashOpen = !trashOpen;
      draw();
    });

    on(root, 'click', '[data-act="reload"]', () => location.reload());
  },
});
