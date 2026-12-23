import { describe, expect, it } from 'vitest';
import { activityGround, activityUsed, chosenActivities, splitPickedActivities } from '../../src/rules/activityUse';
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

describe('접수39 단원 3칸 설문: 학생이 고른 활동', () => {
  const PICK = '열 단원에서 가장 기억에 남는 활동은 무엇인가요?';
  const WRITE = '열 단원에서 그 활동을 고른 이유, 하면서 알게 되거나 생각이 바뀐 점, 그 뒤에 더 찾아보거나 해 본 것이 있으면 함께 써 주세요.';
  const PICK2 = '물질의 상태 변화 단원에서 가장 기억에 남는 활동은 무엇인가요?';
  const WRITE2 = '물질의 상태 변화 단원에서 그 활동을 고른 이유, 하면서 알게 되거나 생각이 바뀐 점, 그 뒤에 더 찾아보거나 해 본 것이 있으면 함께 써 주세요.';
  const answered = (a1: string, w1: string, a2: string, w2: string, choice = true) => [
    { no: 1, title: PICK, answer: a1, ...(choice ? { choice: true } : {}) },
    { no: 2, title: WRITE, answer: w1 },
    { no: 3, title: PICK2, answer: a2, ...(choice ? { choice: true } : {}) },
    { no: 4, title: WRITE2, answer: w2 },
  ];

  it('고른 보기와 기타에 쓴 글을 쓴 그대로 이 학생의 활동으로 넘기고, 빈 답과 해당 없음은 뺌', () => {
    expect(chosenActivities(answered('보온병 속 물의 온도 재기', '온도가 천천히 내려갔어요.', '컵 바깥에 맺힌 물방울 살피기', '처음엔 컵에서 샌 줄 알았어요.'))).toEqual(['보온병 속 물의 온도 재기', '컵 바깥에 맺힌 물방울 살피기']);
    // 기타 칸: 학생이 쓴 글 그대로(다듬거나 보기 이름으로 바꾸지 않음)
    expect(chosenActivities(answered(' 집에서 냉장고 문 열어 두고 온도 재 봄 ', '생각보다 빨리 올랐어요.', '', ''))).toEqual(['집에서 냉장고 문 열어 두고 온도 재 봄']);
    expect(chosenActivities(answered('해당 없음', '', '  ', ''))).toEqual([]);
    // 예전 접은 설문의 고르기는 단원 3칸이 아니므로 여기서 넘기지 않음(체크한 활동으로만 읽음)
    expect(chosenActivities([{ no: 1, title: '이번 수업에서 한 활동 가운데 가장 기억에 남는 활동은 무엇인가요?', answer: '가', choice: true }])).toEqual([]);
  });

  it('고른 활동의 근거는 그 단원의 쓰기 답이고, 다른 단원의 답에 붙지 않음', () => {
    const a = answered('보온병 속 물의 온도 재기', '온도가 천천히 내려갔어요.', '컵 바깥에 맺힌 물방울 살피기', '처음엔 컵에서 샌 줄 알았어요.');
    expect(activityGround('보온병 속 물의 온도 재기', a)).toEqual({ nos: [1, 2], quote: '온도가 천천히 내려갔어요.' });
    expect(activityGround('컵 바깥에 맺힌 물방울 살피기', a)).toEqual({ nos: [3, 4], quote: '처음엔 컵에서 샌 줄 알았어요.' });
    // 기타에 쓴 글 때문에 고르기로 잡히지 않은 칸이어도 제목으로 알아봄
    const b = answered('집에서 냉장고 온도 재 봄', '생각보다 빨리 올랐어요.', '', '', false);
    expect(activityGround('집에서 냉장고 온도 재 봄', b)).toEqual({ nos: [1, 2], quote: '생각보다 빨리 올랐어요.' });
  });
});

describe('접수39 교차 검토: 기타 입력', () => {
  const pick = (u: string) => `${u} 단원에서 가장 기억에 남는 활동은 무엇인가요?`;
  const write = (u: string) => `${u} 단원에서 그 활동을 고른 이유, 하면서 알게 되거나 생각이 바뀐 점, 그 뒤에 더 찾아보거나 해 본 것이 있으면 함께 써 주세요.`;

  it('기타에 직접 써서 고르기 표시가 빠진 칸 뒤의 쓰기 답은 다른 활동의 근거로 붙지 않음', () => {
    const answered = [
      { no: 1, title: pick('열'), answer: '냉장고 문 열어 두고 온도 재 보기' },
      { no: 2, title: write('열'), answer: '모둠 발표 때 그래프를 그려 설명했어요.' },
    ];
    // 그 쓰기 답에 「발표」가 있어도 다른 활동(모둠 발표)에 붙지 않고, 기타에 쓴 활동에만 붙음
    expect(activityGround('모둠 발표', answered)).toBeNull();
    expect(activityGround('냉장고 문 열어 두고 온도 재 보기', answered)).toEqual({ nos: [1, 2], quote: '모둠 발표 때 그래프를 그려 설명했어요.' });
  });
});

