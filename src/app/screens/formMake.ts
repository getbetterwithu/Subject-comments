/**
 * 설문 만들기 화면.
 * 단추를 누를 때만 구글에 만들고, 만드는 중에는 다시 누르지 못한다.
 * 계정 주소는 이 앱이 받지 않으므로 화면에 적지 않는다.
 * 접속 정책이 구글 설문을 막으면 만들기 단추를 끄고, 붙여 넣기 글을 같은 화면에 둔다.
 */
import './formMake.css';
import type { FormJob } from '../../types';
import { driveConfig } from '../../drive/config';
import { DriveError } from '../../drive/errors';
import { currentToken, requestToken as requestDriveToken } from '../../drive/oauth';
import { buildAppsScript, createGoogleForm, editTitle, creationBlocks, FormError, type FetchLike } from '../../forms';
import { runStartDemo } from '../jobAction';
import { openQrModal, qrSvgHtml, saveQrPng } from './qr';
import { registerScreen, show } from '../router';
import { state, update } from '../store';
import { html, on, raw, CONFIRM_MS } from '../ui';

const FORMS_ORIGIN = 'https://forms.googleapis.com';

export interface PageFacts {
  protocol: string;
  hostname: string;
  origin: string;
  pathname: string;
  /** 설정에 적힌 돌아올 주소. 비어 있으면 지금 페이지 */
  redirectUri: string;
  clientIdPresent: boolean;
  /** connect-src 원본 목록. 정책이 없으면 null. 여러 정책이면 각각 */
  connectSrc: string[] | null;
}

export interface CreateGate {
  /** 이 화면에서 Forms API로 설문을 만들 수 있는지 */
  canCreate: boolean;
  /**
   * 로그인 창을 여는 것 자체가 접속 정책으로 막히는지.
   * 지금 로그인은 팝업 이동이고 토큰은 주소 해시로 돌아오므로, connect-src로는 막히지 않는다.
   */
  loginNavBlocked: boolean;
  /** 콘솔의 승인된 리디렉션 URI와 같아야 하는 주소 */
  redirectUri: string;
  /** 만들지 못할 때 선생님에게 보일 말 */
  reason: string;
}

export interface FormMakeEnv {
  requestToken?: () => Promise<{ accessToken: string }>;
  fetchImpl?: FetchLike;
  now?: () => string;
  copy?: (text: string) => Promise<void>;
  hasToken?: () => boolean;
  openQuestions?: () => void;
  page?: PageFacts;
}

interface Session {
  creating: boolean;
  waitingLogin: boolean;
  error: string;
  notice: string;
}

/** 페이지에 걸린 connect-src. 없으면 null */
export function readConnectSrc(doc: Document = document): string[] | null {
  const lists: string[] = [];
  for (const node of doc.querySelectorAll('meta[http-equiv="Content-Security-Policy"]')) {
    const content = (node as HTMLMetaElement).content;
    const matched = content.match(/(?:^|;)\s*connect-src\s+([^;]*)/i);
    if (matched?.[1]) lists.push(matched[1].trim());
  }
  return lists.length ? lists : null;
}

function allowsForms(sourceList: string): boolean {
  return sourceList.split(/\s+/).some((part) => part === FORMS_ORIGIN || part === 'https:' || part === '*');
}

/**
 * 코드만으로 보는 만들기 가능 여부. 네트워크는 열지 않는다.
 * 스킬 화면(http://127.0.0.1:4780/)도 connect-src에 구글 설문이 열려 있어 호스트·설정이 맞으면 canCreate가 참이다.
 */
