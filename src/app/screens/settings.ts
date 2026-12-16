/** 설정 화면 (Opus B 담당, 메인 초안에서 이어 씀). 규칙은 docs/UI.md */
import { registerScreen, refresh } from '../router';
import { html, on, raw, pressTwice, isBusy, setBusy, type Safe } from '../ui';
import { settings, saveSettings } from '../settings';
import {
  listKeys, addKey, removeKey, moveKey, clearKeys, setRemember, last4, needsReload, type KeyEntry,
} from '../keyStore';
import { clearAll } from '../store';
import { testKey } from '../ai';
import { ANTHROPIC_MODELS, KEY_STATUS_LABEL } from '../../ai';
import { buildGateway, clampTarget, guessKey, kindName, words } from './settings.logic';

/** 방금 한 일의 결과 한 줄(다시 그려도 남도록 화면 파일 안에 둠). 키 값은 넣지 않음 */
let keyErr = '';
let gwErr = '';
/** 판별 안 되는 키를 넣으려 할 때 「직접 설정」을 열어 둠 */
let gwOpen = false;
const testMsg = new Map<string, string>();
/** 직접 설정 칸 중 비밀이 아닌 것만 다시 그릴 때 살려 둠(키와 설정 JSON은 살리지 않음) */
const gwForm = { name: '', url: '', auth: 'x-api-key' as 'x-api-key' | 'bearer', models: '' };

const toggle = (act: string, on_: boolean, label: string): Safe =>
  html`<button type="button" class="toggle ${on_ ? 'on' : ''}" data-act="${act}" aria-pressed="${on_ ? 'true' : 'false'}"><span class="sw"></span>${label}</button>`;

function keyRow(k: KeyEntry, i: number, n: number): Safe {
  const busy = isBusy(`test.${k.id}`);
  const msg = testMsg.get(k.id) ?? (k.status !== 'ok' ? k.lastError : undefined);
  return html`<div class="rowline keyrow" data-key="${k.id}">
    <div class="keyinfo"><b>${k.name || kindName(k)}</b><span class="dim">…${last4(k)}</span><span>${kindName(k)}</span>
      <span class="${k.status === 'ok' ? '' : 'err'}">${KEY_STATUS_LABEL[k.status]}</span>
      ${msg ? html`<span class="dim">${msg}</span>` : ''}</div>
    <div class="keybtns">
      <button type="button" class="btn sm" data-act="test" data-id="${k.id}" ${busy ? raw('disabled') : ''}>${busy ? '시험 중' : '시험'}</button>
      <button type="button" class="btn sm" data-act="up" data-id="${k.id}" aria-label="위로" ${i === 0 ? raw('disabled') : ''}>↑</button>
      <button type="button" class="btn sm" data-act="down" data-id="${k.id}" aria-label="아래로" ${i === n - 1 ? raw('disabled') : ''}>↓</button>
      <button type="button" class="btn sm" data-act="del" data-id="${k.id}">지우기</button>
    </div></div>`;
}

const val = (root: HTMLElement, id: string): string => ((root.querySelector('#' + id) as HTMLInputElement | null)?.value ?? '').trim();

