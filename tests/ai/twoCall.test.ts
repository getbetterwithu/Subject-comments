import { describe, expect, it } from 'vitest';
import {
  type StagedInput, type ToneDecision, type TwoCallGenerateOutput, type TwoCallRunner, type TwoCallVerifyOutput,
  canRescue, runTwoCall, twoCallCodeIssues, twoCallGenerateTask, twoCallVerifyTask,
} from '../../src/ai/tasks';
import { AiError } from '../../src/ai/errors';
import { isTwoCallDraft, setTwoCallDraft } from '../../src/app/realAi';

const tone: ToneDecision = {
  version: 1, undecided: [], summary: '', requests: [], samples: [], rejected: [],
  rules: [],
};

const base: StagedInput = {
  mode: 'subject',
  subjectName: '수학',
  school: { level: 'middle', grade: 2 },
  competencyOrder: ['자료로 판단하기', '수학 도구 쓰기'],
  targetBytes: 750,
  maxBytes: 825,
  tone,
  classActivities: ['영수증 분석'],
  questions: [
    { no: 1, text: '한 일' },
    { no: 2, text: '알게 된 것' },
  ],
  student: {
    label: '학생 A',
    answers: [
      { no: 1, text: '공책 3권과 펜 2자루가 5000원, 공책 1권과 펜 2자루가 3000원인 식을 빼서 공책 1000원, 펜 1000원을 구했어요.' },
      { no: 2, text: 'a를 키우면 위로 간다고 생각했는데 슬라이더로 움직여 보니 기울기만 가팔라지고 b가 위아래를 옮긴다는 걸 알았어요.' },
    ],
  },
};

const okSent1 = '공책 3권과 펜 2자루가 5000원, 공책 1권과 펜 2자루가 3000원인 두 영수증 식을 그대로 더했다가 막히자 서로 빼서 펜을 없애 각각 1000원임을 구하며, 막힌 식을 다른 연산으로 풀어 내는 판단력을 보임.';
const okSent2 = 'a를 키우면 직선이 위로 간다고 예상했으나 슬라이더로 a만 움직이자 (0, 1)은 그대로이고 기울기만 가팔라짐을 확인해 위로 옮기는 것은 b라고 고치며, 한 값만 조절해 확인한 결과로 처음 예상을 바로잡음.';
const okSent3 = '두 식의 차이를 이용해 펜 값을 먼저 없앤 뒤 공책과 펜 값을 각각 찾아내며, 같은 조건을 비교하고 필요한 정보를 가려내어 연립방정식의 해를 단계별로 정리하는 계산 과정을 보임.';

