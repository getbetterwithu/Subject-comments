// @vitest-environment node
// 접수 4-1·4-33·4-36·4-37·4-38·4-39·4-40·4-41 및 AI 티 장부 통합 시험(합성 문장만 사용, 실제 API 호출 없음).
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';

class MemoryStorage {
  private m = new Map<string, string>();
  get length(): number { return this.m.size; }
  key(i: number): string | null { return [...this.m.keys()][i] ?? null; }
  getItem(k: string): string | null { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string): void { this.m.set(k, String(v)); }
  removeItem(k: string): void { this.m.delete(k); }
  clear(): void { this.m.clear(); }
}
vi.stubGlobal('localStorage', new MemoryStorage());
vi.stubGlobal('sessionStorage', new MemoryStorage());

import {
  sentencePairTask,
  sentencePairReviewTask,
  countConnectorChain,
  countCoreTopics,
  maxModifierClauseLength,
  isWordOrderSwapOnly,
  sentenceStructureProblems,
  keywordsTask,
  keywordNameCore,
  draftSchema,
  draftTask,
  rankProblems,
  capacityCompetencyNote,
  isNonIssueReason,
  sanitizeReviewOutput,
  reconcileReviewIssues,
  validateSchema,
  type DraftInput,
  type DraftOutput,
  type SentencePairInput,
} from '../../src/ai';
import {
  checkQuality,
  findTemplateRepeats,
  findIntraDraftTermInconsistencies,
  fixResponseTypos,
} from '../../src/rules/qualityRules';
import { emptyWork, student } from '../../src/app/store';
import { setRealAi, setMock, type AiTasks } from '../../src/app/ai';
import { runDraft, setPolishRunner } from '../../src/app/workLogic';
import { makeRealAi } from '../../src/app/realAi';
import { addKey, clearKeys } from '../../src/app/keyStore';
import { resetSettingsCache } from '../../src/app/settings';
import { mockFetch, anthropicMessage, FAKE_ANT_KEY } from './helpers';
import type { Work } from '../../src/types';

const ok = (data: unknown) => ({ status: 200, body: anthropicMessage(JSON.stringify(data)) });

