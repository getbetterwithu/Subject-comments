/**
 * 체험 표본을 접은 설문으로 맞춤. 고른 활동이 여러 개여도 문항은 하나(활동 이름 고르기 + 그 활동에 대한 쓰기).
 *
 *   node scripts/make-samples.mjs
 *
 * 표본(src/samples/<과목>.json): { subject, items: [{ id, competency, choice, write }], students: [[[보기 번호], "글"]] }
 * 답은 모두 지어낸 것이다. 이름과 학번은 앱이 지어 붙인다.
 * 활동마다 문항이 있던 표본은, 글이 가장 긴 활동을 고른 것으로 두고 그 글만 남긴다. 이미 접힌 표본은 질문 글만 다시 맞춘다.
 */
const PICK = '이번 수업에서 한 활동 가운데 가장 기억에 남는 활동은 무엇인가요?';
const WRITE = '고른 활동에서 배운 점과 느낀 점, 발견한 것, 중요하다고 생각한 것을 써 주세요.';
const NONE = '해당 없음';
const FOLDED = 'memorable-activity';

function namesOf(d, bank) {
  const cur = d.items[0];
  if (d.items.length === 1 && cur?.id === FOLDED) return cur.choice.options.filter((o) => o !== NONE);
  return d.items.map(({ id }) => {
    const x = bank.find((b) => b.id === id);
    if (!x) throw new Error(`${d.subject}: 없는 활동 문항 ${id}`);
    return x.activity;
  });
}
function foldRow(names, row) {
  const none = names.length;
  const picked = Array.isArray(row[0]) ? row[0] : null;
  if (row.length === 2 && picked?.length === 1 && typeof row[1] === 'string' && picked[0] >= 0 && picked[0] <= none) return [picked, row[1]];
  let best = -1;
  let bestLen = 0;
  for (let i = 0; i < names.length; i++) {
    const text = typeof row[i * 2 + 1] === 'string' ? row[i * 2 + 1].trim() : '';
    if (text.length > bestLen) { bestLen = text.length; best = i; }
  }
  if (best < 0) return [[none], ''];
  return [[best], row[best * 2 + 1].trim()];
}
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('../src/', import.meta.url));
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
for (const file of readdirSync(`${src}samples`).filter((f) => f.endsWith('.json'))) {
  const d = read(`${src}samples/${file}`);
  const bank = read(`${src}curriculum/activities/2022-${d.subject}.json`).items;
  const names = namesOf(d, bank);
  const fromBank = bank.find((b) => b.id === d.items[0]?.id);
  const competency = d.items[0]?.id === FOLDED ? d.items[0].competency : (fromBank?.competency ?? d.items[0]?.competency ?? '');
  const items = [{
    id: FOLDED,
    competency,
    choice: { question: PICK, multiple: false, options: [...names, NONE] },
    write: { question: WRITE },
  }];
  const rows = (list) => `[\n${list.map((x) => JSON.stringify(x)).join(',\n')}\n]`;
  const students = d.students.map((row) => foldRow(names, row));
  writeFileSync(`${src}samples/${file}`, `{"subject":${JSON.stringify(d.subject)},\n"items":${rows(items)},\n"students":${rows(students)}}\n`);
  console.log(`${d.subject}: 문항 ${items.length}개, 보기 ${names.length}개, 학생 ${d.students.length}명`);
}
