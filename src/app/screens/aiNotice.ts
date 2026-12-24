/**
 * 앱 창 안의 AI 안내 두 가지(시안 1안 모양):
 * - login: AI 로그인이 필요할 때
 * - install: 이 컴퓨터에서 AI 프로그램을 찾지 못했을 때
 */
import type { AiId, AiInfo } from '../aiChoice';
import { AI_TEXT } from '../aiText';
import { html, raw, type Safe } from '../ui';

export type AiNoticeKind = 'login' | 'install';

const ICON_KEY = raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="12" r="4"/><path d="M12 12h9M17 12v3M20 12v2"/></svg>');
const ICON_OFF = raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m0 0l-4-4m4 4l4-4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>');
const ICON_REFRESH = raw('<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"/><path d="M21 3v5h-5"/></svg>');

export interface AiNoticeProps {
  kind: AiNoticeKind;
  /** 로그인 대상 AI(login일 때) */
  target?: { id: AiId; label: string };
  checking?: boolean;
}

/** 대문이나 안내 영역에 바로 넣는 1안 안내 카드 */
export function renderAiNoticeCard(props: AiNoticeProps): Safe {
  const isLogin = props.kind === 'login';
  const name = props.target?.label ?? 'AI';
  const title = isLogin ? `${name}에 로그인해 주세요` : 'AI 프로그램을 찾지 못했습니다';
  // AI가 필요 없는 1단계와 응답 올리기는 지금 할 수 있음을 함께 알림
  const lead = isLogin
    ? '로그인해야 2단계(역량 순서·표현 정하기·초안)를 할 수 있습니다. 1단계(설문 만들기)와 응답 올리기는 「시작하기」로 지금 하실 수 있습니다.'
    : '2단계(역량 순서·표현 정하기·초안)를 하려면 이 컴퓨터에 AI 프로그램이 있어야 합니다. 1단계(설문 만들기)와 응답 올리기는 「시작하기」로 지금 하실 수 있습니다.';
  const steps = isLogin
    ? [
        '「로그인 창 열기」를 누릅니다.',
        '열린 창에서 로그인하고 「허용」을 누릅니다.',
        '이 창으로 돌아와 「다시 확인」을 누릅니다.',
      ]
    : [
        '「설치 안내 보기」에서 구독 중인 AI를 설치합니다.',
        '설치를 마치면 「다시 확인」을 누릅니다.',
      ];
  const primaryAct = isLogin && props.target
    ? html`<button type="button" class="btn primary" data-ai-login="${props.target.id}">${AI_TEXT.loginBtn}</button>`
    : html`<button type="button" class="btn primary" data-ai-guide>${AI_TEXT.installGuide}</button>`;

  return html`<div class="ai-notice-dlg ${isLogin ? 'is-login' : 'is-install'}" role="note">
    <div class="ai-notice-head">
      <div class="ai-notice-ic ${isLogin ? 'warn' : 'bad'}">${isLogin ? ICON_KEY : ICON_OFF}</div>
      <div>
        <span class="ai-notice-pill ${isLogin ? 'warn' : 'bad'}">${isLogin ? AI_TEXT.login : AI_TEXT.install}</span>
        <h3>${title}</h3>
        <p>${lead}</p>
      </div>
    </div>
    <div class="ai-notice-box">
      ${steps.map((text, idx) => html`<div><em>${idx + 1}</em><span>${text}</span></div>`)}
    </div>
    <div class="ai-notice-foot">
      <button type="button" class="btn ghost" data-ai-pick-other>다른 AI 고르기</button>
      <button type="button" class="btn ghost" data-ai-keys>직접 API 키 넣기</button>
      <span class="sp"></span>
      <button type="button" class="btn" data-ai-refresh ${props.checking ? raw('disabled') : ''}>${ICON_REFRESH}${AI_TEXT.recheck}</button>
      ${primaryAct}
    </div>
  </div>`;
}

/** 목록에서 가장 알맞은 안내 종류(login 우선 → install)를 고른다. */
export function pickAiNotice(list: readonly AiInfo[]): AiNoticeProps | null {
  if (!list.length || list.some((x) => x.state === 'ready' || x.state === 'checking')) return null;
  const login = list.find((x) => x.state === 'login');
  if (login) return { kind: 'login', target: { id: login.id, label: login.label } };
  return { kind: 'install' };
}
