/** 말투 확인: 정한 말투로 쓴 짧은 글, 규칙과 그 근거가 된 문제, 「이대로 쓰기」와 「말로 고치기」 */
import './toneCheck.css';
import { ruleView, toneRulesChanged, type ToneDecision, type ToneRule } from '../../ai/tasks/tone';
import type { Work } from '../../types';
import { registerScreen, refresh, setStepNext, show, nextStep, openSettings, type StepNext } from '../router';
import { aiGapFor, bindAiGap, isNoAiMessage, renderAiGap } from '../aiNeed';
import { hasDrafts, state, tab, work } from '../store';
import {
  TONE_BUSY, allPicked, confirmTone, correctTone, decideTone, dropToneRequest, retryPreview, toneError, toneStale,
} from '../toneFlow';
import { aiLoad, fitText, html, isBusy, on, type Safe } from '../ui';

/** 자주 하는 말. 누르면 입력칸에 덧붙음 */
const QUICK = ['문장을 더 짧게 끊어 주세요', '한 일을 먼저 써 주세요', '꾸미는 말을 줄여 주세요', '드러난 역량을 말로 밝혀 주세요'];

let note = '';

const redraw = (): void => {
  if (state().screen === 'toneCheck' || state().screen === 'pairs') refresh();
};

function goNext(): void {
  const n = nextStep('toneCheck');
  if (n) show(n);
}

function next(w: Work): StepNext {
  if (isBusy(TONE_BUSY)) return { why: '표현을 정하고 있습니다' };
  if (!w.pairs?.decision || toneStale(w)) return { why: '표현을 먼저 정해 주세요' };
  return w.pairs.confirmed ? { onNext: goNext } : { why: '「이대로 쓰기」를 눌러 주세요 (건너뛰려면 위 「작업 표」 선택)' };
}

const nosText = (nos: number[]): string => nos.map((n) => `${n}번`).join(', ');

/** 얼마나 확실한지: 등급 대신 무엇을 보고 정했는지로 말함 */
function basis(r: ToneRule): string {
  if (r.requestNos.length) return '직접 말씀하신 것';
  if (r.confidence === 'low') return `${nosText(r.evidenceNos)} 문제 하나로 정해 가볍게만 따릅니다`;
  return `${nosText(r.evidenceNos)}에서 이쪽을 고르셨습니다`;
}

function ruleItem(d: ToneDecision, given: ToneRule): Safe {
  // 예전에 저장한 규칙도 지금 뜻으로 보임(초안에 주는 지시와 같게)
  const r = given;
  const v = ruleView(given);
  const pick = (list: { no: number; text: string }[], n: number): string => list.find((x) => x.no === n)?.text ?? '';
  return html`<li><div class="tc-rule-h">${v.axisName ? html`<strong>${v.axisName}: ${v.sideName}</strong>` : ''}<span class="tc-basis">${basis(r)}</span></div><p>${v.how}</p>${v.own ? html`<p class="tc-own">직접 말씀하신 것: ${v.own}</p>` : ''}${
    r.evidenceNos.length
      ? html`<details><summary>고르신 문장 보기</summary>${r.evidenceNos.map(
          (n) => html`<dl class="tc-ev"><dt>${n}번에서 고른 문장</dt><dd>${pick(d.samples, n)}</dd><dt>고르지 않은 문장</dt><dd>${pick(d.rejected, n)}</dd></dl>`,
        )}</details>`
      : ''
  }</li>`;
}

