/**
 * 종합의견 2단계 「초안·내보내기」(시안 15 1안). 반 전체 초안을 카드로 보이고, 「글 고치기」를 누르면 그 학생을 크게 연다.
 * - 이 화면에 들어오면 아직 초안이 없는 학생을 한꺼번에 만든다(서버가 한 번에 3명씩). 이미 쓴 글과 선생님이 고친 글은 서버가 덮지 않는다.
 * - 글을 고치면 잠시 뒤 저장(putDraft)하고, 「읽고 확인함」을 누른 글만 엑셀용 파일(CSV)에 들어간다.
 * 모양은 세특 작업 표(work-layout·roster·tile·work-detail-card)와 카드·칩을 쓴다.
 */
import './hr.css';
import { registerScreen, setStepNext, show, openSettings, type Screen } from '../../app/router';
import { aiGap, bindAiGap, renderAiGap } from '../../app/aiNeed';
import { download, fitText, html, on, type Safe } from '../../app/ui';
import { HrError, hrApi, type ClassView, type ExportView, type StudentView, type Summary, type WeakMark } from '../api';
import { HR_PREFIX } from '../paths';
import { findSameStemHeld, nameStem } from '../privacy/maskNames';
import { act, banner, dropIfStale, errAt, forgetFailed, hr, hrCall, loadStudent, messageOf, notReady, redrawer, take } from './hrState';

type Row = Summary['students'][number];
type NameCheckItem = ClassView['names'][number];
type ProblemItem = StudentView['draft']['problems'][number] & { nameItemId?: string; nameText?: string };
type Filter = 'all' | 'issue' | 'unchecked' | 'checked' | 'pending';

/** 요약을 다시 받는 간격(쓰는 중인 학생이 있을 때) */
export const POLL_MS = 2500;
/** 글을 고친 뒤 저장까지 기다리는 시간 */
export const SAVE_MS = 600;

let filter: Filter = 'all';
let search = '';
/** 한 학생을 크게 여는지(아니면 반 전체 카드) */
let detailOpen = false;
let exportOpen = false;
let exportView: ExportView | null = null;
let exportError = '';
/** 근거 부족 학생에게 적던 메모(다시 그려도 남게) */
let memoDraft: { sid: string; text: string } | null = null;
/** C11: 같은 뿌리말 미리 가린 말 묶음 확인 상태(자동 해제하지 않고 담임 확인을 기다림) */
let groupPrompt: { classId: string; target: NameCheckItem; related: NameCheckItem[]; checked: Set<string> } | null = null;
/** 아직 저장하지 않은 고친 글 */
let pending: { classId: string; sid: string; text: string } | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let pollTimer: ReturnType<typeof setTimeout> | null = null;

const FAIL: Record<string, string> = { rejected: '검사 미통과', 'fix-source': '원문 수정 필요', error: '작성 오류' };
/** 근거가 약한 초안에 붙이는 표시. 초안은 그대로 보임 */
const WEAK = '근거 약함';
/** 근거가 약할 때 선생님께 묻는 한 줄(학생 말을 옮기지 않음). 서버 SINGLE_TEACHER_QUESTION과 같은 글 */
const WEAK_ASK = '이 학생에 대해 기억나는 장면이 있으면 한 줄로 적어 주세요.';
/** 통과한 초안이 근거 약함인지. 서버 weak 칸을 따르고, 없으면(옛 서버) fewAnswers로 미룸 */
const rowWeak = (x: Row): boolean => x.draft === 'ok' && ((x as Row & WeakMark).weak ?? x.fewAnswers);
const draftWeak = (s: StudentView): boolean => s.draft.status === 'ok' && ((s.draft as StudentView['draft'] & WeakMark).weak ?? s.fewAnswers);

const nameItemKey = (x: Pick<NameCheckItem, 'studentId' | 'itemId' | 'text'>): string => `${x.studentId}|${x.itemId}|${x.text}`;
const namesOfStudent = (cv: ClassView, sid: string): NameCheckItem[] => (cv.names ?? []).filter((x) => x.studentId === sid);
const pendingNamesOf = (cv: ClassView, sid: string): NameCheckItem[] =>
  namesOfStudent(cv, sid).filter((x) => (x.held && x.decision !== 'not-name') || (!x.held && !x.decision));
const iga = (word: string): string => {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 === 0 ? '가' : '이';
};
/** 옛 서버·모의 응답의 막연한 C06 문구도 어느 말인지와 누를 단추가 드러나게 보완 */
function formatProblemText(text: string): string {
  const m = /^(?:「([^」]+)」\s*)?사람 이름인지 확인이 필요합니다\.?$/.exec(text.trim());
  if (!m) return text;
  const word = m[1]?.trim();
  return word
    ? `「${word}」${iga(word)} 사람 이름인지 확인해 주세요. 이름이 아니면 「그대로 두기」를 누르세요.`
    : '사람 이름인지 확인해 주세요. 이름이 아니면 「그대로 두기」를 누르세요.';
}

const matches = (s: Row): boolean => {
  if (filter === 'checked' && !(s.draft === 'ok' && s.checked)) return false;
  if (filter === 'unchecked' && !(s.draft === 'ok' && !s.checked)) return false;
  if (filter === 'issue' && !s.issue) return false;
  if (filter === 'pending' && s.draft !== 'none') return false;
  const q = search.trim().toLowerCase();
  return !q || s.no.toLowerCase().includes(q) || s.name.toLowerCase().includes(q);
};

/** 고친 글을 바로 저장. 실패하면 false(화면 위에 한 줄) */
export async function flushDraft(): Promise<boolean> {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  const p = pending;
  if (!p) return true;
  pending = null;
  try {
    take(await hrCall().putDraft(p.classId, p.sid, p.text));
    return true;
  } catch (e) {
    hr.error = messageOf(e);
    return false;
  }
}

