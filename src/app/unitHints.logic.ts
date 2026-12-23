/**
 * 접수44: 올린 설문의 문항이 어느 단원(또는 과목 기본 문항)에서 왔는지 찾아, 그 역량과 살펴볼 점을 초안 AI에 넘길 꼴로 만듦.
 * 문항 제목을 설문틀의 질문과 맞춰 봄(고르던 설문 → 다른 설문 → 과목 기본 문항 차례). 찾지 못한 문항은 빼고, 지어 붙이지 않음
 */
import type { FormJob } from '../types';
import type { SurveyItem } from '../forms/types';
import { PAST_TEMPLATES, TEMPLATES, lookForOf } from '../forms/templates';
import { unitName } from '../curriculum';
import { unitCompetencies } from '../curriculum/unitCompetency';
import type { UnitHint } from '../ai/tasks/unitHints';
import { normQTitle } from './screens/upload.logic';

/** 단원 id에서 과목 이름(예: 2022-과학-01-1 → 과학, 2022-사회-지리-01-1 → 사회) */
const subjectOfUnit = (unitId: string): string => unitId.split('-')[1] ?? '';

/** 과목 기본 문항 id로 지금 틀의 역량을 찾음(예전 틀로 받은 응답도 id는 같음) */
const basicById = (id: string): SurveyItem | undefined => TEMPLATES.flatMap((t) => t.items).find((x) => x.id === id);

export function unitHintsFor(questions: readonly { no: number; title: string }[], forms: readonly FormJob[] = [], formId?: string | null): UnitHint[] {
  const active = formId ? forms.find((f) => f.id === formId) : undefined;
  const pool: SurveyItem[] = [
    ...(active?.template.items ?? []),
    ...forms.filter((f) => f !== active).flatMap((f) => f.template.items),
    ...TEMPLATES.flatMap((t) => t.items),
    // 예전 서술형 틀(문항 id는 지금과 같음). 고르기 질문이 있던 더 예전 틀은 id가 달라 쓰지 않음
    ...PAST_TEMPLATES.slice(-TEMPLATES.length).flatMap((t) => t.items),
  ];
  const groups = new Map<string, UnitHint>();
  for (const q of questions) {
    const key = normQTitle(q.title);
    if (!key) continue;
    const item = pool.find((it) => normQTitle(it.write.question) === key || (!!it.choice?.question && normQTitle(it.choice.question) === key));
    if (!item) continue;
    let gk: string;
    let make: () => UnitHint | null;
    if (item.unitId) {
      gk = `unit:${item.unitId}`;
      make = () => {
        const comps = unitCompetencies(subjectOfUnit(item.unitId!), item.unitId!);
        return comps.length ? { questionNos: [], unit: unitName(item.unitId), competencies: comps.map((c) => ({ name: c.competency, lookFor: c.lookFor })) } : null;
      };
    } else {
      const basic = basicById(item.id);
      const look = lookForOf(item.id);
      if (!basic || !look) continue;
      gk = `item:${item.id}`;
      make = () => ({ questionNos: [], competencies: [{ name: basic.competency, lookFor: look }] });
    }
    if (!groups.has(gk)) {
      const h = make();
      if (!h) continue;
      groups.set(gk, h);
    }
    groups.get(gk)!.questionNos.push(q.no);
  }
  return [...groups.values()];
}
