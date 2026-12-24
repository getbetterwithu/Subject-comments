// 48-11: 검사끼리 부딪히던 것. 활동 이름 안의 말은 정도어·겹침 검사에서 빼고, 활동 이름의 활용형을 인정하고,
// 따옴표 안(띄어쓰기 예)은 띄어쓰기 검사에서 뺌. 모두 지어낸 글
import { describe, expect, it } from 'vitest';
import { checkDegreeWords } from '../../src/rules/evidence';
import { activityUsed, activityMissingReason } from '../../src/rules/activityUse';
import { findOverlaps } from '../../src/rules/overlap';
import { findIntraDraftTermInconsistencies } from '../../src/rules/typo';

describe('48-11 활동 이름 안의 「아주」는 정도어가 아님', () => {
  const sentence = [{ text: '아주 작은 세계 탐구 활동에서 양파 표피 세포를 현미경으로 관찰함.', questionNos: [1] }];
  const answers = [{ no: 1, text: '양파 세포를 현미경으로 봤다' }];
  it('활동 이름을 주면 걸리지 않음', () => {
    expect(checkDegreeWords(sentence, answers, ['아주 작은 세계 탐구'])).toEqual([]);
  });
  it('활동 이름 밖의 「아주」는 그대로 잡음', () => {
    const s = [{ text: '아주 작은 세계 탐구 활동에서 세포를 아주 꼼꼼하게 관찰함.', questionNos: [1] }];
    expect(checkDegreeWords(s, answers, ['아주 작은 세계 탐구']).map((f) => f.kind)).toEqual(['degree-word']);
    expect(checkDegreeWords(sentence, answers).map((f) => f.kind)).toEqual(['degree-word']);
  });
});

describe('48-11 활동 이름의 활용형', () => {
  it('「문제 만들기」는 「문제를 만드는」 「문제를 만든」 「문제를 만들어」로 써도 쓰인 것', () => {
    expect(activityUsed('배운 개념으로 친구들이 풀 문제를 만드는 활동을 함.', '문제 만들기')).toBe(true);
    expect(activityUsed('배운 개념으로 문제를 만든 뒤 풀이를 설명함.', '문제 만들기')).toBe(true);
    expect(activityUsed('배운 개념으로 문제를 만들어 친구와 바꾸어 풂.', '문제 만들기')).toBe(true);
    expect(activityMissingReason('배운 개념으로 문제를 만드는 활동을 함.', ['문제 만들기'])).toBeNull();
  });
  it('「포스터 그리기」는 「포스터를 그려」도 쓰인 것. 다른 말(「만두」)은 아님', () => {
    expect(activityUsed('환경 보호 포스터를 그려 복도에 붙임.', '포스터 그리기')).toBe(true);
    expect(activityUsed('문제를 풀고 만두를 먹음.', '문제 만들기')).toBe(false);
  });
});

describe('48-11 활동 이름을 거의 그대로 쓴 구절은 겹침이 아님', () => {
  it('활동 이름 + 「보고서를 제출함」은 여러 학생에게 나와도 겹침으로 세지 않음', () => {
    const docs = [
      { id: '0', text: '양파 세포를 관찰하고 아주 작은 세계 탐구 보고서를 제출함.' },
      { id: '1', text: '잎의 기공을 살펴보고 아주 작은 세계 탐구 보고서를 제출함.' },
    ];
    expect(findOverlaps(docs, { minWords: 4, ignore: ['아주 작은 세계 탐구'] })).toEqual([]);
  });
  it('코덱스 검토: 활동 이름 뒤의 뜻 있는 서술(「설명자료를 작성함」)은 맺음말이 아니므로 겹침으로 잡음', () => {
    const docs = [
      { id: '0', text: '양파 세포를 관찰하고 아주 작은 세계 탐구 설명자료를 작성함.' },
      { id: '1', text: '잎의 기공을 살펴보고 아주 작은 세계 탐구 설명자료를 작성함.' },
    ];
    expect(findOverlaps(docs, { minWords: 4, ignore: ['아주 작은 세계 탐구'] }).length).toBeGreaterThan(0);
    // 정해진 맺음말 「발표함」은 그대로 겹침이 아님
    const said = [
      { id: '0', text: '양파 세포를 관찰하고 아주 작은 세계 탐구 결과를 발표함.' },
      { id: '1', text: '잎의 기공을 살펴보고 아주 작은 세계 탐구 결과를 발표함.' },
    ];
    expect(findOverlaps(said, { minWords: 4, ignore: ['아주 작은 세계 탐구'] })).toEqual([]);
  });
  it('활동 이름 밖의 같은 장면은 그대로 잡음', () => {
    const docs = [
      { id: '0', text: '아주 작은 세계 탐구에서 양파 표피 세포를 현미경으로 관찰하여 그림으로 정리함.' },
      { id: '1', text: '아주 작은 세계 탐구에서 양파 표피 세포를 현미경으로 관찰하여 그림으로 정리함.' },
    ];
    expect(findOverlaps(docs, { minWords: 4, ignore: ['아주 작은 세계 탐구'] }).length).toBeGreaterThan(0);
  });
});

describe('48-11 따옴표 안은 띄어쓰기 검사에서 뺌', () => {
  it('띄어쓰기 예로 든 「온실 효과」 「온실효과」는 걸리지 않음', () => {
    expect(findIntraDraftTermInconsistencies('「온실 효과」와 「온실효과」처럼 띄어쓰기가 다른 표기를 찾아 바르게 고침.')).toEqual([]);
  });
  it('따옴표 밖에서 섞어 쓰면 그대로 잡음', () => {
    expect(findIntraDraftTermInconsistencies('온실 효과를 조사하고 온실효과의 원인을 발표함.').length).toBeGreaterThan(0);
  });
});
