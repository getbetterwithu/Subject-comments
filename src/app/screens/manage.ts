import { refresh } from '../router';
import { isDirty, onSaved, saveBlock, state, tab, work } from '../store';
import { html, on, raw } from '../ui';
import { isLoading, restoreDraft } from '../workLogic';
import { bindArchive, driveLoad, driveSave, fileLoad, fileSave, icon, message, rememberStep } from './archive';

function title(): string {
  const survey = work().survey;
  return survey?.title.trim() || survey?.fileName || (tab() === 'club' ? '동아리 특기사항' : '과목 세특');
}

function savedLabel(): string {
  if (saveBlock()) return '자동 저장 중단';
  if (isDirty()) return '저장 대기 중';
  const at = state().savedAt;
  if (!at || !Number.isFinite(Date.parse(at))) return '저장 전';
  return '저장됨 ' + new Date(at).toLocaleTimeString('ko-KR', { hour12: false, hour: '2-digit', minute: '2-digit' });
}

const maskLabel = () => work().mask ? '가림 켜짐' : '가림 꺼짐';
let currentHost: HTMLElement | undefined;
let subscribed = false;

/** 공통 상단을 그릴 때마다 오른쪽 전용 칸에 연결한다. */
export function mountManage(host: HTMLElement): void {
  rememberStep();
  currentHost = host;
  if (!subscribed) {
    subscribed = true;
    onSaved((at) => {
      const label = at || !state().savedAt ? savedLabel() : '저장 실패';
      const name = currentHost?.querySelector('.sc-name');
      if (name) name.textContent = title();
      const mask = currentHost?.querySelector('.sc-trigger .sc-tag');
      if (mask) { mask.textContent = maskLabel(); mask.classList.toggle('sc-off', !work().mask); }
      currentHost?.querySelectorAll('[data-sc-time]').forEach((el) => { el.textContent = label; });
    });
  }
  host.innerHTML = html`<button type="button" class="btn sc-trigger" aria-haspopup="dialog" aria-expanded="false">
    ${icon('folder')}<span class="sc-name">${title()}</span><span data-sc-time>${savedLabel()}</span>
    <span class="sc-tag ${work().mask ? '' : 'sc-off'}">${maskLabel()}</span><span>작업 관리 ▾</span>
  </button>`.s;
  const trigger = host.querySelector('button')!;
  trigger.addEventListener('click', () => openManage(host, trigger));
}

function openManage(host: HTMLElement, trigger: HTMLButtonElement): void {
  if (host.querySelector('dialog')) return;
  const w = work();
  const students = w.survey?.detected.students ?? [];
  const selected = students.find((s) => s.row === w.selected) ?? students[0];
  const canRestore = selected && w.students[String(selected.row)]?.prevDraft !== undefined && !isLoading(w, selected.row);
  const dialog = document.createElement('dialog');
  dialog.className = 'sc-dialog';
  dialog.setAttribute('aria-labelledby', 'sc-title');
  dialog.innerHTML = html`<header class="sc-head"><div>
    <h2 id="sc-title">${icon('folder')} 작업 관리 · ${title()}</h2>
    <p><span data-sc-time>${savedLabel()}</span> · ${tab() === 'club' ? '동아리 특기사항' : '과목 세특'} ${students.length}명 · 학번·이름 ${maskLabel()}</p>
    </div><button type="button" class="btn" data-act="close" autofocus>닫기</button></header>
    <div class="sc-grid">
      <section class="sc-card"><h3>${icon('file')}작업 저장</h3>
        <p>과목과 동아리 작업을 함께 보관합니다.</p>
        <div class="sc-actions">${fileSave()}${driveSave(false)}</div></section>
      <section class="sc-card"><h3>${icon('cloud')}작업 불러오기</h3>
        <p>저장한 작업 파일이나 드라이브 스프레드시트를 엽니다.</p>
        ${driveLoad(false)}<div class="sc-actions">${fileLoad()}</div></section>
      <section class="sc-card"><h3>${icon('undo')}되돌리기</h3>
        <p>다시 만들기 직전의 초안으로 돌아갑니다.</p>
        <div class="sc-actions"><button type="button" class="btn" data-act="restore" ${canRestore ? '' : raw('disabled')}>직전 초안 되돌리기${selected ? ' (' + (selected.name || selected.studentId) + ')' : ''}</button></div></section>
    </div>${message()}`.s;
  host.append(dialog);
  trigger.setAttribute('aria-expanded', 'true');
  const close = () => dialog.close();
  dialog.addEventListener('close', () => {
    dialog.remove();
    trigger.setAttribute('aria-expanded', 'false');
    trigger.focus();
  }, { once: true });
  bindArchive(dialog, close);
  on(dialog, 'click', '[data-act="close"]', close);
  on(dialog, 'click', '[data-act="restore"]', () => {
    if (!selected || w !== work()) return;
    restoreDraft(w, selected.row);
    close();
    if (state().screen === 'export' || state().screen === 'start') refresh();
  });
  dialog.showModal();
}
