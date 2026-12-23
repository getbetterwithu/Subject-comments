// 접수44: 단원의 역량과 살펴볼 점이 글감 고르기(장면 고르기·역량 붙이기)와 한 번에 쓰기 지시에 들어가고, 역량 순서는 그대로
import { describe, expect, it } from 'vitest';
import { draftTask, materialTask, type StagedInput, type ToneDecision } from '../../src/ai/tasks';
import { renderUnitHints, UNIT_HINT_RULE, type UnitHint } from '../../src/ai/tasks/unitHints';
import { LOOK_FOR, TEMPLATES } from '../../src/forms/templates';

const tone = {
  version: 1, undecided: [], summary: '', requests: [], samples: [], rejected: [],
  rules: [{ axis: '', axisName: '', side: '', sideName: '', rule: '쉬운 말로 쓴다.', evidenceNos: [], requestNos: [], confidence: 'high' }],
} as unknown as ToneDecision;

const input: StagedInput = {
  mode: 'subject', subjectName: '과학', tone, competencyOrder: ['자료 해석', '탐구 설계'], targetBytes: 750, maxBytes: 825,
  questions: [{ no: 1, text: '‘식물과 에너지’ 단원에서 가장 기억에 남는 활동은 무엇인가요?', choice: true }, { no: 2, text: '그 활동을 고른 이유를 써 주세요.' }],
  student: { label: '학생 A', answers: [{ no: 1, text: '광합성 실험' }, { no: 2, text: '빛의 세기만 바꾸고 물의 양과 온도는 똑같이 두었다' }] },
};
const hints: UnitHint[] = [{
  questionNos: [1, 2], unit: '식물과 에너지',
  competencies: [{ name: '적절한 변인을 포함하여 탐구 설계하기', lookFor: LOOK_FOR['science-2']! }],
}];
const orderBlock = (user: string) => /## 역량 순서\(1위부터\)\n([\s\S]*?)\n\n/.exec(user)?.[1];

describe('살펴볼 점 단서를 지시에 넣기', () => {
  it('글감 고르기 지시에 단원·역량·살펴볼 점과 쓰임 규칙이 들어감', () => {
    const { user } = materialTask.build({ ...input, unitHints: hints });
    expect(user).toContain('## 단원에서 살펴볼 점');
    expect(user).toContain('비교할 때 조건을 같게 맞췄는가');
    expect(user).toContain('1·2번 문항(‘식물과 에너지’ 단원)');
    expect(user).toContain(UNIT_HINT_RULE);
    // 학생 응답 뒤에 옴(응답을 먼저 읽게)
    expect(user.indexOf('## 단원에서 살펴볼 점')).toBeGreaterThan(user.indexOf('## 학생 응답'));
  });

  it('한 번에 쓰기(draftTask)에도 같은 단서가 들어감', () => {
    const { user } = draftTask.build({ mode: 'subject', subjectName: '과학', questions: input.questions, student: input.student, competencyOrder: input.competencyOrder, styleGuide: '', targetBytes: 750, maxBytes: 825, unitHints: hints });
    expect(user).toContain('비교할 때 조건을 같게 맞췄는가');
  });

  it('단서가 없으면 지시가 예전과 똑같음', () => {
    expect(materialTask.build({ ...input, unitHints: [] }).user).toBe(materialTask.build(input).user);
    expect(materialTask.build({ ...input, unitHints: [{ questionNos: [1], competencies: [] }] }).user).toBe(materialTask.build(input).user);
    expect(renderUnitHints(undefined)).toBe('');
  });

  it('쓰임 규칙: 없으면 건너뛰고 지어내지 않으며, 역량 순서와 목록의 이름을 지킴', () => {
    expect(UNIT_HINT_RULE).toMatch(/없으면 건너뛴다/);
    expect(UNIT_HINT_RULE).toMatch(/지어내지 않는다/);
    expect(UNIT_HINT_RULE).toMatch(/역량 순서를 그대로 따른다/);
    expect(UNIT_HINT_RULE).toMatch(/역량 순서 목록의 이름만/);
  });
});

describe('선생님의 역량 순서(competencyOrder)는 그대로', () => {
  it('단서가 있어도 역량 순서 덩이가 같고, 단서의 역량은 순서 목록에 더해지지 않음', () => {
    const plain = materialTask.build(input).user;
    const withHints = materialTask.build({ ...input, unitHints: hints }).user;
    expect(orderBlock(withHints)).toBe('1. 자료 해석\n2. 탐구 설계');
    expect(orderBlock(withHints)).toBe(orderBlock(plain));
    expect(materialTask.build({ ...input, unitHints: hints }).system).toBe(materialTask.build(input).system);
  });

  it('AI가 단서의 역량 이름을 그대로 붙이면 글감 검사가 순서 목록에 없다고 막음', () => {
    const out = {
      status: 'ok' as const, insufficientReason: '',
      scenes: [{ topic: '광합성', steps: [{ kind: '한 일' as const, what: '빛의 세기만 바꿈' }], questionNos: [2], competency: '탐구 설계', judgment: '', activity: '' }],
      competencies: [{ name: '적절한 변인을 포함하여 탐구 설계하기', reason: '조건을 같게 둠', questionNos: [2] }],
    };
    expect(materialTask.check!(out as never, { ...input, unitHints: hints })).toContain('순서 목록에 없는 역량 적절한 변인을 포함하여 탐구 설계하기');
  });
});

describe('기본 문항 83개의 살펴볼 점', () => {
  it('문항마다 한 줄이 있고 「~는가/은가」로 끝남', () => {
    const ids = TEMPLATES.flatMap((t) => t.items.map((x) => x.id));
    expect(Object.keys(LOOK_FOR).sort()).toEqual([...ids].sort());
    for (const id of ids) expect([id, /^[^\n]{8,45}[는은]가$/.test(LOOK_FOR[id]!)]).toEqual([id, true]);
  });
});
