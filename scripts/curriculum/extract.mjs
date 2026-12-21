/**
 * 고시 원문에서 중학교 단원·성취기준·해설을 뽑는다.
 *
 * 성취기준 문장은 텍스트 원문에서 줄만 잇는다(줄 끝 공백이 있으면 단어 사이, 없으면 단어가 끊긴 것).
 * 단원 소속은 PDF 쪽 배열(pdftotext -layout)을 따른다. 텍스트 추출은 쪽 경계에서 해설이 성취기준 사이에 끼인다.
 *
 *   node scripts/curriculum/extract.mjs
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
const gazette = 'C:/Workspace/99_outputs/Subject-comments/2026-12-21_교육과정원문';
const dataDir = join(root, 'src/curriculum/data');

const book2022 = (name) => ({
  pdf: `${gazette}/2022/${name}.pdf`,
  txt: `${gazette}/2022/${name}.txt`,
});

/** @type {{ subject: string, revision: '2022' | '2015', pdf: string, txt: string, code: RegExp }[]} */
const JOBS = [
  { subject: '수학', revision: '2022', ...book2022('[별책8] 수학과 교육과정'), code: /^9수\d{2}-\d{2}$/ },
  { subject: '과학', revision: '2022', ...book2022('[별책9] 과학과 교육과정'), code: /^9과\d{2}-\d{2}$/ },
  { subject: '한문', revision: '2022', ...book2022('[별책17] 한문과 교육과정'), code: /^9한\d{2}-\d{2}$/ },
  { subject: '국어', revision: '2022', ...book2022('[별책5] 국어과 교육과정'), code: /^9국\d{2}-\d{2}$/ },
  { subject: '도덕', revision: '2022', ...book2022('[별책6] 도덕과 교육과정'), code: /^9도\d{2}-\d{2}$/ },
  { subject: '사회', revision: '2022', ...book2022('[별책7] 사회과 교육과정'), code: /^9사\([^)]+\)\d{2}-\d{2}$/ },
  { subject: '역사', revision: '2022', ...book2022('[별책7] 사회과 교육과정'), code: /^9역\d{2}-\d{2}$/ },
  { subject: '영어', revision: '2022', ...book2022('[별책14] 영어과 교육과정'), code: /^9영\d{2}-\d{2}$/ },
  { subject: '음악', revision: '2022', ...book2022('[별책12] 음악과 교육과정'), code: /^9음\d{2}-\d{2}$/ },
  { subject: '미술', revision: '2022', ...book2022('[별책13] 미술과 교육과정'), code: /^9미\d{2}-\d{2}$/ },
  { subject: '체육', revision: '2022', ...book2022('[별책11] 체육과 교육과정'), code: /^9체\d{2}-\d{2}$/ },
  {
    subject: '기술가정',
    revision: '2022',
    ...book2022('[별책10] 실과(기술가정)정보과 교육과정(제2022-33호)'),
    code: /^9기가\d{2}-\d{2}$/,
  },
  {
    subject: '정보',
    revision: '2022',
    ...book2022('[별책10] 실과(기술가정)정보과 교육과정(제2022-33호)'),
    code: /^9정\d{2}-\d{2}$/,
  },
  { subject: '진로', revision: '2022', ...book2022('[별책18] 중학교 선택 교과 교육과정'), code: /^9진로\d{2}-\d{2}$/ },
];

/** 해설 글머리. 과마다 •, Ÿ, 전용 영역 글자가 섞인다. */
const BULLET = '(?:[•∙·・Ÿ▪‣]|[\\uF000-\\uF8FF])';

const fixes = JSON.parse(readFileSync(join(here, 'spacing-fixes.json'), 'utf8'));
const shortOverrides = JSON.parse(readFileSync(join(here, 'shorts.json'), 'utf8'));

const pdfCache = new Map();

function pdfLayout(pdf) {
  if (pdfCache.has(pdf)) return pdfCache.get(pdf);
  const dir = mkdtempSync(join(tmpdir(), 'cur-'));
  const out = join(dir, 'layout.txt');
  const run = spawnSync('pdftotext', ['-layout', '-enc', 'UTF-8', pdf, out], { encoding: 'utf8' });
  if (run.status !== 0) {
    rmSync(dir, { recursive: true, force: true });
    throw new Error(`pdftotext 실패: ${pdf}\n${run.stderr || run.stdout}`);
  }
  const text = readFileSync(out, 'utf8');
  rmSync(dir, { recursive: true, force: true });
  pdfCache.set(pdf, text);
  return text;
}

