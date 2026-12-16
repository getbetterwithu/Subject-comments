/** 시작 화면 (메인 담당). 규칙은 docs/UI.md */
import { registerScreen } from '../router';
import { html } from '../ui';

registerScreen({
  id: 'start',
  render(root) {
    root.classList.add('body');
    root.innerHTML = html`<h2 class="h2">시작</h2>`.s;
  },
});
