import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const DEFAULT_SRC =
  'C:/Workspace/99_outputs/Subject-comments/2026-12-21_교육과정원문/2018/별책3_중학교 교육과정(2018-162호).txt';
const DATA_DIR = path.join(ROOT, 'src/curriculum/data');

const SUBJECT_PREFIXES = {
  국어: ['9국'],
  사회: ['9사(지리)', '9사(일사)'],
  역사: ['9역'],
  도덕: ['9도'],
  수학: ['9수'],
  과학: ['9과'],
  기술가정: ['9기가'],
  정보: ['9정'],
  체육: ['9체'],
  음악: ['9음'],
  미술: ['9미'],
  영어: ['9영'],
  한문: ['9한'],
  진로: ['9진'],
};

const BANNED_WORDS = [/견주/, /까닭/];

function stripCtrlAndWs(str) {
  return str.replace(/\u0001/g, '').replace(/\s+/g, '');
}

function cleanSourceFlat(raw) {
  // Remove page markers and standard page headers so cross-page wraps remain contiguous
  const lines = raw.split(/\r?\n/);
  const kept = [];
  let afterPage = false;
  for (const line of lines) {
    const t = line.replace(/\u0001/g, '').trim();
    if (/^<<p\d+>>$/.test(t)) {
      afterPage = true;
      continue;
    }
    if (afterPage) {
      if (!t || t === '중학교 교육과정' || /^\d{1,3}$/.test(t) || Object.keys(SUBJECT_PREFIXES).includes(t) || t === '기술·가정' || t === '기술･가정' || t === '실과(기술･가정)' || t === '진로와 직업') {
        continue;
      }
      afterPage = false;
    }
    kept.push(t);
  }
  return stripCtrlAndWs(kept.join(''));
}

function countSourceUniqueCodes(raw, prefixes) {
  const clean = raw.replace(/\u0001/g, '');
  const found = new Set();
  for (const p of prefixes) {
    const esc = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\[(${esc}\\d{2}-\\d{2})\\]`, 'g');
    for (const m of clean.matchAll(re)) {
      found.add(m[1]);
    }
  }
  return found;
}

function checkTextInSource(flatSource, str) {
  const flatStr = stripCtrlAndWs(str);
  if (flatSource.includes(flatStr)) return { ok: true, split: false };
  // For combined + individual notes joined by '\n', verify each paragraph segment
  if (str.includes('\n')) {
    const segments = str.split('\n').filter(Boolean);
    if (segments.every((seg) => checkTextInSource(flatSource, seg).ok)) {
      return { ok: true, split: true };
    }
  }
  // Check if split across an interleaved page-break table in the .txt export (all sentences present in order)
  const parts = str.split(/(?<=[.다])\s+/).map(stripCtrlAndWs).filter(Boolean);
  if (parts.length >= 2 && parts.every((p) => flatSource.includes(p))) {
    return { ok: true, split: true };
  }
  // Even for a 1-2 sentence split mid-sentence (e.g. [9국02-04], [9과17-06]), check two halves >= 12 chars
  for (let k = 12; k <= flatStr.length - 12; k++) {
    if (flatSource.includes(flatStr.slice(0, k)) && flatSource.includes(flatStr.slice(k))) {
      return { ok: true, split: true };
    }
  }
  return { ok: false, split: false };
}

function main() {
  const args = process.argv.slice(2);
  let srcPath = DEFAULT_SRC;
  let only = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--src' && args[i + 1]) srcPath = args[++i];
    else if (args[i] === '--only' && args[i + 1]) only = new Set(args[++i].split(',').map((s) => s.trim()));
  }

  const rawSource = fs.readFileSync(srcPath, 'utf8');
  const flatSource = cleanSourceFlat(rawSource);

  const files = fs.readdirSync(DATA_DIR).filter((f) => /^2015-.+\.json$/.test(f)).sort();
  let totalBytes = 0;
  let totalUnits = 0;
  let totalStandards = 0;
  let totalErrors = 0;

  console.log('과목\t단원\t성취기준\t원문고유\t해설\t단축범위\t원문불일치\t오류\t크기(B)');
  for (const file of files) {
    const subject = file.replace(/^2015-/, '').replace(/\.json$/, '');
    if (only && !only.has(subject)) continue;

    const fullPath = path.join(DATA_DIR, file);
    const stat = fs.statSync(fullPath);
    totalBytes += stat.size;
    const data = JSON.parse(fs.readFileSync(fullPath, 'utf8'));

    const errors = [];
    const seenCodes = new Set();
    let noteCount = 0;
    let shortMin = Infinity;
    let shortMax = 0;
    let srcMismatch = 0;
    let srcSplit = 0;

    for (const unit of data.units || []) {
      totalUnits++;
      if (!unit.standards || unit.standards.length === 0) {
        errors.push(`빈 단원: ${unit.id}`);
      }
      if ('grade' in unit) {
        errors.push(`grade 필드 포함됨: ${unit.id}`);
      }
      for (const std of unit.standards || []) {
        totalStandards++;
        if (seenCodes.has(std.code)) errors.push(`중복 부호: ${std.code}`);
        seenCodes.add(std.code);

        const sLen = [...(std.short || '')].length;
        if (sLen < 1 || sLen > 20) errors.push(`short 길이 초과(${sLen}): ${std.code} "${std.short}"`);
        if (sLen < shortMin) shortMin = sLen;
        if (sLen > shortMax) shortMax = sLen;
        for (const re of BANNED_WORDS) {
          if (re.test(std.short || '')) errors.push(`금지어 포함 short: ${std.code} "${std.short}"`);
        }

        const tChk = checkTextInSource(flatSource, std.text);
        if (!tChk.ok) {
          srcMismatch++;
          errors.push(`text 원문 불일치: ${std.code}`);
        } else if (tChk.split) {
          srcSplit++;
        }

        if (std.note !== undefined) {
          noteCount++;
          const nChk = checkTextInSource(flatSource, std.note);
          if (!nChk.ok) {
            srcMismatch++;
            errors.push(`note 원문 불일치: ${std.code}`);
          } else if (nChk.split) {
            srcSplit++;
          }
        }
      }
    }

    const prefixes = SUBJECT_PREFIXES[subject] || [];
    const srcCodes = countSourceUniqueCodes(rawSource, prefixes);
    if (seenCodes.size !== srcCodes.size) {
      const missing = [...srcCodes].filter((c) => !seenCodes.has(c));
      const extra = [...seenCodes].filter((c) => !srcCodes.has(c));
      errors.push(`개수 불일치(추출 ${seenCodes.size} vs 원문 ${srcCodes.size}) 빠짐=[${missing.join(',')}] 남음=[${extra.join(',')}]`);
    }

    totalErrors += errors.length;
    console.log(
      `${subject}\t${(data.units || []).length}\t${seenCodes.size}\t${srcCodes.size}\t${noteCount}\t${shortMin}..${shortMax}\t${srcMismatch}(분리${srcSplit})\t${errors.length}\t${stat.size}`
    );
    for (const e of errors) console.error(`  [ERR ${subject}] ${e}`);
  }

  console.log(`\n합계: ${(only ? only.size : files.length)}과목, ${totalUnits}단원, ${totalStandards}성취기준, ${(totalBytes / 1024).toFixed(1)}KB (${totalBytes}B), 오류 ${totalErrors}건`);
  if (totalBytes > 350 * 1024) {
    console.error(`경고: 합계 크기(${totalBytes}B)가 350KB를 넘었습니다.`);
  }
  if (totalErrors > 0) process.exit(1);
}

main();
