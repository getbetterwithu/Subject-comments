// 명단 대조로 AI 초안에 남은 다른 사람 이름 찾기. 지어낸 이름만 씀.
import { describe, it, expect } from 'vitest';
import { findNameLeaks, usedAsPerson, honorificNames } from '../../src/survey';
import type { DetectedSurvey } from '../../src/survey/types';

const det = (names: string[], answers: Record<number, string>[] = []): DetectedSurvey =>
  ({
    columns: [],
    questions: [{ no: 1, col: 2, title: '활동', short: false }],
    students: names.map((name, i) => ({ row: i, studentId: `9910${i + 1}`, name, answers: answers[i] ?? { 1: '실험을 했다' } })),
    missingIdentity: false,
  }) as never;

const ROSTER = det(['가나람', '다라솔', '마바윤', '사하늘']);
const texts = (xs: ReturnType<typeof findNameLeaks>) => xs.map((x) => x.text);

describe('findNameLeaks', () => {
  it('다른 학생의 성명·성 뗀 이름(조사가 붙은 꼴)을 찾음', () => {
    expect(texts(findNameLeaks('다라솔과 함께 실험을 설계함.', ROSTER, { selfRow: 0 }))).toEqual(['다라솔']);
    expect(texts(findNameLeaks('모둠에서 바윤이와 역할을 나눔.', ROSTER, { selfRow: 0 }))).toEqual(['바윤']);
  });

  it('이 학생 본인 이름, 흔한 낱말과 같은 성 뗀 이름은 다른 사람 이름으로 보지 않음', () => {
    expect(findNameLeaks('가나람 학생은 실험을 설계함.', ROSTER, { selfRow: 0 })).toEqual([]);
    // 「사하늘」의 「하늘」은 흔한 낱말
    expect(findNameLeaks('하늘이 맑은 날 그림자 길이를 재어 기록함.', ROSTER, { selfRow: 0 })).toEqual([]);
    expect(findNameLeaks('산화 반응을 관찰하고 원리를 정리함.', ROSTER, { selfRow: 0 })).toEqual([]);
  });

  it('남은 가림 이름표(「학생 B」「인물1」)를 찾음', () => {
    expect(texts(findNameLeaks('학생 B와 함께 발표함. 인물1의 조언을 받음.', ROSTER, { selfRow: 0 }))).toEqual(['학생 B', '인물1']);
  });

  it('명단 밖 이름: 「○○ 선생님」 꼴과 응답에서 친구처럼 부른 성명', () => {
    expect(texts(findNameLeaks('도유진 선생님의 설명을 듣고 질문함.', ROSTER, { selfRow: 0 }))).toEqual(['도유진']);
    const src = ['옆 반 차은별이랑 같이 자료를 찾았다'];
    expect(texts(findNameLeaks('차은별과 자료를 찾아 정리함.', ROSTER, { selfRow: 0, sourceTexts: src }))).toEqual(['차은별']);
    // 응답에 없는 말이면 성처럼 시작해도 잡지 않음
    expect(findNameLeaks('이해도를 높이려고 자료를 찾음.', ROSTER, { selfRow: 0, sourceTexts: src })).toEqual([]);
    // 과목·직함 호칭은 이름이 아님
    expect(honorificNames('과학 선생님과 담임 선생님께 여쭈어 봄')).toEqual([]);
  });

  // 264g: 보안 우선 — 예외 ①(「이」를 뗀 두 글자로 계속 검사)·예외 ②(NAME_FINALS 제거)·명단 밖 성 뗀 이름 검사
  describe('264g 이름 검사 구멍 막기', () => {
    it('1. 받침+「이」로 끝나는 세 글자(김준이·유건이)는 「이」를 뗀 두 글자로 친구 꼬리·선생님 경로 모두 잡음', () => {
      expect(texts(findNameLeaks('김준이와 실험했다.', ROSTER, { selfRow: 0, sourceTexts: ['김준이랑 실험했다'] }))).toEqual(['김준']);
      expect(texts(findNameLeaks('김준이 선생님과 이야기했다.', ROSTER, { selfRow: 0 }))).toEqual(['김준']);
      expect(texts(findNameLeaks('유건이와 함께 조사함.', ROSTER, { selfRow: 0, sourceTexts: ['유건이랑 조사했다'] }))).toEqual(['유건']);
      // 268a: 「이」를 떼어 만든 짐작 후보는 글에서 사람 자리에 쓰였을 때만 잡음. 일반어(문장·배율·주방·사람)는 잡지 않음
      expect(texts(findNameLeaks('근거가 이상한 문장이 몇 개 있음.', ROSTER, { selfRow: 0, sourceTexts: ['문장이랑 주장을 표시했다'] }))).toEqual([]);
      expect(texts(findNameLeaks('관찰 그림에 배율이 빠짐.', ROSTER, { selfRow: 0, sourceTexts: ['배율이랑 세포 이름을 적었다'] }))).toEqual([]);
      expect(texts(findNameLeaks('집 주방이 실험 장소가 됨.', ROSTER, { selfRow: 0, sourceTexts: ['집 주방이랑 수업이 이어졌다'] }))).toEqual([]);
      expect(texts(findNameLeaks('건의문은 읽는 사람이 선생님이나 학교라는 점을 생각해 씀.', ROSTER, { selfRow: 0 }))).toEqual([]);
      expect(texts(findNameLeaks('도유진 선생님의 설명을 듣고 질문함.', ROSTER, { selfRow: 0 }))).toEqual(['도유진']);
    });

    it('2. 받침 제한(NAME_FINALS) 제거로 ㅊ·ㅅ 받침 이름(김한빛·김샛별·김빛나·김꽃님)을 모두 잡음', () => {
      expect(texts(findNameLeaks('김한빛과 조사했다.', ROSTER, { selfRow: 0, sourceTexts: ['김한빛이랑 조사했다'] }))).toContain('김한빛');
      expect(texts(findNameLeaks('김샛별과 발표했다.', ROSTER, { selfRow: 0, sourceTexts: ['김샛별하고 발표했다'] }))).toContain('김샛별');
      expect(texts(findNameLeaks('김한빛 선생님과 조사했다.', ROSTER, { selfRow: 0 }))).toContain('김한빛');
      expect(texts(findNameLeaks('김빛나와 함께함.', ROSTER, { selfRow: 0, sourceTexts: ['김빛나랑 함께함'] }))).toContain('김빛나');
      expect(texts(findNameLeaks('김꽃님과 정리함.', ROSTER, { selfRow: 0, sourceTexts: ['김꽃님이랑 정리함'] }))).toContain('김꽃님');
    });

    it('3. 명단 밖 세 글자 이름의 성 뗀 두 글자(김지민 → 지민)도 잡고, 재검사에서도 잡음', () => {
      const src = ['옆 반 김지민이랑 실험했다'];
      expect(texts(findNameLeaks('김지민은 실험을 도왔다. 지민이가 표를 만들었다.', ROSTER, { selfRow: 0, sourceTexts: src }))).toEqual(['김지민', '지민']);
      // 성명이 빠진 남은 글(지민이만 있음) 재검사에서도 잡힘
      expect(texts(findNameLeaks('지민이가 표를 만들었다.', ROSTER, { selfRow: 0, sourceTexts: src }))).toEqual(['지민']);
      // 선생님 경로도 같음
      expect(texts(findNameLeaks('김지민 선생님과 이야기했다. 지민이가 표를 만들었다.', ROSTER, { selfRow: 0 }))).toEqual(['김지민', '지민']);
    });

    it('276b: 보통명사 「이음새하고/이음새랑」은 shared COMMON_NOUNS 표에 들어 있어 성명으로 잡지 않음', () => {
      const mine = ['다리 이음새하고 온도계 사진을 비교했다', '다리 이음새랑 나사를 확인했다'];
      const draft = '다리 이음새와 온도계 사진을 비교하여 열팽창을 설명함.';
      expect(texts(findNameLeaks(draft, ROSTER, { selfRow: 0, sourceTexts: mine }))).toEqual([]);
    });

    it('실제 성명 + 하고·랑·이랑은 계속 잡음', () => {
      const src = ['옆 반 이민수하고 자료를 찾았다', '학원에서 박서준이랑 문제를 풀었다', '동아리 정하율랑 같이 했다'];
      const draft = '이민수와 자료를 찾고 박서준과 문제를 풀었으며 정하율과 함께함.';
      expect(texts(findNameLeaks(draft, ROSTER, { selfRow: 0, sourceTexts: src }))).toEqual(['이민수', '박서준', '정하율']);
    });
  });
});

