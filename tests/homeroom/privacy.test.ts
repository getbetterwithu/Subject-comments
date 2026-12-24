// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { checkDraft, FACT_NOTE, maskNames, prepareForAi, renameEvents, type Draft, type DraftContext, type NameDecision, type PrepareInput, type Student } from '../../src/homeroom';

// 모두 지어낸 이름과 학번
const roster: Student[] = [
  { id: 'a', name: '강민준', studentNo: '20301' },
  { id: 'b', name: '윤서연', studentNo: '20302' },
  { id: 'c', name: '한지우' },
  { id: 'd', name: '남궁솔' },
  { id: 'e', name: '남궁다현' },
  { id: 'f', name: '이준' },
];
const mask = (text: string, decisions?: NameDecision[], selfId = 'a') => maskNames(text, { roster, selfId, decisions });
/** 짐작 모드: 평범한 낱말까지 이름으로 의심함. 초안 검사(C06)에서만 씀 */
const guess = (text: string, decisions?: NameDecision[], selfId = 'a') => maskNames(text, { roster, selfId, decisions, guess: true });

describe('N01 명단 이름은 자동으로 지움', () => {
  it.each([
    ['서연이에게 노트를 빌려줌', '친구에게 노트를 빌려줌'],
    ['윤서연은 발표하고 나는 기록함', '친구는 발표하고 나는 기록함'],
    ['윤 서연과 함께 청소함', '친구와 함께 청소함'],
    ['서연이 발표함', '친구가 발표함'],
    ['서연이가 넘어져 일으켜 줌', '친구가 넘어져 일으켜 줌'],
    ['서연이랑 다현이랑 연습함', '친구랑 친구랑 연습함'],
    ['친구 서연이를 도움', '친구를 도움'],
    ['다현 선배가 알려 줌', '선배가 알려 줌'],
    ['다현이 누나에게 배움', '선배에게 배움'],
    ['남궁다현, 윤서연을 도움', '친구, 친구를 도움'],
    ['학번 20302 윤서연을 도움', '친구를 도움'],
  ])('%s', (from, to) => {
    const r = mask(from);
    expect(r.text).toBe(to);
    expect(r.suspects).toEqual([]);
    expect(r.masks.every((m) => m.rule === 'N01')).toBe(true);
  });

  it('본인 이름은 빼고, 빼면 뜻이 바뀌는 자리는 「본인」으로 둠', () => {
    expect(mask('강민준은 칠판을 닦음').text).toBe('칠판을 닦음');
    expect(mask('친구가 민준이에게 노트를 빌려줌').text).toBe('친구가 본인에게 노트를 빌려줌');
    expect(mask('서연이가 민준이와 청소함').text).toBe('친구가 본인과 청소함');
  });

  it('이름이 없으면 글을 그대로 둠', () => {
    const t = '  모둠에서  역할을 나눔. ';
    expect(mask(t)).toEqual({ text: t, masks: [], suspects: [], kept: [] });
  });

  it('위치는 처음 글 기준', () => {
    const t = '어제 서연이가 옴';
    const [m] = mask(t).masks;
    expect(t.slice(m!.start, m!.end)).toBe('서연이가');
  });
});

