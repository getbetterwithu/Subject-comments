/**
 * 첫 화면(대문 2안):
 * - 대문 첫 모습: 「세특 작성」과 「행동특성 및 종합의견 작성」(준비 중) 카드를 나란히 두고, 아래에 내 세특 작업 목록
 * - 「세특 작성」 선택 후: 1단계(설문 만들기와 응답 받기) · 응답 받기 전 체험 브리지 · 2단계(세특 만들기) 흐름과 전체 작업 목록(상태 필터 포함)
 * - 로컬 환경에서 고른 AI가 없으면 AI 고르기, 그다음 고른 과목이 없으면 과목 고르기
 * - 기존 진입점(새 설문 만들기, 받은 응답 파일로 바로 시작, 지어낸 응답으로 먼저 체험해 보기, 파일 열기/저장, 구글 드라이브)과 저장 멈춤 알림 유지
 */
import './start.css';
import {
  createJob, demoSubjects, findReusableFormJob, listJobs, listRemoved, mySubject, newVersion, openJob, removeJob, renameJob, restoreJob,
  type JobMeta,
} from '../jobs';
import { registerScreen, show, openSettings } from '../router';
import { runJobAction, runStartDemo } from '../jobAction';
import { html, on, pressTwice, flash, raw, type Safe } from '../ui';
import { state, update, hasDrafts, saveBlock, unblockSave } from '../store';
import { listKeys, LOCAL_BRIDGE_ID } from '../keyStore';
import { isMock } from '../ai';
import { FORM_STEPS, WRITE_STEPS } from '../steps.logic';
import { bindAiCardsIfNeeded, focusAiRequiredCard, needsAiSetup } from './startAiHelper';
import { bindArchive, driveLoad, driveOn, fileLoad, fileSave, message } from './archive';
import { openQrModal } from './qr';
import { startJob } from './subject.logic';
import { formScreen } from './units.logic';
import { templateOf } from '../../forms/templates';

type DoorView = 'gate' | 'seteuk';
type JobFilter = 'all' | 'form' | 'waiting' | 'writing' | 'done' | 'demo';

