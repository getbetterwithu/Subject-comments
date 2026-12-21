/** 내보내기 화면 (Opus A 담당). 규칙은 docs/UI.md */
import { registerScreen, show } from '../router';
import { currentJob } from '../jobs';
import { html, on, download, flash } from '../ui';
import { work, tab, update } from '../store';
import { exportXlsx } from '../../export/xlsx';
import { art, bindArchive, driveSave, fileSave, message } from './archive';
import { summarize, type ExportSummary } from './export.logic';
import { CHECK_NOTICE } from './rank.logic';

const fmt = (n: number): string => n.toLocaleString('ko-KR');

function skippedText(s: ExportSummary): string {
  const parts: string[] = [];
  if (s.notEnough) parts.push(`근거 부족 ${fmt(s.notEnough)}명`);
  if (s.noDraft) parts.push(`초안 없음 ${fmt(s.noDraft)}명`);
  if (s.noRoom) parts.push(`한도 없음 ${fmt(s.noRoom)}명`);
  return parts.join(', ');
}

registerScreen({
  id: 'export',
  render(root) {
    root.classList.add('body');
    const t = tab();
    const w = work();
    const sum = summarize(t, w);
    const stat = (label: string, n: number, warn = false) =>
      html`<div class="stat"><div class="label">${label}</div><div class="v ${warn && n ? 'warn' : ''}">${fmt(n)}</div></div>`;
    const list = sum.flagged.map(
      (f) => html`<div class="rowline">
        <span><span class="em-stu">${f.name || f.studentId}</span>${f.name ? html` <span class="dim num">${f.studentId}</span>` : ''}</span>
        <span class="chips">${f.over ? html`<span class="chip warn">${fmt(f.bytes)} / ${fmt(f.limit)}바이트</span>` : ''}${f.issues ? html`<span class="chip warn">검토 항목 ${f.issues}건</span>` : ''}</span>
        <button type="button" class="btn" data-go-row="${f.row}">작업 표로 이동</button>
      </div>`,
    );
    const done = sum.exported > 0 && !sum.noDraft && !sum.notEnough && !sum.noRoom;
    const skipped = skippedText(sum);
    const staleNote = sum.staleReview ? ` 이 가운데 ${fmt(sum.staleReview)}명은 다시 검수하기 전 글입니다.` : '';
    root.innerHTML = html`<div class="sc-page">
      <div class="sc-grid">
        <section class="sc-card sc-hero sc-finish"><div>
          <span class="sc-tag">${done ? '초안 작성 완료' : '초안 작성 현황'}</span>
          <h2>${sum.input.subjectName}</h2>
          <p>${sum.exported ? `학생 ${fmt(sum.exported)}명의 초안이 준비되었습니다.${skipped ? ` (${skipped}은 빠집니다.)` : ''}${staleNote}` : '내려받을 초안이 없습니다.'}</p>
          <p class="batch-why" id="checkNotice">${CHECK_NOTICE}</p>
          <div class="sc-actions"><button type="button" class="btn primary" data-act="xlsx" ${sum.exported ? '' : 'disabled'}>엑셀 내려받기</button></div>
          <p class="sc-message" id="exportMsg" role="status"></p>
        </div>${art(done)}</section>
        <section class="sc-card"><h2>작업 보관</h2><p>이어서 편집하려면 작업 파일을 저장하세요.</p>
          <div class="sc-actions">${fileSave()}${driveSave()}</div>
          ${message()}
        </section>
      </div>
      <div class="stats">
        ${stat('내보낼 학생', sum.exported)}
        ${stat('근거 부족', sum.notEnough, true)}
        ${stat('초안 없음', sum.noDraft, true)}
        ${sum.noRoom ? stat('한도 없음', sum.noRoom, true) : ''}
        ${stat('이름 미입력', sum.noName, true)}
        ${stat('분량 초과', sum.over, true)}
      </div>
      ${sum.flagged.length ? html`<div class="card"><div class="label"><span>검토할 학생</span><span class="opt-tag">${fmt(sum.flagged.length)}명</span></div>${list}</div>` : ''}
    </div>`.s;
    bindArchive(root);

    on(root, 'click', '[data-go-row]', (el) => {
      const row = Number(el.dataset.goRow);
      update((x) => void (x.selected = row));
      show('work');
    });
    on(root, 'click', '[data-act=xlsx]', (el) => {
      const s = summarize(t, work());
      if (!s.exported) return;
      try {
        const { fileName, data } = exportXlsx(s.input);
        const job = currentJob();
        const clean = (v: string): string => v.replace(/[\\/:*?"<>|\s\r\n]+/g, '').trim();
        let outName = fileName;
        if (job && t !== 'club') {
          const d = s.input.date ?? new Date();
          const p = (n: number) => String(n).padStart(2, '0');
          const ymd = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
          const subj = clean(job.subject || s.input.subjectName) || '과목';
          const cls = clean(job.classLabel);
          outName = ['세특', subj, ...(cls ? [cls] : []), ymd, `${job.version}차`].join('_') + '.xlsx';
        }
        download(outName, new Blob([data as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
        const msg = root.querySelector<HTMLElement>('#exportMsg');
        const skipped = skippedText(s);
        const staleNote = s.staleReview ? ` · 다시 검수 전 글 ${fmt(s.staleReview)}명 포함` : '';
        if (msg) msg.textContent = `엑셀 파일(${outName})을 내려받았습니다.${skipped ? ` (${skipped}은 빠졌습니다)` : ''}${staleNote}`;
      } catch {
        flash(el, '내려받기 실패');
      }
    });
  },
});
