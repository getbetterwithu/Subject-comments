import { copyOf } from '../copy';
import { subjectName } from '../../forms/templates';
import { currentJob } from '../jobs';
import { isDirty, onSaved, saveBlock, state, tab, work } from '../store';
import { html } from '../ui';
import { icon, rememberStep } from './archive';
import { shownFileName } from './upload.logic';
import { hrClassTitle, type AppKind } from '../appDef';

/** 지금 세특 작업 이름(연 작업 이름 → 설문 제목 → 파일 이름 → 기록 종류) */
export function workTitle(): string {
  const job = currentJob();
  if (job && !job.autoName && job.name.trim()) return job.name.trim();
  const survey = work().survey;
  // 작업군48: 화면에 보일 때만 과목 표기를 맞춤(「기술가정」→「기술·가정」). 저장된 제목은 그대로
  return subjectName(survey?.title.trim() ?? '') || (survey ? shownFileName(survey.fileName) : '') || job?.name.trim() || copyOf(tab()).tabName;
}

function savedLabel(): string {
  if (saveBlock()) return '자동 저장 중단';
  if (isDirty()) return '저장 대기 중';
  const at = state().savedAt;
  if (!at || !Number.isFinite(Date.parse(at))) return '저장 전';
  return '저장됨 ' + new Date(at).toLocaleTimeString('ko-KR', { hour12: false, hour: '2-digit', minute: '2-digit' });
}

/** 가림은 켜져 있는 것이 당연하므로 강조하지 않고 평범한 글자로 */
const maskLabel = () => work().mask ? '개인정보 가려짐' : '개인정보 가리지 않음';
let currentHost: HTMLElement | undefined;
let currentKind: AppKind = 'seteuk';
let subscribed = false;

/**
 * 위 막대 오른쪽 칸: 이 작업의 상태를 보여 주는 글자(누르는 단추가 아님).
 * 세특 = 작업 이름 · 저장 표시 · 가림 표시, 종합의견 = 반 이름(반 자료는 반 파일에 바로 저장됨).
 * 설정은 오른쪽 「설정」 단추 하나로만 엶.
 */
export function mountManage(host: HTMLElement, kind: AppKind = 'seteuk'): void {
  rememberStep();
  currentHost = host;
  currentKind = kind;
  if (!subscribed) {
    subscribed = true;
    onSaved((at) => {
      if (currentKind !== 'seteuk') return;
      const label = at || !state().savedAt ? savedLabel() : '저장 실패';
      const name = currentHost?.querySelector('.sc-name');
      if (name) name.textContent = workTitle();
      const mask = currentHost?.querySelector('.sc-status .sc-mask');
      if (mask) { mask.textContent = maskLabel(); mask.classList.toggle('sc-off', !work().mask); }
      currentHost?.querySelectorAll('[data-sc-time]').forEach((el) => { el.textContent = label; });
    });
  }
  if (kind === 'hr') {
    const title = hrClassTitle();
    host.innerHTML = title
      ? html`<div class="sc-trigger sc-status" role="status">${icon('folder')}<span class="sc-name">${title}</span></div>`.s
      : '';
    return;
  }
  host.innerHTML = html`<div class="sc-trigger sc-status" role="status">
    ${icon('folder')}<span class="sc-name">${workTitle()}</span><span data-sc-time>${savedLabel()}</span>
    <span class="sc-mask ${work().mask ? '' : 'sc-off'}">${maskLabel()}</span>
  </div>`.s;
}