const SETEUK_HERO_SVG = raw(`<svg viewBox="0 0 340 270" fill="none" xmlns="http://www.w3.org/2000/svg">
  <circle cx="192" cy="134" r="108" fill="rgba(220,240,238,0.10)"/>
  <circle cx="192" cy="134" r="78" fill="rgba(220,240,238,0.08)" stroke="rgba(220,240,238,0.18)" stroke-dasharray="5 6"/>
  <path d="M98 118 C132 118, 134 78, 168 78" stroke="#9AD2CC" stroke-width="2" stroke-linecap="round" stroke-dasharray="4 4"/>
  <path d="M132 162 C164 162, 162 186, 194 186" stroke="#D2B6F2" stroke-width="2" stroke-linecap="round"/>
  <g transform="translate(22 52) rotate(-5)">
    <rect x="0" y="0" width="128" height="148" rx="14" fill="rgba(255,255,255,0.95)"/>
    <rect x="16" y="18" width="52" height="8" rx="4" fill="#134E55"/>
    <rect x="16" y="34" width="90" height="6" rx="3" fill="#D4E0DE"/>
    <circle cx="22" cy="60" r="6" fill="#DCF0EE" stroke="#134E55" stroke-width="1.5"/>
    <circle cx="22" cy="60" r="2.6" fill="#134E55"/>
    <rect x="35" y="57" width="70" height="6" rx="3" fill="#B9C8C6"/>
    <circle cx="22" cy="80" r="6" fill="#F5F8F7" stroke="#B9C8C6" stroke-width="1.5"/>
    <rect x="35" y="77" width="58" height="6" rx="3" fill="#D4E0DE"/>
    <rect x="16" y="102" width="96" height="30" rx="7" fill="#F2F6F5" stroke="#D4E0DE"/>
    <rect x="24" y="112" width="60" height="5" rx="2.5" fill="#C4D2D0"/>
    <rect x="24" y="121" width="44" height="5" rx="2.5" fill="#D4E0DE"/>
  </g>
  <g transform="translate(170 24) rotate(3)">
    <rect x="0" y="0" width="136" height="74" rx="13" fill="rgba(255,255,255,0.96)"/>
    <rect x="14" y="15" width="44" height="44" rx="7" fill="#F2F6F5" stroke="#D4DFDD"/>
    <rect x="20" y="21" width="11" height="11" rx="2" fill="#134E55"/>
    <rect x="41" y="21" width="11" height="11" rx="2" fill="#134E55"/>
    <rect x="20" y="42" width="11" height="11" rx="2" fill="#134E55"/>
    <rect x="36" y="38" width="5" height="5" rx="1" fill="#134E55"/>
    <rect x="46" y="46" width="6" height="6" rx="1" fill="#134E55"/>
    <rect x="69" y="20" width="50" height="7" rx="3.5" fill="#134E55"/>
    <rect x="69" y="35" width="44" height="6" rx="3" fill="#8BC4BE"/>
    <rect x="69" y="47" width="32" height="6" rx="3" fill="#DCF0EE"/>
  </g>
  <g transform="translate(148 112)">
    <rect x="0" y="0" width="166" height="128" rx="15" fill="#FFFFFF"/>
    <rect x="18" y="18" width="60" height="18" rx="9" fill="#DCF0EE"/>
    <rect x="26" y="24" width="44" height="6" rx="3" fill="#134E55"/>
    <circle cx="142" cy="27" r="9" fill="#1E7E5C"/>
    <path d="M138 27l3 3 5.5-5.5" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="18" y="48" width="128" height="6.5" rx="3.25" fill="#2A3A47" opacity="0.85"/>
    <rect x="18" y="62" width="116" height="6" rx="3" fill="#A5B5B3"/>
    <rect x="18" y="75" width="124" height="6" rx="3" fill="#C4D1CF"/>
    <rect x="18" y="88" width="92" height="6" rx="3" fill="#D5DFDD"/>
    <rect x="18" y="106" width="42" height="7" rx="3.5" fill="#134E55" opacity="0.22"/>
    <rect x="108" y="105" width="40" height="8" rx="4" fill="#F4EEFB" stroke="#D8C4F0"/>
  </g>
  <g transform="translate(64 208)">
    <rect x="0" y="0" width="76" height="28" rx="14" fill="#F4EEFB" stroke="#D8C4F0" stroke-width="1.5"/>
    <circle cx="16" cy="14" r="4.5" fill="#6B3FA0"/>
    <rect x="26" y="11" width="36" height="6" rx="3" fill="#6B3FA0" opacity="0.72"/>
  </g>
</svg>`);

const HOMEROOM_HERO_SVG = raw(`<svg viewBox="0 0 210 210" fill="none" xmlns="http://www.w3.org/2000/svg">
  <circle cx="105" cy="108" r="82" fill="#E3E9E9" opacity="0.65"/>
  <g transform="translate(36 28)">
    <rect x="0" y="0" width="128" height="152" rx="16" fill="#FFFFFF" stroke="#C5D0CF" stroke-width="1.5"/>
    <rect x="18" y="0" width="8" height="152" fill="#E6ECEC"/>
    <rect x="42" y="28" width="66" height="8" rx="4" fill="#AEB9BA"/>
    <rect x="42" y="46" width="52" height="6" rx="3" fill="#CBD4D5"/>
    <rect x="42" y="72" width="68" height="6" rx="3" fill="#DCE3E3"/>
    <rect x="42" y="88" width="60" height="6" rx="3" fill="#DCE3E3"/>
    <rect x="42" y="104" width="44" height="6" rx="3" fill="#DCE3E3"/>
    <rect x="42" y="124" width="38" height="10" rx="5" fill="#E9EEEE"/>
  </g>
  <g transform="translate(124 128)">
    <circle cx="28" cy="28" r="26" fill="#FFFFFF" stroke="#B9C6C3" stroke-width="1.5"/>
    <path d="M20 26v-4a8 8 0 0 1 16 0v4" stroke="#62727E" stroke-width="2.5" stroke-linecap="round"/>
    <rect x="17" y="26" width="22" height="16" rx="4" fill="#E5EBEB" stroke="#62727E" stroke-width="2"/>
    <circle cx="28" cy="34" r="2" fill="#62727E"/>
  </g>
</svg>`);