function result(w: Work): Safe {
  const tw = w.pairs!;
  const d = tw.decision!;
  return html`<section class="card tc-main"><div class="tc-head"><h2 class="h2">이런 표현으로 쓰겠습니다</h2>${tw.confirmed && !toneStale(w) ? html`<span class="chip">확정함</span>` : ''}</div>
    <p class="lead">${d.summary}</p>
    ${tw.preview
      ? html`<div class="tc-sample"><div class="label">이 표현으로 써 본 글</div><p>${tw.preview}</p></div><p class="tc-help">표현을 보여 드리려고 만든 샘플 글입니다. 어느 학생의 세특에도 들어가지 않습니다.</p>`
      : isBusy(TONE_BUSY) ? '' : html`<button type="button" class="btn" data-act="preview">이 표현으로 써 본 글 보기</button>`}
    <h3 class="h3">정한 것</h3>
    ${toneRulesChanged(d) ? html`<p class="tc-help tc-changed" role="note">표현 기준이 바뀌었습니다. 「문장 끝맺음」과 「역량을 쓰는 말」은 이제 교사의 판단을 어디에 어떻게 쓸지를 정합니다. 고르신 쪽은 그대로입니다.</p>` : ''}
    ${d.rules.length ? html`<ul class="tc-rules">${d.rules.map((r) => ruleItem(d, r))}</ul>` : html`<p class="tc-help">고르신 것이 모두 엇갈려 정한 것이 없습니다.</p>`}
    ${d.undecided.length
      ? html`<h3 class="h3">정하지 않은 것</h3><ul class="tc-rules open">${d.undecided.map(
          (u) => html`<li><div class="tc-rule-h"><strong>${u.axisName}</strong><span class="tc-basis">${u.reason}</span></div><p>한쪽으로 정하지 않고 내용에 맞게 씁니다.</p></li>`,
        )}</ul>`
      : ''}</section>`;
}

function side(w: Work): Safe {
  const tw = w.pairs!;
  const busy = isBusy(TONE_BUSY);
  const stale = toneStale(w);
  const done = tw.confirmed && !stale;
  return html`<aside class="tc-side"><section class="card"><h3 class="h3">${done ? '이 표현으로 초안을 씁니다' : '마음에 드시면 이대로 씁니다'}</h3>
      <p class="tc-help">이제부터 쓰는 모든 학생의 초안에 똑같이 적용합니다.${hasDrafts(tab()) ? ' 이미 쓴 초안은 그대로 있습니다. 작업 표에서 「다시 만들기」를 누르면 새 표현으로 씁니다.' : ''}</p>
      <button type="button" class="btn primary tc-wide" data-act="${done ? 'go' : 'confirm'}" ${busy || stale ? 'disabled' : ''}>${done ? '작업 표로 가기' : '이대로 쓰기'}</button>${
        done ? '' : html`<button type="button" class="btn sm ghost tc-skip" data-act="skip-tone">표현 정하지 않고 작업 표로 가기</button>`
      }</section>
    <section class="card"><h3 class="h3">말로 고치기</h3><p class="tc-help">바꾸고 싶은 점을 편하게 적어 주세요. 다시 정할 때도 계속 지킵니다.</p>
      ${tw.requests.length
        ? html`<ul class="tc-asked" aria-label="지금까지 고친 말">${tw.requests.map((r, i) => html`<li><span>${r}</span><button type="button" class="btn sm" data-drop="${i}" aria-label="「${r}」 빼기" ${busy ? 'disabled' : ''}>빼기</button></li>`)}</ul>`
        : ''}
      <div class="tc-quick">${QUICK.map((q) => html`<button type="button" class="tc-chip" data-quick="${q}" ${busy ? 'disabled' : ''}>${q}</button>`)}</div>
      <textarea class="big" data-note rows="3" aria-label="고치고 싶은 점" placeholder="예: 역량 이름은 한 번만 써 주세요" ${busy ? 'disabled' : ''}>${note}</textarea>
      <button type="button" class="btn tc-wide" data-act="fix" ${busy || !note.trim() || !allPicked(tw) ? 'disabled' : ''}>고쳐서 다시 보기</button></section></aside>`;
}