describe('접수44 체크박스 최대 2개 응답 읽기와 쉼표 포함 활동 이름', () => {
  const pick2 = (u: string) => `‘${u}’ 단원에서 가장 기억에 남는 활동을 2개까지 골라 주세요.`;
  const write2 = (u: string) => `‘${u}’ 단원에서 고른 활동(1~2개)을 고른 이유, 하면서 알게 되거나 생각이 바뀐 점, 그 뒤에 더 찾아보거나 해 본 것이 있으면 함께 써 주세요.`;

  it('활동 이름 안에 쉼표가 있거나 기타 글에 쉼표가 있어도 knownOptions로 바르게 나눔', () => {
    const known = ['소수, 합성수 찾기', '정수와 유리수 비교하기'];
    expect(splitPickedActivities('소수, 합성수 찾기, 정수와 유리수 비교하기', known)).toEqual(['소수, 합성수 찾기', '정수와 유리수 비교하기']);
    expect(splitPickedActivities('소수, 합성수 찾기, 집에서 물, 소금 섞어 보기', known)).toEqual(['소수, 합성수 찾기', '집에서 물, 소금 섞어 보기']);
    expect(splitPickedActivities('집에서 물, 소금 섞어 보기, 소수, 합성수 찾기', known)).toEqual(['집에서 물, 소금 섞어 보기', '소수, 합성수 찾기']);
  });

  it('한 단원에서 2개를 고르면 두 활동 모두 그 단원의 쓰기 답에 근거로 붙고, 예전 하나 고르기 쉼표 포함 답도 통째로 유지함', () => {
    const known = ['소수, 합성수 찾기', '정수와 유리수 비교하기'];
    const answered = [
      { no: 1, title: pick2('수의 체계'), answer: '소수, 합성수 찾기, 정수와 유리수 비교하기', choice: true },
      { no: 2, title: write2('수의 체계'), answer: '직접 나누어 보며 규칙을 찾았어요.' },
      { no: 3, title: '열 단원에서 가장 기억에 남는 활동은 무엇인가요?', answer: '물, 얼음 온도 비교하기', choice: true },
      { no: 4, title: '열 단원에서 그 활동을 고른 이유를 써 주세요.', answer: '온도가 멈추는 구간을 봤어요.' },
    ];
    expect(chosenActivities(answered, known)).toEqual(['소수, 합성수 찾기', '정수와 유리수 비교하기', '물, 얼음 온도 비교하기']);
    expect(activityGround('소수, 합성수 찾기', answered, known)).toEqual({ nos: [1, 2], quote: '직접 나누어 보며 규칙을 찾았어요.' });
    expect(activityGround('정수와 유리수 비교하기', answered, known)).toEqual({ nos: [1, 2], quote: '직접 나누어 보며 규칙을 찾았어요.' });
    expect(activityGround('물, 얼음 온도 비교하기', answered, known)).toEqual({ nos: [3, 4], quote: '온도가 멈추는 구간을 봤어요.' });
  });

  it('보기 목록(knownOptions)을 넘기지 않아도(staged.ts·optionalOpenActivities 경로) 쉼표가 든 활동 이름의 근거를 찾음', async () => {
    const { optionalOpenActivities } = await import('../../src/rules/activityUse');
    const commaAct = '화산과 지진, 태풍 지도 읽기';
    const answered = [
      { no: 1, title: pick2('지구와 변화'), answer: `${commaAct}, 다른 활동`, choice: true },
      { no: 2, title: write2('지구와 변화'), answer: '진앙 위치를 점으로 찍어 보니 띠 모양으로 모였어요.' },
    ];
    expect(activityGround(commaAct, answered)).toEqual({ nos: [1, 2], quote: '진앙 위치를 점으로 찍어 보니 띠 모양으로 모였어요.' });
    // 순서가 뒤쪽이어도 찾음
    const reversed = [
      { no: 1, title: pick2('지구와 변화'), answer: `기타로 한 관찰, ${commaAct}`, choice: true },
      { no: 2, title: write2('지구와 변화'), answer: '태풍 이동 경로를 선으로 이어 보았어요.' },
    ];
    expect(activityGround(commaAct, reversed)).toEqual({ nos: [1, 2], quote: '태풍 이동 경로를 선으로 이어 보았어요.' });
    // optionalOpenActivities 경로에서도 쉼표가 든 이름 및 open 활동을 올바르게 판정
    expect(optionalOpenActivities([commaAct, '발표'], answered)).toEqual(['발표']);
    // 다른 활동과 짧은 접두사가 함께 있을 때도 긴 이름이 우선
    const withPrefix = [
      { no: 1, title: pick2('지구와 변화'), answer: commaAct, choice: true },
      { no: 2, title: write2('지구와 변화'), answer: '지도를 겹쳐 보았어요.' },
    ];
    expect(optionalOpenActivities(['화산과 지진', commaAct, '발표'], withPrefix)).toEqual(['발표']);
  });
});
