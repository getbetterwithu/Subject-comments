/** 설문 올리기 화면 (Opus A 담당). 규칙은 docs/UI.md */
import type { SurveySlice, Tab, ToneWork, Work } from '../../types';
import { copyOf } from '../copy';
import { registerScreen, refresh, show, nextStep, setStepNext, refreshNav, type StepNext } from '../router';
import { fitText, html, on, raw, pickFile, flash, CONFIRM_MS, isBusy, setBusy, pressTwice, aiLoad, ICON, type Safe } from '../ui';
import { cleanNames, state, update, work, tab, hasDrafts } from '../store';
import { setActivities, setActivityCommon, commonActivities, ACTIVITY_PRESET_DATA, CLUB_ACTIVITY_PRESET_DATA, activityPresetData } from '../workLogic';
import { parseSurveyFile, detectSurvey, type SheetTable } from '../../survey';
import { driveAvailable } from '../../drive/config';
import { readSheetResponses } from '../driveFlow';
import { createJob, currentJob, isDemo, readSavedForms } from '../jobs';
import { byteLimit, niceBytes, toleratedMax, toleratedMin } from '../../rules/check';
import { subjectName } from '../../forms/templates';
import { ai } from '../ai';
import {
  guessTitle, matchSurveyTemplate, extractActivityNamesFromQuestions, applyTemplateChoiceKinds, changeRole, needsCheck, roleChoiceOf, ROLE_CHOICES, ROLE_LABEL,
  pickDuplicate, timestampOf, answerPreview, shownFileName, type RoleChoice,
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
  await takeTable(async () => ({ name: file.name, table: parseSurveyFile(await file.arrayBuffer()) }), t, '읽을 수 없는 파일입니다');
}

/**
 * 구글 응답 시트 주소로 올리기. 단추를 누른 그 자리에서 불러야 구글 로그인 창이 막히지 않음.
 * 읽은 표는 파일과 같은 길로 들어감
 */
export async function takeSheet(address: string, t: Tab, read: (a: string) => Promise<{ name: string; table: SheetTable }> = (a) => readSheetResponses(a)): Promise<void> {
  sheetUrl[t] = address.trim();
  await takeTable(() => read(address), t, null);
}

