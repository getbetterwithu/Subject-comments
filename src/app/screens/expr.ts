/** 문장 고르기 화면 (확정 안 1: 왼쪽 고정 근거·접이식 선택한 문장, 오른쪽 두 표현 세로 비교). */
import { copyOf } from '../copy';
import { registerScreen, refresh, show, nextStep, advance, stepLabel, setStepNext } from '../router';
import { stepState } from '../steps.logic';
import { work, update, tab } from '../store';
import { fitText, html, on, raw, aiLoad, isBusy, setBusy, sizeText, ICON, type Safe } from '../ui';
import { ai, isMock, warningsOf } from '../ai';
import { maskTexts, maskQuestions, toneSamplesForAi } from '../workLogic';
import type { Tab, VirtualStudent } from '../../types';
import { aiInputs } from './cup.logic';
import {
  type ExprPlay, acceptPair, allPicks, asPlay, carriedPicks, choose, compOrder, current, globalRequests, keepPairAfterFail, newPlay,
  ownPicks, refine, removeRequest, studentComps, undo,
} from './expr.logic';

const BUSY_STUDENTS = 'expr.students';
const BUSY_PAIR = 'expr.pair';
const BUSY_GUIDE = 'expr.guide';

const PERSON_SVG =
  '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">' +
  '<circle cx="9" cy="6" r="3" stroke="#0071E3" stroke-width="1.6"/>' +
  '<path d="M3.5 15C4.4 12.2 6.5 11 9 11C11.5 11 13.6 12.2 14.5 15" stroke="#0071E3" stroke-width="1.6" stroke-linecap="round"/></svg>';

const radioSvg = (selected: boolean): string =>
  `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">` +
  `<circle cx="8" cy="8" r="6.5" stroke="#0071E3" stroke-width="1.6" fill="${selected ? '#0071E3' : 'none'}"/>` +
  (selected ? `<path d="M5.2 8.2L7.2 10.2L11 6.2" stroke="#FFFFFF" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>` : '') +
  `</svg>`;

// 화면 안에서만 쓰는 잠깐의 값(저장하지 않음)
let sel: 0 | 1 | null = null;
let fineOpen = false;
let fineDraft = '';
let errMsg = '';
let loadMsg = '';
/** 실패한 다듬기를 다시 시도할 때 쓰는 값(요청은 진행 상태에 저장돼 있음) */
let lastRefine: { base: string } | null = null;
/** 다듬기가 실패하면 보이는 한 줄(표현 쌍은 다듬기 전 것으로 남음) */
export const REFINE_FAILED = '요청대로 다듬지 못했습니다. 요청을 줄이거나 바꿔 다시 다듬어 주세요.';
let refineFailed = false;

const busy = () => isBusy(BUSY_STUDENTS) || isBusy(BUSY_PAIR) || isBusy(BUSY_GUIDE);

/** 다듬기 실패 한 줄을 걷음(다음 동작을 하면 사라짐) */
function clearRefineFail(): void {
  if (!refineFailed) return;
  refineFailed = false;
  errMsg = '';
}

function resetLocal(): void {
  sel = null;
  fineOpen = false;
  fineDraft = '';
}

/** 저장된 진행 상태를 읽음. 역량 순서가 바뀌었으면 null */
function readPlay(students: VirtualStudent[], order: string[]): ExprPlay | null {
  return asPlay(work().expr?.play, order, students);
}

function savePlay(t: Tab, play: ExprPlay): void {
  update((_w, s) => {
    const e = s.works[t].expr;
    if (!e) return;
    e.play = play;
    e.chosen = allPicks(play);
    e.requests = [...play.requests];
  });
}

async function loadStudents(): Promise<void> {
  if (busy()) return;
  const t = tab();
  const w = work();
  const order = compOrder(w);
  const { questions, students } = aiInputs(w);
  setBusy(BUSY_STUDENTS, true);
  errMsg = '';
  loadMsg = 'AI가 예시 학생을 만들고 있어요';
  refresh();
  try {
    const vs = await ai().virtualStudents({ questions: maskQuestions(w, questions), students, order });
    update((_w, s) => {
      s.works[t].expr = { students: vs, play: newPlay(order, vs), chosen: [], requests: [] };
    });
    resetLocal();
  } catch (e) {
    errMsg = (e as Error).message;
  } finally {
    setBusy(BUSY_STUDENTS, false);
    refresh();
  }
  if (!errMsg) void loadPair();
}

