// activity-build.mjs의 본체. 이름 파일이 역량, 부호, 묻는 일을 정하고 문항 파일은 내용만 가짐.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type CompetencyItem, type Focus, NONE_OPTION, type UnitQuestionDraft, type UnitSlot, activityFrame, itemOf, unitQuestionProblems } from '../src/ai/tasks/unitQuestions';
import { unitsOf } from '../src/curriculum';
import { type ActivityItem, type StoredActivity, type StoredBank, activityId } from '../src/curriculum/activities';
import type { Revision, SubjectUnits } from '../src/curriculum/types';
import { templateOf } from '../src/forms/templates';

export interface ActivityName { activity: string; competencyId: string; codes: string[]; focus: Focus; from?: string }
export interface ActivityNames { subject: string; revision: Revision; units: { unitId: string; activities: ActivityName[] }[] }
export interface ActivityDraft { unitId: string; activity: string; pick: string; options: string[]; write: string; example: string }
export interface ActivityDrafts { subject: string; revision: Revision; items: ActivityDraft[] }
/** 걸린 곳. activity가 비면 과목 전체의 문제 */
export interface ActivityProblem { unitId: string; activity: string; problems: string[] }

const keyOf = (unitId: string, activity: string): string => `${unitId}\n${activity}`;

/** 이름 하나를 문항 검사가 읽는 짝으로 바꿈 */
function slotOf(data: SubjectUnits, competencies: readonly CompetencyItem[], unitId: string, a: ActivityName, no: number): UnitSlot | string {
  const unit = data.units.find((u) => u.id === unitId);
  const competency = competencies.find((c) => c.id === a.competencyId);
  if (!unit) return `없는 단원 ${unitId}`;
  if (!competency) return `없는 역량 ${a.competencyId}`;
  const standards = unit.standards.filter((s) => a.codes.includes(s.code));
  if (!a.codes.length || standards.length !== a.codes.length) return `이 단원에 없는 부호가 있음(${a.codes.join(' ')})`;
  return { no, competency, unit, standards, activity: a.activity, focus: a.focus };
}

/** 이미 만든 활동 문항을 검사할 때 문항 꼴로 되돌림 */
export const draftOf = (item: ActivityItem): ActivityDraft => ({
  unitId: item.unitId, activity: item.activity, pick: item.choice.question,
  options: item.choice.options.filter((o) => o !== NONE_OPTION), write: item.write.question, example: item.example ?? '',
});

/** 이름과 문항을 합침. 걸린 곳이 하나라도 있으면 problems에 담음 */
export function buildActivities(names: ActivityNames, drafts: ActivityDrafts, data: SubjectUnits, competencies: readonly CompetencyItem[], fromDrafts?: ActivityDrafts): { items: ActivityItem[]; problems: ActivityProblem[] } {
  const items: ActivityItem[] = [];
  const problems: ActivityProblem[] = [];
  const told = (unitId: string, activity: string, ...p: string[]): void => void (p.length && problems.push({ unitId, activity, problems: p }));
  if (names.subject !== drafts.subject || names.revision !== drafts.revision) told('', '', `과목이나 개정이 다름(이름 ${names.revision} ${names.subject}, 문항 ${drafts.revision} ${drafts.subject})`);

  const listed = new Set(names.units.flatMap((u) => u.activities.map((a) => keyOf(u.unitId, a.activity))));
  const byKey = new Map<string, ActivityDraft>();
  for (const d of drafts.items) {
    const key = keyOf(d.unitId, d.activity);
    if (!listed.has(key)) told(d.unitId, d.activity, '이름 파일에 없는 활동');
    if (byKey.has(key)) told(d.unitId, d.activity, '같은 활동의 문항이 두 개');
    byKey.set(key, d);
  }
  const fromKey = new Map<string, ActivityDraft>();
  if (fromDrafts) {
    if (names.subject !== fromDrafts.subject) told('', '', `과목이 다름(이름 ${names.subject}, 가져올 문항 ${fromDrafts.subject})`);
    for (const d of fromDrafts.items) fromKey.set(keyOf(d.unitId, d.activity), d);
  }

  for (const { unitId, activities } of names.units) {
    const done: UnitQuestionDraft[] = [];
    activities.forEach((a, i) => {
      const own = byKey.get(keyOf(unitId, a.activity));
      const d = own ?? (a.from ? fromKey.get(keyOf(a.from, a.activity)) : undefined);
      // 문항 파일은 활동을 썼다는 표시만 한다. 학생에게 나가는 글은 활동 이름의 공통 틀이다.
      if (!d) return told(unitId, a.activity, '문항이 없음');
      const slot = slotOf(data, competencies, unitId, a, i + 1);
      if (typeof slot === 'string') return told(unitId, a.activity, slot);
      const draft: UnitQuestionDraft = { no: i + 1, ...activityFrame(a.activity) };
      told(unitId, a.activity, ...unitQuestionProblems(draft, slot, done));
      done.push(draft);
      items.push({ ...itemOf(slot, activityId(unitId, i + 1), draft), unitId, codes: a.codes, activity: a.activity, focus: a.focus });
    });
  }
  return { items, problems };
}

