/**
 * 종합의견 1단계 「문항 고치기」: 생활 설문 제목·안내문·문항을 다듬음. 모양은 세특 「문항 고치기」(app/screens/questions.ts)의 qe- 부품을 씀.
 * 고친 글은 잠시 뒤 반 파일에 저장되고(필수·순서는 누를 때 바로), 오른쪽에 학생에게 보일 모습이 바로 바뀜.
 * 구글 설문 만들기는 다음 칸 「설문 만들기」(survey.ts)에서 함.
 */
import '../../app/screens/questions.css';
import { refresh, refreshNav, registerScreen, setStepNext, show, type StepNext } from '../../app/router';
import { html, on, raw, type Safe } from '../../app/ui';
import type { Survey } from '../ai/knowledge';
import { hrApi, type ClassView } from '../api';
import { hrView, setHrView } from '../session';
import { busy, ensureHr, errLine, failText } from './common';

/** 글을 고친 뒤 이만큼 쉬면 저장 */
export const SAVE_AFTER_MS = 700;

let err = '';
/** 고치는 중인 설문(저장 전) */
let editing: { classId: string; survey: Survey } | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let saving: Promise<void> | null = null;

const clone = (s: Survey): Survey => JSON.parse(JSON.stringify(s)) as Survey;

type Problem = ClassView['surveyProblems'][number];

/** 다음 단계로 가기 전에 고쳐야 할 것 */
const nextOf = (problems: readonly Problem[], go: () => void): StepNext =>
  problems.length ? { why: `설문 문구를 먼저 고쳐 주세요(${problems.length}건)` } : { onNext: go };

/** 아직 저장하지 않은 글이 있으면 바로 저장 */
export async function flushHrQuestions(): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
    await saveNow();
  }
  if (saving) await saving;
}

async function saveNow(): Promise<void> {
  const e = editing;
  if (!e) return;
  const run = (async () => {
    const cv = await hrApi.putSurvey(e.classId, e.survey);
    setHrView(cv);
  })();
  saving = run;
  try {
    await run;
  } finally {
    if (saving === run) saving = null;
  }
}