describe('268a 이름 검사 오탐 줄이기(보호는 그대로)', () => {
  it('267 오탐 네 가지(문장이랑·주장이랑·원문이랑·대상이 선생님이나)는 잡지 않음', () => {
    expect(texts(findNameLeaks('문장마다 근거를 표시하며 문장을 고쳐 씀.', ROSTER, { selfRow: 0, sourceTexts: ['문장이랑 근거를 표시했다'] }))).toEqual([]);
    expect(texts(findNameLeaks('글쓴이의 주장을 찾아 근거와 맞대어 봄.', ROSTER, { selfRow: 0, sourceTexts: ['주장이랑 근거를 나눴다'] }))).toEqual([]);
    expect(texts(findNameLeaks('원문을 다시 읽고 요약을 고침.', ROSTER, { selfRow: 0, sourceTexts: ['원문이랑 요약을 비교했다'] }))).toEqual([]);
    expect(texts(findNameLeaks('읽는 대상을 고려해 건의문을 씀.', ROSTER, { selfRow: 0, sourceTexts: ['읽는 대상이 선생님이나 학교라서 높임말을 썼다'] }))).toEqual([]);
    expect(texts(findNameLeaks('읽는 대상이 선생님이나 학교라는 점을 생각해 씀.', ROSTER, { selfRow: 0 }))).toEqual([]);
  });

  it('짐작 후보도 글에서 사람 자리(이가·이랑·이와·에게·한테·씨·님·선생님)에 쓰이면 잡음', () => {
    const src = ['김준이랑 실험했다'];
    expect(texts(findNameLeaks('김준이가 표를 그림.', ROSTER, { selfRow: 0, sourceTexts: src }))).toEqual(['김준']);
    expect(texts(findNameLeaks('김준이랑 실험함.', ROSTER, { selfRow: 0, sourceTexts: src }))).toEqual(['김준']);
    expect(texts(findNameLeaks('김준에게 설명함.', ROSTER, { selfRow: 0, sourceTexts: src }))).toEqual(['김준']);
    expect(texts(findNameLeaks('김준 씨와 정리함.', ROSTER, { selfRow: 0, sourceTexts: src }))).toEqual(['김준']);
    // 사람 자리가 아니면(「김준」이 다른 말 속에 쓰이지 않은 채 조사 없이) 짐작 후보는 잡지 않음
    expect(texts(findNameLeaks('실험 결과를 표로 정리함.', ROSTER, { selfRow: 0, sourceTexts: src }))).toEqual([]);
  });

  it('명단 안 이름과 성+이름 세 글자는 사람 표지 없이도 그대로 잡음', () => {
    expect(texts(findNameLeaks('김한빛의 자료를 정리함.', ROSTER, { selfRow: 0, sourceTexts: ['김한빛이랑 조사했다'] }))).toContain('김한빛');
    expect(texts(findNameLeaks('김지민의 표를 살펴봄.', ROSTER, { selfRow: 0, sourceTexts: ['옆 반 김지민이랑 실험했다'] }))).toContain('김지민');
  });

  it('usedAsPerson: 흔한 보통명사는 사람 표지가 있어도 이름으로 보지 않음', () => {
    expect(usedAsPerson('대상이 선생님이나 학교임', '대상')).toBe(false);
    expect(usedAsPerson('문장이랑 근거', '문장')).toBe(false);
    expect(usedAsPerson('준호 선생님께 여쭘', '준호')).toBe(true);
    // 268e: 받침 없는 뒤 의·는·를·도도 사람 자리
    expect(usedAsPerson('준호의 표', '준호')).toBe(true);
    expect(usedAsPerson('준호도움', '준호')).toBe(false);
  });
});