const STAGE1_SVG = raw(`<svg class="door-stage-svg" viewBox="0 0 112 78" fill="none" aria-hidden="true">
  <rect x="6" y="10" width="54" height="60" rx="9" fill="#F5F8F7" stroke="#A3D1CD" stroke-width="1.5"/>
  <rect x="16" y="22" width="32" height="5" rx="2.5" fill="#134E55"/>
  <circle cx="20" cy="38" r="4" fill="#134E55"/>
  <rect x="28" y="35.5" width="22" height="4.5" rx="2.25" fill="#B9C8C6"/>
  <circle cx="20" cy="52" r="4" stroke="#B9C8C6" stroke-width="1.5"/>
  <rect x="28" y="49.5" width="18" height="4.5" rx="2.25" fill="#D4DFDD"/>
  <rect x="68" y="20" width="38" height="38" rx="8" fill="#FFFFFF" stroke="#B9C6C3" stroke-width="1.5"/>
  <rect x="74" y="26" width="9" height="9" rx="2" fill="#134E55"/>
  <rect x="91" y="26" width="9" height="9" rx="2" fill="#134E55"/>
  <rect x="74" y="43" width="9" height="9" rx="2" fill="#134E55"/>
  <rect x="89" y="41" width="5" height="5" rx="1" fill="#134E55"/>
  <rect x="95" y="47" width="5" height="5" rx="1" fill="#134E55"/>
</svg>`);

const BRIDGE_SVG = raw(`<svg viewBox="0 0 84 68" fill="none" aria-hidden="true">
  <rect x="10" y="10" width="64" height="48" rx="12" fill="#FFFFFF" stroke="#D8C4F0" stroke-width="1.5"/>
  <circle cx="32" cy="34" r="12" fill="#F4EEFB" stroke="#6B3FA0" stroke-width="2"/>
  <path d="M29 29.5l8 4.5-8 4.5v-9z" fill="#6B3FA0"/>
  <rect x="50" y="25" width="15" height="5" rx="2.5" fill="#6B3FA0" opacity="0.65"/>
  <rect x="50" y="34" width="12" height="5" rx="2.5" fill="#C4AAE6"/>
  <rect x="50" y="43" width="15" height="4" rx="2" fill="#E1D4F4"/>
</svg>`);

const STAGE2_SVG = raw(`<svg class="door-stage-svg" viewBox="0 0 112 78" fill="none" aria-hidden="true">
  <rect x="8" y="12" width="96" height="54" rx="10" fill="#F5F8F7" stroke="#A3D1CD" stroke-width="1.5"/>
  <rect x="18" y="24" width="38" height="7" rx="3.5" fill="#134E55"/>
  <rect x="18" y="37" width="28" height="6" rx="3" fill="#7FBAB4"/>
  <rect x="18" y="48" width="20" height="6" rx="3" fill="#CFE7E5"/>
  <rect x="64" y="20" width="30" height="38" rx="6" fill="#FFFFFF" stroke="#B9C6C3" stroke-width="1.5"/>
  <circle cx="79" cy="32" r="6" fill="#1E7E5C"/>
  <path d="M76.3 32l2 2 3.7-3.7" stroke="#FFFFFF" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="70" y="43" width="18" height="4" rx="2" fill="#A5B5B3"/>
  <rect x="70" y="50" width="13" height="4" rx="2" fill="#D4DFDD"/>
</svg>`);

function isSkillLocal(): boolean {
  if (typeof location !== 'undefined' && location.hostname === '127.0.0.1') return true;
  return listKeys().some((k) => k.id === LOCAL_BRIDGE_ID);
}

function statusKeyOf(j: JobMeta): Exclude<JobFilter, 'all'> {
  if (j.kind === 'demo') return 'demo';
  if (j.stage === 'form') return 'form';
  if (j.stage === 'waiting') return 'waiting';
  if (j.stage === 'done' || (j.students > 0 && j.drafted >= j.students)) return 'done';
  return 'writing';
}