describe('4-33 & 4-1: 표현 월드컵 기형 문장·어순 바꿈 방지 및 경량 되읽기 검토', () => {
  const baseInput: SentencePairInput = {
    mode: 'subject',
    subjectName: '통합과학',
    student: {
      label: '가상 학생 1',
      competencies: ['자료 해석력', '탐구 설계'],
      answers: [
        { questionNo: 1, text: '코일과 자석의 상대 운동 실험에서 전류 방향이 바뀌는 것을 관찰했다', sourceStudents: ['학생 A', '학생 B'] },
        { questionNo: 2, text: '표로 정리하며 원리를 설명했다', sourceStudents: ['학생 A', '학생 B'] },
        { questionNo: 3, text: '그래프 기울기를 비교해 규칙을 찾았다', sourceStudents: ['학생 A', '학생 B'] },
      ],
    },
    questions: [
      { no: 1, text: '기억에 남는 실험은?' },
      { no: 2, text: '정리한 방식은?' },
      { no: 3, text: '규칙을 찾은 과정은?' },
    ],
    competency: '자료 해석력',
    chosenSentences: [],
    rejectedSentences: [],
  };

  it('나쁜 예: 90자 초과·연결어미 사슬 3회 이상·핵심 소재 3개 이상·긴 수식절·품질 위반(block)을 모두 막음', () => {
    const over90 = '코일과 자석의 상대 운동 실험에서 유도 전류의 방향 변화를 꼼꼼하게 측정하고 표로 기록하며 모둠원과 오차 원인을 비교 토론해서 최종 발표 자료까지 완성해 반 전체에 차례로 설명함.';
    expect([...over90].length).toBeGreaterThan(90);
    expect(sentenceStructureProblems(over90, [1]).join()).toContain('90자');

    const chained = '산화 환원 실험을 수행하고 전자 이동을 비교하며 철의 부식 사례를 정리해서 발표함.';
    expect(countConnectorChain(chained)).toBeGreaterThan(2);
    expect(sentenceStructureProblems(chained, [1]).join()).toContain('연결어미 사슬');

    const stuffed = '산화 환원 원리를 정리하고, 엘니뇨 기상 변화를 분석하며, 전자기 유도 실험을 수행함.';
    expect(countCoreTopics(stuffed)).toBeGreaterThan(2);
    expect(sentenceStructureProblems(stuffed, [1, 2, 3]).join()).toContain('핵심 소재 과다');
    expect(sentenceStructureProblems(stuffed, [1, 2, 3]).join()).toContain('근거 문항 과다');

    const tangled = '운동에너지가 전기에너지로 전환된다는 내용을 수업 시간의 실험으로 직접 배운 점을 정리함.';
    expect(maxModifierClauseLength(tangled).maxChars).toBeGreaterThan(38);
    expect(sentenceStructureProblems(tangled, [1]).join()).toContain('수식절 길이 초과');

    const withQualityBlock = '올해 겨울 기온이 오른 원인을 자료로 분석함.';
    expect(sentenceStructureProblems(withQualityBlock, [1]).join()).toContain('relative-time');

    const literalComp = '자료 해석력을 발휘해 실험 결과를 정리함.';
    expect(sentenceStructureProblems(literalComp, [1], { competency: '자료 해석력', checkCompetencyLiteral: true }).join()).toContain('역량 이름');
  });

  it('4-33(마): 소유자 지적 문장(소재 과다·억지 연결)은 표현 월드컵 후보 검사에서 반드시 막힘', () => {
    const owner =
      '전력 수요가 커진다는 전기차와 데이터센터 관련 뉴스를 발전 방식의 장단점과 연결해 보고 이상기후 소식을 접하며 엘니뇨를 떠올려 기후 변화가 전 세계에 미치는 영향을 생각함.';
    const probs = sentenceStructureProblems(owner, [1]);
    expect(probs.length).toBeGreaterThan(0);
    expect(probs.join()).toContain('90자');
    expect(probs.join()).toMatch(/연결어미 사슬|핵심 소재 과다/);
    const viaTask = sentencePairTask.check!(
      { options: [{ text: owner, evidenceQuestionNos: [1], compliance: [] }, { text: '코일 속 자석의 이동 방향에 따라 달라지는 유도 전류를 실험으로 확인함.', evidenceQuestionNos: [1], compliance: [] }] },
      baseInput,
    );
    expect(viaTask.some((p) => p.startsWith('표현 1:'))).toBe(true);
  });

  it('좋은 예 3개: 40~90자·소재 1~2개·연결어미 2회 이하의 자연스러운 문장은 모두 통과', () => {
    const goods = [
      '코일 속 자석의 이동 방향에 따라 달라지는 유도 전류를 실험으로 확인함.',
      '실험에서 측정한 전류 값을 표로 정리하고 모둠원에게 변화 규칙을 설명함.',
      '그래프의 기울기를 비교 분석하여 전압과 전류의 비례 관계를 도출함.',
    ];
    for (const g of goods) {
      expect(sentenceStructureProblems(g, [1], { competency: '자료 해석력', checkCompetencyLiteral: true })).toEqual([]);
    }
  });

  it('어순만 바꾼 쌍은 막고, 같은 사실·비슷한 길이·다른 말투/어휘/끝맺음 쌍은 통과', () => {
    const swapA = '실험 과정에서 자석의 이동 방향에 따른 유도 전류를 관찰함.';
    const swapB = '자석의 이동 방향에 따른 유도 전류를 실험 과정에서 관찰함.';
    expect(isWordOrderSwapOnly(swapA, swapB)).toBe(true);
    const badProblems = sentencePairTask.check!(
      { options: [{ text: swapA, evidenceQuestionNos: [1], compliance: [] }, { text: swapB, evidenceQuestionNos: [1], compliance: [] }] },
      baseInput,
    );
    expect(badProblems.join()).toContain('어순만 바뀐');

    const goodPairs: [string, string][] = [
      [
        '자석의 이동 방향에 따라 전류가 바뀌는 현상을 실험으로 확인함.',
        '코일 근처에서 자석을 움직여 유도 전류의 방향 변화를 관찰함.',
      ],
      [
        '측정값을 표로 묶어 정리하며 변화의 흐름을 또렷하게 설명함.',
        '실험 자료를 체계적으로 분류해 규칙이 드러나도록 풀어냄.',
      ],
      [
        '그래프 기울기의 차이를 비교하여 전압과 전류의 관계를 도출함.',
        '수치 자료의 기울기를 분석하여 두 변인의 비례 원리를 밝힘.',
      ],
    ];
    for (const [a, b] of goodPairs) {
      expect(isWordOrderSwapOnly(a, b)).toBe(false);
      expect(
        sentencePairTask.check!(
          { options: [{ text: a, evidenceQuestionNos: [1], compliance: [] }, { text: b, evidenceQuestionNos: [1], compliance: [] }] },
          baseInput,
        ),
      ).toEqual([]);
    }
  });

  it('4-33(라): realAi.sentencePair가 light 되읽기 검토에서 부자연스럽다고 하면 사유를 붙여 1회 재생성함', async () => {
    clearKeys();
    localStorage.clear();
    sessionStorage.clear();
    resetSettingsCache();
    setMock(false);
    addKey({ name: '학교', value: FAKE_ANT_KEY, kind: 'anthropic' });

    const firstPair = {
      options: [
        { text: '자석의 이동 방향에 따른 전류 변화를 실험으로 확인함.', evidenceQuestionNos: [1], compliance: [] },
        { text: '코일 근처 자석 움직임으로 유도 전류의 방향 변화를 관찰함.', evidenceQuestionNos: [1], compliance: [] },
      ],
    };
    const secondPair = {
      options: [
        { text: '코일과 자석의 상대 운동으로 유도 전류 방향을 확인함.', evidenceQuestionNos: [1], compliance: [] },
        { text: '자석의 움직임에 따라 달라지는 전류 방향을 실험으로 밝힘.', evidenceQuestionNos: [1], compliance: [] },
      ],
    };
    const f = mockFetch([
      ok(firstPair),
      ok({ natural: false, issues: ['표현 2의 조사 생략이 어색함'] }),
      ok(secondPair),
    ]);
    const real = makeRealAi({ fetch: f.fetch, sleep: async () => {} });
    const res = await real.sentencePair({
      questions: [{ no: 1, title: '기억에 남는 실험은?' }],
      student: { name: '가상 학생 1', comps: ['자료 해석력'], answers: { 1: '코일과 자석의 상대 운동 실험에서 전류 방향을 관찰했다' } },
      comp: '자료 해석력',
      chosen: [],
      carried: [],
      rejected: [],
      requests: [],
      globalRequests: [],
      trail: [],
      toneSamples: [],
    });
    expect(f.calls).toHaveLength(3);
    expect(f.calls[1]!.body.model).toBe('claude-sonnet-5-5');
    expect(JSON.stringify(f.calls[2]!.body)).toContain('조사 생략이 어색함');
    expect(res).toEqual([secondPair.options[0]!.text, secondPair.options[1]!.text]);
  });

  it('4-33(바) & 4-4: keywords 후보 이름·설명 품질 위반 및 유사 역량 이름 겹침을 막음', () => {
    expect(keywordNameCore('자료 해석')).toBe(keywordNameCore('자료 해석력'));
    expect(keywordNameCore('자료 해석력')).toBe(keywordNameCore('자료 해석 능력'));
    const kwInput = {
      mode: 'subject' as const,
      subjectName: '통합과학',
      questions: [{ no: 1, text: '활동은?' }],
      students: [{ label: '학생 A', answers: [{ no: 1, text: '실험 자료를 표로 정리해 발표함' }] }],
    };
    const bad = {
      candidates: [
        { id: 1, name: '자료 해석력', description: '자료를 표로 정리함.', action: '표 정리', criterion: '수치 비교', coreCompetency: '지식정보처리 역량' as const, examples: [{ student: '학생 A', questionNo: 1, quote: '실험 자료를 표로 정리' }] },
        { id: 2, name: '자료 해석 능력', description: '올해 자료를 정리함.', action: '그래프 해석', criterion: '추세 분석', coreCompetency: '지식정보처리 역량' as const, examples: [{ student: '학생 A', questionNo: 1, quote: '실험 자료를 표로 정리' }] },
      ],
    };
    const probs = keywordsTask.check!(bad, kwInput);
    expect(probs.join()).toContain('유사한 역량 이름 중복(4-4)');
    expect(probs.join()).toContain('역량 설명 품질 위반(relative-time)');
  });
});

