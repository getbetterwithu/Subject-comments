/** 작업 표 화면 (접수53 2안: 왼쪽 아주 좁은 학급별 학생 목록 + 넓은 오른쪽 학생 상세, 조건부 버튼 자리 고정, 활동 체크 칩). */
import { subjectName } from '../../forms/templates';
import type { Work, Tab } from '../../types';
import { copyOf } from '../copy';
import { SHOW_BATCH_DRAFT } from '../features';
import { DEMO_DRAFT_LIMIT, isDemo } from '../jobs';
import { exitDemoToPreviousJob } from '../jobAction';
import { registerScreen, show, canOpen, openSettings } from '../router';
import { aiGap, bindAiGap, renderAiGap } from '../aiNeed';
import { DEMO_LIMIT_MESSAGE } from '../demoLimit';
import { bindArchive, driveSave, message } from './archive';
import { CHECK_NOTICE } from './rank.logic';
import { work, tab, update, student } from '../store';
import { fitText, html, on, raw, aiLoad, aiParts, ICON, type Safe } from '../ui';
import {
  usedQuestions, fidelityOf, compOrder, isLoading, loadInfo, batchOf, onWorkChange, type LoadWhat,
  runDraft, runReview, runBatch, batchTargets, demoBlocked, restoreDraft, canRestoreDraft, clearRestoreCursor,
  clubNameMissing, commonActivities, reviewSummary, toneOf, isDraftStale, isUnpolished, clearUnpolished, WEIGHT_LABEL,
  KEPT_DRAFT_NOTE, keptAfterThin, baseBytes, SHORT_NAME, heldDoubtsOf, confirmPlainWord,
} from '../workLogic';
import { toleratedMax, toleratedMin } from '../../rules/check';
import {
  reviewInfo, visible, groups, FILTERS, ISSUE_NAME, FRAME_NAME, THIN_LABEL, bulkOf, runBulk, clearCommitted,
  weightedChecks, reviewLines, teacherText, classGroups, dotState, DOT_LABEL,
  workActivities, studentActivityChecks, toggleStudentActivity,
  HISTORY_KIND_LABEL, draftHistoryOf, syncHistoryAfterRun, reviewName, draftCounts, activityMismatch,
  type StudentInfo, type FilterId, type SortId,
} from './work.logic';

let root: HTMLElement | null = null;
let shownWork: Work | null = null;
let shownTab: Tab = 'subj';
/** 보기 상태(저장하지 않음) */
let filter: FilterId = 'all';
let sort: SortId = 'no';
let group: string | null = null;
/** 학생 응답 펼침 상태(저장하지 않음, 기본 접힘) */
const openAnswers = new WeakMap<Work, Set<number>>();
const isAnswersOpen = (w: Work, row: number): boolean => openAnswers.get(w)?.has(row) ?? false;
function setAnswersOpen(w: Work, row: number, open: boolean): void {
  let set = openAnswers.get(w);
  if (!set) openAnswers.set(w, (set = new Set()));
  if (open) set.add(row);
  else set.delete(row);
}

const fmt = (n: number): string => n.toLocaleString('ko-KR');
const nameOf = (i: StudentInfo): string => i.s.name || i.s.studentId || '이름 없음';

function selectedRow(w: Work, infos: StudentInfo[]): number | null {
  return infos.find((i) => i.s.row === w.selected)?.s.row ?? infos[0]?.s.row ?? null;
}

/** 왼쪽 목록에서 학생 상태를 글로(화면에는 점만 보이고, 화면 읽기 프로그램과 마우스를 올렸을 때 읽힘) */
function statusText(i: StudentInfo, busy: boolean): string {
  if (busy) return i.draft ? '검수 중' : '작성 중';
  if (i.status === '근거 부족') return THIN_LABEL;
  if (i.status === '한도 없음' || i.status === '오류') return i.status;
  if (!i.draft) return '초안 없음';
  if (i.todo) return `확인할 곳 ${i.todo}`;
  if (!i.reviewDone) return i.st?.review === null ? '검수 전' : '다시 검수';
  return '통과';
}

function pills(i: StudentInfo, busy: boolean, stale = false): Safe {
  const state: Safe = busy
    ? html`<span class="chip acc">${i.draft ? '검수 중' : '작성 중'}</span>`
    : i.status === '근거 부족'
      ? html`<span class="chip warn">${THIN_LABEL}</span>`
      : i.status === '한도 없음' || i.status === '오류'
        ? html`<span class="chip warn">${i.status}</span>`
      : !i.draft
        ? html`<span class="chip">초안 없음</span>`
        : i.todo
          ? html`<button type="button" class="chip warn chip-go" data-goto="checks">확인할 곳 ${i.todo}</button>`
          : !i.reviewDone
            ? html`<span class="chip">${i.st?.review === null ? '검수 전' : '다시 검수'}</span>`
            : html`<span class="chip">통과</span>`;
  return html`${state}${i.seen ? html`<span class="chip ok">${raw(ICON.check)}확인 완료</span>` : ''}${stale ? html`<span class="chip warn stale-chip">앞 단계를 바꾸기 전에 쓴 글</span>` : ''}`;
}

