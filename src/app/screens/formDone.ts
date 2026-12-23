/**
 * 설문을 만든 뒤 보이는 칸. 세부능력 및 특기사항 작성기(formMake.ts)와 행동특성 및 종합의견 작성기(homeroom/screens/survey.ts)가 함께 씀.
 * 학생에게 보낼 주소와 QR코드를 바로 보이고, 「학생 응답 바로가기」「설문 수정 바로가기」는 단추로,
 * 「크게 보기」「그림으로 저장」은 QR 옆에 작게 둔다. 「복사했습니다」 같은 알림은 누른 단추 바로 옆에 뜬다.
 * 단추 id(fm-…)는 예전 세특 화면과 같게 두어 시험과 다른 화면 연결이 그대로 이어진다(한 화면에 이 칸은 하나뿐).
 */
import './formMake.css';
import { html, on, type Safe } from '../ui';
import { openQrModal, qrSvgHtml, saveQrPng } from './qr';

export interface FormDoneInfo {
  /** 학생에게 보낼 주소 */
  shareUrl: string;
  /** 선생님이 설문을 고치는 주소 */
  editUrl: string;
  /** 구글 설문 번호. 응답 보기 주소를 만들 때 editUrl이 없으면 씀 */
  formId?: string;
  /** 설문 제목(QR 크게 보기 머리·그림 파일 이름) */
  title: string;
  /** 제목 앞에 붙는 말(세특: 과목, 종합의견: 반) */
  subject?: string;
  /** 「짧은 안내 문구와 함께 복사」로 복사할 글 */
  shareNote: string;
  /** 만든 칸 위 한 줄. 비우면 넣지 않음 */
  waitNote?: string;
  /** 1단계 완료 알림에서 넘어갈 2단계 화면 */
  nextStage?: { go: string; desc?: string; label?: string };
}