// 소유자 지시(2026-12-22): 이름 가림은 짐작이 아니라 반 명단 대조로 함. 평범한 낱말은 묻지 않고, 명단 밖 성+이름 꼴만 참고로 보임
describe('기본 가림: 명단 대조', () => {
  it.each([
    ['친구가 민준이에게 빌려줌', '본인에게'],
    ['서연이랑 청소함', '친구랑 청소함'],
    ['한지우와 발표함', '친구와 발표함'],
    ['준이가 옴', '친구가 옴'],
    ['우리반윤서연네 모둠', '우리반친구네 모둠'],
  ])('명단 이름은 경계가 흐려도 묻지 않고 가림: %s', (t, part) => {
    const r = mask(t);
    expect(r.suspects).toEqual([]);
    expect(r.text).toContain(part);
    expect(r.text).not.toMatch(/민준|서연|지우|준이/);
  });

  it.each(['배경지를 칠함', '조금만 기다려 달라고 함', '같이 쓰자는 말을 함', '글꼴과 색을 정함', '라벨과 상자를 붙임', '기다린 친구에게 사과함', '신기한 실험을 함', '이해하는 중', '정리하는 중'])(
    '평범한 낱말은 이름으로 묻지 않음: %s',
    (t) => expect(mask(t)).toMatchObject({ text: t, masks: [], suspects: [] }),
  );

  it.each(['태윤이랑 청소함', '민수와 같이 달림', 'James에게 물어봄', '규리 쪽 말도 들음'])('명단 밖 이름만 있는 말은 묻지도 가리지도 않음: %s', (t) => {
    expect(mask(t)).toMatchObject({ text: t, masks: [], suspects: [] });
  });

  it.each<[string, string, string]>([
    ['김태윤은 발표함', '김태윤은', '친구는 발표함'],
    ['박서연이랑 달림', '박서연이랑', '친구랑 달림'],
    ['어제 이민지와 청소함', '이민지와', '어제 친구와 청소함'],
    ['최하은 도와줌', '최하은', '친구 도와줌'],
    ['박도윤 선생님께 여쭘', '박도윤 선생님께', '선생님께 여쭘'],
  ])('명단 밖 성+이름은 참고로만 보이고, 고르면 가림: %s', (t, suspect, after) => {
    const r = mask(t);
    expect(r).toMatchObject({ text: t, masks: [] });
    expect(r.suspects.map((x) => x.text)).toEqual([suspect]);
    expect(mask(t, [{ text: suspect, action: 'mask' }]).text).toBe(after);
    expect(mask(t, [{ text: suspect, action: 'not-name' }]).kept.map((x) => x.text)).toEqual([suspect]);
  });

  it('흔한 낱말과 같은 명단 이름도 묻지 않고 가림(알려진 한계: 같은 꼴의 낱말도 함께 가려짐)', () => {
    expect(mask('한지우와 지우랑 청소함')).toMatchObject({ text: '친구와 친구랑 청소함', suspects: [] });
    expect(mask('칠판을 지우는 일을 맡음')).toMatchObject({ text: '칠판을 친구는 일을 맡음', suspects: [] });
    expect(mask('칠판 지우기를 맡음')).toMatchObject({ text: '칠판 지우기를 맡음', masks: [] });
  });

  it.each<[string, string]>([
    ['010-1234-5678로 연락함', '전화번호로 연락함'],
    ['번호 01012345678을 적음', '번호 전화번호를 적음'],
    ['02-123-4567에 전화함', '전화번호에 전화함'],
    ['학번 415와 청소함', '와 청소함'],
  ])('전화번호와 명단 밖 학번은 묻지 않고 가림: %s', (t, after) => {
    const r = mask(t);
    expect(r.suspects).toEqual([]);
    expect(r.text).toBe(after);
  });
  it.each(['3월 12일에 청소함', '2026. 12. 3 봉사함', '12,000원을 모금함'])('보통 수는 전화번호로 보지 않음: %s', (t) => expect(mask(t)).toMatchObject({ text: t, masks: [] }));
});

describe('행사 이름 바꾸기', () => {
  it.each([
    ['체육대회 때 응원 구호를 정함', '체육 행사 때 응원 구호를 정함'],
    ['합창대회에서 반주함', '합창 행사에서 반주함'],
    ['교내 말하기 대회를 준비함', '교내 말하기 행사를 준비함'],
    ['노래 경연대회에 나감', '노래 행사에 나감'],
    ['대회 준비를 도움', '행사 준비를 도움'],
    ['체육대회장 청소를 함', '체육 행사장 청소를 함'],
    ['대회의실을 정리함', '대회의실을 정리함'],
  ])('%s', (from, to) => expect(renameEvents(from)).toBe(to));
  it('수상·순위는 바꾸지 않고 남겨 AI가 빼게 함', () => {
    expect(renameEvents('체육대회에서 1등을 하고 금상을 받음')).toBe('체육 행사에서 1등을 하고 금상을 받음');
  });
});

