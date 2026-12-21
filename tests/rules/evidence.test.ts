// 근거 인용(A7): 규칙마다 나쁜 예 1 + 좋은 예 3. 문장은 모두 합성.
import { describe, expect, it } from 'vitest';
import { checkDegreeWords, checkEvidence, checkLengthAgainstAnswers, evidenceFindings, normalizeQuote, quoteInAnswers } from '../../src/rules/evidence';

const ANSWERS = [
  { no: 1, text: '전기회로 실험에서 저항을 바꿔 보며   전류가 변하는 것을 확인했다' },
  { no: 2, text: '처음에는 그래프가 헷갈렸지만 점을 찍어 보며 이해했다' },
  { no: 3, text: '조금 이해했다' },
];

describe('근거 인용이 응답 원문에 있는가', () => {
  it('나쁜 예: 응답에 없는 구절을 인용하면 사유가 붙음(고쳐 쓴 인용도 마찬가지)', () => {
    const f = checkEvidence([{ text: '전류 변화를 분석함.', questionNos: [1], evidence: '전류의 변화를 깊이 분석했다' }], ANSWERS);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ sentence: 1, kind: 'evidence-mismatch', level: 'fix' });
    expect(f[0]!.message).toContain('문장 1');
  });
  it('좋은 예 1: 응답에 글자 그대로 있음', () => {
    expect(checkEvidence([{ text: '저항을 바꾸며 전류 변화를 확인함.', questionNos: [1], evidence: '저항을 바꿔 보며' }], ANSWERS)).toEqual([]);
  });
  it('좋은 예 2: 공백 정리(여러 칸 → 한 칸)만 다른 것은 같음', () => {
    expect(checkEvidence([{ text: '전류 변화를 확인함.', questionNos: [1], evidence: '보며 전류가 변하는 것을' }], ANSWERS)).toEqual([]);
    expect(quoteInAnswers('  보며   전류가 변하는  ', ANSWERS)).toBe(true);
  });
  it('좋은 예 3: 따옴표로 감싼 인용·두 번째 근거 문항의 응답에서 따온 인용', () => {
    expect(normalizeQuote('「점을 찍어 보며」')).toBe('점을 찍어 보며');
    const f = checkEvidence([{ text: '그래프를 이해함.', questionNos: [1, 2], evidence: '「점을 찍어 보며 이해했다」' }], ANSWERS);
    expect(f).toEqual([]);
  });
  it('다른 문항 응답에만 있는 구절은 이 문장의 근거가 아님', () => {
    const f = checkEvidence([{ text: '그래프를 이해함.', questionNos: [1], evidence: '점을 찍어 보며 이해했다' }], ANSWERS);
    expect(f[0]!.kind).toBe('evidence-mismatch');
  });
  it('evidence가 없거나 너무 짧으면 다시 쓰게 함(예전 데이터는 읽기만 하면 깨지지 않음)', () => {
    const legacy = [{ text: '전류 변화를 확인함.', questionNos: [1] }];
    expect(checkEvidence(legacy, ANSWERS)[0]).toMatchObject({ kind: 'evidence-missing', level: 'fix' });
    expect(checkEvidence([{ ...legacy[0]!, evidence: '전' }], ANSWERS)[0]!.kind).toBe('evidence-mismatch');
  });
  it('인용이 너무 길면 기록만(note)', () => {
    const long = '가'.repeat(70);
    const f = checkEvidence([{ text: '가함.', questionNos: [9], evidence: long }], [{ no: 9, text: long }]);
    expect(f[0]).toMatchObject({ kind: 'thin-evidence', level: 'note' });
  });
});

describe('정도어: 근거 응답에 같은 정도 표현이 없을 때만', () => {
  it('나쁜 예: 「조금 이해했다」 응답에 「깊이 이해함」', () => {
    const f = checkDegreeWords([{ text: '개념을 깊이 이해함.', questionNos: [3] }], ANSWERS);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ kind: 'degree-word', level: 'fix' });
    expect(f[0]!.message).toContain('깊이');
  });
  it('좋은 예 1: 응답에 같은 정도 표현(깊이 생각)이 있음', () => {
    expect(checkDegreeWords([{ text: '원리를 깊이 이해함.', questionNos: [7] }], [{ no: 7, text: '원리를 깊이 생각해 봤다' }])).toEqual([]);
  });
  it('좋은 예 2: 정도어가 없는 문장은 걸리지 않음', () => {
    expect(checkDegreeWords([{ text: '개념을 이해함.', questionNos: [3] }], ANSWERS)).toEqual([]);
  });
  it('좋은 예 3: 같은 뜻의 다른 말(큰 도움 → 크게)은 같은 정도로 봄', () => {
    expect(checkDegreeWords([{ text: '이해도를 크게 높임.', questionNos: [7] }], [{ no: 7, text: '큰 도움이 되었다' }])).toEqual([]);
  });
  it('인용한 문항이 아닌 다른 문항의 정도 표현은 근거가 아님', () => {
    const f = checkDegreeWords([{ text: '개념을 적극적으로 탐구함.', questionNos: [1] }], [...ANSWERS, { no: 8, text: '적극적으로 했다' }]);
    expect(f).toHaveLength(1);
  });
});

describe('짧은 응답에 비해 긴 문장(기록만)', () => {
  it('나쁜 예: 한 단어 응답에 긴 문장', () => {
    const f = checkLengthAgainstAnswers([{ text: '전기회로 실험에서 저항과 전류의 관계를 여러 방식으로 살펴 규칙을 정리함.', questionNos: [4] }], [{ no: 4, text: '재밌었다' }]);
    expect(f[0]).toMatchObject({ kind: 'thin-evidence', level: 'note' });
  });
  it('좋은 예 1·2·3: 응답이 충분하거나 문장이 짧으면 없음', () => {
    expect(checkLengthAgainstAnswers([{ text: '규칙을 정리함.', questionNos: [4] }], [{ no: 4, text: '재밌었다' }])).toEqual([]);
    expect(checkLengthAgainstAnswers([{ text: '전기회로 실험에서 저항을 바꾸며 전류가 변하는 규칙을 찾아 표로 정리함.', questionNos: [1] }], ANSWERS)).toEqual([]);
    expect(checkLengthAgainstAnswers([{ text: '규칙을 정리함.', questionNos: [99] }], ANSWERS)).toEqual([]);
  });
});

describe('한 번에 보기', () => {
  it('인용 불일치·정도어가 함께 있으면 모두 문장 번호가 붙어 나옴', () => {
    const f = evidenceFindings(
      [{ text: '개념을 깊이 이해함.', questionNos: [3], evidence: '조금 이해했다' }, { text: '실험을 설계함.', questionNos: [1], evidence: '없는 구절입니다' }],
      ANSWERS,
    );
    expect(f.map((x) => `${x.sentence}:${x.kind}`)).toEqual(['2:evidence-mismatch', '1:degree-word']);
  });
});

describe('정도어 「꾸준히」', () => {
  const s = [{ text: '팔굽혀펴기를 꾸준히 하여 기록을 늘림.', questionNos: [1], evidence: '9개' }];
  it('응답에 횟수나 기간이 없으면 알리고, 있으면 괜찮음', () => {
    expect(checkDegreeWords(s, [{ no: 1, text: '팔굽혀펴기 5개에서 9개가 됐다' }]).map((x) => x.kind)).toEqual(['degree-word']);
    expect(checkDegreeWords(s, [{ no: 1, text: '일주일에 세 번씩 팔굽혀펴기를 했다' }])).toEqual([]);
  });
});
