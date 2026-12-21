/**
 * 체험 표본 만들기: 지어낸 응답 원고(<폴더>/<과목>.json)를 src/samples/<과목>.json으로 줄여 담음.
 *
 *   node scripts/make-samples.mjs <원고 폴더>
 *
 * 원고: { subject, students: [{ no, answers: { "<문항 id>": { choice: ["보기", …], write: "글" } } }] }
 * 표본: { subject, items: [{ id, options: [쓰인 보기] }], students: [[[보기 번호, …], "글", [보기 번호, …], "글", …]] }
 * 문항 제목은 담지 않고 앱의 기본 설문틀에서 가져옴. 원고의 kind(답의 성격)는 담지 않음. 이름과 학번은 앱이 지어 붙임.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const from = process.argv[2];
if (!from) {
  console.error('쓰는 법: node scripts/make-samples.mjs <원고 폴더>');
  process.exit(1);
}
const src = fileURLToPath(new URL('../src/', import.meta.url));
const out = join(src, 'samples');
mkdirSync(out, { recursive: true });

const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
let bad = 0;
for (const file of readdirSync(join(src, 'forms/templates')).filter((f) => f.endsWith('.json')).sort()) {
  const t = read(join(src, 'forms/templates', file));
  const path = join(from, file);
  if (!existsSync(path)) {
    console.log(`${t.subject}: 원고 없음`);
    continue;
  }
  const d = read(path);
  const errs = [];
  if (d.subject !== t.subject) errs.push(`과목이 다름(${d.subject})`);
  if (d.students.length !== 28) errs.push(`${d.students.length}명`);
  const items = t.items.map((it) => ({ id: it.id, options: [] }));
  const ids = new Set(items.map((it) => it.id));
  const students = [...d.students].sort((a, b) => a.no - b.no).map((s) => {
    for (const id of Object.keys(s.answers)) if (!ids.has(id)) errs.push(`${s.no}번: 모르는 문항 ${id}`);
    return t.items.flatMap((it, i) => {
      const a = s.answers[it.id] ?? {};
      const picks = (a.choice ?? []).map((o) => {
        if (!it.choice.options.includes(o)) errs.push(`${s.no}번 ${it.id}: 없는 보기 「${o}」`);
        const list = items[i].options;
        if (!list.includes(o)) list.push(o);
        return list.indexOf(o);
      });
      if (picks.length > 1 && !it.choice.multiple) errs.push(`${s.no}번 ${it.id}: 하나만 고르는 문항에 여럿`);
      return [picks, (a.write ?? '').trim()];
    });
  });
  if (errs.length) {
    bad++;
    console.error(`${t.subject}: 넣지 않음\n  ${errs.slice(0, 10).join('\n  ')}`);
    continue;
  }
  const text = `{"subject":${JSON.stringify(t.subject)},\n"items":${JSON.stringify(items)},\n"students":[\n${students.map((s) => JSON.stringify(s)).join(',\n')}\n]}\n`;
  writeFileSync(join(out, file), text);
  console.log(`${t.subject}: ${students.length}명, ${Math.round(Buffer.byteLength(text) / 1024)}KB`);
}
process.exit(bad ? 1 : 0);
