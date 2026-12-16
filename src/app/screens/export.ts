/** 내보내기 화면 (메인 담당). 규칙은 docs/UI.md */
import { registerScreen } from '../router';
import { html } from '../ui';

registerScreen({
  id: 'export',
  render(root) {
    root.classList.add('body');
    root.innerHTML = html`<h2 class="h2">내보내기</h2>`.s;
  },
});
