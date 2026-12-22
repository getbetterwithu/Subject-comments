import { describe, expect, it } from 'vitest';
import { activityGround, activityUsed } from '../../src/rules/activityUse';
import { checkQuality } from '../../src/rules/qualityRules';

describe('활동이 글에 쓰였는가', () => {
  it('앞 말이 한 문장에 여러 번 나와도 뒤의 짝을 찾음', () => {
    expect(activityUsed('속상해하는 친구를 자신도 처음에는 안 되었다는 말로 격려하고 공을 치는 방법을 친구에게 설명함.', '친구에게 설명하기')).toBe(true);
    expect(activityUsed('친구를 격려하고 준비 운동을 챙기며 공을 정리하고 규칙을 지키는 방법을 하나씩 설명함.', '친구에게 설명하기')).toBe(false);
    expect(activityUsed('친구와 공을 정리함. 서브 방법을 설명함.', '친구에게 설명하기')).toBe(false);
  });
  it('활동 이름의 낱말이 함께 있어야 쓰인 것으로 셈(보통 말은 활동이 아님)', () => {
    expect(activityUsed('인터뷰 영상을 핵심 단어 위주로 적으며 듣고 큰 줄기를 파악함.', '듣기 평가')).toBe(false);
    expect(activityUsed('듣기 평가에서 놓친 숫자를 다시 확인함.', '듣기 평가')).toBe(true);
    expect(activityUsed('영어 글을 읽고 중심 내용을 찾음.', '영어 일기')).toBe(false);
    expect(activityUsed('비슷한 사례를 모아 비교함.', '사례 발표')).toBe(false);
    expect(activityUsed('물 절약을 주제로 한 토의에서 의견을 냄.', '과학 토의')).toBe(true);
    expect(activityUsed('친구의 말을 듣고 고침.', '듣기')).toBe(false);
  });
  it('활동 이름은 낱말 첫머리에서 시작할 때만 셈(띄어 쓴 두 낱말에 걸친 글자는 활동이 아님)', () => {
    expect(activityUsed('출발 표시를 두 걸음 앞으로 옮김.', '발표')).toBe(false);
    expect(activityUsed('출발표시를 바닥에 붙임.', '발표')).toBe(false);
    expect(activityUsed('개발 표준을 조사함.', '발표')).toBe(false);
    expect(activityUsed('고른 이유를 발표함.', '발표')).toBe(true);
    expect(activityUsed('모둠발표에서 자료를 설명함.', '발표')).toBe(true);
    expect(activityUsed('출발 표시를 옮긴 이유를 ‘발표’ 시간에 밝힘.', '발표')).toBe(true);
    expect(activityUsed('조사한 것을 보고서로 제출함.', '보고서 제출')).toBe(true);
    expect(activityUsed('친구 에게 원리를 설명함.', '친구에게 설명하기')).toBe(true);
  });
  it('답에 그 활동에서 한 일이 드러났는지 봄(바뀐 꼴과 하지 않은 일도)', () => {
    const g = (a: string, answer: string, title = '한 일'): boolean => !!activityGround(a, [{ no: 1, title, answer }]);
    expect(g('연표 만들기', '조선 시대 연표를 모둠에서 만들었어요')).toBe(true);
    expect(g('지도 그리기', '우리 동네 지도를 그렸어요')).toBe(true);
    expect(g('지도 그리기', '지도에서 그래프를 찾았어요')).toBe(false);
    expect(g('역사 글쓰기', '의병의 하루를 글로 썼어요')).toBe(false);
    expect(g('역사 글쓰기', '의병의 하루로 글을 썼어요')).toBe(true);
    expect(g('영어 일기', '일기예보를 듣고 짝과 이야기했어요', '영어로 말할 때 한 일 기억나는 것')).toBe(false);
    expect(g('영어 일기', '주말에 한 일로 일기를 썼어요')).toBe(true);
    expect(g('모둠 발표', '모둠발표를 맡았어요')).toBe(true);
    expect(g('발표', '떨려서 발표는 못 했어요')).toBe(false);
    expect(g('탐구 보고서', '표로 정리했어요')).toBe(false);
    expect(activityGround('보고서 제출', [{ no: 1, title: '한 일', answer: '표로 정리했어요' }])).toEqual({ nos: [1], quote: '', open: true });
    expect(activityGround('발표', [{ no: 1, title: '한 일', answer: '표로 정리했어요' }, { no: 2, title: '한 일', answer: '물 절약을 발표했어요' }])).toMatchObject({ nos: [2] });
    expect(g('팀 프로젝트', '로그인 기능을 맡았어요', '팀 프로젝트에서 내가 맡은 일은?')).toBe(true);
    expect(g('팀 프로젝트', ' ', '팀 프로젝트에서 내가 맡은 일은?')).toBe(false);
    expect(g('토론', '의견을 냈어요', '발표나 토론에서 한 일')).toBe(false);
    const picked = '종이 회전 날개가 천천히 떨어지는 조건 찾기';
    const write = '날개 길이를 바꾸니 긴 쪽이 늦게 떨어졌어요.';
    const pair = [
      { no: 1, title: '이번 수업에서 한 활동 가운데 가장 기억에 남는 활동은 무엇인가요?', answer: picked, choice: true },
      { no: 2, title: '고른 활동에서 배운 점과 느낀 점, 발견한 것, 중요하다고 생각한 것을 써 주세요.', answer: write },
    ];
    expect(activityGround(picked, pair)).toEqual({ nos: [1, 2], quote: write });
    expect(activityGround('양파 표피와 입안 상피세포를 현미경으로 관찰하기', pair)).toBeNull();
    expect(activityGround(picked, [
      { no: 1, title: `${picked} 활동에서 가장 기억에 남는 것은 무엇인가요?`, answer: '새로 배운 점', choice: true },
      { no: 2, title: `${picked} 활동에서 배운 점과 느낀 점, 발견한 것, 중요하다고 생각한 것을 써 주세요.`, answer: write },
    ])).toMatchObject({ nos: [1, 2] });
  });
  it('학생이 답에 스스로 적은 활동은 목록에 없어도 묻지 않음', () => {
    const ask = (answers: string[]): boolean => checkQuality('물 절약 토론에서 의견을 냄.', { activities: ['발표'], answers }).some((q) => q.reason.includes('목록에 없는 활동'));
    expect(ask(['토론에서 의견을 냈어요'])).toBe(false);
    expect(ask(['의견을 냈어요'])).toBe(true);
  });
  it('「연락은 되게 하자」의 「되게」는 입말이 아님', () => {
    const hit = (t: string): boolean => JSON.stringify(checkQuality(t)).includes('되게');
    expect(hit('급한 연락은 되게 하자는 의견을 냄.')).toBe(false);
    expect(hit('물이 되게 빨리 빠지는 모습을 살핌.')).toBe(true);
  });
});