describe('4-41 & 4-36: 소유자 캡처 문장 회귀 시험(수동 노출 막음 + 속마음·감상 경고)', () => {
  it('소유자 캡처 3문장을 반드시 적발함(뉴스 수동 노출 block, 흥미·감상 warn)', () => {
    const captured =
      '전자기 유도에 흥미를 보임. ' +
      '이 실험에서 운동에너지가 전기에너지로 전환된다는 내용을 실험으로 배운 점을 좋게 느끼고 유도 전류의 방향을 가장 기억에 남는 탐구로 꼽음. ' +
      '뉴스에서 엘니뇨로 따뜻한 겨울이 지속될 것이라는 내용을 접함.';
    const issues = checkQuality(captured);
    // 3번 문장: 뉴스 수동 노출 → 반드시 block
    expect(issues.some((i) => i.id === 'passive-outside-exposure' && i.level === 'block' && i.sentenceNo === 3)).toBe(true);
    // 2번 문장: 좋게 느끼고 / 기억에 남는 탐구로 꼽음 → inner-state-only warn
    expect(issues.some((i) => i.id === 'inner-state-only' && i.level === 'warn' && i.sentenceNo === 2)).toBe(true);
    // 1번 문장 단독: 관찰 가능한 행동 없는 흥미 서술 → inner-state-only warn
    expect(checkQuality('전자기 유도에 흥미를 보임.').some((i) => i.id === 'inner-state-only' && i.level === 'warn')).toBe(true);
  });

  it('4-36 & 4-41 좋은 예 3개: 관찰 행동·체크 활동과 결합하면 모두 통과', () => {
    const goods = [
      '코일과 자석의 상대 운동 실험에서 유도 전류의 방향을 측정해 표로 정리하고 원리를 이해함.',
      '엘니뇨가 겨울철 강수 분포에 미치는 영향을 기상 자료로 분석해 모둠 발표에서 설명함.',
      '에너지 전환 실험 결과를 그래프로 비교하며 운동에너지가 전기에너지로 바뀌는 조건을 도출함.',
    ];
    for (const g of goods) {
      const issues = checkQuality(g, { activities: ['모둠 발표'] });
      expect(issues.filter((i) => i.id === 'passive-outside-exposure' || i.id === 'inner-state-only')).toEqual([]);
    }
  });
});

