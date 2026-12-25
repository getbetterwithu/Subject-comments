/**
 * 종합의견 2단계 「표현 정하기」. 두 문장 가운데 마음에 드는 쪽을 10번 고르고, 나온 본보기 글을 고치거나 AI에게 말로 다듬게 한 뒤 확정한다.
 * 고를 때마다 서버(putTone)에 저장한다. 모양은 세특 표현 정하기(pairs.css의 pr-*)를 그대로 쓴다.
 */
import '../../app/screens/pairs.css';
import { registerScreen, setStepNext, type Screen } from '../../app/router';
import { local } from '../../app/safeStorage';
import { fitText, html, on, type Safe } from '../../app/ui';
import { judgmentPreference, judgmentVotes } from '../ai/tone';
import type { TonePair } from '../ai/knowledge';
import { act, banner, hr, hrCall, notReady, redrawer } from './hrState';

const DIFF_KEY = 'hr.tone.showDiff';
function readShowDiff(): boolean {
  try {
    return local().getItem(DIFF_KEY) === '1';
  } catch {
    return false;
  }
}
function writeShowDiff(v: boolean): void {
  try {
    local().setItem(DIFF_KEY, v ? '1' : '0');
  } catch {
    /* 저장소를 쓰지 못하면 이번 화면에서만 유지 */
  }
}
/** 다른 부분 표시: 세특 문장 고르기(pairs.ts)와 같은 기본값(꺼짐), 선택을 기억 */
let showDiff = readShowDiff();
/** 말로 다듬기 요청 칸(다시 그려도 남게) */
let note = '';
/** 확정 전에 고쳐 쓴 본보기(다시 그려도 남게). 반이 바뀌면 버림 */
let sampleEdit: { classId: string; text: string } | null = null;

/** 다른 부분(diff)을 표시한 문장 */
function sentence(text: string, diff: string): Safe {
  const at = diff ? text.indexOf(diff) : -1;
  if (at < 0) return html`${text}`;
  return html`${text.slice(0, at)}<span class="pr-diff">${diff}</span>${text.slice(at + diff.length)}`;
}

function card(p: TonePair, i: number, total: number, picked: 'a' | 'b' | undefined): Safe {
  const opt = (side: 'a' | 'b'): Safe => {
    const on_ = picked === side;
    return html`<button type="button" class="pr-opt${on_ ? ' on' : picked ? ' off' : ''}" data-pair="${p.id}" data-side="${side}" aria-pressed="${on_ ? 'true' : 'false'}"><span class="pick-mark" aria-hidden="true">✓</span><span class="pr-text">${sentence(p[side].text, p[side].diff)}</span><span class="pr-foot">${on_ ? '고른 문장' : '이 문장 고르기'}</span></button>`;
  };
  return html`<article class="pr-card" role="group" aria-label="문제 ${i + 1}"><div class="pr-no">문제 ${i + 1} / ${total} · 다른 점: ${p.focus}</div><div class="pr-opts">${opt('a')}${opt('b')}</div></article>`;
}

