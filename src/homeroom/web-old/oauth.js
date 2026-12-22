(function () {
  'use strict';
  // 구글 권한 창이 돌아오는 곳. 받은 토큰을 주소창에서 먼저 지우고, 작성기 화면에 넘긴 뒤 창을 닫음.
  // 토큰은 어디에도 저장하지 않음.
  var CHANNEL = 'haengteuk.google.oauth';
  var msgEl = document.getElementById('msg');
  var p = new URLSearchParams(location.hash.replace(/^#/, ''));
  var st = p.get('state');
  var token = p.get('access_token');
  var error = p.get('error');
  if (!st || (!token && !error) || typeof BroadcastChannel === 'undefined') {
    msgEl.textContent = '이 창은 닫아도 됩니다.';
    return;
  }
  history.replaceState(null, '', location.pathname);
  var msg = { state: st };
  if (token) msg.accessToken = token;
  if (error) msg.error = error;
  var ch = new BroadcastChannel(CHANNEL);
  var settled = false;
  ch.onmessage = function (ev) {
    var d = ev.data;
    if (settled || !d || d.type !== 'ack' || d.state !== st) return;
    settled = true;
    ch.close();
    msgEl.textContent = '권한을 받았습니다. 이 창은 닫아도 됩니다.';
    window.close();
  };
  ch.postMessage(msg);
  setTimeout(function () {
    if (settled) return;
    settled = true;
    ch.close();
    msgEl.textContent = error
      ? '구글 권한 허용을 마치지 못했습니다. 작성기 화면에서 단추를 다시 눌러 주세요.'
      : '권한은 받았지만 작성기 화면을 찾지 못했습니다. 작성기 화면에서 단추를 다시 눌러 주세요.';
  }, 2000);
})();
