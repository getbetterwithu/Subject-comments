/** 설문 올리기 화면 (Opus A 담당). 규칙은 docs/UI.md */
import type { SurveySlice, Tab } from '../../types';
import { registerScreen, refresh, show, nextStep, setStepNext, refreshNav, type StepNext } from '../router';
import { html, on, raw, pickFile, flash, isBusy, setBusy, pressTwice, download, ICON, type Safe } from '../ui';
import { state, update, work, tab, hasDrafts, exportJson, clearAll } from '../store';
import { setActivities } from '../workLogic';
import { settings } from '../settings';
import { parseSurveyFile, detectSurvey } from '../../survey';
import { byteLimit, niceBytes } from '../../rules/check';
import { ai } from '../ai';
import {
  guessTitle, changeRole, needsCheck, roleChoiceOf, ROLE_CHOICES, ROLE_LABEL,
  pickDuplicate, timestampOf, answerPreview, type RoleChoice,
} from './upload.logic';

const ACCEPT = '.xlsx,.xls,.csv';
const OK_FILE = /\.(xlsx|xls|csv)$/i;

/** 문항 평균 길이(빈 답 제외) */
function avgLen(values: string[]): number {
  const xs = values.map((v) => v.trim()).filter(Boolean);
  if (!xs.length) return 0;
  return Math.round(xs.reduce((n, v) => n + [...v].length, 0) / xs.length);
}

export async function takeFile(file: File, t: Tab): Promise<void> {
  const key = `upload:${t}`;
  if (isBusy(key)) return;
  setBusy(key, true);
  refresh();
  try {
    const table = parseSurveyFile(await file.arrayBuffer());
    let detected = detectSurvey(table);
    if (!detected.questions.length || !detected.students.length) throw new Error('empty');
    // 코드가 확신하지 못한 칸만 AI에 물어 바꿔 끼움. 못 쓰면 코드 판별 그대로(선생님이 표에서 정함)
    try {
      detected = await ai().columnRoles({ table, detected });
    } catch {
      /* 키 없음 등 */
    }
    const slice: SurveySlice = {
      fileName: file.name,
      table,
      detected,
      useQuestions: detected.questions.map((q) => q.no),
      title: guessTitle(file.name),
      common: false,
      firstSemester: '',
    };
    update((_w, s) => {
      // 새 설문이면 그 뒤 단계 결과는 맞지 않으므로 비움.
      // 작업 객체를 새로 만들어, 옛 설문으로 돌던 초안 만들기가 끝나도 새 설문 학생에 끼어들지 않게 함
      s.works[t] = { ...s.works[t], survey: slice, cup: null, expr: null, students: {}, selected: null };
      // 수업 활동 목록이 비어 있으면 기본 활동을 미리 채움(✕로 지우거나 직접 추가). 이미 있는 목록은 그대로
      if (!s.works[t].activities?.length) s.works[t].activities = [...ACTIVITY_PRESETS];
    });
    upError[t] = '';
  } catch {
    upError[t] = '읽을 수 없는 파일입니다';
  } finally {
    setBusy(key, false);
    if (state().tab === t && state().screen === 'upload') refresh();
  }
}

/** 수업 활동 기본 목록(소유자 지정). 학생별로 체크한 활동만 초안에 쓰임 */
export const ACTIVITY_PRESETS: readonly string[] = ['발표', '보고서 제출', '구술 수행평가', '인터뷰', '동료평가', '친구에게 설명하기', '교사에게 설명하기', '문제 만들기'];

const upError: Record<Tab, string> = { subj: '', club: '' };
/** 끌어다 놓기 안내(여러 파일 중 첫 번째만 썼음 등) */
const upNote: Record<Tab, string> = { subj: '', club: '' };
/** 초안이 있는데 다른 파일을 놓았을 때: 「초안 지우고 다른 파일」로 확인받기 전까지 기다리는 파일 */
const pendingDrop: Record<Tab, File | null> = { subj: null, club: null };

export const BAD_FILE_MESSAGE = '.xlsx · .xls · .csv 파일만 올릴 수 있습니다';

