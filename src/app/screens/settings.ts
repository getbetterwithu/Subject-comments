/** 설정 화면 (메인 담당). 규칙은 docs/UI.md */
import type { Tab } from '../../types';
import { copyOf } from '../copy';
import { APP_NAME } from '../appName';
import { appDef } from '../appDef';
import { hrView } from '../../homeroom/session';
import { appKind, openSettings, registerScreen, refresh, settingsPane, setSettingsPane, type SettingsPane } from '../router';
import { html, on, raw, pressTwice, isBusy, setBusy, ICON, type Safe } from '../ui';
import { settings, saveSettings } from '../settings';
import { listKeys, addKey, removeKey, moveKey, clearKeys, setRemember, last4, needsReload, LOCAL_BRIDGE_ID, type KeyEntry } from '../keyStore';
import { clearAll, setMaskAll, state, tab, work } from '../store';
import { testKey } from '../ai';
import { isLoading, restoreDraft } from '../workLogic';
import { guessKey, kindName, words } from './settings.logic';
import { AI_INSTALL_EVENT, bindAiPicker, currentAiStatus, onAiPickerChange, refreshAiStatus, renderAiCards } from './aiPicker';
import { bindArchive, driveLoad, driveOn, driveSave, fileLoad, fileSave, icon } from './archive';
import { workTitle } from './manage';
import { checkUninstall, openUninstallModal, uninstallCard } from './uninstall';

/* 소유자가 정한 문구(바꿀 때는 여기만) */
const REMEMBER_ON = '다음에 열어도 남음';
const REMEMBER_OFF = '창을 닫으면 지워짐';

/** 키 상태를 선생님이 읽을 말로 */
const STATUS_TEXT: Record<KeyEntry['status'], string> = {
  ok: '연결됨',
  credit: '크레딧 부족',
  spend_limit: '이번 달 한도 도달',
  invalid: '쓸 수 없는 키',
  temporary: '일시적인 오류',
};

/** 방금 한 일의 결과 한 줄(다시 그려도 남도록 화면 파일 안에 둠). 키 값은 넣지 않음 */
let keyErr = '';
const testMsg = new Map<string, string>();

const toggle = (act: string, on_: boolean, label: string): Safe =>
  html`<button type="button" class="toggle ${on_ ? 'on' : ''}" data-act="${act}" aria-pressed="${on_ ? 'true' : 'false'}"><span class="sw"></span>${label}</button>`;

const keyName = (k: KeyEntry): string => k.name || (k.kind === 'gateway' ? kindName(k) : `${kindName(k)} 키`);

function keyRow(k: KeyEntry, i: number): Safe {
  const busy = isBusy(`test.${k.id}`);
  const msg = testMsg.get(k.id) ?? (k.status !== 'ok' ? k.lastError : undefined);
  return html`<div class="line keyrow" data-key="${k.id}">
    <div class="grow"><span class="kname">${keyName(k)}</span><span class="ktail">끝자리 ${last4(k)}</span></div>
    <span class="chip ${k.status === 'ok' ? 'ok' : 'warn'}">${STATUS_TEXT[k.status]}</span>${i === 0 ? raw('<span class="chip">먼저 씀</span>') : ''}
    <div class="acts">
      ${i > 0 ? html`<button type="button" class="btn" data-act="first" data-id="${k.id}">먼저 쓰기</button>` : ''}
      <button type="button" class="btn" data-act="test" data-id="${k.id}" ${busy ? raw('disabled') : ''}>${busy ? '확인 중' : '연결 확인'}</button>
      <button type="button" class="btn danger" data-act="del" data-id="${k.id}">지우기</button>
    </div>
    ${msg ? html`<div class="kmsg">${msg}</div>` : ''}</div>`;
}

const val = (root: HTMLElement, id: string): string => ((root.querySelector('#' + id) as HTMLInputElement | null)?.value ?? '').trim();

