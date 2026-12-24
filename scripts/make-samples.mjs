/**
 * 체험 표본을 단원 3칸 문항(src/ai/tasks/unitQuestions.ts unitItem)과 같은 꼴로 맞춤. 단원 문항 글을 고쳤으면 다시 돌림.
 *
 *   node scripts/make-samples.mjs --from <예전 표본 폴더>
 *
 * 표본(src/samples/<과목>.json): { subject, items: [{ id, competency, unitId, codes, group, choice, write, activities }], students: [["글", …]] }
 * 문항은 단원마다 한 묶음(접수39 소유자 승인): 묶음 제목은 단원 이름, 가장 기억에 남는 활동 고르기(보기는 고른 활동과 기타),
 * 그 활동을 고른 이유·알게 되거나 생각이 바뀐 점·더 해 본 것을 쓰는 쓰기. students의 칸은 문항 칸 순서(고르기, 쓰기, 고르기, 쓰기 …).
 *
 * 예전 꼴(활동마다 고르기 + 쓰기, ec1f340 앞 표본)을 받아, 같은 단원의 활동을 한 묶음으로 모은다.
 * 보기는 그 단원의 표본 활동에 같은 단원의 다른 활동(src/curriculum/activities 2022)을 더해 셋까지 채운다.
 * 학생마다 단원에서 쓴 글이 있는 활동 하나를 고른 것으로 두고(여럿이면 학생마다 돌아가며), 그 활동에 쓴 글을 쓰기 답으로 옮긴다.
 * 쓴 글에서 예전 틀 문장만 떼고 고쳐 쓰지 않는다. 답은 모두 지어낸 것이다. 이름과 학번은 앱이 지어 붙인다.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('../src/', import.meta.url));
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
const at = process.argv.indexOf('--from');
const from = at > 0 ? process.argv[at + 1] : join(src, 'samples');
/** unitQuestions.ts의 unitPickQuestion·unitReasonQuestion과 같은 글 */
const pick = (name, count) => `‘${name.trim()}’ 단원에서 가장 기억에 남는 활동을 ${count <= 2 ? "한 개" : "2개까지"} 골라 주세요.`;
const reason = (name, count) => `‘${name.trim()}’ 단원에서 고른 활동${count <= 2 ? "" : "(1~2개)"}을 선택한 이유, 하면서 알게 되거나 생각이 바뀐 점, 그 뒤에 더 찾아보거나 해 본 것이 있으면 함께 써 주세요.`;
const OLD_TAIL = '배운 점과 느낀 점, 발견한 것, 중요하다고 생각한 것을 같이 적었어요.';
const OPTION_COUNT = 3;

/** 예전 답에서 틀 문장(「~에서 이런 일이 기억에 남아요.」, 끝의 안내 문장)을 뗌 */
function body(activity, text) {
  let t = typeof text === 'string' ? text.trim() : '';
  const head = `${activity}에서 이런 일이 기억에 남아요. `;
  if (t.startsWith(head)) t = t.slice(head.length);
  if (t.endsWith(OLD_TAIL)) t = t.slice(0, -OLD_TAIL.length).trim();
  return t;
}

for (const file of readdirSync(from).filter((f) => f.endsWith('.json'))) {
  const d = read(join(from, file));
  if (!d.items.every((x) => x.activity && x.choice)) {
    console.log(`${d.subject}: 예전 꼴(활동마다 고르기)이 아니라 건너뜀`);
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
  const items = groups.map((g) => {
    const options = [...g.acts];
    for (const b of bank) {
      if (options.length >= OPTION_COUNT) break;
      if (b.unitId === g.unit.id && b.activity && !options.includes(b.activity)) options.push(b.activity);
    }
    return {
      id: `${g.unit.id}-q`,
      competency: g.competency,
      unitId: g.unit.id,
      codes: g.unit.standards.map((s) => s.code),
      group: g.unit.name.trim(),
      choice: { question: pick(g.unit.name, options.length), multiple: options.length > 2, maxSelect: options.length > 2 ? 2 : 1, options, other: true },
      write: { question: reason(g.unit.name, options.length) },
      activities: options,
    };
  });
  const students = d.students.map((row, i) => groups.flatMap((g) => {
    const wrote = g.at.map((k) => ({ act: d.items[k].activity, text: body(d.items[k].activity, row[k * 2 + 1]) })).filter((x) => x.text);
    if (!wrote.length) return ['', ''];
    const chosen = wrote[i % wrote.length];
    return [chosen.act, chosen.text];
  }));
  const rows = (list) => `[\n${list.map((x) => JSON.stringify(x)).join(',\n')}\n]`;
  writeFileSync(`${src}samples/${file}`, `{"subject":${JSON.stringify(d.subject)},\n"items":${rows(items)},\n"students":${rows(students)}}\n`);
  console.log(`${d.subject}: 활동 문항 ${d.items.length}개 → 단원 묶음 ${items.length}개, 학생 ${d.students.length}명`);
}
