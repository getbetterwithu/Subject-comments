/**
 * 종합의견 1단계 「응답 올리기」: 응답 파일(.xlsx·.csv)이나 응답 시트 주소로 학생 응답을 넣고, 이름 가림 결과를 확인함.
 * 이미 올린 반에 다시 올리면 학생별로 고른 항목·메모·초안이 지워지므로 먼저 묻고, 서버가 바꾸기 전 파일을 따로 남김.
 */
import { refresh, registerScreen, show } from '../../app/router';
import { html, on, raw, ICON } from '../../app/ui';
import { hrApi, HrError, type ClassView, type UploadNote } from '../api';
import { dropGoogleToken, hrGoogleReady, sheetToken } from '../google';
import { hrView, refreshHrClasses, setHrView } from '../session';
import { busy, ensureHr, errLine, failText, noteLine } from './common';

let err = '';
let note = '';
let sheetUrl = '';
let lastUpload: { classId: string; upload: UploadNote } | null = null;
/** 이미 올린 반에 새 응답을 넣으려 할 때 묻는 중인 것 */
let pending: { classId: string; kind: 'file'; file: File } | { classId: string; kind: 'sheet'; url: string } | null = null;

const timeOf = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

async function done(cv: ClassView & { upload: UploadNote }, label: string): Promise<void> {
  pending = null;
  lastUpload = { classId: cv.id, upload: cv.upload };
  setHrView(cv);
  note = `${label} 응답을 불러왔습니다.`;
  await refreshHrClasses().catch(() => undefined);
}

async function sendFile(file: File, replace: boolean): Promise<void> {
  const v = hrView()!;
  try {
    await done(await hrApi.uploadResponses(v.id, file, replace), `「${file.name}」`);
  } catch (e) {
    if (e instanceof HrError && e.code === 'already-uploaded') {
      pending = { classId: v.id, kind: 'file', file };
      return;
    }
    throw e;
  }
}

async function sendSheet(url: string, replace: boolean, token: Promise<string>): Promise<void> {
  const v = hrView()!;
  try {
    await done(await hrApi.uploadSheet(v.id, url, await token, replace), '응답 시트의');
  } catch (e) {
    if (e instanceof HrError) {
      if (e.code === 'already-uploaded') {
        pending = { classId: v.id, kind: 'sheet', url };
        return;
      }
      dropGoogleToken(e.status);
    }
    throw e;
  }
}