describe('AI 티 장부: 학생 간 같은 틀 반복 탐지(findTemplateRepeats)', () => {
  it('3명 이상이 같은 틀을 반복하면 경고, 서로 다른 구조 3명은 통과', () => {
    const badDocs = [
      { id: '1', text: '처음에는 산화 환원을 어렵게 느낌. 이후 산화 환원을 이해함.' },
      { id: '2', text: '처음에는 복사 평형을 어렵게 느낌. 이후 복사 평형을 이해함.' },
      { id: '3', text: '처음에는 전자기 유도를 어렵게 느낌. 이후 전자기 유도를 이해함.' },
    ];
    expect(findTemplateRepeats(badDocs).length).toBeGreaterThan(0);

    const goodDocs = [
      { id: '1', text: '산화와 환원의 전자 이동을 도식으로 정리함. 철의 부식 사례를 발표함. 실험 자료를 근거로 설명함.' },
      { id: '2', text: '지시약 색 변화를 측정해 용액을 분류함. 중화열 그래프를 작성함. 모둠 토론에서 의견을 조율함.' },
      { id: '3', text: '코일 감은 수에 따른 전류 세기를 기록함. 발전기 원리를 모형으로 구현함. 오차 원인을 비교 분석함.' },
    ];
    expect(findTemplateRepeats(goodDocs)).toEqual([]);
  });
});