/** 왼쪽 목록(이름·그림). 순서대로: 작업 / 이 브라우저 / 정리 */
const PANES: { id: SettingsPane; title: string; icon: Parameters<typeof icon>[0] }[] = [
  { id: 'work', title: '이 작업', icon: 'folder' },
  { id: 'ai', title: 'AI 연결', icon: 'key' },
  { id: 'priv', title: '개인정보', icon: 'shield' },
  { id: 'ban', title: '쓰지 않을 말', icon: 'ban' },
  { id: 'wipe', title: '이 브라우저 정리', icon: 'trash' },
];
const paneTitle = (id: SettingsPane): string => PANES.find((p) => p.id === id)!.title;

function navButton(id: SettingsPane, cur: SettingsPane): Safe {
  const p = PANES.find((x) => x.id === id)!;
  return html`<button type="button" class="${id === 'wipe' ? 'dz' : ''}" data-pane="${id}" aria-current="${id === cur ? 'true' : 'false'}">${icon(p.icon)}${p.title}</button>`;
}

/** 오른쪽 칸 하나. 고른 칸만 보이고 나머지는 hidden(다시 그리지 않고 칸만 바꿈) */
function section(id: SettingsPane, cur: SettingsPane, sum: string, inner: Safe): Safe {
  return html`<section class="set-row" data-p="${id}" ${id === cur ? '' : raw('hidden')}><div class="set-lab"><h3>${paneTitle(id)}</h3>${sum ? html`<p class="sum">${sum}</p>` : ''}</div><div class="set-panel">${inner}</div></section>`;
}

/** 「이 작업」 칸에서 방금 한 일(되돌리기 뒤 다시 그려도 한 번 보이게) */
let workNote = '';

/** 작업 모두 지우기가 브라우저 저장소에서 실패했을 때 안내 */
let clearErr = '';
let clearing = false;
export const CLEAR_FAILED = '이 브라우저 저장소에서 작업을 지우지 못했습니다. 「작업 모두 지우기」를 다시 눌러 주세요.';

/* ───── AI 설치 안내(이 앱에서 설치 안내는 여기 한 곳) ───── */

/** 선생님이 받아 두 번 누르는 설치 파일 */
export const SETUP_FILE_URL = 'https://getbetterwithu.github.io/Subject-comments/download/SeteukStudio-Setup.cmd';
const CLAUDE_PAID = 'Claude는 유료 요금제(Pro 이상)에 가입한 계정이어야 쓸 수 있습니다.';

let toInstall = false;

/** 설정의 「AI 연결」 칸 안 설치 안내로 바로 감(대문 AI 확인 카드의 「설치 안내 보기」 등에서 부름) */
export function openAiInstall(): void {
  toInstall = true;
  openSettings('ai');
}
if (typeof document !== 'undefined') document.addEventListener(AI_INSTALL_EVENT, () => openAiInstall());

let toKeys = false;
/** 설정의 「AI 연결」 칸에서 「직접 API 키 넣기」를 펼치고 키 입력칸으로 바로 감(대문 AI 안내의 「직접 API 키 넣기」에서 부름) */
export function openApiKeys(): void {
  toKeys = true;
  openSettings('ai');
}
/** 어느 화면에서든 이 신호를 보내면 openApiKeys()가 받음(화면끼리 서로 불러오지 않게) */
export const AI_KEYS_EVENT = 'seteuk:open-api-keys';
if (typeof document !== 'undefined') document.addEventListener(AI_KEYS_EVENT, () => openApiKeys());

