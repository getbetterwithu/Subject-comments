/**
 * 체험 표본의 문항 글을 활동 문항(src/curriculum/activities)과 똑같이 맞춤. 활동 문항을 고쳤으면 다시 돌림.
 *
 *   node scripts/make-samples.mjs
 *
 * 표본(src/samples/<과목>.json): { subject, items: [{ id, competency, activity, choice, write }], students: [[[보기 번호, …], "글", …]] }
 * 답은 모두 지어낸 것이고 여기서 바꾸지 않음. 보기의 순서나 뜻이 바뀌었으면 답의 보기 번호를 손으로 고쳐야 함. 이름과 학번은 앱이 지어 붙임.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('../src/', import.meta.url));
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
for (const file of readdirSync(`${src}samples`).filter((f) => f.endsWith('.json'))) {
  const d = read(`${src}samples/${file}`);
  const bank = read(`${src}curriculum/activities/2022-${d.subject}.json`).items;
  const items = d.items.map(({ id }) => {
    const x = bank.find((b) => b.id === id);
    if (!x) throw new Error(`${d.subject}: 없는 활동 문항 ${id}`);
    return { id, competency: x.competency, activity: x.activity, choice: x.choice, write: x.write };
  });
  const rows = (list) => `[\n${list.map((x) => JSON.stringify(x)).join(',\n')}\n]`;
  writeFileSync(`${src}samples/${file}`, `{"subject":${JSON.stringify(d.subject)},\n"items":${rows(items)},\n"students":${rows(d.students)}}\n`);
  console.log(`${d.subject}: 문항 ${items.length}개, 학생 ${d.students.length}명`);
}
