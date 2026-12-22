/** 첫 화면이 로컬 AI 확인·연결·선택이나 첫 과목 선택이 필요한 경우에만 카드를 그리고 이벤트를 묶음. */
import { isMock } from '../ai';
import { isLocalApp } from '../aiChoice';
import { demoSubjects, mySubject, setMySubject } from '../jobs';
import { runJobAction } from '../jobAction';
import { type Safe, html, on } from '../ui';
import { bindAiPicker, currentAiStatus, hasReadyAi, isAiChecking, onAiPickerChange, refreshAiStatus, renderAiCards } from './aiPicker';

const boundRoots = new WeakSet<HTMLElement>();

/** 로컬 설치 앱에서 쓸 수 있는 AI가 하나도 없는지(실제 작업·체험 시작 전 연결 필요) */
export function needsAiSetup(): boolean {
  if (isMock()) return false;
  const st = currentAiStatus();
  return !!st && st.local && !hasReadyAi(st);
}

/** 필수 AI 연결 카드로 이동하고 한 줄 안내를 보임 */
export function focusAiRequiredCard(root: HTMLElement): void {
  const card = root.querySelector<HTMLElement>('#aiRequiredCard');
  if (!card) return;
  const note = card.querySelector<HTMLElement>('[data-ai-gate-warn]');
  if (note) {
    note.textContent = '먼저 위에서 AI 프로그램을 하나 연결해 주세요.';
    note.classList.remove('hide');
  }
  card.setAttribute('tabindex', '-1');
  card.focus?.({ preventScroll: true });
  card.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
}

export function bindAiCardsIfNeeded(root: HTMLElement, redraw: () => void, allowFirstSubject = false): { top: Safe | ''; bottom: Safe | '' } {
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
    if (!currentAiStatus() && !isMock() && isLocalApp()) {
      void refreshAiStatus();
    }
  }
  const st = currentAiStatus();
  if (!st) {
    if (!isMock() && isLocalApp() && isAiChecking()) {
      return {
        top: html`<section class="card ai-first-card ai-checking-card" id="aiCheckingCard" role="status" aria-live="polite">
          <div class="ai-checking-row"><span class="ai-spin" aria-hidden="true"></span><span>AI 프로그램 연결 상태를 확인하고 있습니다…</span></div>
        </section>`,
        bottom: '',
      };
    }
    return { top: '', bottom: '' };
  }
  if (!st.local) return { top: '', bottom: '' };
  // 쓸 수 있는 AI가 하나도 없으면 닫을 수 없는 필수 카드를 첫 화면 맨 위에 고정(시험용 가짜 isMock 제외)
  if (!isMock() && !hasReadyAi(st)) {
    return {
      top: html`<section class="card ai-first-card ai-required-card" id="aiRequiredCard" role="region" aria-label="AI 프로그램 연결 필요">
        <div class="ai-first-head">
          <h2>AI 프로그램이 하나 있어야 글을 쓸 수 있습니다</h2>
          <p>이 컴퓨터의 ChatGPT·Claude·Gemini(구글) 가운데 하나에 로그인되어 있으면 바로 쓸 수 있습니다. 지난 작업 목록은 먼저 볼 수 있습니다.</p>
          <p class="err hide" data-ai-gate-warn role="alert"></p>
        </div>
        ${renderAiCards(st, false, true)}
      </section>`,
      bottom: '',
    };
  }
  if (!st.chosen) {
    return {
      top: '',
      bottom: html`<section class="card ai-first-card">
        <div class="ai-first-head">
          ${allowFirstSubject ? html`<h1>함께 쓸 AI를 골라 주세요</h1>` : html`<h2>함께 쓸 AI를 골라 주세요</h2>`}
          <p>구독 중인 도구 하나를 고르면 바로 세특을 쓸 수 있습니다. 나중에 설정에서 언제든 바꿀 수 있습니다.</p>
        </div>
        ${renderAiCards(st)}
      </section>`,
    };
  }
  if (allowFirstSubject && !mySubject()) {
    return {
      top: '',
      bottom: html`<section class="card ai-first-card" id="firstSubjectCard">
        <div class="ai-first-head">
          <h1>어느 과목을 가르치시나요?</h1>
          <p>한 번 고르면 위 막대에 기억해 두고 새 작업과 체험을 이 과목으로 바로 시작합니다. 위 막대를 눌러 언제든 바꿀 수 있습니다.</p>
        </div>
        <div class="subj-first-grid">${demoSubjects().map((subj) => html`<button type="button" class="btn" data-first-subj="${subj}">${subj}</button>`)}</div>
        <form class="subj-modal-custom" id="firstSubjForm" style="margin-top:16px;">
          <input class="input" id="firstSubjIn" type="text" maxlength="20" placeholder="목록에 없는 과목 이름" aria-label="목록에 없는 과목 이름">
          <button type="submit" class="btn primary">이 과목으로 시작</button>
        </form>
      </section>`,
    };
  }
  return { top: '', bottom: '' };
}
