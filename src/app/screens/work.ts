/** 작업 표 화면 (메인 담당). 규칙은 docs/UI.md */
import type { Work, StudentWork, Tab } from '../../types';
import type { StudentResponse } from '../../survey/types';
import { registerScreen } from '../router';
import { work, tab, update, student, exportJson } from '../store';
import { html, on, raw, aiLoad, download, type Safe } from '../ui';
import {
  usedQuestions, limitBytes, ruleCheck, fidelityOf, compOrder, isLoading, batchOf, onWorkChange,
  runDraft, runReview, runBatch, batchTargets, noRoom, restoreDraft,
} from '../workLogic';
import type { CheckIssue } from '../../rules/check';

const STATUS_DOT: Record<string, string> = {
  초안: 'var(--accent-2)',
  '근거 부족': 'var(--warn)',
  대기: 'var(--line-2)',
  오류: 'var(--warn)',
  '한도 없음': 'var(--warn)',
};
const ISSUE_NAME: Record<CheckIssue['kind'], string> = {
  bytes: '분량 초과',
  ending: '명사형 어미 아님',
  symbol: '특수문자',
  numbering: '문단 번호',
  banned: '금지어',
  custom: '금지어',
};

let root: HTMLElement | null = null;
let shownWork: Work | null = null;
let shownTab: Tab = 'subj';

const fmt = (n: number): string => n.toLocaleString('ko-KR');
const stOf = (w: Work, row: number): StudentWork | undefined => w.students[String(row)];
const students = (w: Work): StudentResponse[] => w.survey?.detected.students ?? [];
/** 보이는 상태: 초안이 없고 남은 한도가 없으면 「한도 없음」 */
function statusOf(w: Work, row: number): string {
  const st = stOf(w, row);
  if (!st?.draft && noRoom(shownTab, w)) return '한도 없음';
  return st?.status ?? '대기';
}

function selected(w: Work): StudentResponse | undefined {
  const list = students(w);
  return list.find((s) => s.row === w.selected) ?? list[0];
}

/** 확인할 곳 수: 1단계 규칙 + 2·3단계 */
function problemCount(w: Work, st: StudentWork): number {
  return ruleCheck(shownTab, w, st.draft).issues.length + (st.review?.length ?? 0);
}

function rowHtml(w: Work, s: StudentResponse, sel: boolean): Safe {
  const st = stOf(w, s.row);
  const busy = isLoading(w, s.row);
  const fid = fidelityOf(w, s).level;
  const limit = limitBytes(shownTab, w);
  const status = statusOf(w, s.row);
  const draft = st?.draft ?? '';
  const order = compOrder(w);
  const comps = [...(st?.comps ?? [])].sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  const compCell = comps.length
    ? comps.map((c, i) => html`${i ? raw('<span class="stat-sep"> · </span>') : ''}<span class="${st!.picked.includes(c.name) ? 'tcomp-top' : ''}">${c.name}</span>`)
    : raw('<span class="dim">—</span>');
  const n = draft ? problemCount(w, st!) : 0;
  const bytes = draft ? ruleCheck(shownTab, w, draft).bytes : 0;
  return html`<tr class="${sel ? 'sel' : ''}" data-row="${s.row}">
    <td><span class="nm">${s.name || raw('&nbsp;')}</span><span class="sid">${s.studentId}</span></td>
    <td>${fid === '부족' ? html`<span class="chip warn">${fid}</span>` : fid}</td>
    <td>${compCell}</td>
    <td class="num">${busy && !draft ? html`<span class="busy-txt">AI가 초안을 쓰고 있어요</span>` : draft ? html`<span class="${bytes > limit ? 'over-txt' : ''}">${fmt(bytes)} / ${fmt(limit)}</span>` : '—'}</td>
    <td>${busy ? html`<span class="busy-txt">${draft ? '검수 중' : '작성 중'}</span>` : !draft ? raw('<span class="dim">—</span>') : n ? html`<span class="chip warn">확인 ${n}</span>` : '통과'}</td>
    <td>${busy ? html`<span class="busy-txt">작성 중</span>` : html`<span class="dot" style="background:${STATUS_DOT[status]}"></span>${status}`}</td>
  </tr>`;
}