describe('4-37 & 4-40: 검수 비지적 제외 및 교정 뒤 검수 상태 동기화', () => {
  it('4-40: 「문제 없음·일치함·문제가 되지 않음」 결론 항목은 비지적으로 판별·제외됨', () => {
    expect(isNonIssueReason('학생 응답과 일치하여 문제 없음.')).toBe(true);
    expect(isNonIssueReason('응답에 근거가 있어 문제가 되지 않음')).toBe(true);
    expect(isNonIssueReason('학생 응답과 일치함')).toBe(true);
    // 실제 지적은 제외되지 않음
    expect(isNonIssueReason('응답에는 조금 이해했다고 했으나 깊이 이해함으로 부풀림')).toBe(false);
    expect(isNonIssueReason('응답에 없는 발표 활동을 새로 추가함')).toBe(false);
    expect(isNonIssueReason('특정 학교명이 본문에 포함됨')).toBe(false);

    const sanitized = sanitizeReviewOutput({
      violations: [
        { quote: '학교', clause: '1-3', reason: '기재요령 위반에 해당하지 않아 문제 없음', suggestion: '' },
        { quote: '특정고', clause: '1-3', reason: '특정 학교명이 본문에 포함됨', suggestion: '학교명 삭제' },
      ],
      evidenceIssues: [
        { quote: '관찰함', type: 'not_in_response', reason: '학생 응답과 일치함', suggestion: '' },
        { quote: '깊이 분석함', type: 'exaggerated', reason: '응답보다 정도를 부풀림', suggestion: '분석함' },
      ],
    });
    expect(sanitized.violations).toHaveLength(1);
    expect(sanitized.evidenceIssues).toHaveLength(1);
  });

  it('4-37: 교정이 인용 구절을 고치면 st.review의 quoteFound=false, status=applied로 갱신됨', async () => {
    setMock(false);
    setPolishRunner(null);
    const w = emptyWork();
    w.survey = {
      fileName: 'sample.xlsx',
      table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '탐구'], rows: [['10101', '학생가', '철못을 소금물과 맹물에 각각 넣어 두고 철이 녹스는 산화 반응을 일주일 동안 관찰함']] },
      detected: {
        columns: [],
        questions: [{ no: 1, col: 2, title: '탐구', short: false }],
        students: [{ row: 0, studentId: '10101', name: '학생가', answers: { 1: '철못을 소금물과 맹물에 각각 넣어 두고 철이 녹스는 산화 반응을 일주일 동안 관찰함' } }],
        missingIdentity: false,
      },
      useQuestions: [1],
      title: '통합과학',
      common: true,
      firstSemester: '',
    };
    const initial = '철이 산소와 결합해 녹스는 산화 반응을 깊이 관찰하고 원리를 정리함.';
    const fixed = '철이 산소와 결합해 녹스는 산화 반응을 관찰하고 원리를 정리함.';
    const stub: AiTasks = {
      keywords: async () => [],
      virtualStudents: async () => [],
      sentencePair: async () => ['a', 'b'],
      styleGuide: async () => '',
      columnRoles: async ({ detected }) => detected,
      draft: async () => ({ enough: true, comps: [], picked: [], draft: initial }),
      review: async () => [
        { stage: 3, quote: '깊이 관찰하고', message: '부풀림: 정도어 제거' },
        { stage: 3, quote: '원리를 정리함', message: '응답과 일치함' },
      ],
    };
    setRealAi(stub);
    setPolishRunner(async () => ({
      polished: fixed,
      changes: [{ before: '깊이 관찰하고', after: '관찰하고', reason: '부풀림 완화' }],
      factSuspects: [],
      unresolved: [],
    }));
    await runDraft('subj', w, 0);
    const rev = student(w, 0).review ?? [];
    expect(rev).toHaveLength(2);
    expect(rev[0]).toMatchObject({ quote: '깊이 관찰하고', quoteFound: false, status: 'applied' });
    expect(rev[1]).toMatchObject({ quote: '원리를 정리함', quoteFound: true, status: 'dismissed' });
    expect(reconcileReviewIssues([{ quote: '관찰하고', message: '확인 필요' }], fixed)[0]).toMatchObject({ quoteFound: true, status: 'open' });
    setRealAi(null);
    setPolishRunner(null);
  });
});

