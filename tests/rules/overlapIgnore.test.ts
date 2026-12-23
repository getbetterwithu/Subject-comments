// 접수52: 겹침 검사에서 선생님이 정한 수업 활동 이름·설문 글을 빼고, 한 학생 안의 조각은 한 건으로 합침
import { describe, it, expect } from 'vitest';
import { coveredWords, findOverlaps, looseSame, mergeOverlapsIn, words } from '../../src/rules/overlap';

const ACTS = [
  '설명하는 글을 읽고 중심 내용을 골라 요약하기',
  '같은 화제를 다룬 글 두 편을 읽고 내 생각 세우기',
  '학교에 바라는 점을 근거를 들어 건의하는 글 쓰기',
  '사진과 도표를 골라 카드 뉴스의 글 짜기',
];

// 재현 자료(지어낸 샘플)에서 겹침으로 잡혔던 초안 꼴
const DOCS = [
  { id: '0', text: '학교에 바라는 점을 근거를 들어 건의하는 글 쓰기 활동에서 급수대를 늘려 달라며 줄 선 사람을 세어 열두 명이라는 수를 넣음.' },
  { id: '1', text: '같은 화제를 다룬 글 두 편을 읽고 내 생각 세우기 활동에서 두 글의 주장을 비교함. 사진과 도표를 골라 카드 뉴스의 글 짜기 활동에서 손 씻기 사진을 고름.' },
  { id: '4', text: '설명하는 글을 읽고 중심 내용을 골라 요약하는 활동에서 비누와 거름을 한 말로 묶음. 학교에 바라는 점을 근거를 들어 건의하는 글을 쓰면서 휴지가 없던 날을 셈.' },
  { id: '5', text: '같은 화제를 다룬 글 두 편을 읽고 내 생각 세우기 활동에서 처음 생각과 다른 관점에 주목함. 사진과 도표를 골라 카드 뉴스의 글 짜기 활동에서 도표 제목을 줄임.' },
  { id: '6', text: '설명하는 글을 읽고 중심 내용을 골라 요약하는 활동에서 예를 지워 간추림. 학교에 바라는 점을 근거를 들어 건의하는 글 쓰기에서 더워요를 온도로 바꿈.' },
  { id: '7', text: '‘같은 화제를 다룬 글 두 편을 읽고 내 생각 세우기’ 활동에서 찬성이 반반으로 바뀐 점을 정리함. ‘학교에 바라는 점을 근거를 들어 건의하는 글 쓰기’ 활동에서는 수를 세어 넣음.' },
  { id: '9', text: '학교에 바라는 점을 근거를 들어 건의하는 글을 쓰는 활동에서 말투에 주목함.' },
];

describe('정해진 문구 빼기', () => {
  it('빼는 문구가 없으면 지금처럼 활동 이름이 겹침으로 잡힘', () => {
    expect(findOverlaps(DOCS, { minWords: 4 }).length).toBeGreaterThan(0);
  });

  it('활동 이름(꼴 바뀜 「요약하는」「글을」, 뒤에 붙는 「활동에서」「활동에서는」 포함)은 겹침에서 빠짐', () => {
    expect(findOverlaps(DOCS, { minWords: 4, ignore: ACTS })).toEqual([]);
  });

  it('학생 글끼리 같은 구체 장면을 쓴 것은 여전히 잡힘', () => {
    const docs = [
      ...DOCS,
      { id: '10', text: '학교에 바라는 점을 근거를 들어 건의하는 글 쓰기 활동에서 쉬는 시간에 줄 선 사람을 세어 열두 명이라는 수를 넣음.' },
    ];
    const found = findOverlaps(docs, { minWords: 4, ignore: ACTS });
    expect(found.length).toBe(1);
    expect(found[0]!.phrase).toContain('줄 선 사람을 세어 열두 명이라는 수를 넣음');
    expect(found[0]!.ids).toEqual(['0', '10']);
    // 겹친 구절이 활동 이름을 끼고 있어도 이름 부분은 빼고 장면만
    expect(found[0]!.phrase).not.toContain('건의하는');
  });

  it('문구와 한 어절만 같거나, 가운데 어절이 다르면 빼지 않음', () => {
    const fixed = [words('학교에 바라는 점을 근거를 들어 건의하는 글 쓰기')];
    expect(coveredWords(words('학교에 가서 친구를 만남'), fixed).some(Boolean)).toBe(false);
    expect(coveredWords(words('학교에 바라는 마음을 근거를 들어 씀'), fixed)).toEqual([true, true, false, true, true, false]);
  });
});

