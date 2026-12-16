/** 말투 화면 (Opus B 담당). 규칙은 docs/UI.md */
import { registerScreen } from '../router';
import { html } from '../ui';

registerScreen({
  id: 'tone',
  render(root) {
    root.classList.add('body');
    root.innerHTML = html`<h2 class="h2">말투</h2>`.s;
  },
});
