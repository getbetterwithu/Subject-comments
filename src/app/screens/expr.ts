/** 표현 월드컵 화면 (Opus B 담당). 규칙은 docs/UI.md */
import { registerScreen, refresh, show, nextStep } from '../router';
import { work, update, tab } from '../store';
import { html, on, aiLoad, isBusy, setBusy, sizeText } from '../ui';
import { ai, isMock } from '../ai';
import { toneSamplesForAi } from '../workLogic';
import type { Tab, VirtualStudent } from '../../types';
import { aiInputs } from './cup.logic';
import {
  type ExprPlay, acceptPair, allPicks, asPlay, carriedPicks, choose, compOrder, current, globalRequests, newPlay, ownPicks,
  refine, studentComps, undo,
} from './expr.logic';

const BUSY_STUDENTS = 'expr.students';
const BUSY_PAIR = 'expr.pair';
const BUSY_GUIDE = 'expr.guide';

// 화면 안에서만 쓰는 잠깐의 값(저장하지 않음)
let sel: 0 | 1 | null = null;
let fineOpen = false;
let fineDraft = '';
let errMsg = '';
let loadMsg = '';
/** 실패한 다듬기를 다시 시도할 때 쓰는 값(요청은 진행 상태에 저장돼 있음) */
let lastRefine: { base: string } | null = null;