/* ───── 상단 요약 + 왼쪽 학생 목록 + 같은 지적 묶음 ───── */
function drawTop(w: Work, infos: StudentInfo[]): void {
  if (!root) return;
  const q = (s: string): HTMLElement => root!.querySelector(s) as HTMLElement;
  // 작업군48: 머리 줄과 진행 막대가 같은 기준(draftCounts)으로 셈. 완료·답이 모자람·오류·한도 없음·아직 없음은 겹치지 않아 더하면 전체 학생 수
  const c = draftCounts(infos);
  const stat = (label: string, n: number, warn = true): Safe | '' => (n ? html`<span class="stat-sep">·</span><span class="${warn ? 'stat-warn' : ''}">${label} ${n}</span>` : '');
  q('#meta').innerHTML = html`<span>${c.total}명</span><span class="stat-sep">·</span><span>초안 완료 ${c.done}</span>${stat(THIN_LABEL, c.thin)}${stat('오류', c.error)}${stat('한도 없음', c.noRoom)}${stat('아직 없음', c.none, false)}`.s;

  // 접수53: 학생마다 「확인 완료」를 누르는 흐름을 없앰.
  // 작업군48 딥시크 검토: 막대 폭은 끝난 학생(초안 있음 + 답이 모자라 쓰지 않음)으로 채워 단계 완료와 맞추고, 글에는 두 숫자를 함께 보임
  const finished = c.done + c.thin;
  const fig = c.thin ? `${c.done} · ${THIN_LABEL} ${c.thin}` : `${c.done}`;
  q('#prog').innerHTML = html`<span class="lab">초안 완료</span><span class="fig">${fig} <span>/ ${c.total}</span></span><span class="bar" role="img" aria-label="${c.total}명 가운데 ${c.done}명 초안 완료${c.thin ? `, ${THIN_LABEL} ${c.thin}명` : ''}"><i style="width:${c.total ? ((finished / c.total) * 100).toFixed(1) : 0}%"></i></span>`.s;

  // 초안을 만들기 전에 막히는 것: 쓸 AI가 없음, 수업 활동이 다른 과목 것
  const gap = aiGap();
  const mismatch = activityMismatch(w);
  const gateEl = root.querySelector('#workGate') as HTMLElement | null;
  if (gateEl) {
    const gateHtml = gap
      ? renderAiGap(gap, '초안 만들기').s
      : mismatch
        ? html`<div class="card ai-gap" role="alert"><p class="lead">${mismatch}</p><div class="btns"><button type="button" class="btn primary" data-act="go-upload">응답 올리기에서 활동 확인</button><button type="button" class="btn" data-act="acts-ok">지금 목록이 맞습니다</button></div></div>`.s
        : '';
    // 진행 중에도 자주 다시 그리므로 글이 바뀔 때만 바꿈(누르던 단추가 사라지지 않게)
    if (gateEl.dataset.html !== gateHtml) {
      gateEl.dataset.html = gateHtml;
      gateEl.innerHTML = gateHtml;
      gateEl.hidden = !gateHtml;
    }
  }

  const noName = clubNameMissing(shownTab, w);
  q('#clubName').classList.toggle('hide', !noName);
  const toneWarn = !toneOf(w) && (!w.styleGuide.trim() || !!w.pairs);
  const toneEl = root.querySelector('#toneNotice') as HTMLElement | null;
  if (toneEl) {
    toneEl.classList.toggle('hide', !toneWarn);
    toneEl.hidden = !toneWarn;
    const msg = toneEl.querySelector('span');
    if (msg) {
      msg.textContent = toneWarn
        ? w.pairs?.decision
          ? '표현 정하기에서 「이대로 쓰기」를 누르지 않아 기본 표현으로 초안을 씁니다.'
          : '아직 표현을 확정하지 않아 기본 표현으로 초안을 씁니다.'
        : '';
    }
  }
  const staleCount = infos.filter((i) => isDraftStale(w, i.st)).length;
  const staleEl = root.querySelector('#staleNotice') as HTMLElement | null;
  if (staleEl) {
    staleEl.classList.toggle('hide', staleCount === 0);
    staleEl.hidden = staleCount === 0;
    const msg = staleEl.querySelector('span');
    if (msg) {
      msg.textContent = staleCount > 0
        ? `앞 단계를 바꾸기 전에 쓴 글 ${staleCount}명 — 고친 글은 그대로 두었으니 필요하면 「다시 만들기」를 누르세요.`
        : '';
    }
  }
  const b = batchOf(w);
  const bulk = bulkOf(w);
  const targets = batchTargets(w, shownTab);
  const batchBtn = q('#batchBtn') as HTMLButtonElement;
  batchBtn.disabled = !SHOW_BATCH_DRAFT || noName || b.running || bulk.running || targets.length === 0 || !!gap || !!mismatch;
  // 숫자 기준을 글자로: 「초안 없는 n명」, 빠지는 학생(이미 초안 있음·근거 부족 등)은 title과 아래 한 줄로
  batchBtn.textContent = targets.length > 0 ? `전체 초안 만들기 (초안 없는 ${targets.length}명)` : '전체 초안 만들기';
  const skipped = infos.length - targets.length;
  const drafted = c.done;
  // 체험은 세 명까지만 쓰므로, 빠진 학생을 「근거 부족」으로 세지 않음
  const limited = isDemo() ? infos.filter((x) => !x.draft && !x.thin && !targets.includes(x.s.row)).length : 0;
  // 위 줄과 같은 기준(답이 모자라 전체 초안에서 빠지는 학생)
  const thin = c.thin;
  const why = [drafted ? `이미 초안 있음 ${drafted}명` : '', thin ? `${THIN_LABEL} ${thin}명` : '', limited ? `체험은 ${DEMO_DRAFT_LIMIT}명까지` : ''].filter(Boolean).join(' · ');
  batchBtn.title = skipped > 0 && why ? `제외: ${why}` : '';
  const whyEl = root.querySelector('#batchWhy') as HTMLElement | null;
  const stoppedNote = !b.running && b.stopped ? `AI를 더 부를 수 없어 ${b.done}/${b.total}명에서 멈췄습니다. 오류 내용을 확인한 뒤 다시 누르세요.` : '';
  if (whyEl) whyEl.textContent = stoppedNote || (targets.length > 0 && skipped > 0 && why ? `제외: ${why}` : '');

  const bar = q('#batchLoad');
  bar.classList.toggle('hide', !b.running && !bulk.running);
  if (b.running || bulk.running) {
    const cur = b.running ? b : bulk;
    const pct = cur.total ? Math.round((cur.done / cur.total) * 100) : 0;
    const since = cur.since ?? Date.now();
    bar.dataset.aiSince = String(since);
    bar.innerHTML = aiParts(
      b.running ? 'AI가 초안을 쓰고 있어요' : 'AI가 초안을 다시 쓰고 있어요',
      since,
      html`<span class="ai-cnt">학생 ${cur.done}/${cur.total}명 완료${b.running && b.failed ? ` · 오류 ${b.failed}명` : ''}</span><span class="ai-bar"><i style="width:${pct}%"></i></span>`,
    ).s;
  } else {
    delete bar.dataset.aiSince;
  }

  const activeFilter = filter !== 'all' && FILTERS.find((f) => f.id === filter)?.label;
  q('#rosterView').textContent = [activeFilter, sort === 'todo' && '문제 많은 순'].filter(Boolean).map((s) => ` · ${s}`).join('');
  q('#filters').innerHTML = FILTERS.map(
    (f) => html`<button type="button" data-f="${f.id}" class="${filter === f.id ? 'on' : ''}" aria-pressed="${filter === f.id ? 'true' : 'false'}">${f.label}<span class="c">${infos.filter(f.test).length}</span></button>`.s,
  ).join('');
  q('#sort').innerHTML = ([['no', '번호순'], ['todo', '문제 많은 순']] as [SortId, string][])
    .map(([id, label]) => html`<button type="button" data-sort="${id}" class="${sort === id ? 'on' : ''}" aria-pressed="${sort === id ? 'true' : 'false'}">${label}</button>`.s)
    .join('');

  const gs = groups(infos);
  if (group && !gs.some((g) => g.name === group)) group = null;
  const pass = new Set(visible(infos, filter, sort, group).map((i) => i.s.row));
  const sel = selectedRow(w, infos);
  // 접수53 2안: 왼쪽 아주 좁은 목록. 학급별로 묶고 학번·이름과 상태 점만(누르면 오른쪽에 그 학생)
  const classes = classGroups(w, visible(infos, 'all', sort, null));
  q('#railHead').innerHTML = html`<span>학생 ${infos.length}명</span>${classes.length > 1 ? html`<span class="num">${classes.length}개 반</span>` : ''}`.s;
  q('#rows').innerHTML = classes
    .map((g) => html`<div class="cls-group" role="group" aria-label="${g.label} ${g.items.length}명"><div class="cls-label"><span>${g.label}</span><span>${g.items.length}명</span></div>${g.items.map((i) => {
      const busy = isLoading(w, i.s.row);
      const dot = dotState(i);
      const cls = ['tile', i.todo || i.status === '오류' ? 'has' : '', i.thin ? 'thin' : '', pass.has(i.s.row) ? '' : 'dim', busy ? 'busy' : '', i.s.row === sel ? 'sel' : ''].filter(Boolean).join(' ');
      const state = statusText(i, busy);
      const why = [state, i.draft && !busy ? DOT_LABEL[dot] : '', ...(i.thin ? [] : i.kinds), i.short && !busy ? SHORT_NAME : ''].filter(Boolean).join(' · ');
      const nm = i.s.name || (i.s.studentId ? '' : '이름 없음');
      return html`<button type="button" class="${cls}" data-row="${i.s.row}" data-dot="${dot}" aria-current="${i.s.row === sel ? 'true' : 'false'}" title="${why}"><span class="stu-id">${i.s.studentId}</span><span class="stu-nm">${nm}</span><span class="stu-dot dot-${dot}" aria-hidden="true"></span><span class="sr-only stu-st">${state}${i.short && !busy ? ` · ${SHORT_NAME}` : ''}</span></button>`;
    })}</div>`.s)
    .join('');

  const picked = gs.find((g) => g.name === group);
  const bulkDisabled = !picked || b.running || bulk.running || noName;
  q('#same').innerHTML = gs.length
    ? html`<span class="gh">여러 학생에게 같은 지적</span>${gs.map(
        (g) => html`<button type="button" class="grp ${group === g.name ? 'on' : ''}" data-g="${g.name}" aria-pressed="${group === g.name ? 'true' : 'false'}">${g.name}<span>${g.rows.length}명</span></button>`,
      )}<button type="button" class="btn sm bulk-btn" data-act="bulk" ${bulkDisabled ? raw('disabled') : ''}>${picked ? `${picked.rows.length}명 한 번에 다시 만들기` : '한 번에 다시 만들기'}</button>`.s
    : '';
}

