/** 역량 월드컵 화면 (Opus A 담당). 규칙은 docs/UI.md */
import { registerScreen } from '../router';
import { html } from '../ui';

registerScreen({
  id: 'cup',
  render(root) {
    root.classList.add('body');
    root.innerHTML = html`<h2 class="h2">역량 월드컵</h2>`.s;
  },
});
