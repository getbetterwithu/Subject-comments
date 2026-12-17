/** 내보내기 화면 (Opus A 담당). 규칙은 docs/UI.md */
import { registerScreen, show, prevStepButton } from '../router';
import { html, on, download, flash } from '../ui';
import { work, tab, update } from '../store';
import { exportXlsx } from '../../export/xlsx';
import { driveAvailable } from '../../drive';
import { art, bindArchive, driveSave, fileSave, icon, message } from './archive';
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
      html`<div class="stat"><div class="label">${label}</div><div class="v ${warn && n ? 'warn' : ''}">${fmt(n)}</div></div>`;
    const list = sum.flagged.map(
      (f) => html`<div class="rowline">
        <span><span class="em-stu">${f.name || f.studentId}</span>${f.name ? html` <span class="dim num">${f.studentId}</span>` : ''}</span>
        <span class="chips">${f.over ? html`<span class="chip warn">${fmt(f.bytes)} / ${fmt(f.limit)}바이트</span>` : ''}${f.issues ? html`<span class="chip warn">검토 항목 ${f.issues}건</span>` : ''}</span>
        <button type="button" class="btn" data-go-row="${f.row}">작업 표로 이동</button>
      </div>`,
    );
    const done = sum.exported > 0 && !sum.noDraft && !sum.notEnough && !sum.noRoom;
    root.innerHTML = html`<div class="sc-page">
      <div class="sc-grid">
        <section class="sc-card sc-hero sc-finish"><div>
          <span class="sc-tag">${done ? '초안 작성 완료' : '초안 작성 현황'}</span>
          <h2>${sum.input.subjectName}</h2>
          <p>${sum.exported ? `학생 ${fmt(sum.exported)}명의 초안이 준비되었습니다.` : '내려받을 초안이 없습니다.'}</p>
          <div class="sc-actions"><button type="button" class="btn primary" data-act="xlsx" ${sum.exported ? '' : 'disabled'}>엑셀 내려받기</button></div>
        </div>${art(done)}</section>
        <section class="sc-card"><h2>작업 보관</h2><p>이어서 편집하려면 작업 파일을 저장하세요.</p>
          <div class="sc-entry">${icon('file')}<div><b>내 컴퓨터</b><p>작업 파일</p></div>${fileSave()}</div>
          ${driveAvailable() ? html`<div class="sc-entry">${icon('cloud')}<div><b>구글 드라이브</b><p>스프레드시트</p></div>${driveSave()}</div>` : ''}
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
      <div class="actionbar actfoot">${prevStepButton('export')}</div>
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
        download(fileName, new Blob([data as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      } catch {
        flash(el, '내려받기 실패');
      }
    });
  },
});
