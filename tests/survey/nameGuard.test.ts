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
});