/* ───── 한 학생 상세 ───── */
function bytesHtml(i: StudentInfo): Safe {
  const pct = i.limit ? Math.min(100, (i.bytes / i.limit) * 100) : 100;
  return html`<span class="bar"><i style="width:${pct.toFixed(0)}%"></i></span><span class="bnum">${fmt(i.bytes)}</span> / ${fmt(i.limit)} 바이트 · ${[...i.draft].length}자`;
}

/** 학생 한 명에게 AI가 하는 일(단계가 바뀌면 표시 문구도 1초 안에 따라 바뀜) */
const LOAD_MSG: Record<LoadWhat, string> = {
  queue: '앞 학생을 쓰는 동안 차례를 기다리는 중',
  material: '글감 정하는 중',
  draft: 'AI가 초안을 쓰고 있어요',
  redo: 'AI가 초안을 다시 쓰고 있어요',
  read: '낯선 눈으로 읽는 중',
  verify: '사실·기재요령 확인 중',
  review: 'AI가 초안을 검수하고 있어요',
  polish: 'AI가 초안을 다듬고 있어요',
};
function rowLoad(w: Work, row: number, inline = false): Safe {
  const msgOf = (): string => LOAD_MSG[loadInfo(w, row)?.what ?? 'draft'];
  const sinceOf = (): number | undefined => loadInfo(w, row)?.since;
  return aiLoad(msgOf(), { inline, since: sinceOf(), msgKey: `${shownTab}:${row}`, msgOf, sinceOf });
}