/** 초안 만들기를 마친 뒤 알림. 근거가 없어 쓰지 않은 학생은 실패나 아직 안 쓴 학생과 따로 셈(「남은 초안 모두 만들기」도 근거 부족은 다시 쓰지 않음) */
export function doneNotice(students: readonly { draft: string }[]): string {
  const n = (xs: readonly string[]) => students.filter(s => xs.includes(s.draft)).length;
  const parts = [`완료 ${n(['ok'])}명`, `검사·연결 실패 ${n(['error', 'rejected', 'fix-source'])}명`, `근거 부족 ${n(['insufficient'])}명`, `아직 없음 ${n(['none'])}명`];
  return `초안 만들기를 마쳤습니다. ${parts.join(' · ')}`;
}

/** 쓰는 중인 학생이 있으면 요약을 다시 받음. 화면을 떠나면 멈춤 */
function poll(): void {
  if (pollTimer) return;
  const busy = (hr.cv?.summary.busy ?? 0) > 0;
  if (!busy) return;
  pollTimer = setTimeout(async () => {
    pollTimer = null;
    const root = view.current();
    const id = hr.classId;
    if (!root || !id) return;
    try {
      // 요약 줄이 바뀐 학생은 모두 자세히를 버림(take가 함) → 한 명 보기도 새 글을 읽음
      take(await hrCall().getSummary(id));
      const c = hr.cv?.summary.counts7;
      if (c && c.writing === 0) hr.notice = doneNotice(hr.cv!.summary.students);
    } catch {
      /* 다음에 다시 받음 */
    }
    // 글을 치는 중이면 다시 그리지 않고 다음에
    const typing = root.contains(document.activeElement) && /^(TEXTAREA|INPUT)$/.test(document.activeElement?.tagName ?? '');
    if (!typing) view.redraw();
    else poll();
  }, POLL_MS);
}

/** 남은 학생(아직 글이 없는) 초안을 한꺼번에 만들기. fresh면 실패한 학생은 빼고(들어올 때) */
async function startPending(fresh: boolean): Promise<void> {
  const cv = hr.cv;
  if (!cv) return;
  const hadEdited = (cv.summary.counts7?.editedPending ?? 0) > 0;
  const res = await act('초안을 한꺼번에 만들기 시작하는 중입니다…', () => hrCall().postDrafts(cv.id, undefined, fresh), view.redraw, ['nothing']);
  if (res?.started) {
    hr.notice = hadEdited
      ? '바뀐 재료로 다시 씁니다. 고친 글은 이전 글로 남습니다.'
      : `${res.started}명의 초안을 만들기 시작했습니다. 한 번에 3명씩 씁니다.`;
    view.redraw();
  }
}

function card(st: Row, limit: number, pendingNames: readonly NameCheckItem[]): Safe {
  const who = html`<strong>${st.no} ${st.name}</strong><span style="flex:1"></span>`;
  const nameChip = pendingNames.length ? html`<span class="chip warn">이름인지 확인</span>` : '';
  const heldFirst = pendingNames.find((x) => x.held);
  const nameNote = pendingNames.length
    ? html`<p class="rk-note">${
        heldFirst
          ? `이름인지 확인: 「${heldFirst.text}」을 「${heldFirst.replacement}」로 미리 가렸습니다${pendingNames.length > 1 ? ` 외 ${pendingNames.length - 1}건` : ''}. 보통 낱말이면 열어 「보통 낱말」을 누르세요.`
          : `이름인지 확인: 「${pendingNames[0]!.text}」${pendingNames.length > 1 ? ` 외 ${pendingNames.length - 1}건` : ''} — 열어 확인해 주세요.`
      }</p>`
    : '';
  if (st.draft === 'ok') {
    const can = st.canCheck || st.checked;
    return html`<article class="card hr-draft" data-card="${st.id}">
        <div class="title-row">${who}${nameChip}${rowWeak(st) ? html`<span class="chip warn">${WEAK}</span>` : ''}<label class="${can ? '' : 'dim'}"><input type="checkbox" class="check" data-check="${st.id}" ${st.checked ? 'checked' : ''} ${can ? '' : 'disabled'}> 읽고 확인함</label></div>
        <p>${st.text}</p>
        ${nameNote}
        ${st.problem ? html`<p class="err">${st.problem}</p>` : ''}
        <footer><span class="num${st.chars > limit ? ' over-txt' : ''}">${st.chars} / ${limit}자</span><button type="button" class="btn sm" data-open="${st.id}">글 고치기</button></footer>
      </article>`;
  }
  if (st.draft === 'writing') return html`<article class="card soft hr-draft" data-card="${st.id}"><div class="title-row">${who}${nameChip}<span class="dim">쓰는 중…</span></div><p class="dim">초안을 쓰는 중입니다.</p>${nameNote}</article>`;
  if (st.draft === 'none') {
    return html`<article class="card soft hr-draft" data-card="${st.id}"><div class="title-row">${who}${nameChip}<span class="chip">아직 없음</span></div><p class="dim">아직 초안이 없습니다.</p>${nameNote}
      <footer><span></span><button type="button" class="btn sm" data-make="${st.id}">이 학생 초안 만들기</button></footer>${errAt(`make:${st.id}`)}</article>`;
  }
  if (st.draft === 'insufficient') {
    return html`<article class="card soft hr-draft" data-card="${st.id}"><div class="title-row">${who}${nameChip}<span class="chip warn">${WEAK}</span></div>
      <p>쓸 만한 답이 거의 없어 초안을 쓰지 않았습니다. 기억나는 장면을 한 줄 적으면 그것으로 만듭니다.</p>${nameNote}
      <footer><span></span><button type="button" class="btn sm" data-open="${st.id}">장면 적기</button></footer></article>`;
  }
  return html`<article class="card soft hr-draft" data-card="${st.id}"><div class="title-row">${who}${nameChip}<span class="chip warn">${FAIL[st.draft] ?? '확인 필요'}</span></div>
    <p>초안을 보이지 않습니다. 무엇이 걸렸는지 보고 다시 만들 수 있습니다.</p>${nameNote}
    <footer><span></span><button type="button" class="btn sm" data-open="${st.id}">자세히 보기</button></footer></article>`;
}