/** 읽은 표를 작업에 넣음(파일·시트 공통). failText가 null이면 읽기 오류의 한 줄을 그대로 보임 */
async function takeTable(load: () => Promise<{ name: string; table: SheetTable }>, t: Tab, failText: string | null): Promise<void> {
  const key = `upload:${t}`;
  if (isBusy(key)) return;
  // 파일을 올린 작업. 읽는 동안 다른 작업을 열어도 여기에 넣음
  let curState = state();
  const fromDemo = currentJob()?.kind === 'demo';
  setBusy(key, true);
  refresh();
  let stage: 'read' | 'detect' = 'read';
  try {
    const { name: fileName, table } = await load();
    stage = 'detect';
    const otherForms = await readSavedForms();
    const knownForms = [...(curState.forms ?? []), ...otherForms];
    const madeHere = knownForms.flatMap((f) => f.template.items.flatMap((it) => [...(it.choice ? [it.choice.question] : []), it.write.question]));
    let detected = detectSurvey(table, undefined, madeHere);
    if (!detected.questions.length || !detected.students.length) throw new Error('empty');
    const tplMatch = matchSurveyTemplate(detected.questions, knownForms, curState.formId);
    if (tplMatch?.choiceMap.size) {
      detected = applyTemplateChoiceKinds(table, detected, tplMatch.choiceMap);
    }
    // 코드가 확신하지 못한 칸만 AI에 물어 바꿔 끼움. 못 쓰면 코드 판별 그대로(선생님이 표에서 정함)
    try {
      detected = await ai().columnRoles({ table, detected });
    } catch {
      /* 키 없음 등 */
    }
    // 체험 자료에 진짜 응답을 덮어 넣지 않음. 체험은 그대로 두고 새 작업에 넣음
    if (fromDemo) {
      await createJob({ subject: tplMatch?.subject });
      curState = state();
      curState.screen = 'upload';
      upNote[t] = '체험은 「작업 목록」에 그대로 두고, 새 작업에 응답을 올렸습니다.';
    }
    const prevWork = curState.works[t];
    const titleFromFile = (questions: typeof detected.questions, name: string): string =>
      matchSurveyTemplate(questions, knownForms, curState.formId)?.subject || guessTitle(name.replace(/\s*\(구글 시트\)$/, ''));
    const inferredTitle = tplMatch?.subject || guessTitle(fileName.replace(/\s*\(구글 시트\)$/, ''));
    const editedTitle =
      editedTitleFor[t] && editedTitleFor[t] === prevWork.survey && prevWork.survey.title.trim()
        ? prevWork.survey.title.trim()
        : '';
    // 작업군48 딥시크 검토: 과목이 바뀌었는지는 선생님이 고친 제목이 아니라 앞 파일과 새 파일에서 읽은 과목으로 판단.
    // 선생님이 제목을 고치지 않았으면 예전처럼 지금 제목과 비교(내부 저장·비교는 원 열쇠 기준)
    const prevBasis = prevWork.survey ? (editedTitle ? titleFromFile(prevWork.survey.detected.questions, prevWork.survey.fileName) : prevWork.survey.title.trim()) : '';
    const otherSubject = !!prevWork.survey && (subjectName(prevBasis) !== subjectName(inferredTitle) || (!inferredTitle && prevWork.survey.fileName !== fileName));
    // 과목이 바뀌면 앞 과목에서 고친 제목은 따라오지 않음
    const teacherKeptTitle = otherSubject ? '' : editedTitle;
    const slice: SurveySlice = {
      fileName,
      table,
      detected,
      useQuestions: detected.questions.map((q) => q.no),
      title: teacherKeptTitle || inferredTitle,
      common: false,
      firstSemester: '',
      // 280: 새로 올린 설문은 중학교가 기본(학교급은 분량에 영향 없음). 같은 탭에서 교사가 바꿔 둔 학교급은 이어 씀
      level: prevWork.survey?.level ?? 'middle',
    };
    editedTitleFor[t] = null;
    update(() => {
      const s = curState;
      const prev = s.works[t];
      const prevTitle = prev.survey?.title.trim() ?? '';
      const nextTitle = slice.title.trim();
      const sameSubject = !!prevTitle && !!nextTitle && subjectName(prevTitle) === subjectName(nextTitle);
      const prevApplied = prev.pairs?.applied;
      pendingTone[t] = sameSubject && prev.pairs && prevApplied
        ? { title: nextTitle, toneWork: structuredClone({ ...prev.pairs, decision: prevApplied, confirmed: true, applied: prevApplied }), forSurvey: slice }
        : null;
      pendingRole[t] = null;
      // 새 설문이면 그 뒤 단계 결과(역량·문장 고르기·말투·초안)는 비움(기본은 새로 고르기).
      // 작업 객체를 새로 만들어, 옛 설문으로 돌던 초안 만들기가 끝나도 새 설문 학생에 끼어들지 않게 함
      const next: Work = { ...prev, survey: slice, cup: null, expr: null, styleGuide: '', students: {}, selected: null };
      delete next.pairs;
      s.works[t] = next;
      // 과목(또는 제목을 모르는 채 응답 파일)이 바뀌었으면 앞 과목의 활동 선택을 비우고 새 과목 것만 남김
      // (진로 응답 뒤에 한문 응답을 올려도 진로 활동이 「모든 학생 공통」으로 남지 않게). 같은 과목이면 고친 목록을 그대로 둠
      // 수업 활동 목록이 비어 있으면 기본 활동을 미리 채움(✕로 지우거나 직접 추가). 같은 과목의 목록은 그대로
      // 「모든 학생 공통」 기본값도 기본 목록 데이터대로 함께 채움
      if (otherSubject || !s.works[t].activities?.length) {
        const presetData = activityPresetData(t);
        s.works[t].activities = presetData.map((p) => p.name);
        s.works[t].commonActivities = presetData.filter((p) => p.common).map((p) => p.name);
      }
      // 설문을 만들 때 고른 활동 또는 문항 제목(「… 활동에서 …」)에서 뽑은 활동을 목록 뒤에 더함(겹치는 이름은 제외).
      // 접수43: 새로 더한 활동은 「모든 학생 공통」이 켜진 채 들어옴(이미 있던 활동의 공통 여부는 그대로)
      if (t === 'subj') {
        const extraActs = tplMatch?.activities.length ? tplMatch.activities : extractActivityNamesFromQuestions(detected.questions, detected);
        if (extraActs.length) {
          const w = s.works[t];
          const before = new Set(w.activities ?? []);
          const common = commonActivities(w, t);
          w.activities = cleanNames([...(w.activities ?? []), ...extraActs]);
          const added = w.activities.filter((a) => !before.has(a));
          w.commonActivities = w.activities.filter((a) => common.includes(a) || added.includes(a));
        }
      }
      // 이 활동 목록이 어느 과목 응답으로 맞춘 것인지 남김(초안 만들기 직전 검사)
      s.works[t].activitiesFor = nextTitle;
    });
    upError[t] = '';
  } catch (e) {
    upError[t] =
      failText ?? (stage === 'read' && e instanceof Error && e.message ? e.message : '시트에서 학생 응답을 찾지 못했습니다. 응답 시트 주소가 맞는지 확인해 주세요.');
  } finally {
    setBusy(key, false);
    if (state().tab === t && state().screen === 'upload') refresh();
  }
}