/** PDF 글이 텍스트 글의 앞부분이면, 뒤에 끼어든 다른 절을 잘라 낸다. */
function alignToPdf(spaced, pdfJoined) {
  const target = pdfJoined.replace(/\s+/g, '');
  let i = 0;
  let j = 0;
  while (i < spaced.length && j < target.length) {
    if (/\s/.test(spaced[i])) {
      i += 1;
      continue;
    }
    if (spaced[i] !== target[j]) return null;
    i += 1;
    j += 1;
  }
  if (j !== target.length) return null;
  return spaced.slice(0, i).replace(/[ \t]+/g, ' ').trim();
}

function furniture(s) {
  if (/^<<p\d+>>$/.test(s)) return true;
  if (/^\d{1,3}$/.test(s)) return true;
  if (/^(수학과|과학과|한문과|국어과|사회과|도덕과|영어과|체육과|음악과|미술과)\s*교육과정$/.test(s)) return true;
  if (/^공통 교육과정/.test(s) && s.length < 80) return true;
  if (s === '공통 교육과정') return true;
  if (/교육과정$/.test(s) && s.length <= 36) return true;
  return false;
}

function middleSlice(pdfText, codeRe) {
  const firstRe = new RegExp(`\\[(${codeRe.source.slice(1, -1)})\\]`);
  const first = pdfText.search(firstRe);
  if (first < 0) throw new Error(`성취기준 시작을 찾지 못함: ${codeRe}`);
  const back = pdfText.slice(Math.max(0, first - 2000), first);
  const marks = ['[중학교', '나. 성취기준'];
  let rel = -1;
  for (const m of marks) {
    const at = back.lastIndexOf(m);
    if (at > rel) rel = at;
  }
  const start = rel >= 0 ? first - back.length + rel : first;
  const rest = pdfText.slice(start);
  const end = rest.search(/\n[ \t]*3\.\s*교수/);
  if (end < 0) throw new Error(`중학교 성취기준 끝을 찾지 못함: ${codeRe}`);
  return rest.slice(0, end);
}

function nextContent(lines, from) {
  for (let i = from; i < lines.length; i++) {
    const s = lines[i].trim();
    if (!s || furniture(s)) continue;
    return s;
  }
  return '';
}

/**
 * PDF 쪽 배열에서 영역·소제목·부호 순서를 읽는다.
 * @returns {{ area: string, areaN: number, name: string, codes: string[] }[]}
 */
function unitsFromPdf(slice, codeRe) {
  const lines = slice.split(/\n/).map((l) => l.replace(/\f/g, ''));
  /** @type {{ area: string, areaN: number, name: string, codes: string[] }[]} */
  const units = [];
  let area = '';
  let areaN = 0;
  /** @type {{ area: string, areaN: number, name: string, codes: string[] } | null} */
  let unit = null;
  let mode = 'body';

  const open = (name) => {
    unit = { area, areaN, name, codes: [] };
    units.push(unit);
  };

  for (let i = 0; i < lines.length; i++) {
    const s = lines[i].trim();
    if (!s || furniture(s)) continue;
    if (/^\(가\)/.test(s)) { mode = 'note'; continue; }
    if (/^\(나\)/.test(s)) { mode = 'apply'; continue; }
    const areaM = s.match(/^\((\d+)\)\s+(\S.*)$/);
    if (areaM && !/교수|평가/.test(areaM[2])) {
      areaN = Number(areaM[1]);
      area = areaM[2].replace(/\s+/g, ' ').trim();
      unit = null;
      mode = 'body';
      continue;
    }
    if (mode !== 'body') continue;
    const codeM = s.match(/^\[([^\]]+)\]/);
    if (codeM && codeRe.test(codeM[1])) {
      if (!unit) open(area);
      unit.codes.push(codeM[1]);
      continue;
    }
    if (new RegExp(`^${BULLET}`).test(s) || /^<탐구/.test(s) || /^\(/.test(s)) continue;
    const nxt = nextContent(lines, i + 1);
    const nxtCode = nxt.match(/^\[([^\]]+)\]/);
    if (nxtCode && codeRe.test(nxtCode[1]) && !/다\.\s*$/.test(s) && s.length <= 40) {
      open(s.replace(/\s+/g, ' ').trim());
    }
  }
  return units;
}

