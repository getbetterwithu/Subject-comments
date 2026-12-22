// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { lowEffortIds, lowEffortOf, THIN_MIN_ANSWERS, THIN_MIN_CHARS, thinStudent, type AiCall } from '../../src/homeroom';

// 소유자 지시(2026-12-22): 무성의한 답은 규칙으로 잡고 AI가 한 번 더 판정함. 모두 지어낸 답
const Q = '학급에서 맡은 일을 끝까지 해낸 경험을 적어 주세요.';
const low = (text: string, others: string[] = []) => lowEffortOf(text, { question: Q, others });

describe('lowEffortOf 규칙', () => {
  it.each([
    ['빈칸', '  '],
    ['낱자', 'ㅇㅇ'],
    ['웃음 낱자', 'ㅋㅋㅋㅋ'],
    ['같은 글자 되풀이', '아아아아'],
    ['두 글자 되풀이', '하하하하'],
    ['문장부호만', '...'],
    ['한 낱말', '청소'],
    ['두 낱말', '발표 준비'],
    ['문항 베낌', '학급에서 맡은 일을 끝까지 해낸 경험'],
    ['문항 베낌(조금 붙임)', '학급에서 맡은 일을 끝까지 해낸 경험을 적어 주세요 네'],
    ['없음', '없음'],
    ['딱히 없음', '딱히 없는 것 같아요'],
    ['모름', '잘 모르겠어요'],
    ['기억 안 남', '기억이 잘 안 나요'],
    ['빈말', '열심히 했다'],
    ['빈말(끝말)', '열심히 했던 것 같아요.'],
    ['빈말(꾸밈)', '그냥 최선을 다했습니다'],
    ['빈말(느낌)', '재미있었어요!'],
  ])('무성의함: %s', (_n, t) => expect(low(t)).toBe(true));

  it('여러 칸에 같은 답을 복사하면 무성의함', () => {
    const copy = '쉬는 시간마다 칠판을 닦고 분필을 채움.';
    expect(low(copy, ['다른 답', copy])).toBe(true);
    expect(low(copy, ['다른 답'])).toBe(false);
  });

  it.each([
    '1년 동안 우유 당번을 맡아 매일 아침 우유를 나눔.',
    '열심히 노력해서 반장 역할을 끝까지 맡아 회의를 이끎.',
    '쉬는 시간마다 칠판을 닦고 분필을 채움.',
    '모둠 발표 자료를 사흘 동안 고쳐 씀.',
    '체육 행사 때 줄다리기 응원 구호를 정함.',
    '친구가 없는 자리를 대신 맡아 청소함.',
  ])('무성의하지 않음: %s', (t) => expect(low(t)).toBe(false));
});

describe('thinStudent 근거 부족', () => {
  const a = (text: string) => ({ question: Q, text });
  it(`쓸 만한 답이 ${THIN_MIN_ANSWERS}칸보다 적으면 근거 부족`, () => {
    expect(thinStudent([a('1년 동안 우유 당번을 맡아 매일 아침 우유를 나눔.'), a('없음'), a('ㅋㅋ')])).toBe(true);
    expect(thinStudent([])).toBe(true);
  });
  it(`쓸 만한 답의 글자 수가 ${THIN_MIN_CHARS}자보다 적으면 근거 부족`, () => {
    expect(thinStudent([a('칠판을 매일 닦음.'), a('우유를 나눠 줌.')])).toBe(true);
  });
  it('쓸 만한 답이 두 칸 이상이고 충분히 길면 근거 부족이 아님', () => {
    expect(thinStudent([a('1년 동안 우유 당번을 맡아 매일 아침 우유를 나눔.'), a('쉬는 시간마다 칠판을 닦고 분필을 채움.'), a('없음')])).toBe(false);
  });
  it('AI가 고른 칸도 무성의한 답으로 셈', () => {
    const xs = [a('1년 동안 우유 당번을 맡아 매일 아침 우유를 나눔.'), a('쉬는 시간마다 칠판을 닦고 분필을 채움.')];
    expect(thinStudent(xs, new Set([1]))).toBe(true);
  });
});

describe('lowEffortIds: 규칙 + AI 판정', () => {
  const answers = [
    { id: 'q1', question: Q, text: '1년 동안 우유 당번을 맡아 매일 아침 우유를 나눔.' },
    { id: 'q2', question: Q, text: '오늘 점심 메뉴가 맛있어서 기분이 좋았다고 함.' },
    { id: 'q3', question: Q, text: 'ㅋㅋ' },
  ];
  const ai = (reply: string | Error): { call: AiCall; users: string[] } => {
    const users: string[] = [];
    return {
      users,
      call: async (req) => {
        users.push(req.user);
        if (reply instanceof Error) throw reply;
        return reply;
      },
    };
  };

  it('규칙에 AI가 고른 번호를 더함. 규칙으로 잡은 칸은 묻지 않음', async () => {
    const x = ai('{"low":["q2","q9"]}');
    expect([...(await lowEffortIds(answers, x.call))].sort()).toEqual(['q2', 'q3']);
    expect(x.users[0]).toContain('[q2]');
    expect(x.users[0]).not.toContain('[q3]');
  });
  it.each([['오류', new Error('끊김')], ['깨진 답', '모르겠음'], ['모양이 다름', '{"low":"q2"}']])('AI가 %s이면 규칙 결과만 씀', async (_n, reply) => {
    expect([...(await lowEffortIds(answers, ai(reply).call))]).toEqual(['q3']);
  });
  it('AI 없이 부르면 규칙 결과만', async () => {
    expect([...(await lowEffortIds(answers))]).toEqual(['q3']);
  });
});