describe('짐작 모드(초안 검사): 담임이 정할 때까지 남겨 둠', () => {
  it.each([
    ['태윤이에게 노트를 빌려줌', '태윤이에게', '친구에게'],
    ['태윤이가 넘어짐', '태윤이가', '친구가'],
    ['지훈 선배가 도와줌', '지훈 선배가', '선배가'],
    ['박도윤과 함께 청소함', '박도윤과', '친구와'],
    ['박도윤 선생님께 여쭘', '박도윤 선생님께', '선생님께'],
    // 흔한 낱말과 같은 명단 이름, 한 글자 이름, 다른 글자와 붙은 이름
    ['칠판을 지우는 일을 맡음', '지우는', '친구는'],
    ['준이가 옴', '준이가', '친구가'],
    ['우리반윤서연네 모둠', '윤서연', '친구'],
    // 명단에 없는 이름에 조사만 붙은 꼴
    ['태윤과 청소함', '태윤과', '친구와'],
    ['태윤은 청소를 도와줌', '태윤은', '친구는'],
    ['김태윤은 발표함', '김태윤은', '친구는'],
    ['민수와 같이 달림', '민수와', '친구와'],
    ['태윤을 도와줌', '태윤을', '친구를'],
    ['선우는 발표함', '선우는', '친구는'],
    ['슬기와 달림', '슬기와', '친구와'],
    ['James에게 물어봄', 'James에게', '친구에게'],
    ['minsu랑 달림', 'minsu랑', '친구랑'],
    ['James는 발표함', 'James는', '친구는'],
    // 비교하는 말, 부르는 말, 조사 없는 이름
    ['은서보다 일찍 옴', '은서보다', '친구보다'],
    ['채원아 고마워', '채원아', '친구야'],
    ['세아야 고마워', '세아야', '친구야'],
    ['태오 몫까지 옮김', '태오', '친구'],
    ['선율, 다른 친구와 꾸밈', '선율', '친구'],
    ['태윤 도와줌', '태윤', '친구'],
    // 명단의 한 글자 이름
    ['준과 청소함', '준과', '친구와'],
    ['준은 발표함', '준은', '친구는'],
    ['준에게 빌려줌', '준에게', '친구에게'],
    // 명단에 없는 학번
    ['학번 415와 청소함', '학번 415', ''],
  ])('%s', (text, suspect, replacement) => {
    const r = guess(text);
    expect(r.text).toBe(text);
    expect(r.suspects.map((s) => [s.text, s.replacement])).toEqual([[suspect, replacement]]);
    expect(guess(text, [{ text: suspect, action: 'not-name' }])).toMatchObject({ text, suspects: [] });
    const masked = guess(text, [{ text: suspect, action: 'mask' }]);
    expect(masked.suspects).toEqual([]);
    expect(masked.text).toBe(text.replace(suspect, replacement));
  });

  it('본인과 이름이 같은 친구가 있으면 묻고, 성까지 쓰면 구별함', () => {
    const r2 = [...roster, { id: 'g', name: '오민준' }];
    expect(maskNames('민준이가 옴', { roster: r2, selfId: 'a', guess: true }).suspects).toHaveLength(1);
    expect(maskNames('오민준이 강민준을 도움', { roster: r2, selfId: 'a' }).text).toBe('친구가 본인을 도움');
  });

  it.each([
    '친구에게 설명함', '모둠원에게 알림', '급우에게 알려 줌', '동아리 선배에게 물어봄', '학년 후배에게 알려 줌', '종이를 나눠 줌',
    '설명을 차분히 하는 편이라는 것을 알게 됨', '길을 잃은 후배를 데려다줌', '넘어진 후배를 도움', '조용한 선생님께 여쭘', '먼저 후배를 챙김', '붙잡아 줌', '끝내야 함', '조용한 곳', '사정은 모름',
    '오늘은 결과는 처음과 다름', '숙제는 모둠과 정리하는 중', '맡은 일은 끝남', 'AI에게 물어봄', '노트를 빌려 준 친구', '준비는 끝남', '301쪽을 읽음', '이해하는 중',
    '사이가 좋아짐', '담임 선생님께 알림', '체육 선생님께 여쭘', '지우개를 빌려줌', '칠판을 지우고 정리함', '1년 동안 20명이 함께함',
  ])('이름이 아님: %s', (t) => expect(guess(t).suspects).toEqual([]));

  it('알려진 한계: 이름에 드물게 쓰는 글자는 조사가 없으면 찾지 못함', () => {
    expect(guess('연두 도와줌').suspects).toEqual([]);
  });
});

it('「걔」 앞의 이름은 「걔」까지 함께 지움', () => {
  const t = '민재 걔가 못 한 상자까지 끝냄';
  expect(guess(t).suspects.map((s) => s.text)).toEqual(['민재']);
  expect(guess(t, [{ text: '민재', action: 'mask' }]).text).toBe('친구가 못 한 상자까지 끝냄');
  expect(guess('서연 걔를 도움').text).toBe('친구를 도움');
});

describe('이름 뒤에 무엇이 붙어도 새지 않음', () => {
  const chains = ['네', '네까지', '만큼', '만큼은', '한테만', '한테서도', '에게서는', '더러', '마저', '밖에', '처럼만', '하고도', '보다는', '까지도', '께', '도', '에게만은'];
  // 받침이 있는 이름과 없는 이름. 뒤의 「이」는 부를 때 붙는 말
  const forms = (closed: string, open: string): string[] => [
    ...chains.flatMap((c) => [`${open}${c}`, `${closed}이${c}`]),
    ...['이랑은', '이라는', '이라고', '이나', '이었음', '만큼은', '아'].map((c) => closed + c),
    ...['랑은', '라는', '라고', '나', '였음', '야'].map((c) => open + c),
  ];
  it.each(forms('승헌', '하늬'))('명단 이름 %s', (t) => {
    const r = maskNames(`어제 ${t} 말함`, { roster: [{ id: 'b', name: '국승헌' }, { id: 'c', name: '봉하늬' }], selfId: 'a' });
    expect(r.suspects).toEqual([]);
    expect(r.text).toMatch(/^어제 친구/);
    expect(r.text).not.toMatch(/승헌|하늬/);
  });
  it.each(forms('채윤', '승우'))('명단 밖 이름 %s', (t) => {
    const s = guess(`어제 ${t} 말함`).suspects;
    expect(s.map((x) => x.text)).toEqual([t]);
    expect(s[0]!.replacement).toMatch(/^친구/);
  });
  it('명단 이름에 모르는 말이 붙으면 담임에게 물음', () => {
    expect(guess('서연표 김밥을 나눔').suspects.map((s) => s.text)).toEqual(['서연']);
  });
});

