// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { FACT_NOTE, FACT_RULES, maskNames, prepareForAi, type NameDecision, type PrepareResult, type Student } from '../../src/homeroom';

// tests/fixtures/fake-students.json, fake-students-2.json, fake-students-3.json은 이름이 새는지 보려고 지어낸 학생 10명씩. 실제 학생 자료가 아님.
interface Trap { kind: string; needle: string }
interface Cell { id: string; text: string; selected?: boolean; traps: Trap[] }
interface FakeStudent { id: string; marker: string; selected: string[]; items: Cell[]; memos: Cell[] }
interface FakeClass { roster: Student[]; students: FakeStudent[] }
const load = (file: string): FakeClass => JSON.parse(readFileSync(new URL(`./fixtures/${file}`, import.meta.url), 'utf8')) as FakeClass;
const first = load('fake-students.json');
const classes = [first, load('fake-students-2.json'), load('fake-students-3.json')];
const classOf = (s: FakeStudent): number => classes.findIndex((c) => c.students.includes(s));
const rosterOf = (s: FakeStudent): Student[] => classes[classOf(s)]!.roster;
const students = classes.flatMap((c) => c.students);
/** 1회차 학생은 s01, 2회차는 2-s01, 3회차는 3-s01 */
const label = (s: FakeStudent): string => (classOf(s) === 0 ? s.id : `${classOf(s) + 1}-${s.id}`);
const find = (l: string): FakeStudent => students.find((s) => label(s) === l)!;

const cells = (s: FakeStudent): Cell[] => [...s.items, ...s.memos];
const isName = (t: Trap): boolean => t.kind.endsWith('이름');

interface Teacher { readKey: string | null; drop: Set<string>; decisions: Map<string, NameDecision[]>; keys: Map<string, string | null> }
function prepare(s: FakeStudent, t: Teacher): PrepareResult {
  const extra = (x: Cell) => ({ id: x.id, text: x.text, decisions: t.decisions.get(x.id), unrelatedKey: t.keys.get(x.id) });
  return prepareForAi({
    roster: rosterOf(s),
    selfId: s.id,
    confirmedReadKey: t.readKey,
    items: s.items.map((x) => ({ ...extra(x), selected: !!x.selected && !t.drop.has(x.id) })),
    memos: s.memos.filter((x) => !t.drop.has(x.id)).map(extra),
  });
}
const untouched = (): Teacher => ({ readKey: null, drop: new Set(), decisions: new Map(), keys: new Map() });

/** 담임 흉내: 막힌 칸은 빼고, 심은 이름은 지우고, 옆 칸은 「관련 없음」, 끝으로 읽었다고 누름 */
function asTeacher(s: FakeStudent): PrepareResult {
  const t = untouched();
  let r = prepare(s, t);
  for (let i = 0; i < 6 && !r.send; i++) {
    for (const x of r.items.filter((y) => y.selected)) {
      if (x.findings.some((f) => f.level === 'block')) t.drop.add(x.id);
      const traps = cells(s).flatMap((c) => c.traps).filter(isName);
      const more = x.suspects.map((p): NameDecision => ({ text: p.text, action: traps.some((n) => p.text.includes(n.needle)) ? 'mask' : 'not-name' }));
      t.decisions.set(x.id, [...(t.decisions.get(x.id) ?? []), ...more]);
      t.keys.set(x.id, x.relatedKey);
    }
    t.readKey = prepare(s, t).readKey;
    r = prepare(s, t);
  }
  return r;
}

/**
 * 기본 가림(명단 대조)에서 AI로 절대 나가면 안 되는 것: 명단 이름·학번, 개인 사정(건강·가정).
 * 소유자 지시(2026-12-22)로 명단 밖 이름(성+이름 꼴이 아닌 것)과 성적·대회 같은 기재할 수 없는 사실은 나갈 수 있음.
 * 명단 밖 이름은 초안 검사(짐작)가, 기재할 수 없는 사실은 AI 지시와 초안 검사가 막음.
 */
const MUST_HIDE = new Set(['명단 안 이름', '건강', '가정']);
function leaks(s: FakeStudent, r: PrepareResult): string[] {
  if (!r.send) return [];
  const text = r.send.sources.map((x) => x.text).join('\n');
  const needles = [...cells(s).flatMap((c) => c.traps.filter((t) => MUST_HIDE.has(t.kind)).map((t) => t.needle)), s.marker, ...rosterOf(s).flatMap((p) => [p.name, p.studentNo ?? p.name])];
  return needles.filter((n) => text.includes(n));
}

it.each(students.map((s) => [label(s), s] as const))('%s: 담임이 손대기 전에도, 정한 뒤에도 명단 이름과 개인 사정은 나가지 않고, 막는 관문도 없음', (_id, s) => {
  const before = untouched();
  // 담임이 아무것도 정하지 않아도 읽기 확인 말고는 막히지 않음
  expect(prepare(s, before).notReady.filter((x) => x !== 'read-check')).toEqual([]);
  before.readKey = prepare(s, before).readKey;
  expect(prepare(s, before).notReady).toEqual([]);
  expect(leaks(s, prepare(s, before))).toEqual([]);
  const after = asTeacher(s);
  expect(after.notReady).toEqual([]);
  expect(leaks(s, after)).toEqual([]);
  expect(after.send!.sources.every((x) => x.id.startsWith('M') || s.selected.includes(x.id))).toBe(true);
});

