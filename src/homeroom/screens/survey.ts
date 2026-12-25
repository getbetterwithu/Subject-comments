/**
 * 종합의견 1단계 「설문 만들기」: 「문항 고치기」(questions.ts)에서 다듬은 생활 설문을 선생님 구글 드라이브에 만듦.
 * 모양은 세특 「설문 만들기」(app/screens/formMake.ts)와 같은 fm- 부품이고, 만든 뒤 칸(주소·QR·바로가기)은 공통 부품 formDone.ts를 씀.
 * 만든 설문은 반 파일의 form 칸에 남아 새로 고쳐도 주소가 보임. 구글을 쓸 수 없으면 스크립트를 붙여 넣어 만드는 길을 둠.
 */
import '../../app/screens/formMake.css';
import { refresh, registerScreen, setStepNext, show } from '../../app/router';
import { html, on, raw, CONFIRM_MS, type Safe } from '../../app/ui';
import { bindFormDone, copyNear, clipboardCopy, formDonePanel, type FormDoneInfo } from '../../app/screens/formDone';
import { hrApi, HrError, type ClassView } from '../api';
import { dropGoogleToken, formToken, hrGoogleReady } from '../google';
import { hrView, setHrView } from '../session';
import { busy, ensureHr, failText } from './common';
import { flushHrQuestions } from './questions';

let err = '';
let note = '';
/** 받아 둔 붙여 넣기 스크립트(반·설문이 바뀌면 다시 받음) */
type Script = { key: string; script: string; steps: string[] } | { key: string; error: string } | null;
let script: Script = null;
let loadingScript = '';

/** 시험에서 바꿔 끼우는 복사 */
let copyImpl: (text: string) => Promise<void> = clipboardCopy;
export function setHrCopyForTest(fn: ((text: string) => Promise<void>) | null): void {
  copyImpl = fn ?? clipboardCopy;
}

const keyOf = (v: ClassView): string => `${v.id}:${JSON.stringify(v.survey)}`;

const className = (v: ClassView): string => `${v.settings.grade}학년 ${v.settings.classNo}반`;

/** 반 파일의 만든 설문을 공통 칸에 넘길 모양 */
export function hrDoneInfo(v: ClassView | null): FormDoneInfo | null {
  const f = v?.form;
  if (!v || !f) return null;
  return {
    shareUrl: f.shareUrl,
    editUrl: f.editUrl,
    formId: f.formId,
    title: v.survey.title,
    subject: className(v),
    shareNote: `[${v.survey.title.trim()}] 생활 설문입니다. 아래 주소에서 작성해 주세요.\n${f.shareUrl}`,
    waitNote: '여기서 닫아도 됩니다. 응답이 모이면 「응답 올리기」에서 이어 하세요.',
    nextStage: {
      go: 'hrUpload',
      desc: '학생용 설문이 준비되었습니다. 응답을 다 받은 뒤 아래 단추를 눌러 응답 올리기로 넘어가세요.',
      label: '2단계 시작하기 →',
    },
  };
}

function nextSteps(): Safe {
  return html`<h3 class="fm-next">응답을 받은 뒤 할 일</h3>
    <div class="fm-steps">
      <div class="fm-step"><span class="fm-no">1</span><div><b>학생에게 주소 보내기</b><div>학급 메신저나 알림장에 위 주소를 붙여 넣거나 QR코드를 보여 줍니다.</div></div></div>
      <div class="fm-step"><span class="fm-no">2</span><div><b>응답 파일 내려받기</b><div>「학생 응답 바로가기」를 누른 뒤, 「더보기」에서 「응답 다운로드(.csv)」를 누릅니다. 응답 시트 주소를 써도 됩니다.</div></div></div>
      <div class="fm-step"><span class="fm-no">3</span><div><b>이 앱에 응답 올리기</b><div>「응답 올리기」 화면에서 「응답 파일 고르기」를 누릅니다.</div></div></div>
    </div>
    <div class="fm-actions fm-next"><button type="button" class="btn" data-go="hrUpload">응답 올리기로 가기</button></div>`;
}

function scriptArea(sc: Script): Safe {
  if (sc && 'error' in sc) return html`<p class="fm-warn">${sc.error}</p>`;
  if (sc)
    return html`<ol class="fm-list">${sc.steps.map((x) => html`<li>${x}</li>`)}</ol>
      <textarea class="fm-script" id="hrScript" readonly aria-label="Apps Script 붙여 넣기 글">${sc.script}</textarea>
      <div class="fm-actions fm-next"><button type="button" class="btn" data-hr-act="copyscript">Apps Script 글 복사</button><span class="fm-said" role="status" aria-live="polite"></span></div>`;
  return html`<p class="fm-lead" role="status">붙여 넣기 글을 준비하고 있습니다.</p>`;
}