/** 수업 활동 기본 목록(소유자 지정, 데이터는 workLogic의 ACTIVITY_PRESET_DATA). 학생별로 체크한 활동만 초안에 쓰임 */
export const ACTIVITY_PRESETS: readonly string[] = ACTIVITY_PRESET_DATA.map((p) => p.name);
/** 동아리 활동 기본 목록(동아리 탭 전용, 데이터는 workLogic의 CLUB_ACTIVITY_PRESET_DATA) */
export const CLUB_ACTIVITY_PRESETS: readonly string[] = CLUB_ACTIVITY_PRESET_DATA.map((p) => p.name);
export const activityPresetsFor = (t: Tab): readonly string[] => (t === 'club' ? CLUB_ACTIVITY_PRESETS : ACTIVITY_PRESETS);

const upError: Record<Tab, string> = { subj: '', club: '' };
/** 끌어다 놓기 안내(여러 파일 중 첫 번째만 썼음 등) */
const upNote: Record<Tab, string> = { subj: '', club: '' };
/** 응답 시트 주소 입력칸에 넣어 둔 값(다시 그려도 남게) */
const sheetUrl: Record<Tab, string> = { subj: '', club: '' };

/** 구글 응답 시트 주소로 올리는 칸. 구글 로그인을 쓸 수 있는 주소에서만 보임 */
function sheetBox(t: Tab): Safe {
  if (!driveAvailable()) return html``;
  return html`<div class="up-sheet row" style="margin-top:12px;gap:8px;flex-wrap:wrap">
      <input type="url" class="input" id="sheetUrlIn" style="flex:1;min-width:240px" value="${sheetUrl[t]}" placeholder="https://docs.google.com/spreadsheets/d/…" aria-label="구글 응답 시트 주소" autocomplete="off">
      <button type="button" class="btn" data-act="sheet">시트에서 읽어 오기</button>
    </div>
    <p class="up-hint" style="margin:8px 0 18px">구글 설문 응답 시트를 열고 주소창의 주소를 붙여 넣으세요. 처음 한 번은 구글 로그인 창에서 「스프레드시트 보기」를 허용해야 합니다.</p>`;
}

/** 초안이 있는데 다른 파일을 놓았을 때: 「초안 지우고 다른 파일」로 확인받기 전까지 기다리는 파일 */
const pendingDrop: Record<Tab, File | null> = { subj: null, club: null };
/** 같은 과목(또는 동아리) 새 응답을 올렸을 때, 전에 확정한 말투를 이어 쓸지 고르기 전까지 보관 */
const pendingTone: Record<Tab, { title: string; toneWork: ToneWork; forSurvey: SurveySlice } | null> = { subj: null, club: null };
/** 선생님이 과목명 입력칸을 직접 고친 설문 참조(덮어쓰기 방지) */
const editedTitleFor: Record<Tab, SurveySlice | null> = { subj: null, club: null };

export const BAD_FILE_MESSAGE = '.xlsx · .xls · .csv 파일만 올릴 수 있습니다';