describe('조사로 찾을 수 없는 이름', () => {
  it.each([
    ['해인이라는 친구와 잼', '해인이라는', '친구와 잼'],
    ['초록이라는 후배에게 알려 줌', '초록이라는', '친구라는 후배에게 알려 줌'],
    ['혁이가 나옴', '혁이가', '친구가 나옴'],
    ['솔이네 모둠', '솔이네', '친구네 모둠'],
    ['혁 옆에 앉음', '혁', '친구 옆에 앉음'],
    ['다빈 씨라고 부름', '다빈', '친구라고 부름'],
    ['Sophia 옆에서 도움', 'Sophia', '친구 옆에서 도움'],
    ['emma네 모둠', 'emma네', '친구네 모둠'],
    ['MINJI 자리로 감', 'MINJI', '친구 자리로 감'],
    ['짝(별명: 번개)과 달림', '(별명: 번개)', '짝과 달림'],
    ['번개라고 불리는 친구를 도움', '번개라고', '친구라고 불리는 친구를 도움'],
    ['별명이 감자였던 친구를 도움', '별명이 감자', '별명은 (지움)였던 친구를 도움'],
  ])('%s', (text, suspect, after) => {
    expect(guess(text).suspects.map((s) => s.text)).toEqual([suspect]);
    expect(guess(text, [{ text: suspect, action: 'mask' }]).text).toBe(after);
  });
  it.each([
    'PPT를 만들고 UCC를 찍음', '같은 반이라는 생각으로 도움', '꿈이라는 주제로 씀', '별명을 부르지 않기로 함', '종이로 상자를 만들고 높이를 잼', '남에게 알기 쉽게 설명함',
    '씨앗을 심음', '날씨가 추운 날에도 나옴', '빈 상자를 치움', '회장 겸 서기를 맡음', '의자를 세우며 정리함', '차례를 지키며 기다림', '한 줄로 서서 이동함',
  ])('이름이 아님: %s', (t) => expect(guess(t).suspects).toEqual([]));
});

describe('짧은 학번', () => {
  const r = [{ id: 'a', name: '강민준', studentNo: '301' }, { id: 'b', name: '윤서연', studentNo: '302' }, { id: 'c', name: '오하람', studentNo: '05' }, { id: 'd', name: '표은결', studentNo: '12' }, { id: 'e', name: '방도윤', studentNo: '3' }];
  const run = (t: string, selfId = '') => maskNames(t, { roster: r, selfId });
  const runGuess = (t: string) => maskNames(t, { roster: r, selfId: '', guess: true });
  it.each([
    ['학번 301 학생이 도움, 301쪽을 읽음', '학생이 도움, 301쪽을 읽음'],
    ['301에게 공책을 빌려줌', '친구에게 공책을 빌려줌'],
    ['302번 친구와 청소함', '친구와 청소함'],
    ['표은결(12)과 청소함', '친구와 청소함'],
  ])('분명하면 바로 지움: %s', (t, after) => expect(run(t)).toMatchObject({ text: after, suspects: [] }));
  it.each<[string, string[]]>([
    ['301이 다쳐서 보건실에 같이 감', ['301이']], ['301, 302와 청소함', ['301', '302와']], ['301,302와 청소함', ['301', '302와']], ['12번을 도와줌', ['12번을']], ['12번 도와줌', ['12번']],
    ['3번 친구에게 사과함', ['3번 친구']], ['5번이랑 발표함', ['5번이랑']], ['같은 모둠 12 도와줌', ['12']], ['3-12번 친구를 도움', ['12번 친구']], ['도와준 친구는 12.', ['12']], ['친구(12번)를 도움', ['12번']], ['3번 도와줌', ['3번']],
  ])('경계가 흐린 학번도 기본으로 가림(짐작 모드에서는 물음): %s', (t, asked) => {
    // 소유자 지시(2026-12-22): 학번 같은 식별 정보는 묻지 않고 막음
    expect(run(t).suspects).toEqual([]);
    expect(run(t).text).not.toMatch(/301|302|12|[35]번/);
    expect(runGuess(t)).toMatchObject({ text: t, kept: [] });
    expect(runGuess(t).suspects.map((s) => s.text)).toEqual(asked);
    const cleared = maskNames(t, { roster: r, selfId: '', guess: true, decisions: asked.map((text) => ({ text, action: 'mask' })) });
    expect(cleared.suspects).toEqual([]);
    expect(cleared.text).not.toMatch(/301|302|12|[35]번/);
  });
  it('본인 학번은 친구로 바꾸지 않음', () => expect(maskNames('12는 청소를 함', { roster: r, selfId: 'd', decisions: [{ text: '12는', action: 'mask' }] }).text).toBe('청소를 함'));
  it.each([
    '1. 청소함 2. 발표함 3. 정리함', '3월 12일에 청소함', '12월에 3시간 동안 12명이 함께함', '3개를 옮김', '2026. 12. 3 봉사함', '12/3에 봉사함', '5킬로미터를 달림', '3~5명이 모임', '12:05에 옴', '3,000원을 모금함', '12,000원을 모금함', '3.5점', '5 대 3으로 이김',
    '3번째로 발표함', '12번 문제를 설명함', '3 시간 동안 함', '12 월에 함', '36도까지 오름', '5만 원을 모금함', '코로나19로 쉼', '수학3 문제를 품', 'A3 종이를 나눔', '1. 청소함\n3. 발표함', '3) 칠판을 지움', '3학년 5반 앞을 청소함', '3번째 줄 301호', '12%를 채움', '302쪽까지 읽음', '3주 동안 5회 참여함',
  ])('보통 수는 묻지도 지우지도 않음: %s', (t) => expect(run(t)).toMatchObject({ text: t, masks: [], suspects: [] }));
});