/** 2022에 같은 이름의 활동이 있으면 다른 값만 남김(앱 파일을 줄이려고). 합치는 일은 앱의 fillBank가 함 */
export function packItems(items: readonly ActivityItem[], base: readonly StoredActivity[]): StoredActivity[] {
  return items.map((x) => {
    const src = base.find((b) => b.activity === x.activity);
    if (!src) return x;
    const { id, unitId, codes, ...rest } = x;
    const own = Object.fromEntries(Object.entries(rest).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(src[k as keyof typeof src])));
    return { id, unitId, codes, from: src.id, ...own };
  });
}

const read = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8')) as T;

/**
 * 다시 만들 과목. 과목을 적지 않으면 문항 파일이나 이름 파일이 있는 과목을 모두 봄
 * (2015 정보처럼 문항 파일 없이 이름의 from으로 2022 문항을 가져오는 과목도 빠지지 않게).
 * 앱 자료는 있는데 이번에 보지 않는 과목은 skipped로 돌려 경고함
 */
export function pickSubjects(revision: string, asked: readonly string[], draftFiles: readonly string[], nameFiles: readonly string[], appFiles: readonly string[]): { subjects: string[]; skipped: string[] } {
  const ofRev = (files: readonly string[]): string[] => files.filter((f) => f.startsWith(`${revision}-`) && f.endsWith('.json')).map((f) => f.slice(revision.length + 1, -5));
  const subjects = asked.length ? [...asked] : [...new Set([...ofRev(draftFiles), ...ofRev(nameFiles)])].sort((a, b) => a.localeCompare(b, 'ko'));
  const skipped = asked.length ? [] : ofRev(appFiles).filter((x) => !subjects.includes(x));
  return { subjects, skipped };
}

export function main(argv: string[], root: string): number {
  const at = argv.indexOf('--revision');
  const given = at < 0 ? '2022' : argv[at + 1];
  if (given !== '2022' && given !== '2015') { console.error(`--revision은 2015 또는 2022만 됩니다(받은 값: ${given ?? '없음'}).`); return 1; }
  const revision: Revision = given;
  const asked = argv.filter((_, i) => at < 0 || (i !== at && i !== at + 1));
  const draftDir = join(root, 'scripts/activity-drafts');
  const nameDir = join(root, 'scripts/activity-names');
  const list = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir) : []);
  const { subjects, skipped } = pickSubjects(revision, asked, list(draftDir), list(nameDir), list(join(root, 'src/curriculum/activities')));
  if (!subjects.length) { console.error('문항 파일과 이름 파일이 없습니다(scripts/activity-drafts, scripts/activity-names).'); return 1; }
  for (const x of skipped) console.warn(`경고: ${revision}-${x}.json은 앱 자료만 있고 이름 파일도 문항 파일도 없어 다시 만들지 않음`);

  let failed = 0;
  for (const subject of subjects) {
    const file = `${revision}-${subject}.json`;
    const nameFile = join(nameDir, file);
    const draftFile = join(draftDir, file);
    const data = unitsOf(subject, revision);
    const template = templateOf(subject);
    const hasName = existsSync(nameFile);
    let names: ActivityNames | undefined;
    if (hasName) {
      try { names = read<ActivityNames>(nameFile); } catch (err) { console.error(`${subject}: 이름 파일을 읽지 못함 - ${(err as Error).message}`); failed++; continue; }
    }
    const usesFrom = !!names?.units.some((u) => u.activities.some((a) => !!a.from));
    const hasDraft = existsSync(draftFile);
    const lacks = [[nameFile, hasName], [draftFile, hasDraft || usesFrom], ['단원 자료', !!data], ['과목 틀', !!template]].filter(([, ok]) => !ok).map(([f]) => f);
    if (lacks.length || !names || !data || !template) { console.error(`${subject}: 없음 - ${lacks.join(', ')}`); failed++; continue; }

    let drafts: ActivityDrafts;
    let fromDrafts: ActivityDrafts | undefined;
    try {
      drafts = hasDraft ? read(draftFile) : { subject, revision, items: [] };
      const fromFile = join(draftDir, `2022-${subject}.json`);
      if (usesFrom && existsSync(fromFile)) fromDrafts = read(fromFile);
    } catch (err) { console.error(`${subject}: 파일을 읽지 못함 - ${(err as Error).message}`); failed++; continue; }
    const { items, problems } = buildActivities(names, drafts, data, template.items, fromDrafts);
    if (problems.length) {
      for (const p of problems) console.error(`${p.unitId} 「${p.activity}」\n${p.problems.map((x) => `  - ${x}`).join('\n')}`);
      console.error(`${subject}: ${problems.length}곳이 걸려 쓰지 않음`);
      failed++;
      continue;
    }
    const out = join(root, 'src/curriculum/activities', file);
    const baseFile = join(root, 'src/curriculum/activities', `2022-${subject}.json`);
    const base = revision !== '2022' && existsSync(baseFile) ? read<StoredBank>(baseFile).items : [];
    const bank: StoredBank = { subject, revision, items: packItems(items, base) };
    mkdirSync(join(root, 'src/curriculum/activities'), { recursive: true });
    writeFileSync(`${out}.tmp`, `${JSON.stringify(bank, null, 2)}\n`, 'utf8');
    renameSync(`${out}.tmp`, out);
    console.log(`${subject}: 문항 ${items.length}개`);
  }
  return failed ? 1 : 0;
}
