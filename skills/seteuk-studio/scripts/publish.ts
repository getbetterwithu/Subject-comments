/**
 * 결과 내보내기: 엑셀(앱의 내보내기 코드 buildWorkbook + 검수 시트)과 HTML 한 파일.
 * HTML에는 학생별 코멘트 칸이 있고, 「코멘트 내려받기」로 받은 JSON을 실행기의 --notes로 넘기면
 * 그 코멘트가 해당 학생의 「다시 만들기」 지시가 된다. 서버·외부 연결 없음(보안 정책으로 막음).
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as XLSX from 'xlsx';
import { buildWorkbook, writeXlsx } from '../../../src/export/xlsx';
import { StudioError } from './agent';

export interface StudentResult {
  /** 응답 번호(설문 엑셀에서 제목 줄 다음 N번째 응답) */
  no: number;
  status: string;
  draft: string;
  bytes: number;
  /** 48-13: 분량 허용 범위 하한에 못 미침(지어내서 채우지 않음) */
  short?: boolean;
  autoFixed: number;
  rounds: number;
  calls: number;
  checks: string[];
  fixes: { reasons: string[]; changes: { before: string; after: string; reason: string }[] }[];
  activities: string[];
  answers: { q: string; a: string }[];
  note: string;
  /** 초안을 만들지 않은 사유(근거 부족·오류 등). 초안이 있으면 비움 */
  reason?: string;
}

export interface Report {
  title: string;
  date: Date;
  limit: number;
  target: number;
  common: boolean;
  activities: string[];
  guide: { commit: string; generatedAt: string; intact: boolean; drift: string[] };
  results: StudentResult[];
}

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const ymd = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** 초안이 없는 학생의 사유(근거 부족·오류 등). 초안이 있으면 비움 */
const reasonOf = (x: StudentResult): string => (x.draft.trim() ? '' : (x.reason ?? '').trim());

/** 검수 시트의 「확인할 곳」: 남은 지적과 초안을 만들지 않은 사유 */
const checksOf = (x: StudentResult): string => {
  const reason = reasonOf(x);
  return [...(reason ? [reason] : []), ...x.checks].join('\n');
};

