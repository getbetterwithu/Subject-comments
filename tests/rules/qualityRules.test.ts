import { describe, it, expect } from 'vitest';
import { checkText } from '../../src/rules/check';
import {
  QUALITY_RULES,
  checkQuality,
  findSpacingInconsistencies,
  findConceptConflicts,
} from '../../src/rules/qualityRules';

describe('문장 품질 규칙표(QUALITY_RULES) 나쁜 예 1 + 좋은 예 3 검증', () => {
  it('모든 규칙이 필수 메타데이터와 좋은 예 3개를 가짐', () => {
    expect(QUALITY_RULES.length).toBeGreaterThanOrEqual(13);
    for (const rule of QUALITY_RULES) {
      expect(rule.id.trim().length).toBeGreaterThan(0);
      expect(rule.category.trim().length).toBeGreaterThan(0);
      expect(rule.basis.trim().length).toBeGreaterThan(0);
      expect(rule.badExample.trim().length).toBeGreaterThan(0);
      expect(rule.goodExamples).toHaveLength(3);
    }
  });

  for (const rule of QUALITY_RULES) {
    it(`[${rule.level}] ${rule.id}: 나쁜 예 1개 적발, 좋은 예 3개 전부 통과`, () => {
      const badIssues = checkQuality(rule.badExample, rule.exampleContext);
      expect(badIssues.some((i) => i.id === rule.id && i.level === rule.level)).toBe(true);

      for (const good of rule.goodExamples) {
        const goodIssues = checkQuality(good, rule.exampleContext);
        expect(goodIssues.filter((i) => i.id === rule.id)).toEqual([]);
        if (rule.level === 'block') {
          expect(goodIssues.filter((i) => i.level === 'block')).toEqual([]);
        }
      }
    });
  }
});

describe('맥락 예외 및 경계(절대 규칙 금지)', () => {
  it('비율 쌍점은 checkText와 checkQuality 모두 잡고, 시각·URL은 허용함', () => {
    expect(checkText('두 용액을 2:1 비율로 혼합해 중화점을 찾음.', { kind: 'subject' }).issues.some((i) => i.kind === 'symbol' && i.text === '2:1')).toBe(true);
    expect(checkText('오전 9:30부터 14:30까지 온도 변화를 기록함.', { kind: 'subject' }).issues).toEqual([]);
    expect(checkQuality('오전 9:30에 측정한 값을 정리함.').filter((i) => i.id === 'ratio-colon')).toEqual([]);
  });

  it('상대 시간어는 일반·수업 맥락(이번 단원·현재의 평형)을 허용함', () => {
    expect(checkQuality('이번 단원과 이번 실험에서 현재의 평형 상태를 모형으로 설명함.').filter((i) => i.id === 'relative-time')).toEqual([]);
    expect(checkQuality('요즘 기온이 높아져 올해 겨울 강수 형태가 바뀐 원인을 분석함.').some((i) => i.id === 'relative-time' && i.level === 'block')).toBe(true);
  });

  it('어려움은 단독 문장만 막고, 한 문장 안 부사절→극복 행동과 「~느낌」 말투는 허용함', () => {
    expect(checkQuality('처음에는 전자기 유도를 어렵게 느낌.').some((i) => i.id === 'difficulty-only-sentence' && i.level === 'block')).toBe(true);
    expect(
      checkQuality('처음에는 전자기 유도를 어렵게 느꼈으나 코일 실험을 반복 관찰해 유도 전류의 방향을 이해함.').filter(
        (i) => i.id === 'difficulty-only-sentence',
      ),
    ).toEqual([]);
    expect(checkQuality('화석 자료를 비교하며 지질시대 생물 변화에 깊은 흥미를 느낌.').filter((i) => i.level === 'block')).toEqual([]);
  });

  it('약한 한정어·사실 의심은 block이 아니라 warn으로만 표시함', () => {
    const hedge = checkQuality('원리를 조금씩 정리하며 어느 정도 구분함.');
    expect(hedge.some((i) => i.id === 'weak-hedge' && i.level === 'warn')).toBe(true);
    expect(hedge.filter((i) => i.id === 'weak-hedge' && i.level === 'block')).toEqual([]);

    const fact = checkQuality('태양 에너지가 온실 기체에 의해 지구에 보존되는 과정을 설명함.');
    expect(fact.some((i) => i.id === 'fact-suspect-cue' && i.level === 'warn')).toBe(true);
  });
});

describe('반 전체 띄어쓰기 불일치 탐지(C3)', () => {
  it('표준 표기 사전에 있는 복합어는 standard 모드와 변경 위치 데이터를 반환함', () => {
    const docs = [
      { id: '1', text: '지구온난화로 인한 해수면 상승을 자료로 분석함.' },
      { id: '2', text: '지구 온난화의 원인을 온실 기체 증가와 연결해 설명함.' },
    ];
    const res = findSpacingInconsistencies(docs);
    const item = res.find((x) => x.compact === '지구온난화');
    expect(item).toBeDefined();
    expect(item?.mode).toBe('standard');
    if (item && item.mode === 'standard') {
      expect(item.canonical).toBe('지구온난화');
      expect(item.replacements).toHaveLength(1);
      expect(item.replacements[0]).toMatchObject({ id: '2', before: '지구 온난화', after: '지구온난화' });
      expect(docs[1]!.text.slice(item.replacements[0]!.start, item.replacements[0]!.end)).toBe('지구 온난화');
    }
  });

  it('표준 사전 밖 복합어는 teacher-review 모드와 다수 표기를 반환함', () => {
    const docs = [
      { id: '1', text: '광합성 속도와 빛의 세기 관계를 그래프로 정리함.' },
      { id: '2', text: '온도에 따른 광합성 속도 변화를 실험으로 측정함.' },
      { id: '3', text: '광합성속도가 일정해지는 구간을 찾아 이유를 설명함.' },
    ];
    const res = findSpacingInconsistencies(docs);
    const item = res.find((x) => x.compact === '광합성속도');
    expect(item).toBeDefined();
    expect(item?.mode).toBe('teacher-review');
    if (item && item.mode === 'teacher-review') {
      expect(item.majority).toBe('광합성 속도');
      expect(item.forms.map((f) => f.form)).toContain('광합성속도');
    }
  });
});

describe('반 전체 개념 충돌 탐지(C2)', () => {
  it('같은 대상에 대립 분류어가 섞인 학생 쌍을 warn으로 탐지하고, 오개념 반박·병렬 나열은 제외함', () => {
    const docs = [
      {
        id: '1',
        text: '처음에는 지렁이를 생산자로 착각했으나 수업 자료를 통해 지렁이가 분해자에 속함을 정리함.',
      },
      {
        id: '2',
        text: '지렁이가 분해자일 것이라고 생각했으나 분류 기준을 조사하며 소비자로 분류된다는 점을 확인함.',
      },
      {
        id: '3',
        text: '생태계에서 생산자, 소비자, 분해자가 먹이 그물로 상호작용하는 원리를 설명함.',
      },
    ];
    const conflicts = findConceptConflicts(docs);
    const worm = conflicts.find((c) => c.subject === '지렁이');
    expect(worm).toBeDefined();
    expect(worm?.level).toBe('warn');
    expect(worm?.entries.map((e) => `${e.id}:${e.term}`).sort()).toEqual(['1:분해자', '2:소비자']);
  });
});