/** 메시지 줄(오류·안내·놓은 파일 확인) */
function dropMessages(t: Tab): Safe {
  const p = pendingDrop[t];
  return html`${upError[t] ? html`<p class="err" role="alert">${upError[t]}</p>` : ''}${
    upNote[t] ? html`<p class="up-note" role="status">${upNote[t]}</p>` : ''
  }${p
    ? html`<div class="up-confirm" role="alert"><span>「${p.name}」로 바꾸면 지금 초안·월드컵 결과가 지워집니다.</span><span class="grow"></span><button type="button" class="btn" data-act="dropCancel">취소</button><button type="button" class="btn danger" data-act="dropConfirm">초안 지우고 다른 파일</button></div>`
    : ''}`;
}

/**
 * 놓은 파일 처리(과목·동아리 탭 같음). 형식이 아니면 안내, 여러 개면 첫 번째만 쓰고 알림,
 * 초안이 있으면 「다른 파일 올리기」와 같이 확인을 거침(바로 바꾸지 않음)
 */
export function dropFiles(files: ArrayLike<File> | null | undefined, t: Tab): void {
  const list = files ? Array.from(files) : [];
  if (!list.length) return;
  const f = list[0]!;
  upError[t] = '';
  upNote[t] = list.length > 1 ? `파일 ${list.length}개 가운데 첫 번째(${f.name})만 올립니다` : '';
  if (!OK_FILE.test(f.name)) {
    upNote[t] = '';
    upError[t] = `${BAD_FILE_MESSAGE} (놓은 파일: ${f.name})`;
    pendingDrop[t] = null;
    if (state().tab === t && state().screen === 'upload') refresh();
    return;
  }
  if (hasDrafts(t)) {
    pendingDrop[t] = f;
    if (state().tab === t && state().screen === 'upload') refresh();
    return;
  }
  pendingDrop[t] = null;
  void takeFile(f, t);
}

/* ───── 앱 어디서든 파일을 놓아도 페이지가 바뀌지 않게, 설문 올리기 화면은 전체가 놓는 자리 ───── */
let dragDepth = 0;
const hasFiles = (e: DragEvent): boolean => !!e.dataTransfer && Array.from(e.dataTransfer.types ?? []).includes('Files');

function overlay(show: boolean): void {
  let el = document.getElementById('dropOverlay');
  if (!show) {
    el?.remove();
    document.body.classList.remove('file-dragging');
    return;
  }
  if (!el) {
    el = document.createElement('div');
    el.id = 'dropOverlay';
    el.className = 'drop-overlay';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.innerHTML = html`<div class="drop-overlay-box"><div class="drop-title">여기에 놓으면 설문을 올립니다</div><div class="drop-sub">.xlsx · .xls · .csv</div></div>`.s;
    document.body.append(el);
  }
  document.body.classList.add('file-dragging');
}

let dropInstalled = false;
/** 문서 전체의 끌어다 놓기 처리(한 번만 걸림) */
export function installFileDrop(): void {
  if (dropInstalled || typeof document === 'undefined') return;
  dropInstalled = true;
  const onUpload = (): boolean => state().screen === 'upload';
  document.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth++;
    if (onUpload()) overlay(true);
  });
  document.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    // 기본 동작(브라우저가 파일을 열어 앱을 벗어남)을 늘 막음
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = onUpload() ? 'copy' : 'none';
  });
  document.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) overlay(false);
  });
  document.addEventListener('dragend', () => {
    dragDepth = 0;
    overlay(false);
  });
  document.addEventListener('drop', (e) => {
    if (!e.dataTransfer || !(e.dataTransfer.files?.length || hasFiles(e))) return;
    e.preventDefault();
    dragDepth = 0;
    overlay(false);
    if (onUpload()) dropFiles(e.dataTransfer.files, tab());
  });
}
installFileDrop();

function emptyView(t: Tab): Safe {
  return html`<button type="button" class="drop drop-empty" data-act="pick">
      <div class="drop-title">설문 결과 파일 선택</div>
      <div class="drop-sub">.xlsx · .xls · .csv · 파일을 화면 어디에나 끌어다 놓아도 됩니다</div>
    </button>
    ${dropMessages(t)}`;
}

