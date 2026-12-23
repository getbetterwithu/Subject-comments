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

  const time = (t: string): boolean => checkQuality(t).some((i) => i.id === 'relative-time');
  it.each(['4.19 혁명과 6월 민주 항쟁의 뜻을 글로 씀.', '6월 항쟁 뒤에 바뀐 헌법을 정리함.', '5월 광주의 기록을 읽고 느낀 점을 씀.', '10월 유신이 헌법에 준 영향을 설명함.', '러시아 10월 혁명의 원인을 정리함.', '3월 1일의 만세 운동을 지도에 나타냄.', '3월 1일에 일어난 만세 운동을 조사함.', '8월 15일 광복의 뜻을 발표함.', '3·1 운동과 8·15 광복을 연표에 넣음.', '7월 4일 남북 공동 성명을 읽음.'])('사건 이름에 든 달은 시점 말이 아님: %s', (t) => expect(time(t)).toBe(false));
  it.each(['7월 기온이 가장 낮아 남반구임을 알아냄.', '기후 그래프에서 1월이 더운 점을 근거로 시드니를 고름.', '남반구는 7월이 겨울임을 떠올림.'])('기후 자료의 달은 시점 말이 아님: %s', (t) => expect(time(t)).toBe(false));
  it.each(['6월에 조사 결과를 발표함.', '6월에 강수량을 조사함.', '6월 환경 보호 운동에 참여하여 쓰레기를 줄임.', '5월 광주에서 찍은 사진을 설명함.', '10월 발표에서 혁명의 원인을 설명함.', '3월 1일에 자료를 모음.', '12월 실험에서 온도를 잼.'])('진짜 시점은 계속 잡음: %s', (t) => expect(time(t)).toBe(true));
  it.each(['출발 표시를 두 걸음 앞으로 옮겨 기록을 줄임.', '몸을 앞으로 숙여 중심을 낮춤.', '매트에서 앞으로 구르기를 나누어 연습함.', '공을 받은 뒤 앞으로 달려 나감.', '바통을 앞으로 내밀어 받음.', '표시를 2미터 앞으로 당김.', '빈 공간을 보고 앞으로 나아가 공을 받음.', '가위를 넣자 앞으로 넘어져 바닥을 넓힘.', '구른 뒤 팔을 앞으로 쭉 뻗어야 일어나기 쉬움을 알아냄.', '두 팔을 앞으로 힘껏 내밂.'])('움직임을 나타내는 「앞으로」는 시점 말이 아님: %s', (t) => expect(time(t)).toBe(false));
  it.each(['앞으로 더 노력하고자 함.', '앞으로 나아갈 방향을 정리함.', '앞으로 뛰어난 선수가 되고자 함.', '우선 앞으로 할 일을 적음.', '앞으로 차츰 줄여 가기로 함.', '앞으로 달라질 기후를 예측함.'])('앞날을 말하는 「앞으로」는 계속 잡음: %s', (t) => expect(time(t)).toBe(true));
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

describe('271b: 판단 틀 반복·이웃 문장 되풀이(269 실패 문장)', () => {
  it('「~점/강점 + 판단어」 틀이 2번 이상이면 judgment-frame-repeat 경고(265g: 1번까지)', () => {
    const text = [
      '두 세포의 생김새를 나란히 비교하여 차이를 짚어 내는 점이 뚜렷함.',
      '잘못 나눈 결과를 단일 기준으로 바로잡는 점이 돋보임.',
      '예상과 다른 그래프를 기울기로 읽어 판단을 고치는 점이 엿보임.',
      '의심스러운 측정값을 다른 자료와 비교하여 확인하는 점이 분명함.',
    ].join(' ');
    expect(checkQuality(text).some((i) => i.id === 'judgment-frame-repeat' && i.level === 'warn')).toBe(true);
    const two = '두 세포의 차이를 짚어 내는 점이 뚜렷함. 잘못 나눈 결과를 바로잡는 점이 돋보임.';
    expect(checkQuality(two).some((i) => i.id === 'judgment-frame-repeat')).toBe(true);
    const one = '두 세포의 차이를 짚어 내는 점이 뚜렷함. 잘못 나눈 결과를 단일 기준으로 바로잡음.';
    expect(checkQuality(one).some((i) => i.id === 'judgment-frame-repeat')).toBe(false);
  });

  it('moseup-overuse 경고는 「점」을 대안으로 권하지 않음', () => {
    const text = '원리를 비교하는 모습을 보임. 오차를 고치는 모습이 돋보임. 자료를 정리하는 모습이 드러남.';
    const msg = checkQuality(text).find((i) => i.id === 'moseup-overuse' && i.reason.includes('「모습」이 3번'))?.reason;
    expect(msg).toBeDefined();
    expect(msg).not.toContain('점');
    expect(msg).not.toContain('강점');
  });

  it('269 국어 실제 되풀이 문장을 adjacent-fact-repeat로 잡고, 서로 다른 장면 글은 오탐하지 않음', () => {
    const ko10105 = '근거가 타당한지 따지는 수업에서 논설문에 쓰인 예시와 근거를 나누어 살펴보고, 예시와 근거가 서로 다른 것임을 배움. 논설문 속에서 예시와 근거가 다른 것임을 배우며 글의 논지를 뒷받침하는 요소 간의 차이를 새롭게 인식하는 모습을 보임.';
    const ko10115 = '‘친구의 의견을 듣고 내 글의 초고 고쳐 쓰기’ 활동에서 첫 문장이 가장 약하다는 말을 듣고, 글 안에서 먼저 손봐야 할 자리를 가려냄. 자신이 쓴 초고를 다듬을 때 지적받은 첫 문장부터 고쳐 쓰며 피드백에서 가장 약한 부분을 가려내어 먼저 손보는 점이 뚜렷함.';
    const ko10118 = '‘소설의 서술자를 바꾸어 한 장면 다시 쓰기’에서 여러 장면 가운데 도서관에서 자리를 두고 다투는 대목을 골라냄. 서술자를 바꾸어 쓰기에 알맞은 장면을 직접 고르는 점을 바탕으로, 도서관에서 자리를 다투는 장면을 새로운 서술자의 시선으로 다시 써 내려감.';
    for (const sample of [ko10105, ko10115, ko10118]) {
      expect(checkQuality(sample).some((i) => i.id === 'adjacent-fact-repeat' && i.level === 'warn')).toBe(true);
    }
    const clean = [
      '양파 표피와 입안 상피세포를 현미경으로 관찰하며 염색약을 넣어 핵을 찾음.',
      '버섯을 식물로 잘못 나눈 뒤 광합성 여부로 균계로 옮김.',
      '예상과 다른 그래프 구간을 기울기로 읽어 판단을 수정함.',
    ].join(' ');
    expect(checkQuality(clean).some((i) => i.id === 'adjacent-fact-repeat')).toBe(false);
  });
});