describe('접수41 twoCall (생성 1번 + 검증 1번)', () => {
  it('기본 설정값은 자동(null, 접수45: 「빠르게」 방식이면 켜짐), setTwoCallDraft로 켜고 끌 수 있음', () => {
    expect(isTwoCallDraft()).toBeNull();
    setTwoCallDraft(true);
    expect(isTwoCallDraft()).toBe(true);
    setTwoCallDraft(false);
    expect(isTwoCallDraft()).toBe(false);
    setTwoCallDraft(null);
    expect(isTwoCallDraft()).toBeNull();
  });

  it('한 바퀴 정상 통과 시 생성 1회 + 검증 1회(총 2회)로 끝남', async () => {
    const calls: string[] = [];
    const run: TwoCallRunner = async (task) => {
      calls.push(task.name);
      if (task.name === 'twoCallGenerate') {
        return {
          enough: true,
          reason: '',
          sentences: [
            { text: okSent1, competency: '자료로 판단하기', judgment: '판단력', questionNos: [1], activity: '영수증 분석' },
            { text: okSent2, competency: '수학 도구 쓰기', judgment: '처음 예상을 바로잡음', questionNos: [2], activity: '' },
            { text: okSent3, competency: '자료로 판단하기', judgment: '계산 과정', questionNos: [1], activity: '' },
          ],
        } as TwoCallGenerateOutput as never;
      }
      return {
        verdicts: [
          { no: 1, ok: true, kind: 'ok', reason: '' },
          { no: 2, ok: true, kind: 'ok', reason: '' },
          { no: 3, ok: true, kind: 'ok', reason: '' },
        ],
      } as TwoCallVerifyOutput as never;
    };
    const res = await runTwoCall(run, base, canRescue);
    expect(calls).toEqual(['twoCallGenerate', 'twoCallVerify']);
    expect(res.enough).toBe(true);
    expect(res.rounds).toBe(1);
    expect(res.sentences).toHaveLength(3);
  });

  it('검증 불합격 문장은 제외하고, 분량 부족이면 한 바퀴만 더(최대 2바퀴) 돈 뒤 끝냄', async () => {
    const calls: string[] = [];
    let round = 0;
    const run: TwoCallRunner = async (task) => {
      calls.push(task.name);
      if (task.name === 'twoCallGenerate') {
        round++;
        if (round === 1) {
          return {
            enough: true,
            reason: '',
            sentences: [
              { text: okSent1, competency: '자료로 판단하기', judgment: '', questionNos: [1], activity: '' },
              { text: '학생 답에 없는 발표 활동을 하며 리더십을 보임.', competency: '자료로 판단하기', judgment: '', questionNos: [1], activity: '' },
            ],
          } as never;
        }
        return {
          enough: true,
          reason: '',
          sentences: [
            { text: okSent1, competency: '자료로 판단하기', judgment: '', questionNos: [1], activity: '' },
            { text: okSent2, competency: '수학 도구 쓰기', judgment: '', questionNos: [2], activity: '' },
            { text: okSent3, competency: '자료로 판단하기', judgment: '', questionNos: [1], activity: '' },
          ],
        } as never;
      }
      if (round === 1) {
        return {
          verdicts: [
            { no: 1, ok: true, kind: 'ok', reason: '' },
            { no: 2, ok: false, kind: 'not_in_response', reason: '발표 없음' },
          ],
        } as never;
      }
      return {
        verdicts: [
          { no: 1, ok: true, kind: 'ok', reason: '' },
          { no: 2, ok: true, kind: 'ok', reason: '' },
          { no: 3, ok: true, kind: 'ok', reason: '' },
        ],
      } as never;
    };
    const res = await runTwoCall(run, base, canRescue);
    expect(calls).toEqual(['twoCallGenerate', 'twoCallVerify', 'twoCallGenerate', 'twoCallVerify']);
    expect(res.rounds).toBe(2);
    expect(res.enough).toBe(true);
    expect(res.sentences.join(' ')).not.toContain('발표');
  });

  it('검증 호출 자체가 실패하면 미검증 문장을 통과시키지 않고 거절함', async () => {
    const run: TwoCallRunner = async (task) => {
      if (task.name === 'twoCallGenerate') {
        return {
          enough: true,
          reason: '',
          sentences: [{ text: okSent1, competency: '자료로 판단하기', judgment: '', questionNos: [1], activity: '' }],
        } as never;
      }
      throw new AiError('rate_limit', '한도 초과');
    };
    const res = await runTwoCall(run, base, canRescue);
    expect(res.enough).toBe(false);
    expect(res.sentences).toEqual([]);
  });

  it('코드 검사가 설문 말투·지어낸 활동을 잡음', () => {
    const issues = twoCallCodeIssues('조사를 열심히 했다고 답함.', base);
    expect(issues.some((m) => m.includes('설문 말투'))).toBe(true);
    expect(twoCallGenerateTask.check!({ enough: true, reason: '', sentences: [] }, { base }).length).toBeGreaterThan(0);
    expect(twoCallVerifyTask.check!({ verdicts: [] }, { mode: 'subject', subjectName: '수학', questions: [], student: base.student, sentences: [okSent1] }).length).toBeGreaterThan(0);
  });

  it('매우 짧은 답은 하한 미달이어도 2바퀴째로 억지 재시도하지 않음', async () => {
    const calls: string[] = [];
    const thin: StagedInput = {
      ...base,
      student: { label: '학생 E', answers: [{ no: 1, text: 'x, y로 놓음.' }] },
    };
    const run: TwoCallRunner = async (task) => {
      calls.push(task.name);
      if (task.name === 'twoCallGenerate') {
        return {
          enough: true,
          reason: '',
          sentences: [{ text: '식을 세울 때 미지수를 x, y로 놓음.', competency: '자료로 판단하기', judgment: '', questionNos: [1], activity: '' }],
        } as never;
      }
      return { verdicts: [{ no: 1, ok: true, kind: 'ok', reason: '' }] } as never;
    };
    const res = await runTwoCall(run, thin, canRescue);
    expect(calls).toEqual(['twoCallGenerate', 'twoCallVerify']);
    expect(res.enough).toBe(true);
    expect(res.rounds).toBe(1);
  });
});
