/**
 * 체험 표본의 문항 글을 활동 문항(src/curriculum/activities)과 똑같이 맞춤. 활동 문항을 고쳤으면 다시 돌림.
 *
 *   node scripts/make-samples.mjs
 *
 * 표본(src/samples/<과목>.json): { subject, items: [{ id, competency, activity, choice, write }], students: [[[보기 번호, …], "글", …]] }
 * 답은 모두 지어낸 것이다. 이름과 학번은 앱이 지어 붙인다.
 * 보기가 한 일 체크에서 기억에 남는 쪽으로 바뀌면, 빈 답은 해당 없음으로 두고 나머지의 보기 번호와 글을 새 꼴에 맞춘다.
 */
const TAIL = '배운 점과 느낀 점, 발견한 것, 중요하다고 생각한 것을 같이 적었어요.';
function fitOne(item, choice, write) {
  const none = item.choice.options.length - 1;
  const text = typeof write === 'string' ? write.trim() : '';
  const picked = Array.isArray(choice) ? choice : [];
  if (!text || (picked.length === 1 && picked[0] === none)) return [[none], ''];
  if (text.endsWith(TAIL) && picked.length === 1 && picked[0] >= 0 && picked[0] < 4) return [picked, text];
  let h = 0;
  for (const ch of text) h = (h * 33 + ch.charCodeAt(0)) >>> 0;
  const body = text.replace(/[.!?…]+$/u, '');
  return [[h % 4], `${item.activity}에서 이런 일이 기억에 남아요. ${body}. ${TAIL}`];
}
function fitRow(items, row) {
  const out = [];
  for (let i = 0; i < items.length; i++) {
    const [c, w] = fitOne(items[i], row[i * 2], row[i * 2 + 1]);
    out.push(c, w);
  }
  return out;
}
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
  const students = d.students.map((row) => fitRow(items, row));
  writeFileSync(`${src}samples/${file}`, `{"subject":${JSON.stringify(d.subject)},\n"items":${rows(items)},\n"students":${rows(students)}}\n`);
  console.log(`${d.subject}: 문항 ${items.length}개, 학생 ${d.students.length}명`);
}
