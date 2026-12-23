/** 접수35: 고른 활동은 단원 서술형 문항 하나에 떠올릴 거리로 묶임(고르기 없음). 예전에 접어 만든 설문은 그대로 읽음. 활동 목록은 실제 2022 과학 목록 */
import { describe, expect, it } from 'vitest';
import { unitsOf } from '../../src/curriculum';
import { loadActivityBank } from '../../src/curriculum/activities';
import { NONE_OPTION, unitWriteQuestion } from '../../src/ai/tasks/unitQuestions';
import { templateOf } from '../../src/forms/templates';
import {
  activitiesOf, entriesOf, FOLDED_ID, fixUnits, matchPicks, MEMORABLE_PICK, MEMORABLE_WRITE, picksOf, planKey, putUnits,
} from '../../src/app/screens/units.logic';
import type { FormJob, UnitPick } from '../../src/types';

const NAMES = ['생물의 구성과 다양성', '열', '물질의 상태 변화'];
const scienceUnits = () => unitsOf('과학', '2022')!.units.filter((u) => NAMES.includes(u.name));
const newJob = (): FormJob => ({ id: 'f1', template: structuredClone(templateOf('과학')!), createdAt: '2026-12-22T00:00:00Z' });

describe('단원마다 서술형 문항', () => {
  it('과학 세 단원에서 활동 여섯 개를 고르면 단원마다 서술형 문항 하나씩, 고른 활동은 떠올릴 거리로 들어감', async () => {
    const bank = (await loadActivityBank('과학', '2022'))!;
    const units = scienceUnits();
    expect(units.map((u) => u.name)).toEqual(NAMES);
    // 단원마다 앞의 두 활동
    const picked: UnitPick[] = units.map((u) => ({ id: u.id, acts: activitiesOf(bank, u.id).slice(0, 2).map((a) => ({ id: a.id, name: a.activity })) }));
    const plan = { picked, revision: '2022' as const };
    const picks = picksOf(unitsOf('과학', '2022'), plan);
    const entries = entriesOf('과학', plan, picks, bank);
    expect(entries).toHaveLength(3);
    expect(entries.every((e) => !e.needsAi)).toBe(true);

    const job = newJob();
    putUnits(job, plan, picks, entries);
    const items = job.template.items;
    expect(items).toHaveLength(3);
    expect(items.some((x) => x.id === FOLDED_ID || x.choice || x.id === MEMORABLE_PICK)).toBe(false);
    expect(JSON.stringify(items)).not.toContain(NONE_OPTION);
    for (const [i, it] of items.entries()) {
      expect(it.id).toBe(`${units[i]!.id}-q`);
      expect(it.unitId).toBe(units[i]!.id);
      expect(it.write.question).toBe(unitWriteQuestion(units[i]!.name));
      expect(it.activities).toEqual(picked[i]!.acts!.map((a) => a.name));
    }
    expect(items[0]!.write.question).toBe('생물의 구성과 다양성 단원을 통해 배운 것 중 가장 기억에 남는 것을 써 주세요.');
    expect(items[0]!.activities![0]).toBe('양파 표피와 입안 상피세포를 현미경으로 관찰하기');
  });
});

describe('예전에 접어 만든 설문', () => {
  /** 9ba031c~253 사이에 만들어 저장된 모양: 활동 셋을 보기로 묶은 고르기 하나·쓰기 하나 */
  const foldedJob = async (): Promise<FormJob> => {
    const bank = (await loadActivityBank('과학', '2022'))!;
    const [u1, u2] = scienceUnits();
    const acts1 = activitiesOf(bank, u1!.id).slice(0, 2).map((a) => ({ id: a.id, name: a.activity }));
    const acts2 = activitiesOf(bank, u2!.id).slice(0, 1).map((a) => ({ id: a.id, name: a.activity }));
    const picked: UnitPick[] = [{ id: u1!.id, acts: acts1 }, { id: u2!.id, acts: acts2 }];
    const folded = {
      id: FOLDED_ID, competency: '예상 밖 결과 다루기',
      choice: { question: MEMORABLE_PICK, multiple: false, options: [...acts1, ...acts2].map((a) => a.name).concat(NONE_OPTION) },
      write: { question: MEMORABLE_WRITE },
    };
    const key = planKey(picksOf(unitsOf('과학', '2022'), { picked }));
    // 저장본을 다시 읽는 길(fixUnits)을 거친 모양
    const units = fixUnits(JSON.parse(JSON.stringify({ picked, revision: '2022', used: { key, source: [folded], items: [folded], made: {}, picked, revision: '2022' } })))!;
    return { ...newJob(), template: { ...newJob().template, items: [structuredClone(folded)] }, units };
  };

  it('고른 활동 그대로 다시 열면 넣은 접은 문항을 그대로 보이고, 활동마다 문항으로 바꾸지 않음', async () => {
    const job = await foldedJob();
    const bank = await loadActivityBank('과학', '2022');
    const picks = picksOf(unitsOf('과학', '2022'), job.units!);
    const entries = entriesOf('과학', job.units!, picks, bank);
    expect(entries).toHaveLength(1);
    expect(entries[0]!.item.id).toBe(FOLDED_ID);
    expect(entries[0]!.item.choice!.question).toBe(MEMORABLE_PICK);
    expect(entries[0]!.needsAi).toBe(false);
  });

  it('문항 고치기에서 고른 활동을 맞출 때 접은 문항 보기에 남은 활동은 그대로 고른 것', async () => {
    const job = await foldedJob();
    const before = job.units!.picked.flatMap((p) => p.acts ?? []).map((a) => a.id);
    matchPicks(job);
    expect(job.units!.picked.flatMap((p) => p.acts ?? []).map((a) => a.id)).toEqual(before);
    // 보기에서 활동 하나를 지우면 그 활동만 빠짐
    job.template.items[0]!.choice!.options.splice(0, 1);
    matchPicks(job);
    expect(job.units!.picked.flatMap((p) => p.acts ?? []).map((a) => a.id)).toEqual(before.slice(1));
  });

  it('활동을 바꾸면 그때부터는 단원마다 서술형 문항으로 새로 만듦', async () => {
    const job = await foldedJob();
    const bank = (await loadActivityBank('과학', '2022'))!;
    const [, , u3] = scienceUnits();
    const plan = { ...job.units!, picked: [...job.units!.picked, { id: u3!.id, acts: [{ id: activitiesOf(bank, u3!.id)[0]!.id, name: activitiesOf(bank, u3!.id)[0]!.activity }] }] };
    const entries = entriesOf('과학', plan, picksOf(unitsOf('과학', '2022'), plan), bank);
    expect(entries).toHaveLength(3);
    expect(entries.some((e) => e.item.id === FOLDED_ID)).toBe(false);
    expect(entries.every((e) => !e.item.choice)).toBe(true);
  });
});