function limitChip(sv: SurveySlice, t: Tab): Safe {
  if (t === 'club') return html`<span class="chip line">${byteLimit('club').toLocaleString('ko-KR')}바이트</span>`;
  if (!sv.common) return html`<span class="chip line">${byteLimit('subject').toLocaleString('ko-KR')}바이트</span>`;
  const left = byteLimit('commonSubject', sv.firstSemester);
  return sv.firstSemester.trim()
    ? html`<span class="chip acc">남은 한도 ${left.toLocaleString('ko-KR')}바이트</span>`
    : html`<span class="chip line">공통과목 1·2 합산 1,500바이트</span>`;
}

/** 초안이 있을 때 고른 역할: 한 번 더 눌러야 바뀜(초안이 옛 칸 역할로 만들어졌으므로) */
const pendingRole: Record<Tab, { col: number; choice: RoleChoice } | null> = { subj: null, club: null };

function roleSelect(sv: SurveySlice, col: number, title: string, cur: RoleChoice | null, wait: RoleChoice | null): Safe {
  const shown = wait ?? cur;
  const opts = ROLE_CHOICES.map((r) => html`<option value="${r}" ${r === shown ? raw('selected') : ''}>${ROLE_LABEL[r]}</option>`);
  const unset = shown === null ? html`<option value="" selected disabled>확인 필요</option>` : '';
  return html`<select class="select" data-col="${col}" aria-label="${title} 역할">${unset}${opts}</select>${
    wait ? html` <button type="button" class="btn" data-act="applyRole">초안 두고 역할 바꾸기</button>` : ''
  }`;
}

/** 칸 역할 표: 칸마다 번호·제목·평균 길이·역할. 확인할 칸과 AI가 정한 칸을 표시 */
function roleTable(sv: SurveySlice, t: Tab): Safe {
  const pend = pendingRole[t];
  const { detected, table } = sv;
  const rows = detected.columns.map((c) => {
    const cur = roleChoiceOf(c, sv);
    const isQ = cur === 'question' || cur === 'choice';
    const q = isQ ? detected.questions.find((x) => x.col === c.col) : undefined;
    let lenCell: Safe = html`<td></td>`;
    if (q) {
      const len = avgLen(table.rows.map((r) => r[q.col] ?? ''));
      lenCell = q.short || q.choice
        ? html`<td style="color:var(--muted)">짧은 답</td>`
        : html`<td><span class="meter"><i style="width:${Math.min(100, len)}%"></i></span> <span class="qlen">${len}자</span></td>`;
    }
    const marks = [
      needsCheck(c) ? html` <span class="chip warn">확인 필요</span>` : '',
      c.source === 'ai' ? html` <span class="chip line">AI 판단</span>` : '',
    ];
    return html`<tr class="${cur === 'exclude' ? 'off' : ''}" data-row-col="${c.col}"><td class="qn">${c.no ?? '—'}</td><td>${c.title || '(제목 없음)'}${marks}</td>${lenCell}<td>${roleSelect(sv, c.col, c.title, cur, pend?.col === c.col ? pend.choice : null)}</td></tr>`;
  });
  return html`<div class="qwrap"><table class="qtable"><tr><th>번호</th><th>칸</th><th>평균 길이</th><th>역할</th></tr>${rows}</table></div>`;
}

/** 같은 학번 고르기 칸(칸 표 옆) */
function dupPanel(sv: SurveySlice): Safe {
  const dups = sv.detected.duplicates ?? [];
  if (!dups.length) return html``;
  const items = dups.map((g) => {
    const name = g.candidates.find((c) => c.name)?.name ?? '';
    const head = name ? `${g.studentId} ${name}` : g.studentId;
    const opts = g.candidates.map((c, idx) => {
      const picked = c.row === g.pickedRow;
      const ts = timestampOf(sv, c.row);
      const { preview, chars } = answerPreview(sv, c);
      const meta = [`${idx + 1}번째`, ts, chars ? `${chars.toLocaleString('ko-KR')}자` : '답 없음'].filter(Boolean).join(' · ');
      return html`<button type="button" class="dup-opt ${picked ? 'on' : ''}" data-dup-id="${g.studentId}" data-dup-row="${c.row}" aria-pressed="${picked ? 'true' : 'false'}">
        <span class="dup-meta">${meta}</span>
        ${preview ? html`<span class="dup-ans">${preview}</span>` : ''}
      </button>`;
    });
    return html`<div class="dup-grp" data-dup-group="${g.studentId}">
      <div class="dup-head"><span class="em-stu">${head}</span><span class="opt-tag">${g.candidates.length}건</span></div>
      <div class="dup-opts">${opts}</div>
    </div>`;
  });
  return html`<aside class="dup-panel" aria-label="같은 학번">
    <div class="label"><span class="chip warn">같은 학번 ${dups.length}명</span></div>
    ${items}
  </aside>`;
}

