/** 작업 표 화면 (메인 담당). 규칙은 docs/UI.md */
import { registerScreen } from '../router';
import { html } from '../ui';

registerScreen({
  id: 'work',
  render(root) {
    root.classList.add('body');
    root.innerHTML = html`<h2 class="h2">작업 표</h2>`.s;
  },
});
