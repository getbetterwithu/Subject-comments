/** 접수39: 단원마다 한 묶음(묶음 제목, 가장 기억에 남는 활동 고르기와 기타, 그 활동에 대한 쓰기). 예전 설문은 그대로 읽음. 활동 목록은 실제 2022 과학 목록 */
import { describe, expect, it } from 'vitest';
import { unitsOf } from '../../src/curriculum';
import { loadActivityBank } from '../../src/curriculum/activities';
import { NONE_OPTION, unitExample, unitItem, unitPickQuestion, unitReasonQuestion, unitWriteQuestion } from '../../src/ai/tasks/unitQuestions';
import { templateOf } from '../../src/forms/templates';
import {
  activitiesOf, entriesOf, FOLDED_ID, fixUnits, matchPicks, MEMORABLE_PICK, MEMORABLE_WRITE, picksOf, planKey, putUnits,
} from '../../src/app/screens/units.logic';
import type { FormJob, FormUnits, UnitPick } from '../../src/types';
import { matchSurveyTemplate } from '../../src/app/screens/upload.logic';

const NAMES = ['생물의 구성과 다양성', '열', '물질의 상태 변화'];
const scienceUnits = () => unitsOf('과학', '2022')!.units.filter((u) => NAMES.includes(u.name));
const newJob = (): FormJob => ({ id: 'f1', template: structuredClone(templateOf('과학')!), createdAt: '2026-12-22T00:00:00Z' });

