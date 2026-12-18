/**
 * 세특 초안 묶음을 앱의 코드 검사 그대로 돌린다.
 * 입력: [{ "번호": 1, "초안": "..." }, ...] 형식의 JSON 파일(다른 키는 무시).
 * 출력: 초안마다 문장별 검사 결과 + 여러 초안에 걸친 검사 + 유형별 건수.
 *
 * 실행: node skills/seteuk-polish/scripts/check-drafts.mjs <입력.json> [--out 결과.json] [--limit 1500]
 * 규칙표: node skills/seteuk-polish/scripts/check-drafts.mjs --rules [--out references/code-rules.md]
 * 비교: node skills/seteuk-polish/scripts/check-drafts.mjs --compare <가.json> <나.json> [<다.json> …] [--labels 가,나,다] [--out 표.md]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { checkText, sentenceSpans, niceBytes, RULES, type CheckIssue } from '../../../src/rules/check';
import { checkQuality, splitSentences, QUALITY_RULES, type QualityIssue } from '../../../src/rules/qualityRules';
import {
  findOverlaps,
  findTemplateRepeats,
  findConceptConflicts,
  findSpacingInconsistencies,
  type OverlapDoc,
} from '../../../src/rules/overlap';
import { overlapWords } from '../../../src/app/screens/work.logic';

export interface DraftIn {
  번호: number;
  초안: string;
}

export interface SentenceReport {
  번호: number;
  문장: string;
  코드: { 종류: string; 걸린글: string; 근거: string }[];
  품질: { id: string; 수준: 'block' | 'warn'; 이유: string }[];
}

export interface DraftReport {
  번호: number;
  바이트: number;
  한도: number;
  한도넘음: boolean;
  문장: SentenceReport[];
}

export interface BatchReport {
  초안: DraftReport[];
  묶음: {
    겹치는구절: { 구절: string; 초안: number[] }[];
    같은틀: { 틀: string; 초안: number[] }[];
    개념충돌: { 주제: string; 이유: string; 초안: number[] }[];
    띄어쓰기: { 이유: string; 초안: number[] }[];
  };
  건수: Record<string, number>;
}

function codeKind(i: CheckIssue): string {
  if (i.kind === 'banned' || i.kind === 'custom') return `금지어:${i.category ?? i.kind}`;
  return { bytes: '바이트', ending: '명사형어미', symbol: '특수문자', numbering: '번호' }[i.kind] ?? i.kind;
}

/** 위치로 문장 번호(1부터)를 찾음. checkQuality와 같은 자르기(빈 문장 제외)로 번호를 맞춤 */
function sentenceNoAt(text: string, pos: number): number {
  let no = 0;
  for (const { start, end } of sentenceSpans(text)) {
    if (!text.slice(start, end).trim()) continue;
    no++;
    if (pos >= start && pos <= end) return no;
  }
  return no || 1;
}

export function checkDraft(d: DraftIn, limit: number): DraftReport {
  const text = d.초안;
  const res = checkText(text, { kind: 'subject', limit });
  const q: QualityIssue[] = checkQuality(text);
  const sents = splitSentences(text);
  const rows: SentenceReport[] = sents.map((s, k) => ({ 번호: k + 1, 문장: s, 코드: [], 품질: [] }));
  for (const i of res.issues) {
    if (i.kind === 'bytes') continue;
    const no = sentenceNoAt(text, i.start);
    rows[no - 1]?.코드.push({ 종류: codeKind(i), 걸린글: i.text, 근거: i.rule });
  }
  for (const i of q) rows[i.sentenceNo - 1]?.품질.push({ id: i.id, 수준: i.level, 이유: i.reason });
  return { 번호: d.번호, 바이트: niceBytes(text), 한도: limit, 한도넘음: niceBytes(text) > limit, 문장: rows };
}