/** 텍스트 원문에서 성취기준 문장과 해설을 부호별로 잇는다. */
function textsFromTxt(txt, codeRe) {
  const lines = txt.split(/\n/).map((l) => l.replace(/\r$/, ''));
  /** @type {Map<string, string>} */
  const texts = new Map();
  /** @type {Map<string, string>} */
  const notes = new Map();
  /** @type {{ kind: 'text' | 'note', codes: string[], parts: string[] } | null} */
  let cur = null;

  const piece = (raw, body) => {
    const core = body.replace(/\s+$/g, '').replace(/^\s+/g, '');
    return /\s$/.test(raw) ? `${core} ` : core;
  };
  const flush = () => {
    if (!cur) return;
    const joined = cur.parts.join('').replace(/[ \t]+/g, ' ').trim();
    const map = cur.kind === 'text' ? texts : notes;
    for (const code of cur.codes) {
      if (map.has(code)) throw new Error(`부호가 두 번 나옴: ${code} (${cur.kind})`);
      map.set(code, joined);
    }
    cur = null;
  };

  for (const raw of lines) {
    const s = raw.trim();
    if (!s || furniture(s)) continue;
    if (/^\(가\)|^\(나\)|^\(\d+\)\s+\S|^나\.\s*성취기준|^3\.\s*교수|^<탐구/.test(s)) {
      flush();
      continue;
    }
    const noteM = s.match(new RegExp(`^${BULLET}\\s*\\[([^\\]]+)\\]\\s*(.*)$`));
    if (noteM) {
      flush();
      const codes = expandNoteCodes(noteM[1], codeRe);
      if (codes.length) cur = { kind: 'note', codes, parts: [piece(raw, noteM[2])] };
      continue;
    }
    const codeM = s.match(/^\[([^\]]+)\]\s*(.*)$/);
    if (codeM && codeRe.test(codeM[1])) {
      flush();
      cur = { kind: 'text', codes: [codeM[1]], parts: [piece(raw, codeM[2])] };
      continue;
    }
    if (!cur) continue;
    // 성취기준은 한 문장이다. 다음 줄이 소제목이면 붙이지 않는다. 해설은 문장이 여러 개다.
    if (cur.kind === 'text' && /다\.\s*$/.test(cur.parts.join('').trim())) {
      flush();
      continue;
    }
    cur.parts.push(piece(raw, s));
  }
  flush();
  return { texts, notes };
}

function flat(s) {
  return s.replace(/\s+/g, '');
}

/** PDF 쪽 배열에서 성취기준·해설 글자를 이어, 텍스트 원문과 같은지 본다. */
function pdfBodies(slice, codeRe, names) {
  const lines = slice.split(/\n/).map((l) => l.replace(/\f/g, ''));
  /** @type {Map<string, string[]>} */
  const bodies = new Map();
  /** @type {Map<string, string[]>} */
  const notes = new Map();
  /** @type {{ kind: 'text' | 'note', codes: string[] } | null} */
  let cur = null;
  const add = (part) => {
    if (!cur) return;
    const map = cur.kind === 'text' ? bodies : notes;
    for (const code of cur.codes) {
      if (!map.has(code)) map.set(code, []);
      map.get(code).push(part.trim());
    }
  };
  for (const raw of lines) {
    const s = raw.trim();
    if (!s || furniture(s)) continue;
    if (/^\(가\)|^\(나\)|^\(\d+\)\s+\S|^<탐구/.test(s) || names.has(s)) { cur = null; continue; }
    const noteM = s.match(new RegExp(`^${BULLET}\\s*\\[([^\\]]+)\\]\\s*(.*)$`));
    if (noteM) {
      const codes = expandNoteCodes(noteM[1], codeRe);
      cur = codes.length ? { kind: 'note', codes } : null;
      if (cur) add(noteM[2]);
      continue;
    }
    const codeM = s.match(/^\[([^\]]+)\]\s*(.*)$/);
    if (codeM && codeRe.test(codeM[1])) {
      cur = { kind: 'text', codes: [codeM[1]] };
      add(codeM[2]);
      continue;
    }
    if (new RegExp(`^${BULLET}`).test(s)) { cur = null; continue; }
    add(s);
  }
  const joinMap = (map) => new Map([...map].map(([k, parts]) => [k, parts.join('')]));
  return { bodies: joinMap(bodies), notes: joinMap(notes) };
}

