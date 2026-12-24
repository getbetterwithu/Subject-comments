/** 문항 고치기 화면(설문 만들기 3단계). 고르기 질문·보기·쓰기 질문을 고치고, 학생에게 보일 모습을 곁에서 바로 봄 */
import './questions.css';
import type { FormJob } from '../../types';
import { OTHER_LABEL, type SurveyItem, type SurveyTemplate } from '../../forms/types';
import { copyTemplate, subjectName, templateOf } from '../../forms/templates';
import { registerScreen, show, setStepNext, refreshNav } from '../router';
import { fitText, html, on, pressTwice, raw, type Safe } from '../ui';
import { unitName } from '../../curriculum';
import { unitCompetencies, unitCompetencyText } from '../../curriculum/unitCompetency';
import { jobFrom } from './subject.logic';
import { fromUnits, matchPicks, restorePicks } from './units.logic';
import { activityNote } from '../../forms/googleForm';
import { state, update } from '../store';
import { addOption, issuesOf, moveItem, newItem, nextWhy, type FormIssue } from './questions.logic';

function job(): FormJob | null {
  const s = state();
  return (s.forms ?? []).find((f) => f.id === s.formId) ?? null;
}

/** 지금 설문틀을 고침(저장은 update가 예약) */
function edit(fn: (t: SurveyTemplate, f: FormJob) => void): void {
  update((_w, s) => {
    const f = (s.forms ?? []).find((x) => x.id === s.formId);
    if (f && !f.made) fn(f.template, f);
  });
}

/** 창 너비가 바뀌면 줄 수도 바뀌므로 다시 잼 */
let refit: (() => void) | null = null;
if (typeof window !== 'undefined') window.addEventListener('resize', () => refit?.());