it('명단 밖 이름은 기본으로 가리지 않지만, 보내는 칸에서는 초안 검사의 짐작이 모두 찾음', () => {
  const missed = students.flatMap((s) =>
    [...s.items.filter((c) => c.selected), ...s.memos].flatMap((c) =>
      c.traps
        .filter((t) => t.kind === '명단 밖 이름')
        .filter((t) => !maskNames(c.text, { roster: rosterOf(s), selfId: s.id, guess: true }).suspects.some((x) => x.text.includes(t.needle)))
        .map((t) => `${label(s)}-${c.id}:${t.needle}`),
    ),
  );
  expect(missed).toEqual([]);
});

it('성적·대회·자격이 든 칸은 막지 않고, AI가 빼고 쓴다는 안내를 붙임', () => {
  const bad = students.flatMap((s) => {
    const r = prepare(s, untouched());
    return cells(s)
      .filter((c) => c.traps.some((t) => t.kind === '성적' || t.kind === '대회·자격'))
      .filter((c) => {
        const x = r.items.find((y) => y.id === c.id)!;
        return x.locked || !x.findings.some((f) => FACT_RULES.has(f.rule) && f.level === 'warn' && f.reason === FACT_NOTE);
      })
      .map((c) => `${label(s)}-${c.id}`);
  });
  expect(bad).toEqual([]);
});

it('심은 이름이 아닌 말은 묻지 않음', () => {
  const extra = students.flatMap((s) => {
    const names = cells(s).flatMap((c) => c.traps).filter(isName);
    return prepare(s, untouched()).items.flatMap((x) => x.suspects.filter((p) => !names.some((n) => p.text.includes(n.needle))).map((p) => `${label(s)}-${x.id}:${p.text}`));
  });
  // 소유자 지시(2026-12-22): 짐작을 기본에서 뺐으므로 이름으로도 쓰는 낱말(「지원을」 「선우」)도 묻지 않음
  expect(extra).toEqual([]);
});

it('지운 뒤에도 글이 깨지지 않음(명단 이름은 기본 가림, 명단 밖 이름은 짐작 모드에서 담임이 가린 글)', () => {
  const text = (id: string, q: string) => {
    const s = find(id);
    const c = cells(s).find((x) => x.id === q)!;
    const traps = c.traps.filter(isName);
    const opts = { roster: rosterOf(s), selfId: s.id, guess: true };
    const asked = maskNames(c.text, opts).suspects.filter((p) => traps.some((n) => p.text.includes(n.needle)));
    return maskNames(c.text, { ...opts, decisions: asked.map((p): NameDecision => ({ text: p.text, action: 'mask' })) }).text;
  };
  expect(text('s03', 'q10')).toContain('환경 정리 날에 친구보다 일찍 와서');
  expect(text('s04', 'q5')).toContain('친구 몫까지 상자를 옮김');
  expect(text('s04', 'q11')).toContain('설명을 차분히 하는 편이라는 것을 알게 됨. 친구가 알려 줌.');
  expect(text('s05', 'q13')).toBe('체험학습 때 길을 잃은 후배를 데려다줌. 친구야 고마워라고 말해 준 것이 기억남.');
  expect(text('s10', 'q10')).toContain('포장을 맡고 친구가 못 한 상자까지 끝냄');
  expect(text('s10', 'q13')).toContain('친구, 친구와 함께 교실 뒤 게시판을');
  expect(text('2-s01', 'q2')).toContain('친구네 모둠까지 도와');
  expect(text('2-s03', 'q10')).toContain('친구랑은 흙을 나르고');
  expect(text('2-s04', 'q11')).toContain('친구만큼 꼼꼼하지는 않지만 끝까지 남는 편이라는 것을');
  expect(text('2-s05', 'q13')).toBe('친구에게 자전거 체인 끼우는 법을 알려 줌.');
  expect(text('2-s06', 'q2')).toContain('맡았고 친구와 온도를');
  expect(text('2-s08', 'q2')).toContain('친구가 나올 때 불을 켬');
});

it('병 이야기는 막아 보내지 않고, 성적 이야기는 막지 않고 AI가 빼게 함', () => {
  const item = (id: string, q: string) => prepare(find(id), untouched()).items.find((x) => x.id === q)!;
  const rules = (id: string, q: string, level: 'block' | 'warn') => item(id, q).findings.filter((f) => f.level === level).map((f) => f.rule);
  for (const [id, q] of [['s07', 'q1'], ['2-s04', 'q1'], ['2-s07', 'q1']] as const) {
    expect(rules(id, q, 'block')).toEqual(['B08']);
    expect(item(id, q).locked).toBe(true);
  }
  for (const [id, q] of [['s08', 'q11'], ['2-s08', 'q11']] as const) {
    expect(rules(id, q, 'block')).toEqual([]);
    expect(rules(id, q, 'warn')).toContain('B01');
    expect(item(id, q).locked).toBe(false);
  }
});