function jobBadge(j: JobMeta): { text: string; cls: string; cta: string; btnCls: string } {
  if (j.kind === 'demo') return { text: '체험', cls: 'demo', cta: '체험 이어서', btnCls: 'demo' };
  if (j.stage === 'waiting') return { text: '응답 대기', cls: 'warn', cta: '응답 올리기', btnCls: 'primary' };
  if (j.stage === 'form') return { text: '설문 작성 중', cls: 'warn', cta: '이어 만들기', btnCls: 'primary' };
  if (j.stage === 'done' || (j.students > 0 && j.drafted >= j.students)) {
    return { text: '다 됨', cls: 'ok', cta: j.screen === 'export' ? '내보내기' : '이어 보기', btnCls: 'primary' };
  }
  return { text: '쓰는 중', cls: 'ok', cta: '이어 쓰기', btnCls: 'primary' };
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
  return html`<div class="job-row ${j.kind === 'demo' ? 'is-demo' : ''} ${older ? 'is-older-version' : ''}" data-job-id="${j.id}" data-status="${statusKeyOf(j)}">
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
            ${j.kind === 'real' ? html`<button type="button" class="icon-btn" data-job-edit="${j.id}" title="이름 고치기" aria-label="${j.name} 이름 고치기">✎ 이름</button>` : ''}
          </div>`}
      <div class="job-meta">${jobSubline(j, showSubject)}</div>
    </div>
    <div class="job-prog num">
      ${j.students > 0
        ? html`<span class="prog-bar"><i style="width:${pct}%"></i></span><b>${j.drafted} / ${j.students}명</b>`
        : html`<span class="dim">${j.stage === 'waiting' ? '응답 대기' : '문항 준비'}</span>`}
    </div>
    <div class="job-row-acts">
      <button type="button" class="btn sm ${badge.btnCls}" data-job-open="${j.id}">${badge.cta}</button>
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
    let doorView: DoorView = 'gate';
    let filter: JobFilter = 'all';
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
      const block = saveBlock();
      const blockBanner = html`
        ${block === 'load' ? html`<p class="err">이 브라우저에 남은 작업을 읽지 못해 자동 저장을 멈췄습니다</p>` : ''}
        ${block === 'newer' ? html`<div class="rowline"><span class="err">다른 창에서 더 새로 저장해 자동 저장을 멈췄습니다</span><button type="button" class="btn primary" data-act="reload">새로 고침</button></div>` : ''}
      `;
      const errBanner = html`<p class="err job-action-err hide" data-job-err role="alert"></p>`;

      const jobs = listJobs();
      const hasAnything = jobs.length > 0;

      // 이미 만든 작업이 있으면 대문을 먼저 보이고 AI 고르기는 그 아래에 둠.
      // 단, 쓸 수 있는 AI가 하나도 없는 필수 카드는 작업 유무와 무관하게 첫 화면 맨 위에 고정함.
      const { top: aiTopHtml, bottom: gateHtml } = bindAiCardsIfNeeded(root, draw, !hasAnything);
      if (gateHtml && !hasAnything) {
        root.innerHTML = html`<div class="door-page">${blockBanner}${errBanner}${aiTopHtml}${gateHtml}</div>`.s;
        return;
      }

      const removed = listRemoved();
      const noKey = !isMock() && !isSkillLocal() && listKeys().length === 0;
      const subj = mySubject();
      const demoSubj = subj || demoSubjects()[0] || '과학';
      const distinctSubjects = new Set(jobs.map((j) => j.subject.trim()).filter(Boolean));
      const showSubject = distinctSubjects.size > 1;
      const ordered = groupJobsForList(jobs);

      const counts = {
        form: jobs.filter((j) => statusKeyOf(j) === 'form').length,
        waiting: jobs.filter((j) => statusKeyOf(j) === 'waiting').length,
        writing: jobs.filter((j) => statusKeyOf(j) === 'writing').length,
        done: jobs.filter((j) => statusKeyOf(j) === 'done').length,
        demo: jobs.filter((j) => statusKeyOf(j) === 'demo').length,
      };
      const waitingWithQr = ordered.find(({ job }) => !!job.formUrl)?.job;

      const gateBody = html`
        <div class="door-hero-head">
          <div>
            <div class="door-eyebrow">${new Date().getFullYear()}학년도 기록 작성</div>
            <h1>어떤 기록을 작성할까요?</h1>
          </div>
          ${hasAnything ? html`<div class="door-hero-meta num">
            ${counts.writing ? html`<span class="chip ok">쓰는 중 ${counts.writing}</span>` : ''}
            ${counts.waiting ? html`<span class="chip warn">응답 대기 ${counts.waiting}</span>` : ''}
            ${counts.form ? html`<span class="chip warn">설문 작성 중 ${counts.form}</span>` : ''}
            ${counts.demo ? html`<span class="chip demo">체험 ${counts.demo}</span>` : ''}
            ${counts.done ? html`<span class="chip">다 됨 ${counts.done}</span>` : ''}
          </div>` : ''}
        </div>

        <div class="door-gate-grid">
          <article class="door-gate-card seteuk" id="openSeTeukCard" data-door-open="seteuk" role="button" tabindex="0" aria-label="세특 작성 열기">
            <div class="door-gate-copy">
              <div>
                <span class="door-kicker">과목별 세부능력 및 특기사항</span>
                <h2 class="door-gate-title">세특 작성</h2>
                <p class="door-gate-sub">설문 만들기부터 내보내기까지</p>
                <div class="door-route" aria-label="작성 단계">
                  <span class="door-route-pill">1단계 · 설문 만들기와 응답 받기</span>
                  <span class="door-route-sep" aria-hidden="true">→</span>
                  <span class="door-route-pill">2단계 · 세특 만들기</span>
                </div>
              </div>
              <div class="door-gate-foot">
                <div class="door-gate-acts">
                  <button type="button" class="btn on-dark" data-door-view="seteuk">세특 작성 열기</button>
                  <button type="button" class="btn demo" data-act="startDemo" data-subj="${demoSubj}">지어낸 응답으로 먼저 체험해 보기</button>
                </div>
                <p class="door-demo-note">체험을 끝까지 해 보려면 쓸 AI를 골라야 합니다.</p>
              </div>
            </div>
            <div class="door-gate-art" aria-hidden="true">${SETEUK_HERO_SVG}</div>
          </article>

          <article class="door-gate-card homeroom" aria-label="행동특성 및 종합의견 작성 준비 중">
            <div class="door-gate-copy">
              <div>
                <span class="chip soon">준비 중</span>
                <h2 class="door-gate-title">행동특성 및<br>종합의견 작성</h2>
                <p class="door-gate-sub">담임 학급 기록</p>
                <div class="door-locked-chips" aria-hidden="true">
                  <span class="door-locked-chip">누가 기록</span>
                  <span class="door-locked-chip">행동 특성</span>
                  <span class="door-locked-chip">종합의견</span>
                </div>
              </div>
              <div class="door-gate-acts">
                <button type="button" class="btn" disabled>아직 열리지 않음</button>
              </div>
            </div>
            <div class="door-gate-art" aria-hidden="true">${HOMEROOM_HERO_SVG}</div>
          </article>
        </div>

        ${hasAnything
          ? html`
            <div class="door-sec-head">
              <div class="door-sec-title">
                <h2>내 세특 작업</h2>
                <span class="chip num">${jobs.length}건</span>
              </div>
              <button type="button" class="btn sm" data-door-view="seteuk">전체 흐름 보기</button>
            </div>
            <div class="job-list">${ordered.slice(0, 3).map(({ job, older }) => jobRow(job, older, showSubject, editingId))}</div>
            ${jobs.length > 3
              ? html`<div class="door-more-row">
                  <span>최근 3건만 보이고 있습니다. 외 ${jobs.length - 3}건이 더 있습니다.</span>
                  <button type="button" class="btn sm" data-door-view="seteuk">전체 ${jobs.length}건 보기</button>
                </div>`
              : ''}
          `
          : html`
            <div class="door-empty-strip">
              <p>${subj ? `${subj} 과목으로 시작할 수 있습니다.` : '아직 시작한 작업이 없습니다.'}</p>
              <div class="door-empty-acts">
                <button type="button" class="btn primary" data-act="newForm">새 설문 만들기</button>
                <button type="button" class="btn outline-teal" data-act="startUpload">받은 응답 파일로 바로 시작</button>
              </div>
            </div>
          `}
      `;

      const filtered = filter === 'all' ? ordered : ordered.filter(({ job }) => statusKeyOf(job) === filter);
      const filterTabs: [JobFilter, string][] = [
        ['all', '전체'],
        ['form', '설문 작성 중'],
        ['waiting', '응답 대기'],
        ['writing', '쓰는 중'],
        ['done', '다 됨'],
        ['demo', '체험'],
      ];

      const seteukBody = html`
        <div class="door-sub-hero">
          <div>
            <div class="door-crumb">
              <button type="button" data-door-view="gate">대문</button>
              <span aria-hidden="true">/</span>
              <span>세특 작성</span>
            </div>
            <h1>세특 작성</h1>
          </div>
          <div class="door-sub-acts">
            <button type="button" class="btn demo" data-act="startDemo" data-subj="${demoSubj}">지어낸 응답으로 먼저 체험해 보기</button>
            <button type="button" class="btn outline-teal" data-act="startUpload">받은 응답 파일로 바로 시작</button>
            <button type="button" class="btn primary" data-act="newForm">새 설문 만들기</button>
          </div>
        </div>

        <div class="door-flow-board" role="region" aria-label="세특 작성 단계">
          <article class="door-stage-card s1">
            <div class="door-stage-top">
              <div>
                <span class="door-stage-num">1단계</span>
                <h2>설문 만들기와<br>응답 받기</h2>
              </div>
              ${STAGE1_SVG}
            </div>
            <div class="door-step-track col2" aria-label="1단계 세부">
              ${FORM_STEPS.map((st, i) => html`<div class="door-step-node"><span class="door-step-idx">${i + 1}</span><span>${st.label}</span></div>`)}
            </div>
            <div class="door-stage-foot">
              <button type="button" class="btn primary" data-act="newForm">새 설문 만들기</button>
              ${waitingWithQr
                ? html`<div class="door-stage-qr">
                    <button type="button" class="btn sm" data-job-qr="${waitingWithQr.id}">QR 보기</button>
                    <span class="door-stage-qr-name">${waitingWithQr.name}</span>
                  </div>`
                : ''}
            </div>
          </article>

          <div class="door-bridge-wrap">
            <div class="door-bridge-arrow" aria-hidden="true">↓</div>
            <article class="door-bridge-card">
              ${BRIDGE_SVG}
              <span class="chip demo">응답 받기 전</span>
              <h3>2단계 미리 <br>체험해 보기</h3>
              <p>지어낸 응답 3명</p>
              <button type="button" class="btn demo" data-act="startDemo" data-subj="${demoSubj}">지어낸 응답으로 먼저 체험해 보기</button>
              <p class="door-bridge-note">끝까지 해 보려면 쓸 AI를 골라야 합니다.</p>
            </article>
            <div class="door-bridge-arrow" aria-hidden="true">↓</div>
          </div>

          <article class="door-stage-card s2">
            <div class="door-stage-top">
              <div>
                <span class="door-stage-num">2단계</span>
                <h2>세특 만들기</h2>
              </div>
              ${STAGE2_SVG}
            </div>
            <div class="door-step-track col3" aria-label="2단계 세부">
              ${WRITE_STEPS.map((st, i) => html`<div class="door-step-node"><span class="door-step-idx">${i + 1}</span><span>${st.label}</span></div>`)}
            </div>
            <div class="door-stage-foot">
              <button type="button" class="btn outline-teal" data-act="startUpload">받은 응답 파일로 바로 시작</button>
            </div>
          </article>
        </div>

        <div class="door-sec-head">
          <div class="door-sec-title">
            <h2>내 세특 작업</h2>
            <span class="chip num">${filtered.length}건</span>
          </div>
          <div class="door-filter-bar" role="group" aria-label="상태로 걸러 보기">
            ${filterTabs.map(([k, label]) => html`<button type="button" class="${filter === k ? 'on' : ''}" data-door-filter="${k}">${label}</button>`)}
          </div>
        </div>
        ${filtered.length
          ? html`<div class="job-list">${filtered.map(({ job, older }) => jobRow(job, older, showSubject, editingId))}</div>`
          : html`<div class="door-jobs-empty">${hasAnything ? '고른 상태의 작업이 없습니다.' : '아직 시작한 작업이 없습니다.'}</div>`}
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
          ${hasAnything && doorView === 'gate' ? html`<button type="button" class="btn outline-teal" data-act="startUpload">받은 응답 파일로 바로 시작</button>` : ''}
          ${fileLoad()}
          ${hasDrafts('subj') ? fileSave() : ''}
          ${driveOn() ? driveLoad() : ''}
          ${noKey ? html`<button type="button" class="btn sm" data-act="keys">AI 연결 설정</button>` : ''}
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

      root.innerHTML = html`<div class="door-page">${blockBanner}${errBanner}${trashToast}${aiTopHtml}${doorView === 'gate' ? gateBody : seteukBody}${gateHtml}${utilityBar}</div>`.s;
      if (editingId) root.querySelector<HTMLInputElement>(`[data-rename-input="${editingId}"]`)?.focus();
    };

    draw();
    bindArchive(root);

    on(root, 'click', '[data-door-view]', (b, ev) => {
      ev.stopPropagation();
      const v = b.dataset.doorView as DoorView;
      if (v === 'gate' || v === 'seteuk') {
        doorView = v;
        draw();
        window.scrollTo?.(0, 0);
      }
    });

    on(root, 'click', '[data-door-open="seteuk"]', (_el, ev) => {
      if ((ev.target as Element | null)?.closest?.('button')) return;
      doorView = 'seteuk';
      draw();
      window.scrollTo?.(0, 0);
    });

    root.addEventListener('keydown', (ev) => {
      const target = ev.target as HTMLElement | null;
      if (target?.id !== 'openSeTeukCard') return;
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        doorView = 'seteuk';
        draw();
        window.scrollTo?.(0, 0);
      }
    });

    on(root, 'click', '[data-door-filter]', (b) => {
      filter = (b.dataset.doorFilter as JobFilter) || 'all';
      draw();
    });

    on(root, 'click', '[data-act="keys"]', () => openSettings('ai'));

    on(root, 'click', '[data-act="newForm"]', (b) => {
      if (needsAiSetup()) {
        focusAiRequiredCard(root);
        return;
      }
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
          run: async () => {
            // 같은 과목의 손대지 않은 「설문 작성 중」 작업이 있으면 새로 쌓지 않고 다시 엶
            if (saveBlock() !== 'newer') {
              const reuseId = await findReusableFormJob(subj);
              if (reuseId) {
                const screen = await openJob(reuseId);
                return { reused: true as const, screen };
              }
            }
            const m = await createJob(subj ? { subject: subj } : undefined);
            return { reused: false as const, screen: m.screen };
          },
          onSuccess: (res) => {
            const stNow = state();
            if (res.reused && stNow.forms?.length) {
              return show(formScreen(stNow.forms[0]!));
            }
            // 고른 과목의 기본 문항이 있으면 과목을 다시 묻지 않고 단원 고르기로 감
            const t = subj ? templateOf(subj) : undefined;
            if (!t) return show(res.screen);
            const form = startJob(t);
            update((_w, st) => {
              st.forms = [form];
              st.formId = form.id;
            });
            show(formScreen(form));
          },
        });
      } else {
        show('subject');
      }
    });

    on(root, 'click', '[data-act="startUpload"]', (b) => {
      if (needsAiSetup()) {
        focusAiRequiredCard(root);
        return;
      }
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
      if (needsAiSetup()) {
        focusAiRequiredCard(root);
        return;
      }
      const subj = b.dataset.subj || mySubject() || demoSubjects()[0] || '과학';
      void runStartDemo(subj, b, show);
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