/** 설치 안내 한 덩이. local: 이 컴퓨터에 설치한 학생부 작업실 화면인지 */
function installGuide(local: boolean): Safe {
  return local
    ? html`<div class="line col ai-install" id="aiInstall" tabindex="-1"><h4 class="set-h4">AI 프로그램 설치</h4>
        <p class="set-note">위 카드에서 「설치하기」를 누르면 검은 창 없이 공식 설치 프로그램으로 설치하고, 끝나면 바로 로그인 창을 띄웁니다. 선생님은 로그인 창에서 로그인하고 「허용」만 누르면 됩니다.</p>
        <p class="set-note">ChatGPT(Codex) 앱, Claude 앱, Antigravity 앱이 이미 깔려 있으면 그 안의 것을 찾아 씁니다. 다 끝나면 「다시 확인」을 눌러 주세요.</p>
        <p class="set-note">${CLAUDE_PAID}</p></div>`
    : html`<div class="line col ai-install" id="aiInstall" tabindex="-1"><h4 class="set-h4">이 컴퓨터에 설치하기</h4>
        <ol class="set-steps">
          <li><a href="${SETUP_FILE_URL}" rel="noopener noreferrer">설치 파일</a>을 받아 두 번 누릅니다.</li>
          <li>「Windows의 PC 보호」 창이 뜨면 「추가 정보」를 누르고 「실행」을 누릅니다.</li>
          <li>「구독 중인 AI를 선택해 주세요」에서 ChatGPT, Claude, Gemini(구글) 가운데 하나를 누릅니다.</li>
          <li>로그인 창이 뜨면 로그인하고 「허용」을 누릅니다. 바탕화면에 「${APP_NAME}」이 생깁니다.</li>
        </ol>
        <p class="set-note">${CLAUDE_PAID}</p></div>`;
}

/** AI 상태 변화 감지 해제 함수와 재귀 재요청 방지 플래그 */
let unsubAi: (() => void) | null = null;
let aiFromChange = false;

