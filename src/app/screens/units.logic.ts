/** 단원 고르기의 순수 로직(학년→개정, 담은 단원, 나올 문항, 설문틀에 넣기). 화면은 units.ts */
import type { FormJob, FormUnits, UnitPick } from '../../types';
import type { SurveyItem } from '../../forms/types';
import type { PickedUnit, UnitSlot } from '../../ai/tasks/unitQuestions';
import { revisionFor, unitsOf } from '../../curriculum';
import { pickFromBank, slotsToAdapt, type BankItem, type QuestionBank } from '../../curriculum/bank';
import type { Revision, SubjectUnits } from '../../curriculum/types';
import { templateOf } from '../../forms/templates';

export type Grade = 1 | 2 | 3;

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const tidy = (s: string | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();

/** 학년도는 3월에 바뀜(1·2월은 앞 학년도) */
export const schoolYearOf = (d: Date): number => d.getFullYear() - (d.getMonth() < 2 ? 1 : 0);
export const revisionNow = (grade: Grade, now = new Date()): Revision => revisionFor(grade, schoolYearOf(now));

/** 단원 자료가 있는 과목인지(목록에 없는 과목은 없음) */
export const hasUnits = (subject: string): boolean => !!(unitsOf(subject, '2022') ?? unitsOf(subject, '2015'));

const basicItems = (subject: string): SurveyItem[] => templateOf(subject)?.items ?? [];

/** 이 설문의 단원 고르기 상태. 예전 저장본에는 없으므로 기본 문항으로 시작한 설문으로 봄 */
export const planOf = (job: FormJob): FormUnits =>
  job.units ?? { picked: [], used: { key: '', sel: '', source: [], items: basicItems(job.template.subject), made: {}, picked: [] } };

/** 담은 단원의 개정: 단원을 담은 뒤에는 학년도가 바뀌어도 그대로 둠 */
export function revisionOf(plan: FormUnits, grade: Grade | null, now = new Date()): Revision | null {
  if (plan.revision && plan.picked.length) return plan.revision;
  return grade ? revisionNow(grade, now) : null;
}

/** 담은 단원(교육과정 순서). 다른 개정에서 담은 것은 빠짐 */
export function picksOf(data: SubjectUnits | null, plan: FormUnits): PickedUnit[] {
  return (data?.units ?? []).flatMap((unit) => {
    const p = plan.picked.find((x) => x.id === unit.id);
    if (!p) return [];
    const codes = unit.standards.map((s) => s.code).filter((c) => p.codes?.includes(c));
    const activity = tidy(p.activity);
    return [{ unit, ...(codes.length && codes.length < unit.standards.length ? { codes } : {}), ...(activity ? { activity } : {}) }];
  });
}
export const picksOfJob = (job: FormJob): PickedUnit[] => {
  const plan = planOf(job);
  return picksOf(plan.revision ? unitsOf(job.template.subject, plan.revision) : null, plan);
};

/** 같은 단원·성취기준을 골랐는지 볼 때 씀(활동은 빼고) */
export const selKey = (picks: readonly PickedUnit[]): string => picks.map((p) => [p.unit.id, ...(p.codes ?? [])].join(' ')).join('|');
export const planKey = (picks: readonly PickedUnit[]): string =>
  picks.length ? JSON.stringify(picks.map((p) => [p.unit.id, p.codes ?? [], p.activity ?? ''])) : '';

/** 고른 단원이 설문에 들어가 있는지. 아니면 문항 고치기로 바로 갈 수 없음 */
export function settled(job: FormJob): boolean {
  const { used } = planOf(job);
  return !!used && used.key === planKey(picksOfJob(job));
}

/** 새로 시작하거나 이어 할 때 열 화면 */
export const formScreen = (job: FormJob): 'units' | 'questions' => (settled(job) || job.made ? 'questions' : 'units');

/** 은행에 이 단원의 문항이 있는지 */
export const inBank = (bank: QuestionBank | null, unitId: string): boolean => !!bank?.items.some((x) => x.unitId === unitId);

/** 담은 단원에서 나올 문항. 같은 단원이면 앞에 꺼낸 것을 그대로 쓰고, 그사이 문항이 새로 생긴 단원이 있으면 다시 꺼냄 */
export function itemsFor(plan: FormUnits, picks: readonly PickedUnit[], bank: QuestionBank | null): BankItem[] {
  if (!picks.length) return [];
  const sel = selKey(picks);
  const ready = picks.filter((p) => inBank(bank, p.unit.id));
  const kept = [plan.used, plan.shown].find((x) => x?.sel === sel && x.source.length && ready.every((p) => x.source.some((i) => i.unitId === p.unit.id)));
  if (kept) return kept.source;
  return bank && ready.length ? pickFromBank(bank, picks).items : [];
}

const activityOf = (picks: readonly PickedUnit[], unitId: string | undefined): string => picks.find((p) => p.unit.id === unitId)?.activity ?? '';

/** 이미 이 활동에 맞게 고쳐 둔 문항(없으면 null) */
export function adaptedOf(plan: FormUnits, picks: readonly PickedUnit[], item: BankItem): SurveyItem | null {
  const a = activityOf(picks, item.unitId);
  if (!a || plan.used?.made[item.id] !== a) return null;
  return plan.used.items.find((x) => x.id === item.id) ?? null;
}

/** 활동에 맞게 AI가 고쳐야 하는 문항 */
export const slotsFor = (job: FormJob, picks: readonly PickedUnit[], source: readonly BankItem[]): UnitSlot[] => {
  const plan = planOf(job);
  return slotsToAdapt(source, picks, basicItems(job.template.subject)).filter((s) => !adaptedOf(plan, picks, source.find((x) => x.id === s.base!.id)!));
};

/** 활동을 적었지만 고치지 못해 미리 만든 문항으로 넣은 수 */
export function missedOf(job: FormJob): number {
  const { used } = planOf(job);
  if (!used || !settled(job)) return 0;
  const picks = picksOfJob(job);
  return used.source.filter((x) => { const a = activityOf(picks, x.unitId); return !!a && used.made[x.id] !== a; }).length;
}

/** 선생님이 문항을 고쳤는지(넣은 때의 문항과 다른지) */
export function edited(job: FormJob): boolean {
  const { used } = planOf(job);
  return !!used && !same(used.items, job.template.items);
}

/** 되돌릴 단원 문항이 있는지 */
export const fromUnits = (job: FormJob): boolean => !!job.units?.used?.source.length;

/** 담은 단원의 문항을 설문틀에 넣음. 넣을 문항이 없으면 과목의 기본 문항으로 시작. fresh는 이번에 AI가 활동에 맞게 고친 문항 */
export function putUnits(job: FormJob, plan: FormUnits, picks: readonly PickedUnit[], source: readonly BankItem[], fresh: readonly SurveyItem[] = []): void {
  const made: Record<string, string> = {};
  const items = source.map((x): SurveyItem => {
    const own = fresh.find((f) => f.id === x.id) ?? adaptedOf(plan, picks, x);
    if (own) {
      made[x.id] = activityOf(picks, x.unitId);
      return clone(own);
    }
    const { focus: _, ...rest } = clone(x);
    return rest;
  });
  job.template.items = items.length ? items : clone(basicItems(job.template.subject));
  job.units = {
    ...plan,
    used: {
      key: planKey(picks), sel: selKey(picks), source: clone([...source]), items: clone(job.template.items), made,
      picked: clone(plan.picked), ...(plan.grade ? { grade: plan.grade } : {}), ...(plan.revision ? { revision: plan.revision } : {}),
    },
  };
  delete job.units.shown;
}

/** 단원을 바꾸기 전(설문에 넣은 때)으로 돌림. 고친 문항은 그대로 */
export function undoPicks(job: FormJob): void {
  const used = job.units?.used;
  if (!used) return;
  job.units = { picked: clone(used.picked), ...(used.grade ? { grade: used.grade } : {}), ...(used.revision ? { revision: used.revision } : {}), used };
}

/* ───── 저장본 읽기 ───── */

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isItem = (v: unknown): v is BankItem =>
  isObj(v) && typeof v.id === 'string' && isObj(v.choice) && Array.isArray(v.choice.options) && isObj(v.write) && typeof v.write.question === 'string';
const items = (v: unknown): BankItem[] => (Array.isArray(v) ? clone(v.filter(isItem)) : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const gradeIn = (v: unknown): { grade?: Grade } => (v === 1 || v === 2 || v === 3 ? { grade: v } : {});
const revisionIn = (v: unknown): { revision?: Revision } => (v === '2022' || v === '2015' ? { revision: v } : {});
const picked = (v: unknown): UnitPick[] =>
  (Array.isArray(v) ? v : []).filter((x) => isObj(x) && typeof x.id === 'string').map((x) => ({
    id: x.id as string,
    ...(Array.isArray(x.codes) ? { codes: x.codes.filter((c: unknown): c is string => typeof c === 'string') } : {}),
    ...(typeof x.activity === 'string' ? { activity: x.activity } : {}),
  }));

/** 저장본에서 읽은 값. 모양이 다르면 버림(문항은 설문틀에 따로 있으므로 잃지 않음) */
export function fixUnits(v: unknown): FormUnits | undefined {
  if (!isObj(v) || !Array.isArray(v.picked)) return undefined;
  const u = v.used;
  const made = isObj(u) && isObj(u.made) ? Object.fromEntries(Object.entries(u.made).filter((e): e is [string, string] => typeof e[1] === 'string')) : {};
  return {
    ...gradeIn(v.grade), ...revisionIn(v.revision), picked: picked(v.picked),
    ...(isObj(v.shown) ? { shown: { sel: str(v.shown.sel), source: items(v.shown.source) } } : {}),
    ...(isObj(u) ? { used: { key: str(u.key), sel: str(u.sel), source: items(u.source), items: items(u.items), made, picked: picked(u.picked), ...gradeIn(u.grade), ...revisionIn(u.revision) } } : {}),
  };
}
