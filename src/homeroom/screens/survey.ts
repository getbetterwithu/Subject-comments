/**
 * 종합의견 1단계 「설문 만들기」: 생활 설문 제목·안내문·문항을 다듬고, 선생님 구글 드라이브에 설문을 만듦.
 * 구글 로그인은 세특과 같은 것(설문 만들기 권한만). 구글을 쓸 수 없으면 스크립트를 붙여 넣어 만드는 길을 둠.
 */
import { refresh, registerScreen, show } from '../../app/router';
import { html, on, raw, ICON } from '../../app/ui';
import type { Survey } from '../ai/knowledge';
import type { MadeForm } from '../server/google';
import { hrApi, HrError } from '../api';
import { dropGoogleToken, formToken, hrGoogleReady } from '../google';
import { hrView, setHrView } from '../session';
import { busy, ensureHr, errLine, failText, noteLine } from './common';

let err = '';
let note = '';
/** 만든 설문(반마다). 이 창에서만 기억함 */
const made = new Map<string, MadeForm>();
let script: { classId: string; script: string; steps: string[] } | null = null;
/** 고치는 중인 설문(저장 전) */
let editing: { classId: string; survey: Survey } | null = null;

const clone = (s: Survey): Survey => JSON.parse(JSON.stringify(s)) as Survey;

