/**
 * 단원마다 어울리는 과목 기본 문항의 역량(접수44 소유자 결정: 기본 문항 83개는 학생에게 보내지 않고 선생님 화면과 AI에만 씀).
 * 짝은 단원의 성취기준 원문과 기본 문항의 역량·근거를 읽고 정했고, 단원마다 근거 한 줄이 있음(unitCompetency.json).
 * 한 단원에 둘까지. 짝이 없는 단원은 items가 비어 있고, 그때는 예전처럼 과목 첫 기본 문항의 역량을 씀
 */
import data from './unitCompetency.json';
import { lookForOf, templateOf } from '../forms/templates';

export interface UnitCompetencyRow {
  /** 과목 기본 문항 id(예: science-2). 비면 짝 없음 */
  items: string[];
  /** 그 문항의 역량 이름(items와 같은 차례) */
  names: string[];
  /** 그렇게 짝지은 근거 한 줄 */
  reason: string;
}

export const UNIT_COMPETENCY = data as Record<string, UnitCompetencyRow>;

/** 단원에 붙는 역량 하나: 이름, 근거(교육과정 원문), 살펴볼 점 */
export interface UnitComp {
  id: string;
  competency: string;
  basis: string;
  lookFor: string;
}

/** 이 단원의 역량(0~2개). 과목 기본 문항에서 찾지 못한 것은 빼고 돌려줌 */
export function unitCompetencies(subject: string, unitId: string): UnitComp[] {
  const row = UNIT_COMPETENCY[unitId];
  const items = templateOf(subject)?.items ?? [];
  return (row?.items ?? []).flatMap((id) => {
    const it = items.find((x) => x.id === id);
    return it ? [{ id, competency: it.competency, basis: it.basis ?? '', lookFor: lookForOf(id) }] : [];
  });
}

/** 근거 글에서 따옴표 안 교육과정 구절만(없으면 그대로) */
export const basisQuote = (basis: string): string => {
  const m = /‘(.+)’\s*$/.exec(basis);
  return m ? m[1]! : basis;
};

/** 가운뎃점 종류(· ⋅ ㆍ ・)와 공백을 뺀 비교용 글. 같은 말을 되풀이하는지 볼 때 씀 */
const plainText = (s: string): string => s.replace(/[·⋅ㆍ・\s]/g, '');

/** 문항 고치기 화면에 쓰는 단원 역량 한 줄. 근거 구절이 역량 이름과 같은 말을 되풀이하면 겹친 쪽을 뺌(작업군48) */
export function unitCompetencyText(competency: string, basis: string): string {
  const quote = basisQuote(basis);
  const comp = plainText(competency);
  const quoted = plainText(quote);
  if (!quoted || quoted === comp || comp.includes(quoted)) return competency;
  if (quoted.includes(comp)) return quote;
  return `${competency}(‘${quote}’)`;
}