function drawRows(w: Work): void {
  const body = root?.querySelector('#rows');
  if (!body) return;
  const sel = selected(w);
  body.innerHTML = students(w)
    .map((s) => rowHtml(w, s, s.row === sel?.row).s)
    .join('');
}

function drawBar(w: Work): void {
  if (!root) return;
  const list = students(w);
  const count = (x: string): number => list.filter((s) => statusOf(w, s.row) === x).length;
  const none = count('한도 없음');
  const thin = count('근거 부족');
  const fail = count('오류');
  root.querySelector('#meta')!.innerHTML = html`<b>${w.survey?.title ?? ''}</b><span>${list.length}명</span>
    <span class="stat-sep">·</span><span class="stat-acc">초안 ${count('초안')}</span>
    ${thin ? html`<span class="stat-sep">·</span><span class="stat-warn">근거 부족 ${thin}</span>` : ''}
    ${fail ? html`<span class="stat-sep">·</span><span class="stat-warn">오류 ${fail}</span>` : ''}
    ${none ? html`<span class="stat-sep">·</span><span class="stat-warn">한도 없음 ${none}</span>` : ''}`.s;
  const b = batchOf(w);
  const btn = root.querySelector('#batchBtn') as HTMLButtonElement;
  btn.disabled = b.running || batchTargets(w, shownTab).length === 0;
  const bar = root.querySelector('#batchLoad') as HTMLElement;
  bar.classList.toggle('hide', !b.running);
  if (b.running) {
    const pct = b.total ? Math.round((b.done / b.total) * 100) : 0;
    bar.innerHTML = html`<span class="ai-dots"><i></i><i></i><i></i></span><span>AI가 초안을 쓰고 있어요</span><span class="ai-cnt">${b.done} / ${b.total}</span><span class="ai-bar"><i style="width:${pct}%"></i></span>`.s;
  }
}

function bytesHtml(w: Work, text: string): Safe {
  const limit = limitBytes(shownTab, w);
  const b = ruleCheck(shownTab, w, text).bytes;
  const pct = limit ? Math.min(100, (b / limit) * 100) : 100;
  return html`<span class="bnum">${fmt(b)}</span> / ${fmt(limit)} 바이트 · ${[...text].length}자<span class="bar"><i style="width:${pct.toFixed(0)}%"></i></span>`;
}

function checksHtml(w: Work, st: StudentWork, busy: boolean): Safe {
  const issues = ruleCheck(shownTab, w, st.draft).issues;
  const groups = new Map<string, string[]>();
  for (const i of issues) {
    const k = ISSUE_NAME[i.kind];
    const list = groups.get(k) ?? [];
    if (i.kind !== 'bytes' && !list.includes(i.text)) list.push(i.text);
    groups.set(k, list);
  }
  const rule = issues.length
    ? [...groups].map(([k, v], i) => html`${i ? ' · ' : ''}${k}${v.length ? html` <s>${v.join(', ')}</s>` : ''}`)
    : '명사형 어미, 특수문자 없음, 금지어 없음';
  const stale = st.review !== null && st.reviewedDraft !== st.draft;
  const stage = (n: 2 | 3, name: string, okText: string): Safe => {
    const mine = (st.review ?? []).filter((r) => r.stage === n);
    const wait = busy || st.review === null || stale;
    return html`<div class="row"><span class="st ${wait ? 'wait' : mine.length ? 'warn' : 'ok'}">${wait ? '' : mine.length ? '!' : '✓'}</span><span class="nm">${name}</span><span class="d">${
      busy ? 'AI가 검수하고 있어요' : wait ? '—' : mine.length ? mine.map((r, i) => html`${i ? raw('<br>') : ''}<s>${r.quote}</s> ${r.message}${r.basis ? html` <span class="dim">${r.basis}</span>` : ''}`) : okText
    }</span></div>`;
  };
  return html`<div class="row"><span class="st ${issues.length ? 'warn' : 'ok'}">${issues.length ? '!' : '✓'}</span><span class="nm">1단계 규칙</span><span class="d">${rule}</span></div>
    ${stage(2, '2단계 기재요령', '통과')}${stage(3, '3단계 근거', '응답에 없는 말 없음')}`;
}

