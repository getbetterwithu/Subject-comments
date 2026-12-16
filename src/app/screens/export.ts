/** 내보내기 화면 (Opus A 담당). 규칙은 docs/UI.md */
import { registerScreen, show } from '../router';
import { html, on, download, flash } from '../ui';
import { work, tab, update } from '../store';
import { exportXlsx } from '../../export/xlsx';
import { summarize } from './export.logic';

const fmt = (n: number): string => n.toLocaleString('ko-KR');

registerScreen({
  id: 'export',
  render(root) {
    root.classList.add('body');
    const t = tab();
    const w = work();
    const sum = summarize(t, w);
    const stat = (label: string, n: number, warn = false) =>
      html`<div class="stat"><div class="label">${label}</div><div class="${warn && n ? 'stat-warn' : 'stat-acc'}" style="font-size:33px;font-weight:800">${fmt(n)}</div></div>`;
    const list = sum.flagged.map(
      (f) => html`<div class="rowline">
        <span><b>${f.studentId}</b> ${f.name}</span>
        <span class="chips">${f.over ? html`<span class="chip warn">${fmt(f.bytes)} / ${fmt(f.limit)}바이트</span>` : ''}${f.issues ? html`<span class="chip">검수 ${f.issues}</span>` : ''}</span>
        <button type="button" class="btn sm" data-go-row="${f.row}">작업 표</button>
      </div>`,
    );
    root.innerHTML = html`<h2 class="h2">내보내기</h2>
      <div class="grid2 half" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">
        ${stat('받을 학생', sum.exported)}
        ${stat('근거 부족', sum.notEnough, true)}
        ${stat('초안 없음', sum.noDraft, true)}
        ${sum.noRoom ? stat('한도 없음', sum.noRoom, true) : ''}
        ${stat('이름 빈 학생', sum.noName, true)}
        ${stat('바이트 초과', sum.over, true)}
      </div>
      ${sum.flagged.length ? html`<div class="card"><div class="label">다시 볼 학생<span class="opt-tag">${fmt(sum.flagged.length)}명</span></div>${list}</div>` : ''}
      <div class="btns">
        <button type="button" class="btn primary" data-act="xlsx" ${sum.exported ? '' : 'disabled'}>엑셀로 받기</button>
      </div>`.s;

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
        download(fileName, new Blob([data as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      } catch {
        flash(el, '내려받기 실패');
      }
    });
  },
});