function checksHtml(i: StudentInfo, busy: boolean, load: Safe | '' = ''): Safe {
  const st = i.st!;
  const row = (state: 'ok' | 'warn' | 'wait', name: string, d: unknown): Safe =>
    html`<div class="row"><span class="st ${state}">${state === 'ok' ? raw(ICON.check) : state === 'warn' ? '!' : ''}</span><span class="nm">${name}</span><span class="d">${d}</span></div>`;
  const by = new Map<string, string[]>();
  for (const x of i.issues) {
    const k = ISSUE_NAME[x.kind];
    const list = by.get(k) ?? [];
    if (x.kind !== 'bytes' && !list.includes(x.text)) list.push(x.text);
    by.set(k, list);
  }
  const rule = i.issues.length
    ? [...by].map(([k, v], n) => html`${n ? ' · ' : ''}${k}${v.length ? html` <s>${v.join(', ')}</s>` : ''}`)
    : '문장 끝, 특수문자, 쓰면 안 되는 말, 분량';
  const stale = st.review !== null && st.reviewedDraft !== st.draft;
  const wait = busy || st.review === null || stale;
  const stage = (n: 2 | 3, name: string, okText: string): Safe => {
    const mine = (st.review ?? []).filter((r) => r.stage === n);
    if (wait) return row('wait', name, busy ? 'AI가 검수하고 있어요' : '초안이 수정되어 다시 검수가 필요합니다');
    if (!mine.length) return row('ok', name, okText);
    // 교정 등으로 이미 반영된 지적(status)은 흐리게 「이미 반영됨」, 인용을 초안에서 못 찾으면(quoteFound=false) 인용구를 따로 보임
    const open = mine.filter((r) => !r.status || r.status === 'open');
    if (!open.length) return row('ok', name, html`${okText}${mine.length ? html` <span class="dim">(지적 ${mine.length}건 이미 반영됨)</span>` : ''}`);
    const sorted = [...open, ...mine.filter((r) => r.status && r.status !== 'open')];
    return row('warn', name, sorted.map((r, k) => {
      const done = !!r.status && r.status !== 'open';
      const quote = r.quoteFound === false
        ? html`<span class="rv-quote">인용: 「${r.quote}」(지금 초안에서 위치를 찾지 못함)</span> `
        : html`<s>${r.quote}</s> `;
      // 264: 2단계는 지적마다 기재요령 조항인지 작성 기준인지 이름을 붙임(배치는 그대로)
      const label = n === 2 ? `${reviewName(r)}: ` : '';
      return html`${k ? raw('<br>') : ''}<span class="${done ? 'rv-done' : ''}">${done ? html`<span class="chip">${r.status === 'applied' ? '이미 반영됨' : '넘김'}</span> ` : ''}${label}${quote}${r.message}${r.basis ? html` <span class="dim">${r.basis}</span>` : ''}</span>`;
    }));
  };
  const lap = i.overlaps.length
    ? row('warn', '겹치는 문장', html`${i.overlaps.map((o, k) => html`${k ? raw('<br>') : ''}<s>${o.phrase}</s> ${o.ids.length}명에게 같은 문장`)}<br><span class="dim">여러 학생의 초안에 같은 문장이 되풀이되는지 확인합니다.</span>`)
    : row('ok', '겹치는 문장', html`다른 학생과 겹치지 않음<br><span class="dim">여러 학생의 초안에 같은 문장이 되풀이되는지 확인합니다.</span>`);
  // 걸린 것이 있을 때만 보임
  const frame = i.frames.length
    ? row('warn', FRAME_NAME, i.frames.map((f, k) => html`${k ? raw('<br>') : ''}${f.reason}`))
    : '';
  const rows = html`${row(i.issues.length ? 'warn' : 'ok', '1단계 규칙', rule)}${stage(2, '2단계 기재요령·작성 기준', '통과')}${stage(3, '3단계 근거', '응답에 없는 말 없음')}${lap}${frame}`;
  // 7-6: 검수 결과는 한 줄로, 자세한 것은 접어 둠(검수 중이거나 다시 검수가 필요할 때는 그대로 펼침)
  const sum = shownWork ? reviewSummary(shownTab, shownWork, i.s.row, busy) : null;
  if (!sum || sum.state === 'wait') return html`${busy ? load : ''}${rows}`;
  // 접수53: 지적은 무게 순(꼭 고칠 것 → 보면 좋은 것)으로, 무게마다 글자 표시와 색을 달리함. 안내(분량 등)는 숫자에 넣지 않고 회색 줄로
  const allItems = weightedChecks(i, sum.items);
  const lines = reviewLines(allItems, sum.autoFixed);
  const say = html`<div class="rv-say" id="reviewSay"><p>${lines.problem}</p><p>${lines.fixed}</p><p>${lines.todo}</p></div>`;
  const head = !allItems.length
    ? row('ok', '검수 통과', '')
    : row('warn', `확인할 곳 ${allItems.length}곳`, allItems.map((t, k) => html`${k ? raw('<br>') : ''}<span class="wt wt-${t.weight}">${WEIGHT_LABEL[t.weight]}</span> ${t.quote ? html`<s>${t.quote}</s> ` : ''}${t.reason}`));
  const noteTexts = [...sum.notes.map((n) => teacherText(n.reason)), ...(sum.shortNote ? [`${sum.shortNote} (있는 내용만 담았습니다)`] : [])];
  const shortRow = noteTexts.length
    ? html`<div class="rv-notes" id="shortNote">${noteTexts.map((t) => html`<p class="rv-note"><span class="wt wt-info">${WEIGHT_LABEL.info}</span> ${t}</p>`)}</div>`
    : '';
  const changes = st.polishMeta?.changes ?? [];
  const fixRow = changes.length
    ? row('ok', '자동 수정', changes.map((c, k) => html`${k ? raw('<br>') : ''}<s>${c.before}</s> → ${c.after || '(뺌)'}${c.reason ? html` <span class="dim">${c.reason}</span>` : ''}`))
    : '';
  // 48-13: 분량 하한에 못 미친 글은 「검수 통과」와 따로 「분량 부족」 줄을 보임. 지어내서 채우지 않음
  const sizeRow = sum.short
    ? row('warn', SHORT_NAME, html`${sum.short.bytes}바이트로 하한 ${sum.short.min}바이트에 못 미칩니다. 응답에 있는 내용만으로 썼습니다. 늘리려면 학생 답이나 메모를 보태 다시 만들어 주세요.`)
    : '';
  // 48-10(코덱스 검토): 이름인지 애매해 가려 둔 말. 원래 말은 보이지 않고, 「보통 낱말」을 누르면 이 반 초안에서 원래 말로 돌아옴
  const held = shownWork && !busy ? heldDoubtsOf(shownWork, i.s.row, st.draft) : [];
  const heldRow = held.length
    ? row('warn', '이름인지 확인', html`${held.map((h, k) => html`${k ? raw('<br>') : ''}「${h.mask}」${h.sentenceNos.length ? `(${h.sentenceNos.join(', ')}번째 문장)` : ''} <button type="button" class="btn sm" data-act="plain-word" data-mask="${h.mask}">보통 낱말</button>`)}<br><span class="dim">사람 이름일 수 있어 가려 두었습니다. 사람 이름이면 초안에서 그 자리를 지워 주세요. 흔한 낱말이면 「보통 낱말」을 누르면 원래 말로 돌아옵니다.</span>`)
    : '';
  return html`${say}${head}${heldRow}${sizeRow}${shortRow}<details class="rv-more"><summary>자세히 보기</summary>${rows}${fixRow}</details>`;
}

function activityStripHtml(w: Work, st: StudentInfo['st']): Safe | '' {
  const activities = workActivities(w);
  if (!activities.length) return '';
  const checked = new Set(studentActivityChecks(w, st));
  const common = new Set(commonActivities(w, shownTab));
  return html`<div class="act-strip" role="group" aria-label="${copyOf(shownTab).activityGroupLabel}">
    <span class="act-lab">참여한 활동</span>
    ${activities.map((act) => {
      const on_ = checked.has(act);
      return html`<button type="button" class="act-chip ${on_ ? 'on' : ''}" data-activity="${act}" aria-pressed="${on_ ? 'true' : 'false'}" ${common.has(act) ? raw('title="모든 학생 공통"') : ''}>${on_ ? raw(ICON.check) : ''}<span class="act-name">${act}</span></button>`;
    })}
  </div>`;
}

function activityGuideHtml(w: Work): Safe | '' {
  if (!workActivities(w).length) return '';
  const c = copyOf(shownTab);
  const lead = shownTab === 'subj'
    ? '활동은 모든 학생에게 켜져 있습니다. 이 학생이 빠진 활동만 위 칩을 눌러 끄세요. 발표·보고서 제출은 학생이 답에 쓰지 않았어도 글에 들어갈 수 있습니다. '
    : `위 「참여한 활동」 칩을 누르면 이 학생만 켜거나 끌 수 있습니다. 체크한 활동은 학생이 답에 쓰지 않았어도 ${c.recordShort}에 들어갈 수 있으니 초안을 만들기 전에 확인해 주세요. `;
  return html`<p class="act-guide" id="actGuide">${lead}활동 목록을 빼거나 더하는 일은 「응답 올리기」의 「${c.activityLabel}」에서 합니다. 초안을 만든 뒤에 활동을 바꾸면 「다시 만들기」를 눌러야 반영됩니다.</p>`;
}

if (typeof window !== 'undefined') {
  window.addEventListener('resize', () => fitText(root?.querySelector('#dr') as HTMLTextAreaElement | null));
}

