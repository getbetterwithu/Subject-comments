import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const DEFAULT_SRC =
  'C:/Workspace/99_outputs/Subject-comments/2026-12-21_교육과정원문/2018/별책3_중학교 교육과정(2018-162호).txt';
const OUT_DIR = path.join(ROOT, 'src/curriculum/data');
const SHORTS_PATH = path.join(__dirname, 'shorts-2015.json');
const FIXES_PATH = path.join(__dirname, 'spacing-fixes-2015.json');

const SUBJECT_CONFIGS = [
  {
    subject: '국어',
    headerNames: ['국어'],
    prefixes: ['9국'],
    startLine: 2814,
    endLine: 3386,
    hasSubsections: false,
    routeByCodeArea: false,
    englishQuotedNotes: false,
  },
  {
    subject: '사회',
    headerNames: ['사회'],
    prefixes: ['9사(지리)', '9사(일사)'],
    startLine: 4302,
    endLine: 5372,
    hasSubsections: false,
    routeByCodeArea: false,
    englishQuotedNotes: false,
  },
  {
    subject: '역사',
    headerNames: ['역사'],
    prefixes: ['9역'],
    startLine: 5595,
    endLine: 6178,
    hasSubsections: false,
    routeByCodeArea: false,
    englishQuotedNotes: false,
  },
  {
    subject: '도덕',
    headerNames: ['도덕'],
    prefixes: ['9도'],
    startLine: 6490,
    endLine: 6769,
    hasSubsections: false,
    routeByCodeArea: false,
    englishQuotedNotes: false,
  },
  {
    subject: '수학',
    headerNames: ['수학'],
    prefixes: ['9수'],
    startLine: 7021,
    endLine: 7380,
    hasSubsections: true,
    routeByCodeArea: false,
    englishQuotedNotes: false,
  },
  {
    subject: '과학',
    headerNames: ['과학'],
    prefixes: ['9과'],
    startLine: 8311,
    endLine: 9270,
    hasSubsections: false,
    routeByCodeArea: true,
    englishQuotedNotes: false,
  },
  {
    subject: '기술가정',
    headerNames: ['기술·가정', '실과(기술･가정)', '기술･가정', '기술가정'],
    prefixes: ['9기가'],
    startLine: 9596,
    endLine: 10004,
    hasSubsections: false,
    routeByCodeArea: false,
    englishQuotedNotes: false,
  },
  {
    subject: '정보',
    headerNames: ['정보'],
    prefixes: ['9정'],
    notePrefixAliases: { '9정보': '9정' },
    startLine: 10194,
    endLine: 10531,
    hasSubsections: false,
    routeByCodeArea: false,
    englishQuotedNotes: false,
  },
  {
    subject: '체육',
    headerNames: ['체육'],
    prefixes: ['9체'],
    startLine: 10943,
    endLine: 11390,
    hasSubsections: false,
    routeByCodeArea: false,
    englishQuotedNotes: false,
  },
  {
    subject: '음악',
    headerNames: ['음악'],
    prefixes: ['9음'],
    startLine: 11769,
    endLine: 11906,
    hasSubsections: false,
    routeByCodeArea: false,
    englishQuotedNotes: false,
  },
  {
    subject: '미술',
    headerNames: ['미술'],
    prefixes: ['9미'],
    startLine: 12147,
    endLine: 12246,
    hasSubsections: false,
    routeByCodeArea: false,
    englishQuotedNotes: false,
  },
  {
    subject: '영어',
    headerNames: ['영어'],
    prefixes: ['9영'],
    startLine: 12688,
    endLine: 12975,
    hasSubsections: false,
    routeByCodeArea: false,
    englishQuotedNotes: true,
  },
  {
    subject: '한문',
    headerNames: ['한문'],
    prefixes: ['9한'],
    startLine: 18011,
    endLine: 18506,
    hasSubsections: false,
    routeByCodeArea: false,
    englishQuotedNotes: false,
  },
  {
    subject: '진로',
    headerNames: ['진로와 직업', '진로'],
    prefixes: ['9진'],
    startLine: 23853,
    endLine: 24303,
    hasSubsections: false,
    routeByCodeArea: false,
    englishQuotedNotes: false,
  },
];