/**
 * 지금 문장의 두 표현을 AI에 받음. 다듬기면 base를 함께.
 * 누적 맥락: 이 문장 요청 전부, 앞에서 이어진 요청, 고른 표현 이력, 떨어진 표현, 앞 학생들 고른 문장을 늘 함께 보냄.
 */
/** 표현을 받는 동안 생긴 경고(되읽기 실패·호출 한도 등). 표현은 그대로 보이고 이 한 줄만 덧붙임 */
let pairWarn = '';

async function loadPair(base?: string, before?: ExprPlay): Promise<void> {
  if (busy()) return;
  const t = tab();
  const w = work();
  const order = compOrder(w);
  const vs = w.expr?.students ?? [];
  const play = readPlay(vs, order);
  const cur = play && current(play, vs, order);
  if (!play || !cur) return;
  lastRefine = base ? { base } : null;
  const { questions } = aiInputs(w);
  setBusy(BUSY_PAIR, true);
  errMsg = '';
  refineFailed = false;
  pairWarn = '';
  loadMsg = base ? 'AI가 다듬고 있어요' : 'AI가 문장을 쓰고 있어요';
  refresh();
  try {
    let got: ExprPlay | null = null;
    // 실제 요청은 작업 검사에서 탈락 표현과 중복까지 함께 재시도한다.
    const attempts = isMock() ? 3 : 1;
    for (let i = 0; i < attempts && !got; i++) {
      const pair = await ai().sentencePair({
        questions: maskQuestions(w, questions),
        student: cur.student,
        comp: cur.comp,
        chosen: ownPicks(play),
        carried: carriedPicks(play),
        rejected: play.rejected,
        base,
        // 가림을 켜면 선생님 요청 글(이 문장 요청·앞 요청·고른 이력의 요청)도 이 반 이름을 가려 보냄
        requests: maskTexts(w, [...play.sentReqs]).texts,
        globalRequests: maskTexts(w, globalRequests(play)).texts,
        trail: play.trail.map((s) => ({
          ...s,
          notChosen: [...s.notChosen],
          ...(s.request ? { request: maskTexts(w, [s.request]).texts[0] ?? '' } : {}),
        })),
        toneSamples: toneSamplesForAi(w),
      });
      got = acceptPair(play, pair);
      pairWarn = warningsOf(pair).join(' · ');
    }
    if (!got) throw new Error('새 표현을 받지 못했습니다');
    savePlay(t, got);
    lastRefine = null;
  } catch (e) {
    if (base && before?.pair) {
      // 다듬기 실패: 다듬기 전 두 표현을 되살려 그대로 고를 수 있게 하고, 알림은 한 줄만
      savePlay(t, keepPairAfterFail(before, readPlay(vs, order) ?? play));
      lastRefine = null;
      refineFailed = true;
      errMsg = REFINE_FAILED;
    } else {
      errMsg = (e as Error).message;
    }
  } finally {
    setBusy(BUSY_PAIR, false);
    refresh();
  }
}

/** 「이 말투로 확정」: 선택한 문장·예전 세특·요청 → 말투 지침 */
async function decideGuide(): Promise<void> {
  if (busy()) return;
  const t = tab();
  const w = work();
  const e = w.expr;
  if (!e) return;
  setBusy(BUSY_GUIDE, true);
  errMsg = '';
  loadMsg = 'AI가 표현을 살피고 있어요';
  refresh();
  try {
    const guide = await ai().styleGuide({
      chosen: e.chosen,
      toneSamples: toneSamplesForAi(w),
      requests: maskTexts(w, [...e.requests]).texts,
    });
    update((_w, s) => {
      s.works[t].styleGuide = guide;
    });
  } catch (err) {
    errMsg = (err as Error).message;
  } finally {
    setBusy(BUSY_GUIDE, false);
    refresh();
  }
  if (!errMsg && nextStep('expr')) advance('expr', `표현을 확정했습니다. 다음은 ${stepLabel(nextStep('expr'))}입니다`);
}