function drawDetail(w: Work, infos: StudentInfo[]): void {
  const el = root?.querySelector('#detail') as HTMLElement | null;
  if (!el) return;
  const i = infos.find((x) => x.s.row === selectedRow(w, infos));
  if (!i) {
    el.innerHTML = '';
    return;
  }
  const { s, st } = i;
  const busy = isLoading(w, s.row);
  const fid = fidelityOf(w, s);
  const flagNos = new Set(fid.flags.map((f) => f.no));
  const order = compOrder(w);
  // 글에 넣은 역량(판단)을 먼저, 넣지 않은 역량(근거 한 줄)을 뒤에. 그 안에서는 역량 순서대로
  const inText = (n: string): number => (st?.picked.includes(n) ? 0 : 1);
  const comps = [...(st?.comps ?? [])].sort((a, b) => inText(a.name) - inText(b.name) || order.indexOf(a.name) - order.indexOf(b.name));
  const running = batchOf(w).running || bulkOf(w).running;
  const noName = clubNameMissing(shownTab, w);
  const stale = !!st && st.review !== null && st.reviewedDraft !== st.draft;
  const off = (v: boolean): Safe | '' => (v ? raw('disabled') : '');

  const fixes = st?.typoFixes ?? [];
  const typoLine = fixes.length
    ? html`<p class="typo-fix" role="note">응답 교정: ${fixes.map((f, k) => html`${k ? ', ' : ''}${f.from}→${f.to}(문항 ${f.questionNo})`)}</p>`
    : '';
  const qs = usedQuestions(w);
  const compSec =
    st?.draft && comps.length
      ? html`<div class="sec"><div class="label">드러난 역량과 판단</div><div class="why">${comps.map(
          (c) => html`<p><b class="${st.picked.includes(c.name) ? '' : 'rest'}">${c.name}</b>${st.picked.includes(c.name) ? '' : html` <span class="opt-tag">글에 넣지 않음</span>`}<br>${c.reason}${c.questions.length ? html` <span class="dim">· ${c.questions.join(', ')}번</span>` : ''}</p>`,
        )}</div></div>`
      : '';
  const answers = html`<details class="sec qa-fold" id="qaFold"${isAnswersOpen(w, s.row) ? raw(' open') : ''}>
    <summary class="qa-fold-sum"><span>학생 응답</span><span class="qa-fold-meta"><span class="opt-tag">${qs.length}문항</span><span class="qa-fold-chev" aria-hidden="true"></span></span></summary>
    <div class="qa-fold-body">${typoLine}<div class="qa">${qs.map((q) => {
      const a = s.answers[q.no] ?? '';
      return html`<div><span class="q"><b>${q.no}</b>${q.title}</span><span class="${flagNos.has(q.no) ? 'thin' : ''}">${a || '—'}</span></div>`;
    })}</div></div>
  </details>`;

  let right: Safe;
  /** 초안이 있을 때 초안 아래 검수 영역 */
  let below: Safe | '' = '';
  if (busy && !st?.draft) {
    right = html`<div class="sec"><div class="label">초안</div>${rowLoad(w, s.row)}</div>`;
  } else if (i.status === '근거 부족' && !st?.draft) {
    const FLAG_LABEL: Record<string, string> = {
      '빈 답': '비어 있는 답',
      없음류: '「없음·모름」 답',
      '짧은 답': '너무 짧은 답',
      '의미 없는 답': '자음·기호만 쓴 답',
      '문항 무관 답': '질문과 어긋난 답',
      반복: '같은 답 반복',
    };
    const kinds = new Map<string, number>();
    fid.flags.forEach((f) => {
      const label = FLAG_LABEL[f.kind] ?? f.kind;
      kinds.set(label, (kinds.get(label) ?? 0) + 1);
    });
    const savedReason = st?.draftWarnings?.map((x) => x.trim()).filter(Boolean).join(' ') || st?.error?.trim() || '';
    const reasonLead = savedReason
      ? (/[.!?]$/.test(savedReason) ? savedReason : `${savedReason}.`)
      : kinds.size
        ? `${[...kinds.keys()].join(', ')} 때문에 초안을 쓰지 않았습니다.`
        : '초안을 쓰지 못한 자세한 이유가 기록되어 있지 않습니다.';
    right = html`<div class="sec"><div class="label">초안 만들지 않음</div><div class="empty"><p class="thin-guide" id="thinGuide" style="margin:0 0 8px">${reasonLead} 답을 더 받거나 선생님이 직접 써 주세요.</p>${
      kinds.size ? html`<div class="chips">${[...kinds].map(([k, n]) => html`<span class="chip warn">${k} ${n}</span>`)}</div>` : ''
    }</div></div>`;
  } else if (i.status === '한도 없음') {
    right = html`<div class="sec"><div class="label">초안 만들지 않음</div><div class="empty"><div class="chips"><span class="chip warn">한도 없음</span></div></div></div>`;
  } else if (!st?.draft) {
    const demoLimitHit = demoBlocked(w, i.s.row);
    right = html`<div class="sec">${st?.error ? html`<p class="err">${st.error}</p>` : ''}<div class="btns" style="justify-content:flex-start"><button type="button" class="btn primary" data-act="draft" ${off(running || noName || demoLimitHit)}>초안 만들기</button></div>${demoLimitHit ? html`<p class="batch-why" id="demoLimitWhy">${DEMO_LIMIT_MESSAGE}</p>` : ''}</div>`;
  } else {
    const histEntries = draftHistoryOf(st);
    const showHist = histEntries.length >= 2 || (histEntries.length === 1 && histEntries[0]!.kind !== 'initial');
    const historySec = showHist
      ? html`<div class="sec hist-sec" id="historySec">
          <div class="label"><span>수정 이력</span><span class="opt-tag">${histEntries.length}건</span></div>
          <ol class="draft-history" id="history">${[...histEntries].reverse().map((h, idx) => {
            const stepNo = histEntries.length - idx;
            const latest = idx === 0;
            const reqLab = h.kind === 'redo' ? '요청' : '사유';
            return html`<li class="hist-item ${latest ? 'is-latest' : ''}" data-step="${stepNo}" data-kind="${h.kind}">
              <div class="hist-head">
                <span class="hist-no">${stepNo}차</span>
                ${latest ? html`<span class="chip acc">최신</span>` : ''}
                <span class="chip ${h.kind === 'auto' ? 'ok' : ''}">${HISTORY_KIND_LABEL[h.kind]}</span>
              </div>
              ${h.request.trim() ? html`<div class="hist-req"><span class="hist-req-lab">${reqLab}</span><span>${h.request}</span></div>` : ''}
              <p class="hist-draft">${h.draft}</p>
            </li>`;
          })}</ol>
        </div>`
      : '';
    right = html`<div class="sec"><div class="label"><span>초안</span><span class="bytes ${i.over ? 'over' : ''}" id="drb">${bytesHtml(i)}</span></div>
        <p class="batch-why" id="checkNotice">${CHECK_NOTICE}</p>
        ${keptAfterThin(st) ? html`<p class="typo-fix" id="keptDraft" role="status">${KEPT_DRAFT_NOTE}</p>` : ''}
        ${isUnpolished(st) ? html`<p class="typo-fix" id="unpolished" role="status">다시 다듬지 못한 초안입니다. 다듬는 중에 AI가 멈춰 먼저 받은 글을 남겼습니다. 학생 응답과 비교하여 읽어 보고, 필요하면 「다시 만들기」를 눌러 주세요.</p>` : ''}
        <textarea class="draft" id="dr" aria-label="초안" spellcheck="false">${st.draft}</textarea></div>
      <div class="sec redo-sec">${st.error ? html`<p class="err" style="margin-bottom:10px">${st.error}</p>` : ''}
        <div class="label"><label for="inst">다시 만들기 지시</label><span class="opt-tag">선택</span></div>
        ${st.instructions.length ? html`<div class="insts-lab">쌓인 지시 ${st.instructions.length}개</div><div class="words insts" aria-label="쌓인 지시">${st.instructions.map((t, n) => html`<span class="word">${t}<button type="button" data-inst="${n}" aria-label="${t} 빼기">${raw(ICON.x)}</button></span>`)}</div>` : ''}
        <div class="redo"><input class="memo" id="inst" placeholder="예: 300자로, 문장을 더 짧게" value="${st.instruction}">
        <button type="button" class="btn" data-act="restore" ${off(busy || !canRestoreDraft(st))}>되돌리기</button><button type="button" class="btn" data-act="draft" ${off(busy || running || noName)}>다시 만들기</button></div></div>
      ${historySec}`;
    below = html`<div class="below"><div class="sec"><div class="label"><span>검수</span><button type="button" class="btn sm" data-act="review" ${off(!stale || busy)}>다시 검수</button></div><p class="batch-why" id="reviewGuide" style="margin:0 0 8px">AI가 초안을 학생 답과 기재요령에 맞추어 읽어 본 결과입니다.</p><div class="checks" id="checks">${checksHtml(i, busy, busy ? rowLoad(w, s.row, true) : '')}</div></div></div>`;
  }
  el.innerHTML = html`<div class="work-detail-card">
    <div class="s-head"><span class="nm">${nameOf(i)}</span>${s.name ? html`<span class="id">${s.studentId}</span>` : ''}<span class="chips" id="pills">${pills(i, busy, isDraftStale(w, st))}</span>${activityStripHtml(w, st)}</div>
    ${activityGuideHtml(w)}
    <div class="duo"><div class="ev">${compSec}${answers}</div><div class="draft-col">${right}</div></div>
    ${below}
  </div>`.s;
  const qaFold = el.querySelector('#qaFold') as HTMLDetailsElement | null;
  qaFold?.addEventListener('toggle', () => setAnswersOpen(w, s.row, qaFold.open));
  fitText(el.querySelector('#dr') as HTMLTextAreaElement | null);
}