export function createGate(page: PageFacts): CreateGate {
  const redirectUri = page.redirectUri.trim() || `${page.origin}${page.pathname}`;
  const loopback = page.protocol === 'http:' && (page.hostname === 'localhost' || page.hostname === '127.0.0.1');
  const hostOk = page.clientIdPresent && (page.protocol === 'https:' || loopback);
  const connectOk = page.connectSrc === null || page.connectSrc.every(allowsForms);
  let reason = '';
  if (!hostOk) reason = '이 화면 주소에서는 구글 로그인으로 설문을 만들지 못합니다. 아래 글을 복사해 만드세요.';
  else if (!connectOk) reason = '이 화면은 구글 설문 주소로 연결하지 못하게 막혀 있습니다. 로그인 창이 떠도 앱이 설문을 만들지 못합니다. 아래 글을 복사해 만드세요.';
  return { canCreate: hostOk && connectOk, loginNavBlocked: false, redirectUri, reason };
}

function pageFacts(): PageFacts {
  const cfg = driveConfig();
  return {
    protocol: location.protocol,
    hostname: location.hostname,
    origin: location.origin,
    pathname: location.pathname,
    redirectUri: cfg.redirectUri,
    clientIdPresent: cfg.clientId.trim() !== '',
    connectSrc: readConnectSrc(),
  };
}

function jobOf(): FormJob | null {
  const s = state();
  const id = s.formId;
  if (!id) return null;
  return (s.forms ?? []).find((job) => job.id === id) ?? null;
}

function browserFetch(): FetchLike {
  return async (url, init) => {
    const res = await fetch(url, init);
    return { ok: res.ok, status: res.status, json: () => res.json() as Promise<unknown> };
  };
}

async function defaultCopy(text: string): Promise<void> {
  if (!navigator.clipboard?.writeText) throw new Error('이 브라우저에서는 복사 단추를 쓸 수 없습니다. 글을 선택해 복사해 주세요.');
  await navigator.clipboard.writeText(text);
}

function teacherMessage(error: unknown, token: string): string {
  const raw = error instanceof Error ? error.message : '설문을 만들지 못했습니다.';
  const message = token && raw.includes(token) ? '설문을 만들지 못했습니다.' : raw;
  if (error instanceof DriveError && error.kind === 'timeout') {
    return `${message} 설문은 만들어지지 않았습니다.`;
  }
  return message;
}

function scriptText(job: FormJob): { text: string; error: string } {
  try {
    return { text: buildAppsScript(job.template), error: '' };
  } catch (error) {
    return { text: '', error: teacherMessage(error, '') };
  }
}

export function renderFormMake(root: HTMLElement, env: FormMakeEnv = {}): void {
  root.classList.add('body');
  const session: Session = { creating: false, waitingLogin: false, error: '', notice: '' };
  const paint = () => draw(root, env, session, paint);
  paint();
}