function chosenFold(play: ExprPlay, vs: VirtualStudent[]): Safe | '' {
  const chosen = allPicks(play);
  if (!chosen.length) return '';
  return html`<details class="chosen-fold chosen-box">
    <summary><span>선택한 문장 (${chosen.length}개)</span><span class="opt-tag">펼쳐 보기</span></summary>
    <div class="chosen-fold-body">${play.picks.map((p, idx) =>
      p.length ? html`<div class="chosen-txt"><b>${vs[idx]?.name ?? `예시 학생 ${idx + 1}`}</b> — ${p.join(' ')}</div>` : '',
    )}</div>
  </details>`;
}

function evidencePanel(
  s: VirtualStudent,
  questions: { no: number; title: string }[],
  comps: string[],
  curComp: string | null,
  play: ExprPlay,
  vs: VirtualStudent[],
): Safe {
  const qs = questions.filter((q) => s.answers[q.no]?.trim());
  return html`<aside class="evidence-panel" aria-label="판단 근거">
    <div class="stu-header">
      <span class="stu-name">${raw(PERSON_SVG)}<span>${s.name}</span><span class="opt-tag">(예시 학생)</span></span>
      <span class="opt-tag">응답 ${qs.length}개</span>
    </div>
    <div class="chips" style="margin-bottom:14px">${comps.map(
      (c) => html`<span class="chip ${c === curComp ? 'cur-comp' : ''}">${c}${c === curComp ? ' (지금 문장)' : ''}</span>`,
    )}</div>
    <div class="qa">${qs.map(
      (q) => html`<div><span class="q"><b>${q.no}</b>${q.title}</span><span class="${[...(s.answers[q.no] ?? '')].length < 12 ? 'thin' : ''}">${s.answers[q.no]}</span></div>`,
    )}</div>
    ${chosenFold(play, vs)}
  </aside>`;
}