registerScreen({
  id: 'questions',
  render(root) {
    root.classList.add('body');
    let focusKey: string | null = null;

    const errOf = (issues: FormIssue[], key: string): string => issues.find((x) => x.key === key)?.text ?? '';

    const field = (key: string, label: string, control: Safe, issues: FormIssue[]): Safe => {
      const e = errOf(issues, key);
      return html`<div class="qe-field"><label class="qe-label" for="qe-${key}">${label}</label>${control}<div class="qe-err" data-err="${key}" id="qe-e-${key}" role="alert">${e}</div></div>`;
    };

    /** 접수44: 단원 문항에는 그 단원과 짝지은 역량과 근거를 작은 글씨로(짝이 없으면 안 보임) */
    const unitBasis = (unitId: string): Safe | string => {
      const comps = unitCompetencies(unitId.split('-')[1] ?? '', unitId);
      return comps.length ? html`<p class="qe-basis"><b>단원 역량</b> ${comps.map((c) => unitCompetencyText(c.competency, c.basis)).join(' · ')}</p>` : '';
    };

    const card = (it: SurveyItem, i: number, n: number, issues: FormIssue[]): Safe => {
      const optErr = errOf(issues, `${i}.opts`);
      return html`<article class="qe-card" aria-label="문항 ${i + 1}">
        <header class="qe-card-head">
          <span class="qe-num">${i + 1}</span>
          ${unitName(it.unitId) ? html`<span class="chip acc qe-unit">${unitName(it.unitId)}</span>` : ''}
          <div class="qe-tools">
            <button type="button" class="btn sm" data-mv="${i}:-1" ${i === 0 ? raw('disabled') : ''} aria-label="문항 ${i + 1} 위로">위로</button>
            <button type="button" class="btn sm" data-mv="${i}:1" ${i === n - 1 ? raw('disabled') : ''} aria-label="문항 ${i + 1} 아래로">아래로</button>
            <button type="button" class="btn sm" data-rm="${i}" ${n <= 1 ? raw('disabled') : ''} aria-label="문항 ${i + 1} 빼기">빼기</button>
          </div>
        </header>
        <div class="qe-comp"><label class="qe-label" for="qe-${i}.comp">보는 역량</label>
          <input class="input" id="qe-${i}.comp" data-f="${i}.comp" value="${it.competency}" placeholder="역량을 직접 적어 주세요" maxlength="40" autocomplete="off">
          <p class="qe-comp-hint" data-comp-hint="${i}">${it.competency.trim() ? '' : '역량을 직접 적어 주세요'}</p></div>
        ${it.activity ? html`<p class="qe-act"><span class="qe-label">수업 활동</span> ${it.activity}</p>` : ''}
        ${it.group ? html`<p class="qe-act"><span class="qe-label">묶음 제목</span> ${it.group}</p>` : ''}
        ${it.activities?.length && !it.choice ? html`<p class="qe-act"><span class="qe-label">떠올릴 활동</span> ${it.activities.join(', ')}</p>` : ''}
        ${it.teacherHint && !it.activity ? html`<div class="qe-hint"><b>선생님이 바꿀 곳</b> ${it.teacherHint}</div>` : ''}
        ${it.basis ? html`<p class="qe-basis"><b>근거</b> ${it.basis}</p>` : ''}
        ${!it.basis && it.unitId ? unitBasis(it.unitId) : ''}
        ${it.choice ? html`${field(`${i}.pick`, '고르기 질문', html`<textarea class="input qe-ta" id="qe-${i}.pick" data-f="${i}.pick" rows="2" aria-describedby="qe-e-${i}.pick">${it.choice.question}</textarea>`, issues)}
        <div class="qe-seg" role="group" aria-label="문항 ${i + 1} 고르는 방식">
          <button type="button" class="${it.choice.multiple ? '' : 'on'}" data-multi="${i}:0" aria-pressed="${String(!it.choice.multiple)}">하나만</button>
          <button type="button" class="${it.choice.multiple ? 'on' : ''}" data-multi="${i}:1" aria-pressed="${String(it.choice.multiple)}">여러 개</button>
        </div>
        <div class="qe-opts" role="group" aria-label="문항 ${i + 1} 보기">
          ${it.choice.options.map((o, j) => html`<div class="qe-opt">
            <input class="input" id="qe-${i}.o${j}" data-f="${i}.o${j}" value="${o}" maxlength="60" autocomplete="off" aria-label="문항 ${i + 1} 보기 ${j + 1}" aria-describedby="qe-e-${i}.o${j}">
            <button type="button" class="btn sm" data-rmo="${i}:${j}" aria-label="문항 ${i + 1} 보기 ${j + 1} 삭제">삭제</button>
            <div class="qe-err" data-err="${i}.o${j}" id="qe-e-${i}.o${j}" role="alert">${errOf(issues, `${i}.o${j}`)}</div></div>`)}
          ${it.choice.other ? html`<p class="qe-other">맨 끝에 「${OTHER_LABEL}」 칸이 붙어, 보기에 없는 활동은 학생이 직접 씁니다.</p>` : ''}
          <div class="qe-err" data-err="${i}.opts" role="alert">${optErr}</div>
          <button type="button" class="btn sm" data-addo="${i}">+ 보기 더하기</button>
        </div>` : ''}
        ${field(`${i}.write`, it.choice ? '쓰기 질문' : '질문', html`<textarea class="input qe-ta" id="qe-${i}.write" data-f="${i}.write" rows="2" aria-describedby="qe-e-${i}.write">${it.write.question}</textarea>`, issues)}
        ${it.example && !it.unitId ? html`<div class="qe-ex"><b>답의 예</b> ${it.example}</div>` : ''}
      </article>`;
    };

    const previewHtml = (t: SurveyTemplate): Safe => html`<div class="qe-pv-title">${t.title}</div>
      <p class="qe-pv-intro">${t.intro}</p>
      ${t.items.map((it, i) => html`<div class="qe-pv-q">
        ${it.group ? html`<div class="qe-pv-group">${it.group}</div>` : ''}
        ${it.choice ? html`<div class="qe-pv-ask"><b>${i + 1}-1</b> ${it.choice.question}</div>
        <ul class="qe-pv-opts">${[...it.choice.options, ...(it.choice.other ? [OTHER_LABEL] : [])].map((o) => html`<li><span class="qe-mark ${it.choice!.multiple ? 'sq' : 'rd'}" aria-hidden="true"></span>${o}</li>`)}</ul>` : ''}
        <div class="qe-pv-ask"><b>${it.choice ? `${i + 1}-2` : `${i + 1}`}</b> ${it.write.question}</div>
        ${activityNote(it) ? html`<div class="qe-pv-note">${activityNote(it)}</div>` : ''}
        <div class="qe-pv-box" aria-hidden="true"></div></div>`)}`;

    /** 칸을 글 길이만큼 늘림 */
    const fitAll = (): void => root.querySelectorAll<HTMLTextAreaElement>('textarea.qe-ta').forEach(fitText);
    refit = fitAll;

    const refreshLive = (): void => {
      const f = job();
      if (!f) return;
      const issues = issuesOf(f.template);
      root.querySelectorAll<HTMLElement>('[data-err]').forEach((el) => {
        el.textContent = errOf(issues, el.dataset.err!);
      });
      root.querySelectorAll<HTMLElement>('[data-f]').forEach((el) => {
        const bad = !!errOf(issues, el.dataset.f!);
        if (bad) el.setAttribute('aria-invalid', 'true');
        else el.removeAttribute('aria-invalid');
      });
      root.querySelectorAll<HTMLElement>('[data-comp-hint]').forEach((el) => {
        const it = f.template.items[Number(el.dataset.compHint)];
        el.textContent = it && !it.competency.trim() ? '역량을 직접 적어 주세요' : '';
      });
      const pv = root.querySelector('#qe-pv');
      if (pv) pv.innerHTML = previewHtml(f.template).s;
      const next = root.querySelector<HTMLButtonElement>('#qe-next');
      if (next) next.disabled = issues.length > 0;
      const why = root.querySelector<HTMLElement>('#qe-why');
      if (why) why.textContent = nextWhy(issues) ?? '';
      refreshNav({why: nextWhy(issues) ?? undefined});
    };

    const draw = (): void => {
      const f = job();
      if (!f) {
        setStepNext({ why: '과목을 먼저 골라 주세요' });
        root.innerHTML = html`<div class="qe-page"><section class="qe-empty"><h2 class="qe-title">고칠 설문이 없습니다</h2>
          <p>먼저 과목을 골라 설문을 시작해 주세요.</p>
          <button type="button" class="btn primary" data-go="subject">과목 고르기</button></section></div>`.s;
        return;
      }
      if(f.made){
        setStepNext({why:'사본을 만들어 고쳐 주세요'});
        root.innerHTML=html`<div class="qe-page"><section class="qe-empty"><h2>이미 만든 설문입니다</h2><p>구글에 만든 설문은 그대로 두고 사본을 고칩니다.</p><button class="btn primary" data-copy>사본 만들어 고치기</button></section></div>`.s;
        return;
      }
      const t = f.template;
      const issues = issuesOf(t);
      setStepNext({why: nextWhy(issues) ?? undefined});
      if(root.isConnected) refreshNav({why: nextWhy(issues) ?? undefined});
      const base = templateOf(t.subject);
      const byUnit = fromUnits(f);
      root.innerHTML = html`<div class="qe-page">
        <div class="qe-grid">
          <section class="qe-editor" aria-labelledby="qe-h">
            <h2 class="qe-title" id="qe-h">${subjectName(t.subject)} 설문 문항 고치기</h2>
            <p class="qe-lead">질문을 내 수업에 맞게 고치세요. 고친 내용은 오른쪽 모습에 바로 나타납니다.</p>
            <div class="qe-meta">
              <div class="qe-field"><label class="qe-label" for="qe-title">설문 제목</label><input class="input" id="qe-title" data-meta="title" value="${t.title}"></div>
              <div class="qe-field"><label class="qe-label" for="qe-intro">학생 안내문</label><textarea class="input qe-ta" id="qe-intro" data-meta="intro" rows="3">${t.intro}</textarea></div>
            </div>
            ${t.items.length ? '' : html`<div class="qe-err" role="alert">문항이 없습니다. 문항을 더해 주세요.</div>`}
            ${t.items.map((it, i) => card(it, i, t.items.length, issues))}
            <div class="qe-foot">
              <button type="button" class="btn" data-add>+ 문항 더하기</button>
              <button type="button" class="btn" data-reset ${base || byUnit ? '' : raw('disabled')}>${byUnit ? '고른 단원의 문항으로 되돌리기' : '기본 문항으로 되돌리기'}</button>
              <span class="qe-why">${base || byUnit ? '' : '이 과목에는 기본 문항이 없어 되돌릴 수 없습니다'}</span>
            </div>
          </section>
          <aside class="qe-preview" aria-labelledby="qe-pvh">
            <div class="qe-pv-head" id="qe-pvh">학생에게 보일 모습</div>
            <div id="qe-pv" class="qe-pv">${previewHtml(t)}</div>
          </aside>
        </div></div>`.s;
      refreshLive();
      fitAll();
      if (focusKey) {
        root.querySelector<HTMLElement>(`[data-f="${focusKey}"]`)?.focus();
        focusKey = null;
      }
    };

    on(root,'click','[data-copy]',()=>{
      const f=job();if(!f?.made)return;
      const copy=jobFrom(f.template,f.units);update((_w,s)=>{s.forms=[copy,...(s.forms??[])];s.formId=copy.id});draw();refreshNav({});
    });
    on(root,'input','[data-meta]',el=>{const key=el.dataset.meta as 'title'|'intro';edit(t=>{t[key]=(el as HTMLInputElement).value});fitText(el);refreshLive()});
    // 글자를 치는 동안에는 칸을 다시 그리지 않아 커서가 그대로 있음
    on<InputEvent>(root, 'input', '[data-f]', (el) => {
      const v = (el as HTMLInputElement).value;
      const [a, b] = el.dataset.f!.split('.') as [string, string];
      const i = Number(a);
      edit((t) => {
        const it = t.items[i];
        if (!it) return;
        if (b === 'comp') it.competency = v;
        else if (b === 'pick' && it.choice) it.choice.question = v;
        else if (b === 'write') it.write.question = v;
        else if (b.startsWith('o') && it.choice) it.choice.options[Number(b.slice(1))] = v;
      });
      fitText(el);
      refreshLive();
    });

    on(root, 'click', '[data-go]', (b) => {
      if (b.dataset.go === 'formMake' && issuesOf(job()?.template ?? { subject: '', title: '', intro: '', items: [] }).length) return;
      show(b.dataset.go as 'subject' | 'formMake');
    });
    on(root, 'click', '[data-multi]', (b) => {
      const [i, m] = b.dataset.multi!.split(':').map(Number) as [number, number];
      edit((t) => void (t.items[i]?.choice && (t.items[i]!.choice!.multiple = m === 1)));
      focusKey = null;
      draw();
      root.querySelector<HTMLElement>(`[data-multi="${i}:${m}"]`)?.focus();
    });
    on(root, 'click', '[data-mv]', (b) => {
      const [i, d] = b.dataset.mv!.split(':').map(Number) as [number, number];
      edit((t) => void moveItem(t.items, i, d));
      draw();
      root.querySelector<HTMLElement>(`[data-mv="${i + d}:${d}"]:not([disabled])`)?.focus();
    });
    on(root, 'click', '[data-rm]', (b) => {
      if (!pressTwice(b, '한 번 더 누르면 뺍니다')) return;
      const i = Number(b.dataset.rm);
      edit((t, f) => {
        if (t.items.length <= 1) return;
        const [gone] = t.items.splice(i, 1);
        if (gone?.activity || gone?.activities || gone?.unitId) matchPicks(f);
      });
      focusKey = `${Math.max(0, i - 1)}.${job()?.template.items[Math.max(0, i - 1)]?.choice ? 'pick' : 'write'}`;
      draw();
    });
    on(root, 'click', '[data-addo]', (b) => {
      const i = Number(b.dataset.addo);
      let at = 0;
      edit((t) => void (t.items[i] && (at = addOption(t.items[i]!))));
      focusKey = `${i}.o${at}`;
      draw();
    });
    on(root, 'click', '[data-rmo]', (b) => {
      const [i, j] = b.dataset.rmo!.split(':').map(Number) as [number, number];
      edit((t) => void t.items[i]?.choice?.options.splice(j, 1));
      const count=job()?.template.items[i]?.choice?.options.length??0;
      focusKey=count?`${i}.o${Math.max(0,Math.min(j,count-1))}`:null;
      draw();
      if(!count)root.querySelector<HTMLElement>(`[data-addo="${i}"]`)?.focus();
    });
    on(root, 'click', '[data-add]', () => {
      let at = 0;
      edit((t) => {
        t.items.push(newItem(t.items));
        at = t.items.length - 1;
      });
      focusKey = `${at}.write`;
      draw();
    });
    on(root, 'click', '[data-reset]', (b) => {
      if (!pressTwice(b, '한 번 더 누르면 처음 문항으로 돌립니다')) return;
      const f = job();
      const base = templateOf(f?.template.subject ?? '');
      // 단원으로 만든 설문이면 넣은 때의 문항(AI가 만든 것 포함)으로 돌리고, 뺐던 활동도 다시 고른 것으로 둠
      const own = f && fromUnits(f) ? f.units!.used!.items : null;
      if (!base && !own) return;
      edit((t, f) => {
        const c = copyTemplate({ ...(base ?? t), items: own ?? base!.items });
        t.title = c.title;
        t.intro = c.intro;
        t.items = c.items;
        if (own) restorePicks(f);
      });
      draw();
    });
    draw();
  },
});