function loadJson(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function cleanRawLine(raw) {
  const noCtrl = raw.replace(/\u0001/g, '');
  const hadTrailingSpace = /[ \t]$/.test(noCtrl);
  const text = noCtrl.replace(/[ \t]+/g, ' ').trim();
  return { text, hadTrailingSpace };
}

function shouldDropHeaderLine(text, subjectName) {
  if (!text) return true;
  if (/^<<p\d+>>$/.test(text)) return true;
  if (text === '중학교 교육과정' || text === subjectName) return true;
  if (/^\d{1,3}$/.test(text)) return true;
  return false;
}

function stripPageArtifacts(rawLines, startLine, endLine, headerNames) {
  const slice = rawLines.slice(startLine - 1, endLine);
  const headers = new Set(['중학교 교육과정', ...headerNames]);
  const out = [];
  let afterPageMark = false;
  for (const raw of slice) {
    const { text, hadTrailingSpace } = cleanRawLine(raw);
    if (/^<<p\d+>>$/.test(text)) {
      while (out.length > 0 && out[out.length - 1].text === '') {
        out.pop();
      }
      afterPageMark = true;
      continue;
    }
    if (afterPageMark) {
      if (!text || headers.has(text) || /^\d{1,3}$/.test(text)) {
        continue;
      }
      afterPageMark = false;
    }
    out.push({ text, hadTrailingSpace });
  }
  return out;
}

function shouldInsertSpace(acc, next, prevHadTrailingSpace) {
  if (!acc) return false;
  if (prevHadTrailingSpace) return true;
  if (/[.,?!:;”’]$/.test(acc)) return true;
  if (/\)$/.test(acc) && !/^(은|는|이|가|을|를|에|의|와|과|로|으로|도|만|이나|나|및)/.test(next)) {
    return true;
  }
  const lastTok = acc.split(/\s+/).pop() || '';
  if (/(할|될|릴|실|질|을)$/.test(lastTok) && /^수(?:\s|$|\.)/.test(next)) return true;
  if (lastTok === '수' && /^(있다|없다|있음|없음|있도록|있게)/.test(next)) return true;
  if (lastTok.length >= 2 && /(을|를|에서|에게|으로|부터|까지|하고|하며|하여|듣고|읽고|쓰고|알고|보고)$/.test(lastTok)) {
    if (!/^(을|를|이|가|은|는|에|의|와|과|로|으로|도|만|서|야|면|며|고|지|나)/.test(next)) {
      return true;
    }
  }
  return false;
}

function appendWrapped(acc, next, prevHadTrailingSpace, joinFixes) {
  if (!acc) return next;
  let sep = shouldInsertSpace(acc, next, prevHadTrailingSpace) ? ' ' : '';
  let merged = acc + sep + next;
  for (const [bad, good] of joinFixes) {
    if (merged.includes(bad)) {
      merged = merged.replaceAll(bad, good);
    }
  }
  return merged;
}

function applyIntraReplacements(str, fixes) {
  let out = str;
  for (const [from, to] of fixes.intraLineReplacements || []) {
    if (out.includes(from)) out = out.replaceAll(from, to);
  }
  return out;
}

function escRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isBoundaryLine(text, prefixAlt) {
  if (!text) return true;
  if (new RegExp(`^\\[(?:${prefixAlt})\\d{2}[-–]\\d{2}\\]`).test(text)) return true;
  if (/^•/.test(text)) return true;
  if (/^\(\d+\)\s/.test(text)) return true;
  if (/^\([가나다라마바사]\)\s/.test(text)) return true;
  if (/^[①②③④⑤⑥⑦⑧⑨⑩]/.test(text)) return true;
  if (/^\uf000/.test(text)) return true;
  if (/^<탐구/.test(text)) return true;
  if (/^(구분|내 용|영역|핵심|일반화된|내용 요소|기능|단일 문장의|∙)/.test(text)) return true;
  if (/^\d+\.\s/.test(text)) return true;
  return false;
}

function normalizeNoteCode(rawCode, aliases) {
  let code = rawCode.replace(/–/g, '-');
  if (aliases) {
    for (const [bad, good] of Object.entries(aliases)) {
      if (code.startsWith(bad)) code = good + code.slice(bad.length);
    }
  }
  return code;
}