/** 수업 활동 칸(목록 한 번 입력, 학생별 참여는 작업 표에서 체크) */
function activityCard(acts: string[]): Safe {
  return html`<div class="up-card soft" id="actCard">
    <div class="label">수업 활동 <span class="new-tag">새 기능</span></div>
    ${acts.length
      ? html`<div class="act-chips">${acts.map(
          (a) => html`<span class="act-chip">${a}<button type="button" data-act-del="${a}" aria-label="${a} 삭제">${raw(ICON.x)}</button></span>`,
        )}</div>`
      : html`<p class="up-hint" style="margin:0">발표·보고서·구술·인터뷰처럼 수업에서 한 활동을 입력해 주세요.</p>`}
    <div class="act-add"><input class="input" id="actIn" aria-label="수업 활동" placeholder="예: 모둠 발표" autocomplete="off"><button type="button" class="btn" data-act="actAdd">추가</button></div>
    <p class="up-hint">학생별 참여는 작업 표에서 체크하며, 입력한 활동 이름만 초안에 쓰입니다.</p>
  </div>`;
}

/** 머리 줄 「다음 단계: 역량 월드컵」의 켜짐·까닭·설명 */
function uploadNext(t: Tab): StepNext {
  const sv = work().survey;
  const name = t === 'club' ? '동아리명' : '과목명';
  if (isBusy(`upload:${t}`)) return { why: '설문을 읽고 있습니다' };
  if (!sv) return { why: '설문 파일을 올려 주세요' };
  if (!sv.useQuestions.length) return { why: '사용할 문항을 하나 이상 선택해 주세요' };
  if (!sv.title.trim()) return { why: `${name}을 입력해 주세요` };
  return { note: `선택한 문항 ${sv.useQuestions.length}개에서 AI가 역량 후보를 찾습니다` };
}

/** 탭별 학생 수(지우기 대상 표기) */
const countOf = (t: Tab): number => state().works[t].survey?.detected.students.length ?? 0;

