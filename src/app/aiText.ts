/**
 * AI 확인 문구와 설치 안내 주소. 대문·설정·AI 고르기 창·종합의견 화면이 모두 이것만 쓴다.
 * 문구는 종합의견 작성기의 AI 확인(옛 web/aiGate.js)과 같게 맞춤.
 */
import type { AiId, AiInfo, AiStatus } from './aiChoice';

export const AI_TEXT = {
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
  blocked: 'AI 프로그램을 먼저 연결해 주세요.',
} as const;

/** 공식 설치 안내 주소(설정 화면의 설치 안내가 씀) */
export const AI_INSTALL_URL: Record<AiId, string> = {
  claude: 'https://docs.anthropic.com/en/docs/claude-code/setup',
  codex: 'https://developers.openai.com/codex/cli',
  antigravity: 'https://antigravity.google/download',
};

/** 대문에 보이는 프로그램 이름 */
export const AI_NAME: Record<AiId, string> = { claude: '클로드 코드', codex: '코덱스', antigravity: '안티그래비티' };

/** 'ready': 쓸 수 있는 AI가 있음 / 'checking': 아직 확인 중이고 쓸 수 있는 것은 아직 없음 / 'none': 하나도 없음 */
export function gateOf(status: AiStatus | null): 'ready' | 'checking' | 'none' {
  const list = status?.list ?? [];
  if (list.some((a) => a.state === 'ready')) return 'ready';
  if (!list.length || list.some((a) => a.state === 'checking')) return 'checking';
  return 'none';
}

export const stateWord = (state: AiInfo['state']): string => AI_TEXT[state];
