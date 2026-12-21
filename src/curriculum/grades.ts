/**
 * 보통 배우는 학년. 교육과정은 중학교 3년을 나누지 않으므로, 교과서 차례가 정해져 있는 수학·과학만 둠.
 * 화면에서 고른 학년의 단원을 먼저 보일 때만 씀(다른 학년 단원도 담을 수 있음).
 */
const ids = (book: string, codes: string): string[] => codes.split(' ').map((c) => `${book}-${c}`);
/** 과학은 단원 번호가 배우는 차례 그대로임 */
const run = (book: string, from: number, to: number): string[] =>
  Array.from({ length: to - from + 1 }, (_, i) => `${book}-${String(from + i).padStart(2, '0')}-1`);

/** 「개정-과목」 → 중1, 중2, 중3의 단원 id */
export const GRADED: Record<string, readonly [string[], string[], string[]] | undefined> = {
  '2022-수학': [
    ids('2022-수학', '01-1 01-2 02-1 02-2 02-3 03-1 03-2 03-3 03-4 04-1 04-2'),
    ids('2022-수학', '01-3 02-4 02-5 02-6 02-7 02-8 03-5 03-6 03-7 04-3'),
    ids('2022-수학', '01-4 02-9 02-10 02-11 03-8 03-9 04-4 04-5'),
  ],
  '2015-수학': [
    ids('2015-수학', '01-1 01-2 02-1 02-2 03-1 04-1 04-2 04-3 04-4 05-1'),
    ids('2015-수학', '01-3 02-3 02-4 03-2 03-3 04-5 04-6 04-7 05-2'),
    ids('2015-수학', '01-4 02-5 02-6 03-4 04-8 04-9 05-3 05-4'),
  ],
  '2022-과학': [run('2022-과학', 1, 7), run('2022-과학', 8, 15), run('2022-과학', 16, 23)],
  '2015-과학': [run('2015-과학', 1, 7), run('2015-과학', 8, 16), run('2015-과학', 17, 24)],
};

const byId = new Map(Object.values(GRADED).flatMap((x) => (x ?? []).flatMap((list, i) => list.map((id): [string, 1 | 2 | 3] => [id, (i + 1) as 1 | 2 | 3]))));

/** 이 단원을 보통 배우는 학년. 학년을 나누지 않는 과목이면 undefined */
export const usualGrade = (unitId: string): 1 | 2 | 3 | undefined => byId.get(unitId);