describe('4-38: 학생 응답 오타 전처리(가림 순서 충돌 없음) + 한 초안 내 용어 표기 통일', () => {
  it('확실한 오타(살림 벌채→산림 벌채, 엘리뇨→엘니뇨)만 고치고 단독 살림은 건드리지 않음', () => {
    const res = fixResponseTypos({
      1: '살림 벌채가 엘리뇨와 지구 온난와에 미치는 역활을 조사했다',
      2: '집안 살림을 도우며 전기 요금을 아끼는 방법을 찾았다',
    });
    expect(res.answers[1]).toBe('산림 벌채가 엘니뇨와 지구 온난화에 미치는 역할을 조사했다');
    expect(res.answers[2]).toBe('집안 살림을 도우며 전기 요금을 아끼는 방법을 찾았다');
    expect(res.fixes.map((f) => `${f.questionNo}:${f.from}->${f.to}`)).toEqual([
      '1:살림 벌채->산림 벌채',
      '1:엘리뇨->엘니뇨',
      '1:지구 온난와->지구 온난화',
      '1:역활->역할',
    ]);
  });

  it('runDraft에서 maskSurvey 뒤 오타를 교정해 AI에 보내고 StudentWork.typoFixes에 기록함(학생 이름 유출 없음)', async () => {
    setMock(false);
    setPolishRunner(null);
    const w: Work = emptyWork();
    w.mask = true;
    w.survey = {
      fileName: 'sample.xlsx',
      table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '탐구'], rows: [['10101', '김민수', '김민수와 함께 살림 벌채가 지역 기온과 토양 유실에 주는 영향을 자료로 조사하고 발표함']] },
      detected: {
        columns: [],
        questions: [{ no: 1, col: 2, title: '탐구', short: false }],
        students: [{ row: 0, studentId: '10101', name: '김민수', answers: { 1: '김민수와 함께 살림 벌채가 지역 기온과 토양 유실에 주는 영향을 자료로 조사하고 발표함' } }],
        missingIdentity: false,
      },
      useQuestions: [1],
      title: '통합과학',
      common: true,
      firstSemester: '',
    };
    let sentAnswer = '';
    setRealAi({
      keywords: async () => [],
      virtualStudents: async () => [],
      sentencePair: async () => ['a', 'b'],
      styleGuide: async () => '',
      columnRoles: async ({ detected }) => detected,
      draft: async (a) => {
        sentAnswer = a.student.answers[1] ?? '';
        return { enough: true, comps: [], picked: [], draft: '산림 벌채의 영향을 조사해 발표함.' };
      },
      review: async () => [],
    });
    await runDraft('subj', w, 0);
    expect(sentAnswer).not.toContain('김민수');
    expect(sentAnswer).toContain('산림 벌채');
    expect(student(w, 0).typoFixes).toEqual([{ from: '살림 벌채', to: '산림 벌채', questionNo: 1 }]);
    setRealAi(null);
  });

  it('한 초안 안 이표기(산림/삼림)·띄어쓰기 혼용(온실효과/온실 효과) 탐지', () => {
    expect(findIntraDraftTermInconsistencies('산림 벌채와 삼림 보전을 함께 조사함.').length).toBeGreaterThan(0);
    expect(findIntraDraftTermInconsistencies('온실효과를 설명하고 온실 효과의 원인을 정리함.').length).toBeGreaterThan(0);
    expect(findIntraDraftTermInconsistencies('산림 보전 방안을 조사하고 온실효과의 원리를 정리함.')).toEqual([]);
  });
});