describe('메일 주소', () => {
  it.each([
    ['k1@example.com으로 자료를 보내 줌', '메일 주소로 자료를 보내 줌'],
    ['메일 주소는 a.b-c_d+1@mail.example.co.kr', '메일 주소'],
    ['친구 메일 minsu99@example.com에 답함', '친구 메일 주소에 답함'],
    ['민수@example.com을 적음', '메일 주소를 적음'],
    ['k1 @ example.com을 적음', '메일 주소를 적음'],
    ['k1＠example．com을 적음', '메일 주소를 적음'],
    ['minsu골뱅이네이버닷컴으로 보냄', '메일 주소로 보냄'],
    ['minsu 골뱅이 naver 점 com으로 보냄', '메일 주소로 보냄'],
    ['k1@naver에 보냄', '메일 주소에 보냄'],
  ])('이름 아님을 눌러도 지움: %s', (t, after) => {
    const asked = ['k1', 'k1@example.com', 'k1@example.com으로', 'minsu', 'minsu99@example.com', 'example', 'naver', 'com'].map((text) => ({ text, action: 'not-name' as const }));
    expect(mask(t).text).toBe(after);
    expect(mask(t, asked)).toMatchObject({ text: after, suspects: [], kept: [] });
  });
  it.each(['3개@500원에 팖', '급식에 골뱅이 무침이 나옴', '친구와 점심을 먹음'])('메일이 아님: %s', (t) => expect(mask(t)).toMatchObject({ text: t, masks: [] }));
});

it('「이름 아님」으로 남긴 말을 다시 알려 줌', () => {
  const r = guess('태윤이에게 빌려줌', [{ text: '태윤이에게', action: 'not-name' }]);
  expect(r.kept.map((s) => s.text)).toEqual(['태윤이에게']);
});

