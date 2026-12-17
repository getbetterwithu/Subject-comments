// @vitest-environment node
// 검토 2차 반영(그록 발견 2·3·4·5와 두 표현 길이 기준). 합성 문장만 씀.
import { describe, expect, it } from 'vitest';
import { checkQuality } from '../../src/rules/qualityRules';
import { pairLengthTooDifferent, PAIR_LENGTH_MAX_DIFF_CHARS, PAIR_LENGTH_MAX_RATIO } from '../../src/ai/tasks/sentencePair';

const blocks = (t: string, id: string) => checkQuality(t).filter((i) => i.id === id && i.level === 'block');

describe('2. 두 어절 단원 명사 반복은 경고, 어려움 직후 같은 대상 반복만 막음', () => {
  it.each([
    '복사 평형 도표를 분석해 에너지 흐름을 설명함. 복사 평형의 변화를 온실 기체와 연결해 추론함.',
    '전자기 유도 실험에서 코일 감은 수를 바꿔 전류를 측정함. 전자기 유도의 조건을 표로 정리함.',
    '산화 환원 반응에서 전자 이동을 화학식으로 나타냄. 산화 환원 반응의 예를 생활에서 찾아 설명함.',
  ])('좋은 예: 막히지 않음 — %s', (t) => {
    expect(checkQuality(t).filter((i) => i.level === 'block')).toEqual([]);
  });
  it('2어절 반복은 경고로 남음', () => {
    expect(checkQuality('복사 평형 도표를 분석함. 복사 평형 도표의 변화를 설명함.').some((i) => i.id === 'adjacent-2word-repeat' && i.level === 'warn')).toBe(true);
  });
  it('나쁜 예: 어려움 직후 같은 대상 반복은 막음', () => {
    expect(blocks('처음에는 복사 평형 개념을 어렵게 느낌. 교과서 도표를 보며 복사 평형 개념을 정리함.', 'difficulty-echo')).toHaveLength(1);
  });
});

describe('3. 「현재」가 상태를 가리키면 상대 시간어로 막지 않음', () => {
  it.each([
    '현재의 복사 평형 상태를 모형으로 설명함.',
    '현재 지구의 에너지 평형을 자료로 해석함.',
    '현재는 대기 순환 구조가 안정되어 있음을 설명함.',
  ])('좋은 예: %s', (t) => {
    expect(blocks(t, 'relative-time')).toEqual([]);
  });
  it('나쁜 예: 시점으로 쓴 「현재」는 막음', () => {
    expect(blocks('현재 겪고 있는 기후 변화를 조사함.', 'relative-time')).toHaveLength(1);
  });
});

describe('4. 체크된 활동 목록 밖 활동 이름은 경고', () => {
  it('목록에 보고서만 있는데 발표를 쓰면 경고(막지 않음)', () => {
    const issues = checkQuality('조사한 사례를 정리해 모둠 발표를 진행함.', { activities: ['보고서'] });
    expect(issues.some((i) => i.id === 'activity-outside-list' && i.level === 'warn')).toBe(true);
    expect(issues.filter((i) => i.level === 'block')).toEqual([]);
  });
  it('목록 안 활동 이름, 또는 목록이 없으면 경고 없음', () => {
    expect(checkQuality('조사한 사례를 보고서로 작성함.', { activities: ['보고서'] }).some((i) => i.id === 'activity-outside-list')).toBe(false);
    expect(checkQuality('조사한 사례를 정리해 발표함.').some((i) => i.id === 'activity-outside-list')).toBe(false);
  });
});

describe('두 표현 길이 기준: 비 1.15 초과 그리고 차이 6자 초과일 때만 막음', () => {
  it('기준값은 이름 붙은 상수', () => {
    expect(PAIR_LENGTH_MAX_RATIO).toBe(1.15);
    expect(PAIR_LENGTH_MAX_DIFF_CHARS).toBe(6);
  });
  it('20자 대 24자는 통과(비 1.2이지만 차이 4자)', () => expect(pairLengthTooDifferent(20, 24)).toBe(false));
  it('40자 대 56자는 막힘(비 1.4, 차이 16자)', () => expect(pairLengthTooDifferent(40, 56)).toBe(true));
  it('60자 대 68자는 통과(차이 8자지만 비 1.13)', () => expect(pairLengthTooDifferent(60, 68)).toBe(false));
  it('순서가 바뀌어도 같음', () => expect(pairLengthTooDifferent(56, 40)).toBe(true));
});