/** 구글 설문의 응답 보기 주소: 편집 주소의 「응답」 탭 */
export function responsesUrlOf(editUrl: string, formId = ''): string {
  const base = editUrl.trim().replace(/[#?].*$/, '') || (formId ? `https://docs.google.com/forms/d/${encodeURIComponent(formId)}/edit` : '');
  return base ? `${base}#responses` : '';
}

const said = (key: string): Safe => html`<span class="fm-said" data-said="${key}" role="status" aria-live="polite"></span>`;

export function formDonePanel(x: FormDoneInfo): Safe {
  const responses = responsesUrlOf(x.editUrl, x.formId);
  const label = `${x.title || x.subject || '설문'} QR코드`;
  const nextBanner = x.nextStage
    ? html`<div class="stage-done-banner" role="status">
        <div>
          <h3>1단계를 마쳤습니다</h3>
          <p>${x.nextStage.desc ?? '학생용 설문이 준비되었습니다. 응답을 다 받은 뒤 아래 단추를 눌러 다음 단계로 넘어가세요.'}</p>
        </div>
        <button type="button" class="btn-next-stage" data-go="${x.nextStage.go}">${x.nextStage.label ?? '2단계 시작하기 →'}</button>
      </div>`
    : '';
  return html`${nextBanner}<div class="fm-done">내 구글 계정에 설문을 만들었습니다</div>
    ${x.waitNote ? html`<p class="fm-lead fm-wait-note" id="fm-wait-note">${x.waitNote}</p>` : ''}
    <div class="fm-share-label">학생에게 보낼 주소 · QR코드</div>
    <div class="fm-share-qr" id="fm-qr-box">
      <div class="fm-share-info">
        <div class="fm-url-row">
          <input class="fm-input" id="fm-url" type="text" readonly value="${x.shareUrl}" aria-label="학생에게 보낼 설문 주소">
          <button type="button" class="btn primary" id="fm-copy-url">주소 복사</button>${said('url')}
        </div>
        <div class="fm-links">
          <button type="button" class="btn" id="fm-copy-note">짧은 안내 문구와 함께 복사</button>${said('note')}
        </div>
        <div class="fm-links fm-go">
          ${responses ? html`<a class="btn" id="fm-responses" href="${responses}" target="_blank" rel="noopener noreferrer">학생 응답 바로가기</a>` : ''}
          <a class="btn" id="fm-edit" href="${x.editUrl}" target="_blank" rel="noopener noreferrer">설문 수정 바로가기</a>
        </div>
      </div>
      <div class="fm-qr-side">
        <div class="qr-paper qr-paper-sm" title="학생이 휴대폰 카메라로 바로 찍을 수 있는 QR코드">${qrSvgHtml(x.shareUrl, label)}</div>
        <div class="fm-qr-acts">
          <button type="button" class="btn sm" id="fm-qr-big">크게 보기</button>
          <button type="button" class="btn sm" id="fm-qr-save">그림으로 저장</button>
        </div>
        <p class="err job-action-err hide fm-qr-err" role="alert"></p>
      </div>
    </div>
    <p class="fm-lead fm-note" id="fm-school-note">학교 계정으로 만들었다면 같은 학교 계정으로 로그인한 학생만 답할 수 있습니다. 누구나 답하게 하려면 「설문 수정 바로가기」에서 「게시됨」을 눌러 응답자를 바꾸어 주세요.</p>`;
}

/** 누른 단추 바로 옆(같은 줄의 알림 자리, 없으면 단추 뒤)에 짧은 알림을 띄움 */
export function sayNear(button: HTMLElement, text: string, bad = false): void {
  let slot = button.nextElementSibling as HTMLElement | null;
  if (!slot?.classList.contains('fm-said')) {
    slot = document.createElement('span');
    slot.className = 'fm-said';
    slot.setAttribute('role', 'status');
    slot.setAttribute('aria-live', 'polite');
    button.after(slot);
  }
  slot.textContent = text;
  slot.classList.toggle('bad', bad);
}

/** 복사하고 결과를 단추 옆에 알림 */
export async function copyNear(button: HTMLElement, copy: (text: string) => Promise<void>, text: string, ok: string): Promise<boolean> {
  try {
    await copy(text);
    sayNear(button, ok);
    return true;
  } catch (e) {
    sayNear(button, e instanceof Error && e.message ? e.message : '복사하지 못했습니다. 글을 직접 골라 복사해 주세요.', true);
    return false;
  }
}

export async function clipboardCopy(text: string): Promise<void> {
  if (!navigator.clipboard?.writeText) throw new Error('이 브라우저에서는 복사 단추를 쓸 수 없습니다. 글을 선택해 복사해 주세요.');
  await navigator.clipboard.writeText(text);
}

/** formDonePanel의 단추를 이어 붙임. host는 다시 그릴 때마다 새로 만든 칸이어야 함(같은 칸에 두 번 붙이지 않음) */
export function bindFormDone(host: HTMLElement, get: () => FormDoneInfo | null, copy: (text: string) => Promise<void> = clipboardCopy): void {
  on(host, 'click', '#fm-copy-url', (b) => {
    const x = get();
    if (x?.shareUrl) void copyNear(b, copy, x.shareUrl, '주소를 복사했습니다.');
  });
  on(host, 'click', '#fm-copy-note', (b) => {
    const x = get();
    if (x?.shareUrl) void copyNear(b, copy, x.shareNote, '안내 문구와 함께 복사했습니다.');
  });
  on(host, 'click', '#fm-qr-big', () => {
    const x = get();
    if (x?.shareUrl) openQrModal({ url: x.shareUrl, title: x.title, subject: x.subject });
  });
  on(host, 'click', '#fm-qr-save', (b) => {
    const x = get();
    if (x?.shareUrl) saveQrPng(x.shareUrl, x.subject, x.title, b, host.querySelector<HTMLElement>('.fm-qr-err'));
  });
}