describe('한 학생 안의 조각 합치기', () => {
  it('글 안에서 이어지거나 겹친 구절은 한 건으로', () => {
    const text = '학교에 바라는 점을 근거를 들어 건의하는 글 쓰기 활동에서 급수대를 늘려 달라고 씀.';
    const merged = mergeOverlapsIn(text, [
      { phrase: '학교에 바라는 점을 근거를 들어 건의하는', ids: ['0', '4', '6'] },
      { phrase: '근거를 들어 건의하는 글', ids: ['0', '6', '7'] },
      { phrase: '들어 건의하는 글 쓰기 활동에서', ids: ['0', '7'] },
    ]);
    expect(merged).toEqual([{ phrase: '학교에 바라는 점을 근거를 들어 건의하는 글 쓰기 활동에서', ids: ['0', '4', '6', '7'] }]);
  });

  it('떨어진 구절은 따로 둠', () => {
    const text = '가 나 다 라 마 바 사 아 자 차 카 타';
    const merged = mergeOverlapsIn(text, [
      { phrase: '가 나 다', ids: ['1', '2'] },
      { phrase: '자 차 카', ids: ['1', '3'] },
    ]);
    expect(merged.map((m) => m.phrase)).toEqual(['가 나 다', '자 차 카']);
  });
});

describe('407 교차 검토: 덮음 판단 좁히기', () => {
  it('7. 끝 글자 차이는 조사·어미일 때만 같은 낱말로 봄', () => {
    expect(looseSame('글', '글을')).toBe(true);
    expect(looseSame('요약하기', '요약하는')).toBe(true);
    expect(looseSame('요약하기', '요약하며')).toBe(true);
    expect(looseSame('요약하기', '요약해')).toBe(true);
    expect(looseSame('비', '비율')).toBe(false);
    expect(looseSame('물', '물질')).toBe(false);
    expect(looseSame('과학실', '과학자')).toBe(false);
    expect(looseSame('학생', '학교')).toBe(false);
  });

  it('7. 「비」로 시작하는 문구가 있어도 「비율」 구절은 빼지 않음', () => {
    const fixed = [words('비 오는 날 관찰하기')];
    expect(coveredWords(words('비율 오는 날 관찰함'), fixed)[0]).toBe(false);
  });

  it('7. 두 문구의 조각을 이어 붙여야만 덮이는 구절은 빼지 않음(한 문구 안에 통째로 드는 조각만 뺌)', () => {
    const ignore = ['중심 내용을 골라 요약하기', '요약하기 결과를 친구와 나누기'];
    const docs = [
      { id: '0', text: '중심 내용을 골라 요약하기 결과를 친구와 나눔.' },
      { id: '1', text: '중심 내용을 골라 요약하기 결과를 친구와 맞춰 봄.' },
    ];
    const found = findOverlaps(docs, { minWords: 4, ignore });
    expect(found.length).toBe(1);
    expect(found[0]!.phrase).toContain('골라 요약하기 결과를 친구와');
    // 한 문구 안에만 든 조각만 있는 글은 여전히 빠짐
    expect(findOverlaps([{ id: '0', text: '중심 내용을 골라 요약하기 활동' }, { id: '1', text: '중심 내용을 골라 요약하기 활동' }], { minWords: 4, ignore })).toEqual([]);
  });
});
