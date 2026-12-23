/**
 * 체험 표본을 단원 서술형 문항(src/ai/tasks/unitQuestions.ts unitItem)과 같은 꼴로 맞춤. 단원 문항 글을 고쳤으면 다시 돌림.
 *
 *   node scripts/make-samples.mjs
 *
 * 표본(src/samples/<과목>.json): { subject, items: [{ id, competency, unitId, codes, write, activities }], students: [["글", …]] }
 * 문항은 단원마다 하나(접수35 소유자 결정: 고르기 질문과 보기 없음). 고른 활동은 activities에 남아 떠올릴 거리로 보인다.
 * 예전 꼴(활동마다 고르기 + 쓰기)이면 같은 단원의 활동 문항을 하나로 묶고, 쓴 글에서 틀 문장을 떼어 그 단원의 답으로 합친다.
 * 답은 모두 지어낸 것이다. 이름과 학번은 앱이 지어 붙인다.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('../src/', import.meta.url));
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
const question = (name) => `${name.trim()} 단원을 통해 배운 것 중 가장 기억에 남는 것을 써 주세요.`;
const OLD_TAIL = ' 배운 점과 느낀 점, 발견한 것, 중요하다고 생각한 것을 같이 적었어요.';

/** 예전 답에서 틀 문장(「~에서 이런 일이 기억에 남아요.」, 끝의 안내 문장)을 뗌 */
function body(activity, text) {
  let t = typeof text === 'string' ? text.trim() : '';
  const head = `${activity}에서 이런 일이 기억에 남아요. `;
  if (t.startsWith(head)) t = t.slice(head.length);
  if (t.endsWith(OLD_TAIL.trim())) t = t.slice(0, -OLD_TAIL.trim().length).trim();
  return t;
}

for (const file of readdirSync(`${src}samples`).filter((f) => f.endsWith('.json'))) {
  const d = read(`${src}samples/${file}`);
  if (d.items.every((x) => !x.choice && x.unitId)) {
    console.log(`${d.subject}: 이미 서술형(문항 ${d.items.length}개)`);
    continue;
  }
  const bank = read(`${src}curriculum/activities/2022-${d.subject}.json`).items;
  const units = read(`${src}curriculum/data/2022-${d.subject}.json`).units;
  const groups = [];
  d.items.forEach((it, k) => {
    const x = bank.find((b) => b.id === it.id);
    if (!x) throw new Error(`${d.subject}: 없는 활동 문항 ${it.id}`);
    const unit = units.find((u) => u.id === x.unitId);
    if (!unit) throw new Error(`${d.subject}: 없는 단원 ${x.unitId}`);
    let g = groups.find((y) => y.unit.id === unit.id);
    if (!g) groups.push((g = { unit, competency: x.competency, acts: [], at: [] }));
    g.acts.push(x.activity);
    g.at.push(k);
  });
  const items = groups.map((g) => ({
    id: `${g.unit.id}-q`,
    competency: g.competency,
    unitId: g.unit.id,
    codes: g.unit.standards.map((s) => s.code),
    write: { question: question(g.unit.name) },
    activities: g.acts,
  }));
  const students = d.students.map((row) => groups.map((g) => g.at.map((k) => body(d.items[k].activity, row[k * 2 + 1])).filter(Boolean).join(' ')));
  const rows = (list) => `[\n${list.map((x) => JSON.stringify(x)).join(',\n')}\n]`;
  writeFileSync(`${src}samples/${file}`, `{"subject":${JSON.stringify(d.subject)},\n"items":${rows(items)},\n"students":${rows(students)}}\n`);
  console.log(`${d.subject}: 활동 문항 ${d.items.length}개 → 단원 문항 ${items.length}개, 학생 ${d.students.length}명`);
}