function drawDetail(w: Work): void {
  const el = root?.querySelector('#detail') as HTMLElement | null;
  if (!el) return;
  const s = selected(w);
  if (!s) {
    el.innerHTML = '';
    return;
  }
  const st = stOf(w, s.row);
  const busy = isLoading(w, s.row);
  const status = statusOf(w, s.row);
  const fid = fidelityOf(w, s);
  const flagNos = new Set(fid.flags.map((f) => f.no));
  const order = compOrder(w);
  const comps = [...(st?.comps ?? [])].sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  const batchRunning = batchOf(w).running;
  const stale = !!st && st.review !== null && st.reviewedDraft !== st.draft;

  let h = html`<div class="stu-h"><div><span class="nm">${s.name}</span><span class="id">${s.studentId}</span></div>
    <span class="stu-st">${busy ? '작성 중' : html`<span class="dot" style="background:${STATUS_DOT[status]}"></span>${status}`}</span></div>`.s;

  h += html`<div class="sec"><div class="label">응답</div><div class="qa">${usedQuestions(w).map((q) => {
    const a = s.answers[q.no] ?? '';
    return html`<div><span class="q"><b>${q.no}</b>${q.title}</span><span class="${flagNos.has(q.no) ? 'thin' : ''}">${a || '—'}</span></div>`;
  })}</div></div>`.s;

  if (busy && !st?.draft) {
    h += html`<div class="sec"><div class="label">초안</div>${aiLoad('AI가 초안을 쓰고 있어요')}</div>`.s;
  } else if (status === '근거 부족' && !st?.draft) {
    const kinds = new Map<string, number>();
    fid.flags.forEach((f) => kinds.set(f.kind, (kinds.get(f.kind) ?? 0) + 1));
    h += html`<div class="sec"><div class="label">초안 만들지 않음</div><div class="empty"><div class="chips">${[...kinds].map(([k, n]) => html`<span class="chip warn">${k} ${n}</span>`)}</div></div></div>`.s;
  } else if (status === '한도 없음') {
    h += '';
  } else if (!st?.draft) {
    h += html`${st?.error ? html`<p class="err">${st.error}</p>` : ''}<div class="btns"><button type="button" class="btn primary" data-act="draft" ${batchRunning ? raw('disabled') : ''}>초안 만들기</button></div>`.s;
  } else {
    if (comps.length) {
      h += html`<div class="sec"><div class="label">역량</div><div class="why">${comps.map(
        (c) => html`<p><b class="${st.picked.includes(c.name) ? '' : 'rest'}">${c.name}</b><br>${c.reason}${c.questions.length ? html` <span class="dim">· ${c.questions.join(', ')}번</span>` : ''}</p>`,
      )}</div></div>`.s;
    }
    h += html`<div class="sec"><div class="label">초안 <span class="bytes" id="drb">${bytesHtml(w, st.draft)}</span></div>
      <textarea class="draft" id="dr" aria-label="초안">${st.draft}</textarea></div>`.s;
    h += html`<div class="sec"><div class="label">검수${stale && !busy ? raw('<button type="button" class="btn sm" data-act="review">다시 검수</button>') : ''}</div><div class="checks" id="checks">${checksHtml(w, st, busy)}</div></div>`.s;
    h += html`${st.error ? html`<p class="err">${st.error}</p>` : ''}
      <div class="sec"><input class="memo" id="inst" aria-label="분량·말투 지시" placeholder="예: 300자로, 문장을 더 짧게" value="${st.instruction}">
      <div class="btns">${st.prevDraft !== undefined ? html`<button type="button" class="btn" data-act="restore" ${busy ? raw('disabled') : ''}>되돌리기</button>` : ''}<button type="button" class="btn" data-act="draft" ${busy || batchRunning ? raw('disabled') : ''}>다시 만들기</button></div></div>`.s;
  }
  el.innerHTML = h;
  el.querySelector('#drb')?.classList.toggle('over', !!st?.draft && ruleCheck(shownTab, w, st.draft).bytes > limitBytes(shownTab, w));
}