export function checkBatch(list: DraftIn[], limit = 1500): BatchReport {
  const drafts = list.map((d) => checkDraft(d, limit));
  const docs: OverlapDoc[] = list.map((d) => ({ id: String(d.번호), text: d.초안 }));
  const nums = (ids: string[]) => ids.map(Number);
  const 묶음 = {
    겹치는구절: findOverlaps(docs, { minWords: overlapWords(list.length) }).map((o) => ({ 구절: o.phrase, 초안: nums(o.ids) })),
    같은틀: findTemplateRepeats(docs).map((t) => ({ 틀: t.pattern, 초안: nums(t.ids) })),
    개념충돌: findConceptConflicts(docs).map((c) => ({ 주제: c.subject, 이유: c.reason, 초안: nums(c.entries.map((e) => e.id)) })),
    띄어쓰기: findSpacingInconsistencies(docs).map((s) => ({
      이유: `${s.mode === 'standard' ? `표준 「${s.canonical}」` : `다수 「${s.majority}」`}: ${s.forms.map((f) => `${f.form} ${f.count}회`).join(', ')}`,
      초안: nums([...new Set(s.forms.flatMap((f) => f.ids))]),
    })),
  };
  const 건수: Record<string, number> = {};
  const add = (k: string, n = 1) => (건수[k] = (건수[k] ?? 0) + n);
  for (const d of drafts) {
    if (d.한도넘음) add('코드:바이트 넘음');
    for (const s of d.문장) {
      for (const c of s.코드) add(`코드:${c.종류}`);
      for (const p of s.품질) add(`품질(${p.수준}):${p.id}`);
    }
  }
  add('묶음:겹치는 구절', 묶음.겹치는구절.length);
  add('묶음:같은 틀', 묶음.같은틀.length);
  add('묶음:개념 충돌', 묶음.개념충돌.length);
  add('묶음:띄어쓰기 불일치', 묶음.띄어쓰기.length);
  return { 초안: drafts, 묶음, 건수 };
}

function load(path: string): DraftIn[] {
  const raw = JSON.parse(readFileSync(path, 'utf8')) as { 번호: number; 초안: string }[];
  return raw.map((r) => ({ 번호: r.번호, 초안: r.초안 }));
}

function compareMd(reps: BatchReport[], labels: string[]): string {
  const keys = [...new Set(reps.flatMap((r) => Object.keys(r.건수)))].sort();
  const lines = [`| 유형 | ${labels.join(' | ')} |`, `|---|${labels.map(() => '---:').join('|')}|`];
  for (const k of keys) lines.push(`| ${k} | ${reps.map((r) => r.건수[k] ?? 0).join(' | ')} |`);
  return lines.join('\n');
}

/** 앱 코드의 규칙표를 그대로 옮긴 참고 문서(references/code-rules.md) */
function rulesMd(): string {
  const out = ['# 앱 코드 검사 규칙표', '', '이 문서는 `check-drafts.mjs --rules`로 레포 코드에서 뽑았습니다. 손으로 고치지 말고 다시 뽑습니다.', '', '## 1. 기재요령 코드 검사(check.ts)', ''];
  for (const [k, v] of Object.entries(RULES)) out.push(`- ${k}: ${v}`);
  out.push('', '## 2. 문장 품질 규칙(qualityRules.ts)', '', 'block은 반드시 고칠 것, warn은 살펴볼 것.', '');
  for (const r of QUALITY_RULES) {
    out.push(`### ${r.id} (${r.level}, ${r.category})`, '', `- 근거: ${r.basis}`, `- 나쁜 예: ${r.badExample}`, `- 좋은 예: ${r.goodExamples.join(' / ')}`, '');
  }
  return out.join('\n');
}

export function main(argv: string[]): void {
  const opt = (name: string) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const limit = Number(opt('--limit') ?? 1500);
  const out = opt('--out');
  if (argv.includes('--rules')) {
    const md = rulesMd();
    if (out) writeFileSync(out, md, 'utf8');
    else console.log(md);
    return;
  }
  const ci = argv.indexOf('--compare');
  if (ci >= 0) {
    const files: string[] = [];
    for (let i = ci + 1; i < argv.length && !argv[i].startsWith('--'); i++) files.push(argv[i]);
    const labels = (opt('--labels') ?? '').split(',').filter(Boolean);
    const names = files.map((f, i) => labels[i] ?? (files.length === 2 ? ['전', '후'][i] : `파일${i + 1}`));
    const md = compareMd(files.map((f) => checkBatch(load(f), limit)), names);
    if (out) writeFileSync(out, md + '\n', 'utf8');
    else console.log(md);
    return;
  }
  const input = argv.find((a, i) => !a.startsWith('--') && !argv[i - 1]?.startsWith('--'));
  if (!input) throw new Error('입력 JSON 경로가 필요합니다.');
  const rep = checkBatch(load(input), limit);
  const json = JSON.stringify(rep, null, 2);
  if (out) writeFileSync(out, json, 'utf8');
  else console.log(json);
  console.error(Object.entries(rep.건수).map(([k, v]) => `${k}\t${v}`).join('\n'));
}
