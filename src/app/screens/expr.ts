/** 표현 월드컵 화면 (Opus B 담당). 규칙은 docs/UI.md */
import { registerScreen } from '../router';
import { html } from '../ui';

registerScreen({
  id: 'expr',
  render(root) {
    root.classList.add('body');
    root.innerHTML = html`<h2 class="h2">표현 월드컵</h2>`.s;
  },
});