registerScreen({
  id: 'settings',
  render(root) {
    root.classList.add('body');
    const s = settings();
    const keys = listKeys();
    const opt = (cur: string) => ANTHROPIC_MODELS.map((m) => html`<option value="${m}" ${m === cur ? raw('selected') : ''}>${m}</option>`);
    // 키 입력칸은 value를 그리지 않음 → 다시 그리면 비워짐(키 값이 화면 글에 남지 않음)
    root.innerHTML = html`<div class="narrow">
      <h2 class="h2">설정</h2>

      <h3 class="h3">API 키</h3>
      <div id="keys">${keys.map((k, i) => keyRow(k, i, keys.length))}</div>
      ${needsReload() ? html`<div class="rowline"><span class="err">새 접속 주소는 새로 고친 뒤부터 쓸 수 있습니다</span><button type="button" class="btn sm primary" data-act="reload">새로 고침</button></div>` : ''}
      <div class="addkey">
        <label class="field"><span>이름</span><input class="input" id="kname" autocomplete="off"></label>
        <label class="field"><span>키 <b data-role="kind"></b></span><input class="input" id="kvalue" type="password" autocomplete="off" spellcheck="false"></label>
        <button type="button" class="btn primary" data-act="add">추가</button>
      </div>
      ${keyErr ? html`<p class="err">${keyErr}</p>` : ''}
      <div class="rowline">${toggle('remember', s.remember, '이 컴퓨터에 기억')}<button type="button" class="btn sm" data-act="clearKeys" ${keys.length ? '' : raw('disabled')}>키 모두 지우기</button></div>

      <details id="gw" ${gwOpen ? raw('open') : ''}>
        <summary class="h3">직접 설정</summary>
        <label class="field"><span>설정 JSON</span><textarea class="big gwjson" id="gjson" spellcheck="false"></textarea></label>
        <div class="grid2 half">
          <label class="field"><span>이름</span><input class="input" id="gname" value="${gwForm.name}" autocomplete="off"></label>
          <label class="field"><span>주소</span><input class="input" id="gurl" value="${gwForm.url}" inputmode="url" placeholder="https://" autocomplete="off"></label>
          <label class="field"><span>방식</span><select class="select wide" id="gapi"><option value="anthropic-messages">anthropic-messages</option></select></label>
          <label class="field"><span>인증</span><select class="select wide" id="gauth"><option value="x-api-key">x-api-key</option><option value="bearer" ${gwForm.auth === 'bearer' ? raw('selected') : ''}>Authorization: Bearer</option></select></label>
          <label class="field"><span>모델</span><input class="input" id="gmodels" value="${gwForm.models}" placeholder="claude-sonnet-5-5, claude-haiku-5-5" autocomplete="off"></label>
        </div>
        <div class="addkey">
          <label class="field"><span>키</span><input class="input" id="gkey" type="password" autocomplete="off" spellcheck="false"></label>
          <button type="button" class="btn primary" data-act="addGw">추가</button>
        </div>
        ${gwErr ? html`<p class="err">${gwErr}</p>` : ''}
      </details>

      <h3 class="h3">모델</h3>
      <div class="grid2 half">
        <label class="field"><span>초안·표현</span><select class="select wide" id="mwrite">${opt(s.modelWrite)}</select></label>
        <label class="field"><span>키워드·검수</span><select class="select wide" id="mlight">${opt(s.modelLight)}</select></label>
        <label class="field"><span>Gemini 초안·표현</span><input class="input" id="gwrite" value="${s.geminiWrite}" autocomplete="off"></label>
        <label class="field"><span>Gemini 키워드·검수</span><input class="input" id="glight" value="${s.geminiLight}" autocomplete="off"></label>
      </div>

      <h3 class="h3">초안</h3>
      <label class="field short"><span>기본 분량 (바이트)</span><input class="input" id="target" type="number" min="150" max="1500" step="50" value="${s.targetBytes}"></label>
      <div class="rowline">${toggle('maskDefault', s.maskDefault, 'AI 전송 시 학번·이름 제외')}</div>

      <h3 class="h3">금지어</h3>
      <label class="field"><span>학교명</span><input class="input" id="schools" value="${s.schoolNames.join(', ')}" placeholder="예: 한빛고, 한빛고등학교" autocomplete="off"></label>
      <label class="field"><span>학교 축제명</span><input class="input" id="fests" value="${s.festivalNames.join(', ')}" placeholder="예: 한빛제" autocomplete="off"></label>

      <h3 class="h3">작업</h3>
      <div class="rowline"><span>이 브라우저의 작업</span><button type="button" class="btn sm" data-act="clearWork">작업 모두 지우기</button></div>
    </div>`.s;

    const gw = root.querySelector('#gw') as HTMLDetailsElement;
    // toggle은 올라오지 않는 이벤트라 요소에 직접 검(요소는 그릴 때마다 새로 생김)
    gw.addEventListener('toggle', () => {
      gwOpen = gw.open;
    });

    // 키를 붙여 넣으면 종류만 표시(다시 그리지 않음). 판별 안 되면 「직접 설정」을 엶
    on(root, 'input', '#kvalue', (el) => {
      const g = guessKey((el as HTMLInputElement).value);
      const out = root.querySelector('[data-role="kind"]');
      if (out) out.textContent = g.label;
      if (g.kind === 'unknown' && !gw.open) {
        gw.open = true;
        gwOpen = true;
      }
    });

    on(root, 'click', '[data-act="add"]', () => {
      const value = val(root, 'kvalue');
      keyErr = '';
      gwErr = '';
      if (!value) return;
      const g = guessKey(value);
      if (g.kind === 'anthropic' || g.kind === 'gemini') addKey({ name: val(root, 'kname'), value, kind: g.kind });
      else if (g.kind === 'openai') keyErr = g.label;
      else {
        keyErr = '알 수 없는 키입니다. 「직접 설정」에 넣어 주세요';
        gwOpen = true;
      }
      refresh();
    });
    on(root, 'click', '[data-act="addGw"]', () => {
      gwErr = '';
      keyErr = '';
      const value = val(root, 'gkey');
      try {
        gwForm.name = val(root, 'gname');
        gwForm.url = val(root, 'gurl');
        gwForm.auth = val(root, 'gauth') === 'bearer' ? 'bearer' : 'x-api-key';
        gwForm.models = val(root, 'gmodels');
        const cfg = buildGateway({ json: val(root, 'gjson'), ...gwForm });
        if (!value) throw new Error('키를 넣어 주세요');
        addKey({ name: cfg.name, value, kind: 'gateway', gateway: cfg });
        Object.assign(gwForm, { name: '', url: '', auth: 'x-api-key', models: '' });
      } catch (e) {
        gwErr = (e as Error).message;
      }
      gwOpen = true;
      refresh();
    });
    on(root, 'click', '[data-act="del"]', (b) => {
      removeKey(b.dataset.id!);
      testMsg.delete(b.dataset.id!);
      refresh();
    });
    on(root, 'click', '[data-act="up"]', (b) => (moveKey(b.dataset.id!, -1), refresh()));
    on(root, 'click', '[data-act="down"]', (b) => (moveKey(b.dataset.id!, 1), refresh()));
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
    on(root, 'click', '[data-act="maskDefault"]', () => (saveSettings({ maskDefault: !settings().maskDefault }), refresh()));
    on(root, 'click', '[data-act="clearKeys"]', (b) => {
      if (!pressTwice(b, '모두 지우기')) return;
      clearKeys();
      testMsg.clear();
      refresh();
    });
    on(root, 'click', '[data-act="clearWork"]', (b) => {
      if (!pressTwice(b, '모두 지우기')) return;
      void clearAll(settings().maskDefault).then(() => refresh());
    });
    on(root, 'click', '[data-act="reload"]', () => location.reload());
    on(root, 'change', '#mwrite', (el) => void saveSettings({ modelWrite: (el as HTMLSelectElement).value }));
    on(root, 'change', '#mlight', (el) => void saveSettings({ modelLight: (el as HTMLSelectElement).value }));
    on(root, 'change', '#gwrite', (el) => void saveSettings({ geminiWrite: (el as HTMLInputElement).value.trim() }));
    on(root, 'change', '#glight', (el) => void saveSettings({ geminiLight: (el as HTMLInputElement).value.trim() }));
    on(root, 'change', '#target', (el) => {
      const inp = el as HTMLInputElement;
      const v = clampTarget(inp.value, settings().targetBytes);
      inp.value = String(v);
      saveSettings({ targetBytes: v });
    });
    on(root, 'change', '#schools', (el) => void saveSettings({ schoolNames: words((el as HTMLInputElement).value) }));
    on(root, 'change', '#fests', (el) => void saveSettings({ festivalNames: words((el as HTMLInputElement).value) }));
  },
});