function parseNoteBullet(rawBullet, cfg, allNotePrefixAlt) {
  if (cfg.englishQuotedNotes) {
    const m = rawBullet.match(new RegExp(`^•\\s*‘\\[(${allNotePrefixAlt}\\d{2}[-–]\\d{2})\\][^’]*’[는은]?\\s*(.*)$`));
    if (!m) return null;
    return { codes: [normalizeNoteCode(m[1], cfg.notePrefixAliases)], body: m[2].trim() };
  }
  // Support single or comma-separated codes: • [code1], [code2] ... or • [code1]에서는 ...
  const headerRe = new RegExp(`^•\\s*((?:\\[(?:${allNotePrefixAlt})\\d{2}[-–]\\d{2}\\]\\s*,?\\s*)+)(.*)$`);
  const hm = rawBullet.match(headerRe);
  if (!hm) return null;
  const codeTags = hm[1];
  let rest = hm[2];
  const codes = [...codeTags.matchAll(new RegExp(`\\[((?:${allNotePrefixAlt})\\d{2}[-–]\\d{2})\\]`, 'g'))].map((m) =>
    normalizeNoteCode(m[1], cfg.notePrefixAliases)
  );
  // If particle is directly attached to last ']' (e.g. [9사(지리)01-01]에서는 ...), keep code tag(s) so sentence is grammatical
  if (/^(에서는|에서|의|은|는|이|가|을|를|와|과)/.test(rest)) {
    rest = rawBullet.replace(/^•\s*/, '').trim();
  } else {
    rest = rest.trim();
  }
  return { codes, body: rest };
}

