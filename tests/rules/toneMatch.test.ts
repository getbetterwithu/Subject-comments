// 말투 측정(B2·B3): 규칙마다 나쁜 예 1 + 좋은 예 3. 문장은 모두 합성.
import { describe, expect, it } from 'vitest';
import { compareTone, compareToneTargets, countModifiers, endingClass, endingKey, measureTone, namesTrait, renderToneProfile, sentenceLength, splitSentences } from '../../src/rules/toneMatch';

const SAMPLES = [
  '실험 과정을 꼼꼼히 기록함.',
  '결과를 표로 정리하여 설명함.',
  '자료를 비교하며 규칙을 찾아냄.',
  '모둠 토의에서 의견을 조율하는 모습이 보임.',
];

describe('문장 자르기와 끝맺음', () => {
  it('마침표 뒤 공백·줄바꿈에서 자르고 숫자 속 마침표는 자르지 않음', () => {
    expect(splitSentences('값을 3.5로 정함. 이유를 설명함.\n다음 단계로 넘어감.')).toEqual(['값을 3.5로 정함.', '이유를 설명함.', '다음 단계로 넘어감.']);
  });
  it('끝 1~2음절: 함·냄·남은 한 음절, 나머지는 두 음절', () => {
    expect(endingKey('원리를 이해함.')).toBe('함');
    expect(endingKey('규칙을 찾아냄.')).toBe('냄');
    expect(endingKey('의견이 드러남.')).toBe('남');
    expect(endingKey('모습이 보임.')).toBe('보임');
    expect(endingKey('큰 느낌.')).toBe('느낌');
    expect(endingKey('값이 3')).toBe('기타');
  });
  it('길이는 끝 마침표를 뺀 글자 수', () => {
    expect(sentenceLength('가나다라.')).toBe(4);
  });
});

describe('측정: 샘플 3개 미만이면 하지 않음', () => {
  it('나쁜 예: 2개면 null', () => {
    expect(measureTone(SAMPLES.slice(0, 2))).toBeNull();
  });
  it('좋은 예 1: 3개면 측정, 2: 빈 줄은 개수에서 제외, 3: 평균·중앙값·분포', () => {
    expect(measureTone(SAMPLES.slice(0, 3))).not.toBeNull();
    expect(measureTone([...SAMPLES.slice(0, 2), '  ', ''])).toBeNull();
    const p = measureTone(SAMPLES)!;
    expect(p.sampleCount).toBe(4);
    expect(p.endings.find((e) => e.key === '함')?.count).toBe(2);
    expect(p.endings.find((e) => e.key === '보임')?.count).toBe(1);
    expect(p.meanLength).toBeGreaterThan(10);
    expect(renderToneProfile(p)).toContain('끝맺음 분포');
    expect(renderToneProfile(null)).toBe('');
  });
});

describe('주 기준: 샘플에 없는 끝맺음 비율 15% 이하', () => {
  it('나쁜 예: 「~했습니다」로 끝난 문장은 사유가 붙음', () => {
    const c = compareTone(SAMPLES, ['저항을 바꿔 전류를 확인함.', '그래프를 그려 설명했습니다.', '표로 정리함.']);
    expect(c.endingOk).toBe(false);
    expect(c.unseen).toEqual([{ sentence: 2, key: '니다' }]);
    expect(c.fix[0]).toContain('문장 2');
    expect(c.fix[0]).toContain('끝맺음');
  });
  it('좋은 예 1: 모두 샘플에 나온 끝맺음', () => {
    const c = compareTone(SAMPLES, ['저항을 바꿔 전류를 확인함.', '그래프를 그려 설명함.', '모습이 보임.']);
    expect(c.endingOk).toBe(true);
    expect(c.fix).toEqual([]);
  });
  it('좋은 예 2: 「느낌」은 금지어가 아님 — 샘플에 그렇게 끝난 문장이 있으면 통과', () => {
    const withFeel = [...SAMPLES.slice(0, 3), '새로운 방법을 시도해 보고 싶다는 느낌'];
    const c = compareTone(withFeel, ['규칙을 찾아냄.', '자료를 정리함.', '해 보고 싶다는 느낌']);
    expect(c.endingOk).toBe(true);
  });
  it('좋은 예 3: 7문장 중 1문장(14.3%)만 샘플 밖이면 통과, 8문장 중 1문장보다 많으면 아님', () => {
    const six = Array.from({ length: 6 }, () => '결과를 표로 정리함.');
    expect(compareTone(SAMPLES, [...six, '결과를 정리했습니다.']).endingOk).toBe(true);
    expect(compareTone(SAMPLES, [...six.slice(0, 5), '결과를 정리했습니다.', '표를 그렸습니다.']).endingOk).toBe(false);
  });
  it('좋은 예 4: 샘플이 3개 미만이면 측정하지 않고 아무것도 요구하지 않음', () => {
    const c = compareTone(SAMPLES.slice(0, 2), ['어떤 말투든 괜찮습니다.']);
    expect(c.measured).toBe(false);
    expect(c.fix).toEqual([]);
    expect(c.note).toEqual([]);
  });
});