function drawActions(w: Work, infos: StudentInfo[]): void {
  const el = root?.querySelector('#actions') as HTMLElement | null;
  if (!el) return;
  const sel = selectedRow(w, infos);
  const i = infos.find((x) => x.s.row === sel);
  const rows = visible(infos, filter, sort, group).map((x) => x.s.row);
  const at = sel !== null ? rows.indexOf(sel) : -1;
  const noPrev = rows.length === 0 || at <= 0;
  const noNext = rows.length === 0 || at < 0 || at >= rows.length - 1;
  // 접수53: 「확인 완료」 단추를 없앰. 확인할 곳이 남은 학생 수만 알려 줌(누르지 않아도 내보내기로 넘어갈 수 있음)
  const left = infos.filter((x) => x.todo > 0).length;
  el.innerHTML = i
    ? html`<span class="who">${nameOf(i)}</span><button type="button" class="btn" data-act="prev" ${noPrev ? raw('disabled') : ''}>${raw(ICON.left)}이전 학생</button>
        <button type="button" class="btn" data-act="next" ${noNext ? raw('disabled') : ''}>다음 학생${raw(ICON.right)}</button>
        <span class="actionbar-prog push">${left ? `확인할 곳이 남은 학생 ${left}명` : '확인할 곳이 남은 학생이 없습니다'}</span>`.s
    : '';
}