function listView(cv: ClassView, shown: Row[]): Safe {
  const c7 = cv.summary.counts7;
  const pct = c7.total ? Math.round((c7.ok / c7.total) * 100) : 0;
  const notes = [c7.writing ? '한 번에 3명씩 쓰는 중' : '', c7.insufficient ? `근거 부족 ${c7.insufficient}명` : ''].filter(Boolean).join(' · ');
  return html`<div class="card prog" style="margin-bottom:12px"><span class="fig">${c7.ok} <span>/ ${c7.total}명 완성</span></span><span class="bar" style="flex:1;width:auto"><i style="width:${pct}%"></i></span><span class="dim">${notes}</span></div>
    ${shown.length ? html`<div class="hr-drafts">${shown.map((s) => card(s, c7.charLimit || 300, pendingNamesOf(cv, s.id)))}</div>` : html`<p class="dim">해당 학생 없음</p>`}`;
}

/** 종합의견 초안 상세 화면의 「이름인지 확인」·「보통 낱말」 구역 + C11 같은 뿌리말 묶음 확인 */
function nameCheckSection(cv: ClassView, sid: string): Safe {
  const items = namesOfStudent(cv, sid);
  if (!items.length) return html``;
  const gp = groupPrompt && groupPrompt.classId === cv.id && groupPrompt.target.studentId === sid ? groupPrompt : null;
  const groupBox = gp
    ? html`<div class="card soft" data-name-group-box style="margin-top:10px" role="region" aria-label="같은 뿌리말 묶음 확인">
        <strong>「${nameStem(gp.target.text)}」과 같은 뿌리말이 들어간 미리 가린 말 ${gp.related.length}건이 더 있습니다.</strong>
        <p class="rk-note">사람을 부르는 꼴(~이가·~아·~야·~에게·~한테·~랑·~이랑·~님·~쌤 등)과 명단 성+이름은 뺐습니다. 기본은 모두 해제되어 있으니, 눈으로 확인한 뒤 함께 그대로 둘 항목만 직접 체크하세요.</p>
        <div style="margin:8px 0">${gp.related.map((r, ri) => {
          const k = nameItemKey(r);
          return html`<label style="display:block;margin:6px 0"><input type="checkbox" data-group-pick="${ri}" ${gp.checked.has(k) ? 'checked' : ''}> <strong>${r.label}</strong> — 「${r.text}」 (→ 「${r.replacement}」) <span class="dim">${r.before}</span></label>`;
        })}</div>
        <div class="btns">
          <button type="button" class="btn sm primary" data-name-group="apply">선택한 항목 함께 그대로 두기</button>
          <button type="button" class="btn sm" data-name-group="only">이 항목만 그대로 두기</button>
          <button type="button" class="btn sm" data-name-group="cancel">취소</button>
        </div>
      </div>`
    : '';
  return html`<section class="card soft" data-draft-names style="margin-bottom:10px">
    <div class="title-row"><strong>이름인지 확인</strong><span class="chip">${items.length}건</span></div>
    <p class="rk-note">우리 반 학생 이름과 같아 미리 가린 낱말이 보통 낱말이면(예: 노을 사진) 「보통 낱말(그대로 두기)」을 누르세요. 같은 뿌리말이 반 안에 더 있으면 목록을 먼저 보여 드립니다.</p>
    ${items.map((x, i) => html`<div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--line, #e2e8f0)">
      <div class="title-row"><span><strong>${x.label}</strong></span>${
        x.decision === 'not-name'
          ? html`<span class="chip">보통 낱말로 그대로 둠</span>`
          : x.held || x.decision === 'mask'
            ? html`<span class="chip acc">「${x.replacement}」로 가림</span>`
            : html`<span class="chip warn">「${x.text}」</span>`
      }</div>
      ${x.held ? html`<p class="rk-note">우리 반 학생 이름과 같은 말이라 미리 가렸습니다(「${x.text}」). 이름이 아니면 「보통 낱말(그대로 두기)」을 누르세요.</p>` : ''}
      <p style="margin:4px 0">${x.decision === 'not-name' ? x.before : x.held || x.decision === 'mask' ? x.after : x.before}</p>
      <div class="btns">
        <button type="button" class="btn sm ${x.decision === 'mask' || (x.held && !x.decision) ? 'primary' : ''}" data-draft-name="${i}:mask">가리기 (→ ${x.replacement})</button>
        <button type="button" class="btn sm ${x.decision === 'not-name' ? 'primary' : ''}" data-draft-name="${i}:not-name">보통 낱말 (그대로 두기)</button>
      </div>
    </div>`)}
    ${groupBox}
  </section>`;
}

/** 근거가 얇을 때 선생님께 묻는 칸 하나(선택). 학생 말을 옮기지 않음 */
function weakAsk(s: StudentView, button: string, act: string): Safe {
  // 칸은 비워 두고 저장할 때 원래 메모 뒤에 붙임(적어 둔 메모를 지우지 않게)
  const memo = memoDraft?.sid === s.id ? memoDraft.text : '';
  return html`<label class="label" for="hrAddMemo" style="display:block;margin-top:12px">${WEAK_ASK} <span class="opt-tag">선택</span></label>
    <input type="text" class="input" id="hrAddMemo" value="${memo}" placeholder="예: 아침마다 교실 창문을 열었음.">
    ${s.memo.text.trim() ? html`<p class="rk-note">이미 적어 둔 메모(새로 적은 줄은 이 뒤에 붙음): ${s.memo.text}</p>` : ''}
    ${s.memo.messages.filter((m) => m.level === 'block').map((m) => html`<p class="err">${m.text}</p>`)}
    <div class="btns" style="margin-top:8px"><button type="button" class="btn sm" data-act="go-items">「항목·메모」에서 답 고르기</button><button type="button" class="btn sm primary" data-act="${act}">${button}</button></div>${errAt('memo')}`;
}