registerScreen({
  id: 'expr',
  render(root) {
    root.classList.add('body');
    const w = work();
    const order = compOrder(w);
    const head = html`<h2 class="h2">문장 고르기</h2>`;

    if (!order.length) {
      const c = copyOf(tab());
      root.innerHTML = html`${head}<p class="lead">${c.cupTitle}에서 <span class="em-key">${c.competency} 순서</span>를 먼저 확정해 주세요.</p>
        <div class="btns"><button type="button" class="btn primary" data-act="go-cup">${c.cupTitle}으로 이동</button></div>`.s;
      on(root, 'click', '[data-act="go-cup"]', () => show('cup'));
      return;
    }

    const vs = w.expr?.students ?? [];
    const play = vs.length ? readPlay(vs, order) : null;

    // 순서가 바뀌었거나 아직 없으면 예시 학생부터(실패하면 다시 시도 단추)
    if (!play) {
      if (!busy() && !errMsg) queueMicrotask(() => void loadStudents());
      root.innerHTML = html`${head}
        ${isBusy(BUSY_STUDENTS) ? aiLoad(loadMsg, { key: BUSY_STUDENTS }) : ''}
        ${errMsg ? html`<p class="err">${errMsg}</p><div class="btns"><button type="button" class="btn primary" data-act="retry-students">다시 시도</button></div>` : ''}`.s;
      setStepNext({ why: '예시 학생을 받은 뒤 표현을 골라 주세요' });
      on(root, 'click', '[data-act="retry-students"]', () => {
        errMsg = '';
        void loadStudents();
      });
      return;
    }

    const { questions } = aiInputs(w);
    const cur = current(play, vs, order);
    const student = vs[play.si]!;
    const comps = studentComps(student, order);
    const chosen = allPicks(play);

    // 표현이 아직 없으면 받기(오류가 없을 때 한 번)
    if (cur && !play.pair && !busy() && !errMsg) {
      queueMicrotask(() => void (lastRefine ? loadPair(lastRefine.base) : loadPair()));
    }

    const lead = play.done
      ? html`<p class="lead" id="sampleLead">선택한 문장을 확인한 뒤 <span class="em-ask">「이 표현으로 확정」</span>을 누르세요.</p>`
      : html`<p class="lead" id="sampleLead">예시 학생(<span class="em-stu">${student.name}</span>)의 응답을 보고 두 표현 가운데 <span class="em-ask">더 마음에 드는 쪽을 누르세요.</span></p>`;

    // 앞 문장·앞 학생에서 이어지는 요청과 이 문장에 한 요청을 나눠 보임(긴 요청은 줄이고 전체는 title)
    const short = (r: string) => {
      const c = [...r];
      return `${c.slice(0, 12).join('')}${c.length > 12 ? '…' : ''}`;
    };
    const delBtn = (which: 'g' | 's', n: number, r: string): Safe =>
      html`<button type="button" class="req-del" data-req-del="${which}:${n}" aria-label="「${short(r)}」 요청 지우기" ${busy() ? raw('disabled') : ''}>${raw(ICON.x)}</button>`;
    const reqChips = [
      ...globalRequests(play).map((r, n) => html`<span class="chip keep req-chip" title="${r}">앞 요청: ${short(r)}${delBtn('g', n, r)}</span>`),
      ...play.sentReqs.map((r, n) => html`<span class="chip acc req-chip" title="${r}">요청: ${short(r)}${delBtn('s', n, r)}</span>`),
    ];
    const canUndo = !busy() && (fineOpen || play.hist.length > 0);
    const vbar = html`<div class="round" id="vbar">
      <div class="round-left">
        <span class="v-lbl">${
          cur
            ? html`예시 학생 ${cur.si + 1} / ${vs.length} · 문장 ${cur.step + 1} / ${cur.total} · <span class="v-comp">${cur.comp}</span>`
            : html`예시 학생 ${vs.length}명 선택 완료 (총 ${chosen.length}문장)`
        }</span>
        <div class="chips">${reqChips}</div>
      </div>
      ${play.done ? '' : html`<button type="button" class="btn sm" data-act="undo" ${canUndo ? '' : raw('disabled')}>이전 문장</button>`}
    </div>`;

    const err = errMsg && refineFailed && play.pair
      ? html`<p class="err one-line" role="alert" style="margin-top:12px">${errMsg}</p>`
      : errMsg
      ? html`<p class="err" style="margin-top:12px">${errMsg}</p><div class="btns"><button type="button" class="btn" data-act="retry">다시 시도</button></div>`
      : pairWarn
        ? html`<p class="pair-warn" role="status">${pairWarn}</p>`
        : '';

    let body: Safe;
    if (play.done) {
      body = html`<div class="stage-box chosen-box">
        ${vbar}
        <p class="dim" style="margin:0 0 4px">선택한 문장을 기준으로 전체 학생 초안의 표현을 맞춥니다.</p>
        <div class="expr-done-grid">${vs.map((st, idx) =>
          html`<div class="done-stu-card"><h4>${st.name} (${(play.picks[idx] ?? []).length}문장)</h4><p>${(play.picks[idx] ?? []).join(' ') || '—'}</p></div>`,
        )}</div>
        ${err}
        <div class="btns">${
          isBusy(BUSY_GUIDE)
            ? aiLoad(loadMsg, { inline: true, key: BUSY_GUIDE })
            : html`<button type="button" class="btn primary" data-act="decide">이 표현으로 확정</button>`
        }</div>
      </div>`;
    } else {
      let cards: Safe | '' = '';
      if (isBusy(BUSY_PAIR)) cards = html`<div class="vers loading">${aiLoad(loadMsg, { key: BUSY_PAIR })}</div>`;
      else if (play.pair) {
        cards = html`<div class="vers">${play.pair.map((t, k) => {
          const isOn = sel === k;
          const label = k === 0 ? '표현 A' : '표현 B';
          const toneTag = w.tone.used && play.refines === 0 && k === 0 ? html`<span class="chip acc">파악한 표현</span>` : '';
          let act: Safe | '' = '';
          if (isOn) {
            act = fineOpen
              ? html`<div class="ver-actions">
                  <textarea class="ver-ta" data-role="req" rows="2" placeholder="예: 문장을 조금 더 담백하게 고쳐 주세요">${fineDraft}</textarea>
                  <div class="ver-btns">
                    <button type="button" class="btn sm" data-act="cancel-refine">취소</button>
                    <button type="button" class="btn sm primary" data-act="do-refine">요청 반영</button>
                  </div>
                </div>`
              : html`<div class="ver-actions">
                  <div class="ver-btns">
                    <span class="ver-hint">마음에 들면 선택하고, 수정할 부분이 있으면 요청을 적어 다듬으세요</span>
                    <button type="button" class="btn sm" data-act="refine">표현 다듬기</button>
                    <button type="button" class="btn sm primary" data-act="choose">이 표현 선택</button>
                  </div>
                </div>`;
          }
          return html`<div class="ver ${isOn ? 'on' : ''}" data-v="${k}" role="button" tabindex="0" aria-pressed="${String(isOn)}">
            <div class="ver-head">
              <span class="vn">${raw(radioSvg(isOn))}<span>${label}</span>${toneTag}</span>
              <span class="vb">${sizeText(t)}</span>
            </div>
            <div class="ver-txt">${t}</div>
            ${act}
          </div>`;
        })}</div>`;
      }
      body = html`<div class="expr-layout">
        ${evidencePanel(student, questions, comps, cur?.comp ?? null, play, vs)}
        <div class="stage-box">${vbar}${cards}${err}</div>
      </div>`;
    }

    root.innerHTML = html`${head}${lead}${body}`.s;
    fitText(root.querySelector<HTMLTextAreaElement>('[data-role="req"]'));
    setStepNext(stepState(w, 'expr') === 'done' ? {} : { why: play.done ? '「이 표현으로 확정」을 눌러 주세요' : '두 표현 가운데 하나씩 끝까지 골라 주세요' });

    // ── 이벤트 ──
    const pick = (k: 0 | 1) => {
      if (busy() || play.done || sel === k) return;
      sel = k;
      fineOpen = false;
      fineDraft = '';
      refresh();
    };
    on(root, 'click', '.ver', (el, ev) => {
      if ((ev.target as Element).closest('.ver-actions')) return;
      pick(Number(el.dataset.v) as 0 | 1);
    });
    on<KeyboardEvent>(root, 'keydown', '.ver', (el, ev) => {
      if ((ev.target as Element).closest('.ver-actions')) return;
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        pick(Number(el.dataset.v) as 0 | 1);
      }
    });
    on(root, 'click', '[data-act="choose"]', () => {
      if (busy() || sel === null) return;
      const next = choose(play, vs, order, sel);
      clearRefineFail();
      resetLocal();
      savePlay(tab(), next);
      refresh();
    });
    on(root, 'click', '[data-act="refine"]', () => {
      if (busy() || sel === null) return;
      fineOpen = true;
      refresh();
      root.querySelector<HTMLTextAreaElement>('[data-role="req"]')?.focus();
    });
    on(root, 'click', '[data-act="cancel-refine"]', () => {
      if (busy()) return;
      fineOpen = false;
      fineDraft = '';
      refresh();
    });
    on(root, 'input', '[data-role="req"]', (el) => {
      fineDraft = (el as HTMLTextAreaElement).value;
      fitText(el);
    });
    on(root, 'click', '[data-act="do-refine"]', () => {
      if (busy() || sel === null) return;
      const r = refine(play, sel, fineDraft);
      resetLocal();
      savePlay(tab(), r.play);
      void loadPair(r.base, play);
    });
    on(root, 'click', '[data-req-del]', (el) => {
      if (busy()) return;
      const [which, n] = (el.dataset.reqDel ?? '').split(':');
      const next = removeRequest(play, which === 'g' ? 'global' : 'sent', Number(n));
      if (next === play) return;
      savePlay(tab(), next);
      refresh();
    });
    on(root, 'click', '[data-act="undo"]', () => {
      if (busy()) return;
      if (fineOpen) {
        fineOpen = false;
        fineDraft = '';
        refresh();
        return;
      }
      clearRefineFail();
      resetLocal();
      savePlay(tab(), undo(play));
      refresh();
    });
    on(root, 'click', '[data-act="retry"]', () => {
      errMsg = '';
      if (play.done) void decideGuide();
      else if (lastRefine) void loadPair(lastRefine.base);
      else void loadPair();
    });
    on(root, 'click', '[data-act="decide"]', () => void decideGuide());
  },
});