describe('단원마다 한 묶음(묶음 제목, 가장 기억에 남는 활동 고르기, 그 활동에 대한 쓰기)', () => {
  const setup = async () => {
    const bank = (await loadActivityBank('과학', '2022'))!;
    const units = scienceUnits();
    // 단원마다 앞의 두 활동
    const picked: UnitPick[] = units.map((u) => ({ id: u.id, acts: activitiesOf(bank, u.id).slice(0, 2).map((a) => ({ id: a.id, name: a.activity })) }));
    return { bank, units, picked };
  };
  const build = (bank: Awaited<ReturnType<typeof loadActivityBank>>, plan: FormUnits, job = newJob()) => {
    const picks = picksOf(unitsOf('과학', '2022'), plan);
    const entries = entriesOf('과학', plan, picks, bank);
    putUnits(job, plan, picks, entries);
    return job;
  };

  it('과학 세 단원에서 활동 여섯 개를 고르면 보기가 자동으로 채워진 단원 묶음 셋이 들어감', async () => {
    const { bank, units, picked } = await setup();
    expect(units.map((u) => u.name)).toEqual(NAMES);
    const items = build(bank, { picked, revision: '2022' }).template.items;
    expect(items).toHaveLength(3);
    expect(JSON.stringify(items)).not.toContain(NONE_OPTION);
    for (const [i, it] of items.entries()) {
      expect(it.id).toBe(`${units[i]!.id}-q`);
      expect(it.group).toBe(units[i]!.name);
      // 작업군48(코덱스): 보기가 2개 이하면 한 개 고르기, 단원 문항에는 단원과 맞지 않을 수 있는 답의 예를 붙이지 않음
      const n = picked[i]!.acts!.length;
      expect(it.choice).toEqual({ question: unitPickQuestion(units[i]!.name, n), multiple: n > 2, maxSelect: n > 2 ? 2 : 1, options: picked[i]!.acts!.map((a) => a.name), other: true });
      expect(it.write.question).toBe(unitReasonQuestion(units[i]!.name, n));
      expect(it.example).toBeUndefined();
    }
    expect(items[0]!.choice!.question).toBe(`‘생물의 구성과 다양성’ 단원에서 가장 기억에 남는 활동을 ${picked[0]!.acts!.length > 2 ? '2개까지' : '한 개'} 골라 주세요.`);
    expect(items[0]!.choice!.options[0]).toBe('양파 표피와 입안 상피세포를 현미경으로 관찰하기');
  });

  it('활동을 빼거나 직접 적어 더하면 보기도 따라 바뀌고, 선생님이 고친 질문 글은 그대로 남음', async () => {
    const { bank, units, picked } = await setup();
    const job = build(bank, { picked, revision: '2022' });
    job.template.items[0]!.choice!.question = '고친 고르기 질문';
    job.units!.used!.items = structuredClone(job.template.items);
    const own = { id: `${units[0]!.id}-m1`, name: '현미경 그림 설명 카드 만들기', own: true as const };
    const next: UnitPick[] = [{ id: units[0]!.id, acts: [picked[0]!.acts![1]!, own] }, ...picked.slice(1)];
    const items = build(bank, { ...job.units!, picked: next }, job).template.items;
    expect(items[0]!.choice!.question).toBe('고친 고르기 질문');
    expect(items[0]!.choice!.options).toEqual([picked[0]!.acts![1]!.name, own.name]);
    expect(items[0]!.activities).toEqual(items[0]!.choice!.options);
  });

  it('문항 고치기에서 보기 하나를 지우면 그 활동만 고른 것에서 빠짐', async () => {
    const { bank, picked } = await setup();
    const job = build(bank, { picked, revision: '2022' });
    const before = job.units!.picked.flatMap((p) => p.acts ?? []).map((a) => a.id);
    matchPicks(job);
    expect(job.units!.picked.flatMap((p) => p.acts ?? []).map((a) => a.id)).toEqual(before);
    job.template.items[1]!.choice!.options.splice(0, 1);
    matchPicks(job);
    expect(job.units!.picked.flatMap((p) => p.acts ?? []).map((a) => a.id)).toEqual(before.filter((_, i) => i !== 2));
  });

  it('접수35의 서술형 하나로 넣어 둔 단원은 다시 넣을 때 3칸 묶음으로 바뀜', async () => {
    const { bank, units, picked } = await setup();
    const old = unitItem(units[0]!, '과학', '역량', []);
    old.activities = picked[0]!.acts!.map((a) => a.name);
    old.write = { question: unitWriteQuestion(units[0]!.name) };
    const job = newJob();
    const plan: FormUnits = { picked: [picked[0]!], revision: '2022', used: { key: 'old', source: [old as never], items: [old], made: {}, picked: [picked[0]!] } };
    const items = build(bank, plan, job).template.items;
    expect(items[0]!.choice?.other).toBe(true);
    expect(items[0]!.write.question).toBe(unitReasonQuestion(units[0]!.name, picked[0]!.acts!.length));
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

  it('활동을 바꾸면 그때부터는 단원마다 3칸 묶음으로 새로 만듦', async () => {
    const job = await foldedJob();
    const bank = (await loadActivityBank('과학', '2022'))!;
    const [, , u3] = scienceUnits();
    const plan = { ...job.units!, picked: [...job.units!.picked, { id: u3!.id, acts: [{ id: activitiesOf(bank, u3!.id)[0]!.id, name: activitiesOf(bank, u3!.id)[0]!.activity }] }] };
    const entries = entriesOf('과학', plan, picksOf(unitsOf('과학', '2022'), plan), bank);
    expect(entries).toHaveLength(3);
    expect(entries.some((e) => e.item.id === FOLDED_ID)).toBe(false);
    expect(entries.every((e) => e.item.choice?.other && e.item.group)).toBe(true);
  });
});

describe('3칸 설문 응답 맞추기와 옛 응답 읽기', () => {
  it('3칸 묶음 설문의 응답을 올리면 그 설문으로 알아보고, 고르기·쓰기 칸을 갈라 읽고, 보기 활동을 넘김', async () => {
    const bank = (await loadActivityBank('과학', '2022'))!;
    const units = scienceUnits();
    const picked: UnitPick[] = units.map((u) => ({ id: u.id, acts: activitiesOf(bank, u.id).slice(0, 2).map((a) => ({ id: a.id, name: a.activity })) }));
    const plan = { picked, revision: '2022' as const };
    const picks = picksOf(unitsOf('과학', '2022'), plan);
    const job = newJob();
    putUnits(job, plan, picks, entriesOf('과학', plan, picks, bank));
    const titles = job.template.items.flatMap((it) => [it.choice!.question, it.write.question]);
    const qs = titles.map((title, i) => ({ no: i + 1, title, col: i + 1 }));
    const m = matchSurveyTemplate(qs as never, [job], job.id)!;
    expect(m.subject).toBe('과학');
    expect([...m.choiceMap.entries()]).toEqual(titles.map((_, i) => [i + 1, i % 2 === 0]));
    expect(m.activities).toEqual(picked.flatMap((p) => p.acts!.map((a) => a.name)));
    // 설문을 저장하지 않은 컴퓨터: 단원 질문은 기본 문항과 겹치지 않으므로 다른 과목으로 잘못 잡지 않음
    expect(matchSurveyTemplate(qs as never, [], null)).toBeNull();
  });

  it('예전 활동마다 묶은 설문(ec1f340)과 접은 설문의 응답도 그대로 알아봄', () => {
    const t = structuredClone(templateOf('과학')!);
    t.items = [
      { id: 'u1-q', competency: '탐구', write: { question: unitWriteQuestion('열') }, activity: '보온병 속 물의 온도 재기' },
      { id: 'u2-q', competency: '탐구', write: { question: unitWriteQuestion('물질의 상태 변화') }, activity: '컵 바깥 물방울 살피기' },
    ] as never;
    const old = { id: 'o', template: t, createdAt: '' };
    const qs = t.items.map((it, i) => ({ no: i + 1, title: it.write.question, col: i + 1 }));
    expect(matchSurveyTemplate(qs as never, [old], 'o')!.activities).toEqual(['보온병 속 물의 온도 재기', '컵 바깥 물방울 살피기']);
    const ft = structuredClone(templateOf('과학')!);
    ft.items = [{ id: FOLDED_ID, competency: '탐구', choice: { question: MEMORABLE_PICK, multiple: false, options: ['가 활동', '나 활동', NONE_OPTION] }, write: { question: MEMORABLE_WRITE } }] as never;
    const fq = [MEMORABLE_PICK, MEMORABLE_WRITE].map((title, i) => ({ no: i + 1, title, col: i + 1 }));
    const fm = matchSurveyTemplate(fq as never, [{ id: 'f', template: ft, createdAt: '' }], 'f')!;
    expect(fm.activities).toEqual(['가 활동', '나 활동']);
    expect([...fm.choiceMap.entries()]).toEqual([[1, true], [2, false]]);
  });
});

describe('질문 틀의 단원 이름 따옴표(전수조사 판단 2)', () => {
  it('새 문항은 단원 이름을 작은따옴표로 감싸고, 묶음 제목은 원문 이름 그대로', () => {
    expect(unitPickQuestion('이해')).toBe('‘이해’ 단원에서 가장 기억에 남는 활동을 2개까지 골라 주세요.');
    expect(unitReasonQuestion('문장').startsWith('‘문장’ 단원에서 고른 활동(1~2개)을 선택한 이유')).toBe(true);
    expect(unitPickQuestion('이해', 2)).toBe('‘이해’ 단원에서 가장 기억에 남는 활동을 한 개 골라 주세요.');
  });

  it('따옴표 없이 만든 a4acbbb 3칸 설문의 응답도 그 설문으로 알아보고 고른 활동을 읽음', async () => {
    const bank = (await loadActivityBank('과학', '2022'))!;
    const units = scienceUnits();
    const picked: UnitPick[] = units.map((u) => ({ id: u.id, acts: activitiesOf(bank, u.id).slice(0, 2).map((a) => ({ id: a.id, name: a.activity })) }));
    const plan = { picked, revision: '2022' as const };
    const picks = picksOf(unitsOf('과학', '2022'), plan);
    const job = newJob();
    putUnits(job, plan, picks, entriesOf('과학', plan, picks, bank));
    // a4acbbb 때 저장된 설문: 질문 글에 따옴표가 없음
    for (const it of job.template.items) {
      it.choice!.question = it.choice!.question.replace(/[‘’]/g, '');
      it.write.question = it.write.question.replace(/[‘’]/g, '');
    }
    const titles = job.template.items.flatMap((it) => [it.choice!.question, it.write.question]);
    expect(titles[0]).toBe('생물의 구성과 다양성 단원에서 가장 기억에 남는 활동을 한 개 골라 주세요.');
    const qs = titles.map((title, i) => ({ no: i + 1, title, col: i + 1 }));
    const m = matchSurveyTemplate(qs as never, [job], job.id)!;
    expect(m.subject).toBe('과학');
    expect([...m.choiceMap.entries()]).toEqual(titles.map((_, i) => [i + 1, i % 2 === 0]));
    const { chosenActivities } = await import('../../src/rules/activityUse');
    const answered = titles.map((title, i) => ({ no: i + 1, title, answer: i % 2 === 0 ? picked[i / 2]!.acts![0]!.name : '쓴 답' }));
    expect(chosenActivities(answered)).toEqual(picked.map((p) => p.acts![0]!.name));
    // 새(따옴표) 제목도 같은 길로 읽음
    const quoted = answered.map((a, i) => ({ ...a, title: i % 2 === 0 ? unitPickQuestion(units[i / 2]!.name) : unitReasonQuestion(units[(i - 1) / 2]!.name) }));
    expect(chosenActivities(quoted)).toEqual(picked.map((p) => p.acts![0]!.name));
  });
});
