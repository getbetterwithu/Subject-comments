import { describe, expect, it } from 'vitest';
import { copiedChoices, countGo, flowProblems, paddingProblem, sharedRun, ungroundedTelling, wordProblems } from '../../src/rules/naturalFlow';
import { QUALITY_RULES } from '../../src/rules/qualityRules';
import { TONE_PAIR_BANK } from '../../src/ai/tasks';

const why = (text: string): string => flowProblems([text]).join('\n');

describe('기계처럼 읽히는 자리', () => {
  it('같은 틀로 두 번 맺음', () => {
    expect(why('흙마다 빠져나온 물의 양을 비교하고 배수의 원리를 설명함. 종이마다 젖는 데 걸린 시간을 재어 흡수의 원리를 설명함.')).toMatch(/문장 2: 문장 1처럼 「원리를 설명함」/);
  });
  it('바로 앞 문장의 구절을 되풀이함. 이름만 다시 나온 것은 괜찮음', () => {
    expect(why('종이마다 물이 스며드는 시간을 재어 표에 적음. 종이마다 물이 스며드는 시간이 다른 이유를 친구와 의논함.')).toContain('「종이마다 물이 스며드는 시간을」');
    expect(why('산성 용액과 염기성 용액을 섞으며 온도를 여러 차례 잼. 산성 용액과 염기성 용액의 부피를 바꾸어 다시 실험함.')).toBe('');
    expect(sharedRun('가 나 다', '라 마 바')).toEqual([]);
  });
  it('「~고 ~고 ~고」와 두 문장에 걸친 「~고 ~고 ~함」', () => {
    expect(why('물을 떨어뜨리고 시간을 재고 표를 그리고 결과를 정리함.')).toContain('3번 이음');
    expect(why('물을 떨어뜨리고 시간을 재고 표를 그림. 흙을 담고 물을 붓고 나온 양을 비교함.')).toContain('짜임이 문장 1에 이어');
    expect(why('물을 떨어뜨리고 시간을 재어 표를 그림. 흙을 담아 물을 붓고 나온 양을 비교함.')).toBe('');
    expect(countGo('빈틈이 많다고 보고하려고 최고 기록을 찾고 있음')).toBe(0);
  });
  it('토막 문장이 이어질 때만', () => {
    expect(why('흙을 깔때기에 담음. 물을 부음. 나온 물의 양을 비교함.')).toContain('토막 문장');
    expect(why('텃밭 흙과 운동장 흙을 같은 양씩 깔때기에 담아 물을 부음. 나온 물의 양을 비교함. 운동장 흙에서 물이 두 배 많이 나왔음을 근거로 물 빠짐이 더 좋다고 판단함.')).toBe('');
  });
  it('「와·과」 겹침. 「효과·결과」와 「함께」는 괜찮음', () => {
    expect(why('화장지와 신문지와 코팅지에 물을 떨어뜨림.')).toContain('「화장지와 신문지와 코팅지」');
    for (const ok of ['화장지, 신문지, 코팅지에 물을 떨어뜨림.', '실험 결과와 단열 효과와 비용을 비교함.', '모둠원과 선생님과 함께 자료를 살펴봄.', '사과와 배와의 차이를 살핌.']) expect(why(ok), ok).toBe('');
  });
  it('앞에 둔 말과 서술어가 먼 문장', () => {
    expect(why('종이 표면에 빈틈이 많을수록 물이 빨리 스며든다는 것을 화장지, 신문지, 코팅지 위에 같은 높이에서 물을 한 방울씩 떨어뜨려 시간을 재는 실험을 통해 이해함.')).toContain('너무 멀어');
    expect(why('종이 표면에 빈틈이 많을수록 물이 빨리 스며든다는 점을 실험으로 확인함.')).toBe('');
    expect(why('빈틈이 많을수록 물이 빨리 스며든다는 점을 알아내고 종이마다 걸린 시간을 표로 정리하여 모둠 친구들 앞에서 하나씩 짚어 가며 발표함.')).toBe('');
  });
  it('멀쩡한 글을 잡지 않음: 문장 규칙의 좋은 예와 미리 써 둔 문제 전부', () => {
    const good = QUALITY_RULES.flatMap((r) => r.goodExamples);
    expect(good.length).toBeGreaterThan(80);
    for (const g of [...good, ...Object.values(TONE_PAIR_BANK).flat(2)]) expect(why(g as string), g as string).toBe('');
  });
});

describe('자료에 없는 말하기 서술어', () => {
  const learned = ['활동: 종이에 물을 떨어뜨리고 시간을 잼', '배운 점: 빈틈이 많을수록 빨리 스며든다는 것'];
  it('배운 점을 설명함·제시함·풀이함으로 바꾸면 잡음', () => {
    for (const v of ['설명함', '제시함', '풀이함', '발표함']) expect(ungroundedTelling([`빈틈이 많을수록 물이 빨리 스며드는 원리를 ${v}.`], learned)).toHaveLength(1);
    expect(ungroundedTelling(['빈틈이 많을수록 물이 빨리 스며든다는 점을 알아냄.'], learned)).toEqual([]);
  });
  it('자료나 확인한 활동에 근거가 있으면 잡지 않음', () => {
    for (const f of ['친구에게 원리를 알려 줬다', '발표하기', '실험 보고서 쓰기', '모둠 토론에서 내 의견을 냈다']) expect(ungroundedTelling(['원리를 설명함.'], [...learned, f])).toEqual([]);
  });
});

describe('자료보다 부풀린 글', () => {
  it('자료가 목표보다 적은데 자료보다 훨씬 길면 잡음. 자료가 넉넉하거나 비슷한 길이면 괜찮음', () => {
    expect(paddingProblem(700, 420, 1500)).not.toBe('');
    expect(paddingProblem(430, 420, 1500)).toBeFalsy();
    expect(paddingProblem(2200, 1600, 1500)).toBeFalsy();
  });
  it('보기 문구를 네 어절 넘게 옮기면 잡음', () => {
    const chosen = ['측정 결과를 표에 옮겨 적었다', '계획을 세웠다'];
    expect(copiedChoices(['측정 결과를 표에 옮겨 줄넘기 계획을 세움.'], chosen).join()).toContain('「측정 결과를 표에 옮겨」');
    expect(copiedChoices(['표에 적은 기록을 보고 줄넘기 계획을 세움.'], chosen)).toEqual([]);
    expect(copiedChoices(['측정 결과를 표에 옮겨 줄넘기 계획을 세움.'], [])).toEqual([]);
  });
});

describe('문장 하나 안에서 말이 걸리는 자리', () => {
  const at = (t: string): string => wordProblems(t).join();
  it('맺은 말이 앞에 이미 나옴', () => {
    expect(at('장갑을 안전하게 사용하기 위해 안내문을 읽은 뒤 사용함.')).toContain('「사용함」으로');
    expect(at('새 낱말을 익히며 그림과 이어 쉽게 익힘.')).toContain('「익힘」으로');
    expect(at('발표 자료를 만들어 물의 순환을 발표함.')).toBe('');
    expect(at('악보를 보며 박자를 세고 손뼉으로 박을 맞춤.')).toBe('');
  });
  it('설문에 답한 말투와 남이 한 일로 끝나는 문장', () => {
    expect(at('그림과 닮아 쉽게 외웠다고 밝힘.')).toContain('설문에 답한 말투');
    expect(at('종이가 물을 빨아들인다고 밝힘.')).toBe('');
    expect(at('공을 건네주었고 친구가 골을 넣음.')).toContain('남이 한 일');
    expect(at('공을 건네주어 친구의 득점을 도움.')).toBe('');
  });
});