function stateCard(s: StudentView): Safe {
  const d = s.draft;
  if (d.status === 'writing') return html`<section class="card soft"><h3 class="h3">초안을 쓰는 중입니다</h3><p class="lead">${d.message || '한 학생에 1~4분쯤 걸릴 수 있습니다. 다 써지면 저절로 바뀝니다.'}</p></section>`;
  if (d.status === 'insufficient') {
    return html`<section class="card"><div class="title-row"><h3 class="h3">근거가 모자라 초안을 쓰지 않았습니다</h3><span class="chip warn">${WEAK}</span></div>
      ${d.message ? html`<p class="lead">${d.message}</p>` : ''}
      ${weakAsk(s, '적은 장면으로 초안 만들기', 'memo-make')}</section>`;
  }
  if (d.status === 'fix-source') {
    return html`<section class="card"><div class="title-row"><h3 class="h3">고른 칸에 쓸 수 없는 말이 남아 있습니다</h3><span class="chip warn">원문 수정 필요</span></div>
      ${d.message ? html`<p class="lead">${d.message}</p>` : ''}
      <ul class="rk-how">${d.fixItems.map((f) => html`<li><strong>${f.label}</strong>: ${f.reason}</li>`)}</ul>
      <div class="btns"><button type="button" class="btn sm primary" data-act="go-items">「항목·메모」에서 고치기</button></div></section>`;
  }
  const head = d.status === 'rejected' ? '검사를 통과하지 못해 초안을 보이지 않습니다' : d.status === 'error' ? '초안을 완성하지 못했습니다' : '아직 초안이 없습니다';
  const chip = d.status === 'rejected' ? '검사 미통과' : d.status === 'error' ? '작성 오류' : '아직 없음';
  return html`<section class="card"><div class="title-row"><h3 class="h3">${head}</h3><span class="chip${d.status === 'none' ? '' : ' warn'}">${chip}</span></div>
    ${d.message ? html`<p class="lead">${d.message}</p>` : ''}
    <div class="btns"><button type="button" class="btn sm primary" data-act="retry">${d.status === 'none' ? '이 학생 초안 만들기' : '다시 만들기'}</button><button type="button" class="btn sm" data-act="go-items">「항목·메모」에서 다시 보기</button></div>${errAt('detail')}</section>`;
}

