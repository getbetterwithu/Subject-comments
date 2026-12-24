/**
 * 대문: 맨 먼저 AI 프로그램(클로드 코드·코덱스·안티그래비티)을 확인하고,
 * 「세부능력 및 특기사항 작성기」/「행동특성 및 종합의견 작성기」 가운데 하나를 고름.
 * 자리 배치와 모양은 시안 210 대문 2안(남색 머리띠)을 따름.
 */
import './home.css';
import { isMock } from '../ai';
import { isLocalApp, type AiId, type AiInfo } from '../aiChoice';
import { AI_NAME, AI_TEXT, gateOf } from '../aiText';
import { demoSubjects, isDemo, listJobs, mySubject } from '../jobs';
import { runStartDemo } from '../jobAction';
import { CLOSE_NOTICE } from '../quitSave';
import { registerScreen, refresh, show } from '../router';
import { activeFormJob } from '../steps.logic';
import { state } from '../store';
import { html, on, raw, type Safe } from '../ui';
import { bindAiPicker, currentAiStatus, isAiChecking, onAiPickerChange, refreshAiStatus } from './aiPicker';
import { pickAiNotice, renderAiNoticeCard } from './aiNotice';
import { AI_KEYS_EVENT } from './settings';
import { formScreen } from './units.logic';
import { openPractice } from '../../homeroom/practice';
import { hrClasses, hrLoaded, hrLoadError, hrView, isPracticeView, loadHr } from '../../homeroom/session';

let err = '';
let picked: 'seteuk' | 'hr' = 'seteuk';
/** 처음 한 번만 저절로 확인함(실패해도 거듭 부르지 않게). 다시 하려면 「다시 확인」 */
let askedAi = false;

const ICON_BOOK = raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19V5a2 2 0 0 1 2-2h12v18H6a2 2 0 0 1-2-2z"/><path d="M8 7h6M8 11h6"/></svg>');
const ICON_PEOPLE = raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M16 5.5a3 3 0 0 1 0 5.5M18 14c2 .7 3 2.6 3 6"/></svg>');
const LETTER: Record<AiId, string> = { claude: 'C', codex: 'X', antigravity: 'A' };

/** 대문이 떠 있는 동안 AI 상태가 바뀌면 다시 그림(그릴 때마다 하나만 걸어 둠) */
let unwatch: (() => void) | null = null;

function aiCard(a: AiInfo, chosen: AiId | null): Safe {
  const act =
    a.state === 'login'
      ? html`<button type="button" class="btn" data-ai-login="${a.id}">${AI_TEXT.loginBtn}</button>`
      : a.state === 'install'
        ? html`<button type="button" class="btn" data-ai-guide>${AI_TEXT.installGuide}</button>`
        : a.state === 'ready' && chosen !== a.id
          ? html`<button type="button" class="btn" data-ai-choose="${a.id}">이 AI로 쓰기</button>`
          : a.state === 'ready'
            ? html`<span class="chip acc">글을 쓸 AI</span>`
            : '';
  return html`<div class="card home-ai ${a.state} ${chosen === a.id ? 'chosen' : ''}" data-ai-id="${a.id}">
    <div class="ic" aria-hidden="true">${LETTER[a.id]}</div><div class="nm">${AI_NAME[a.id]}</div><div class="st">${AI_TEXT[a.state]}</div>
    <div class="act">${act}</div>
  </div>`;
}

function recentSeteuk(): string {
  const jobs = listJobs().filter((j) => j.kind === 'real');
  if (!jobs.length) return '최근 작업: 없음';
  const last = [...jobs].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]!;
  return `최근 작업: ${last.name}`;
}

function recentHr(): string {
  const list = (hrClasses() ?? []).filter((c) => !isPracticeView(c));
  if (!list.length) return hrLoaded() ? '최근 작업: 없음' : '';
  return `최근 작업: ${list[0]!.title}`;
}

