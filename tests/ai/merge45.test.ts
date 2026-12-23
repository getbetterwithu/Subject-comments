// 접수45: 합친 뒤 할 일과 모델 시험에서 붙인 조건 3개. 합성 문장과 가짜 AI만 씀.
import { afterEach, describe, expect, it } from 'vitest';
import {
  type StagedInput, type ToneDecision, type TwoCallRunner, type TwoCallVerifyInput,
  broadClaimHints, groundsOf, runTwoCall, trimToMax, twoCallGenerateTask, twoCallVerifyTask, withPeriod,
} from '../../src/ai/tasks';
import { checkQuality } from '../../src/rules/qualityRules';
import { fixSpelling, spellingIssues } from '../../src/rules/spelling';
import { niceBytes } from '../../src/rules/check';
import { setModelModeProbe, setTwoCallDraft, useTwoCallDraft } from '../../src/app/realAi';
import { CODEX_LIGHT_MODEL } from '../../skills/seteuk-studio/scripts/backends/codex';
import { CLAUDE_LIGHT_MODEL } from '../../src/ai/models';

const tone: ToneDecision = { version: 1, undecided: [], summary: '', requests: [], samples: [], rejected: [], rules: [] };
const base = (answers: string[]): StagedInput => ({
  mode: 'subject', subjectName: '수학', school: { level: 'middle', grade: 2 },
  competencyOrder: ['자료로 판단하기', '수학 도구 쓰기'], targetBytes: 750, maxBytes: 825, tone, classActivities: [],
  questions: answers.map((_, i) => ({ no: i + 1, text: `문항 ${i + 1}` })),
  student: { label: '학생 A', answers: answers.map((text, i) => ({ no: i + 1, text })) },
});

describe('접수45 모델 기본값(소유자 결정 2026-12-23)', () => {
  it('코덱스 가벼운 모델은 gpt-6.2-sol, 클로드는 claude-sonnet-5-5', () => {
    expect(CODEX_LIGHT_MODEL).toBe('gpt-6.2-sol');
    expect(CLAUDE_LIGHT_MODEL).toBe('claude-sonnet-5-5');
  });
});

describe('접수45 생성 1번 + 검증 1번을 가벼운 모델 기본 경로로', () => {
  afterEach(() => {
    setTwoCallDraft(null);
    setModelModeProbe(null);
  });
  it('자동: 「빠르게」면 켜고, 「꼼꼼하게」나 모름(공개 웹·확인 실패)이면 단계 쓰기', async () => {
    setModelModeProbe(async () => 'fast');
    expect(await useTwoCallDraft()).toBe(true);
    setModelModeProbe(async () => 'careful');
    expect(await useTwoCallDraft()).toBe(false);
    setModelModeProbe(async () => null);
    expect(await useTwoCallDraft()).toBe(false);
    setModelModeProbe(async () => { throw new Error('꺼짐'); });
    expect(await useTwoCallDraft()).toBe(false);
  });
  it('setTwoCallDraft(true/false)는 방식과 상관없이 강제', async () => {
    setModelModeProbe(async () => 'careful');
    setTwoCallDraft(true);
    expect(await useTwoCallDraft()).toBe(true);
    setModelModeProbe(async () => 'fast');
    setTwoCallDraft(false);
    expect(await useTwoCallDraft()).toBe(false);
  });
});

describe('접수45 조건 3: 문장 끝 마침표와 마지막 바퀴 초안', () => {
  it('마침표가 없는 문장에 붙이고, 있으면 그대로', () => {
    expect(withPeriod('예상을 자료로 바로잡는 판단력이 드러남')).toBe('예상을 자료로 바로잡는 판단력이 드러남.');
    expect(withPeriod('식을 세움.')).toBe('식을 세움.');
    expect(withPeriod('「왜 그럴까?」')).toBe('「왜 그럴까?」');
    expect(withPeriod('')).toBe('');
  });
  it('생성 결과 정리에서 마침표를 붙이고 표기를 고침(이어 붙여도 문장 경계가 남음)', () => {
    const out = twoCallGenerateTask.clean!({
      enough: true, reason: '', sentences: [
        { text: '중앙값은 그대로이고 평균만 커져 대표값의 차이를 가려내는 판단력이 드러남', competency: 'a', judgment: 'b', questionNos: [1], activity: '' },
        { text: '두 식을 빼서 값을 구함', competency: 'a', judgment: 'b', questionNos: [1], activity: '' },
      ],
    } as never);
    expect(out.sentences.map((s) => s.text)).toEqual([
      '중앙값은 그대로이고 평균만 커져 대푯값의 차이를 가려내는 판단력이 드러남.',
      '두 식을 빼서 값을 구함.',
    ]);
  });
  it('생성 지시문이 마침표를 요구함', () => {
    expect(twoCallGenerateTask.build({ base: base(['평균이 커짐']) }).system).toContain('끝에 마침표(.)를 찍으며');
  });
  it('상한을 넘으면 늘 마지막 문장이 아니라, 빼고 나서 상한 안에서 가장 많이 남는 문장을 뺌(첫 문장은 남김)', () => {
    const s = (n: number, ch: string) => ({ text: `${ch.repeat(n)}함.` });
    // 각 문장 바이트: 3n+4. 합 949B 안팎에서 825B를 넘는 경우
    const items = [s(100, '가'), s(70, '나'), s(30, '다'), s(110, '라')];
    const total = niceBytes(items.map((x) => x.text).join(' '));
    expect(total).toBeGreaterThan(825);
    const kept = trimToMax(items, 825);
    expect(kept[0]).toBe(items[0]);
    expect(niceBytes(kept.map((x) => x.text).join(' '))).toBeLessThanOrEqual(825);
    expect(kept).toHaveLength(3);
    // 예전 방식(뒤에서부터)은 「라」(334B)를 빼서 같은 결과지만, 뒤가 짧을 때는 다름
    const items2 = [s(100, '가'), s(110, '나'), s(30, '다')];
    const kept2 = trimToMax(items2, 500);
    expect(kept2.map((x) => x.text[0])).toEqual(['가', '다']);
    expect(trimToMax(items, 0)).toHaveLength(4);
  });
});