function render(root: HTMLElement): void {
  view.bind(root);
  root.classList.add('body');
  hr.draftsAuto = false;
  const title = html`<h2 class="h2">표현 정하기</h2>`;
  const wait = notReady(view.redraw);
  if (wait) {
    setStepNext({ why: '반 자료를 불러온 뒤 고를 수 있습니다' });
    root.innerHTML = html`${title}${wait}`.s;
    return;
  }
  const cv = hr.cv!;
  const pairs = hr.app!.tonePairs ?? [];
  const tone = cv.tone ?? { picks: {}, sample: '', confirmed: false };
  const picks = (tone.picks ?? {}) as Record<string, 'a' | 'b'>;
  const total = pairs.length;
  const chosen = Object.keys(picks).length;
  const left = cv.summary?.steps?.toneLeft ?? Math.max(0, total - chosen);
  const all = left === 0;
  const { front, back } = judgmentVotes(picks);
  if (sampleEdit && sampleEdit.classId !== cv.id) sampleEdit = null;
  const sample = sampleEdit?.text ?? tone.sample ?? '';
  const edited = !!sampleEdit && sampleEdit.text !== tone.sample;
  const confirmed = tone.confirmed && !edited;
  const pct = total ? Math.round((chosen / total) * 100) : 0;

  setStepNext(
    all
      ? confirmed
        ? {}
        : { note: '본보기 글을 확정하면 그 표현으로 씁니다' }
      : { why: `두 문장 고르기가 ${left}개 남았습니다` },
  );

  const preference = judgmentPreference(picks);
  const rule = !all
    ? '모두 고르면 판단을 둘 자리의 기준을 보여 드립니다.'
    : preference === 'front'
      ? '여러 번 한 일은 되도록 태도 판단을 먼저 씁니다. 한 번 한 일은 대개 행동을 먼저 씁니다.'
      : preference === 'back'
        ? '되도록 행동을 먼저 쓰고 뒤에서 태도 판단으로 맺습니다. 같은 끝맺음은 세 번 이어지지 않게 합니다.'
        : '앞쪽과 뒤쪽 선택이 고르게 섞여 있어 두 가지 문장 순서를 섞어 씁니다.';

  root.innerHTML = html`${title}${banner()}
    <div class="pr-bar"><div class="pr-prog"><strong role="status">${all ? `${total}문제를 모두 골랐습니다` : `고른 문제 ${chosen} / ${total}`}</strong><span class="pr-meter" aria-hidden="true"><i style="width:${pct}%"></i></span><span class="chip">앞쪽 판단 ${front} · 뒤쪽 판단 ${back}</span></div>
      <div class="pr-tools"><button type="button" class="btn sm" data-act="diff" aria-pressed="${showDiff ? 'true' : 'false'}">다른 부분 표시</button></div></div>
    <div class="rk-wrap">
      <div class="pr-list${showDiff ? ' show-diff' : ''}">${pairs.map((p, i) => card(p, i, total, picks[String(p.id)]))}</div>
      <aside class="rk-side">
        <section class="card">
          <h3 class="rk-title">정한 표현과 본보기 <span class="chip ${confirmed ? 'acc' : 'warn'}" id="hrToneState">${!chosen ? '아직 고르기 전' : confirmed ? '표현 확정됨' : '확정 전'}</span></h3>
          <p class="rk-note">${confirmed
            ? '확정한 표현입니다. 바꾸려면 아래 글을 고친 뒤 다시 확정해 주세요.'
            : all
              ? '고른 문장으로 만든 본보기 글입니다. 직접 고치거나 AI에게 말로 다듬어 달라고 한 뒤 확정해 주세요.'
              : `${total}문제를 다 고르면 본보기 글이 나옵니다.`}</p>
          <ul class="rk-how"><li>${rule}</li><li>오래 반복한 행동은 「~한 학생으로,」, 「~하는 태도로」, 「~하는 모습을 꾸준히 보임」 가운데 하나로, 한 번 있었던 일은 행동을 먼저 쓰고 「~하는 모습을 보임」으로 맺습니다.</li></ul>
          <label class="label" for="hrToneSample" style="margin-top:12px;display:block">표현 본보기 글 (직접 고칠 수 있습니다)</label>
          <textarea class="big" id="hrToneSample" rows="5" placeholder="${total}문제를 모두 고르면 본보기 글이 나옵니다.">${sample}</textarea>
          <label class="label" for="hrToneNote" style="margin-top:12px;display:block">말로 다듬기 요청 (선택 · 1분쯤 걸릴 수 있음)</label>
          <input type="text" class="input" id="hrToneNote" value="${note}" placeholder="예: 문장을 조금 더 짧게 끊어 주세요">
          <div class="btns" style="margin-top:12px">
            <button type="button" class="btn sm" data-act="rewrite" ${!sample.trim() || hr.busy ? 'disabled' : ''}>요청 반영해 다시 보기</button>
            <button type="button" class="btn sm primary" data-act="confirm" ${!all || !sample.trim() || hr.busy ? 'disabled' : ''}>${confirmed ? '확정됨 · 이 표현으로 쓰기' : '이 표현으로 확정하기'}</button>
          </div>
        </section>
      </aside>
    </div>`.s;

  const id = cv.id;
  on(root, 'click', '.pr-opt', (el) => {
    if (hr.busy) return;
    const next = { ...picks, [el.dataset.pair!]: el.dataset.side as 'a' | 'b' };
    void act('고른 문장을 저장하는 중입니다…', () => hrCall().putTone(id, { picks: next, confirmed: false }), view.redraw);
  });
  on(root, 'click', '[data-act=diff]', () => {
    showDiff = !showDiff;
    writeShowDiff(showDiff);
    view.redraw();
  });
  const ta = root.querySelector<HTMLTextAreaElement>('#hrToneSample')!;
  ta.addEventListener('input', () => {
    sampleEdit = { classId: id, text: ta.value };
    fitText(ta);
    const chip = root.querySelector('#hrToneState');
    if (chip && ta.value !== tone.sample) {
      chip.className = 'chip warn';
      chip.textContent = '확정 전';
    }
  });
  root.querySelector<HTMLInputElement>('#hrToneNote')!.addEventListener('input', (e) => {
    note = (e.target as HTMLInputElement).value;
  });
  on(root, 'click', '[data-act=rewrite]', async () => {
    if (hr.busy) return;
    const ask = note.trim();
    if (!ask) {
      hr.error = '다듬을 요청을 먼저 적어 주세요.';
      return view.redraw();
    }
    const res = await act('AI가 요청을 반영해 본보기를 다시 쓰는 중입니다…', () => hrCall().rewriteTone(id, ask, ta.value.trim()), view.redraw);
    if (!res) return;
    sampleEdit = null;
    await act('바뀐 본보기를 저장하는 중입니다…', () => hrCall().putTone(id, { sample: res.sample, confirmed: false }), view.redraw);
  });
  on(root, 'click', '[data-act=confirm]', async () => {
    if (hr.busy) return;
    const text = ta.value;
    const res = await act('표현을 확정하는 중입니다…', () => hrCall().putTone(id, { sample: text, confirmed: true }), view.redraw);
    if (res) {
      sampleEdit = null;
      view.redraw();
    }
  });
}

const view = redrawer('hrTone', render);

export const hrToneScreen: Screen = { id: 'hrTone', render };
/** 앱에 등록(main.ts가 부름) */
export function registerHrTone(): void {
  registerScreen(hrToneScreen);
}
/** 시험용 */
export function resetHrTone(): void {
  showDiff = false;
  try {
    local().removeItem(DIFF_KEY);
  } catch {
    /* 저장소 정리 실패 무시 */
  }
  note = '';
  sampleEdit = null;
}