function loadedView(sv: SurveySlice, t: Tab, mask: boolean, acts: string[]): Safe {
  const d = sv.detected;
  const idText = d.missingIdentity ? html`<span style="color:var(--warn);font-weight:700">학번·이름 칸 없음</span>` : '학번·이름 칸 찾음';
  const used = sv.useQuestions.length;
  const hasDup = (d.duplicates?.length ?? 0) > 0;
  const main = hasDup
    ? html`<div class="grid2 cupl dup-layout">${roleTable(sv, t)}${dupPanel(sv)}</div>`
    : roleTable(sv, t);
  const name = t === 'club' ? '동아리명' : '과목명';
  return html`${dropMessages(t)}<div class="up2">
      <div class="up-card">
        <div class="drop" style="margin-bottom:16px">
          <div style="flex:1;min-width:200px">
            <div class="drop-title file-name">${sv.fileName}</div>
            <div class="drop-meta">응답 ${d.students.length}명 · 문항 ${d.columns.filter((c) => c.no !== undefined).length}개 · ${idText}</div>
          </div>
          <button type="button" class="btn" data-act="other">다른 파일 올리기</button>
        </div>
        <div class="label">사용할 문항 선택 <span style="font-weight:600">초안의 근거로 쓸 문항만 「사용」으로 둡니다</span></div>
        ${main}
      </div>
      <aside class="up2-side">
        <div class="up-card">
          <div class="label">기록 정보</div>
          <div class="stack">
            <input class="input" data-act="title" value="${sv.title}" aria-label="${name}" placeholder="${name}">
            <div class="row">${t === 'subj'
              ? html`<button type="button" class="toggle ${sv.common ? 'on' : ''}" data-act="common" aria-pressed="${sv.common}"><span class="sw"></span>공통과목</button>`
              : ''}<span style="flex:1"></span><span id="limitChip">${limitChip(sv, t)}</span></div>
            ${t === 'subj' && sv.common
              ? html`<div class="card" style="padding:0;border:0"><div class="label" style="margin-bottom:4px">1학기 세특<span class="opt-tag">선택 · ${niceBytes(sv.firstSemester).toLocaleString('ko-KR')}바이트</span></div><textarea class="big" data-act="first" aria-label="1학기 세특" placeholder="붙여 넣으면 남은 분량을 계산합니다">${sv.firstSemester}</textarea></div>`
              : ''}
          </div>
        </div>
        ${activityCard(acts)}
        <div class="up-card">
          <div class="label">개인정보</div>
          <button type="button" class="toggle ${mask ? 'on' : ''}" data-act="mask" aria-pressed="${mask}"><span class="sw"></span>AI에 보낼 때 학번·이름 가리기</button>
          ${hasDrafts(t) ? html`<div class="row" style="margin-top:16px"><button type="button" class="btn" data-act="backup">파일로 저장</button></div>` : ''}
        </div>
        <div class="up-card up-danger">
          <div class="label">이 브라우저 정리</div>
          <p class="up-hint" style="margin:0 0 12px">드라이브 사본은 남습니다.</p>
          <div class="row"><div style="flex:1"><b>저장된 작업 전체</b><p class="up-hint" style="margin:0">과목 세특 ${countOf('subj')}명 · 동아리 ${countOf('club')}명</p></div>
          <button type="button" class="btn danger" data-act="clearAll">작업 모두 지우기</button></div>
          <p class="err up-clear-err" role="alert"></p>
        </div>
      </aside>
    </div>`;
}