registerScreen({
  id: 'settings',
  render(root) {
    root.classList.add('body');
    const s = settings();
    const keys = listKeys();
    const banned = s.avoidWords;
    const count = (t: Tab): number => state().works[t].survey?.detected.students.length ?? 0;
    const sample = work().survey?.detected.students.find((x) => x.name && x.studentId);
    const shown = sample ? `${sample.name} ${sample.studentId}` : '홍길동 10101';

    // 키 입력칸은 value를 그리지 않음 → 다시 그리면 비워짐(키 값이 화면 글에 남지 않음)
    // 키가 없으면 목록 칸을 그리지 않음(빈 칸 아래 구분선만 남지 않게)
    const aiStatus = currentAiStatus();
    const keyBlock = html`${keys.length ? html`<div id="keys">${keys.map((k, i) => keyRow(k, i))}</div>` : ''}
      ${needsReload() ? html`<div class="line"><span class="err grow">새 접속 주소는 새로 고친 뒤부터 쓸 수 있습니다</span><button type="button" class="btn primary" data-act="reload">새로 고침</button></div>` : ''}
      <div class="line col"><label class="field-lab" for="kvalue">API 키 붙여 넣기 <span class="opt-tag">선택 · 구독 AI 대신 직접 키를 쓸 때만 입력</span> <b data-role="kind"></b></label>
        <div class="addrow"><input class="input" id="kvalue" type="password" autocomplete="off" spellcheck="false"><button type="button" class="btn primary" data-act="add">추가</button></div>
        ${keyErr ? html`<p class="err" style="margin-top:8px">${keyErr}</p>` : ''}</div>
      <div class="line">${toggle('remember', s.remember, '이 컴퓨터에 기억')}<span class="state">${s.remember ? REMEMBER_ON : REMEMBER_OFF}</span></div>`;

    // 쓸 수 있는 AI 프로그램이 없거나 이미 넣은 키가 있으면 「직접 API 키 넣기」를 펼쳐 둠(접혀 있어 못 찾지 않게)
    const openKeys = toKeys || !aiStatus?.list.some((a) => a.state === 'ready') || keys.some((k) => k.id !== LOCAL_BRIDGE_ID);
    const ai = aiStatus?.local
      ? html`<div class="line col"><h4 class="set-h4">사용할 AI 고르기</h4><p class="set-note">구독 중인 도구를 고르면 바로 쓸 수 있습니다.</p>${renderAiCards(aiStatus, true, true, true)}</div>
        ${installGuide(true)}
        <details class="set-advanced" id="apiKeys" ${openKeys ? raw('open') : ''}><summary>직접 API 키 넣기 (선택 · 구독 AI가 없을 때)</summary>${keyBlock}</details>`
      : html`${keyBlock}${installGuide(false)}`;

    const priv = html`<div class="line">${toggle('maskDefault', s.maskDefault, 'AI에 보낼 때 학번·이름 가리기')}</div>
      <div class="line"><dl class="well"><dt>작업 표에서</dt><dd>${shown}</dd><dt>AI가 받는 글</dt><dd>${s.maskDefault ? '학생 A' : shown}</dd></dl></div>`;

    const ban = html`${banned.length ? html`<div class="line"><div class="words">${banned.map((w) => html`<span class="word">${w}<button type="button" data-word="${w}" aria-label="${w} 지우기">${raw(ICON.x)}</button></span>`)}</div></div>` : ''}
      <div class="line col"><label class="field-lab" for="wvalue">초안에 쓰지 않을 말</label>
        <div class="addrow"><input class="input" id="wvalue" placeholder="예: 거듭 보며, 모름지기, 학교 이름" autocomplete="off"><button type="button" class="btn primary" data-act="addWord">추가</button></div></div>`;

    const t = tab();
    const clubOnly = t === 'club' && count('subj') === 0;
    const wipeSummary = clubOnly
      ? `${copyOf('club').tabName} ${count('club')}명`
      : `${copyOf('subj').tabName} ${count('subj')}명 · ${copyOf('club').tabName} ${count('club')}명`;
    // 「내 컴퓨터」 연결(로컬 서버)은 키가 아니므로 세지 않고, 셀 키가 없으면 이 줄을 두지 않음
    const keyCount = keys.filter((k) => k.id !== LOCAL_BRIDGE_ID).length;
    const wipe = html`${keyCount ? html`<div class="line"><div class="grow">등록한 API 키 ${keyCount}개</div><div class="acts"><button type="button" class="btn danger" data-act="clearKeys">키 모두 지우기</button></div></div>` : ''}
      <div class="line"><div class="grow">${wipeSummary}</div><div class="acts"><button type="button" class="btn danger" data-act="clearWork" ${clearing ? raw('disabled') : ''}>작업 모두 지우기</button></div></div>
      ${clearErr ? html`<p class="err clear-err" role="alert">${clearErr}</p>` : ''}
      ${uninstallCard()}`;

    // 이 작업: 앱 정의 표(appDef)에 따라 지금 열린 앱의 작업 정보를 표시
    const kind = appKind();
    const def = appDef(kind);
    const isHr = kind === 'hr';
    const hr = isHr ? hrView() : null;
    const hrName = isHr ? def.workTitle() : '';
    const hrCount = hr?.summary.students.length ?? 0;
    const w = work();
    const students = w.survey?.detected.students ?? [];
    const selected = students.find((x) => x.row === w.selected) ?? students[0];
    const canRestore = !!selected && w.students[String(selected.row)]?.prevDraft !== undefined && !isLoading(w, selected.row);
    // 가림이 켜져 있으면 이름 대신 학번만 보임(학번이 없으면 괄호를 붙이지 않음)
    const who = !selected ? '' : w.mask ? selected.studentId : selected.name || selected.studentId;
    const workSum = isHr
      ? (hrName ? `${hrName} · ${def.tagName} ${hrCount}명` : `${def.tagName} · 연 반이 없습니다`)
      : (w.survey ? `${workTitle()} · ${copyOf(t).tabName} ${count(t)}명` : `${copyOf(t).tabName} · 설문을 올리기 전입니다`);
    const note = workNote;
    workNote = '';
    const noteKey = driveOn() ? 'saveWorkNoteSolo' : 'saveWorkNoteFileOnly';
    const saveNote = clubOnly ? copyOf('club')[noteKey] : copyOf('subj')[noteKey];
    const thisWork = isHr
      ? html`<div class="line col"><h4 class="set-h4">${icon('folder')}${def.writerName}</h4>
          <p class="set-note">${hrName ? `지금 「${hrName}」(${hrCount}명)을 열고 있습니다.` : '지금 연 반이 없습니다.'} 반 자료는 이 컴퓨터에 자동으로 저장됩니다.</p>
          <p class="set-note">세부능력 및 특기사항 작업의 파일 저장·불러오기·되돌리기는 세부능력 및 특기사항 작성기 화면에서 사용할 수 있습니다.</p></div>`
      : html`<div class="line col"><h4 class="set-h4">${icon('file')}작업 저장</h4><p class="set-note">${saveNote}</p>
        <div class="sc-actions">${fileSave()}${driveSave()}</div></div>
      <div class="line col"><h4 class="set-h4">${icon('cloud')}작업 불러오기</h4><p class="set-note">${driveOn() ? '저장한 작업 파일이나 드라이브 스프레드시트를 엽니다.' : '저장한 작업 파일을 엽니다.'}</p>
        ${driveLoad()}<div class="sc-actions">${fileLoad()}</div></div>
      <div class="line col"><h4 class="set-h4">${icon('undo')}되돌리기</h4><p class="set-note">다시 만들기 직전의 초안으로 돌아갑니다.</p>
        <div class="sc-actions"><button type="button" class="btn" data-act="restore" ${canRestore ? '' : raw('disabled')}>직전 초안 되돌리기${who ? ' (' + who + ')' : ''}</button></div></div>
      <p class="sc-message" role="status">${note}</p>`;

    const cur = settingsPane();
    root.innerHTML = html`<div class="set sc-settings">
      <h2 class="h2">설정</h2>
      <div class="set-wrap">
        <nav class="set-nav" aria-label="설정 차례">
          <div class="t">작업</div>${navButton('work', cur)}<hr>
          <div class="t">이 브라우저</div>${navButton('ai', cur)}${navButton('priv', cur)}${navButton('ban', cur)}<hr>
          ${navButton('wipe', cur)}
        </nav>
        <div class="set-main">
          ${section('work', cur, workSum, thisWork)}
          ${section('ai', cur, keys.length ? `${keys.length}개 등록됨` : '선택 · 구독 연결 사용 시 입력 불필요', ai)}
          ${section('priv', cur, s.maskDefault ? '학번·이름 가림' : '학번과 이름을 그대로 전송합니다', priv)}
          ${section('ban', cur, banned.length ? `${banned.length}개 · 작업이 바뀌어도 남습니다` : '작업이 바뀌어도 남습니다', ban)}
          ${section('wipe', cur, driveOn() ? '드라이브 사본은 남습니다.' : '', wipe)}
        </div>
      </div>
    </div>`.s;

    // 왼쪽 목록: 다시 그리지 않고 보이는 칸만 바꿈(입력 중인 글이 남게)
    on(root, 'click', '.set-nav [data-pane]', (b) => {
      const id = b.dataset.pane as SettingsPane;
      setSettingsPane(id);
      root.querySelectorAll<HTMLElement>('.set-nav [data-pane]').forEach((x) => x.setAttribute('aria-current', x === b ? 'true' : 'false'));
      root.querySelectorAll<HTMLElement>('.set-main [data-p]').forEach((x) => { x.hidden = x.dataset.p !== id; });
    });

    if (toKeys) {
      toKeys = false;
      const input = root.querySelector<HTMLElement>('#kvalue');
      queueMicrotask(() => {
        input?.scrollIntoView?.({ block: 'center' });
        input?.focus?.({ preventScroll: true });
      });
    }
    if (toInstall) {
      toInstall = false;
      const box = root.querySelector<HTMLElement>('#aiInstall');
      queueMicrotask(() => {
        box?.scrollIntoView?.({ block: 'start' });
        box?.focus?.({ preventScroll: true });
      });
    }

    // 작업 저장·불러오기(파일·드라이브). 불러오면 그 작업의 단계 화면으로 감
    bindArchive(root);
    bindAiPicker(root, () => {
      if (state().screen === 'settings') refresh();
    });
    unsubAi?.();
    unsubAi = onAiPickerChange(() => {
      if (state().screen !== 'settings') return;
      aiFromChange = true;
      try {
        refresh();
      } finally {
        aiFromChange = false;
      }
    });
    if (!aiStatus && !aiFromChange) void refreshAiStatus();
    on(root, 'click', '[data-act="restore"]', () => {
      if (!selected || w !== work() || !canRestore) return;
      restoreDraft(w, selected.row);
      workNote = '직전 초안으로 되돌렸습니다.';
      refresh();
    });

    // 키를 붙여 넣으면 종류만 표시(다시 그리지 않음)
    on(root, 'input', '#kvalue', (el) => {
      const g = guessKey((el as HTMLInputElement).value);
      const out = root.querySelector('[data-role="kind"]');
      if (out) out.textContent = g.label;
    });

    on(root, 'click', '[data-act="add"]', () => {
      const value = val(root, 'kvalue');
      keyErr = '';
      if (!value) return;
      const g = guessKey(value);
      if (g.kind === 'anthropic' || g.kind === 'gemini') addKey({ name: '', value, kind: g.kind });
      else if (g.kind === 'openai') keyErr = g.label;
      else keyErr = '알 수 없는 키입니다';
      refresh();
    });
    on(root, 'click', '[data-act="del"]', (b) => {
      removeKey(b.dataset.id!);
      testMsg.delete(b.dataset.id!);
      refresh();
    });
    on(root, 'click', '[data-act="first"]', (b) => {
      const id = b.dataset.id!;
      for (let n = listKeys().findIndex((k) => k.id === id); n > 0; n--) moveKey(id, -1);
      refresh();
    });
    on(root, 'click', '[data-act="test"]', (b) => {
      const id = b.dataset.id!;
      const k = listKeys().find((x) => x.id === id);
      if (!k || isBusy(`test.${id}`)) return;
      setBusy(`test.${id}`, true);
      testMsg.delete(id);
      refresh();
      // testKey가 결과에 따라 키 상태를 저장함
      void testKey(k)
        .then(
          (r: { ok: boolean; message: string }) => void testMsg.set(id, r.message),
          (e: Error) => void testMsg.set(id, e.message || '실패'),
        )
        .finally(() => {
          setBusy(`test.${id}`, false);
          refresh();
        });
    });
    on(root, 'click', '[data-act="remember"]', () => (setRemember(!settings().remember), refresh()));
    // 가림 스위치 하나가 모든 작업의 가림을 정함
    on(root, 'click', '[data-act="maskDefault"]', () => (setMaskAll(!settings().maskDefault), refresh()));
    const addWords = (): void => {
      const now = settings();
      const have = new Set(now.avoidWords);
      const more = words(val(root, 'wvalue')).filter((w) => !have.has(w));
      if (!more.length) return;
      saveSettings({ avoidWords: [...now.avoidWords, ...new Set(more)] });
      refresh();
    };
    on(root, 'click', '[data-act="addWord"]', addWords);
    on<KeyboardEvent>(root, 'keydown', '#wvalue', (_el, e) => {
      if (e.key === 'Enter' && !e.isComposing) addWords();
    });
    on(root, 'click', '[data-word]', (b) => {
      const w = b.dataset.word;
      const now = settings();
      saveSettings({ avoidWords: now.avoidWords.filter((x) => x !== w) });
      refresh();
    });
    on(root, 'click', '[data-act="clearKeys"]', (b) => {
      if (!pressTwice(b, '키 삭제 확인')) return;
      clearKeys();
      testMsg.clear();
      refresh();
    });
    on(root, 'click', '[data-act="clearWork"]', (b) => {
      if (clearing || !pressTwice(b, '작업 삭제 확인')) return;
      clearing = true;
      clearErr = '';
      void clearAll(settings().maskDefault).then(
        () => {
          clearing = false;
          refresh();
        },
        () => {
          clearing = false;
          clearErr = CLEAR_FAILED;
          refresh();
        },
      );
    });
    on(root, 'click', '[data-act="reload"]', () => location.reload());
    // 설치한 윈도우 앱이면 맨 아래에 「학생부 작업실 지우기」를 보임
    on(root, 'click', '[data-act="open-uninstall"]', () => openUninstallModal());
    checkUninstall(() => {
      if (state().screen === 'settings') refresh();
    });
  },
});
