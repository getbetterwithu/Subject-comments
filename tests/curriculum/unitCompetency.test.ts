// 접수44: 단원마다 짝지은 과목 기본 문항의 역량(unitCompetency.json)과 그것을 쓰는 단원 문항·AI 단서
import { describe, expect, it } from 'vitest';
import { unitsOf } from '../../src/curriculum';
import { UNIT_COMPETENCY, unitCompetencies, basisQuote } from '../../src/curriculum/unitCompetency';
import { TEMPLATES, templateOf, lookForOf } from '../../src/forms/templates';
import { entriesOf, unitCompetencyOf } from '../../src/app/screens/units.logic';
import { unitHintsFor } from '../../src/app/unitHints.logic';
import { issuesOf } from '../../src/app/screens/questions.logic';
import { creationBlocks } from '../../src/forms/edit';
import { unitItem, unitPickQuestion, unitReasonQuestion } from '../../src/ai/tasks/unitQuestions';
import type { FormJob } from '../../src/types';

const SUBJECTS = TEMPLATES.map((t) => t.subject);
const allUnits = SUBJECTS.flatMap((s) => (['2022', '2015'] as const).flatMap((r) => (unitsOf(s, r)?.units ?? []).map((u) => ({ subject: s, revision: r, unit: u }))));

describe('단원 역량 짝 자료', () => {
  it('2022 124개, 2015 130개 단원이 모두 있고, 자료에 없는 단원 id는 없음', () => {
    expect(allUnits.filter((x) => x.revision === '2022')).toHaveLength(124);
    expect(allUnits.filter((x) => x.revision === '2015')).toHaveLength(130);
    const ids = new Set(allUnits.map((x) => x.unit.id));
    expect(Object.keys(UNIT_COMPETENCY).filter((id) => !ids.has(id))).toEqual([]);
    expect(allUnits.filter((x) => !UNIT_COMPETENCY[x.unit.id]).map((x) => x.unit.id)).toEqual([]);
  });

  it('짝은 단원마다 둘까지이고, 문항 id와 역량 이름이 그 과목 기본 문항에 있으며, 근거 한 줄이 있음', () => {
    for (const { subject, unit } of allUnits) {
      const row = UNIT_COMPETENCY[unit.id]!;
      const items = templateOf(subject)!.items;
      expect([unit.id, row.items.length <= 2, new Set(row.items).size === row.items.length]).toEqual([unit.id, true, true]);
      expect([unit.id, row.names]).toEqual([unit.id, row.items.map((id) => items.find((x) => x.id === id)?.competency)]);
      expect([unit.id, row.reason.trim().length > 10, /\n/.test(row.reason)]).toEqual([unit.id, true, false]);
    }
  });

  it('대부분의 단원에 짝이 있고, 짝 없는 단원은 근거에 그렇게 적혀 있음', () => {
    const none = allUnits.filter((x) => !UNIT_COMPETENCY[x.unit.id]!.items.length);
    expect(none.length).toBeLessThan(allUnits.length / 4);
    for (const x of none) expect([x.unit.id, UNIT_COMPETENCY[x.unit.id]!.reason]).toEqual([x.unit.id, expect.stringContaining('없음')]);
  });

  it('근거 한 줄의 성취기준 부호는 그 단원의 것', () => {
    for (const { unit } of allUnits) {
      const codes = UNIT_COMPETENCY[unit.id]!.reason.match(/9[가-힣]+(?:\([가-힣]+\))?\d{2}-\d{2}/g) ?? [];
      for (const c of codes) expect([unit.id, unit.standards.some((s) => s.code === c)]).toEqual([unit.id, true]);
    }
  });

  it('unitCompetencies는 역량·근거·살펴볼 점을 함께 돌려줌', () => {
    const c = unitCompetencies('과학', '2022-과학-12-1');
    expect(c.map((x) => x.id)).toEqual(['science-2', 'science-4']);
    expect(c[0]).toMatchObject({ competency: '적절한 변인을 포함하여 탐구 설계하기', lookFor: '비교할 때 조건을 같게 맞췄는가' });
    expect(basisQuote(c[0]!.basis)).toBe('적절한 변인을 포함하여 탐구 설계하기');
    expect(unitCompetencies('과학', '2022-과학-05-1')).toEqual([]);
    expect(unitCompetencies('과학', '없는-단원')).toEqual([]);
  });
});

