/** 설정 화면 (메인 담당). 규칙은 docs/UI.md */
import { registerScreen } from '../router';
import { html } from '../ui';

registerScreen({
  id: 'settings',
  render(root) {
    root.classList.add('body');
    root.innerHTML = html`<h2 class="h2">설정</h2>`.s;
  },
});
