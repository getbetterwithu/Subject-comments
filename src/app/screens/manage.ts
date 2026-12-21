import { copyOf } from '../copy';
import { currentJob } from '../jobs';
import { isDirty, onSaved, saveBlock, state, tab, work } from '../store';
import { html } from '../ui';
import { icon, rememberStep } from './archive';
import { shownFileName } from './upload.logic';

/** 지금 작업 이름(연 작업 이름 → 설문 제목 → 파일 이름 → 기록 종류) */
export function workTitle(): string {
  const job = currentJob();
  if (job && !job.autoName && job.name.trim()) return job.name.trim();
  const survey = work().survey;
  return survey?.title.trim() || (survey ? shownFileName(survey.fileName) : '') || job?.name.trim() || copyOf(tab()).tabName;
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

/**
 * 위 막대 오른쪽 칸: 작업 이름 · 저장 표시 · 가림 표시만.
 * 누르면 설정의 「이 작업」 칸(저장·불러오기·되돌리기)으로 감(router의 data-go·data-pane 처리).
 */
export function mountManage(host: HTMLElement): void {
  rememberStep();
  currentHost = host;
  if (!subscribed) {
    subscribed = true;
    onSaved((at) => {
      const label = at || !state().savedAt ? savedLabel() : '저장 실패';
      const name = currentHost?.querySelector('.sc-name');
      if (name) name.textContent = workTitle();
      const mask = currentHost?.querySelector('.sc-trigger .sc-tag');
      if (mask) { mask.textContent = maskLabel(); mask.classList.toggle('sc-off', !work().mask); }
      currentHost?.querySelectorAll('[data-sc-time]').forEach((el) => { el.textContent = label; });
    });
  }
  host.innerHTML = html`<button type="button" class="btn sc-trigger" data-go="settings" data-pane="work">
    ${icon('folder')}<span class="sc-name">${workTitle()}</span><span data-sc-time>${savedLabel()}</span>
    <span class="sc-tag ${work().mask ? '' : 'sc-off'}">${maskLabel()}</span>
  </button>`.s;
}