function applyFixes(s) {
  let out = s;
  for (const fix of fixes) {
    if (out.includes(fix.from)) out = out.split(fix.from).join(fix.to);
  }
  return out;
}

const VERB = '알고|이해하고|이해한다|설명할|설명하고|인식하고|인식할|판단할|판단하고|구할|구하고|나타내고|나타낼|표현할|표현하고|분류할|조사하고|탐구하고|활용하여|해결하고|추론할|제안할|토의하고|실천할|발표할|정당화할|판별할|작도하고|풀어|풀 |비교하여|비교하고|구분할|해석할|분석할|분석하고|설계할|적용하여|파악하고|파악한다|구별한다|구별하고|읽고|읽는다|풀이한다|기른다|함양한다|말할|정리하여|선택하여|이끌어낼|그릴|할';

function cutAt(s, n) {
  if (s.length <= n) return s;
  const slice = s.slice(0, n);
  const sp = slice.lastIndexOf(' ');
  return (sp >= 4 ? slice.slice(0, sp) : slice).trim();
}

/** 절에서 동사 앞의 목적 낱말. 원문에 있는 말만 남긴다. */
function nounish(clause) {
  let d = clause.trim().replace(/^(?:다양한 상황을 이용하여|구체적인 모형이나 공학 도구를 이용하여|공학 도구를 이용하여|자료를 수집하여|자료를 이용하여)\s*/, '');
  const m = d.match(new RegExp(`^(.+?)(?:을|를)\\s+(?:${VERB})`));
  let head = (m ? m[1] : d.replace(new RegExp(`\\s*(?:${VERB}).*$`), '')).trim();
  const used = head.match(/^(.+?)를 이용하여\s+(.+)$/);
  if (used && used[2].length >= 2) head = used[2];
  return head.replace(/\s+/g, ' ').trim();
}

/** 동사가 나오기 전까지의 쉼표는 한 덩어리로 본다. */
function clausesOf(s) {
  const parts = s.split(/\s*,\s*/);
  const merged = [];
  let buf = '';
  const verbRe = new RegExp(VERB);
  for (const p of parts) {
    buf = buf ? `${buf}, ${p}` : p;
    if (verbRe.test(buf)) {
      merged.push(buf);
      buf = '';
    }
  }
  if (buf) merged.push(buf);
  return merged;
}

function makeShort(code, text) {
  if (shortOverrides[code]) return shortOverrides[code];
  const s = text.replace(/\s+/g, ' ').trim().replace(/\.$/, '');
  const heads = clausesOf(s).map(nounish).filter((h) => h.length >= 2 && !/^(?:그|이를|이러한|이런|이)(?:\s|$)/.test(h));
  const first = heads[0] || s;
  if (first.length <= 20) return first;
  const fit = heads.filter((h) => h.length <= 20);
  if (fit.length) return fit[fit.length - 1];
  return cutAt(first, 20);
}

/** 해설 부호. 9과06-02∼03처럼 범위를 두 부호로 펼친다. */
function expandNoteCodes(inside, codeRe) {
  const out = [];
  for (const bit of inside.split(/\s*,\s*/)) {
    const range = bit.match(/^(.*?)-(\d{2})\s*[∼~～]\s*(\d{2})$/);
    if (range) {
      for (let n = Number(range[2]); n <= Number(range[3]); n++) {
        const code = `${range[1]}-${String(n).padStart(2, '0')}`;
        if (codeRe.test(code)) out.push(code);
      }
      continue;
    }
    if (codeRe.test(bit)) out.push(bit);
  }
  return out;
}

