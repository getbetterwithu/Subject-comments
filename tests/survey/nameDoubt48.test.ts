// @vitest-environment node
// 48-10: 이름 검사가 흔한 낱말(「표준어」「세로」)을 이름으로 보고 문장을 빼던 것.
// 명단 실명·확실한 이름 꼴은 그대로 빼거나 막고(이름이 새지 않음), 애매한 말은 빼지 않고 선생님 확인으로 올림. 모두 지어낸 학생
import { describe, expect, it } from 'vitest';
import { findNameDoubts, findNameLeaks } from '../../src/survey/nameGuard';
import type { DetectedSurvey } from '../../src/survey/types';
import { checkDraft, type Draft, type DraftContext, type DraftSentence } from '../../src/homeroom';

const det = (answers: Record<number, string>): DetectedSurvey =>
  ({
    questions: [],
    students: [
      { row: 0, studentId: '99101', name: '가나람', answers },
      { row: 1, studentId: '99102', name: '다라솔', answers: { 1: '실험을 했다' } },
    ],
  }) as unknown as DetectedSurvey;
const words = (xs: { text: string }[]): string[] => xs.map((x) => x.text);

describe('48-10 세특 이름 검사', () => {
  it('응답의 「표준어하고」는 이름으로 빼지 않고 애매한 말(선생님 확인)로만 돌려줌', () => {
    const answer = '표준어하고 지역 말을 비교해서 발표했다';
    const draft = '표준어와 지역 말의 차이를 조사하여 발표함.';
    const d = det({ 1: answer });
    expect(findNameLeaks(draft, d, { selfRow: 0, sourceTexts: [answer] })).toEqual([]);
    expect(words(findNameDoubts(draft, d, { selfRow: 0, sourceTexts: [answer] }))).toEqual(['표준어']);
  });

  it('흔한 성으로 시작하거나 이름 글자로 된 친구 성명, 호칭과 함께 불린 성명은 그대로 빼는 대상', () => {
    const answer = '김도윤이랑 같이 했고 표하람 선배에게 물어봤다';
    const draft = '김도윤과 함께 실험하고 표하람 선배에게 방법을 물음.';
    const d = det({ 1: answer });
    const leaks = words(findNameLeaks(draft, d, { selfRow: 0, sourceTexts: [answer] }));
    expect(leaks).toEqual(expect.arrayContaining(['김도윤', '표하람']));
    expect(findNameDoubts(draft, d, { selfRow: 0, sourceTexts: [answer] })).toEqual([]);
  });

  it('명단의 다른 학생 이름과 가림 이름표는 그대로 빼는 대상(이름이 새지 않음)', () => {
    const d = det({ 1: '혼자 했다' });
    expect(words(findNameLeaks('다라솔과 함께 측정함.', d, { selfRow: 0 }))).toEqual(['다라솔']);
    expect(words(findNameLeaks('학생 B와 함께 측정함.', d, { selfRow: 0 }))).toEqual(['학생 B']);
    expect(findNameDoubts('다라솔과 함께 측정함.', d, { selfRow: 0 })).toEqual([]);
  });
});

describe('48-10 종합의견 이름 검사(C06)', () => {
  const sources = [{ id: 'q1', text: '수학 시간에 직사각형 넓이를 구하는 방법을 친구에게 설명해 줌.' }];
  const ctx: DraftContext = { sources, remainingBytes: 900, targetMax: 0, selfId: 'a', roster: [{ id: 'a', name: '강민준' }, { id: 'b', name: '윤서연' }] };
  const S = (text: string): DraftSentence => ({ role: 'strength1', text, sources: ['q1'], evidence: [{ source: 'q1', quote: '넓이를 구하는 방법을 친구에게 설명해 줌' }] });
  const draftOf = (text: string): Draft => ({ status: 'ok', competencies: ['배려·공감', '협력·리더십'], sentences: [S(text)], missing: [], blocked: [], notes: [], conflicts: [] });
  const c06 = (text: string) => checkDraft(draftOf(text), ctx).filter((f) => f.rule === 'C06').map((f) => [f.level, f.text]);

  it('「세로와」 「가로와」는 막지 않고 확인(warn)으로만 올림', () => {
    const found = c06('가로와 세로의 길이로 넓이를 구하는 방법을 친구에게 설명해 줌.');
    expect(found.some(([level]) => level === 'block')).toBe(false);
    expect(found.some(([level]) => level === 'warn')).toBe(true);
  });

  it('코덱스 검토: 근거·명단에 없는 말이 사람을 부르는 자리(「친구 연두와 함께」 「연두에게」 「연두 선배」)에 쓰이면 막음', () => {
    expect(c06('친구 연두와 함께 넓이를 구하는 방법을 설명해 줌.')).toContainEqual(['block', expect.stringContaining('연두')]);
    expect(c06('연두에게 넓이를 구하는 방법을 설명해 줌.')).toContainEqual(['block', expect.stringContaining('연두')]);
  });

  it('명단 실명과 이름 글자로 된 지어낸 이름은 그대로 막음', () => {
    expect(c06('윤서연에게 넓이를 구하는 방법을 설명해 줌.')).toContainEqual(['block', expect.stringContaining('윤서연')]);
    expect(c06('태윤에게 넓이를 구하는 방법을 설명해 줌.')).toContainEqual(['block', expect.stringContaining('태윤')]);
  });
});
