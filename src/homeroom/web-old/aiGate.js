/* AI 먼저 확인하기: 쓸 수 있는 AI가 하나도 없으면 작업을 시작하기 전에 AI 연결부터 하게 함.
 * 세특·종합의견 두 앱이 같은 흐름과 같은 문구를 쓰도록 판단과 문구를 이 파일 하나에 모음. */
(function (root) {
  'use strict';

  var TEXT = {
    title: 'AI 프로그램이 하나 있어야 글을 쓸 수 있습니다',
    lead: '이 앱은 선생님 컴퓨터에 설치하고 로그인한 AI 프로그램으로 글을 씁니다. 아래 셋 가운데 하나만 준비하면 됩니다.',
    checkingTitle: 'AI 프로그램을 확인하고 있습니다',
    checkingLead: '이 컴퓨터에서 쓸 수 있는 AI 프로그램을 찾는 중입니다. 잠시만 기다려 주세요.',
    install: '설치 필요',
    login: '로그인 필요',
    checking: '확인 중',
    ready: '사용 가능',
    loginBtn: '로그인 창 열기',
    installGuide: '설치 안내 보기',
    installNote: '설치한 뒤 「다시 확인」을 눌러 주세요.',
    loginNote: '로그인 창에서 선생님 계정으로 로그인한 뒤 「다시 확인」을 눌러 주세요.',
    recheck: '다시 확인',
    blocked: 'AI 프로그램을 먼저 연결해 주세요.'
  };

  /** 공식 설치 안내 */
  var INSTALL_URL = {
    claude: 'https://docs.anthropic.com/en/docs/claude-code/setup',
    codex: 'https://developers.openai.com/codex/cli',
    antigravity: 'https://antigravity.google/download'
  };

  /** 'ready': 쓸 수 있는 AI가 있음 / 'checking': 아직 확인 중이고 쓸 수 있는 것은 아직 없음 / 'none': 하나도 없음 */
  function gateOf(status) {
    var list = (status && Array.isArray(status.list)) ? status.list : [];
    if (list.some(function (a) { return a.state === 'ready'; })) return 'ready';
    if (!list.length || list.some(function (a) { return a.state === 'checking'; })) return 'checking';
    return 'none';
  }

  function labelOf(state) {
    return state === 'ready' ? TEXT.ready : state === 'login' ? TEXT.login : state === 'checking' ? TEXT.checking : TEXT.install;
  }

  var api = { TEXT: TEXT, INSTALL_URL: INSTALL_URL, gateOf: gateOf, labelOf: labelOf };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AiGate = api;
})(typeof window !== 'undefined' ? window : globalThis);
