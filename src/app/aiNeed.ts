/**
 * AI가 필요한 곳(역량 순서 정하기 · 표현 정하기 · 초안)에서 쓸 AI가 없을 때 보이는 안내.
 * 무엇이 비었는지(설치·로그인·API 키)를 적고, 설정의 「AI 연결」로 가는 단추를 둠.
 * 1단계(과목·단원 고르기, 문항 고치기, 설문 만들기)와 응답 올리기는 AI 없이 할 수 있음을 함께 알림.
 */
import { hasDirectAi, isMock } from './ai';
import { isLocalApp } from './aiChoice';
import { AI_NAME, AI_TEXT, gateOf, stateWord } from './aiText';
import { listKeys, LOCAL_BRIDGE_ID } from './keyStore';
import { AI_INSTALL_EVENT, currentAiStatus, refreshAiStatus } from './screens/aiPicker';
import { html, on, type Safe } from './ui';

export interface AiGap {
  /** 한 줄 제목 */
  title: string;
  /** 비어 있는 것(한 줄씩) */
  items: string[];
  /** 이 컴퓨터에 설치한 앱인지(설치 안내 단추를 함께 보임) */
  local: boolean;
}

/** AI가 없어서 막혔다는 뜻의 오류 문구인지(키 없음 · 고르지 않음 등) */
export const isNoAiMessage = (msg: string): boolean => /^API 키가 없습니다$/.test(msg.trim());

const userKeys = () => listKeys().filter((k) => k.id !== LOCAL_BRIDGE_ID);

/**
 * 지금 AI를 쓸 수 없으면 무엇이 비었는지, 쓸 수 있거나 아직 확인 중이면 null.
 * - 체험용 가짜 AI나 키 없이 도는 연결이면 null
 * - 직접 넣은 API 키가 하나라도 있으면 null(막힌 키는 부를 때 따로 알림)
 * - 설치한 앱: AI 프로그램 확인이 끝났는데 쓸 수 있는 것이 하나도 없을 때
 * - 웹: API 키가 하나도 없을 때
 */
export function aiGap(): AiGap | null {
  if (isMock() || hasDirectAi()) return null;
  if (userKeys().length) return null;
  const local = isLocalApp() || listKeys().some((k) => k.id === LOCAL_BRIDGE_ID);
  if (local) {
    const st = currentAiStatus();
    if (!st || gateOf(st) !== 'none') return null;
    return {
      title: '쓸 수 있는 AI가 아직 없습니다',
      items: [...st.list.map((a) => `${AI_NAME[a.id]}: ${stateWord(a.state)}`), '직접 넣은 API 키: 없음'],
      local: true,
    };
  }
  return { title: '연결된 AI가 없습니다', items: ['넣은 API 키: 없음', '이 컴퓨터에 설치한 앱: 아님'], local: false };
}

/** 지금 상태로 안내가 필요한지 판단(작업군51 C2). 지난 오류 글이 아니라 지금 쓸 AI가 있는지로 정하고, 설치 앱에서 상태를 아직 못 읽었을 때만 키 없음 오류를 안내로 돌려줌 */
export function aiGapFor(errMsg = ''): AiGap | null {
  const gap = aiGap();
  if (gap) return gap;
  if (!isNoAiMessage(errMsg)) return null;
  if (isMock() || hasDirectAi() || userKeys().length) return null;
  // 키 없이 도는 연결(로컬 다리)이 있으면 지금 쓸 수 있는 것으로 봄
  if (listKeys().some((k) => k.id === LOCAL_BRIDGE_ID)) return null;
  // 설치 앱에서 AI 상태를 아직 읽지 못했으면 아직 쓸 수 있는지 모르므로 옛 안내 카드를 돌려줌
  if (isLocalApp() && !currentAiStatus()) return { title: '연결된 AI가 없습니다', items: ['넣은 API 키: 없음'], local: false };
  return null;
}

/**
 * 안내 카드. what: 막힌 일(예: 「역량 순서 정하기」). 비우면 2단계 전체를 미리 알리는 말로 씀
 * leadText: 화면에 맞는 안내 문장을 따로 정할 때(없으면 what에 맞는 기본 문장)
 */
export function renderAiGap(gap: AiGap, what = '', leadText?: string): Safe {
  const lead = leadText ?? (what
    ? `${what}에는 AI가 필요합니다. 아래에서 빈 것을 채운 뒤 「다시 확인」을 눌러 주세요.`
    : '2단계(역량 순서 정하기 · 표현 정하기 · 초안)에는 AI가 필요합니다. 1단계(과목·단원 고르기, 문항 고치기, 설문 만들기)와 응답 올리기는 지금 바로 하실 수 있습니다.');
  return html`<div class="card ai-gap" role="note" data-ai-gap>
    <h3 class="h3">${gap.title}</h3>
    <p class="lead">${lead}</p>
    <ul class="ai-gap-list">${gap.items.map((x) => html`<li>${x}</li>`)}</ul>
    <div class="btns">
      <button type="button" class="btn primary" data-ai-gap-settings>설정에서 AI 연결하기</button>
      ${gap.local ? html`<button type="button" class="btn" data-ai-gap-install>${AI_TEXT.installGuide}</button>` : ''}
      ${what ? html`<button type="button" class="btn" data-ai-gap-recheck>${AI_TEXT.recheck}</button>` : ''}
    </div>
  </div>`;
}

/** 카드의 단추를 엮음. openAi: 설정의 「AI 연결」 칸을 여는 일, recheck: 「다시 확인」을 누르면 할 일(보통 화면 다시 그리기) */
export function bindAiGap(root: HTMLElement, openAi: () => void, recheck: () => void): void {
  on(root, 'click', '[data-ai-gap-settings]', openAi);
  on(root, 'click', '[data-ai-gap-install]', () => document.dispatchEvent(new CustomEvent(AI_INSTALL_EVENT)));
  // 설치·로그인을 마치고 돌아왔을 수 있으므로 AI 상태를 새로 읽은 뒤 다시 그림
  on(root, 'click', '[data-ai-gap-recheck]', () => void refreshAiStatus(true).finally(recheck));
}