describe('prepareForAi 보내기 전 단계', () => {
  const base = { roster, selfId: 'a' };
  /** 담임이 나갈 글을 읽고 확인까지 한 결과 */
  const confirmed = (input: PrepareInput) => prepareForAi({ ...input, confirmedReadKey: prepareForAi(input).readKey });
  const item = (id: string, text: string, selected = true, decisions?: NameDecision[]) => ({ id, text, selected, decisions });

  it('이름을 지운 글만 나가고 고르지 않은 칸은 나가지 않음', () => {
    const r = confirmed({ ...base, items: [item('q1', '서연이에게 노트를 빌려줌.'), item('q2', '포스터를 그림.', false)], memos: [{ id: 'M1', text: '강민준은 칠판을 닦음.' }] });
    expect(r.notReady).toEqual([]);
    expect(r.send).toEqual({ sources: [{ id: 'q1', text: '친구에게 노트를 빌려줌.' }, { id: 'M1', text: '칠판을 닦음.' }], request: '' });
    expect(r.items.every((x) => x.recommendable)).toBe(true);
  });

  // 소유자 지시(2026-12-22): 금지어가 든 칸은 막지 않고 AI가 표현만 바꿔 살림. 개인 사정이 적힌 칸만 보내지 않되 다음 단계는 막지 않음
  it('대회 이야기는 막지 않고 행사 이름만 바꿔 보내고, 개인 사정이 적힌 칸은 빼고 보냄', () => {
    const items = [item('q1', '포스터를 그림.'), item('q2', '합창대회에서 반주함.'), item('q3', '우울증 약을 먹음.')];
    const r = confirmed({ ...base, items });
    expect(r.notReady).toEqual([]);
    expect(r.send?.sources).toEqual([{ id: 'q1', text: '포스터를 그림.' }, { id: 'q2', text: '합창 행사에서 반주함.' }]);
    expect(r.items[1]).toMatchObject({ locked: false, selected: true, recommendable: true, findings: [] });
    expect(r.items[2]).toMatchObject({ locked: true, selected: false, recommendable: false });
  });

  it('수상·순위·성적은 칸을 막지 않고 AI가 빼고 쓴다고 알림', () => {
    const r = confirmed({ ...base, items: [item('q1', '체육대회 계주에서 우리 반이 1등을 함.'), item('q2', '교내 대회에서 입상함.')] });
    expect(r.notReady).toEqual([]);
    expect(r.send?.sources.map((x) => x.text)).toEqual(['체육 행사 계주에서 우리 반이 1등을 함.', '교내 행사에서 입상함.']);
    for (const x of r.items) {
      expect(x.locked).toBe(false);
      expect(x.findings.length).toBeGreaterThan(0);
      expect(x.findings.every((f) => f.level === 'warn' && f.reason === FACT_NOTE)).toBe(true);
    }
  });

  it('메모와 추가 요청에도 같은 검사를 함. 요청의 개인 사정만 막고, 명단 밖 이름은 막지 않음', () => {
    expect(confirmed({ ...base, items: [], memos: [{ id: 'M1', text: '우울증 약을 먹음.' }] }).send).toBeNull();
    const ask = (text: string) => confirmed({ ...base, items: [item('q1', '포스터를 그림.')], request: { text } });
    expect(ask('우울증 이야기를 넣어 줘').notReady).toEqual(['blocked']);
    expect(ask('태윤이에게 한 일을 앞에').notReady).toEqual([]);
    expect(ask('서연이를 도운 일을 앞에').send?.request).toBe('친구를 도운 일을 앞에');
  });

  it('명단 밖 성+이름은 참고로만 보이고 막지 않음. 담임이 「가리기」를 고르면 가림', () => {
    const t = '김태윤과 청소함.';
    const r = confirmed({ ...base, items: [item('q1', t)] });
    expect(r.notReady).toEqual([]);
    expect(r.items[0]!.suspects.map((x) => x.text)).toEqual(['김태윤과']);
    expect(r.send?.sources[0]?.text).toBe(t);
    const masked = confirmed({ ...base, items: [item('q1', t, true, [{ text: '김태윤과', action: 'mask' }])] });
    expect(masked.send?.sources[0]?.text).toBe('친구와 청소함.');
  });

  it('「막힌 이야기와 관련 없음」 관문(W11)이 없음: 다른 칸에 개인 사정이 있어도 나머지 칸은 그대로 보내고 추천함', () => {
    const r = confirmed({
      ...base,
      items: [item('q1', '우울증 약을 먹음.', false), item('q8', '내 상태를 숨기지 않고 도움을 청함.'), item('q9', '')],
      memos: [{ id: 'M1', text: '칠판을 닦음.' }],
    });
    const rules = Object.fromEntries(r.items.map((x) => [x.id, [...new Set(x.findings.map((f) => f.rule))]]));
    expect(rules).toEqual({ q1: ['B08'], q8: [], q9: [], M1: [] });
    expect(r.items.filter((x) => x.recommendable).map((x) => x.id)).toEqual(['q8', 'M1']);
    expect(r.items.every((x) => x.relatedKey === null && !x.relatedRequired)).toBe(true);
    expect(r.notReady).toEqual([]);
    expect(r.send?.sources.map((x) => x.id)).toEqual(['q8', 'M1']);
  });

  it('W11: 번지는 규칙이 아니면 다른 칸을 건드리지 않음', () => {
    const r = confirmed({ ...base, items: [item('q1', '토익 책을 풂.', false), item('q2', '포스터를 그림.')] });
    expect(r.items[1]!.findings).toEqual([]);
  });

  it('고른 것이 없거나 빈칸이면 보내지 않음', () => {
    expect(confirmed({ ...base, items: [item('q1', '  ')] }).notReady).toEqual(['nothing-selected']);
  });

  it.each(['Q5', 'q14', 'q0', 'free'])('근거 번호 %s는 받지 않음', (id) => {
    expect(() => confirmed({ ...base, items: [item(id, '포스터를 그림.')] })).toThrow('근거 번호');
  });
  it('근거 번호가 겹치면 받지 않음', () => {
    expect(() => confirmed({ ...base, items: [item('q1', '가'), item('q1', '나')] })).toThrow('겹침');
  });

  describe('담임이 읽고 확인', () => {
    const input = (over: Partial<PrepareInput> = {}): PrepareInput => ({
      ...base, items: [item('q1', '서연이에게 노트를 빌려줌.'), item('q2', '포스터를 그림.', false)], memos: [{ id: 'M1', text: '칠판을 닦음.' }], request: { text: '짧게' }, ...over,
    });
    const key = prepareForAi(input()).readKey;

    it('걸린 것이 하나도 없어도 확인 전에는 보내지 않고, 나갈 글 전체를 보여 줌', () => {
      const r = prepareForAi(input());
      expect(r.items.every((x) => !x.suspects.length && !x.findings.length)).toBe(true);
      expect(r.notReady).toEqual(['read-check']);
      expect(r.send).toBeNull();
      expect(r.preview).toEqual({ sources: [{ id: 'q1', text: '친구에게 노트를 빌려줌.' }, { id: 'M1', text: '칠판을 닦음.' }], request: '짧게' });
    });
    it('확인하면 보여 준 글 그대로 보냄', () => {
      const r = prepareForAi(input({ confirmedReadKey: key }));
      expect(r.notReady).toEqual([]);
      expect(r.send).toEqual(r.preview);
    });
    it.each<[string, Partial<PrepareInput>]>([
      ['고른 칸의 글', { items: [item('q1', '서연이에게 노트를 빌려줌')] }],
      ['고른 칸', { items: [item('q1', '서연이에게 노트를 빌려줌.'), item('q2', '포스터를 그림.')] }],
      ['메모', { memos: [{ id: 'M1', text: '칠판을  닦음.' }] }],
      ['메모를 뺌', { memos: [] }],
      ['추가 요청', { request: { text: '길게' } }],
      ['다른 학생', { selfId: 'c' }],
    ])('바뀌면 확인이 풀림: %s', (_n, over) => {
      const r = prepareForAi(input({ ...over, confirmedReadKey: key }));
      expect(r.notReady).toEqual(['read-check']);
      expect(r.send).toBeNull();
    });
    it('이름 결정으로 나갈 글이 바뀌어도 풀림', () => {
      const run = (action: NameDecision['action'], confirmedReadKey?: string | null) =>
        prepareForAi({ ...base, items: [item('q1', '김태윤과 청소함.', true, [{ text: '김태윤과', action }])], confirmedReadKey });
      expect(run('mask', run('not-name').readKey).send).toBeNull();
      expect(run('mask', run('mask').readKey).send?.sources[0]?.text).toBe('친구와 청소함.');
    });
    it('고르지 않은 칸은 나가지 않으므로 바뀌어도 풀리지 않음', () => {
      expect(prepareForAi(input({ items: [item('q1', '서연이에게 노트를 빌려줌.'), item('q2', '다른 글.', false)], confirmedReadKey: key })).send).not.toBeNull();
    });
    it('확인해도 요청의 개인 사정은 그대로 막고, 이름 후보는 막지 않음', () => {
      expect(confirmed(input({ request: { text: '우울증 이야기를 넣어 줘' } })).notReady).toEqual(['blocked']);
      expect(confirmed(input({ request: { text: '규리 쪽 말을 앞에' } })).notReady).toEqual([]);
    });
    it.each([undefined, null, '', 'null'])('빈 열쇠 %s로는 풀리지 않음', (k) => expect(prepareForAi(input({ confirmedReadKey: k })).send).toBeNull());
  });
});