function render(root: HTMLElement): void {
  unwatch?.();
  unwatch = onAiPickerChange(() => {
    if (root.isConnected && state().screen === 'home') refresh();
  });
  const local = isLocalApp() && !isMock();
  const st = local ? currentAiStatus() : null;
  if (local && !st && !isAiChecking() && !askedAi) {
    askedAi = true;
    void refreshAiStatus().then(() => state().screen === 'home' && refresh());
  }
  if (local && !hrLoaded() && !hrLoadError()) void loadHr().then(() => state().screen === 'home' && refresh());
  const gate = local ? gateOf(st) : 'ready';
  const noAi = gate === 'none';
  const chosen = st?.chosen ?? null;
  const chosenNote = !local
    ? '이 컴퓨터에 설치한 앱이 아니어서 AI 프로그램 확인을 건너뜁니다.'
    : gate === 'checking'
      ? AI_TEXT.checkingLead
      : chosen
        ? `${AI_NAME[chosen]}로 글을 씁니다.`
        : noAi
          ? '쓸 수 있는 AI 프로그램이 아직 없습니다.'
          : '준비된 AI 가운데 하나를 「이 AI로 쓰기」로 골라 주세요.';

  // 단계 칸 글은 「·」 사이 마디를 한 덩어리로 묶어 마디 안에서 줄이 바뀌지 않게 함
  const parts = (t: string): Safe => raw(t.split(' · ').map((w) => html`<span class="w">${w}</span>`.s).join(' · '));
  const appCard = (id: 'seteuk' | 'hr', o: { icon: Safe; title: string; lead: string; stage2: string; only: string; recent: string; listBtn?: boolean; off?: string }): Safe =>
    html`<article class="card home-app ${picked === id ? 'picked' : ''}" data-home-app="${id}">
      <div class="head"><div class="ic">${o.icon}</div><h3>${o.title}</h3></div>
      <div class="body">
        <p class="lead">${o.lead}</p>
        <div class="flow">
          <div class="stage"><b>1단계</b><span>${parts('설문 만들기 · 응답 받기')}</span></div>
          <div class="arrow" aria-hidden="true">→</div>
          <div class="stage"><b>2단계</b><span>${parts(o.stage2)}</span></div>
        </div>
        <p class="only">${o.only}</p>
        ${o.off ? html`<p class="dim" role="note">${o.off}</p>` : ''}
        <div class="foot">
          <span class="recent">${o.recent}</span>
          ${o.listBtn ? html`<button type="button" class="btn sm ghost" data-go="start">작업 목록</button>` : ''}
          <span class="grow"></span>
          <button type="button" class="btn" data-home-try="${id}" ${noAi || o.off ? raw('disabled') : ''}>응답 없이 2단계 해 보기</button>
          <button type="button" class="btn go big" data-home-start="${id}" ${o.off ? raw('disabled') : ''}>시작하기</button>
        </div>
      </div>
    </article>`;

  const showCloseNotice = isLocalApp() && !isDemo() && !(typeof location !== 'undefined' && /(^#|[#&])demo\b/.test(location.hash));
  const hasRealJobs = listJobs().some((j) => j.kind === 'real');
  const noAiNotice = local && st ? pickAiNotice(st.list) : null;
  root.innerHTML = html`<div class="home plan-b">
    ${showCloseNotice
      ? html`<div class="home-close-notice" role="note"><span>${CLOSE_NOTICE}</span></div>`
      : ''}
    ${local
      ? html`<section class="home-sec">
          <div class="sec-h"><span class="num">먼저</span><h2>AI 프로그램 확인</h2><p>셋 가운데 하나만 준비되어 있으면 됩니다.</p></div>
          ${st && st.list.length
            ? html`<div class="home-ai-list">${st.list.map((a) => aiCard(a, chosen))}</div>`
            : html`<div class="card home-ai checking"><div class="nm">${AI_TEXT.checkingTitle}</div><div class="st">${AI_TEXT.checking}</div></div>`}
          <div class="home-ai-foot"><p>${chosenNote}</p><span class="grow"></span><button type="button" class="btn" data-ai-refresh ${isAiChecking() ? raw('disabled') : ''}>${AI_TEXT.recheck}</button></div>
        </section>
        ${noAiNotice ? renderAiNoticeCard({ ...noAiNotice, checking: isAiChecking() }) : noAi ? html`<div class="home-notice" role="note">2단계(역량 순서·표현 정하기·초안)에는 AI가 필요합니다. 위에서 「${AI_TEXT.installGuide}」나 「${AI_TEXT.loginBtn}」을 누른 뒤 「${AI_TEXT.recheck}」을 눌러 주세요. 1단계(설문 만들기)와 응답 올리기는 「시작하기」로 지금 하실 수 있습니다.</div>` : ''}`
      : html`<p class="dim">${chosenNote}</p>`}
    ${err ? html`<p class="err" role="alert">${err}</p>` : ''}
    <section class="home-sec">
      <div class="sec-h"><span class="num">그다음</span><h2>무엇을 쓸까요?</h2></div>
      <div class="home-apps">
        ${appCard('seteuk', {
          icon: ICON_BOOK,
          title: '세부능력 및 특기사항 작성기',
          lead: '과목 수업에서 학생이 한 활동을 설문으로 모아, 활동에서 드러난 역량과 교사의 판단을 담은 초안을 씁니다.',
          stage2: '역량 순서 · 표현 정하기 · 초안',
          only: '교과역량과 단원으로 문항을 만들고 주요 활동을 고릅니다.',
          recent: recentSeteuk(),
          listBtn: hasRealJobs,
        })}
        ${appCard('hr', {
          icon: ICON_PEOPLE,
          title: '행동특성 및 종합의견 작성기',
          lead: '담임 반 학생의 생활 모습을 설문으로 모아, 교사가 본 모습과 판단을 담은 300자 초안을 씁니다.',
          stage2: '생활역량 순서 · 표현 정하기 · 초안',
          only: '생활역량 6묶음과 1인 1역을 씁니다. 300자(900바이트)로 맞춥니다.',
          recent: local ? recentHr() : '',
          off: local ? undefined : '이 컴퓨터에 설치한 앱에서만 쓸 수 있습니다.',
        })}
      </div>
    </section>
  </div>`.s;

  bindAiPicker(root, refresh);
  on(root, 'click', '[data-ai-pick-other]', () => {
    root.querySelector<HTMLElement>('.home-ai-list')?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  });
  // 「직접 API 키 넣기」는 설정의 키 입력칸을 펼쳐 엶(settings.ts openApiKeys)
  on(root, 'click', '[data-ai-keys]', () => document.dispatchEvent(new CustomEvent(AI_KEYS_EVENT)));
  // 「설치 안내 보기」(data-ai-guide)는 bindAiPicker가 설정 화면의 openAiInstall()로 보냄
  on(root, 'click', '[data-home-app]', (card, ev) => {
    if ((ev.target as Element).closest('button')) return;
    picked = card.dataset.homeApp as 'seteuk' | 'hr';
    root.querySelectorAll('[data-home-app]').forEach((x) => x.classList.toggle('picked', x === card));
  });

  on(root, 'click', '[data-home-start]', (b) => {
    err = '';
    picked = b.dataset.homeStart as 'seteuk' | 'hr';
    if (picked === 'seteuk') {
      const form = activeFormJob(state());
      show(form && !form.made ? formScreen(form) : 'subject');
      return;
    }
    const v = hrView();
    show(v && !isPracticeView(v) ? (v.summary.students.length ? 'hrUpload' : 'hrSurvey') : 'hrClass');
  });
  on(root, 'click', '[data-home-try]', (b) => {
    err = '';
    picked = b.dataset.homeTry as 'seteuk' | 'hr';
    if (picked === 'seteuk') {
      // 세특은 지금 있는 체험(지어낸 응답) 길
      void runStartDemo(mySubject() || demoSubjects()[0] || '과학', b, show);
      return;
    }
    (b as HTMLButtonElement).disabled = true;
    void openPractice().then(
      () => show('hrRank'),
      (e: unknown) => {
        err = e instanceof Error && e.message ? e.message : '연습 반을 열지 못했습니다.';
        refresh();
      },
    );
  });
}

registerScreen({ id: 'home', render });

/** 시험용: 처음 확인을 다시 하게 함 */
export function resetHomeForTest(): void {
  askedAi = false;
  err = '';
  picked = 'seteuk';
}