describe('268e 사람 표지 빈틈(그록 268a 검토 실패 입력 1·2)', () => {
  it('1. 「이」를 뗀 두 글자 김준이 은·도·의·을 앞에 있어도 잡음', () => {
    const src = ['김준이랑 실험했다'];
    for (const d of ['김준은 표를 만들었다.', '김준도 표를 만들었다.', '김준의 표를 살펴봄.', '김준을 도와 표를 만들었다.']) {
      expect(texts(findNameLeaks(d, ROSTER, { selfRow: 0, sourceTexts: src }))).toEqual(['김준']);
    }
  });
  it('2. 명단 밖 성 뗀 지민이 은·도·의 앞에 있어도 잡음', () => {
    const src = ['옆 반 김지민이랑 실험했다'];
    for (const d of ['지민은 표를 만들었다.', '지민도 표를 만들었다.', '지민의 표를 살펴봄.']) {
      expect(texts(findNameLeaks(d, ROSTER, { selfRow: 0, sourceTexts: src }))).toEqual(['지민']);
    }
  });
  it('267 오탐 네 가지는 은·을·의·도가 붙어도 잡지 않음(보통명사 목록)', () => {
    expect(texts(findNameLeaks('문장은 짧게, 문장의 근거를 표시함.', ROSTER, { selfRow: 0, sourceTexts: ['문장이랑 근거를 표시했다'] }))).toEqual([]);
    expect(texts(findNameLeaks('주장을 찾고 주장의 근거를 따짐.', ROSTER, { selfRow: 0, sourceTexts: ['주장이랑 근거를 나눴다'] }))).toEqual([]);
    expect(texts(findNameLeaks('원문을 다시 읽고 원문의 뜻을 요약함.', ROSTER, { selfRow: 0, sourceTexts: ['원문이랑 요약을 비교했다'] }))).toEqual([]);
    expect(texts(findNameLeaks('읽는 대상을 고려하고 대상의 처지를 생각함.', ROSTER, { selfRow: 0, sourceTexts: ['읽는 대상이 선생님이나 학교라서 높임말을 썼다'] }))).toEqual([]);
  });
});