/** 구글 로그인 실패·만들기 실패 뒤에 실패 문구 바로 아래에 두는 대안(세특 formMake.ts와 같은 뜻·쉬운 말) */
function fallbackBox(): Safe {
  return html`<div class="fm-fallback" id="hr-fallback" role="group" aria-labelledby="hr-fallback-t">
    <p class="fm-fallback-lead" id="hr-fallback-t"><b>로그인 없이 만드는 방법</b>: Apps Script 글을 복사해 구글 Apps Script에 붙여 넣고 실행합니다. 고치신 문항이 그대로 들어갑니다.</p>
    <p class="fm-fallback-warn">미리 알림: 이 방법으로 만들면 설문이 바로 <b>게시</b>되고 <b>응답 받기가 켜집니다</b>.</p>
    <div class="fm-actions">
      <button type="button" class="btn primary" data-hr-act="copyscript-near">Apps Script 글 복사</button>
      <button type="button" class="btn" data-hr-act="jump-script">전체 글과 설명 보기</button>
      <span class="fm-said" role="status" aria-live="polite"></span>
    </div>
  </div>`;
}

function render(root: HTMLElement): void {
  root.classList.add('body');
  if (!ensureHr(root, '설문 만들기')) return;
  const v = hrView();
  if (!v) return void show('hrClass');
  const items = v.formItems;
  const problems = v.surveyProblems;
  const done = hrDoneInfo(v);
  const key = keyOf(v);
  const sc = script?.key === key ? script : null;
  const req = items.filter((x) => x.required).length;
  // 스크립트로 만든 선생님도 응답 올리기로 갈 수 있게 다음 단계는 막지 않음
  setStepNext({});

  const makeBtn = problems.length
    ? html`<p class="fm-warn" role="alert">「문항 고치기」에서 설문 문구를 먼저 고쳐 주세요(${problems.length}건). 학생에게 생기부에 들어갈 문장을 직접 쓰게 하는 말이 남아 있으면 설문을 만들 수 없습니다.</p>`
    : '';
  const canMake = !problems.length && hrGoogleReady();
  const account = hrGoogleReady()
    ? '만들기 단추를 누르면 구글 로그인 창이 열립니다. 그때 고른 계정에 설문이 생깁니다. 이 앱은 계정 주소를 받지 않아 여기에 적지 않습니다.'
    : '이 주소에서는 앱이 구글 계정에 설문을 만들지 못합니다. 오른쪽 글을 복사해 만드세요.';

  const host = document.createElement('div');
  host.className = 'fm';
  host.innerHTML = html`<div class="fm-grid">
    <section class="fm-card">
      <h2>설문 정보 확인하고 만들기</h2>
      <p class="fm-lead">아래 내용으로 선생님 구글 계정에 설문 하나를 만듭니다. 단추를 누르기 전에는 만들지 않습니다.</p>
      <div class="fm-acct"><b>만들어지는 구글 계정</b><p>${account}</p></div>
      <div class="fm-label"><span>구글 설문 제목</span><input class="fm-input" type="text" readonly value="${v.survey.title}" aria-label="구글 설문 제목"></div>
      <div class="fm-chips">
        <span class="fm-chip">${className(v)}</span>
        <span class="fm-chip">문항 ${items.length}개 · 필수 ${req}개</span>
      </div>
      ${makeBtn}
      <div class="fm-actions">
        <button type="button" class="${done ? 'btn' : 'btn primary'}" data-hr-act="make" ${canMake ? '' : raw('disabled')}>${done ? '내 구글 계정에 설문 다시 만들기' : '내 구글 계정에 설문 만들기'}</button>
        <button type="button" class="btn" data-go="hrQuestions">문항 다시 고치기</button>
      </div>
      ${err ? html`<p class="fm-warn" role="alert" id="hrMakeErr">${err}</p>${!problems.length && sc && !('error' in sc) ? fallbackBox() : ''}` : ''}
      ${note ? html`<p class="fm-status" role="status">${note}</p>` : ''}
    </section>
    <section class="fm-card">
      ${done
        ? html`${formDonePanel(done)}${nextSteps()}`
        : html`<h3>학생에게 들어갈 내용</h3>
          <p class="fm-lead">학번·이름·1인 1역은 모든 반에 들어가는 고정 문항입니다.</p>
          <ol class="fm-list">${items.map((it) => html`<li><b>${it.title}</b>${it.required ? ' (필수)' : ''}</li>`)}</ol>`}
      ${problems.length
        ? ''
        : html`<h3 class="fm-next">앱에서 만들지 못할 때</h3>
          <p class="fm-lead">학교 계정에서 로그인이 막히거나 이 앱으로 설문이 생기지 않으면, 아래 글을 복사한 뒤 차례대로 만듭니다.</p>
          <div id="hrScriptBox">${scriptArea(sc)}</div>`}
    </section>
  </div>`.s;
  root.replaceChildren(host);
  err = '';
  note = '';

  // 붙여 넣기 글은 화면을 열 때 서버에서 받아 둠(세특은 바로 보임)
  if (!problems.length && !sc && loadingScript !== key) {
    loadingScript = key;
    void hrApi.getSurveyScript(v.id).then(
      (got) => {
        script = { key, script: got.script, steps: [...got.steps] };
      },
      (e: unknown) => {
        script = { key, error: failText(e, '붙여 넣기 글을 받지 못했습니다. 화면을 다시 열어 주세요.') };
      },
    ).finally(() => {
      loadingScript = '';
      // 화면 전체를 다시 그리지 않고 이 칸만 채움(단추 옆 알림이 지워지지 않게)
      const box = host.querySelector<HTMLElement>('#hrScriptBox');
      if (box?.isConnected && script?.key === key) box.innerHTML = scriptArea(script).s;
      const errEl = host.querySelector<HTMLElement>('#hrMakeErr');
      if (errEl?.isConnected && script?.key === key && !('error' in script) && !host.querySelector('#hr-fallback')) {
        errEl.insertAdjacentHTML('afterend', fallbackBox().s);
      }
    });
  }

  bindFormDone(host, () => hrDoneInfo(hrView()), (t) => copyImpl(t));
  on(host, 'click', '[data-hr-act="copyscript"]', (b) => {
    const text = host.querySelector<HTMLTextAreaElement>('#hrScript')?.value ?? '';
    void copyNear(b, (t) => copyImpl(t), text, '붙여 넣기 글을 복사했습니다.');
  });
  on(host, 'click', '[data-hr-act="copyscript-near"]', (b) => {
    const text = host.querySelector<HTMLTextAreaElement>('#hrScript')?.value || (script?.key === key && !('error' in script) ? script.script : '');
    void copyNear(b, (t) => copyImpl(t), text, '붙여 넣기 글을 복사했습니다. 차례대로 만들어 주세요.');
  });
  on(host, 'click', '[data-hr-act="jump-script"]', () => {
    const area = host.querySelector<HTMLTextAreaElement>('#hrScript');
    area?.scrollIntoView?.({ block: 'center' });
    area?.focus();
  });

  on(host, 'click', '[data-hr-act="make"]', (b) => {
    if ((b as HTMLButtonElement).disabled) return;
    // 이미 만들었으면 한 번 더 눌러야 새로 만듦(앞 설문은 그대로 남음)
    if (done && b.dataset.armed !== '1') {
      const label = b.textContent;
      b.dataset.armed = '1';
      b.textContent = '한 번 더 누르면 새 설문이 하나 더 생기고 앞 설문은 그대로 남습니다';
      setTimeout(() => {
        if (!b.isConnected || b.dataset.armed !== '1') return;
        delete b.dataset.armed;
        b.textContent = label;
      }, CONFIRM_MS);
      return;
    }
    // 로그인 창은 누른 그 순간에 열어야 막히지 않음
    const wait = formToken();
    void busy(b, '구글 허용을 기다리는 중', async () => {
      const token = await wait;
      await flushHrQuestions();
      const now = hrView();
      if (now?.surveyProblems.length) throw new Error(`고쳐야 할 설문 문구가 ${now.surveyProblems.length}건 있습니다.`);
      try {
        setHrView(await hrApi.makeGoogleForm(v.id, token));
      } catch (e) {
        if (e instanceof HrError) dropGoogleToken(e.status);
        throw e;
      }
    }).then(
      () => {
        note = '내 구글 계정에 설문을 만들었습니다.';
        refresh();
      },
      (e: unknown) => {
        err = failText(e, '설문을 만들지 못했습니다. 다시 눌러 주세요.');
        refresh();
      },
    );
  });
}

/** 시험용 */
export function resetHrSurveyForTest(): void {
  err = '';
  note = '';
  script = null;
  loadingScript = '';
  copyImpl = clipboardCopy;
}

registerScreen({ id: 'hrSurvey', render });