/** 메시지 줄(오류·안내·놓은 파일 확인·이전 말투 이어 쓰기 선택) */
function dropMessages(t: Tab): Safe {
  const p = pendingDrop[t];
  const pt = pendingTone[t];
  return html`${upError[t] ? html`<p class="err" role="alert">${upError[t]}</p>` : ''}${
    upNote[t] ? html`<p class="up-note" role="status">${upNote[t]}</p>` : ''
  }${p
    ? html`<div class="up-confirm" role="alert"><span>「${p.name}」로 바꾸면 지금 초안·선택 결과가 지워집니다.</span><span class="grow"></span><button type="button" class="btn" data-act="dropCancel">취소</button><button type="button" class="btn danger" data-act="dropConfirm">초안 지우고 다른 파일</button></div>`
    : ''}${pt && work().survey === pt.forSurvey
    ? html`<div class="up-confirm" id="toneCarry" role="region" aria-label="전에 정한 표현 이어 쓰기"><span>「${subjectName(pt.title)}」에서 전에 확정한 표현이 있습니다. 기본은 새로 고르기입니다.</span><span class="grow"></span><button type="button" class="btn primary" data-act="toneNew">새로 고르기</button><button type="button" class="btn" data-act="toneKeep">전에 정한 표현을 이어 쓰기</button></div>`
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
  // 체험 중이면 새 작업에 올라가 지워지는 것이 없으므로 묻지 않음
  if (hasDrafts(t) && !isDemo()) {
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
    ${sheetBox(t)}
    ${dropMessages(t)}`;
}

function limitChip(sv: SurveySlice, t: Tab): Safe {
  if (t === 'club') return html`<span class="chip line">${byteLimit('club').toLocaleString('ko-KR')}바이트</span>`;
  // 280: 과목은 기준 ±10%가 맞는 범위. 학교급과 상관없이 한 학기 675~825, 1·2학기 합산 1,350~1,650
  const range = (base: number): string => `${toleratedMin(base).toLocaleString('ko-KR')}~${toleratedMax(base).toLocaleString('ko-KR')}바이트`;
  if (!sv.common) return html`<span class="chip line">한 학기 ${range(byteLimit('subject'))}</span>`;
  const left = byteLimit('commonSubject', sv.firstSemester);
  return sv.firstSemester.trim()
    ? html`<span class="chip acc">남은 분량 ${range(left)}</span>`
    : html`<span class="chip line">1·2학기 합산 ${range(left)}</span>`;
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
      c.source === 'ai' ? html` <span class="chip line" title="${c.reason ?? ''}">AI 판단</span>${c.reason ? html` <span class="opt-tag">${c.reason}</span>` : ''}` : '',
    ];
    return html`<tr class="${cur === 'exclude' ? 'off' : ''}" data-row-col="${c.col}"><td class="qn">${c.no ?? '—'}</td><td>${c.title || '(제목 없음)'}${marks}</td>${lenCell}<td>${roleSelect(sv, c.col, c.title, cur, pend?.col === c.col ? pend.choice : null)}</td></tr>`;
  });
  return html`<div class="qwrap"><table class="qtable"><colgroup><col class="c-no"><col class="c-title"><col class="c-len"><col class="c-role"></colgroup><tr><th>번호</th><th>칸</th><th>평균 길이</th><th>역할</th></tr>${rows}</table></div>`;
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

/** 활동 칸(목록 한 번 입력, 과목은 남긴 활동이 모든 학생에게 켜짐. 빠진 학생만 작업 표에서 끔) */
function activityCard(acts: string[], common: readonly string[], t: Tab): Safe {
  const c = copyOf(t);
  return html`<div class="up-card soft" id="actCard">
    <div class="label">${c.activityLabel} <span class="new-tag">새 기능</span></div>
    ${acts.length
      ? html`<div class="act-chips">${acts.map((a) => {
          const on_ = common.includes(a);
          return html`<span class="act-chip"><span class="act-name">${a}</span><span class="act-tools"><button type="button" class="act-common ${on_ ? 'on' : ''}" data-act-common="${a}" aria-pressed="${on_ ? 'true' : 'false'}" aria-label="${a} 모든 학생 공통">${on_ ? raw(ICON.check) : ''}모든 학생 공통</button><button type="button" data-act-del="${a}" aria-label="${a} 삭제">${raw(ICON.x)}</button></span></span>`;
        })}</div>`
      : html`<p class="up-hint" style="margin:0">${c.activityEmptyHint}</p>`}
    <div class="act-add"><input class="input" id="actIn" aria-label="${c.activityLabel}" placeholder="${c.activityPlaceholder}" autocomplete="off"><button type="button" class="btn" data-act="actAdd">추가</button></div>
    <p class="up-hint">${t === 'subj' ? '남겨 둔 활동은 모든 학생에게 켜집니다. 하지 않은 활동은 ×로 빼고, 더 한 활동은 「추가」해 주세요. 빠진 학생만 「작업 표」의 「참여한 활동」에서 칩을 끄면 됩니다. 발표·보고서 제출은 학생이 답에 쓰지 않았어도 글에 들어갈 수 있습니다.' : '하지 않은 활동은 ×로 빼고, 더 한 활동은 위에서 「추가」해 주세요. 「모든 학생 공통」을 켠 활동은 모든 학생이 체크된 채로 시작합니다. 체크한 활동은 학생이 답에 쓰지 않았어도 ${c.recordShort}에 들어갈 수 있으니 초안을 만들기 전에 확인해 주세요. 학생마다 다르게 하려면 「작업 표」의 각 학생 화면 위 「참여한 활동」에서 칩을 눌러 끄거나 켜 주세요.'} 초안을 만든 뒤에 활동을 바꾸면 「다시 만들기」를 눌러야 반영됩니다.</p>
  </div>`;
}