function okCard(s: StudentView): Safe {
  const d = s.draft;
  const seen = new Set<string>();
  const problems = d.problems
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => {
      const k = `${p.level}|${p.text.trim()}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  const weak = draftWeak(s)
    ? html`<section class="card soft hr-weak"><div class="title-row"><strong>응답에 구체적인 장면이 적어 근거가 약한 초안입니다.</strong><span class="chip warn">${WEAK}</span></div>
        ${weakAsk(s, '적은 장면으로 다시 만들기', 'memo-make')}</section>`
    : '';
  return html`${weak}${d.overlaps.map(
      (o, i) => html`<div class="card soft" style="margin-bottom:10px"><div class="title-row"><span><strong>같은 반에서 판단 문구가 겹칩니다.</strong> ${o.otherNo} ${o.otherName} 학생의 글과 「${o.phrase}」 문구가 같습니다.</span><span style="flex:1"></span>${
        o.canReplace ? html`<button type="button" class="btn sm primary" data-overlap="${i}">다른 표현으로 바꾸기</button>` : html`<span class="chip warn">직접 표현을 고쳐 주세요</span>`
      }</div></div>`,
    )}
    <div class="hr-split">
      <section class="work-detail-card">
        <div class="title-row"><h3 class="h3">선생님 확인 및 직접 고치기</h3><span style="flex:1"></span>
          <span class="chip ${d.overLimit ? 'warn' : 'acc'} num" id="hrChars">${d.chars} / ${d.charLimit}자</span>
          <span class="chip num">이 학생 합계 ${d.totalBytes} / ${d.limitBytes}바이트</span></div>
        <p class="rk-note">글을 고치면 「읽고 확인함」 표시가 풀리니 다시 확인해 주세요.</p>
        <textarea class="big" id="hrDraftText" rows="6" aria-label="초안">${d.text}</textarea>
        ${d.overLimit ? html`<p class="err">글자 수(${d.charLimit}자) 또는 이 학생 합계(${d.limitBytes}바이트)를 넘어 「읽고 확인함」과 내보내기에서 빠집니다. 글자를 줄여 주세요.</p>` : d.exportProblem ? html`<p class="err">${d.exportProblem}</p>` : ''}
        ${problems.map(({ p, i }) => {
          const item = p as ProblemItem;
          return html`<div class="title-row"><span class="${item.level === 'block' && !item.dismissed ? 'err' : 'dim'}">${item.dismissed ? '[해제됨] ' : ''}${formatProblemText(item.text)}</span>${
            item.key
              ? html`<span style="flex:1"></span><button type="button" class="btn sm" data-dismiss="${i}">${item.dismissed ? '다시 켜기' : '잘못 걸림'}</button>`
              : item.nameItemId && item.nameText
                ? html`<span style="flex:1"></span><button type="button" class="btn sm" data-c06-keep="${item.nameItemId}" data-c06-text="${item.nameText}">그대로 두기</button>`
                : ''
          }</div>`;
        })}
        ${d.previousText ? html`<div class="card soft"><strong>다시 만들기 전 글</strong><p>${d.previousText}</p></div>` : ''}
        <div class="btns" style="margin-top:12px">
          <button type="button" class="btn sm" data-act="restore" ${d.canRestore ? '' : 'disabled'}>처음 초안으로 되돌리기</button>
          <button type="button" class="btn sm" data-act="go-items">근거 다시 고르기</button>
          <span style="flex:1"></span>
          <label class="${d.canCheck || d.checked ? '' : 'dim'}"><input type="checkbox" class="check" id="hrReadCheck" ${d.checked ? 'checked' : ''} ${d.canCheck || d.checked ? '' : 'disabled'}> ${d.canCheck || d.checked ? '읽고 확인함 (엑셀용 파일에 넣음)' : '검사를 통과한 뒤 확인할 수 있습니다'}</label>
        </div>
      </section>
      <aside class="card">
        <h3 class="rk-title">문장마다 이어진 역량과 근거 <span class="chip">${d.edited ? '고치기 전 초안 기준' : `${d.sentences.length}문장`}</span></h3>
        ${d.edited ? html`<p class="rk-note">선생님이 직접 고친 글은 문장별 근거 연결이 풀립니다. 아래는 처음 초안 기준입니다.</p>` : ''}
        ${d.sentences.map(
          (x, i) => html`<div style="margin-top:10px"><div class="rk-chips" style="margin:0 0 4px"><span class="chip">문장 ${i + 1}</span><span class="chip acc">${x.competency}</span><span class="chip">${x.strength === 'repeated' ? '오래·반복 근거' : '한 번 있었던 장면'}</span></div>
            <div>${x.text}</div>${x.evidence.map((e) => html`<div class="dim"><strong>${e.label}:</strong> ${e.quote}</div>`)}</div>`,
        )}
        ${d.unused.length ? html`<h3 class="rk-title" style="margin-top:12px">글에 들지 않은 근거</h3>${d.unused.map((u) => html`<div class="dim">• <strong>${u.label}</strong>: ${u.reason}</div>`)}` : ''}
      </aside>
    </div>`;
}

function exportPanel(cvTotal: number): Safe {
  if (!exportOpen) return html``;
  const ev = exportView;
  const body = exportError
    ? html`<p class="err" role="alert">${exportError}</p>`
    : !ev
      ? html`<p class="lead" role="status">내보내기 목록을 불러오는 중입니다…</p>`
      : !ev.rows.length
        ? html`<p class="lead">내보낼 학생이 없습니다.</p>`
        : html`<p class="lead">반 전체 ${ev.total}명 줄을 모두 만들며, 읽고 확인한 ${ev.ready}명만 글이 들어가고 나머지 ${ev.total - ev.ready}명은 빈칸으로 남습니다.</p>
          <table class="hr-table"><thead><tr><th>학번</th><th>이름</th><th>행동특성 및 종합의견</th><th>상태</th></tr></thead><tbody>${ev.rows.map(
            (r) => html`<tr><td class="num">${r.no}</td><td>${r.name}</td><td>${r.text || html`<span class="dim">(빈칸으로 남김)</span>`}</td><td>${r.status}</td></tr>`,
          )}</tbody></table>`;
  return html`<section class="card" id="hrExport" style="margin-bottom:12px"><div class="title-row"><h3 class="h3">엑셀용 파일(CSV) 미리 보기</h3><span style="flex:1"></span>
      <button type="button" class="btn sm" data-act="export-close">닫기</button>
      <button type="button" class="btn sm primary" data-act="download" ${ev && ev.rows.length && cvTotal ? '' : 'disabled'}>내려받기</button></div>${body}</section>`;
}

function render(root: HTMLElement): void {
  view.bind(root);
  root.classList.add('body');
  const title = html`<h2 class="h2">초안 확인·내보내기</h2>`;
  setStepNext({});
  const wait = notReady(view.redraw);
  if (wait) {
    root.innerHTML = html`${title}${wait}`.s;
    return;
  }
  const cv = hr.cv!;
  const sum = cv.summary;
  const list = sum.students;
  const gap = aiGap();
  const gapCard = gap ? renderAiGap(gap, '초안 만들기', '글을 쓸 AI가 아직 없습니다. 설정에서 AI를 고른 뒤 초안을 만들 수 있습니다.') : '';
  if (!list.length) {
    root.innerHTML = html`${title}${banner()}${gapCard}<div class="card"><h3 class="h3">초안을 확인할 학생이 없습니다</h3><p class="lead">1단계 「응답 올리기」에서 설문 응답을 올리면 학생 초안이 여기에 나타납니다.</p></div>`.s;
    if (gap) bindAiGap(root, () => openSettings('ai'), () => view.redraw());
    return;
  }
  // 들어오면 아직 초안이 없는 학생을 한꺼번에 만듦(이미 쓴 글·고친 글은 서버가 덮지 않음)
  if (!hr.draftsAuto) {
    hr.draftsAuto = true;
    hr.notice = '';
    if ((sum.counts7?.pending ?? 0) > 0 && !hr.busy) void startPending(true);
  }
  const c7 = sum.counts7;
  if (!hr.draftsStudent || !list.some((s) => s.id === hr.draftsStudent)) hr.draftsStudent = list[0]!.id;
  const activeId = hr.draftsStudent;
  const shown = list.filter(matches);
  // 요약(진실)과 자세히가 어긋나면 자세히를 새로 받음
  if (detailOpen) dropIfStale(activeId);
  const s = detailOpen ? hr.students.get(activeId) : undefined;
  if (detailOpen && !s) void loadStudent(activeId, view.redraw);
  const idx = list.findIndex((x) => x.id === activeId);
  const pct = c7.total ? Math.round((c7.checked / c7.total) * 100) : 0;
  const seg = (id: Filter, label: string, n: number): Safe =>
    html`<button type="button" class="${filter === id ? 'on' : ''}" data-filter="${id}" aria-pressed="${filter === id ? 'true' : 'false'}">${label} ${n}</button>`;
  // 점 색은 세특 작업 표와 같은 뜻: 초록 통과(초안 있음), 주황 확인할 곳, 회색 초안 없음
  const dotOf = (x: Row): string => (x.issue || FAIL[x.draft] || x.draft === 'insufficient' || rowWeak(x) || (x.draft === 'ok' && !!x.problem) ? 'warn' : x.draft === 'ok' ? 'ok' : 'none');

  let main: Safe;
  if (!detailOpen) main = listView(cv, shown);
  else {
    const d = s?.draft;
    const head = s
      ? html`<div class="title-row" style="margin-bottom:10px"><h3 class="h3">${s.no} ${s.name}</h3>${
          d?.status === 'ok' ? html`<span class="chip ${d.checked ? 'acc' : 'warn'}">${d.checked ? '읽고 확인함' : '읽고 확인 전'}</span>` : ''
        }${pendingNamesOf(cv, s.id).length ? html`<span class="chip warn">이름인지 확인</span>` : ''}${draftWeak(s) ? html`<span class="chip warn">${WEAK}</span>` : ''}<span style="flex:1"></span><button type="button" class="btn sm" data-act="prev" ${idx <= 0 ? 'disabled' : ''}>← 이전</button><button type="button" class="btn sm" data-act="next" ${idx < 0 || idx >= list.length - 1 ? 'disabled' : ''}>다음 →</button></div>`
      : '';
    main = html`<div class="work-layout">
        <aside class="work-roster-panel"><span class="roster-legend" aria-hidden="true"><span><i class="dot ok"></i>통과</span><span><i class="dot warn"></i>확인할 곳</span><span><i class="dot none"></i>초안 없음</span></span><div class="roster" role="group" aria-label="학생">${shown.map(
          (x) => html`<button type="button" class="tile${x.id === activeId ? ' sel' : ''}" data-stu="${x.id}"><i class="dot ${dotOf(x)}" aria-hidden="true"></i><span class="stu-nm">${x.no} ${x.name}</span>${x.draft === 'ok' && x.checked ? html`<span class="chip acc stu-st">확인</span>` : ''}</button>`,
        )}</div></aside>
        <div class="detail-col">${s ? html`${head}${nameCheckSection(cv, s.id)}${d!.status === 'ok' ? okCard(s) : stateCard(s)}` : html`<div class="card"><p class="lead" role="status">학생 초안을 불러오는 중입니다…</p></div>`}</div>
      </div>`;
  }

  const sync = Object.assign({ stale: 0, edited: 0, legacy: 0, legacyEdited: 0 }, sum.styleSync);
  const redo = sync.stale + sync.legacy;
  const syncLines = [
    sync.stale || sync.edited ? html`<span>순서·표현을 바꾸기 전에 쓴 초안 <strong>${sync.stale}명</strong>${sync.edited > 0 ? html` (직접 고친 글 ${sync.edited}명 제외)` : ''}이 있습니다.</span>` : '',
    sync.legacy || sync.legacyEdited ? html`<span>예전 기준으로 쓴 초안 <strong>${sync.legacy}명</strong>${sync.legacyEdited > 0 ? html` (직접 고친 글 ${sync.legacyEdited}명 제외)` : ''}이 있습니다. 누르기 전에는 그대로 둡니다.</span>` : '',
  ];
  const styleBanner = sync.stale || sync.edited || sync.legacy || sync.legacyEdited
    ? html`<div class="card soft hr-style-sync" style="margin-bottom:10px" role="status">
        <div class="title-row" style="flex-wrap:wrap;gap:8px">
          ${syncLines}
          <span style="flex:1"></span>
          <button type="button" class="btn sm primary" data-act="rerun-style" ${!redo || c7.writing > 0 || hr.busy ? 'disabled' : ''}>바뀐 기준으로 다시 만들기</button>
        </div>
      </div>`
    : '';
  root.innerHTML = html`${title}${banner()}${gapCard}${styleBanner}
    <div class="title-row" style="flex-wrap:wrap;gap:10px;margin-bottom:12px">
      ${detailOpen ? html`<button type="button" class="btn sm" data-act="back">← 반 전체 초안</button>` : ''}
      <span class="prog"><span class="lab">읽고 확인</span><span class="fig">${c7.checked}<span>/${c7.total}</span></span><span class="bar"><i style="width:${pct}%"></i></span></span>
      <span class="chip">현재 검사 통과 ${c7.ok}명</span><div class="seg" role="group" aria-label="걸러 보기">${seg('all', '전체', c7.total)}${seg('issue', '겹침·근거 부족·미통과', c7.issue)}${seg('unchecked', '읽고 확인 전', c7.unchecked)}${seg('checked', '읽고 확인함', c7.checked)}${seg('pending', '아직 없음', c7.pending)}</div>
      <span style="flex:1"></span>
      <input type="search" class="input" id="hrDraftsSearch" style="max-width:180px" value="${search}" placeholder="학번·이름 찾기" aria-label="학번·이름 찾기">
      <button type="button" class="btn sm" data-act="batch" ${c7.writing > 0 || hr.busy || !cv.summary.students.some(s => ['none', 'error'].includes(s.draft) || s.hadEdited) ? 'disabled' : ''}>남은 초안 모두 만들기</button>
      <button type="button" class="btn primary" data-act="export">엑셀용 파일(CSV) 내보내기 (${c7.checked}명 / 전체 ${c7.total}명)</button>
    </div>
    ${exportPanel(c7.total)}${main}`.s;
  if (gap) bindAiGap(root, () => openSettings('ai'), () => view.redraw());
  poll();

  const id = cv.id;
  /**
   * 한 학생 초안 만들기. 실패는 누른 단추 옆(place)에 보임.
   * 서버가 「이미 초안이 있거나 쓰는 중」이라 거절하면 화면이 옛 값을 들고 있던 것이므로 그 학생을 새로 받아 그림
   */
  const makeOne = (sid: string, place: string, label: string) =>
    act(label, () => hrCall().postDrafts(id, [sid]).catch(async (e: unknown) => {
      if (e instanceof HrError && e.code === 'nothing') return hrCall().getStudent(id, sid);
      throw e;
    }), view.redraw, [], place);
  const openStudent = async (sid: string): Promise<void> => {
    if (!(await flushDraft())) return view.redraw();
    hr.draftsStudent = sid;
    detailOpen = true;
    memoDraft = null;
    groupPrompt = null;
    forgetFailed();
    // 열 때마다 그 학생을 새로 받음(앞 단계에서 받아 둔 옛 값을 쓰지 않게)
    hr.students.delete(sid);
    hr.errorAt = null;
    view.redraw();
    window.scrollTo?.(0, 0);
  };
  on(root, 'click', '[data-filter]', (b) => {
    filter = b.dataset.filter as Filter;
    view.redraw();
  });
  const se = root.querySelector<HTMLInputElement>('#hrDraftsSearch')!;
  se.addEventListener('input', () => {
    search = se.value;
    const pos = se.selectionStart ?? search.length;
    view.redraw();
    const again = document.querySelector<HTMLInputElement>('#hrDraftsSearch');
    again?.focus();
    again?.setSelectionRange(pos, pos);
  });
  on(root, 'click', '[data-act=batch]', () => {
    if (!hr.busy) void startPending(false);
  });
  on(root, 'click', '[data-act=rerun-style]', async () => {
    if (hr.busy) return;
    // 고치던 글이 저장된 뒤에 고른 학생을 정해야 직접 고친 글을 덮지 않음
    if (!(await flushDraft())) return view.redraw();
    const res = await act('바뀐 순서·표현으로 다시 만들기 시작하는 중입니다…', () => hrCall().postDrafts(id, undefined, false, true), view.redraw, ['nothing']);
    if (res?.started) {
      hr.notice = `${res.started}명의 초안을 바뀐 기준으로 다시 만들기 시작했습니다. 이전 글은 되돌리기로 볼 수 있습니다.`;
      view.redraw();
    }
  });
  on(root, 'click', '[data-act=export]', async () => {
    await flushDraft();
    exportOpen = true;
    exportView = null;
    exportError = '';
    view.redraw();
    try {
      exportView = await hrCall().getExportPreview(id);
    } catch (e) {
      exportError = messageOf(e);
    }
    view.redraw();
  });
  on(root, 'click', '[data-act=export-close]', () => {
    exportOpen = false;
    view.redraw();
  });
  on(root, 'click', '[data-act=download]', async (b) => {
    (b as HTMLButtonElement).disabled = true;
    try {
      const res = await fetch(hrCall().exportCsvUrl(id));
      if (!res.ok) {
        const t = await res.text().catch(() => '');
        let msg = '파일을 내려받지 못했습니다.';
        try {
          msg = (JSON.parse(t) as { error?: { message?: string } }).error?.message || msg;
        } catch {
          /* 그대로 */
        }
        throw new HrError(msg, res.status, '');
      }
      download(exportView?.fileName || '행동특성_엑셀용(CSV).csv', await res.blob());
      exportOpen = false;
      hr.notice = '엑셀용 파일(CSV)을 내려받았습니다.';
    } catch (e) {
      exportError = messageOf(e);
    }
    view.redraw();
  });
  on(root, 'click', '[data-open]', (b) => void openStudent(b.dataset.open!));
  on(root, 'click', '[data-stu]', (b) => void openStudent(b.dataset.stu!));
  on(root, 'click', '[data-make]', (b) => {
    if (!hr.busy) void makeOne(b.dataset.make!, `make:${b.dataset.make!}`, '초안을 만들기 시작하는 중입니다…');
  });
  on(root, 'change', '[data-check]', (b) => {
    const st = list.find((x) => x.id === b.dataset.check);
    if (!st) return;
    const box = b as HTMLInputElement;
    void act('확인 상태를 저장하는 중입니다…', () => hrCall().checkDraft(id, st.id, box.checked ? st.text : null), view.redraw);
  });
  on(root, 'click', '[data-act=back]', async () => {
    await flushDraft();
    detailOpen = false;
    memoDraft = null;
    groupPrompt = null;
    view.redraw();
  });
  if (!detailOpen || !s) return;

  const applyNameDecisions = async (items: readonly { studentId: string; itemId: string; text: string }[], action: 'mask' | 'not-name'): Promise<void> => {
    if (!items.length || hr.busy) return;
    if (!(await flushDraft())) return view.redraw();
    const res = await act('이름 확인을 저장하는 중입니다…', async () => {
      if (items.length > 1 && hrCall() === hrApi) {
        const r = await fetch(`${HR_PREFIX}/classes/${encodeURIComponent(id)}/names/batch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, items: items.map(({ studentId, itemId, text }) => ({ studentId, itemId, text })) }),
        });
        const data = (await r.json().catch(() => null)) as ClassView & { error?: { message?: string; code?: string } } | null;
        if (!r.ok || !data) throw new HrError(data?.error?.message || `서버 요청에 실패했습니다. (상태 ${r.status})`, r.status, data?.error?.code || '');
        return data;
      }
      for (const it of items) await hrCall().decideName(id, it.studentId, { itemId: it.itemId, text: it.text, action });
      return hrCall().getClass(id);
    }, view.redraw);
    if (!res) return;
    groupPrompt = null;
    hr.notice = action === 'not-name'
      ? items.length > 1
        ? `선택한 ${items.length}건을 보통 낱말로 그대로 두었습니다.`
        : `「${items[0]!.text}」을 보통 낱말로 그대로 두었습니다.`
      : `「${items[0]!.text}」을 가리기로 저장했습니다.`;
    void loadStudent(s.id, view.redraw);
    view.redraw();
  };

  on(root, 'click', '[data-draft-name]', (b) => {
    const [idxStr, action] = b.dataset.draftName!.split(':') as [string, 'mask' | 'not-name'];
    const items = namesOfStudent(cv, s.id);
    const target = items[Number(idxStr)];
    if (!target) return;
    if (action === 'not-name' && target.held && !target.decision) {
      const roster = cv.summary.students.map((st) => ({ name: st.name }));
      const related = findSameStemHeld(target, cv.names ?? [], roster);
      if (related.length > 0) {
        groupPrompt = { classId: cv.id, target, related, checked: new Set() };
        return view.redraw();
      }
    }
    groupPrompt = null;
    void applyNameDecisions([target], action);
  });
  on(root, 'change', '[data-group-pick]', (b) => {
    if (!groupPrompt) return;
    const item = groupPrompt.related[Number(b.dataset.groupPick)];
    if (!item) return;
    const k = nameItemKey(item);
    if ((b as HTMLInputElement).checked) groupPrompt.checked.add(k);
    else groupPrompt.checked.delete(k);
  });
  on(root, 'click', '[data-name-group]', (b) => {
    const mode = b.dataset.nameGroup;
    const gp = groupPrompt;
    if (!gp) return;
    if (mode === 'cancel') {
      groupPrompt = null;
      return view.redraw();
    }
    if (mode === 'only') return void applyNameDecisions([gp.target], 'not-name');
    if (mode === 'apply') {
      const picked = gp.related.filter((r) => gp.checked.has(nameItemKey(r)));
      return void applyNameDecisions([gp.target, ...picked], 'not-name');
    }
  });
  on(root, 'click', '[data-c06-keep]', (b) => {
    const itemId = b.dataset.c06Keep;
    const text = b.dataset.c06Text;
    if (!itemId || !text) return;
    void applyNameDecisions([{ studentId: s.id, itemId, text }], 'not-name');
  });

  on(root, 'click', '[data-act=prev]', () => idx > 0 && void openStudent(list[idx - 1]!.id));
  on(root, 'click', '[data-act=next]', () => idx >= 0 && idx < list.length - 1 && void openStudent(list[idx + 1]!.id));
  on(root, 'click', '[data-act=go-items]', async () => {
    await flushDraft();
    hr.itemsStudent = s.id;
    show('hrItems');
  });
  on(root, 'click', '[data-act=retry]', () => {
    if (!hr.busy) void makeOne(s.id, 'detail', s.draft.status === 'none' ? '초안을 만들기 시작하는 중입니다…' : '초안을 다시 만드는 중입니다…');
  });
  const addMemo = root.querySelector<HTMLInputElement>('#hrAddMemo');
  addMemo?.addEventListener('input', () => void (memoDraft = { sid: s.id, text: addMemo.value }));
  on(root, 'click', '[data-act=memo-make]', async () => {
    const text = addMemo?.value.trim() ?? '';
    if (!text) {
      hr.errorAt = { place: 'memo', text: '기억나는 장면을 한 줄 적어 주세요.' };
      return view.redraw();
    }
    // 이미 메모가 있으면 이어 붙임(지우지 않음)
    const old = s.memo.text.trim();
    const memo = !old ? text : old.includes(text) ? old : `${old}\n${text}`;
    const reply = await act('메모를 저장하는 중입니다…', () => hrCall().patchStudent(id, s.id, { memo }), view.redraw, [], 'memo');
    if (!reply) return;
    memoDraft = null;
    if (reply.student.problem) {
      hr.errorAt = { place: 'memo', text: reply.student.problem };
      return view.redraw();
    }
    const r2 = await act('메모로 초안을 쓰기 시작합니다…', () => hrCall().postDrafts(id, [s.id]), view.redraw, [], 'memo');
    if (r2) {
      hr.notice = '초안을 쓰기 시작했습니다. 다 써지면 이 자리에 나타납니다.';
      view.redraw();
    }
  });
  on(root, 'click', '[data-overlap]', async (b) => {
    await flushDraft();
    const o = s.draft.overlaps[Number(b.dataset.overlap)];
    if (!o) return;
    const r = await act('겹치는 문구를 바꾸는 중입니다…', () => hrCall().resolveOverlap(id, s.id, o.sentence), view.redraw);
    if (r) {
      // 짝 학생 알림도 바뀌므로 다른 학생 자세히는 다시 받음
      hr.students = new Map([[r.student.id, r.student]]);
      hr.notice = '겹치는 판단 문구를 바꾸었습니다.';
      view.redraw();
    }
  });
  on(root, 'click', '[data-dismiss]', async (b) => {
    const old = s.draft.problems[Number(b.dataset.dismiss)];
    if (!(await flushDraft())) return view.redraw();
    const latest = hr.students.get(s.id) ?? s;
    const p = (old && latest.draft.problems.find((x) => x.text === old.text && x.key)) || latest.draft.problems[Number(b.dataset.dismiss)];
    if (!p?.key) {
      hr.notice = '고친 글에 맞게 검사 결과가 바뀌었습니다. 다시 확인해 주세요.';
      return view.redraw();
    }
    const key = p.key;
    void act('검사 표시를 바꾸는 중입니다…', () => hrCall().dismissProblem(id, s.id, key, !p.dismissed), view.redraw);
  });
  const ta = root.querySelector<HTMLTextAreaElement>('#hrDraftText');
  ta?.addEventListener('input', () => {
    fitText(ta);
    s.draft.text = ta.value;
    s.draft.checked = false;
    pending = { classId: id, sid: s.id, text: ta.value };
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      void flushDraft().then((ok) => {
        // 저장한 글의 글자 수만 고쳐 보임(치는 중 다시 그리지 않음)
        const now = hr.students.get(s.id)?.draft;
        const chip = view.current()?.querySelector('#hrChars');
        if (ok && now && chip) chip.textContent = `${now.chars} / ${now.charLimit}자`;
        if (!ok) view.redraw();
      });
    }, SAVE_MS);
  });
  on(root, 'click', '[data-act=restore]', () => {
    pending = null;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = null;
    void act('처음 초안으로 되돌리는 중입니다…', () => hrCall().restoreDraft(id, s.id), view.redraw);
  });
  root.querySelector<HTMLInputElement>('#hrReadCheck')?.addEventListener('change', async (e) => {
    const box = e.target as HTMLInputElement;
    const want = box.checked;
    if (!(await flushDraft())) {
      box.checked = !want;
      return view.redraw();
    }
    const latest = hr.students.get(s.id) ?? s;
    void act('확인 상태를 저장하는 중입니다…', () => hrCall().checkDraft(id, s.id, want ? latest.draft.text : null), view.redraw);
  });
}

const view = redrawer('hrDrafts', render);

export const hrDraftsScreen: Screen = { id: 'hrDrafts', render };
/** 앱에 등록(main.ts가 부름) */
export function registerHrDrafts(): void {
  registerScreen(hrDraftsScreen);
}
/** 시험용: 처음 상태로 */
export function resetHrDrafts(): void {
  filter = 'all';
  search = '';
  detailOpen = false;
  exportOpen = false;
  exportView = null;
  exportError = '';
  memoDraft = null;
  groupPrompt = null;
  pending = null;
  if (saveTimer) clearTimeout(saveTimer);
  if (pollTimer) clearTimeout(pollTimer);
  saveTimer = null;
  pollTimer = null;
}