function draw(root: HTMLElement, env: FormMakeEnv, session: Session, paint: () => void): void {
  const job = jobOf();
  const gate = createGate(env.page ?? pageFacts());
  const blocks = job ? creationBlocks(job.template) : [];
  const made = job?.made;
  const canPress = !!job && gate.canCreate && blocks.length === 0 && !session.creating;
  const script = job ? scriptText(job) : { text: '', error: '' };
  const loggedIn = env.hasToken ? env.hasToken() : currentToken() !== null;
  const account = !gate.canCreate
    ? '이 화면에서는 앱이 구글 계정에 설문을 만들지 못합니다. 계정 주소도 받지 않습니다. 오른쪽 글을 복사해 만드세요.'
    : loggedIn
      ? '이 브라우저에 구글 로그인이 남아 있습니다. 계정 주소는 이 앱이 받지 않습니다. 설문은 그 계정의 드라이브에 생깁니다.'
      : '만들기 단추를 누르면 구글 로그인 창이 열립니다. 그때 고른 계정에 설문이 생깁니다. 이 앱은 계정 주소를 받지 않아 여기에 적지 않습니다.';
  const host = document.createElement('div');
  host.className = 'fm';
  host.setAttribute('aria-busy', session.creating ? 'true' : 'false');
  host.innerHTML = html`<div class="fm-grid">
    <section class="fm-card">
      <h2>설문 정보 확인하고 만들기</h2>
      ${job ? preview(job, account) : html`<p class="fm-lead">고친 설문이 없습니다. 문항을 고친 뒤에 이 화면으로 오세요.</p>`}
      ${blocks.length ? html`<p class="fm-warn">${blocks.join('\n')}</p>` : ''}
      <div class="fm-actions">
        <button type="button" class="${made ? 'btn' : 'btn primary'}" id="fm-create" ${canPress ? '' : raw('disabled')}>${
          session.creating ? '설문을 만드는 중' : made ? '내 구글 계정에 설문 다시 만들기' : '내 구글 계정에 설문 만들기'
        }</button>
        <button type="button" class="btn" id="fm-back">문항 다시 고치기</button>
      </div>
      ${session.creating && session.waitingLogin ? html`<p class="fm-status" id="fm-login-wait" role="status">열린 구글 로그인 창에서 계정을 고르고 「계속」을 눌러 주세요. 설문이 만들어질 때까지 이 창을 닫지 마세요.</p>` : ''}
      ${session.error ? html`<p class="fm-warn" role="alert">${session.error}</p>` : ''}
      ${session.notice ? html`<p class="fm-status" id="fm-status" role="status" tabindex="-1">${session.notice}</p>` : ''}
    </section>
    <section class="fm-card">
      ${made ? donePanel(made.shareUrl, made.editUrl, job?.template.subject ?? '', job?.template.title ?? '') : html`<h3>학생에게 들어갈 내용</h3>
        <p class="fm-lead">학번과 이름은 필수입니다. 답의 예와 선생님 메모는 학생 설문에 넣지 않습니다.</p>
        ${job ? itemList(job) : ''}`}
      <h3 class="fm-next">앱에서 만들지 못할 때</h3>
      <p class="fm-lead">${gate.reason || '학교 계정에서 로그인이 막히거나 이 앱으로 설문이 생기지 않으면, 아래 글을 복사한 뒤 글 맨 위의 설명대로 만듭니다.'}</p>
      ${script.error ? html`<p class="fm-warn">${script.error}</p>` : script.text ? html`<textarea class="fm-script" id="fm-script" readonly aria-label="Apps Script 붙여 넣기 글">${script.text}</textarea>
        <div class="fm-actions fm-next"><button type="button" class="btn" id="fm-copy-script">Apps Script 글 복사</button></div>` : ''}
    </section>
  </div>`.s;
  root.replaceChildren(host);

  on(host, 'input', '#fm-title', (el) => {
    const current = jobOf();
    if (!current || current.made) return;
    const title = (el as HTMLInputElement).value;
    update((_w, s) => {
      const found = (s.forms ?? []).find((item) => item.id === current.id);
      if (found) found.template = editTitle(found.template, title);
    });
  });
  on(host, 'click', '#fm-back', () => (env.openQuestions ?? (() => show('questions')))());
  on(host, 'click', '#fm-create', (button) => {
    if (!canPress || session.creating) return;
    if (job?.made && !pressTwice(button, '한 번 더 누르면 새 설문이 하나 더 생기고 앞 설문은 그대로 남습니다')) return;
    void createNow(env, session, paint);
  });
  on(host, 'click', '#fm-copy-url', () => {
    const url = jobOf()?.made?.shareUrl ?? '';
    void copyText(env, session, paint, url, '학생에게 보낼 주소를 복사했습니다.');
  });
  on(host, 'click', '#fm-copy-note', () => {
    const current = jobOf();
    const url = current?.made?.shareUrl ?? '';
    const note = `[${current?.template.title.trim() ?? ''}] 수업 활동 설문입니다. 아래 주소에서 작성해 주세요.\n${url}`;
    void copyText(env, session, paint, note, '안내 문구와 함께 복사했습니다.');
  });
  on(host, 'click', '#fm-copy-script', () => {
    const text = (host.querySelector('#fm-script') as HTMLTextAreaElement | null)?.value ?? '';
    void copyText(env, session, paint, text, '붙여 넣기 글을 복사했습니다.');
  });
  on(host, 'click', '#fm-qr-big', () => {
    const current = jobOf();
    if (!current?.made?.shareUrl) return;
    openQrModal({ url: current.made.shareUrl, title: current.template.title, subject: current.template.subject });
  });
  on(host, 'click', '#fm-qr-save', (b) => {
    const current = jobOf();
    if (!current?.made?.shareUrl) return;
    saveQrPng(current.made.shareUrl, current.template.subject, current.template.title, b);
  });
  on(host, 'click', '[data-act="try-demo"]', (b) => {
    const subj = jobOf()?.template.subject ?? '과학';
    void runStartDemo(subj, b, show);
  });
}