function render(root: HTMLElement): void {
  root.classList.add('body');
  if (!ensureHr(root, '문항 고치기')) return;
  const v = hrView();
  if (!v) return void show('hrClass');
  if (editing?.classId !== v.id) editing = { classId: v.id, survey: clone(v.survey) };
  const ed = editing;
  const sv = ed.survey;
  const items = v.formItems;
  const qIndex = (id: string | null): number => sv.questions.findIndex((q) => q.id === id);
  const fixedAt = (i: number): boolean => i < 0 || i >= sv.questions.length || items.some((it) => it.id === sv.questions[i]!.id && it.fixed);
  const req = items.filter((x) => x.required).length;

  const probLine = (where: string, list: readonly Problem[]): Safe =>
    html`<div class="qe-err" data-prob="${where}" role="alert">${list.filter((p) => p.where === where).map((p) => `${p.reason} (${p.text})`).join(' ')}</div>`;

  const cards = items.map((it, n) => {
    const num = html`<span class="qe-num">${n + 1}</span>`;
    if (it.fixed) {
      return html`<article class="qe-card" data-fixed aria-label="문항 ${n + 1}"><header class="qe-card-head">${num}<span class="chip">고정 · ${it.required ? '필수' : '선택'}</span></header><p class="qe-act">${it.title}</p></article>`;
    }
    const i = qIndex(it.id);
    const q = sv.questions[i]!;
    return html`<article class="qe-card" aria-label="문항 ${n + 1}">
      <header class="qe-card-head">${num}${q.competencies.length ? q.competencies.map((c) => html`<span class="chip acc">${c}</span>`) : html`<span class="chip">자유 경험</span>`}
        <div class="qe-tools">
          <button type="button" class="btn sm" data-hr-mv="${i}:-1" ${fixedAt(i - 1) ? raw('disabled') : ''} aria-label="문항 ${n + 1} 위로">위로</button>
          <button type="button" class="btn sm" data-hr-mv="${i}:1" ${fixedAt(i + 1) ? raw('disabled') : ''} aria-label="문항 ${n + 1} 아래로">아래로</button>
        </div>
      </header>
      <div class="qe-field"><label class="qe-label" for="hrQ${i}">질문</label>
        <textarea class="input qe-ta" id="hrQ${i}" data-hr-qtitle="${i}" rows="2">${q.title}</textarea>${probLine(q.id, v.surveyProblems)}</div>
      <div class="qe-seg" role="group" aria-label="문항 ${n + 1} 필수 여부">
        <button type="button" class="${q.required ? 'on' : ''}" data-hr-req="${i}:1" aria-pressed="${String(q.required)}">필수</button>
        <button type="button" class="${q.required ? '' : 'on'}" data-hr-req="${i}:0" aria-pressed="${String(!q.required)}">선택</button>
      </div>
    </article>`;
  });

  const preview = (): Safe => html`<div class="qe-pv-title">${sv.title}</div>
    <p class="qe-pv-intro">${sv.notice}</p>
    ${items.map((it, n) => {
      const title = it.fixed || qIndex(it.id) < 0 ? it.title : sv.questions[qIndex(it.id)]!.title;
      const required = it.fixed || qIndex(it.id) < 0 ? it.required : sv.questions[qIndex(it.id)]!.required;
      return html`<div class="qe-pv-q"><div class="qe-pv-ask"><b>${n + 1}</b> ${title}${required ? html` <span class="qe-label">(필수)</span>` : ''}</div>${
        it.paragraph ? html`<div class="qe-pv-box" aria-hidden="true"></div>` : ''
      }</div>`;
    })}`;

  const go = (): void => {
    void flushHrQuestions().then(
      () => {
        const now = hrView();
        if (now?.surveyProblems.length) {
          err = `설문 문구를 먼저 고쳐 주세요(${now.surveyProblems.length}건).`;
          return void refresh();
        }
        show('hrSurvey');
      },
      (e: unknown) => {
        err = failText(e, '설문을 저장하지 못했습니다. 다시 눌러 주세요.');
        refresh();
      },
    );
  };
  setStepNext(nextOf(v.surveyProblems, go));

  root.innerHTML = html`<div class="qe-page">
    <div class="qe-grid">
      <section class="qe-editor" aria-labelledby="hrQeH">
        <h2 class="qe-title" id="hrQeH">생활 설문 문항 고치기</h2>
        <p class="qe-lead">질문을 우리 반에 맞게 고치세요. 고친 내용은 오른쪽 모습에 바로 나타나고 저절로 저장됩니다. 1~3번은 모든 반에 같은 고정 문항입니다.</p>
        ${errLine(err)}
        <div class="qe-meta">
          <div class="qe-field"><label class="qe-label" for="hrTitle">설문 제목</label><input class="input" id="hrTitle" value="${sv.title}">${probLine('title', v.surveyProblems)}</div>
          <div class="qe-field"><label class="qe-label" for="hrNotice">학생 안내문</label><textarea class="input qe-ta" id="hrNotice" rows="3">${sv.notice}</textarea>${probLine('notice', v.surveyProblems)}</div>
        </div>
        <div class="qe-bar"><span class="qe-label" id="hrReqCount">필수 ${req}문항 · 선택 ${items.length - req}문항</span>
          <button type="button" class="btn sm" data-hr-act="allreq" ${items.every((x) => x.fixed || x.required) ? raw('disabled') : ''}>바꿀 수 있는 문항 모두 필수</button>
          <span class="fm-said" id="hrSaveNote" role="status" aria-live="polite"></span></div>
        ${cards}
      </section>
      <aside class="qe-preview" aria-labelledby="hrPvH">
        <div class="qe-pv-head" id="hrPvH">학생에게 보일 모습</div>
        <div id="hrPv" class="qe-pv">${preview()}</div>
      </aside>
    </div></div>`.s;
  err = '';

  const saveNote = root.querySelector<HTMLElement>('#hrSaveNote');
  const say = (t: string): void => {
    if (saveNote) saveNote.textContent = t;
  };
  /** 다시 그리지 않고(쓰던 칸 그대로) 문제 줄·미리보기·다음 단계만 바꿈 */
  const live = (): void => {
    const now = hrView();
    const problems = now?.id === ed.classId ? now.surveyProblems : [];
    root.querySelectorAll<HTMLElement>('[data-prob]').forEach((el) => {
      el.textContent = problems.filter((p) => p.where === el.dataset.prob).map((p) => `${p.reason} (${p.text})`).join(' ');
    });
    const pv = root.querySelector('#hrPv');
    if (pv) pv.innerHTML = preview().s;
    if (root.isConnected) refreshNav(nextOf(problems, go));
  };
  const later = (): void => {
    live();
    say('');
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      say('저장하는 중');
      void saveNow().then(
        () => (say('저장했습니다.'), live()),
        (e: unknown) => say(failText(e, '저장하지 못했습니다. 잠시 뒤 다시 고쳐 주세요.')),
      );
    }, SAVE_AFTER_MS);
  };
  root.querySelector<HTMLInputElement>('#hrTitle')?.addEventListener('input', (e) => ((sv.title = (e.target as HTMLInputElement).value), later()));
  root.querySelector<HTMLTextAreaElement>('#hrNotice')?.addEventListener('input', (e) => ((sv.notice = (e.target as HTMLTextAreaElement).value), later()));
  on(root, 'input', '[data-hr-qtitle]', (el) => {
    sv.questions[Number(el.dataset.hrQtitle)]!.title = (el as HTMLTextAreaElement).value;
    later();
  });

  /** 누르자마자 저장하고 다시 그림. 결과 알림은 누른 단추 옆 줄에 */
  const now = (b: HTMLElement, ok: string): void => {
    if (timer) clearTimeout(timer);
    timer = null;
    void busy(b, '저장하는 중', saveNow).then(
      () => {
        refresh();
        if (ok) document.querySelector<HTMLElement>('#hrSaveNote')?.replaceChildren(ok);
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
    now(b, '');
  });
  on(root, 'click', '[data-hr-mv]', (b) => {
    const [i, d] = b.dataset.hrMv!.split(':').map(Number) as [number, number];
    const j = i + d;
    if (fixedAt(j)) return;
    [sv.questions[i], sv.questions[j]] = [sv.questions[j]!, sv.questions[i]!];
    now(b, '');
  });
  on(root, 'click', '[data-hr-act="allreq"]', (b) => {
    sv.questions.forEach((q, i) => { if (!fixedAt(i)) q.required = true; });
    now(b, '바꿀 수 있는 문항을 모두 필수로 바꿨습니다.');
  });
}

/** 시험용: 고치던 설문을 잊음 */
export function resetHrQuestionsForTest(): void {
  editing = null;
  if (timer) clearTimeout(timer);
  timer = null;
  saving = null;
  err = '';
}

registerScreen({ id: 'hrQuestions', render });