function build(job) {
  const pdfText = pdfLayout(job.pdf);
  const txt = readFileSync(job.txt, 'utf8');
  const slice = middleSlice(pdfText, job.code);
  const unitsPdf = unitsFromPdf(slice, job.code);
  const { texts, notes } = textsFromTxt(txt, job.code);
  const names = new Set(unitsPdf.flatMap((u) => [u.name, u.area]));
  const pdf = pdfBodies(slice, job.code, names);
  for (const [code, text] of texts) {
    const other = pdf.bodies.get(code);
    if (!other) continue;
    const aligned = alignToPdf(text, other);
    if (!aligned) throw new Error(`${code} 문장이 PDF와 다름\n텍스트: ${text}\nPDF: ${other}`);
    texts.set(code, aligned);
  }
  for (const [code, note] of notes) {
    const other = pdf.notes.get(code);
    if (!other) continue;
    const aligned = alignToPdf(note, other);
    if (!aligned) throw new Error(`${code} 해설이 PDF와 다름\n텍스트: ${note.slice(0, 180)}\nPDF: ${other.slice(0, 180)}`);
    notes.set(code, aligned);
  }
  const pdfCodes = unitsPdf.flatMap((u) => u.codes);
  if (new Set(pdfCodes).size !== pdfCodes.length) throw new Error(`${job.subject}: PDF 부호 중복`);
  const txtCodes = [...texts.keys()];
  const missing = pdfCodes.filter((c) => !texts.has(c));
  const extra = txtCodes.filter((c) => !pdfCodes.includes(c));
  if (missing.length || extra.length) {
    throw new Error(`${job.subject}: PDF와 텍스트 부호가 다름\nPDF만 ${missing.join(' ')}\n텍스트만 ${extra.join(' ')}`);
  }
  let seqInArea = 0;
  let prevKey = '';
  const usedIds = new Set();
  const units = unitsPdf.map((u) => {
    if (!u.area || !u.name) throw new Error(`${job.subject}: 빈 단원 이름`);
    if (!u.codes.length) throw new Error(`${job.subject}: 빈 단원 ${u.name}`);
    const paren = u.codes[0].match(/\(([^)]+)\)/);
    const areaKey = `${paren ? paren[1] : ''}:${u.areaN}`;
    if (areaKey !== prevKey) {
      seqInArea = 1;
      prevKey = areaKey;
    } else seqInArea += 1;
    const areaPart = paren ? `${paren[1]}-${String(u.areaN).padStart(2, '0')}` : String(u.areaN).padStart(2, '0');
    const id = `${job.revision}-${job.subject}-${areaPart}-${seqInArea}`;
    if (usedIds.has(id)) throw new Error(`${job.subject}: 단원 이름이 겹침 ${id}`);
    usedIds.add(id);
    const standards = u.codes.map((code) => {
      const text = applyFixes(texts.get(code));
      const noteRaw = notes.get(code);
      const note = noteRaw ? applyFixes(noteRaw) : undefined;
      const short = makeShort(code, text);
      if (!text || short.length === 0 || short.length > 20) throw new Error(`${code}: 짧은 이름 길이 ${short.length} (${short})`);
      /** @type {{ code: string, text: string, short: string, note?: string }} */
      const row = { code, text, short };
      if (note) row.note = note;
      return row;
    });
    return { id, area: u.area, name: u.name, standards };
  });
  const sourceFlat = txt.replace(/\s+/g, '');
  for (const u of units) {
    for (const st of u.standards) {
      if (!sourceFlat.includes(st.text.replace(/\s+/g, ''))) throw new Error(`${st.code}: 문장이 원문에 없음`);
    }
  }
  const longRuns = [];
  for (const u of units) {
    for (const st of u.standards) {
      const run = st.text.match(/[가-힣]{12,}/);
      if (run) longRuns.push(`${st.code} ${run[0]}`);
    }
  }
  return {
    doc: {
      subject: job.subject,
      revision: job.revision,
      source: job.txt.split(/[/\\]/).pop(),
      units,
    },
    longRuns,
  };
}

mkdirSync(dataDir, { recursive: true });
for (const job of JOBS) {
  const { doc, longRuns } = build(job);
  const out = join(dataDir, `${job.revision}-${job.subject}.json`);
  // 책마다 가운뎃점 글자가 달라(⋅, ･) 원문 대조를 마친 뒤 하나로 맞춘다
  writeFileSync(out, `${JSON.stringify(doc, null, 2).replace(/[･⋅]/g, '·')}\n`, 'utf8');
  const n = doc.units.reduce((a, u) => a + u.standards.length, 0);
  console.log(`\n${job.subject} 단원 ${doc.units.length} 성취기준 ${n}`);
  for (const u of doc.units) {
    console.log(`  ${u.id} [${u.area}] ${u.name} (${u.standards.length})`);
    for (const st of u.standards) console.log(`    ${st.code}  ${st.short}`);
  }
  if (longRuns.length) {
    console.log('  긴 붙여쓰기 후보');
    for (const row of longRuns) console.log(`    ${row}`);
  }
}