/** 초안을 고치는 동안: 커서를 잃지 않게 바이트·검수·표의 그 줄만 고침 */
function onDraftInput(w: Work, row: number, value: string): void {
  update(() => void (student(w, row).draft = value));
  const st = student(w, row);
  const out = root?.querySelector('#drb');
  if (out) {
    out.innerHTML = bytesHtml(w, value).s;
    out.classList.toggle('over', ruleCheck(shownTab, w, value).bytes > limitBytes(shownTab, w));
  }
  const ch = root?.querySelector('#checks');
  if (ch) ch.innerHTML = checksHtml(w, st, isLoading(w, row)).s;
  const label = ch?.previousElementSibling;
  if (label && !label.querySelector('[data-act="review"]') && st.review !== null && st.reviewedDraft !== value) {
    label.insertAdjacentHTML('beforeend', '<button type="button" class="btn sm" data-act="review">다시 검수</button>');
  }
  drawRows(w);
}

onWorkChange((w, row) => {
  if (!root?.isConnected || w !== shownWork) return;
  drawBar(w);
  drawRows(w);
  const sel = selected(w);
  if (row === null) {
    // 전체 초안의 시작·끝: 단추 상태만 맞추면 되므로 글을 치는 중이면 상세는 건드리지 않음
    if (document.activeElement?.id !== 'dr' && document.activeElement?.id !== 'inst') drawDetail(w);
  } else if (sel?.row === row) {
    drawDetail(w);
  }
});

registerScreen({
  id: 'work',
  render(el) {
    root = el;
    const w = (shownWork = work());
    shownTab = tab();
    if (w.selected === null && students(w)[0]) update(() => void (w.selected = students(w)[0]!.row));
    el.innerHTML = html`<div class="work">
      <div class="left">
        <div class="toolbar"><div class="meta" id="meta"></div><button type="button" class="btn sm" id="batchBtn" data-act="batch">전체 초안 만들기</button></div>
        <div id="batchLoad" class="batch-bar hide" role="status" aria-live="polite"></div>
        <div class="sheet-wrap"><table class="sheet">
          <thead><tr><th>학생</th><th>응답</th><th>역량</th><th>바이트</th><th>검수</th><th>상태</th></tr></thead>
          <tbody id="rows"></tbody>
        </table></div>
        <div class="toolbar foot"><button type="button" class="btn sm" data-act="save">작업 저장 (JSON)</button></div>
      </div>
      <div class="right" id="detail"></div>
    </div>`.s;
    drawBar(w);
    drawRows(w);
    drawDetail(w);

    const kind = shownTab;
    on(el, 'click', '#rows tr', (tr) => {
      update(() => void (w.selected = Number(tr.dataset.row)));
      drawRows(w);
      drawDetail(w);
      if (window.matchMedia?.('(max-width:1100px)').matches) el.querySelector('#detail')?.scrollIntoView?.({ behavior: 'smooth' });
    });
    on(el, 'click', '[data-act="batch"]', () => void runBatch(kind, w));
    on(el, 'click', '[data-act="draft"]', () => {
      const s = selected(w);
      if (s) void runDraft(kind, w, s.row);
    });
    on(el, 'click', '[data-act="restore"]', () => {
      const s = selected(w);
      if (s) restoreDraft(w, s.row);
    });
    on(el, 'click', '[data-act="review"]', () => {
      const s = selected(w);
      if (s) void runReview(kind, w, s.row);
    });
    on(el, 'click', '[data-act="save"]', () => download('세특_작업.json', new Blob([exportJson()], { type: 'application/json' })));
    on<InputEvent>(el, 'input', '#dr', (ta) => {
      const s = selected(w);
      if (s) onDraftInput(w, s.row, (ta as HTMLTextAreaElement).value);
    });
    on(el, 'input', '#inst', (inp) => {
      const s = selected(w);
      if (s) update(() => void (student(w, s.row).instruction = (inp as HTMLInputElement).value));
    });
  },
});
