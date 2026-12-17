// @vitest-environment node
// 가상 학생 역량 수는 후보 수에 따라 유동(후보 1~2개면 가능한 만큼). 합성 자료만 씀.
import { describe, expect, it } from 'vitest';
import { perStudentMax, virtualStudentsTask, type VirtualStudentsInput, type VirtualStudentsOutput } from '../../src/ai/tasks/virtualStudents';

const students = [
  { label: '학생 A', answers: [{ no: 1, text: '자석으로 자기장을 관찰했다' }] },
  { label: '학생 B', answers: [{ no: 1, text: '전류의 방향을 바꿔 보았다' }] },
];
const inp = (order: string[]): VirtualStudentsInput => ({
  mode: 'subject', subjectName: '통합과학', questions: [{ no: 1, text: '활동은?' }], students, competencyOrder: order,
});
const vs = (...combos: string[][]): VirtualStudentsOutput => ({
  students: combos.map((competencies, i) => ({
    label: `가상 학생 ${i + 1}`,
    competencies,
    answers: [{ questionNo: 1, text: `섞은 응답 ${i + 1}`, sourceStudents: ['학생 A', '학생 B'] }],
  })),
});
const check = (o: VirtualStudentsOutput, order: string[]) => virtualStudentsTask.check!(o, inp(order));

describe('가상 학생: 후보 수에 따른 역량 수', () => {
  it('상한은 후보 수와 예전 상한 중 작은 값', () => {
    expect(perStudentMax(['가'])).toBe(1);
    expect(perStudentMax(['가', '나'])).toBe(2);
    expect(perStudentMax(['가', '나', '다', '라', '마'])).toBe(3);
  });
  it('좋은 예 1: 후보 1개면 세 학생이 같은 1개를 써도 통과', () => {
    expect(check(vs(['가'], ['가'], ['가']), ['가'])).toEqual([]);
  });
  it('좋은 예 2: 후보 2개면 {가}, {나}, {가,나}로 서로 다르게', () => {
    expect(check(vs(['가'], ['나'], ['가', '나']), ['가', '나'])).toEqual([]);
  });
  it('좋은 예 3: 후보가 많으면 3개씩 서로 다른 조합', () => {
    expect(check(vs(['가', '나', '다'], ['가', '나', '라'], ['나', '다', '라']), ['가', '나', '다', '라'])).toEqual([]);
  });
  it('나쁜 예: 다른 조합이 가능한데 같은 조합을 씀', () => {
    expect(check(vs(['가', '나'], ['가', '나'], ['다']), ['가', '나', '다', '라']).join()).toContain('역량 조합이 같은');
  });
  it('나쁜 예: 후보 2개인데 3개를 씀(목록에 없는 역량 포함)', () => {
    expect(check(vs(['가', '나', '다'], ['가'], ['나']), ['가', '나']).join()).toContain('2개까지');
  });
  it('프롬프트에 이번 상한이 들어감(숫자를 박지 않음)', () => {
    expect(virtualStudentsTask.build(inp(['가', '나'])).system).toContain('1~2개');
  });
});