function preview(job: FormJob, account: string): ReturnType<typeof html> {
  const n = job.template.items.length;
  return html`<p class="fm-lead">아래 내용으로 선생님 구글 계정에 설문 하나를 만듭니다. 단추를 누르기 전에는 만들지 않습니다.</p>
    <div class="fm-acct"><b>만들어지는 구글 계정</b><p>${account}</p></div>
    <label class="fm-label"><span>구글 설문 제목</span>
      <input class="fm-input" id="fm-title" type="text" value="${job.template.title}" aria-label="구글 설문 제목" ${job.made ? raw('readonly') : ''}>
    </label>
    <div class="fm-chips">
      <span class="fm-chip">과목: ${job.template.subject}</span>
      <span class="fm-chip">학번 · 이름 · 고르기 ${n}개 · 쓰기 ${n}개</span>
    </div>`;
}

function itemList(job: FormJob): ReturnType<typeof html> {
  const rows = job.template.items.map((item) => html`<li><b>${item.competency}</b><div>고르기: ${item.choice.question}</div><div>쓰기: ${item.write.question}</div></li>`);
  return html`<ol class="fm-list">${rows}</ol>`;
}

function donePanel(shareUrl: string, editUrl: string, subject = '', title = ''): ReturnType<typeof html> {
  return html`<div class="fm-done">내 구글 계정에 설문을 만들었습니다</div>
    <p class="fm-lead fm-wait-note" id="fm-wait-note">여기서 닫아도 됩니다. 응답이 모이면 이 작업에서 이어 하세요.</p>
    <div style="font-weight:700">학생에게 보낼 주소 · QR코드</div>
    <div class="fm-share-qr" id="fm-qr-box">
      <div class="fm-share-info">
        <div class="fm-url-row">
          <input class="fm-input" id="fm-url" type="text" readonly value="${shareUrl}" aria-label="학생에게 보낼 설문 주소">
          <button type="button" class="btn primary" id="fm-copy-url">주소 복사</button>
        </div>
        <div class="fm-links">
          <button type="button" class="btn" id="fm-copy-note">짧은 안내 문구와 함께 복사</button>
          <a class="btn" id="fm-edit" href="${editUrl}" target="_blank" rel="noopener noreferrer">설문 고치러 가기</a>
        </div>
        <div class="fm-links">
          <button type="button" class="btn sm" id="fm-qr-big">크게 보기</button>
          <button type="button" class="btn sm" id="fm-qr-save">그림으로 저장</button>
        </div>
      </div>
      <div class="qr-paper qr-paper-sm" title="학생이 휴대폰 카메라로 바로 찍을 수 있는 QR코드">${qrSvgHtml(shareUrl, `${title || subject || '설문'} QR코드`)}</div>
    </div>
    <p class="fm-lead fm-note" id="fm-school-note">학교 계정으로 만들었다면 같은 학교 계정으로 로그인한 학생만 답할 수 있습니다. 누구나 답하게 하려면 「설문 고치러 가기」에서 「게시됨」을 눌러 응답자를 바꾸어 주세요.</p>
    <div class="demo-cta" id="fm-demo-cta">
      <div>
        <b>응답이 모이는 동안 먼저 써 볼까요?</b>
        <span>지어낸 ${subject || '수업'} 응답으로 역량 정하기부터 작업 표까지 미리 체험하며, 끝까지 해 보려면 쓸 AI를 골라야 합니다.</span>
      </div>
      <button type="button" class="btn" id="fm-try-demo" data-act="try-demo">체험해 보기</button>
    </div>
    <h3 class="fm-next">응답을 받은 뒤 할 일</h3>
    <div class="fm-steps">
      <div class="fm-step"><span class="fm-no">1</span><div><b>학생에게 주소 보내기</b><div>학급 메신저나 알림장에 위 주소를 붙여 넣습니다.</div></div></div>
      <div class="fm-step"><span class="fm-no">2</span><div><b>응답 파일 내려받기</b><div>구글 설문 상단의 「응답」을 누른 뒤, 「더보기」에서 「응답 다운로드(.csv)」를 누릅니다. 응답 시트로 받으려면 같은 「응답」에서 「Sheets에 연결」을 누른 다음, 시트 상단의 「파일」을 누르고 「다운로드」를 누릅니다.</div></div></div>
      <div class="fm-step"><span class="fm-no">3</span><div><b>이 앱에 응답 올리기</b><div>「응답 올리기」 화면에서 「설문 결과 파일 선택」을 누릅니다.</div></div></div>
    </div>`;
}

