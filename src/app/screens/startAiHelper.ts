/** 첫 화면이 로컬 AI 선택이나 첫 과목 선택이 필요한 경우에만 카드를 그리고 이벤트를 묶음. */
import { demoSubjects, mySubject, setMySubject } from '../jobs';
import { runJobAction } from '../jobAction';
import { type Safe, html, on } from '../ui';
import { bindAiPicker, currentAiStatus, onAiPickerChange, refreshAiStatus, renderAiCards } from './aiPicker';

const boundRoots = new WeakSet<HTMLElement>();

export function bindAiCardsIfNeeded(root: HTMLElement, redraw: () => void, allowFirstSubject = false): Safe | '' {
  if (!boundRoots.has(root)) {
    boundRoots.add(root);
    bindAiPicker(root, redraw);
    onAiPickerChange(() => {
      if (root.isConnected) redraw();
    });
    on(root, 'click', '[data-first-subj]', (b) => {
      const s = b.dataset.firstSubj;
      if (!s) return;
      void runJobAction({
        key: 'job:subject',
        trigger: b,
        errorText: '과목을 저장하지 못했습니다. 다시 눌러 주세요.',
        run: () => setMySubject(s),
        onSuccess: () => redraw(),
      });
    });
    on(root, 'submit', '#firstSubjForm', (f, ev) => {
      ev.preventDefault();
      const val = (root.querySelector('#firstSubjIn') as HTMLInputElement | null)?.value.trim() ?? '';
      if (!val) return;
      void runJobAction({
        key: 'job:subject',
        trigger: f,
        errorText: '과목을 저장하지 못했습니다. 다시 눌러 주세요.',
        run: () => setMySubject(val),
        onSuccess: () => redraw(),
      });
    });
    if (!currentAiStatus()) {
      void refreshAiStatus();
    }
  }
  const st = currentAiStatus();
  if (!st || !st.local) return '';
  if (!st.chosen) {
    return html`<section class="card ai-first-card">
      <div class="ai-first-head">
        ${allowFirstSubject ? html`<h1>함께 쓸 AI를 골라 주세요</h1>` : html`<h2>함께 쓸 AI를 골라 주세요</h2>`}
        <p>구독 중인 도구 하나를 고르면 바로 세특을 쓸 수 있습니다. 나중에 설정에서 언제든 바꿀 수 있습니다.</p>
      </div>
      ${renderAiCards(st)}
    </section>`;
  }
  if (allowFirstSubject && !mySubject()) {
    return html`<section class="card ai-first-card" id="firstSubjectCard">
      <div class="ai-first-head">
        <h1>어느 과목을 가르치시나요?</h1>
        <p>한 번 고르면 위 막대에 기억해 두고 새 작업과 체험을 이 과목으로 바로 시작합니다. 위 막대를 눌러 언제든 바꿀 수 있습니다.</p>
      </div>
      <div class="subj-first-grid">${demoSubjects().map((subj) => html`<button type="button" class="btn" data-first-subj="${subj}">${subj}</button>`)}</div>
      <form class="subj-modal-custom" id="firstSubjForm" style="margin-top:16px;">
        <input class="input" id="firstSubjIn" type="text" maxlength="20" placeholder="목록에 없는 과목 이름" aria-label="목록에 없는 과목 이름">
        <button type="submit" class="btn primary">이 과목으로 시작</button>
      </form>
    </section>`;
  }
  return '';
}
