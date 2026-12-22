/** 생활 역량 6묶음. 초안에는 이 이름만 글자 그대로 씀 */
export const COMPETENCIES = [
  '배려·공감', '성실·책임', '협력·리더십', '자기주도', '끈기·성장', '진로·탐구',
] as const;

export type Competency = (typeof COMPETENCIES)[number];

export const isCompetency = (name: string): name is Competency => (COMPETENCIES as readonly string[]).includes(name);
