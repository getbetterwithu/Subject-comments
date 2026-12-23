// 접수44: 단원의 역량과 「살펴볼 점」을 초안 AI에 넘기는 꼴. 글감 고르기(장면 고르기·역량 붙이기)에서
// 학생 응답 속 장면을 알아보는 단서로만 쓰고, 선생님이 정한 역량 순서와 고르는 차례는 바꾸지 않는다.

/** 문항(또는 단원) 하나에서 살펴볼 점 */
export interface UnitHint {
  /** 이 단서가 붙는 문항 번호 */
  questionNos: number[];
  /** 단원 이름(단원 문항일 때만) */
  unit?: string;
  /** 그 단원·문항의 역량과 살펴볼 점(1~2개) */
  competencies: { name: string; lookFor: string }[];
}

/** 단서의 쓰임: 알아보는 데만 쓰고 지어내지 않으며, 역량 이름은 순서 목록의 것만 */
export const UNIT_HINT_RULE =
  '이 목록은 학생 응답에서 장면을 알아보는 단서일 뿐이다. 응답에 이런 장면이 실제로 있을 때만 그 장면을 알아보고 역량을 붙이는 데 쓰고, 없으면 건너뛴다. 이 단서만 보고 장면, 한 일, 결과를 지어내지 않는다. 장면을 고르는 차례와 역량 순서는 위 역량 순서를 그대로 따른다. 역량을 붙일 때는 역량 순서 목록의 이름만 쓰고, 여기 적힌 역량이 목록에 없으면 목록에서 그 장면에 가장 가까운 이름을 고르며 맞는 것이 없으면 붙이지 않는다. 단원 이름과 살펴볼 점의 말을 학생이 한 일처럼 옮기지 않는다.';

const nosText = (nos: readonly number[]): string => (nos.length ? `${nos.join('·')}번 문항` : '이 설문');

/** 프롬프트에 넣을 한 덩이. 단서가 없으면 빈 글자(넣지 않음) */
export function renderUnitHints(hints: readonly UnitHint[] | undefined): string {
  const rows = (hints ?? []).filter((h) => h.competencies.some((c) => c.name.trim() || c.lookFor.trim()));
  if (!rows.length) return '';
  const lines = rows.map((h) => {
    const head = `${nosText(h.questionNos)}${h.unit?.trim() ? `(‘${h.unit.trim()}’ 단원)` : ''}`;
    const comps = h.competencies.map((c) => `「${c.name.trim()}」${c.lookFor.trim() ? ` — 살펴볼 점: ${c.lookFor.trim()}` : ''}`).join(' / ');
    return `- ${head}: ${comps}`;
  });
  return `## 단원에서 살펴볼 점(참고용 단서)\n${lines.join('\n')}\n${UNIT_HINT_RULE}`;
}