function extractSubject(rawLines, cfg, fixes, shortsMap) {
  const lines = stripPageArtifacts(rawLines, cfg.startLine, cfg.endLine, cfg.headerNames);
  const stdPrefixAlt = cfg.prefixes.map(escRe).join('|');
  const notePrefixes = [...cfg.prefixes, ...Object.keys(cfg.notePrefixAliases || {})];
  const allNotePrefixAlt = notePrefixes.map(escRe).join('|');
  const stdRe = new RegExp(`^\\[((?:${stdPrefixAlt})(\\d{2})[-–](\\d{2}))\\]\\s*(.*)$`);
  const areaRe = /^\((\d+)\)\s*(.+)$/;
  const subRe = /^\uf000\s*(.+)$/;

  const units = [];
  const unitsByArea = new Map();
  const unitMapById = new Map();
  const standardsByCode = new Map();
  const notesByCode = new Map();

  let currentAreaSeq = 0;
  let currentAreaLabelNum = 0;
  let currentAreaName = '';
  let subIdxInArea = 0;
  let currentUnit = null;

  function ensureUnit(areaSeq, areaName, unitName) {
    if (!cfg.hasSubsections) {
      const id = `2015-${cfg.subject}-${String(areaSeq).padStart(2, '0')}-1`;
      if (unitMapById.has(id)) return unitMapById.get(id);
      const u = { id, area: areaName, name: unitName, standards: [] };
      units.push(u);
      unitMapById.set(id, u);
      unitsByArea.set(String(areaSeq).padStart(2, '0'), u);
      return u;
    }
    subIdxInArea += 1;
    const id = `2015-${cfg.subject}-${String(areaSeq).padStart(2, '0')}-${subIdxInArea}`;
    const u = { id, area: areaName, name: unitName, standards: [] };
    units.push(u);
    unitMapById.set(id, u);
    return u;
  }

  let i = 0;
  let activeIncompleteNote = null;
  let inStandardsTable = false;

  function addNote(codes, noteBody) {
    for (const code of codes) {
      const prev = notesByCode.get(code);
      notesByCode.set(code, prev ? `${prev}\n${noteBody}` : noteBody);
    }
  }

  while (i < lines.length) {
    const { text, hadTrailingSpace } = lines[i];
    if (!text) {
      i++;
      continue;
    }

    if (activeIncompleteNote && inStandardsTable && !isBoundaryLine(text, allNotePrefixAlt)) {
      let acc = activeIncompleteNote.text;
      let prevSpace = activeIncompleteNote.prevSpace;
      while (i < lines.length) {
        const cur = lines[i];
        if (!cur.text || isBoundaryLine(cur.text, allNotePrefixAlt)) break;
        acc = appendWrapped(acc, cur.text, prevSpace, fixes.joinFixes || []);
        prevSpace = cur.hadTrailingSpace;
        i++;
      }
      const fixed = applyIntraReplacements(acc, fixes);
      for (const code of activeIncompleteNote.codes) {
        const existing = notesByCode.get(code);
        if (existing && existing.endsWith(activeIncompleteNote.text)) {
          notesByCode.set(code, existing.slice(0, existing.length - activeIncompleteNote.text.length) + fixed);
        } else {
          notesByCode.set(code, fixed);
        }
      }
      activeIncompleteNote = null;
      inStandardsTable = false;
      continue;
    }

    const areaM = text.match(areaRe);
    if (areaM) {
      const n = Number(areaM[1]);
      if (n >= 1 && n <= 30) {
        currentAreaSeq += 1;
        currentAreaLabelNum = n;
        currentAreaName = areaM[2].trim();
        subIdxInArea = 0;
        inStandardsTable = false;
        activeIncompleteNote = null;
        if (!cfg.hasSubsections) {
          currentUnit = ensureUnit(currentAreaSeq, currentAreaName, currentAreaName);
        } else {
          currentUnit = null;
        }
        i++;
        continue;
      }
    }

    const subM = text.match(subRe);
    if (subM && cfg.hasSubsections) {
      const subName = subM[1].trim();
      currentUnit = ensureUnit(currentAreaSeq, currentAreaName, subName);
      inStandardsTable = false;
      activeIncompleteNote = null;
      i++;
      continue;
    }

    if (/^\([가나다라]\)/.test(text)) {
      inStandardsTable = false;
      activeIncompleteNote = null;
      i++;
      continue;
    }

    const stdM = text.match(stdRe);
    if (stdM) {
      inStandardsTable = true;
      const code = stdM[1].replace(/–/g, '-');
      const codeArea = stdM[2];
      let body = stdM[4];
      let prevSpace = hadTrailingSpace;
      let j = i + 1;
      while (j < lines.length && !/[.다]$/.test(body)) {
        const nxt = lines[j];
        if (!nxt.text || isBoundaryLine(nxt.text, allNotePrefixAlt)) break;
        body = appendWrapped(body, nxt.text, prevSpace, fixes.joinFixes || []);
        prevSpace = nxt.hadTrailingSpace;
        j++;
      }
      body = applyIntraReplacements(body.trim(), fixes);

      let targetUnit = currentUnit;
      if (cfg.routeByCodeArea && unitsByArea.has(codeArea)) {
        targetUnit = unitsByArea.get(codeArea);
      }
      if (!targetUnit) {
        throw new Error(`No unit active before standard ${code} in ${cfg.subject}`);
      }
      const stdObj = {
        code,
        text: body,
        short: shortsMap[code] || makeShort(body),
      };
      targetUnit.standards.push(stdObj);
      standardsByCode.set(code, stdObj);
      i = j;
      continue;
    }

    if (text.startsWith('•')) {
      inStandardsTable = false;
      let rawBullet = text;
      let prevSpace = hadTrailingSpace;
      let j = i + 1;
      while (j < lines.length) {
        const nxt = lines[j];
        if (!nxt.text || isBoundaryLine(nxt.text, allNotePrefixAlt)) break;
        rawBullet = appendWrapped(rawBullet, nxt.text, prevSpace, fixes.joinFixes || []);
        prevSpace = nxt.hadTrailingSpace;
        j++;
      }
      const parsed = parseNoteBullet(rawBullet, cfg, allNotePrefixAlt);
      if (parsed && parsed.codes.length > 0) {
        const noteBody = applyIntraReplacements(parsed.body, fixes);
        addNote(parsed.codes, noteBody);
        if (!/[.다]$/.test(noteBody)) {
          activeIncompleteNote = { codes: parsed.codes, text: noteBody, prevSpace };
        } else {
          activeIncompleteNote = null;
        }
      } else {
        activeIncompleteNote = null;
      }
      i = j;
      continue;
    }

    i++;
  }

  for (const [code, noteBody] of notesByCode.entries()) {
    const std = standardsByCode.get(code);
    if (std) {
      std.note = noteBody;
    } else {
      throw new Error(`Note without matching standard ${code} in ${cfg.subject}`);
    }
  }

  return {
    subject: cfg.subject,
    revision: '2015',
    source: '별책3_중학교 교육과정(2018-162호).txt',
    units,
  };
}