/** 첫 누름은 글자만 바꾸고, 다시 누르면 true. ui.pressTwice는 다시 그리면 풀리므로 여기서 처리 */
function pressTwice(button: HTMLElement, armedLabel: string): boolean {
  if (button.dataset.armed === '1') return true;
  const label = button.textContent;
  button.dataset.armed = '1';
  button.textContent = armedLabel;
  setTimeout(() => {
    if (!button.isConnected || button.dataset.armed !== '1') return;
    delete button.dataset.armed;
    button.textContent = label;
  }, CONFIRM_MS);
  return false;
}

async function copyText(env: FormMakeEnv, session: Session, paint: () => void, text: string, ok: string): Promise<void> {
  try {
    await (env.copy ?? defaultCopy)(text);
    session.error = '';
    session.notice = ok;
  } catch (error) {
    session.notice = '';
    session.error = teacherMessage(error, '');
  }
  paint();
}

async function createNow(env: FormMakeEnv, session: Session, paint: () => void): Promise<void> {
  if (session.creating) return;
  const job = jobOf();
  if (!job) return;
  const home = state();
  const blocks = creationBlocks(job.template);
  const gate = createGate(env.page ?? pageFacts());
  if (!gate.canCreate || blocks.length > 0) {
    session.error = blocks.join('\n') || gate.reason;
    paint();
    return;
  }
  session.creating = true;
  session.waitingLogin = !(env.hasToken ? env.hasToken() : currentToken() !== null);
  session.error = '';
  session.notice = '';
  paint();
  let token = '';
  try {
    const got = await (env.requestToken ?? (() => requestDriveToken().then((t) => ({ accessToken: t.accessToken }))))();
    token = got.accessToken;
    session.waitingLogin = false;
    paint();
    const created = await createGoogleForm(job.template, token, env.fetchImpl ?? browserFetch());
    const at = (env.now ?? (() => new Date().toISOString()))();
    // 만드는 동안 다른 작업을 열었어도 만들기를 누른 작업에 주소를 남김
    update(() => {
      const found = (home.forms ?? []).find((item) => item.id === job.id);
      if (!found) return;
      found.made = { formId: created.formId, editUrl: created.editUrl, shareUrl: created.responderUrl, at };
    });
    session.notice = '내 구글 계정에 설문을 만들었습니다.';
  } catch (error) {
    session.waitingLogin = false;
    session.error = teacherMessage(error, token);
    if (error instanceof FormError && error.partial) session.error = error.message;
  } finally {
    session.creating = false;
    session.waitingLogin = false;
    paint();
  }
}

registerScreen({ id: 'formMake', render: (root) => renderFormMake(root) });
