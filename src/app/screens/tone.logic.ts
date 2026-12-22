/**
 * 말투 화면 붙여넣기의 순수 계산: 엑셀·구글 시트·한글 표에서 여러 칸을 복사해 붙이면 칸 하나를 예전 세특 하나로 나눔.
 * 화면 처리는 tone.ts.
 */

/**
 * 예전 세특을 몇 편까지 받는지. AI에 보내는 글 양(말투 지침 요청 한 번)을 지나치게 늘리지 않으려는 상한.
 * 지금까지 코드에 상한이 없어 새로 둔 값이며, 소유자가 바꿀 수 있게 이름 붙여 한 곳에 둠.
 */
export const MAX_TONE_SAMPLES = 30;
/** 이보다 짧은 칸은 세특 글이 아니라고 보고 건너뜀 */
export const MIN_SAMPLE_CHARS = 5;

/** 표 칸 하나의 글: <br>은 줄바꿈으로, 나머지 태그는 글만 */
function cellText(cell: Element): string {
  const clone = cell.cloneNode(true) as Element;
  clone.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  return (clone.textContent ?? '').replace(/\r\n?/g, '\n').replace(/ /g, ' ');
}

/** html 클립보드에서 표 칸들(행 → 열 순서). 표가 없으면 null */
export function cellsFromHtml(htmlText: string): string[] | null {
  if (!htmlText || !/<table[\s>]/i.test(htmlText) || typeof DOMParser === 'undefined') return null;
  const doc = new DOMParser().parseFromString(htmlText, 'text/html');
  const table = doc.querySelector('table');
  if (!table) return null;
  const out: string[] = [];
  table.querySelectorAll('tr').forEach((tr) => {
    tr.querySelectorAll('td,th').forEach((td) => out.push(cellText(td)));
  });
  return out;
}

/**
 * 엑셀식 TSV: 칸은 탭, 행은 줄바꿈. 따옴표로 감싼 칸 안의 줄바꿈·탭은 칸의 일부이고 「""」는 따옴표 하나.
 * 탭도 따옴표 칸도 없으면 null(평범한 글).
 */
export function cellsFromTsv(plain: string): string[] | null {
  if (!plain) return null;
  const text = plain.replace(/\r\n?/g, '\n');
  const quoted = /(^|[\t\n])"/.test(text) && /"($|[\t\n])/.test(text);
  if (!text.includes('\t') && !quoted) return null;
  const cells: string[] = [];
  let cur = '';
  let i = 0;
  let inQ = false;
  let atStart = true;
  while (i < text.length) {
    const ch = text[i]!;
    if (inQ) {
      if (ch === '"' && text[i + 1] === '"') {
        cur += '"';
        i += 2;
        continue;
      }
      if (ch === '"') {
        inQ = false;
        i++;
        continue;
      }
      cur += ch;
      i++;
      continue;
    }
    if (ch === '"' && atStart) {
      inQ = true;
      atStart = false;
      i++;
      continue;
    }
    if (ch === '\t' || ch === '\n') {
      cells.push(cur);
      cur = '';
      atStart = true;
      i++;
      continue;
    }
    cur += ch;
    atStart = false;
    i++;
  }
  if (cur !== '' || !text.endsWith('\n')) cells.push(cur);
  return cells;
}

/**
 * 붙여 넣은 내용을 칸들로 나눌지. 표(html)를 먼저 보고, 없으면 TSV. 칸이 2개 미만이면 null(평범한 붙여넣기).
 */
export function pasteCells(htmlText: string, plain: string): string[] | null {
  const fromHtml = cellsFromHtml(htmlText);
  const cells = fromHtml ?? cellsFromTsv(plain);
  if (!cells) return null;
  const nonEmpty = cells.filter((c) => c.trim());
  return nonEmpty.length >= 2 ? cells : null;
}

/** 칸을 세특으로 쓸지: 빈 칸·숫자뿐·너무 짧음·제목처럼 짧고 끝맺음이 없는 칸은 건너뜀 */
export function sortCells(cells: string[]): { kept: string[]; skipped: number } {
  const kept: string[] = [];
  let skipped = 0;
  for (const raw of cells) {
    const t = raw.trim();
    if (!t) continue;
    const len = [...t].length;
    const numeric = /^[\d\s.,:/~%()\-]+$/.test(t);
    const titleLike = len < 15 && !/[.다함임음됨]$/.test(t);
    if (len < MIN_SAMPLE_CHARS || numeric || titleLike) {
      skipped++;
      continue;
    }
    kept.push(t);
  }
  return { kept, skipped };
}

/**
 * 나눈 글을 상자들에 넣음: 붙여 넣은 상자가 비어 있으면 그 상자부터, 채워져 있으면 그 아래에 새 상자로.
 * 상한을 넘는 글은 넣지 않고 그 수를 돌려줌.
 */
export function mergeIntoSamples(samples: string[], at: number, kept: string[], max = MAX_TONE_SAMPLES): { samples: string[]; added: number; dropped: number } {
  const list = samples.length ? [...samples] : [''];
  const i = Math.min(Math.max(0, at), list.length - 1);
  const filledNow = list.filter((s) => s.trim()).length - (list[i]!.trim() ? 0 : 0);
  const room = Math.max(0, max - filledNow);
  const take = kept.slice(0, room);
  const dropped = kept.length - take.length;
  if (!take.length) return { samples: list, added: 0, dropped };
  if (!list[i]!.trim()) list.splice(i, 1, ...take);
  else list.splice(i + 1, 0, ...take);
  return { samples: list, added: take.length, dropped };
}

/** 화면에 보일 한 줄 안내 */
export function pasteNote(added: number, skipped: number, dropped: number, max = MAX_TONE_SAMPLES, kindLabel = '예전에 작성한 세부능력 및 특기사항'): string {
  const parts = [`칸 ${added}개를 ${kindLabel} ${added}개로 나눠 넣었습니다`];
  if (skipped) parts.push(`비었거나 짧은 칸·제목·숫자뿐인 칸 ${skipped}개는 건너뛰었습니다`);
  if (dropped) parts.push(`${kindLabel}은 ${max}편까지 받으므로 넘친 ${dropped}개는 넣지 않았습니다`);
  return parts.join(' · ');
}