describe('4-39: 근거 있는 역량 개수 상한 제거 및 분량 부족 시 뒤순위 축소 경고', () => {
  const input: DraftInput = {
    mode: 'subject',
    subjectName: '통합과학',
    questions: [{ no: 1, text: '활동은?' }],
    student: { label: '학생 A', answers: [{ no: 1, text: '실험을 설계하고 자료를 해석해 모둠원과 토론하여 발표함' }] },
    competencyOrder: ['자료 해석력', '탐구 설계', '협업 조율', '진로 연결'],
    styleGuide: '',
    targetBytes: 750,
    maxBytes: 900,
  };
  const ev = (...names: string[]) => names.map((name) => ({ name, reason: '근거 있음', questionNos: [1] }));

  it('스키마와 순위 검사가 3~4개 역량 선택을 모두 허용함(maxItems 2 제거)', () => {
    const out4: DraftOutput = {
      status: 'ok',
      evidencedCompetencies: ev('자료 해석력', '탐구 설계', '협업 조율', '진로 연결'),
      selected: ['자료 해석력', '탐구 설계', '협업 조율', '진로 연결'],
      sentences: [{ text: '실험을 설계하고 자료를 해석해 모둠원과 토론하여 발표함.', questionNos: [1], evidence: '실험을 설계하고 자료를 해석' }],
      insufficientReason: '',
      compliance: [],
    };
    expect(validateSchema(draftSchema, out4)).toEqual([]);
    expect(rankProblems(out4, input)).toEqual([]);
    expect(capacityCompetencyNote(out4, input)).toBeNull();
  });

  it('분량 한도로 뒤순위 역량을 줄인 경우와 분량 여유인데 빠진 경우를 경고로 구분해 기록함', () => {
    const longSentence = '실험에서 측정한 온도 변화를 표와 그래프로 정리해 원리를 설명하고 모둠원과 오차 원인을 비교 분석함. '.repeat(6).trim();
    const tightOut: DraftOutput = {
      status: 'ok',
      evidencedCompetencies: ev('자료 해석력', '탐구 설계', '협업 조율'),
      selected: ['자료 해석력', '탐구 설계'],
      sentences: [{ text: longSentence, questionNos: [1], evidence: '실험을 설계하고' }],
      insufficientReason: '',
      compliance: [],
    };
    expect(capacityCompetencyNote(tightOut, input)).toContain('분량 한도');
    expect(capacityCompetencyNote(tightOut, input)).toContain('협업 조율');

    const looseOut: DraftOutput = {
      ...tightOut,
      sentences: [{ text: '자료를 해석해 원리를 설명함.', questionNos: [1], evidence: '자료를 해석해' }],
    };
    expect(capacityCompetencyNote(looseOut, input)).toContain('분량 여유');
    expect(draftTask.softCheck!(looseOut, input).note.join()).toContain('협업 조율');
  });
});