describe('반이나 「쪽」 앞의 이름', () => {
  it.each([
    ['자료 찾기를 맡아 보미(5반)가 빌려준 지도책을 씀.', '보미(5반)가', '자료 찾기를 맡아 친구가 빌려준 지도책을 씀.'],
    ['발표 순서로 다툴 때 규리 쪽 말도 들음.', '규리', '발표 순서로 다툴 때 친구 쪽 말도 들음.'],
    ['다미 (2학년 3반)와 청소함.', '다미 (2학년 3반)와', '친구와 청소함.'],
    ['두나(옆 반)에게 알려 줌.', '두나(옆 반)에게', '친구에게 알려 줌.'],
    ['박초롬(2-3)이 도와줌.', '박초롬(2-3)이', '친구가 도와줌.'],
    ['준(5반)이 도와줌.', '준(5반)이', '친구가 도와줌.'],
    ['라엘 쪽이 먼저 냄.', '라엘', '친구 쪽이 먼저 냄.'],
    ['두나쪽 의견을 적음.', '두나', '친구쪽 의견을 적음.'],
  ])('%s', (t, suspect, after) => {
    expect(guess(t).suspects.map((s) => s.text)).toEqual([suspect]);
    expect(guess(t, [{ text: suspect, action: 'mask' }]).text).toBe(after);
    // 기본 가림(명단 대조)은 짐작을 하지 않으므로 다음 단계를 막지 않음
    const input: PrepareInput = { roster, selfId: 'a', items: [{ id: 'q1', text: t, selected: true }] };
    expect(prepareForAi({ ...input, confirmedReadKey: prepareForAi(input).readKey }).send).not.toBeNull();
  });
  it.each([
    '창문 쪽을 닦음', '오른쪽으로 옮김', '반대쪽 의견도 적음', '한쪽 구석을 쓺', '이쪽저쪽을 살핌', '찬성 쪽 의견을 적음', '약한 쪽을 도움', '발표하는 쪽을 봄', '책 열 쪽을 읽음', '매일 다섯 쪽씩 읽음', '교과서 20쪽을 풂', '복도 쪽 창틀을 닦음', '양쪽 말을 차례로 들음', '뒷문 쪽 바닥을 쓺',
    '왼쪽과 오른쪽에 섬', '숙제를 미루는 일', '교무실로 찾아와 질문함', '사서라는 직업을 조사함', '친구(5반)와 함께함', '짝(3반)에게 알려 줌', '게시판(2학년 5반)을 꾸밈', '문집(5반)을 만듦', '선생님(5반)께 여쭘',
  ])('이름이 아님: %s', (t) => expect(guess(t).suspects).toEqual([]));
});

it('지운 자리에 「양」이나 띄어 쓴 조사가 남지 않음', () => {
  const after = (t: string, name: string) => guess(t, [{ text: name, action: 'mask' }]).text;
  expect(after('다빈 양과 계산대를 맡음', '다빈')).toBe('친구와 계산대를 맡음');
  expect(after('minsu 와 물을 줌', 'minsu')).toBe('친구와 물을 줌');
});