describe('276b 이름 가림·검사 오탐 제거와 실제 이름 보호 유지', () => {
  it('「대상이 선생님」「이가 선생님」「다리 이음새랑」은 가리지 않고 이름 유출로도 잡지 않음', async () => {
    const { maskSurvey, COMMON_NOUNS } = await import('../../src/survey/mask');
    const { COMMON_NOUNS: GUARD_COMMON } = await import('../../src/survey/nameGuard');
    // 단일 원본 공유 확인
    expect(GUARD_COMMON).toBe(COMMON_NOUNS);
    expect(COMMON_NOUNS.has('이음새')).toBe(true);

    const survey = det(
      ['가나람', '다라솔'],
      [
        { 1: '읽는 대상이 선생님이나 학교여서 높임말을 썼고 읽는 이가 선생님이나 학교라고 생각함. 다리 이음새랑 나사를 봄.' },
        { 1: '보통 답' },
      ],
    );
    const masked = maskSurvey(survey, { identity: true, bodyNames: true });
    expect(masked.students[0]!.answers[1]).toBe(survey.students[0]!.answers[1]);
    expect(masked.table.some((e) => e.kind === 'person')).toBe(false);
    expect(
      texts(
        findNameLeaks(
          '읽는 대상이 선생님이나 학교여서 높임말을 쓰고 읽는 이가 선생님이나 학교임을 고려하며 다리 이음새와 나사를 살핌.',
          survey,
          { selfRow: 0, sourceTexts: [survey.students[0]!.answers[1]!] },
        ),
      ),
    ).toEqual([]);
  });

  it('실제 이름 꼴(「김준이 선생님」, 「박서연 선생님」, 「김도윤이랑」, 명단 이름)은 그대로 가리고 잡음', async () => {
    const { maskSurvey } = await import('../../src/survey/mask');
    const survey = det(
      ['가나람', '다라솔', '대상'],
      [{ 1: '김준이 선생님과 박서연 선생님께 여쭈고 김도윤이랑 정리했고 대상과 다라솔이 도왔다.' }, { 1: '' }, { 1: '' }],
    );
    const masked = maskSurvey(survey, { identity: true, bodyNames: true });
    const out = masked.students[0]!.answers[1]!;
    expect(out).not.toContain('김준이');
    expect(out).not.toContain('박서연');
    expect(out).not.toContain('다라솔');
    expect(out).not.toContain('대상과');

    const leaks = texts(
      findNameLeaks(
        '김준이 선생님과 박서연 선생님의 설명을 듣고 김도윤과 자료를 정리하며 대상이에게 질문함.',
        survey,
        { selfRow: 0, sourceTexts: ['김도윤이랑 정리했다'] },
      ),
    );
    expect(leaks).toContain('김준');
    expect(leaks).toContain('박서연');
    expect(leaks).toContain('김도윤');
    expect(leaks).toContain('대상');
  });

  it('276b2 #3: 호칭 자리에서는 NON_NAME_HONORIFIC_EXACT만 제외해 보통명사와 같은 명단 밖 이름을 cbed35b와 같게 가림', async () => {
    const { maskSurvey } = await import('../../src/survey/mask');
    expect(honorificNames('우주 선배가 도와줌')).toEqual(['우주']);
    expect(honorificNames('마음이 언니한테 물어봄')).toEqual(['마음이']);
    expect(honorificNames('정성 선생님께 여쭘')).toEqual(['정성']);
    expect(honorificNames('우주선배가 도와줌')).toEqual(['우주']);
    expect(honorificNames('김준이 선생님과 이야기함')).toEqual(['김준이']);
    expect(honorificNames('대상이 선생님이나 학교여서')).toEqual([]);
    expect(honorificNames('이가 선생님이나 학교라서')).toEqual([]);

    const survey = det(
      ['가나람', '다라솔'],
      [{ 1: '우주 선배가 도와주고 마음이 언니한테 물어보며 정성 선생님께 여쭘. 읽는 대상이 선생님이고 이가 선생님임. 다리 이음새랑 나사를 봄.' }, { 1: '' }],
    );
    const out = maskSurvey(survey, { identity: true, bodyNames: true }).students[0]!.answers[1]!;
    expect(out).not.toContain('우주 선배');
    expect(out).not.toContain('마음이 언니');
    expect(out).not.toContain('정성 선생님');
    expect(out).toContain('대상이 선생님');
    expect(out).toContain('이가 선생님');
    expect(texts(findNameLeaks('다리 이음새와 나사를 비교함.', survey, { selfRow: 0, sourceTexts: [survey.students[0]!.answers[1]!] }))).toEqual([]);
  });
});