describe('단원 문항의 역량(units.logic 143행 자리)', () => {
  const plan = { picked: [], used: undefined } as never;
  const sci = unitsOf('과학', '2022')!.units;
  const unit = (id: string) => sci.find((u) => u.id === id)!;

  it('짝 있는 단원은 그 역량, 짝 없는 단원은 비워 둠(과목 첫 기본 문항의 역량을 말없이 붙이지 않음)', () => {
    expect(unitCompetencyOf('과학', '2022-과학-12-1')).toBe('적절한 변인을 포함하여 탐구 설계하기');
    expect(unitCompetencyOf('과학', '2022-과학-05-1')).toBe('');
    expect(unitCompetencyOf('없는과목', 'x')).toBe('');
    const entries = entriesOf('과학', plan, [
      { unit: unit('2022-과학-12-1'), acts: [{ id: 'a', name: '광합성 실험 설계하기' }] },
      { unit: unit('2022-과학-05-1'), acts: [{ id: 'b', name: '힘 화살표 그리기' }] },
    ]);
    expect(entries.map((e) => e.item.competency)).toEqual(['적절한 변인을 포함하여 탐구 설계하기', '']);
    // 역량이 비어 있어도 설문 문항 검사와 설문 만들기 검사에서 걸리지 않음
    const tpl = { subject: '과학', title: '과학 돌아보기', intro: '', items: entries.map((e) => e.item) };
    expect(issuesOf(tpl)).toEqual([]);
    expect(creationBlocks(tpl)).toEqual([]);
  });

  it('단원마다 역량이 달라짐(예전에는 모든 단원이 첫 문항 역량 하나)', () => {
    const comps = new Set(sci.map((u) => unitCompetencyOf('과학', u.id)));
    expect(comps.size).toBeGreaterThan(3);
  });

  it('두 교육과정에서 짝 없는 모든 단원의 문항 역량은 빈 글자(과목 첫 역량을 붙이지 않음)', () => {
    const none = allUnits.filter((x) => !UNIT_COMPETENCY[x.unit.id]!.items.length);
    expect(none.length).toBeGreaterThan(0);
    for (const x of none) expect([x.unit.id, unitCompetencyOf(x.subject, x.unit.id)]).toEqual([x.unit.id, '']);
  });
});

describe('초안 AI에 넘길 단원 단서(unitHintsFor)', () => {
  const sci = unitsOf('과학', '2022')!.units;
  const u12 = sci.find((u) => u.id === '2022-과학-12-1')!;
  const u05 = sci.find((u) => u.id === '2022-과학-05-1')!;
  const job = (items: FormJob['template']['items']): FormJob => ({ id: 'f1', createdAt: '', template: { subject: '과학', title: '', intro: '', items } });

  it('단원 문항은 그 단원의 역량과 살펴볼 점, 짝 없는 단원과 모르는 문항은 뺌', () => {
    const a = unitItem(u12, '과학', 'x', ['광합성 실험']);
    const b = unitItem(u05, '과학', 'x', ['힘 그리기']);
    const qs = [
      { no: 1, title: unitPickQuestion(u12.name) }, { no: 2, title: unitReasonQuestion(u12.name) },
      { no: 3, title: unitPickQuestion(u05.name) }, { no: 4, title: '오늘 기분은?' },
    ];
    const hints = unitHintsFor(qs, [job([a, b])], 'f1');
    expect(hints).toEqual([{
      questionNos: [1, 2], unit: u12.name,
      competencies: [
        { name: '적절한 변인을 포함하여 탐구 설계하기', lookFor: '비교할 때 조건을 같게 맞췄는가' },
        { name: '모형을 만들어 현상을 설명하거나 예측하기', lookFor: lookForOf('science-4') },
      ],
    }]);
  });

  it('설문이 없어도 과목 기본 문항 질문이면 그 문항의 역량과 살펴볼 점', () => {
    const it2 = templateOf('과학')!.items.find((x) => x.id === 'science-2')!;
    expect(unitHintsFor([{ no: 5, title: it2.write.question }])).toEqual([
      { questionNos: [5], competencies: [{ name: it2.competency, lookFor: '비교할 때 조건을 같게 맞췄는가' }] },
    ]);
  });
});
