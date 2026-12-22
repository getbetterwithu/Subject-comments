/**
 * 종합의견 「초안·내보내기」 화면 자리(갈래 C가 채움). 아직 main.ts에 등록하지 않아 앱에는 보이지 않는다.
 * 서버 부르기는 ../api.ts의 hrApi만 쓰고, 모양은 세특 화면의 class 이름을 그대로 쓴다(새 CSS를 만들지 않음).
 */
import { registerScreen } from '../../app/router';
import { html } from '../../app/ui';

registerScreen({
  id: 'hrDrafts',
  render(root) {
    root.innerHTML = html`<div class="card"><p>「초안·내보내기」 화면을 준비하고 있습니다.</p></div>`.s;
  },
});
