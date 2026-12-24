/** 단원 고르기의 순수 로직(학년→개정, 고른 활동, 나올 문항, 설문틀에 넣기). 화면은 units.ts */
import type { ActivityPick, FormJob, FormUnits, UnitPick } from '../../types';
import type { SurveyItem } from '../../forms/types';
import { unitItem, unitPickQuestion, unitReasonQuestion, type PickedUnit } from '../../ai/tasks/unitQuestions';
import { revisionFor, unitsOf } from '../../curriculum';
import type { ActivityBank, ActivityItem } from '../../curriculum/activities';
import type { BankItem } from '../../curriculum/bank';
import type { Revision, SubjectUnits, Unit } from '../../curriculum/types';
import { templateOf } from '../../forms/templates';
import { unitCompetencies } from '../../curriculum/unitCompetency';

export type Grade = 1 | 2 | 3;

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
export const tidy = (s: string | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
const flat = (s: string): string => s.replace(/\s+/g, '').toLowerCase();

/** 학년도는 3월에 바뀜(1·2월은 앞 학년도) */
export const schoolYearOf = (d: Date): number => d.getFullYear() - (d.getMonth() < 2 ? 1 : 0);
export const revisionNow = (grade: Grade, now = new Date()): Revision => revisionFor(grade, schoolYearOf(now));

/** 단원 자료가 있는 과목인지(목록에 없는 과목은 없음) */
export const hasUnits = (subject: string): boolean => !!(unitsOf(subject, '2022') ?? unitsOf(subject, '2015'));

const basicItems = (subject: string): SurveyItem[] => templateOf(subject)?.items ?? [];

/**
 * 단원 문항의 역량(접수44): 단원의 성취기준과 짝지은 과목 기본 문항의 역량(unitCompetency.json, 둘이면 앞의 것).
 * 짝이 없는 단원은 예전처럼 과목 첫 기본 문항의 역량
 */
export const unitCompetencyOf = (subject: string, unitId: string): string =>
  unitCompetencies(subject, unitId)[0]?.competency ?? basicItems(subject)[0]?.competency ?? '수업에서 새로 시도한 점';

/** 이 설문의 단원 고르기 상태. 예전 저장본에는 없으므로 기본 문항으로 시작한 설문으로 봄 */
export const planOf = (job: FormJob): FormUnits =>
  job.units ?? { picked: [], used: { key: '', source: [], items: basicItems(job.template.subject), made: {}, picked: [] } };

/** 담은 단원의 개정: 단원을 담은 뒤에는 학년도가 바뀌어도 그대로 둠 */
export function revisionOf(plan: FormUnits, grade: Grade | null, now = new Date()): Revision | null {
  if (plan.revision && plan.picked.some((p) => p.acts?.length !== 0)) return plan.revision;
  return grade ? revisionNow(grade, now) : null;
}

export interface Picked extends PickedUnit {
  /** 고른 활동. 예전 방식으로 만든 설문의 단원에는 없음 */
  acts?: ActivityPick[];
}

/** 담은 단원(교육과정 순서). 다른 개정에서 담은 것과 활동을 고르지 않은 것은 빠짐 */
export function picksOf(data: SubjectUnits | null, plan: Pick<FormUnits, 'picked'>): Picked[] {
  return (data?.units ?? []).flatMap((unit): Picked[] => {
    const p = plan.picked.find((x) => x.id === unit.id);
    if (!p) return [];
    if (p.acts) return p.acts.length ? [{ unit, acts: p.acts }] : [];
    const codes = unit.standards.map((s) => s.code).filter((c) => p.codes?.includes(c));
    const activity = tidy(p.activity);
    return [{ unit, ...(codes.length && codes.length < unit.standards.length ? { codes } : {}), ...(activity ? { activity } : {}) }];
  });
}
export const picksOfJob = (job: FormJob): Picked[] => {
  const plan = planOf(job);
  return picksOf(plan.revision ? unitsOf(job.template.subject, plan.revision) : null, plan);
};

export const planKey = (picks: readonly Picked[]): string =>
  picks.length ? JSON.stringify(picks.map((p) => (p.acts ? [p.unit.id, ...p.acts.map((a) => [a.id, a.name])] : [p.unit.id, p.codes ?? [], p.activity ?? '']))) : '';

/** 고른 단원과 활동이 설문에 들어가 있는지. 아니면 문항 고치기로 바로 갈 수 없음 */
export function settled(job: FormJob): boolean {
  const { used } = planOf(job);
  return !!used && used.key === planKey(picksOfJob(job));
}

/** 새로 시작하거나 이어 할 때 열 화면 */
export const formScreen = (job: FormJob): 'units' | 'questions' => (settled(job) || job.made ? 'questions' : 'units');

/* ───── 활동 고르기 ───── */

/** 그 단원의 활동 목록(없으면 빈 배열) */
export const activitiesOf = (bank: ActivityBank | null | undefined, unitId: string): ActivityItem[] => bank?.items.filter((x) => x.unitId === unitId) ?? [];

/** 예전 방식으로 만든 설문의 단원은 넣어 둔 문항이 있을 때만 그대로 두고, 아니면 활동을 고를 단원으로 바꿈. 한 줄로 적은 활동은 직접 적은 활동이 됨 */
function upgrade(list: UnitPick[], used: FormUnits['used']): UnitPick[] {
  return list.map((p) => {
    if (p.acts || used?.source.some((x) => x.unitId === p.id)) return p;
    const name = tidy(p.activity);
    return { id: p.id, acts: name ? [{ id: `${p.id}-m1`, name, own: true }] : [] };
  });
}
/** 고른 것을 바꿈. 활동을 모두 뺀 단원은 담은 단원에서도 빠짐 */
export const changePicks = (plan: FormUnits, fn: (list: UnitPick[]) => UnitPick[]): UnitPick[] => fn(upgrade(clone(plan.picked), plan.used));

/** 활동 하나를 고르거나 뺌. 목록의 활동은 목록 순서대로, 직접 적은 것은 그 뒤에 둠 */
export function toggleActivity(list: UnitPick[], unitId: string, act: ActivityPick, order: readonly ActivityItem[]): UnitPick[] {
  const p = list.find((x) => x.id === unitId);
  const cur = p?.acts ?? [];
  const had = cur.some((a) => a.id === act.id && a.name === act.name);
  const next = had ? cur.filter((a) => a.id !== act.id || a.name !== act.name) : [...cur.filter((a) => a.id !== act.id), act];
  const at = (a: ActivityPick): number => { const i = order.findIndex((x) => x.id === a.id); return i < 0 ? order.length : i; };
  next.sort((a, b) => Number(!!a.own) - Number(!!b.own) || at(a) - at(b));
  if (!next.length) return list.filter((x) => x !== p);
  const now: UnitPick = { id: unitId, acts: next };
  return p ? list.map((x) => (x === p ? now : x)) : [...list, now];
}

/** 직접 적은 활동을 더함. 비었거나 이미 고른 이름이면 그대로 두고, 목록에 있는 이름이면 그 활동을 고름 */
export function addOwn(list: UnitPick[], unitId: string, text: string, order: readonly ActivityItem[]): UnitPick[] {
  const name = tidy(text);
  const acts = list.find((x) => x.id === unitId)?.acts ?? [];
  if (!name || acts.some((a) => flat(a.name) === flat(name))) return list;
  const listed = order.find((x) => flat(x.activity) === flat(name));
  if (listed) return toggleActivity(list, unitId, { id: listed.id, name: listed.activity }, order);
  const no = Math.max(0, ...acts.map((a) => (a.own ? Number(/-m(\d+)$/.exec(a.id)?.[1] ?? 0) : 0))) + 1;
  return toggleActivity(list, unitId, { id: `${unitId}-m${no}`, name, own: true }, order);
}

/* ───── 나올 문항 ───── */

/**
 * 예전(9ba031c~253 사이)에 만든 접은 설문: 고른 활동 전체를 「가장 기억에 남는 활동」 고르기 하나와 쓰기 하나로 묶었다.
 * 새 설문은 접지 않지만, 이미 만든 접은 설문과 그 응답을 읽을 때 이 글과 id로 알아본다(upload.logic.ts, 저장본).
 */
export const MEMORABLE_PICK = '이번 수업에서 한 활동 가운데 가장 기억에 남는 활동은 무엇인가요?';
export const MEMORABLE_WRITE = '고른 활동에서 배운 점과 느낀 점, 발견한 것, 중요하다고 생각한 것을 써 주세요.';
export const FOLDED_ID = 'memorable-activity';

/** 단원 하나와 그 문항. acts가 없으면 예전 방식으로 넣어 둔 문항 */
export interface Entry { unit: Unit; item: BankItem; acts?: ActivityPick[] }

/**
 * 설문에 들어갈 문항 전부. 접수39 소유자 승인: 단원마다 한 묶음(묶음 제목 = 단원 이름, 가장 기억에 남는 활동 고르기, 그 활동에 대한 쓰기).
 * 고르기 보기는 그 단원에서 고른 활동 이름과 기타(직접 쓰기). 활동을 빼거나 직접 적어 더하면 보기도 따라 바뀜.
 * 이미 넣은 3칸 문항은 넣은 때의 질문 글을 그대로 씀(선생님이 고친 글을 지킴). 보기만 지금 고른 활동으로 맞춤.
 * 예전 문항(활동마다 고르기, 접수35의 서술형 하나)은 새 3칸 문항으로 바꿈(고친 글이 있으면 바꾸기 전에 화면이 물음).
 */
export function entriesOf(subject: string, plan: FormUnits, picks: readonly Picked[], _bank?: ActivityBank | null): Entry[] {
  const used = plan.used;
  const before = (id: string): BankItem | undefined => {
    const src = used?.source.find((x) => x.id === id);
    const put = used?.items.find((x) => x.id === id);
    return src && { ...src, ...put, unitId: src.unitId, codes: src.codes };
  };
  // 예전에 접어 넣은 설문을 고른 활동 그대로 다시 열면, 넣은 문항을 그대로 보임
  if (used && used.items.some((x) => x.id === FOLDED_ID) && used.key === planKey(picks)) {
    return used.items.map((item): Entry => {
      const unit = picks.find((p) => p.unit.id === item.unitId)?.unit ?? picks[0]!.unit;
      return { unit, item: { ...item, unitId: unit.id, codes: unit.standards.map((x) => x.code) } };
    });
  }
  return picks.flatMap(({ unit, acts }): Entry[] => {
    if (!acts) return (used?.source ?? []).filter((x) => x.unitId === unit.id).map((x) => ({ unit, item: before(x.id)! }));
    const fresh = unitItem(unit, subject, unitCompetencyOf(subject, unit.id), acts.map((a) => a.name));
    const old = before(fresh.id);
    let item: BankItem = fresh;
    if (old?.choice?.other && fresh.choice) {
      const previousCount = old.choice.options.length;
      const standardPick = old.choice.question === unitPickQuestion(unit.name)
        || old.choice.question === unitPickQuestion(unit.name, previousCount);
      const standardWrite = old.write.question === unitReasonQuestion(unit.name)
        || old.write.question === unitReasonQuestion(unit.name, previousCount)
        || old.write.question === unitReasonQuestion(unit.name).replace('선택한 이유', '고른 이유');
      item = {
        ...old,
        choice: { ...fresh.choice, question: standardPick ? fresh.choice.question : old.choice.question },
        write: standardWrite ? fresh.write : old.write,
        activities: fresh.activities!,
      };
    }
    return [{ unit, acts, item }];
  });
}

/** 선생님이 문항을 고쳤는지(넣은 때의 문항과 다른지). 활동을 뺀 것은 고친 것으로 보지 않음 */
export function edited(job: FormJob): boolean {
  const { used } = planOf(job);
  if (!used) return false;
  const left = new Set(job.template.items.map((x) => x.id));
  return !same(used.items.filter((x) => (!x.activity && !x.activities) || left.has(x.id)), job.template.items);
}

/** 되돌릴 단원 문항이 있는지 */
export const fromUnits = (job: FormJob): boolean => !!job.units?.used?.source.length;

/* ───── 설문틀에 넣고 빼기 ───── */

/** 고른 활동의 문항을 설문틀에 넣음. 단원을 고르지 않으면 기본 문항으로 대신하지 않고 빈 목록으로 둠. fresh는 이번에 AI가 만든 문항(id는 활동의 id) */
export function putUnits(job: FormJob, plan: FormUnits, picks: readonly Picked[], entries: readonly Entry[], fresh: readonly SurveyItem[] = []): void {
  const made: Record<string, string> = {};
  const items = entries.map(({ item, acts }): SurveyItem => {
    const own = fresh.find((f) => f.id === item.id);
    const before = plan.used?.made[item.id];
    if (!acts && before) made[item.id] = before;
    const { focus: _, ...rest } = clone({ ...item, ...own }) as BankItem;
    return rest;
  });
  const picked = clone(plan.picked.filter((p) => p.acts?.length !== 0));
  job.template.items = items;
  job.units = {
    ...(plan.grade ? { grade: plan.grade } : {}), ...(plan.revision ? { revision: plan.revision } : {}),
    picked,
    used: {
      key: planKey(picks), source: clone(entries.map((e) => e.item)), items: clone(job.template.items), made,
      picked: clone(picked), ...(plan.grade ? { grade: plan.grade } : {}), ...(plan.revision ? { revision: plan.revision } : {}),
    },
  };
}

/** 넣은 때 고른 것 가운데 keep인 활동만 남겨 지금 고른 것으로 삼음 */
function takeUsed(job: FormJob, keep: (act: ActivityPick) => boolean): void {
  const used = job.units?.used;
  if (!used) return;
  const picked = clone(used.picked).flatMap((p): UnitPick[] => {
    if (!p.acts) return [p];
    const acts = p.acts.filter(keep);
    return acts.length ? [{ ...p, acts }] : [];
  });
  job.units = { picked, ...(used.grade ? { grade: used.grade } : {}), ...(used.revision ? { revision: used.revision } : {}), used };
  used.key = planKey(picksOfJob(job));
}

/**
 * 설문에 들어 있는 문항에 고른 활동을 맞춤: 문항을 뺐거나, 바꾸던 활동을 그만두었을 때. 고친 문항은 그대로.
 * 단원 3칸 문항과 예전 접은 문항은 고르기 보기에 남은 활동 이름으로, 고르기 없는 단원 서술형 문항은 그 단원의 활동을 모두 고른 것으로,
 * 예전 활동 문항은 id로 봄
 */
export const matchPicks = (job: FormJob): void => {
  const unitOf = (a: ActivityPick): string => a.id.replace(/-(?:a|m)\d+$/, '');
  const inOptions = (x: SurveyItem, a: ActivityPick): boolean => (x.choice?.options ?? []).some((o) => tidy(o) === tidy(a.name));
  const unitItems = job.template.items.filter((x) => x.activities || x.id.endsWith('-q'));
  takeUsed(job, (a) => unitItems.some((x) => x.unitId === unitOf(a) && (!x.choice || inOptions(x, a))) || job.template.items.some((x) =>
    x.id === a.id || (x.id === FOLDED_ID && inOptions(x, a)),
  ));
};

/** 문항을 넣은 때로 되돌리면 뺐던 활동도 다시 고른 것이 됨 */
export const restorePicks = (job: FormJob): void => takeUsed(job, () => true);

/* ───── 저장본 읽기 ───── */

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isItem = (v: unknown): v is BankItem =>
  isObj(v) && typeof v.id === 'string' && (v.choice === undefined || (isObj(v.choice) && Array.isArray(v.choice.options))) && isObj(v.write) && typeof v.write.question === 'string';
const items = (v: unknown): BankItem[] => (Array.isArray(v) ? clone(v.filter(isItem)) : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const gradeIn = (v: unknown): { grade?: Grade } => (v === 1 || v === 2 || v === 3 ? { grade: v } : {});
const revisionIn = (v: unknown): { revision?: Revision } => (v === '2022' || v === '2015' ? { revision: v } : {});
const acts = (v: unknown[]): ActivityPick[] =>
  v.flatMap((x) => (isObj(x) && typeof x.id === 'string' && typeof x.name === 'string' ? [{ id: x.id, name: x.name, ...(x.own === true ? { own: true as const } : {}) }] : []));
const picked = (v: unknown): UnitPick[] =>
  (Array.isArray(v) ? v : []).filter((x) => isObj(x) && typeof x.id === 'string').map((x) => ({
    id: x.id as string,
    ...(Array.isArray(x.acts) ? { acts: acts(x.acts) } : {}),
    ...(Array.isArray(x.codes) ? { codes: x.codes.filter((c: unknown): c is string => typeof c === 'string') } : {}),
    ...(typeof x.activity === 'string' ? { activity: x.activity } : {}),
  }));

/** 저장본에서 읽은 값. 모양이 다르면 버림(문항은 설문틀에 따로 있으므로 잃지 않음) */
export function fixUnits(v: unknown): FormUnits | undefined {
  if (!isObj(v) || !Array.isArray(v.picked)) return undefined;
  const u = v.used;
  const made = isObj(u) && isObj(u.made) ? Object.fromEntries(Object.entries(u.made).filter((e): e is [string, string] => typeof e[1] === 'string')) : {};
  const used = isObj(u) ? { key: str(u.key), source: items(u.source), items: items(u.items), made, picked: picked(u.picked), ...gradeIn(u.grade), ...revisionIn(u.revision) } : undefined;
  const now = picked(v.picked);
  return {
    ...gradeIn(v.grade), ...revisionIn(v.revision),
    // 설문에 넣은 그대로면 예전 방식이어도 손대지 않음
    picked: same(now, used?.picked) ? now : upgrade(now, used),
    ...(used ? { used } : {}),
  };
}