describe('작업군49: 성 없이 이름만 맞은 낱말 꼴은 기본으로 가리되 담임이 되돌릴 수 있음', () => {
  // 모두 지어낸 이름. 「노을」은 흔한 낱말 목록에 없는 이름
  const klass: Student[] = [
    { id: 'p', name: '변노을' },
    { id: 'q', name: '도하린' },
  ];
  const m = (text: string, decisions?: NameDecision[], selfId = 'q') => maskNames(text, { roster: klass, selfId, decisions });
  it('다른 학생이 쓴 「노을 사진」은 기본으로 가려지고, 되돌릴 수 있는 것으로 표시됨', () => {
    const r = m('노을 사진을 찍어 게시판에 붙임');
    expect(r.text).toBe('친구 사진을 찍어 게시판에 붙임');
    expect(r.masks).toHaveLength(1);
    expect(r.masks[0]).toMatchObject({ held: true });
    expect(r.suspects).toEqual([]);
  });
  it('「그대로 두기」를 고르면 담임이 본 그 글자 「노을」만 그대로 나가고, 조사만 다른 꼴은 따로 정할 때까지 가림', () => {
    const keep: NameDecision[] = [{ text: '노을', action: 'not-name' }];
    expect(m('노을 사진을 찍어 게시판에 붙임', keep)).toMatchObject({ text: '노을 사진을 찍어 게시판에 붙임', masks: [] });
    expect(m('노을 사진을 찍어 게시판에 붙임', keep).kept.map((x) => x.text)).toEqual(['노을']);
    // 수정1(코덱스 검토): 같은 글의 「노을과 함께」 「노을을 도왔음」은 풀리지 않음
    const r = m('노을 사진을 찍고 노을과 함께 청소함. 노을을 도왔음.', keep);
    expect(r.text).toBe('노을 사진을 찍고 친구와 함께 청소함. 친구를 도왔음.');
    expect(r.masks.map((k) => ({ held: k.held, text: '노을 사진을 찍고 노을과 함께 청소함. 노을을 도왔음.'.slice(k.start, k.end) }))).toEqual([
      { held: true, text: '노을과' },
      { held: true, text: '노을을' },
    ]);
    // 그 꼴을 따로 되돌리면 그것만 풀림
    expect(m('저녁 노을을 그림으로 그림', keep).text).toBe('저녁 친구를 그림으로 그림');
    expect(m('저녁 노을을 그림으로 그림', [...keep, { text: '노을을', action: 'not-name' }]).text).toBe('저녁 노을을 그림으로 그림');
  });
  it('초안 이름 검사: 입력에서 되돌린 그 글자 꼴만 통과하고, 다른 꼴이나 부르는 꼴로 나오면 걸림', () => {
    const keep: NameDecision[] = [{ text: '노을', action: 'not-name' }];
    const sources = [{ id: 'q1', text: '노을 사진을 찍어 게시판에 붙임' }];
    const ctx: DraftContext = { sources, remainingBytes: 900, targetMax: 300, roster: klass, selfId: 'q', nameDecisions: keep };
    const d = (text: string): Draft => ({
      status: 'ok', competencies: ['성실·책임'], missing: [], blocked: [], notes: [], conflicts: [],
      sentences: [{ role: 'strength1', text, sources: ['q1'], evidence: [{ source: 'q1', quote: '노을 사진을 찍어 게시판에 붙임' }] }],
    });
    const c06 = (text: string) => checkDraft(d(text), ctx).filter((f) => f.rule === 'C06').map((f) => `${f.level}:${f.text}`);
    expect(c06('노을 사진을 찍어 게시판에 붙이며 학급 일을 챙기는 모습을 보임.')).toEqual([]);
    expect(c06('노을과 함께 사진을 찍어 게시판에 붙이며 학급 일을 챙기는 모습을 보임.')).toEqual(['block:노을과']);
    expect(c06('노을이가 찍은 사진을 게시판에 붙이며 학급 일을 챙기는 모습을 보임.')).toEqual(['block:노을이가']);
  });
  it.each([
    ['변노을과 함께 청소함', '친구와 함께 청소함'],
    ['노을이가 넘어져 일으켜 줌', '친구가 넘어져 일으켜 줌'],
    ['노을이랑 연습함', '친구랑 연습함'],
    ['노을아 고마워', '친구야 고마워'],
    ['노을에게 노트를 빌려줌', '친구에게 노트를 빌려줌'],
    ['노을 선배가 알려 줌', '선배가 알려 줌'],
  ])('성+이름과 사람을 부르는 꼴은 「그대로 두기」를 골라도 계속 가림: %s', (t, after) => {
    const keep: NameDecision[] = [{ text: '노을', action: 'not-name' }, { text: t.split(' ')[0]!, action: 'not-name' }];
    const r = m(t, keep);
    expect(r.text).toBe(after);
    expect(r.masks.every((k) => !k.held)).toBe(true);
  });
  it('AI로 보내는 글(prepareForAi)에도 되돌린 낱말이 원래대로 들어감', () => {
    const input = (decisions: NameDecision[]): PrepareInput => ({
      roster: klass, selfId: 'q', schoolWords: [],
      items: [{ id: 'q1', text: '노을 사진을 찍어 게시판에 붙임', selected: true, decisions }],
    } as never);
    const text = (d: NameDecision[]) => JSON.stringify(prepareForAi(input(d)));
    expect(text([])).toContain('친구 사진을 찍어');
    expect(text([{ text: '노을', action: 'not-name' }])).toContain('노을 사진을 찍어');
  });
});