registerScreen({
  id: 'upload',
  render(root) {
    root.classList.add('body');
    const t = tab();
    const w = work();
    const loading = isBusy(`upload:${t}`);
    const body = loading
      ? html`<div class="ai-load" role="status" aria-live="polite"><span class="ai-dots"><i></i><i></i><i></i></span><span>설문을 읽고 있어요</span><span class="ai-bar indet"><i></i></span></div>`
      : w.survey
        ? loadedView(w.survey, t, w.mask, w.activities ?? [])
        : emptyView(t);
    root.innerHTML = html`<h2 class="h2">설문 올리기</h2>${body}`.s;
    setStepNext(uploadNext(t));

    const addActivity = (): void => {
      const input = root.querySelector('#actIn') as HTMLInputElement | null;
      const v = input?.value.trim() ?? '';
      if (!v) return;
      setActivities(work(), [...(work().activities ?? []), v]);
      refresh();
      (document.querySelector('#actIn') as HTMLInputElement | null)?.focus();
    };
    on(root, 'click', '[data-act-del]', (el) => {
      const name = el.dataset.actDel ?? '';
      setActivities(work(), (work().activities ?? []).filter((a) => a !== name));
      refresh();
    });
    on(root, 'keydown', '#actIn', (_el, ev) => {
      const e = ev as KeyboardEvent;
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        addActivity();
      }
    });

    const choose = async (): Promise<void> => {
      const f = await pickFile(ACCEPT);
      if (f) await takeFile(f, t);
    };

    on(root, 'click', '[data-act]', (el) => {
      const act = el.dataset.act;
      if (act === 'pick') {
        upNote[t] = '';
        void choose();
      } else if (act === 'dropConfirm') {
        const f = pendingDrop[t];
        pendingDrop[t] = null;
        if (f) void takeFile(f, t);
      } else if (act === 'dropCancel') {
        pendingDrop[t] = null;
        upNote[t] = '';
        refresh();
      }
      else if (act === 'actAdd') addActivity();
      else if (act === 'clearAll') {
        // 되돌릴 수 없으므로 한 번 더 눌러야 지움
        // 과목·동아리 두 탭의 작업을 함께 지움(작업 관리 시트와 같은 동작·이름). 되돌릴 수 없어 두 번 눌러야 함
        if (!pressTwice(el, '작업 삭제 확인')) return;
        // 지우는 동안 버튼을 잠그고, 실패하면 작업 관리 시트와 같은 안내를 보임
        el.setAttribute('disabled', '');
        void clearAll(settings().maskDefault)
          .then(() => show('upload'))
          .catch(() => {
            const msg = root.querySelector('.up-clear-err');
            if (msg) msg.textContent = '저장된 작업을 지우지 못했습니다. 다시 시도하세요.';
            el.removeAttribute('disabled');
          });
      }
      else if (act === 'applyRole') {
        const p = pendingRole[t];
        pendingRole[t] = null;
        if (p) update((x) => void (x.survey && (x.survey = changeRole(x.survey, p.col, p.choice))));
        refresh();
      }
      else if (act === 'backup') download('세특_작업.json', new Blob([exportJson()], { type: 'application/json' }));
      else if (act === 'other') {
        // 초안이 있으면 한 번 더 눌러야 다른 파일로 바꿈(월드컵·표현 월드컵·초안이 지워지므로)
        if (hasDrafts(t) && !pressTwice(el, '초안 지우고 다른 파일')) return;
        upError[t] = '';
        void choose();
      } else if (act === 'mask') {
        update((x) => void (x.mask = !x.mask));
        refresh();
      } else if (act === 'common') {
        update((x) => void (x.survey && (x.survey.common = !x.survey.common)));
        refresh();
      }
    });

    on(root, 'click', '[data-dup-row]', (el) => {
      const id = el.dataset.dupId;
      const row = Number(el.dataset.dupRow);
      if (!id || Number.isNaN(row) || el.getAttribute('aria-pressed') === 'true') return;
      // 초안이 있으면 한 번 더 눌러야 바뀜(고르지 않은 응답의 초안은 작업 표·엑셀에서 빠지므로)
      if (hasDrafts(t) && !el.dataset.armed) {
        const meta = el.querySelector('.dup-meta');
        if (!meta) return;
        const before = meta.textContent ?? '';
        el.dataset.armed = '1';
        meta.textContent = '초안 두고 이 응답 쓰기';
        setTimeout(() => {
          if (!el.dataset.armed) return;
          delete el.dataset.armed;
          meta.textContent = before;
        }, 3000);
        return;
      }
      delete el.dataset.armed;
      update((x) => void (x.survey && (x.survey = pickDuplicate(x.survey, id, row))));
      refresh();
    });

    on(root, 'change', 'select[data-col]', (el) => {
      const col = Number(el.dataset.col);
      const choice = (el as HTMLSelectElement).value as RoleChoice;
      if (!ROLE_CHOICES.includes(choice)) return;
      if (hasDrafts(t)) {
        pendingRole[t] = { col, choice };
        refresh();
        return;
      }
      pendingRole[t] = null;
      update((x) => void (x.survey && (x.survey = changeRole(x.survey, col, choice))));
      refresh();
    });

    on(root, 'input', '[data-act=title]', (el) => {
      const v = (el as HTMLInputElement).value;
      update((x) => void (x.survey && (x.survey.title = v)));
      // 머리 줄의 「다음 단계」 켜짐·까닭만 고침(입력칸은 다시 그리지 않음)
      refreshNav(uploadNext(t));
    });

    on(root, 'input', '[data-act=first]', (el) => {
      const v = (el as HTMLTextAreaElement).value;
      update((x) => void (x.survey && (x.survey.firstSemester = v)));
      // 남은 한도·바이트만 고쳐 그림(입력 중 다시 그리면 커서가 튐)
      const sv = work().survey;
      if (!sv) return;
      const tag = root.querySelector('.up-card .opt-tag');
      if (tag) tag.textContent = `선택 · ${niceBytes(sv.firstSemester).toLocaleString('ko-KR')}바이트`;
      const chip = root.querySelector('#limitChip');
      if (chip) chip.innerHTML = limitChip(sv, t).s;
    });

    // 끌어다 놓기: 문서 전체에 걸려 있음(installFileDrop). 이 화면에서 놓으면 dropFiles
  },
});