function render(root: HTMLElement): void {
  if (!ensureHr(root, '응답 올리기')) return;
  const v = hrView();
  if (!v) return void show('hrClass');
  const students = v.summary.students.length;
  const pend = pending?.classId === v.id ? pending : null;
  const up = lastUpload?.classId === v.id ? lastUpload.upload : null;

  const uploadCard = html`<section class="card">
    <div class="title-row"><h3 class="h3">${students ? '다른 응답으로 바꾸기' : '설문 응답 올리기'}</h3><span class="grow"></span>${
      v.file ? html`<span class="chip acc">올린 응답: ${v.file.name} (${timeOf(v.file.at)})</span>` : ''
    }</div>
    <p class="dim">구글 설문 응답 파일을 올리거나, 응답 스프레드시트 주소를 넣어 주세요.</p>
    ${pend
      ? html`<div class="up-confirm" role="alert"><span>이미 응답을 올린 반입니다. ${pend.kind === 'file' ? `「${pend.file.name}」 파일` : '응답 시트'}로 바꾸면 학생별로 고른 항목, 관찰 메모, 이미 적은 다른 학기 글, 초안이 모두 지워집니다. 바꾸기 전 파일은 따로 남겨 둡니다.</span><span class="grow"></span><button type="button" class="btn" data-hr-act="keep">그대로 두기</button><button type="button" class="btn danger" data-hr-act="replace">새 응답으로 바꾸기</button></div>`
      : ''}
    <div class="grid2 half">
      <div>
        <button type="button" class="drop drop-empty" data-hr-act="pick"><div class="drop-title">응답 파일 고르기</div><div class="drop-sub">.xlsx · .csv · 여기에 끌어다 놓아도 됩니다</div></button>
        <input type="file" id="hrFile" accept=".xlsx,.csv" class="hide">
      </div>
      <div>
        <label class="field-lab" for="hrSheetUrl">응답 스프레드시트 주소</label>
        ${hrGoogleReady()
          ? html`<div class="title-row"><input type="url" class="input" id="hrSheetUrl" value="${sheetUrl}" placeholder="https://docs.google.com/spreadsheets/d/…" autocomplete="off"><button type="button" class="btn" data-hr-act="sheet">시트에서 읽어 오기</button></div>
              <p class="dim">처음 한 번은 구글 로그인 창에서 「스프레드시트 보기」를 허용해야 합니다. 시트는 읽기만 합니다.</p>`
          : html`<p class="dim">이 주소에서는 구글 로그인을 쓸 수 없습니다. 응답 파일을 내려받아 올려 주세요.</p>`}
      </div>
    </div>
  </section>`;

  const names = v.names;
  const result = students
    ? html`${up && up.notices.length ? html`<div class="card soft"><strong>방금 올린 응답 안내 (${up.students}명 중 ${up.answered}명 응답)</strong>${(up.notices as string[]).map((n) => html`<p>${n}</p>`)}</div>` : ''}
      <div class="grid2">
        <section class="card">
          <div class="title-row"><h3 class="h3">이름·학번 가림</h3><span class="grow"></span><span class="chip acc">${students}명 불러옴</span></div>
          <p class="dim">응답 파일의 이름 칸에 있는 우리 반 이름은 AI로 보내기 전에 「친구」로 바꿉니다. 학번·전화번호·메일 주소도 지웁니다. 병·가정 사정·상담처럼 개인 사정이 적힌 답은 보내지 않습니다.</p>
          ${v.maskSample.length
            ? v.maskSample.map((m) => html`<div class="card soft"><strong>${m.label}</strong><div class="grid2 half"><div><span class="chip line">학생이 쓴 글</span><p>${m.before}</p></div><div><span class="chip acc">AI로 보내는 글</span><p>${m.after}</p></div></div></div>`)
            : html`<p class="dim">가린 이름이 없습니다. 응답에 우리 반 학생 이름이나 학번이 없었습니다.</p>`}
        </section>
        <aside class="card">
          <div class="title-row"><h3 class="h3">명단에 없는 이름 (참고)</h3><span class="grow"></span>${names.length ? html`<span class="chip line">${names.length}건</span>` : ''}</div>
          <p class="dim">우리 반 명단에는 없지만 성과 이름처럼 보이는 말입니다. 다른 사람 이름이면 「가리기」를 누르세요. 그대로 두어도 다음으로 갈 수 있습니다.</p>
          ${names.length
            ? names.map((x, i) => html`<div class="card soft">
                <div class="title-row"><strong>${x.label}</strong><span class="grow"></span>${
                  x.decision === 'mask' ? html`<span class="chip acc">「${x.replacement}」로 가림</span>` : x.decision === 'not-name' ? html`<span class="chip line">그대로 둠</span>` : html`<span class="chip warn">「${x.text}」</span>`
                }</div>
                <p>${x.decision === 'mask' ? x.after : x.before}</p>
                <div class="btns"><button type="button" class="btn sm ${x.decision === 'mask' ? 'primary' : ''}" data-hr-name="${i}:mask">가리기 (→ ${x.replacement})</button><button type="button" class="btn sm" data-hr-name="${i}:not-name">그대로 두기</button></div>
              </div>`)
            : html`<p class="dim">따로 볼 이름이 없습니다.</p>`}
          <div class="btns"><button type="button" class="btn primary" data-go="hrRank">다음: 생활역량 순서${raw(ICON.right)}</button></div>
        </aside>
      </div>`
    : '';

  root.innerHTML = html`<h2 class="h2">응답 올리기</h2>${errLine(err)}${noteLine(note)}${uploadCard}${result}`.s;

  const run = (b: HTMLElement | null, text: string, job: () => Promise<void>): void => {
    err = '';
    note = '';
    void busy(b, text, job).then(refresh, (e: unknown) => {
      err = failText(e, '응답을 불러오지 못했습니다. 다시 해 주세요.');
      refresh();
    });
  };

  const fileIn = root.querySelector<HTMLInputElement>('#hrFile');
  on(root, 'click', '[data-hr-act="pick"]', () => fileIn?.click());
  fileIn?.addEventListener('change', () => {
    const f = fileIn.files?.[0];
    if (f) run(null, '', () => sendFile(f, false));
  });
  const drop = root.querySelector<HTMLElement>('[data-hr-act="pick"]');
  drop?.addEventListener('dragover', (e) => e.preventDefault());
  drop?.addEventListener('drop', (e) => {
    e.preventDefault();
    const f = e.dataTransfer?.files?.[0];
    if (f) run(null, '', () => sendFile(f, false));
  });

  root.querySelector<HTMLInputElement>('#hrSheetUrl')?.addEventListener('input', (e) => (sheetUrl = (e.target as HTMLInputElement).value));
  on(root, 'click', '[data-hr-act="sheet"]', (b) => {
    const url = sheetUrl.trim();
    if (!url) {
      err = '응답 스프레드시트 주소를 넣어 주세요.';
      return void refresh();
    }
    // 이미 올린 반이면 로그인 창을 열기 전에 먼저 물음
    if (students) {
      pending = { classId: v.id, kind: 'sheet', url };
      return void refresh();
    }
    // 로그인 창은 누른 그 순간에 열어야 막히지 않음
    const token = sheetToken();
    run(b, '시트를 읽는 중', () => sendSheet(url, false, token));
  });
  on(root, 'click', '[data-hr-act="keep"]', () => {
    pending = null;
    refresh();
  });
  on(root, 'click', '[data-hr-act="replace"]', (b) => {
    const p = pending;
    if (!p) return;
    if (p.kind === 'file') run(b, '바꾸는 중', () => sendFile(p.file, true));
    else {
      const token = sheetToken();
      run(b, '바꾸는 중', () => sendSheet(p.url, true, token));
    }
  });
  on(root, 'click', '[data-hr-name]', (b) => {
    const [i, action] = b.dataset.hrName!.split(':') as [string, 'mask' | 'not-name'];
    const x = names[Number(i)];
    if (!x) return;
    run(b, '저장하는 중', async () => {
      await hrApi.decideName(v.id, x.studentId, { itemId: x.itemId, text: x.text, action });
      setHrView(await hrApi.getClass(v.id));
    });
  });
}

registerScreen({ id: 'hrUpload', render });