describe('보조 기준: 길이 중앙값 ±25% — 경고만, 길이만으로 합격시키지도 막지도 않음', () => {
  const sameEnding = (n: number) => Array.from({ length: n }, () => '결과를 표로 정리함.');
  it('나쁜 예: 끝맺음은 같아도 길이가 크게 다르면 note만(fix 없음)', () => {
    const long = '여러 차례 반복한 실험에서 저항 값을 바꾸어 가며 얻은 전류 측정 결과를 표와 그래프로 함께 정리함.';
    const c = compareTone(SAMPLES, [long, long, long]);
    expect(c.endingOk).toBe(true);
    expect(c.lengthOk).toBe(false);
    expect(c.fix).toEqual([]);
    expect(c.note[0]).toContain('±25%');
  });
  it('좋은 예 1·2·3: 샘플 중앙값과 가까운 길이는 note가 없음', () => {
    for (const s of ['자료를 표로 정리하여 설명함.', '그래프를 그려 변화를 설명함.', '결과를 비교하며 규칙을 찾아냄.']) {
      const c = compareTone(SAMPLES, [s, s, s]);
      expect(c.lengthOk, s).toBe(true);
      expect(c.note, s).toEqual([]);
    }
    expect(compareTone(SAMPLES, sameEnding(3)).measured).toBe(true);
  });
});

describe('결정한 말투와 비교하기', () => {
  const ACT = '두 용액의 색을 비교하여 달라진 이유를 근거를 들어 친구들에게 차례대로 설명하고 표에 정리함.';
  const SHOWN = '두 용액의 색을 비교하여 달라진 이유를 근거를 들어 친구들에게 차례대로 설명하는 모습이 돋보임.';
  it('끝맺음 갈래와 역량 이름, 꾸미는 말을 셈', () => {
    expect([ACT, SHOWN, '규칙을 찾아 말하는 점이 드러남.'].map(endingClass)).toEqual(['act', 'shown', 'shown']);
    expect(namesTrait('자료를 비교하는 분석력을 발휘함.')).toBe(true);
    for (const s of ['중력과 마찰력을 비교함.', '물의 전기 분해를 설명함.', '능력치를 표로 정리함.']) expect(namesTrait(s), s).toBe(false);
    expect(countModifiers('글을 차근차근 읽고 핵심을 꼼꼼히 찾음.')).toBe(2);
  });
  it('정한 칸만 보고, 정하지 않은 칸은 보지 않음', () => {
    expect(compareToneTargets({}, [ACT, SHOWN])).toEqual({ fix: [], note: [] });
    expect(compareToneTargets({ ending: 'act' }, [ACT, ACT, SHOWN]).fix).toEqual([]);
    expect(compareToneTargets({ ending: 'act' }, [ACT, SHOWN, SHOWN]).fix).toHaveLength(1);
    expect(compareToneTargets({ ending: 'shown' }, [ACT, ACT, ACT, SHOWN]).fix.join()).toMatch(/^문장 3/);
    expect(compareToneTargets({ ending: 'shown' }, [ACT, SHOWN]).fix).toEqual([]);
  });
  it('나누기·잇기', () => {
    const long = `${'가나다라 '.repeat(17)}설명함.`;
    expect(compareToneTargets({ join: 'split' }, [long, ACT]).fix).toHaveLength(1);
    expect(compareToneTargets({ join: 'joined' }, ['표를 그려 설명함.', '색을 비교하여 적음.']).fix).toHaveLength(1);
    expect(compareToneTargets({ join: 'joined' }, [long, long]).fix).toEqual([]);
  });
});