/** 머리 줄 「다음 단계: 역량 순서 정하기」의 켜짐·이유·설명 */
function uploadNext(t: Tab): StepNext {
  const sv = work().survey;
  const name = copyOf(t).titleLabel;
  if (isBusy(`upload:${t}`)) return { why: '설문을 읽고 있습니다' };
  if (!sv) return { why: '설문 파일을 올려 주세요' };
  if (!sv.useQuestions.length) return { why: '사용할 문항을 하나 이상 선택해 주세요' };
  if (!sv.title.trim()) return { why: `${name}을 입력해 주세요` };
  return { note: `선택한 문항 ${sv.useQuestions.length}개에서 AI가 ${copyOf(t).competency} 후보를 찾습니다` };
}


function loadedView(sv: SurveySlice, t: Tab, acts: string[]): Safe {
  const d = sv.detected;
  const idText = d.missingIdentity ? html`<span style="color:var(--warn);font-weight:700">학번·이름 칸 없음</span>` : '학번·이름 칸 찾음';
  const used = sv.useQuestions.length;
  const hasDup = (d.duplicates?.length ?? 0) > 0;
  const main = hasDup
    ? html`<div class="grid2 cupl dup-layout">${roleTable(sv, t)}${dupPanel(sv)}</div>`
    : roleTable(sv, t);
  const name = copyOf(t).titleLabel;
  return html`${dropMessages(t)}<div class="up2">
      <div class="up-card">
        <div class="drop" style="margin-bottom:16px">
          <div style="flex:1;min-width:200px">
            <div class="drop-title file-name">${shownFileName(sv.fileName)}</div>
            <div class="drop-meta">응답 ${d.students.length}명 · 문항 ${d.questions.length}개 · ${idText}</div>
          </div>
          <button type="button" class="btn" data-act="other">다른 파일 올리기</button>
        </div>
        ${sheetBox(t)}
        <div class="label">사용할 문항 선택 <span style="font-weight:600">초안의 근거로 쓸 문항만 「사용」으로 둡니다</span></div>
        ${main}
      </div>
      <aside class="up2-side">
        <div class="up-card">
          <div class="label">기록 정보</div>
          <div class="stack">
            <input class="input" data-act="title" value="${subjectName(sv.title)}" aria-label="${name}" placeholder="${name}">
            <div class="row">${t === 'subj'
              ? html`<button type="button" class="toggle ${sv.level === 'middle' ? 'on' : ''}" data-act="level" aria-pressed="${sv.level === 'middle' ? 'true' : 'false'}"><span class="sw"></span>중학교</button><button type="button" class="toggle ${sv.common ? 'on' : ''}" data-act="common" aria-pressed="${sv.common}"><span class="sw"></span>1·2학기 합산(통년·공통과목)</button>`
              : ''}<span style="flex:1"></span><span id="limitChip">${limitChip(sv, t)}</span></div>
            ${t === 'subj' && sv.common
              ? html`<div class="card" style="padding:0;border:0"><div class="label" style="margin-bottom:4px">1학기 세특<span class="opt-tag">선택 · ${niceBytes(sv.firstSemester).toLocaleString('ko-KR')}바이트</span></div><textarea class="big" data-act="first" aria-label="1학기 세특" placeholder="붙여 넣으면 남은 분량을 계산합니다">${sv.firstSemester}</textarea></div>`
              : ''}
          </div>
        </div>
        ${activityCard(acts, commonActivities(work(), t), t)}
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
      ? aiLoad('설문을 읽고 있어요', { key: `upload:${t}` })
      : w.survey
        ? loadedView(w.survey, t, w.activities ?? [])
        : emptyView(t);
    root.innerHTML = html`<h2 class="h2">응답 올리기</h2>${body}`.s;
    fitText(root.querySelector<HTMLTextAreaElement>('textarea[data-act="first"]'));
    setStepNext(uploadNext(t));

    /** 이 화면에서 활동을 고치면 지금 과목의 활동 목록으로 확인한 것으로 봄 */
    const markActs = (): void => update((x) => void (x.activitiesFor = x.survey?.title.trim() ?? ''));
    const addActivity = (): void => {
      const input = root.querySelector('#actIn') as HTMLInputElement | null;
      const v = input?.value.trim() ?? '';
      if (!v) return;
      const isNew = !(work().activities ?? []).includes(v);
      setActivities(work(), [...(work().activities ?? []), v]);
      // 접수43: 과목에서 새로 더한 활동은 모든 학생에게 켜진 채 들어옴(동아리는 부원마다 역할이 달라 꺼진 채)
      if (t === 'subj' && isNew) setActivityCommon(work(), v, true);
      markActs();
      refresh();
      (document.querySelector('#actIn') as HTMLInputElement | null)?.focus();
    };
    on(root, 'click', '[data-act-common]', (el) => {
      const name = el.dataset.actCommon ?? '';
      setActivityCommon(work(), name, el.getAttribute('aria-pressed') !== 'true');
      markActs();
      refresh();
    });
    on(root, 'click', '[data-act-del]', (el) => {
      const name = el.dataset.actDel ?? '';
      setActivities(work(), (work().activities ?? []).filter((a) => a !== name));
      markActs();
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
      } else if (act === 'toneNew') {
        pendingTone[t] = null;
        refresh();
      } else if (act === 'toneKeep') {
        const pt = pendingTone[t];
        pendingTone[t] = null;
        if (pt && work().survey === pt.forSurvey) update((x) => void (x.pairs = pt.toneWork));
        refresh();
      }
      else if (act === 'actAdd') addActivity();
      else if (act === 'applyRole') {
        const p = pendingRole[t];
        pendingRole[t] = null;
        if (p) update((x) => void (x.survey && (x.survey = changeRole(x.survey, p.col, p.choice))));
        refresh();
      }
      else if (act === 'sheet') {
        const v = (root.querySelector('#sheetUrlIn') as HTMLInputElement | null)?.value.trim() ?? '';
        sheetUrl[t] = v;
        if (!v) {
          upError[t] = '응답 시트 주소를 붙여 넣어 주세요';
          refresh();
          return;
        }
        // 초안이 있으면 한 번 더 눌러야 바꿈(「다른 파일 올리기」와 같음)
        if (hasDrafts(t) && !isDemo() && !pressTwice(el, '초안 지우고 시트 읽기')) return;
        upError[t] = '';
        upNote[t] = '';
        void takeSheet(v, t);
      }
      else if (act === 'other') {
        // 초안이 있으면 한 번 더 눌러야 다른 파일로 바꿈(선택·문장 고르기·초안이 지워지므로)
        if (hasDrafts(t) && !isDemo() && !pressTwice(el, '초안 지우고 다른 파일')) return;
        upError[t] = '';
        void choose();
      } else if (act === 'common') {
        update((x) => void (x.survey && (x.survey.common = !x.survey.common)));
        refresh();
      } else if (act === 'level') {
        // 280: 중학교·고등학교를 교사가 바꿈(분량은 학교급과 상관없이 「1·2학기 합산」만 따름)
        update((x) => void (x.survey && (x.survey.level = x.survey.level === 'middle' ? 'high' : 'middle')));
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
        }, CONFIRM_MS);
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
      update((x) => {
        if (x.survey) {
          x.survey.title = v;
          editedTitleFor[t] = v.trim() ? x.survey : null;
          // 활동 목록이 보이는 이 화면에서 제목을 고치면, 보이는 활동을 새 제목의 것으로 봄
          x.activitiesFor = v.trim();
        }
      });
      // 머리 줄의 「다음 단계」 켜짐·이유만 고침(입력칸은 다시 그리지 않음)
      refreshNav(uploadNext(t));
    });

    on(root, 'input', '[data-act=first]', (el) => {
      const v = (el as HTMLTextAreaElement).value;
      fitText(el);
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
