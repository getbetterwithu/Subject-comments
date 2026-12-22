/**
 * 앱 창이 열릴 때 잠깐 보이는 「켜지는 화면」(시안 1안 모양).
 * 외부 그림 없이 인라인 SVG(짙은 청록 바탕에 펼친 기록부와 금빛 책갈피)로 그린다.
 */
import { APP_NAME } from '../appName';
import { html, raw } from '../ui';

const BRAND_ICON = `<svg viewBox="0 0 64 64" width="96" height="96" aria-hidden="true">
  <defs>
    <linearGradient id="bs-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1F6F77"/><stop offset=".55" stop-color="#134E55"/><stop offset="1" stop-color="#0A2D31"/></linearGradient>
    <linearGradient id="bs-gloss" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <linearGradient id="bs-page" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFDF8"/><stop offset="1" stop-color="#EFE5D2"/></linearGradient>
    <linearGradient id="bs-brass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E2C48E"/><stop offset="1" stop-color="#B08A4C"/></linearGradient>
  </defs>
  <rect x="2" y="2" width="60" height="60" rx="15" fill="url(#bs-bg)"/>
  <rect x="2" y="2" width="60" height="60" rx="15" fill="url(#bs-gloss)"/>
  <rect x="2.5" y="2.5" width="59" height="59" rx="14.5" fill="none" stroke="#fff" stroke-opacity=".14"/>
  <path d="M12 20.5c6.5-2.2 13-1.6 19.2 2.2v26.2c-6.2-3.6-12.7-4.2-19.2-2V20.5Z" fill="url(#bs-page)"/>
  <path d="M52 20.5c-6.5-2.2-13-1.6-19.2 2.2v26.2c6.2-3.6 12.7-4.2 19.2-2V20.5Z" fill="url(#bs-page)"/>
  <path d="M32 22.6v26.6" stroke="#0A2D31" stroke-opacity=".35" stroke-width="1.2"/>
  <path d="M16 27.2c3.6-.9 7.4-.5 11 1.1M16 31.8c3.6-.9 7.4-.5 11 1.1M16 36.4c3.6-.9 7.4-.5 11 1.1" stroke="#134E55" stroke-opacity=".45" stroke-width="1.6" stroke-linecap="round"/>
  <path d="M37 28.3c3.6-1.6 7.4-2 11-1.1M37 32.9c3.6-1.6 7.4-2 11-1.1" stroke="#134E55" stroke-opacity=".45" stroke-width="1.6" stroke-linecap="round"/>
  <path d="M41 12h7v17l-3.5-2.6L41 29V12Z" fill="url(#bs-brass)"/>
</svg>`;

export function mountBootSplash(host: HTMLElement | null): void {
  if (!host) return;
  host.innerHTML = html`<div class="boot-splash" role="status" aria-live="polite">
    <div class="boot-splash-mid">
      ${raw(BRAND_ICON)}
      <h1>${APP_NAME}</h1>
      <p class="boot-splash-sub">세부능력 및 특기사항 · 행동특성 및 종합의견</p>
      <div class="boot-splash-bar"><i></i></div>
      <div class="boot-splash-state">준비 중</div>
    </div>
  </div>`.s;
}