export function buildXlsx(r: Report): Uint8Array {
  // 초안이 없는 학생(근거 부족·오류)도 빈 행으로 남겨 응답 번호와 행을 맞춤
  // 앱의 내보내기 표를 그대로 쓰되, 학번 칸에는 응답 번호를 넣고 이름 칸은 비움(이름·학번을 파일에 쓰지 않음)
  const wb = r.results.length
    ? buildWorkbook({ subjectName: r.title, subject: r.results.map((x) => ({ studentId: String(x.no), name: '', text: x.draft })) })
    : XLSX.utils.book_new();
  const ws = wb.SheetNames[0] ? wb.Sheets[wb.SheetNames[0]] : undefined;
  const reasons = r.results.map(reasonOf);
  if (ws) {
    ws['A1'] = { t: 's', v: '응답 번호' };
    ws['B1'] = { t: 's', v: '이름(직접 입력)' };
    if (reasons.some(Boolean)) {
      ws['E1'] = { t: 's', v: '사유' };
      reasons.forEach((reason, i) => {
        if (reason) ws[XLSX.utils.encode_cell({ r: i + 1, c: 4 })] = { t: 's', v: reason };
      });
      const range = XLSX.utils.decode_range(ws['!ref'] ?? 'A1:D1');
      range.e.c = Math.max(range.e.c, 4);
      range.e.r = Math.max(range.e.r, reasons.length);
      ws['!ref'] = XLSX.utils.encode_range(range);
      const cols = ws['!cols'] ?? [];
      cols[4] = { wch: 50 };
      ws['!cols'] = cols;
    }
  }
  const review = XLSX.utils.aoa_to_sheet([
    ['응답 번호', '상태', '바이트', '분량', '자동 수정', '확인할 곳', '참여 활동'],
    ...r.results.map((x) => [x.no, x.status, x.bytes, x.short ? '분량 부족' : '', x.autoFixed, checksOf(x), x.activities.join(', ')]),
  ]);
  review['!cols'] = [{ wch: 9 }, { wch: 14 }, { wch: 7 }, { wch: 9 }, { wch: 8 }, { wch: 80 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(wb, review, '검수');
  return writeXlsx(wb);
}

/** 코멘트 칸: 브라우저에 임시 저장하고, 내려받기로 JSON 파일을 만듦 */
const SCRIPT = `(function(){
var key='seteuk-notes:'+document.body.dataset.run;
var boxes=[].slice.call(document.querySelectorAll('textarea[data-row]'));
var saved={};try{saved=JSON.parse(localStorage.getItem(key)||'{}')}catch(e){}
boxes.forEach(function(b){if(saved[b.dataset.row])b.value=saved[b.dataset.row];b.addEventListener('input',save)});
function collect(){var o={};boxes.forEach(function(b){if(b.value.trim())o[b.dataset.row]=b.value.trim()});return o}
function save(){try{localStorage.setItem(key,JSON.stringify(collect()))}catch(e){}var n=Object.keys(collect()).length;document.getElementById('count').textContent=n?('코멘트 '+n+'건'):''}
save();
document.getElementById('download').addEventListener('click',function(){
var blob=new Blob([JSON.stringify({format:'seteuk-studio-notes',version:1,rows:collect()},null,1)],{type:'application/json'});
var a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='comments.json';document.body.appendChild(a);a.click();
setTimeout(function(){URL.revokeObjectURL(a.href);a.remove()},1000)});
})();`;

export function buildHtml(r: Report): string {
  const hash = createHash('sha256').update(SCRIPT, 'utf8').digest('base64');
  const run = createHash('sha256').update(JSON.stringify([r.title, ymd(r.date), r.results.map((x) => x.no)])).digest('hex').slice(0, 12);
  const counts = new Map<string, number>();
  for (const x of r.results) {
    const k = x.status.replace(/ \d+건$/, '');
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const summary = [...counts].map(([k, n]) => `${esc(k)} ${n}명`).join(' · ');
  const stateClass = (s: string): string => (s === '검수 통과' ? 'pass' : s.startsWith('선생님 확인') ? 'check' : 'other');
  const articles = r.results.map((x) => {
    const fixes = x.fixes.length
      ? `<details><summary>자동 수정 ${x.fixes.length}회</summary><ol>${x.fixes.map((f) => `<li>${f.changes.length
        ? `<ul>${f.changes.map((c) => `<li><del>${esc(c.before)}</del> → <ins>${esc(c.after)}</ins> <span class="why">${esc(c.reason)}</span></li>`).join('')}</ul>`
        : `<p class="why">${esc(f.reasons.join(' / '))}</p>`}</li>`).join('')}</ol></details>`
      : '';
    const checks = x.checks.length ? `<ul class="checks">${x.checks.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : '';
    const answers = `<details><summary>학생 응답(이름 가림)</summary><dl>${x.answers.map((a) => `<dt>${esc(a.q)}</dt><dd>${esc(a.a || '—')}</dd>`).join('')}</dl></details>`;
    return `<article id="r${x.no}">
<header><h2>응답 ${x.no}번</h2><span class="state ${stateClass(x.status)}">${esc(x.status)}</span>${x.short ? '<span class="state short">분량 부족</span>' : ''}</header>
<p class="meta">${x.bytes} / ${r.limit}바이트(목표 ${r.target}) · 자동 수정 ${x.autoFixed}곳(${x.rounds}회 돌림) · AI 호출 ${x.calls}회${x.activities.length ? ` · 활동: ${esc(x.activities.join(', '))}` : ''}</p>
${x.draft ? `<p class="draft">${esc(x.draft)}</p>` : `<p class="draft empty">초안 없음${reasonOf(x) ? `: ${esc(reasonOf(x))}` : ''}</p>`}
${x.note ? `<p class="note">이번에 반영한 코멘트: ${esc(x.note)}</p>` : ''}
${checks}${fixes}${answers}
<label>코멘트(다시 쓸 때 지시로 넘어감)<textarea data-row="${x.no}" rows="2"></textarea></label>
</article>`;
  }).join('\n');
  const guideLine = `규칙 생성물 ${esc(r.guide.commit.slice(0, 7) || '?')}(${esc(r.guide.generatedAt.slice(0, 10))})${
    !r.guide.intact ? ' · 생성물 무결성 확인 실패' : ''}${r.guide.drift.length ? ` · 앱과 다른 곳: ${esc(r.guide.drift.join(', '))}` : ' · 앱과 같음'}`;
  return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${hash}'; base-uri 'none'; form-action 'none'">
<title>${esc(r.title)} 세특 초안</title>
<style>
:root{--ink:#1f2933;--sub:#52606d;--line:#d9e2ec;--bg:#fff;--pass:#1b7f4b;--check:#a15c07;--card:#f7f9fb}
@media (prefers-color-scheme:dark){:root{--ink:#e4e7eb;--sub:#9aa5b1;--line:#3e4c59;--bg:#14191f;--pass:#5fd39a;--check:#f0b35a;--card:#1c232b}}
body{max-width:48rem;margin:0 auto;padding:1.5rem 1rem 4rem;background:var(--bg);color:var(--ink);font:1rem/1.75 system-ui,-apple-system,"Apple SD Gothic Neo",sans-serif;word-break:keep-all;overflow-wrap:anywhere}
h1{font-size:1.4rem;margin:0 0 .3rem}h2{font-size:1.05rem;margin:0}
.lead,.meta,.why,summary{color:var(--sub);font-size:.9rem}
article{padding:1.2rem 0;border-top:1px solid var(--line)}
article header{display:flex;gap:.6rem;align-items:center}
.state{font-size:.85rem;padding:0 .5rem;border-radius:1rem;border:1px solid currentColor}
.pass{color:var(--pass)}.check{color:var(--check)}.other{color:var(--sub)}.short{color:var(--check)}
.draft{white-space:pre-wrap;background:var(--card);padding:.8rem 1rem;border-radius:.5rem}
.empty{color:var(--sub)}.checks li{color:var(--check)}
del{opacity:.7}ins{text-decoration:none;font-weight:600}
dt{font-weight:600;margin-top:.4rem}dd{margin:0 0 0 1rem}
label{display:block;margin-top:.6rem;font-size:.9rem;color:var(--sub)}
textarea{display:block;width:100%;box-sizing:border-box;margin-top:.3rem;font:inherit;color:var(--ink);background:var(--card);border:1px solid var(--line);border-radius:.4rem;padding:.4rem .6rem}
.bar{position:sticky;top:0;background:var(--bg);padding:.6rem 0;display:flex;gap:.8rem;align-items:center;border-bottom:1px solid var(--line);z-index:1}
button{font:inherit;padding:.35rem .9rem;border-radius:.4rem;border:1px solid var(--line);background:var(--card);color:var(--ink);cursor:pointer}
</style></head><body data-run="${run}"><main>
<h1>${esc(r.title)} 세특 초안</h1>
<p class="lead">${esc(ymd(r.date))} · ${r.results.length}명 · ${summary}<br>${r.common ? '공통과목(1·2학기 합산 한도) · ' : ''}한도 ${r.limit}바이트, 목표 ${r.target}바이트 · 모든 학생 공통 활동: ${r.activities.length ? esc(r.activities.join(', ')) : '없음(학생이 고른 활동은 각 초안에 들어 있음)'}<br>
학생은 응답 번호로만 표시합니다(설문 엑셀의 제목 줄 다음 N번째 응답). 초안은 학생 응답에 근거한 AI 초안이므로, 「선생님 확인」 항목과 사실 관계를 확인한 뒤 쓰세요.<br>${guideLine}</p>
<div class="bar"><button id="download" type="button">코멘트 내려받기</button><span id="count" class="meta"></span></div>
${articles}
</main><script>${SCRIPT}</script></body></html>`;
}

/** 두 파일을 새로 씀(덮어쓰지 않음). 쓰기 전에 이름·학번을 한 번 더 찾아 있으면 쓰지 않음 */
export function publish(out: string, r: Report, hits: (text: string) => number): string[] {
  const html = buildHtml(r);
  const xlsx = buildXlsx(r);
  const wb = XLSX.read(xlsx, { type: 'array' });
  const cells = wb.SheetNames.map((n) => XLSX.utils.sheet_to_csv(wb.Sheets[n]!)).join('\n');
  // 보안 정책 해시·실행 표시(무작위 글자)는 빼고 찾음
  const body = html.replace(/'sha256-[^']+'/g, '').replace(/data-run="[0-9a-f]+"/, '');
  if (hits(body) || hits(cells)) throw new StudioError('결과에 학생 식별 정보가 남아 파일을 쓰지 않았습니다.');
  writeFileSync(join(out, 'result.html'), html, { flag: 'wx', mode: 0o600 });
  writeFileSync(join(out, 'result.xlsx'), xlsx, { flag: 'wx', mode: 0o600 });
  return ['result.html', 'result.xlsx'];
}