/** 「확인할 곳 N」을 누르면: 검수 칸으로 옮겨 가 남은 지적 줄을 잠깐 강조 */
export function focusChecks(): void {
  const box = root?.querySelector('#checks') as HTMLElement | null;
  if (!box) return;
  const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  box.scrollIntoView?.({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
  box.tabIndex = -1;
  box.focus({ preventScroll: true });
  const rows = [...box.querySelectorAll('.row')].filter((r) => r.querySelector('.st.warn'));
  rows.forEach((r) => r.classList.add('hl'));
  setTimeout(() => rows.forEach((r) => r.classList.remove('hl')), 2400);
}

function drawAll(w: Work): void {
  const infos = reviewInfo(shownTab, w);
  drawTop(w, infos);
  drawDetail(w, infos);
  drawActions(w, infos);
}

/** 초안을 고치는 동안: 커서를 잃지 않게 바이트·검수·표시만 고침 */
function onDraftInput(w: Work, row: number, value: string): void {
  const st0 = student(w, row);
  clearRestoreCursor(st0);
  update(() => {
    st0.draft = value;
    clearUnpolished(st0);
  });
  root?.querySelector('#unpolished')?.remove();
  const infos = reviewInfo(shownTab, w);
  const i = infos.find((x) => x.s.row === row);
  if (!i || !root) return;
  const out = root.querySelector('#drb');
  if (out) {
    out.innerHTML = bytesHtml(i).s;
    out.classList.toggle('over', i.over);
  }
  const ch = root.querySelector('#checks');
  if (ch) ch.innerHTML = checksHtml(i, isLoading(w, row), isLoading(w, row) ? rowLoad(w, row, true) : '').s;
  const revBtn = root.querySelector('[data-act="review"]') as HTMLButtonElement | null;
  const st = i.st!;
  if (revBtn) {
    const stale = st.review !== null && st.reviewedDraft !== value;
    revBtn.disabled = !stale || isLoading(w, row);
  }
  const resBtn = root.querySelector('[data-act="restore"]') as HTMLButtonElement | null;
  if (resBtn) resBtn.disabled = isLoading(w, row) || !canRestoreDraft(st);
  const p = root.querySelector('#pills');
  if (p) p.innerHTML = pills(i, isLoading(w, row), isDraftStale(w, st)).s;
  drawTop(w, infos);
}

/** 걸러 본 학생 안에서 앞뒤로 */
function move(w: Work, d: number): void {
  const infos = reviewInfo(shownTab, w);
  const rows = visible(infos, filter, sort, group).map((i) => i.s.row);
  if (!rows.length) return;
  const at = rows.indexOf(selectedRow(w, infos) ?? -1);
  const next = at < 0 ? rows[0]! : rows[Math.max(0, Math.min(rows.length - 1, at + d))]!;
  update(() => void (w.selected = next));
}

onWorkChange((w, row) => {
  if (!root?.isConnected || w !== shownWork) return;
  const infos = reviewInfo(shownTab, w);
  drawTop(w, infos);
  const sel = selectedRow(w, infos);
  if (row === null) {
    // 전체 초안의 시작·끝: 단추 상태만 맞추면 되므로 글을 치는 중이면 상세는 건드리지 않음
    if (document.activeElement?.id !== 'dr' && document.activeElement?.id !== 'inst') drawDetail(w, infos);
  } else if (sel === row) {
    drawDetail(w, infos);
  }
  drawActions(w, infos);
});

/**
 * 280 체험 화면의 학교급·분량 버튼(소유자가 고른 1안). 설문 올리기 화면과 같은 설정(survey.level·survey.common)을 씀.
 * 분량은 학교급과 상관없이 「1·2학기 합산」이면 1,350~1,650, 아니면 한 학기 675~825바이트
 */
function demoSizeHtml(w: Work): Safe {
  const sv = w.survey;
  if (!sv) return html``;
  const base = baseBytes('subj', w);
  const range = `${toleratedMin(base).toLocaleString('ko-KR')}~${toleratedMax(base).toLocaleString('ko-KR')}바이트`;
  const head = !sv.common ? '한 학기 ' : sv.firstSemester.trim() ? '남은 분량 ' : '';
  const lvBtn = (level: 'middle' | 'high', label: string): Safe => {
    const on_ = (sv.level === 'middle') === (level === 'middle');
    return html`<button type="button" class="${on_ ? 'on' : ''}" data-act="demo-level" data-level="${level}" aria-pressed="${on_ ? 'true' : 'false'}">${label}</button>`;
  };
  return html`<div class="lv-group">
      <span class="lv-cap">학교급</span>
      <div class="lv-seg" role="group" aria-label="학교급">${lvBtn('middle', '중학교')}${lvBtn('high', '고등학교')}</div>
    </div>
    <button type="button" class="lv-tog ${sv.common ? 'on' : ''}" data-act="demo-common" aria-pressed="${sv.common ? 'true' : 'false'}"><span class="sw"></span>1·2학기 합산(통년·공통과목)</button>
    <div class="lv-out"><span class="cap">분량</span><span class="val" id="demoSizeVal">${head}${range}</span></div>
    <p class="lv-note">바꾸면 다음에 만드는 초안부터 이 분량으로 씁니다.</p>`;
}

function drawDemoSize(w: Work, flash: boolean): void {
  const box = root?.querySelector('#demoSize');
  if (!box) return;
  box.innerHTML = demoSizeHtml(w).s;
  if (flash) box.querySelector('#demoSizeVal')?.classList.add('flash');
}

registerScreen({
  id: 'work',
  render(el) {
    root = el;
    const w = (shownWork = work());
    shownTab = tab();
    const first = w.survey?.detected.students[0];
    if (w.selected === null && first) update(() => void (w.selected = first.row));
    el.tabIndex = -1;
    el.innerHTML = html`<div class="work">
      <div class="rv">
        ${isDemo()
          ? html`<div class="demo-bar ${shownTab === 'subj' && w.survey ? 'has-size' : ''}" id="demoBanner" role="status">
              <div class="demo-top">
                <div class="demo-bar-text">
                  <span class="chip demo">체험 중</span>
                  <span>체험 중에는 초안을 <b>${DEMO_DRAFT_LIMIT}명까지만</b> 쓸 수 있으며 내 진짜 작업과 섞이지 않습니다.</span>
                </div>
                <div class="demo-bar-acts">
                  <button type="button" class="btn sm primary" data-act="demo-exit">내 작업으로 돌아가기</button>
                </div>
              </div>
              ${shownTab === 'subj' && w.survey ? html`<div class="lv-row" id="demoSize">${demoSizeHtml(w)}</div>` : ''}
            </div>`
          : ''}
        <div class="title-row">
          <div><h2 class="h1">${subjectName(w.survey?.title ?? '') || copyOf(shownTab).tabName}</h2><p class="sub" id="meta"></p></div>
          <div class="prog" id="prog"></div>
          <div class="title-btns work-save">${driveSave()}${message()}</div>
          <div class="title-btns batch-col${SHOW_BATCH_DRAFT ? '' : ' hide'}" ${SHOW_BATCH_DRAFT ? '' : raw('hidden')}>
            <button type="button" class="btn primary" id="batchBtn" data-act="batch">전체 초안 만들기</button>
            <span class="batch-why" id="batchWhy"></span>
          </div>
        </div>
        <div id="workGate" hidden></div>
        <div class="club-name hide" id="clubName"><label for="clubNameIn">동아리명</label><input class="input" id="clubNameIn" autocomplete="off"><button type="button" class="btn primary" data-act="clubName">정하기</button></div>
        <div class="club-name hide" id="toneNotice" role="status" hidden><span></span><span style="flex:1"></span><button type="button" class="btn" data-act="go-tone">표현 정하기로 가기</button></div>
        <div class="batch-bar hide" id="staleNotice" role="status" hidden><span></span></div>
        <div id="batchLoad" class="batch-bar hide" role="status" aria-live="polite"></div>
        <div class="same" id="same"></div>
        <!-- 걸러 보기·정렬: 왼쪽 목록에서 걸러진 학생은 흐리게 -->
        <div class="work-tools" role="group" aria-label="학생 목록 보기">
          <span class="wt-title">학생 목록<span id="rosterView"></span></span>
          <div class="seg" id="filters" role="group" aria-label="걸러 보기"></div>
          <div class="roster-sort-row">
            <span class="opt-tag">정렬</span>
            <div class="seg sort" id="sort" role="group" aria-label="순서"></div>
          </div>
          <span class="grow"></span>
          <span class="roster-legend" aria-hidden="true"><span><i class="stu-dot dot-must"></i>꼭 고칠 것</span><span><i class="stu-dot dot-should"></i>보면 좋은 것</span><span><i class="stu-dot dot-ok"></i>없음</span><span><i class="stu-dot dot-none"></i>초안 없음</span></span>
        </div>
        <!-- 왼쪽 아주 좁은 학급별 학생 목록(따로 스크롤, 위에 붙음) + 넓은 오른쪽 학생 상세 -->
        <div class="work-stack work-split">
          <aside class="stu-rail" aria-label="학급별 학생 목록">
            <div class="rail-head" id="railHead"></div>
            <div class="roster" id="rows" role="group" aria-label="학생"></div>
          </aside>
          <div class="detail-col">
            <!-- 학생 이동·확인 완료: 학생 상세 바로 위, 페이지를 내려도 화면 위에 붙어 따라옴 -->
            <div class="student-bar" id="actions" role="group" aria-label="학생 이동과 확인"></div>
            <div id="detail"></div>
          </div>
        </div>
      </div>
    </div>`.s;
    // 드라이브(스프레드시트) 저장 단추(설정 「이 작업」과 같은 처리)
    bindArchive(el);
    drawAll(w);

    const kind = shownTab;
    const cur = (): number | null => selectedRow(w, reviewInfo(kind, w));
    on(el, 'click', '#rows [data-row]', (b) => {
      update(() => void (w.selected = Number(b.dataset.row)));
      drawAll(w);
      // 다시 그린 목록에서 누른 학생에 초점을 두어 키보드로 이어서 고를 수 있게
      (root?.querySelector(`#rows [data-row="${b.dataset.row}"]`) as HTMLElement | null)?.focus();
    });
    on(el, 'click', '#pills [data-goto]', () => focusChecks());
    on(el, 'click', '[data-f]', (b) => {
      filter = b.dataset.f as FilterId;
      drawAll(w);
    });
    on(el, 'click', '[data-sort]', (b) => {
      sort = b.dataset.sort as SortId;
      drawAll(w);
    });
    on(el, 'click', '[data-g]', (b) => {
      group = group === b.dataset.g ? null : (b.dataset.g ?? null);
      drawAll(w);
    });
    on(el, 'click', '[data-act="bulk"]', () => {
      const g = groups(reviewInfo(kind, w)).find((x) => x.name === group);
      if (g) void runBulk(kind, w, g.rows, g.name, () => root?.isConnected && w === shownWork && drawTop(w, reviewInfo(kind, w)));
    });
    bindAiGap(el, () => openSettings('ai'), () => drawAll(w));
    on(el, 'click', '[data-act="go-upload"]', () => show('upload'));
    on(el, 'click', '[data-act="acts-ok"]', () => {
      update(() => void (w.activitiesFor = w.survey?.title.trim() ?? ''));
      drawAll(w);
    });
    /** 쓸 AI가 없거나 활동이 다른 과목 것이면 부르지 않고 안내만 보임(학생 상태는 그대로) */
    const blocked = (): boolean => {
      if (!aiGap() && !activityMismatch(w)) return false;
      drawAll(w);
      const gateEl = root?.querySelector('#workGate') as HTMLElement | null;
      gateEl?.scrollIntoView?.({ block: 'center' });
      gateEl?.querySelector<HTMLElement>('button')?.focus();
      return true;
    };
    on(el, 'click', '[data-act="batch"]', () => {
      if (!SHOW_BATCH_DRAFT || blocked()) return;
      const snaps = new Map<number, { beforeDraft: string; beforeLen: number; hadDraft: boolean }>();
      for (const s of w.survey?.detected.students ?? []) {
        const st = w.students[String(s.row)];
        snaps.set(s.row, { beforeDraft: st?.draft ?? '', beforeLen: st?.history?.length ?? 0, hadDraft: !!st?.draft?.trim() });
      }
      void runBatch(kind, w).then(() => {
        let changed = false;
        for (const [row, snap] of snaps) {
          const st = w.students[String(row)];
          if (st && syncHistoryAfterRun(st, { ...snap, request: '' })) changed = true;
        }
        if (changed) {
          update(() => {});
          if (root?.isConnected && w === shownWork) drawDetail(w, reviewInfo(kind, w));
        }
      });
    });
    on(el, 'click', '[data-act="draft"]', () => {
      const row = cur();
      if (row === null || blocked()) return;
      const st = student(w, row);
      const before = { beforeDraft: st.draft, beforeLen: st.history?.length ?? 0, hadDraft: !!st.draft.trim(), request: st.instruction.trim() };
      const p = runDraft(kind, w, row);
      // 입력칸의 지시는 지시 목록에 쌓였으므로 비움
      update(() => clearCommitted(student(w, row)));
      drawAll(w);
      void p.then(() => {
        if (syncHistoryAfterRun(student(w, row), before)) {
          update(() => {});
          if (root?.isConnected && w === shownWork && selectedRow(w, reviewInfo(kind, w)) === row) {
            drawDetail(w, reviewInfo(kind, w));
          }
        }
      });
    });
    on(el, 'click', '[data-inst]', (b) => {
      const row = cur();
      if (row === null) return;
      update(() => void student(w, row).instructions.splice(Number(b.dataset.inst), 1));
      drawAll(w);
    });
    on(el, 'click', '[data-activity]', (b) => {
      const row = cur();
      const act = b.dataset.activity;
      if (row === null || !act) return;
      toggleStudentActivity(w, row, act);
      drawDetail(w, reviewInfo(kind, w));
    });
    on(el, 'click', '[data-act="restore"]', () => {
      const row = cur();
      if (row === null) return;
      restoreDraft(w, row);
      if (root?.isConnected && w === shownWork && selectedRow(w, reviewInfo(kind, w)) === row) {
        drawDetail(w, reviewInfo(kind, w));
      }
    });
    on(el, 'click', '[data-act="review"]', () => {
      const row = cur();
      if (row !== null) void runReview(kind, w, row);
    });
    on(el, 'click', '[data-act="prev"]', () => (move(w, -1), drawAll(w)));
    on(el, 'click', '[data-act="next"]', () => (move(w, 1), drawAll(w)));
    on(el, 'click', '[data-act="seen"]', () => {
      const row = cur();
      if (row === null || isLoading(w, row)) return;
      const st = student(w, row);
      const was = st.seen === true;
      // 초안이 없는 학생은 확인 완료를 켤 수 없음(이미 켜져 있으면 끄기만)
      if (!was && !st.draft) return;
      update(() => {
        if (was) delete st.seen;
        else st.seen = true;
      });
      drawAll(w);
    });
    on(el, 'click', '[data-act="plain-word"]', (b) => {
      const row = cur();
      const mask = b.dataset.mask ?? '';
      if (row === null || !mask || isLoading(w, row)) return;
      update(() => void confirmPlainWord(w, row, mask));
      drawAll(w);
    });
    on(el, 'click', '[data-act="go-export"]', () => show('export'));
    on(el, 'click', '[data-act="demo-exit"]', (b) => {
      exitDemoToPreviousJob(b, show);
    });
    // 280 체험 화면 분량 버튼: 설문 올리기 화면과 같은 설정을 바꾸고, 분량 표시·초안 바이트 한도를 다시 그림
    on(el, 'click', '[data-act="demo-level"]', (b) => {
      const level = b.dataset.level === 'high' ? 'high' : 'middle';
      if (!w.survey || w.survey.level === level) return;
      update(() => void (w.survey && (w.survey.level = level)));
      drawDemoSize(w, true);
      drawAll(w);
    });
    on(el, 'click', '[data-act="demo-common"]', () => {
      if (!w.survey) return;
      update(() => void (w.survey && (w.survey.common = !w.survey.common)));
      drawDemoSize(w, true);
      drawAll(w);
    });
    on(el, 'click', '[data-act="go-tone"]', () => {
      if (canOpen('toneCheck')) show('toneCheck');
      else if (canOpen('pairs')) show('pairs');
      else show('cup');
    });
    on(el, 'click', '[data-act="clubName"]', () => {
      const v = (el.querySelector('#clubNameIn') as HTMLInputElement).value.trim();
      if (!v) return void (el.querySelector('#clubNameIn') as HTMLInputElement).focus();
      update(() => void (w.survey && (w.survey.title = v)));
      (el.querySelector('.title-row .h1') as HTMLElement).textContent = v;
      drawAll(w);
    });
    // 파일·드라이브 저장은 설정의 「이 작업」 칸으로 모음
    on<InputEvent>(el, 'input', '#dr', (ta) => {
      const row = cur();
      if (row !== null) onDraftInput(w, row, (ta as HTMLTextAreaElement).value);
      fitText(ta as HTMLTextAreaElement);
    });
    on(el, 'input', '#inst', (inp) => {
      const row = cur();
      if (row !== null) update(() => void (student(w, row).instruction = (inp as HTMLInputElement).value));
    });
    // 글을 치는 중이 아닐 때 ← → 로 앞뒤 학생
    el.addEventListener('keydown', (e) => {
      if ((e.target as Element | null)?.closest?.('input,textarea,select')) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      move(w, e.key === 'ArrowLeft' ? -1 : 1);
      drawAll(w);
    });
  },
});