function makeShort(text) {
  let s = text
    .replace(/\([^)]*\)/g, '')
    .replace(/[‘’“”'"]/g, '')
    .replace(/,\s*(이를|그|이|이를 통해|이를 바탕으로|이를 이용하여|이를 활용하여).*$/, '')
    .replace(/\s*(을|를|에 대해|에 대하여)?\s*(이해하고|이해하며|알고|파악하고|조사하고|관찰하고|비교하고|분석하고|탐구하고|구분하고|활용하여|바탕으로)\s*,?.*$/, (m, _p, v) => '')
    .replace(/\s+(설명|이해|파악|추론|계산|구|작도|판별|표현|해석|측정|분류|토의|토론|발표|적용|성찰|감상|수용|생산|고쳐\s*쓰기?|창작|구별|확인|설계)할\s*수\s*있다\.?$/, '')
    .replace(/\s+(이해한다|안다|설명한다|판단한다|표현한다|나눈다|면담한다|논박한다|말한다|발표한다|듣는다|읽는다|쓴다|지닌다|가진다|감상한다|활용한다|비교한다|대처한다|예측한다|요약한다|평가한다|발음한다|표기한다|풀 수 있다)\.?$/, '')
    .replace(/\s*(의|을|를|이|가|은|는|에|에서|에게|와|과|으로|로|하며|하고)$/, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!s || s.length > 20) {
    // Take meaningful words up to 20 chars without mid-word cut
    const base = text
      .replace(/[‘’“”'"]/g, '')
      .replace(/\s+(할\s*수\s*있다|이해한다|안다|설명한다|지닌다)\.?$/, '')
      .replace(/\s+/g, ' ')
      .trim();
    const words = base.split(' ');
    let acc = '';
    for (const w of words) {
      const next = acc ? acc + ' ' + w : w;
      if (next.length <= 20) acc = next;
      else break;
    }
    s = acc.replace(/[,･]$/, '').replace(/\s+(및|등|의|을|를|에|와|과|를|이|가)$/, '').trim();
  }
  if (!s) s = text.slice(0, 10).trim();
  if (s.length > 20) s = s.slice(0, 20).trim();
  return s;
}

function parseArgs() {
  const args = process.argv.slice(2);
  let src = DEFAULT_SRC;
  let only = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--src' && args[i + 1]) src = args[++i];
    else if (args[i] === '--only' && args[i + 1]) only = new Set(args[++i].split(',').map((s) => s.trim()));
  }
  return { src, only };
}

function main() {
  const { src, only } = parseArgs();
  const raw = fs.readFileSync(src, 'utf8');
  const rawLines = raw.split(/\r?\n/);
  const shortsMap = loadJson(SHORTS_PATH, {});
  const fixes = loadJson(FIXES_PATH, { intraLineReplacements: [], joinFixes: [] });

  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const cfg of SUBJECT_CONFIGS) {
    if (only && !only.has(cfg.subject)) continue;
    const data = extractSubject(rawLines, cfg, fixes, shortsMap);
    const outPath = path.join(OUT_DIR, `2015-${cfg.subject}.json`);
    // 책마다 가운뎃점 글자가 달라(⋅, ･) 저장할 때 하나로 맞춘다
    fs.writeFileSync(outPath, JSON.stringify(data, null, 2).replace(/[･⋅]/g, '·') + '\n', 'utf8');
    const count = data.units.reduce((n, u) => n + u.standards.length, 0);
    const notes = data.units.reduce((n, u) => n + u.standards.filter((s) => s.note).length, 0);
    console.log(`${cfg.subject}: ${data.units.length} units, ${count} standards, ${notes} notes -> ${outPath}`);
  }
}

main();
