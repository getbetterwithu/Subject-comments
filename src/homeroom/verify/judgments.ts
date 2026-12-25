import { flat, words } from '../rules/text';
import type { CompetencyGuide, Strength } from './plan';

// 한 반 안에서 같은 판단 문구가 겹치지 않게 함.
// AI는 학생을 한 명씩 보므로 다른 글에 쓴 문구를 모름. 프로그램이 장부에 적어 두고, 아직 쓰지 않은 문구를 나누어 줌.
// 다른 학생의 판단에는 그 학생이 한 일이 섞일 수 있으므로 AI에는 보내지 않음. 보내는 것은 판정표의 문구뿐임.

/** 어느 판단에나 붙는 말. 「배려하는 모습을 보임」과 「친구를 배려하는 마음이 있어」는 같은 판단임 */
const FRAME = /^(?:학생|태도|모습|마음|자세|있는|있어|있음|지닌|갖춘|보이|보임|보여|하는|정신|능력|습관|의식이|친구|상대|주변|자신|스스|일을|일에|않고|않는|이어|가는)/;

const keyOf = (judgment: string): Set<string> =>
  new Set(words(flat(judgment)).filter((w) => w.length >= 2 && !FRAME.test(w)).map((w) => w.slice(0, 2)));

/** 읽는 사람에게 같은 문구로 보이는지: 뼈대말을 뺀 낱말이 열에 여섯 넘게 겹침 */
export function sameJudgment(a: string, b: string): boolean {
  const [x, y] = [keyOf(a), keyOf(b)];
  if (!x.size || !y.size) return flat(a) === flat(b);
  const both = [...x].filter((w) => y.has(w)).length;
  return both / (x.size + y.size - both) >= 0.6;
}

/** 반 하나의 판단 문구 장부. 여러 학생을 한꺼번에 써도 하나를 같이 씀 */
export class JudgmentBook {
  private readonly byStudent = new Map<string, string[]>();
  private readonly turn = new Map<string, number>();

  constructor(written: readonly { id: string; judgments: readonly string[] }[] = []) {
    for (const w of written) this.set(w.id, w.judgments);
  }

  /** 이 학생이 쓰는 판단. 앞서 적은 것은 지움. 판단을 뺀 문장(빈 글)은 적지 않음 */
  set(id: string, judgments: readonly string[]): void {
    judgments = judgments.filter((j) => flat(j));
    if (judgments.length) this.byStudent.set(id, [...judgments]);
    else this.byStudent.delete(id);
  }

  entries(): { id: string; judgments: string[] }[] {
    return [...this.byStudent].map(([id, judgments]) => ({ id, judgments: [...judgments] }));
  }

  private taken(id: string, judgment: string): boolean {
    return [...this.byStudent].some(([other, js]) => other !== id && js.some((j) => sameJudgment(j, judgment)));
  }

  /** 겹치지 않는 판단은 이 학생 것으로 맡아 두고, 다른 글과 겹치는 문장의 차례를 돌려줌 */
  claim(id: string, judgments: readonly string[]): number[] {
    const clash = judgments.flatMap((j, i) => (flat(j) && this.taken(id, j) ? [i] : []));
    this.set(id, judgments.filter((_, i) => !clash.includes(i)));
    return clash;
  }

  /** 아직 쓰지 않은 문구를 셋까지. 부를 때마다 앞에 오는 문구를 바꿈. 한 번 쓰기 차례에는 한 번만 부름(pipeline의 offered) */
  offer(id: string, guide: CompetencyGuide, strength: Strength): string[] {
    const all = strength === 'repeated' ? guide.wording_repeated : guide.wording_once;
    const free = all.filter((w) => !this.taken(id, w));
    const pool = free.length ? free : all;
    const key = `${guide.name} ${strength}`;
    const at = this.turn.get(key) ?? 0;
    this.turn.set(key, at + 1);
    return Array.from({ length: Math.min(3, pool.length) }, (_, i) => pool[(at + i) % pool.length]!);
  }
}