function render(root: HTMLElement): void {
  if (!ensureHr(root, '설문 만들기')) return;
  const v = hrView();
  if (!v) return void show('hrClass');
  if (editing?.classId !== v.id) editing = { classId: v.id, survey: clone(v.survey) };
  const sv = editing.survey;
  const items = v.formItems;
  const problems = v.surveyProblems;
  const qIndex = (id: string | null): number => sv.questions.findIndex((q) => q.id === id);
  const fixedAt = (i: number): boolean => i < 0 || i >= sv.questions.length || items.some((it) => it.id === sv.questions[i]!.id && it.fixed);
  const form = made.get(v.id);
  const sc = script?.classId === v.id ? script : null;

  const cards = items.map((it, n) => {
    const num = html`<span class="num">${n + 1}번</span>`;
    if (it.fixed) return html`<div class="card soft hr-q fixed"><div class="title-row">${num}<span class="chip line">고정 · 필수</span></div><p>${it.title}</p></div>`;
    const i = qIndex(it.id);
    const q = sv.questions[i]!;
    const probs = problems.filter((p) => p.where === q.id);
    return html`<div class="card hr-q">
      <div class="title-row">${num}${q.competencies.length ? q.competencies.map((c) => html`<span class="chip acc">${c}</span>`) : html`<span class="chip line">자유 경험</span>`}
        <div class="seg" role="group" aria-label="필수 여부"><button type="button" class="${q.required ? 'on' : ''}" data-hr-req="${i}:1">필수</button><button type="button" class="${q.required ? '' : 'on'}" data-hr-req="${i}:0">선택</button></div>
        <span class="grow"></span>
        <button type="button" class="btn sm" data-hr-mv="${i}:-1" ${fixedAt(i - 1) ? raw('disabled') : ''}>위로</button>
        <button type="button" class="btn sm" data-hr-mv="${i}:1" ${fixedAt(i + 1) ? raw('disabled') : ''}>아래로</button>
      </div>
      <input type="text" class="input" data-hr-qtitle="${i}" value="${q.title}" aria-label="${n + 1}번 질문">
      ${probs.map((p) => html`<p class="err">${p.reason} (${p.text})</p>`)}
    </div>`;
  });
  const top = problems.filter((p) => p.where === 'title' || p.where === 'notice');
  const req = items.filter((x) => x.required).length;

  const makeArea = problems.length
    ? html`<p class="err" role="alert">설문 문구를 먼저 고쳐 주세요(${problems.length}건). 학생에게 생기부에 들어갈 문장을 직접 쓰게 하는 말이 남아 있으면 설문을 만들 수 없습니다.</p>`
    : hrGoogleReady()
      ? html`<button type="button" class="btn primary" data-hr-act="make">구글 설문 만들기</button><p class="dim">구글 로그인 창에서 허용을 누르면 선생님 구글 드라이브에 설문이 바로 생깁니다.</p>`
      : html`<p class="dim">이 주소에서는 구글 로그인을 쓸 수 없습니다. 아래 「구글 연결 없이 만들기」를 써 주세요.</p>`;

  root.innerHTML = html`<h2 class="h2">설문 만들기</h2>
    ${errLine(err)}${noteLine(note)}
    <div class="grid2">
      <div>
        <section class="card">
          <h3 class="h3">설문 제목과 첫머리 안내문</h3>
          <p class="dim">안내는 여기 한 곳에만 씁니다. 문항 아래에는 설명을 붙이지 않습니다.</p>
          <input type="text" class="input" id="hrTitle" value="${sv.title}" aria-label="설문 제목">
          <textarea class="input" id="hrNotice" rows="3" aria-label="첫머리 안내문">${sv.notice}</textarea>
          ${top.map((p) => html`<p class="err">${p.reason} (${p.text})</p>`)}
        </section>
        <div class="title-row"><span class="dim">필수 ${req}문항 · 선택 ${items.length - req}문항 (1~3번은 고정)</span><span class="grow"></span>
          <button type="button" class="btn sm" data-hr-act="allreq" ${items.every((x) => x.required) ? raw('disabled') : ''}>모두 필수</button>
          <button type="button" class="btn sm" data-hr-act="save">설문 저장</button></div>
        ${cards}
      </div>
      <aside class="side-stack">
        <section class="card">
          <h3 class="h3">구글 설문 만들기</h3>
          ${makeArea}
          ${form
            ? html`<div class="card soft"><strong>설문을 만들었습니다.</strong> 아래 주소를 학생에게 보내 주세요.
                <div class="title-row"><input type="text" class="input" readonly value="${form.responderUrl}" aria-label="학생에게 보낼 주소"><button type="button" class="btn sm" data-hr-act="copyurl">주소 복사</button></div>
                <p><a href="${form.editUrl}" target="_blank" rel="noopener noreferrer">설문 고치기(선생님만)</a></p>
                <button type="button" class="btn" data-go="hrUpload">응답이 모이면: 응답 올리기${raw(ICON.right)}</button></div>`
            : ''}
          ${problems.length
            ? ''
            : html`<details class="card soft" ${sc ? raw('open') : ''}><summary>구글 연결 없이 만들기 (스크립트 붙여 넣기)</summary>${
                sc
                  ? html`<ol>${sc.steps.map((x) => html`<li>${x}</li>`)}</ol><textarea class="input" readonly rows="6" aria-label="스크립트">${sc.script}</textarea><button type="button" class="btn sm" data-hr-act="copyscript">스크립트 복사</button>`
                  : html`<button type="button" class="btn sm" data-hr-act="script">스크립트 받기</button>`
              }</details>`}
        </section>
      </aside>
    </div>`.s;

  const changed = (): void => {
    script = null;
  };
  root.querySelector<HTMLInputElement>('#hrTitle')?.addEventListener('input', (e) => ((sv.title = (e.target as HTMLInputElement).value), changed()));
  root.querySelector<HTMLTextAreaElement>('#hrNotice')?.addEventListener('input', (e) => ((sv.notice = (e.target as HTMLTextAreaElement).value), changed()));
  on(root, 'input', '[data-hr-qtitle]', (el) => {
    sv.questions[Number(el.dataset.hrQtitle)]!.title = (el as HTMLInputElement).value;
    changed();
  });

  /** 저장하고 서버가 돌려준 설문으로 바꿈 */
  const save = async (): Promise<void> => {
    const cv = await hrApi.putSurvey(v.id, sv);
    setHrView(cv);
    editing = { classId: cv.id, survey: clone(cv.survey) };
  };
  const act = (b: HTMLElement, text: string, run: () => Promise<void>, ok = ''): void => {
    err = '';
    note = '';
    void busy(b, text, run).then(
      () => {
        note = ok;
        refresh();
      },
      (e: unknown) => {
        err = failText(e, '저장하지 못했습니다. 다시 눌러 주세요.');
        refresh();
      },
    );
  };

  on(root, 'click', '[data-hr-req]', (b) => {
    const [i, r] = b.dataset.hrReq!.split(':');
    sv.questions[Number(i)]!.required = r === '1';
    changed();
    act(b, '저장하는 중', save);
  });
  on(root, 'click', '[data-hr-mv]', (b) => {
    const [i, d] = b.dataset.hrMv!.split(':').map(Number) as [number, number];
    const j = i + d;
    if (fixedAt(j)) return;
    [sv.questions[i], sv.questions[j]] = [sv.questions[j]!, sv.questions[i]!];
    changed();
    act(b, '저장하는 중', save);
  });
  on(root, 'click', '[data-hr-act="allreq"]', (b) => {
    sv.questions.forEach((q) => (q.required = true));
    changed();
    act(b, '저장하는 중', save, '모든 문항을 필수로 바꿨습니다.');
  });
  on(root, 'click', '[data-hr-act="save"]', (b) => act(b, '저장하는 중', save, '설문을 저장했습니다.'));

  on(root, 'click', '[data-hr-act="make"]', (b) => {
    // 로그인 창은 누른 그 순간에 열어야 막히지 않음
    const wait = formToken();
    act(b, '구글 허용을 기다리는 중', async () => {
      const token = await wait;
      await save();
      const now = hrView();
      if (now?.surveyProblems.length) throw new Error(`고쳐야 할 설문 문구가 ${now.surveyProblems.length}건 있습니다.`);
      try {
        made.set(v.id, (await hrApi.makeGoogleForm(v.id, token)).form);
      } catch (e) {
        if (e instanceof HrError) dropGoogleToken(e.status);
        throw e;
      }
    }, '구글 설문을 만들었습니다.');
  });
  on(root, 'click', '[data-hr-act="script"]', (b) =>
    act(b, '스크립트를 받는 중', async () => {
      await save();
      const got = await hrApi.getSurveyScript(v.id);
      script = { classId: v.id, script: got.script, steps: [...got.steps] };
    }),
  );
  const copy = (b: HTMLElement, text: string): void => {
    void navigator.clipboard?.writeText(text).then(
      () => ((note = '복사했습니다.'), refresh()),
      () => ((err = '복사하지 못했습니다. 글을 직접 골라 복사해 주세요.'), refresh()),
    );
    b.blur();
  };
  on(root, 'click', '[data-hr-act="copyurl"]', (b) => form && copy(b, form.responderUrl));
  on(root, 'click', '[data-hr-act="copyscript"]', (b) => sc && copy(b, sc.script));
}

registerScreen({ id: 'hrSurvey', render });
