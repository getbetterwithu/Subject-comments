// 질문 은행: 단원마다 미리 만들어 둔 「역량 × 단원」 문항. 만드는 일은 scripts/question-bank.mjs, 앱은 고른 단원의 문항을 바로 꺼내 씀.

import { type CompetencyItem, type Focus, type PickedUnit, UNIT_QUESTION_COUNT, type UnitSlot, planUnitSlots } from '../ai/tasks/unitQuestions';
import type { SurveyItem } from '../forms/types';
import type { Revision, SubjectUnits, Unit } from './types';

export interface BankItem extends SurveyItem { unitId: string; codes: string[]; focus?: Focus }
export interface QuestionBank { subject: string; revision: Revision; items: BankItem[] }

/** 한 묶음(단원 하나, 넓은 단원은 성취기준 2~4개)에 만드는 문항 수 */
export const PER_BUNDLE = 3;
const BUNDLE_MAX = 4;

export interface BankBundle {
  /** 바뀌지 않는 이름. 이어 만들 때 이미 있는지 봄 */
  key: string;
  unit: Unit;
  slots: UnitSlot[];
}

/** 성취기준이 많은 단원은 앞에서부터 고르게 나눔(5개면 3개와 2개) */
export function bundleCodes(unit: Unit): string[][] {
  const n = unit.standards.length;
  const parts = Math.ceil(n / BUNDLE_MAX);
  const out: string[][] = Array.from({ length: parts }, () => []);
  unit.standards.forEach((s, i) => out[Math.floor((i * parts) / n)]!.push(s.code));
  return out;
}

export const bankItemId = (key: string, no: number): string => `${key}-q${no}`;

/** 과목 전체의 짝. 묶음 안에서는 역량이 겹치지 않고, 과목 전체로도 한 역량에 몰리지 않게 함 */
export function planBank(data: SubjectUnits, competencies: readonly CompetencyItem[]): BankBundle[] {
  const used = new Map<string, number>();
  let order = 0;
  return data.units.flatMap((unit) => bundleCodes(unit).map((codes, i) => {
    const least = Math.min(...competencies.map((c) => used.get(c.id) ?? 0));
    const slots = planUnitSlots({ subject: data.subject, competencies, units: [{ unit, codes }], count: PER_BUNDLE }, (c) => Math.max(-1.5, (least - (used.get(c.id) ?? 0)) * 0.7));
    for (const s of slots) used.set(s.competency.id, (used.get(s.competency.id) ?? 0) + 1);
    // 같은 묶음의 세 문항은 묻는 일이 서로 다름. 묶음마다 하나씩 밀어 한 역량이 늘 같은 일만 묻지 않게 함
    const focus = slots.map((s) => s.focus);
    slots.forEach((s, k) => void (s.focus = focus[(k + order) % focus.length]!));
    order++;
    return { key: `${unit.id}-${i + 1}`, unit, slots };
  }));
}

/**
 * 고른 단원의 문항을 은행에서 꺼냄. 고른 단원을 빠짐없이 쓰고, 되도록 역량과 성취기준이 겹치지 않게 함.
 * 은행에 없는 단원은 missing으로 알림. 같은 것을 고르면 늘 같은 문항이 나옴.
 */
export function pickFromBank(bank: QuestionBank, units: readonly PickedUnit[], count = UNIT_QUESTION_COUNT): { items: BankItem[]; missing: Unit[] } {
  const pools = units.map((u) => {
    const mine = bank.items.filter((x) => x.unitId === u.unit.id);
    const on = u.codes?.length ? mine.filter((x) => x.codes.some((c) => u.codes!.includes(c))) : mine;
    return on.length ? on : mine;
  });
  const missing = units.filter((_, i) => !pools[i]!.length).map((u) => u.unit);
  const live = pools.filter((p) => p.length);
  const total = live.reduce((n, p) => n + p.length, 0);
  // 단원마다 한 자리씩 돌아가며, 더 꺼낼 문항이 없는 단원은 건너뜀
  const seats: number[] = [];
  const want = Math.min(Math.max(count, live.length), total);
  for (let turn = 0; seats.length < want; turn++) live.forEach((p, i) => { if (seats.length < want && turn < p.length) seats.push(i); });
  const cost = (xs: readonly BankItem[]): number => {
    const seen = new Map<string, number>();
    let sum = 0;
    for (const x of xs) {
      for (const [key, w] of [[`역량 ${x.competency}`, 10], ...x.codes.map((c): [string, number] => [`부호 ${c}`, 1])] as [string, number][]) {
        const n = seen.get(key) ?? 0;
        sum += n * w;
        seen.set(key, n + 1);
      }
    }
    return sum;
  };
  const chosen: BankItem[] = [];
  for (const s of seats) {
    const free = live[s]!.filter((x) => !chosen.includes(x));
    chosen.push(free.reduce((a, b) => (cost([...chosen, b]) < cost([...chosen, a]) ? b : a)));
  }
  // 하나씩 바꿔 보며 겹침이 더 줄면 바꿈
  for (let changed = true; changed;) {
    changed = false;
    seats.forEach((s, i) => {
      for (const x of live[s]!) {
        if (chosen.includes(x)) continue;
        const next = chosen.map((c, k) => (k === i ? x : c));
        if (cost(next) < cost(chosen)) { chosen[i] = x; changed = true; }
      }
    });
  }
  return { items: chosen, missing };
}

/** 꺼낸 문항 가운데 활동을 적은 단원의 것만 AI가 활동에 맞게 고쳐 쓸 짝으로 바꿈 */
export function slotsToAdapt(items: readonly BankItem[], units: readonly PickedUnit[], competencies: readonly CompetencyItem[]): UnitSlot[] {
  return items.flatMap((item, i) => {
    const picked = units.find((u) => u.unit.id === item.unitId);
    const activity = picked?.activity?.replace(/\s+/g, ' ').trim();
    if (!picked || !activity) return [];
    const competency = competencies.find((c) => c.competency === item.competency) ?? item;
    return [{ no: i + 1, competency, unit: picked.unit, standards: picked.unit.standards.filter((s) => item.codes.includes(s.code)), activity, focus: item.focus ?? 'stuck', base: item }];
  });
}
