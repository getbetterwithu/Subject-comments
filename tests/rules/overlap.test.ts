// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { findOverlaps, overlapsFor, wordSimilarity, words, findTemplateRepeats } from '../../src/rules/overlap';

describe('어절 비교', () => {
  it('문장부호를 떼고 어절로 나눔', () => {
    expect(words(' 실험을 설계함. 그래프로,  해석함! ')).toEqual(['실험을', '설계함', '그래프로', '해석함']);
  });
  it('비슷함: 같으면 1, 하나도 안 겹치면 0, 일부만 바꾸면 그 사이', () => {
    const a = '실험 결과를 그래프로 나타내고 까닭을 설명함.';
    expect(wordSimilarity(a, a)).toBe(1);
    expect(wordSimilarity(a, '모둠 활동에 성실하게 참여함.')).toBe(0);
    const s = wordSimilarity(a, '실험 결과를 그래프로 나타내고 까닭을 풀어 말함.');
    expect(s).toBeGreaterThan(0.6);
    expect(s).toBeLessThan(1);
    expect(wordSimilarity('', '')).toBe(1);
    expect(wordSimilarity('a', '')).toBe(0);
  });
});

describe('여러 초안 사이 겹치는 구절', () => {
  const docs = [
    { id: '1', text: '실험 결과를 그래프로 나타내어 변화의 까닭을 논리적으로 설명함. 모둠에서 기록을 맡음.' },
    { id: '2', text: '자료를 모아 실험 결과를 그래프로 나타내어 변화의 까닭을 논리적으로 설명함.' },
    { id: '3', text: '동아리에서 맡은 역할에 책임감을 가지고 성실하게 참여하는 모습을 보임.' },
    { id: '4', text: '맡은 역할에 책임감을 가지고 성실하게 참여하는 모습을 보임. 실험 결과를 그래프로 정리함.' },
  ];
  it('겹치는 가장 긴 구절 하나로 합치고 나온 글을 적음', () => {
    const out = findOverlaps(docs);
    expect(out).toContainEqual({ phrase: '실험 결과를 그래프로 나타내어 변화의 까닭을 논리적으로 설명함', ids: ['1', '2'] });
    expect(out).toContainEqual({ phrase: '맡은 역할에 책임감을 가지고 성실하게 참여하는 모습을 보임', ids: ['3', '4'] });
    // 짧은 조각(「실험 결과를 그래프로 나타내어」)은 긴 구절에 들어가 따로 나오지 않음
    expect(out.some((o) => o.phrase === '실험 결과를 그래프로 나타내어')).toBe(false);
  });
  it('세 글에 나온 구절은 따로 잡고 먼저 보임', () => {
    const out = findOverlaps(docs, { minWords: 3 });
    expect(out[0]).toEqual({ phrase: '실험 결과를 그래프로', ids: ['1', '2', '4'] });
  });
  it('어절 수 기준 미만은 겹침이 아님', () => {
    expect(findOverlaps([{ id: 'a', text: '성실하게 참여함 그리고 끝' }, { id: 'b', text: '성실하게 참여함 다른 말' }])).toEqual([]);
    expect(findOverlaps([{ id: 'a', text: '성실하게 참여함 그리고 끝' }, { id: 'b', text: '성실하게 참여함 다른 말' }], { minWords: 2 })).toEqual([
      { phrase: '성실하게 참여함', ids: ['a', 'b'] },
    ]);
  });
  it('한 글 안의 반복은 겹침이 아님, minDocs로 기준 올리기', () => {
    expect(findOverlaps([{ id: 'a', text: '가 나 다 라 가 나 다 라' }, { id: 'b', text: '마 바 사 아' }])).toEqual([]);
    expect(findOverlaps(docs, { minDocs: 3 })).toEqual([]);
  });
  it('한 학생 기준으로 보기', () => {
    expect(overlapsFor('3', docs).map((o) => o.ids)).toEqual([['3', '4']]);
    expect(overlapsFor('2', docs)).toHaveLength(1);
  });
});

describe('내용만 다르고 틀이 같은 문장', () => {
  const doc = (id: string, text: string) => ({ id, text });
  const same = [
    doc('가', '물의 높이가 다르다고 판단하며 눈금의 차이를 근거로 듦. 흙을 체로 거름.'),
    doc('나', '햇빛이 더 세다고 판단하며 그림자의 길이를 근거로 듦. 잎의 수를 적음.'),
    doc('다', '소리가 작아졌다고 판단하며 종이의 떨림을 근거로 듦. 병을 흔들어 봄.'),
  ];
  it('세 명이 넘게 같은 틀이면 자리와 함께 알림. findOverlaps에는 안 걸리는 꼴', () => {
    expect(findOverlaps(same)).toEqual([]);
    expect(findTemplateRepeats(same)).toHaveLength(1);
    const hit = findTemplateRepeats(same).find((x) => x.pattern === '「판단하며 … 근거로 … 듦」');
    expect(hit?.ids).toEqual(['가', '나', '다']);
    expect(hit?.reason).toContain('첫 문장');
  });
  it('글자까지 같은 문장은 겹치는 문장으로만 알리고 여기서 또 알리지 않음', () => {
    const copy = ['가', '나', '다'].map((id) => doc(id, same[0]!.text));
    expect(findOverlaps(copy).length).toBeGreaterThan(0);
    expect(findTemplateRepeats(copy)).toEqual([]);
  });
  it('두 명뿐이거나 큰 반에서 드물면 알리지 않음', () => {
    expect(findTemplateRepeats(same.slice(0, 2))).toEqual([]);
    const others = Array.from({ length: 10 }, (_, i) => doc(`${i}`, `${i}번 병의 물을 식힘.`));
    expect(findTemplateRepeats([...same, ...others])).toEqual([]);
  });
});
