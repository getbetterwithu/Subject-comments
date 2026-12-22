// 명단 대조로 AI 초안에 남은 다른 사람 이름 찾기. 지어낸 이름만 씀.
import { describe, it, expect } from 'vitest';
import { findNameLeaks, honorificNames } from '../../src/survey';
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

  // 264: 성씨 글자로 시작하는 보통명사 + 조사를 다른 사람 이름으로 잡아 초안을 모두 버리던 것
  describe('264 보통명사와 성명 구분', () => {
    it('「문장이랑」「배율이랑」「주방이랑」(받침 있는 두 글자 낱말 + 이랑)은 성명이 아님', () => {
      const src = ['근거가 이상한 문장이랑 주장을 찾아 표시했다', '관찰 그림에 배율이랑 세포 이름을 적었다', '집 주방이랑 수업이 이어졌다'];
      const draft = '근거가 이상한 문장이 몇 개 있음을 발견함. 관찰 그림에 배율이 빠진 것을 고침. 집 주방이 실험 장소가 됨.';
      expect(findNameLeaks(draft, ROSTER, { selfRow: 0, sourceTexts: src })).toEqual([]);
    });

    it('「이음새랑」「이음새하고」: 반의 여러 학생이 함께 쓴 말이고 호칭으로 불린 적이 없으면 성명이 아님', () => {
      const mine = ['다리 이음새하고 온도계 사진을 비교했다'];
      const classTexts = [mine[0]!, '교과서에 나온 철로 이음새 사진은 열팽창 때문이다', '실험을 했다'];
      const draft = '다리 이음새와 온도계 사진을 비교하여 열팽창을 설명함.';
      expect(findNameLeaks(draft, ROSTER, { selfRow: 0, sourceTexts: mine, classTexts })).toEqual([]);
      // 이 학생 혼자 쓴 말이면 지금처럼 잡음(성명과 모양이 같아 가릴 수 없음)
      expect(texts(findNameLeaks(draft, ROSTER, { selfRow: 0, sourceTexts: mine, classTexts: [mine[0]!, '실험을 했다'] }))).toEqual(['이음새']);
    });

    it('「읽는 사람이 선생님이나」의 「사람이」는 「○○ 선생님」 꼴이어도 이름이 아님(성명 + 선생님은 계속 잡음)', () => {
      expect(findNameLeaks('건의문은 읽는 사람이 선생님이나 학교라는 점을 생각해 씀.', ROSTER, { selfRow: 0 })).toEqual([]);
      expect(texts(findNameLeaks('도유진 선생님의 설명을 듣고 질문함.', ROSTER, { selfRow: 0 }))).toEqual(['도유진']);
    });

    it('이름에 쓰지 않는 받침(ㅅ·ㅈ·ㅊ·ㅌ·ㅍ·ㅎ·ㄲ·ㅆ·겹받침)이 든 세 글자는 성명이 아님', () => {
      const src = ['전깃줄하고 꽃밭을 그렸다'];
      expect(findNameLeaks('전깃줄과 꽃밭을 그려 회로를 설명함.', ROSTER, { selfRow: 0, sourceTexts: src })).toEqual([]);
    });

    it('실제 성명 + 하고·랑·이랑은 계속 잡음', () => {
      const src = ['옆 반 이민수하고 자료를 찾았다', '학원에서 박서준이랑 문제를 풀었다', '동아리 정하율랑 같이 했다'];
      const draft = '이민수와 자료를 찾고 박서준과 문제를 풀었으며 정하율과 함께함.';
      expect(texts(findNameLeaks(draft, ROSTER, { selfRow: 0, sourceTexts: src }))).toEqual(['이민수', '박서준', '정하율']);
    });

    it('여러 학생이 함께 부른 이름이라도 호칭(선배·친구·형 등)으로 불린 적이 있으면 계속 잡음', () => {
      const mine = ['강도현이랑 실험을 했다'];
      const classTexts = [mine[0]!, '동아리 강도현 선배가 알려 주었다'];
      expect(texts(findNameLeaks('강도현과 실험을 설계함.', ROSTER, { selfRow: 0, sourceTexts: mine, classTexts }))).toEqual(['강도현']);
      // 호칭 없이 둘 이상이 함께 쓴 성명은 이름인지 가릴 수 없어 놓침(남은 위험으로 보고)
    });
  });
});