describe('접수45 조건 1: 아주 짧은 답의 해석·과장 문장', () => {
  const short = base(['x, y로 놓음', '기울기가 변함', '평균이 커짐']);
  const sents = [
    '평균이 커지는 현상을 파악하여 자료의 값이 평균에 미치는 영향을 이해함.',
    '구하려는 값을 각각 미지수로 나타내는 수학적 표현 능력을 보임.',
    '기울기가 달라지는 현상에 주목하여 직선의 변화에 관한 기초적인 이해가 드러남.',
  ];
  it('짧은 답이면 넓은 이해·능력을 말하는 문장에 검증 힌트를 붙이고, 넉넉한 답에는 붙이지 않음', () => {
    expect(broadClaimHints(sents, true)).toEqual([
      expect.stringContaining('1번 문장'), expect.stringContaining('2번 문장'), expect.stringContaining('3번 문장'),
    ]);
    expect(broadClaimHints(sents, false)).toEqual([]);
    expect(broadClaimHints(['기울기가 달라짐을 알아챔.'], true)).toEqual([]);
  });
  it('검증 지시문: 판단 구절이 응답보다 넓으면 exaggerated, 짧은 답이면 바이트와 함께 더 엄격히', () => {
    const v = (shortAnswer: boolean): string => twoCallVerifyTask.build({
      mode: 'subject', subjectName: '수학', questions: short.questions, student: short.student, sentences: sents, shortAnswer, writtenBytes: 40,
    }).system;
    expect(v(true)).toContain('「기초적인」처럼 정도를 낮춰도 응답에 없는 이해면 불합격');
    expect(v(true)).toContain('직접 쓴 답이 짧다(약 40바이트)');
    expect(v(false)).not.toContain('직접 쓴 답이 짧다');
  });
  it('생성 지시문: 판단 구절은 응답에 적힌 말이 보여 주는 만큼만', () => {
    expect(twoCallGenerateTask.build({ base: short }).system).toContain('판단 구절은 응답에 적힌 말이 보여 주는 만큼만 쓴다');
  });
  it('runTwoCall이 짧은 답 표시와 힌트를 검증에 넘기고, 검증이 떨어뜨린 문장은 빠짐', async () => {
    let seen: TwoCallVerifyInput | null = null;
    const run: TwoCallRunner = async (task, input) => {
      if (task.name === 'twoCallGenerate') {
        return { enough: true, reason: '', sentences: sents.map((text) => ({ text, competency: '자료로 판단하기', judgment: 'x', questionNos: [1], activity: '' })) } as never;
      }
      seen = input as TwoCallVerifyInput;
      return { verdicts: [
        { no: 1, ok: false, kind: 'exaggerated', reason: '응답은 평균이 커짐뿐' },
        { no: 2, ok: true, kind: 'ok', reason: '' },
        { no: 3, ok: false, kind: 'exaggerated', reason: '응답은 기울기가 변함뿐' },
      ] } as never;
    };
    const res = await runTwoCall(run, short);
    expect(seen!.shortAnswer).toBe(true);
    expect(seen!.hints!.some((h) => h.includes('넓은 이해'))).toBe(true);
    expect(res.sentences).toEqual([sents[1]]);
  });
});

describe('접수45 조건 2: 표기 검사', () => {
  it('같은 부류(사이시옷 등)를 찾고 고침. 맞는 말은 건드리지 않음', () => {
    expect(spellingIssues('대표값과 최대값, 최소값, 절대값을 비교함.').map((x) => x.right)).toEqual(['대푯값', '최댓값', '최솟값', '절댓값']);
    expect(fixSpelling('근사값과 기대값, 갯수를 셈.')).toBe('근삿값과 기댓값, 개수를 셈.');
    expect(spellingIssues('대표 사례와 중앙값, 대푯값을 정리함.')).toEqual([]);
  });
  it('문장 품질 검사에 경고(warn)로 나옴', () => {
    const q = checkQuality('자료에 큰 값을 넣어 대표값의 차이를 확인함.').filter((x) => x.id === 'spelling');
    expect(q).toHaveLength(1);
    expect(q[0]!.level).toBe('warn');
    expect(q[0]!.reason).toContain('「대표값」→「대푯값」');
  });
});

describe('접수45 합친 뒤: 단계 쓰기 활동 근거에 반 활동 목록을 알려진 보기로 넘김', () => {
  it('쉼표가 든 긴 활동 이름을 고르면 그 안의 짧은 이름 활동에는 근거를 붙이지 않음', () => {
    const t1 = '‘수의 체계’ 단원에서 가장 기억에 남는 활동을 2개까지 골라 주세요.';
    const t2 = '‘수의 체계’ 단원에서 고른 활동(1~2개)을 고른 이유, 하면서 알게 되거나 생각이 바뀐 점, 그 뒤에 더 찾아보거나 해 본 것이 있으면 함께 써 주세요.';
    const g = groundsOf({
      classActivities: ['소수, 합성수 찾기', '합성수 찾기'],
      questions: [{ no: 1, text: t1, choice: true }, { no: 2, text: t2 }],
      student: { label: '학생 A', answers: [{ no: 1, text: '소수, 합성수 찾기' }, { no: 2, text: '직접 나누어 보며 규칙을 찾았어요.' }] },
    });
    expect([...g.keys()]).toEqual(['소수, 합성수 찾기']);
  });
});
