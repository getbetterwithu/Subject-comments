/** 과목 고르기 화면(설문 만들기 1단계). 과목을 고르면 그 과목 설문틀을 복사해 고치던 설문 맨 앞에 넣고 단원 고르기로 감(단원 자료가 없는 과목은 문항 고치기로) */
import './subject.css';
import type { FormJob } from '../../types';
import type { SurveyTemplate } from '../../forms/types';
import { TEMPLATES, subjectName, templateOf } from '../../forms/templates';
import { createJob, currentJob, demoSubjects, mySubject, setMySubject } from '../jobs';
import { runJobAction, runStartDemo } from '../jobAction';
import { registerScreen, show, showWithNote, openSettings } from '../router';
import { aiGap, bindAiGap, renderAiGap } from '../aiNeed';
import { html, on, pressTwice, raw, type Safe } from '../ui';
import { state, update } from '../store';
import { formScreen, hasUnits } from './units.logic';
import { blankTemplate, drafts, similarTemplate, startJob, untouched, waiting } from './subject.logic';

const svg = (d: string): Safe =>
  raw(`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`);

/** 카드에 보이는 한 줄 설명과 그림(과목 순서는 TEMPLATES를 따름) */
const LOOK: Record<string, { desc: string; ico: string }> = {
  국어: { desc: '읽기·쓰기·토의·매체', ico: '<path d="M4 5h12v14H4z"/><path d="M8 9h5M8 13h5M8 17h3"/>' },
  영어: { desc: '읽기·말하기·영작·표현', ico: '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4a12 12 0 0 1 0 16M12 4a12 12 0 0 0 0 16"/>' },
  수학: { desc: '풀이·추론·일반화·도구', ico: '<path d="M5 17l5-10 4 6 5-8"/><path d="M4 20h16"/>' },
  사회: { desc: '자료 조사·토론·정책', ico: '<path d="M3 20h18M5 20V10l7-5 7 5v10"/><path d="M10 20v-5h4v5"/>' },
  역사: { desc: '사료 해석·인과·비교', ico: '<path d="M6 4h11v16H6z"/><path d="M6 8h11M9 4v16"/>' },
  과학: { desc: '가설·실험·자료 해석·모델', ico: '<path d="M9 3h6M10 3v5l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3"/>' },
  기술가정: { desc: '설계·제작·생활·안전', ico: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2-2z"/>' },
  정보: { desc: '문제 분해·코딩·오류 수정', ico: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>' },
  한문: { desc: '한자·문장 풀이·성어', ico: '<path d="M6 4v16M6 7h12M12 7v13M8 12h8"/>' },
  음악: { desc: '연주·합창·창작·감상', ico: '<path d="M9 18V6l10-2v12"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="16" r="2"/>' },
  미술: { desc: '표현·재료 실험·감상', ico: '<circle cx="12" cy="12" r="8"/><circle cx="9" cy="10" r="1.3"/><circle cx="14" cy="9" r="1.3"/><circle cx="15" cy="14" r="1.3"/>' },
  체육: { desc: '기능 연습·전략·협력·안전', ico: '<circle cx="12" cy="12" r="8"/><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>' },
  도덕: { desc: '성찰·토론·가치 판단', ico: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>' },
  진로: { desc: '탐색·경험 정리·계획', ico: '<path d="M12 3l3 6 6 3-6 3-3 6-3-6-6-3 6-3z"/>' },
};

function when(iso: string | undefined): string {
  const d = new Date(iso ?? '');
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** 지금 고치고 있는 설문(구글에 아직 만들지 않은 것) */
function current(): FormJob | null {
  const s = state();
  return (s.forms ?? []).find((f) => f.id === s.formId && !f.made) ?? null;
}

/** 지금 작업에 이미 만든 설문(made)이나 올린 응답이 있으면 새 작업을 먼저 만든 뒤 넣음(작업 하나에 설문 하나) */
function startNew(template: SurveyTemplate, trigger?: HTMLElement | null): void {
  const job = startJob(template);
  const sNow = state();
  const needSeparateJob = !!sNow.works.subj.survey || (sNow.forms ?? []).some((f) => !!f.made);
  const fromDemo = currentJob()?.kind === 'demo';
  const putAndOpen = (replaceAll: boolean) => {
    if (!mySubject()) void setMySubject(template.subject);
    update((_w, s) => {
      s.forms = replaceAll ? [job] : [job, ...(s.forms ?? [])];
      s.formId = job.id;
    });
    if (fromDemo) showWithNote(formScreen(job), `체험은 「작업 목록」에 그대로 두고, 「${subjectName(template.subject)}」 새 작업을 열었습니다.`);
    else show(formScreen(job));
  };
  if (needSeparateJob) {
    void runJobAction({
      key: 'job:switch',
      trigger,
      errorText: '새 설문 작업을 만들지 못했습니다. 다시 눌러 주세요.',
      run: () => createJob({ subject: template.subject }),
      onSuccess: () => putAndOpen(true),
    });
    return;
  }
  putAndOpen(false);
}

function resume(id: string, to?: 'units' | 'formMake'): void {
  update((_w, s) => void (s.formId = id));
  const job = (state().forms ?? []).find((f) => f.id === id);
  show(to ?? (job ? formScreen(job) : 'subject'));
}

registerScreen({
  id: 'subject',
  render(root) {
    root.classList.add('body');
    /** 고치던 설문이 있어 이어 할지 새로 할지 묻는 중인 새 설문 */
    let asking: SurveyTemplate | null = null;
    let customName = '';
    let customLike = '';
    let focusAsk = false;

    const likeOptions = TEMPLATES.map((t) => html`<option value="${t.subject}" ${t.subject === customLike ? raw('selected') : ''}>「${subjectName(t.subject)}」 설문을 바탕으로 시작</option>`);

    const draftRow = (f: FormJob, here: boolean): Safe => html`<div class="sj-item">
      <div class="sj-item-head"><div><div class="sj-item-title">${f.template.title}</div>
        <div class="sj-item-sub">${subjectName(f.template.subject)} · 문항 ${f.template.items.length}개${when(f.createdAt) ? ` · ${when(f.createdAt)} 시작` : ''}</div></div>
        ${here ? html`<span class="chip acc">고치는 중</span>` : ''}</div>
      <div class="sj-acts"><button type="button" class="btn sm" data-resume="${f.id}" aria-label="${subjectName(f.template.subject)} 설문 이어서 고치기${when(f.createdAt) ? `, ${when(f.createdAt)} 시작` : ''}">이어서 고치기</button><button class="btn sm" data-delete="${f.id}">고치던 설문 지우기</button></div>
    </div>`;

    const waitRow = (f: FormJob): Safe => html`<div class="sj-item">
      <div class="sj-item-head"><div><div class="sj-item-title">${f.template.title}</div>
        <div class="sj-item-sub">${subjectName(f.template.subject)}${when(f.made?.at) ? ` · ${when(f.made?.at)} 만듦` : ''}</div></div>
        <span class="chip acc">응답 모이는 중</span></div>
      <div class="sj-acts">
        <button type="button" class="btn sm" data-form-made="${f.id}">설문 주소 다시 보기</button>
        <button type="button" class="btn sm primary" data-act="upload">받은 응답 올리기</button>
      </div>
    </div>`;

    const draw = (): void => {
      const cur = current();
      const list = drafts(state().forms);
      const done = waiting(state().forms);
      const ask = asking && cur
        ? html`<div class="sj-ask" role="group" aria-labelledby="sj-ask-t">
            <p class="sj-ask-t" id="sj-ask-t">고치던 「${subjectName(cur.template.subject)}」 설문이 있습니다</p>
            <p>「${subjectName(asking.subject)}」 설문을 새로 시작해도 고치던 설문은 지우지 않고 오른쪽 「고치던 설문」에 그대로 남습니다.</p>
            <div class="sj-acts">
              <button type="button" class="btn" data-act="ask-resume" id="sj-ask-first">고치던 「${subjectName(cur.template.subject)}」 설문 이어서 고치기</button>
              <button type="button" class="btn primary" data-act="ask-new">「${subjectName(asking.subject)}」 설문 새로 시작하기</button>
              <button type="button" class="btn ghost" data-act="ask-cancel">취소</button>
            </div></div>`
        : '';
      const name = customName.trim();
      // 2단계에 쓸 AI가 없으면 1단계를 시작하기 전에 미리 알림(1단계와 응답 올리기는 AI 없이 할 수 있음)
      const gap = aiGap();
      root.innerHTML = html`<div class="sj-page">${gap ? renderAiGap(gap) : ''}<div class="sj-grid">
        <section class="sj-panel" aria-labelledby="sj-title">
          <div class="sj-head"><h2 class="sj-title" id="sj-title">가르치는 과목 고르기</h2>
            <p class="sj-lead">과목을 고르고 수업한 단원과 활동을 담으면 그 단원의 문항으로 설문을 시작합니다.</p></div>
          ${ask}
          <div class="sj-cards">${TEMPLATES.map((t) => {
            const look = LOOK[t.subject];
            const sel = cur?.template.subject === t.subject;
            return html`<button type="button" class="sj-subj${sel ? ' on' : ''}" data-pick="${t.subject}"${sel ? raw(' aria-current="true"') : ''}>
              <span class="sj-top"><span class="sj-ico">${look ? svg(look.ico) : ''}</span><span class="chip${sel ? ' acc' : ''}">${sel ? '고치는 중' : `기본 ${t.items.length}문항`}</span></span>
              <span class="sj-name">${subjectName(t.subject)}</span><span class="sj-meta">${look?.desc ?? ''}</span></button>`;
          })}</div>
          <form class="sj-custom" aria-labelledby="sj-custom-t" novalidate>
            <h3 class="sj-custom-t" id="sj-custom-t">목록에 없는 과목</h3>
            <p class="sj-lead">과목 이름을 적고, 빈 설문이나 비슷한 과목의 설문으로 시작할 수 있습니다.</p>
            <div class="sj-custom-row">
              <label class="sj-field"><span>과목 이름</span><input class="input" id="sj-name" maxlength="20" autocomplete="off" value="${customName}"></label>
              <label class="sj-field"><span>시작할 설문</span><select class="input" id="sj-like"><option value="">빈 설문으로 시작(문항 하나)</option>${likeOptions}</select></label>
              <div class="sj-go"><button type="submit" class="btn primary" id="sj-custom-go" ${name ? '' : raw('disabled')}>이 과목으로 설문 시작</button>
                <span class="sj-why" id="sj-custom-why" role="note">${name ? '' : '과목 이름을 적어 주세요'}</span></div>
            </div>
          </form>
        </section>
        <aside class="sj-side">
          <section class="sj-panel" aria-labelledby="sj-drafts-t"><h2 class="sj-title" id="sj-drafts-t">고치던 설문</h2>
            ${list.length
              ? html`<p class="sj-lead">아직 구글에 만들지 않은 설문입니다. 이어서 고칠 수 있습니다.</p><div class="sj-list">${list.map((f) => draftRow(f, f.id === cur?.id))}</div>`
              : html`<p class="sj-lead">고치던 설문이 없습니다. 과목을 고르면 여기에 남습니다.</p>`}
          </section>
          ${done.length
            ? html`<section class="sj-panel" aria-labelledby="sj-wait-t"><h2 class="sj-title" id="sj-wait-t">응답을 기다리는 설문</h2>
                <p class="sj-lead">구글에 만들어 학생에게 보낸 설문입니다.</p><div class="sj-list">${done.map(waitRow)}</div></section>`
            : ''}
          <section class="sj-panel" aria-labelledby="sj-up-t"><h2 class="sj-title" id="sj-up-t">이미 받은 응답 파일 올리기</h2>
            <p class="sj-lead">설문 응답 파일(.xlsx · .xls · .csv)이 있으면 바로 올려 세특 쓰기를 시작합니다.</p>
            <div class="sj-acts"><button type="button" class="btn primary" data-act="upload">응답 파일 올리기</button></div></section>
          <section class="sj-panel sj-demo-panel" aria-labelledby="sj-demo-t"><h2 class="sj-title" id="sj-demo-t">체험해 보기</h2>
            <p class="sj-lead">응답이 모이기 전에도 샘플 응답으로 역량 정하기부터 초안 작성까지 시험해 볼 수 있으며, 끝까지 해 보려면 쓸 AI를 골라야 합니다.</p>
            <div class="sj-acts">
              <select class="input sj-demo-select" id="sj-demo-subj" aria-label="체험 과목">${demoSubjects().map((subj) => html`<option value="${subj}" ${subj === (cur?.template.subject || mySubject() || '과학') ? raw('selected') : ''}>${subjectName(subj)}</option>`)}</select>
              <button type="button" class="btn" id="sj-try-demo" data-act="try-demo">체험해 보기</button>
            </div></section>
        </aside>
      </div></div>`.s;
      if (focusAsk) root.querySelector<HTMLElement>('#sj-ask-first')?.focus();
      focusAsk = false;
    };

    on(root, 'click', '[data-pick]', (b) => {
      const t = templateOf(b.dataset.pick!);
      if (!t) return;
      const cur = current();
      if (!cur) return startNew(t, b);
      // 아직 하나도 고치지 않은 같은 과목이면 잃을 것이 없으므로 그대로 이어 감
      if (cur.template.subject === t.subject && untouched(cur)) return resume(cur.id, hasUnits(t.subject) ? 'units' : undefined);
      asking = t;
      focusAsk = true;
      draw();
    });
    on(root, 'click', '[data-resume]', (b) => resume(b.dataset.resume!));
    on(root, 'click', '[data-form-made]', (b) => resume(b.dataset.formMade!, 'formMake'));
    on(root,'click','[data-delete]',b=>{
      if(!pressTwice(b,'한 번 더 누르면 지웁니다'))return;
      const id=b.dataset.delete;update((_w,s)=>{s.forms=(s.forms??[]).filter(f=>f.id!==id||!!f.made);if(s.formId===id)s.formId=null});draw();
    });
    on(root, 'click', '[data-act]', (b) => {
      const act = b.dataset.act;
      if (act === 'upload') show('upload');
      else if (act === 'try-demo') {
        const sel = root.querySelector<HTMLSelectElement>('#sj-demo-subj')?.value || '과학';
        void runStartDemo(sel, b, show);
      } else if (act === 'ask-resume') {
        const cur = current();
        if (cur) resume(cur.id);
      } else if (act === 'ask-new' && asking) startNew(asking, b);
      else if (act === 'ask-cancel') {
        asking = null;
        draw();
      }
    });
    root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && asking) {
        asking = null;
        draw();
      }
    });
    // 글자를 치는 동안에는 화면을 다시 그리지 않고 단추와 이유만 바꿈
    const syncCustom = (): void => {
      const name = customName.trim();
      const go = root.querySelector<HTMLButtonElement>('#sj-custom-go');
      if (go) go.disabled = !name;
      const why = root.querySelector<HTMLElement>('#sj-custom-why');
      if (why) why.textContent = name ? '' : '과목 이름을 적어 주세요';
    };
    on(root, 'input', '#sj-name', (el) => {
      customName = (el as HTMLInputElement).value;
      syncCustom();
    });
    on(root, 'change', '#sj-like', (el) => {
      customLike = (el as HTMLSelectElement).value;
    });
    on(root, 'submit', '.sj-custom', (f, ev) => {
      ev.preventDefault();
      const name = customName.trim();
      if (!name) return;
      const like = templateOf(customLike);
      const t = like ? similarTemplate(name, like) : blankTemplate(name);
      if (!current()) return startNew(t, f);
      asking = t;
      focusAsk = true;
      draw();
    });
    bindAiGap(root, () => openSettings('ai'), () => draw());
    draw();
  },
});