registerScreen({
  id: 'toneCheck',
  render(root) {
    root.classList.add('body', 'tc');
    const w = work();
    const t = tab();
    const busy = isBusy(TONE_BUSY);
    const stale = toneStale(w);
    const ready = allPicked(w.pairs);
    const load = busy
      ? aiLoad(w.pairs?.decision && !stale ? '정한 표현으로 글을 쓰고 있어요' : '고르신 문장으로 표현을 정하고 있어요', { inline: true, key: TONE_BUSY })
      : '';
    // 표현을 아직 정하지 않았거나 다시 정해야 하는데 쓸 AI가 없으면, 「API 키가 없습니다」 대신 무엇이 비었는지와 설정 단추를 보임
    const needAi = ready && (!w.pairs?.decision || stale);
    const gap = busy ? null : needAi || isNoAiMessage(toneError.tone) ? aiGapFor(toneError.tone) : null;
    const gapCard = gap ? renderAiGap(gap, '표현 정하기') : '';
    const err = gapCard || (toneError.tone && !busy ? html`<p class="err" role="alert">${toneError.tone}</p>` : '');
    const act = ready
      ? gap
        ? ''
        : html`<button type="button" class="btn primary" data-act="decide" ${busy ? 'disabled' : ''}>${w.pairs?.decision ? '바뀐 내용으로 다시 정하기' : '표현 정하기'}</button>`
      : html`<button type="button" class="btn" data-act="back">문장 고르기로 가기</button>`;
    root.innerHTML = (w.pairs?.decision
      ? html`${load}${err}${stale && !busy
          ? html`<div class="card tc-stale" role="status"><p>${ready ? '표현을 정한 뒤에 고른 문장이나 고친 말이 바뀌었습니다.' : '문장을 새로 고르고 계십니다. 모두 고르면 표현을 다시 정할 수 있습니다.'}</p>${act}</div>`
          : ''}<div class="tc-grid">${result(w)}${side(w)}</div>`
      : html`<div class="card tc-start"><h2 class="h2">${ready ? '고르신 문장으로 표현을 정합니다' : '문장을 먼저 골라 주세요'}</h2>
          <p class="lead">${ready ? '정한 표현과 그 표현으로 써 본 짧은 글을 보여 드립니다. 1분쯤 걸립니다.' : '문장 고르기에서 모두 고르면 표현을 정할 수 있습니다.'}</p>${act}${load}${err}</div>`).s;
    setStepNext(next(w));
    bindAiGap(root, () => openSettings('ai'), () => {
      toneError.tone = '';
      refresh();
    });

    on(root, 'click', '[data-act="decide"]', () => void decideTone(t, redraw));
    on(root, 'click', '[data-act="preview"]', () => void retryPreview(t, redraw));
    on(root, 'click', '[data-act="back"]', () => show('pairs'));
    on(root, 'click', '[data-act="go"]', goNext);
    on(root, 'click', '[data-act="skip-tone"]', goNext);
    on(root, 'click', '[data-act="confirm"]', () => {
      if (confirmTone(work())) refresh();
    });
    on(root, 'click', '[data-drop]', (b) => {
      dropToneRequest(work(), Number(b.dataset.drop));
      refresh();
    });
    const ta = root.querySelector('[data-note]') as HTMLTextAreaElement | null;
    fitText(ta);
    const sync = (): void => {
      note = ta!.value;
      fitText(ta);
      (root.querySelector('[data-act="fix"]') as HTMLButtonElement).disabled = isBusy(TONE_BUSY) || !note.trim() || !allPicked(work().pairs);
    };
    ta?.addEventListener('input', sync);
    on(root, 'click', '[data-quick]', (b) => {
      if (!ta) return;
      ta.value = [ta.value.trim(), b.dataset.quick].filter(Boolean).join('\n');
      sync();
      ta.focus();
    });
    on(root, 'click', '[data-act="fix"]', () => {
      const text = note;
      note = '';
      void correctTone(t, text, redraw);
    });
  },
});