const busy = () => isBusy(BUSY_STUDENTS) || isBusy(BUSY_PAIR) || isBusy(BUSY_GUIDE);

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
  loadMsg = 'AI가 가상 학생을 만들고 있어요';
  refresh();
  try {
    const vs = await ai().virtualStudents({ questions, students, order });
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
async function loadPair(base?: string): Promise<void> {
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
  loadMsg = base ? 'AI가 다듬고 있어요' : 'AI가 문장을 쓰고 있어요';
  refresh();
  try {
    let got: ExprPlay | null = null;
    // 실제 요청은 작업 검사에서 탈락 표현과 중복까지 함께 재시도한다.
    const attempts = isMock() ? 3 : 1;
    for (let i = 0; i < attempts && !got; i++) {
      const pair = await ai().sentencePair({
        questions,
        student: cur.student,
        comp: cur.comp,
        chosen: ownPicks(play),
        carried: carriedPicks(play),
        rejected: play.rejected,
        base,
        requests: [...play.sentReqs],
        globalRequests: globalRequests(play),
        trail: play.trail.map((s) => ({ ...s, notChosen: [...s.notChosen] })),
        toneSamples: toneSamplesForAi(w),
      });
      got = acceptPair(play, pair);
    }
    if (!got) throw new Error('새 표현을 받지 못했습니다');
    savePlay(t, got);
    lastRefine = null;
  } catch (e) {
    errMsg = (e as Error).message;
  } finally {
    setBusy(BUSY_PAIR, false);
    refresh();
  }
}

/** 「이 틀로 정하기」: 고른 문장 모음·예전 세특·요청 → 말투 지침 */
async function decideGuide(): Promise<void> {
  if (busy()) return;
  const t = tab();
  const w = work();
  const e = w.expr;
  if (!e) return;
  setBusy(BUSY_GUIDE, true);
  errMsg = '';
  loadMsg = 'AI가 말투를 살피고 있어요';
  refresh();
  try {
    const guide = await ai().styleGuide({
      chosen: e.chosen,
      toneSamples: toneSamplesForAi(w),
      requests: e.requests,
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
  if (!errMsg) {
    const n = nextStep('expr');
    if (n) show(n);
  }
}

function studentCard(s: VirtualStudent, questions: { no: number; title: string }[]) {
  const qs = questions.filter((q) => s.answers[q.no]?.trim());
  return html`<div class="card"><div class="stu-h"><div><span class="nm">${s.name}</span><span class="id">가상 학생</span></div></div>
    <div class="qa">${qs.map(
      (q) => html`<div><span class="q"><b>${q.no}</b>${q.title}</span><span class="${[...(s.answers[q.no] ?? '')].length < 12 ? 'thin' : ''}">${s.answers[q.no]}</span></div>`,
    )}</div></div>`;
}

function compCard(comps: string[], curComp: string | null) {
  return html`<div class="card"><div class="label">역량</div><div class="chips">${comps.map(
    (c) => html`<span class="chip ${c === curComp ? 'acc' : ''}">${c}</span>`,
  )}</div></div>`;
}

registerScreen({
  id: 'expr',
  render(root) {
    root.classList.add('body');
    const w = work();
    const order = compOrder(w);
    const head = html`<h2 class="h2">표현 월드컵</h2>`;

    if (!order.length) {
      root.innerHTML = html`${head}<p class="lead">역량 월드컵에서 <span class="em-key">순서</span>를 먼저 정해 주세요.</p>
        <div class="btns"><button class="btn primary" data-act="go-cup">역량 월드컵</button></div>`.s;
      on(root, 'click', '[data-act="go-cup"]', () => show('cup'));
      return;
    }

    const vs = w.expr?.students ?? [];
    const play = vs.length ? readPlay(vs, order) : null;

    // 순서가 바뀌었거나 아직 없으면 가상 학생부터(실패하면 다시 시도 단추)
    if (!play) {
      if (!busy() && !errMsg) queueMicrotask(() => void loadStudents());
      root.innerHTML = html`${head}
        ${isBusy(BUSY_STUDENTS) ? aiLoad(loadMsg) : ''}
        ${errMsg ? html`<p class="err">${errMsg}</p><div class="btns"><button class="btn primary" data-act="retry-students">다시 시도</button></div>` : ''}`.s;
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
      ? ''
      : html`<p class="lead" id="sampleLead">예시 학생(<span class="em-stu">${student.name}</span>)의 설문 응답으로 본 학생의 역량은 ${comps.map(
          (c, i) => html`${i ? ', ' : ''}<span class="em-comp">${c}</span>`,
        )}입니다. 이를 조합해서 제가 ${tab() === 'club' ? '특기사항' : '세특'} 예시를 보여드리겠습니다. <span class="em-ask">더 마음에 드는 표현을 골라주세요.</span></p>`;

    const chosenBox = chosen.length
      ? html`<div class="chosen-box"><div class="label">고른 문장 모음</div>${play.picks.map((p) =>
          p.length ? html`<div class="chosen-txt">${p.join(' ')}</div>` : '',
        )}</div>`
      : '';

    // 앞 문장·앞 학생에서 이어지는 요청과 이 문장에 한 요청을 나눠 보임(긴 요청은 줄이고 전체는 title)
    const short = (r: string) => {
      const c = [...r];
      return `${c.slice(0, 12).join('')}${c.length > 12 ? '…' : ''}`;
    };
    const reqChips = [
      ...globalRequests(play).map((r) => html`<span class="chip keep" title="${r}">앞 요청: ${short(r)}</span>`),
      ...play.sentReqs.map((r) => html`<span class="chip acc" title="${r}">요청: ${short(r)}</span>`),
    ];
    const canUndo = !busy() && (fineOpen || play.hist.length > 0);
    const vbar = html`<div class="round" id="vbar"><span class="v-lbl">${
      cur ? html`가상 학생 ${cur.si + 1} / ${vs.length} · 문장 ${cur.step + 1} / ${cur.total} · <span class="v-comp">${cur.comp}</span>` : ''
    }</span><div class="chips">${reqChips}</div><button class="btn sm" data-act="undo" style="margin-left:auto" ${canUndo ? '' : 'disabled'}>이전</button></div>`;

    let cards: unknown = '';
    if (!play.done) {
      if (isBusy(BUSY_PAIR)) cards = html`<div class="vers loading">${aiLoad(loadMsg)}</div>`;
      else if (play.pair) {
        cards = html`<div class="vers">${play.pair.map((t, k) => {
          const isOn = sel === k;
          let act: unknown = '';
          if (isOn) {
            act = fineOpen
              ? html`<div class="ver-actions"><textarea class="ver-ta" data-role="req" rows="2" placeholder="예: 두 번째 문장을 더 짧게 고쳐 주세요">${fineDraft}</textarea><div class="ver-btns"><button type="button" class="btn sm ghost" data-act="cancel-refine">취소</button><button type="button" class="btn sm primary" data-act="do-refine">다듬기</button></div></div>`
              : html`<div class="ver-actions"><div class="ver-btns"><button type="button" class="btn sm primary" data-act="choose">이 문장으로 할게요</button><button type="button" class="btn sm" data-act="refine">더 다듬어볼게요</button></div></div>`;
          }
          const toneTag = w.tone.used && play.refines === 0 && k === 0 ? html`<span class="vn">파악한 말투</span>` : '';
          return html`<div class="ver ${isOn ? 'on' : ''}" data-v="${k}" role="button" tabindex="0" aria-pressed="${String(isOn)}">${toneTag}<div class="ver-txt">${t}</div><div class="vb">${sizeText(t)}</div>${act}</div>`;
        })}</div>`;
      }
    }

    const err = errMsg
      ? html`<p class="err">${errMsg}</p><div class="btns"><button class="btn" data-act="retry">다시 시도</button></div>`
      : '';

    const finish = play.done
      ? html`<div class="btns">${
          isBusy(BUSY_GUIDE) ? aiLoad(loadMsg, { inline: true }) : html`<button class="btn primary" data-act="decide">이 틀로 정하기</button>`
        }</div>`
      : '';

    root.innerHTML = html`${head}${lead}${chosenBox}${vbar}${cards}${err}${finish}
      <div style="height:26px"></div>
      <div class="grid2 half"><div>${studentCard(student, questions)}</div><div>${compCard(comps, cur?.comp ?? null)}</div></div>`.s;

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
    });
    on(root, 'click', '[data-act="do-refine"]', () => {
      if (busy() || sel === null) return;
      const r = refine(play, sel, fineDraft);
      resetLocal();
      savePlay(tab(), r.play);
      void loadPair(r.base);
    });
    on(root, 'click', '[data-act="undo"]', () => {
      if (busy()) return;
      if (fineOpen) {
        fineOpen = false;
        fineDraft = '';
        refresh();
        return;
      }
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