describe('273b: 판단 틀 이동(눈·감각 등 명사/짝 반복 및 반 전체 경고)', () => {
  it('272 과학 가상 번호 문장으로 한 글 안 판단 명사·짝 반복을 judgment-noun-repeat로 잡음', () => {
    // 가상 학생 S18 (272 과학 18번 실제 문장 발췌)
    const s18 = [
      '결과의 문제를 자기 손놀림에서 찾아 고칠 방법을 세우는 눈을 지님.',
      '튀어 보이는 부분을 버리지 않고 그 자체를 규칙으로 읽어 내는 감각을 드러냄.',
      '예상 밖의 작은 변화를 지나치지 않고 이유를 따져 보는 눈을 보여 줌.',
      '모형이 실제와 다르며 보여 주는 범위가 정해져 있음을 구분하는 감각을 갖춤.',
    ].join(' ');
    const issues18 = checkQuality(s18).filter((i) => i.id === 'judgment-noun-repeat' && i.level === 'warn');
    expect(issues18.some((i) => i.reason.includes('「눈」'))).toBe(true);
    expect(issues18.some((i) => i.reason.includes('「감각」'))).toBe(true);
    // 가상 학생 S08 (272 과학 8번 실제 문장 발췌)
    const s08 = [
      '이상한 값을 그냥 두지 않고 읽는 방법에서 이유를 찾아내는 눈을 지님.',
      '숫자 나열로는 안 보이는 차이를 그래프로 드러내 읽어 내는 감각을 보임.',
      '경계의 또렷함 차이를 구조 차이와 이어서 보는 눈을 갖춤.',
    ].join(' ');
    expect(checkQuality(s08).some((i) => i.id === 'judgment-noun-repeat' && i.reason.includes('「눈」'))).toBe(true);
    // 서로 다른 명사가 1번씩만 쓰이면 통과
    const clean = [
      '틀린 분류를 기준부터 다시 세워 바로잡는 태도를 보임.',
      '어림한 예상을 자료의 모양으로 바로잡는 열린 자세를 갖춤.',
      '두 세포의 생김새 차이를 나란히 놓고 짚어 냄.',
    ].join(' ');
    expect(checkQuality(clean).filter((i) => i.id === 'judgment-noun-repeat')).toEqual([]);
  });

  it('qualityRules에서도 반 전체 「명사+서술어」 맺음 쏠림을 탐지함(272 과학 20편 가상 번호)', async () => {
    const { findClassJudgmentPairRepeats } = await import('../../src/rules/qualityRules');
    const docs = [
      { id: 'S01', text: '의심을 다른 모둠 자료와 비교하여 규칙으로 굳히는 눈을 지님.' },
      { id: 'S02', text: '나란히 놓고 차이를 짚어 내는 눈을 지님.' },
      { id: 'S03', text: '기준 하나로 가려지지 않는 결과를 보고 기준을 더하려는 눈을 지님.' },
      { id: 'S04', text: '이상한 값을 읽는 방법에서 이유를 찾아내는 눈을 지님.' },
      { id: 'S05', text: '숫자 나열로 안 보이는 차이를 읽어 내는 감각을 드러냄.' },
      { id: 'S06', text: '튀어 보이는 부분을 규칙으로 읽어 내는 감각을 드러냄.' },
      { id: 'S07', text: '한 그래프에서 비교하는 방식을 택함.' },
      { id: 'S08', text: '양파 표피와 입안 상피세포를 현미경으로 직접 관찰함.' },
      { id: 'S09', text: '렌즈를 닦고 김이 나는 것을 알아냄.' },
      { id: 'S10', text: '세포의 핵이 없는 생물이라는 설명을 확인함.' },
    ];
    const res = findClassJudgmentPairRepeats(docs);
    expect(res.some((r) => r.pair === '눈 + 지님' && r.count === 4 && r.total === 10)).toBe(true);
    expect(res.some((r) => r.pair === '방식 + 택함')).toBe(false);
  });
});
