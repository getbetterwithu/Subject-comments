import { describe, it, expect } from 'vitest';
import { polishTask, minPolishSimilarity, MIN_POLISH_SIMILARITY, MIN_POLISH_SIMILARITY_HEAVY, type PolishInput } from '../../src/ai/tasks/polish';
import { reviewTask } from '../../src/ai/tasks/review';

const baseInput = (over: Partial<PolishInput> = {}): PolishInput => ({
  mode: 'subject',
  recordKind: 'subject',
  subjectName: '통합과학',
  questions: [
    { no: 1, text: '처음에 어렵게 느꼈다가 이해한 개념을 쓰세요.' },
    { no: 2, text: '수업 중 탐구한 내용을 쓰세요.' },
  ],
  student: {
    label: '학생 A',
    answers: [
      { no: 1, text: '산화와 환원' },
      { no: 2, text: '철이 산소와 결합해 녹스는 실험을 관찰하고 원리를 정리함' },
    ],
  },
  draft: '올겨울 철이 공기 중 산소와 반응해 녹스는 현상을 산화 반응으로 해석함. 실험 결과를 표로 정리해 전자 이동 원리를 설명함.',
  maxBytes: 750,
  codeIssues: ['1번 문장(relative-time): 상대 시간어(올겨울)를 사용하여 시점이 흐려짐.'],
  reviewIssues: [],
  ...over,
});

describe('polishTask (교정 단계)', () => {
  it('경량 모델용 effort low와 내용 추가·삭제 금지·사실 의심 분리 규칙을 프롬프트에 담음', () => {
    const req = polishTask.build(baseInput());
    expect(req.effort).toBe('low');
    expect(req.system).toContain('내용 추가·삭제 금지');
    expect(req.system).toContain('검수 제안 단순 치환 금지');
    expect(req.system).toContain('factSuspects');
    expect(req.user).toContain('상대 시간어');
  });

  it('최소 수정으로 2차 코드 검사를 통과하면 check가 빈 배열을 반환함', () => {
    const input = baseInput();
    const out = {
      polished: '철이 공기 중 산소와 반응해 녹스는 현상을 산화 반응으로 해석함. 실험 결과를 표로 정리해 전자 이동 원리를 설명함.',
      changes: [{ before: '올겨울 철이', after: '철이', reason: '상대 시간어 제거' }],
      factSuspects: [],
      unresolved: [],
    };
    expect(polishTask.check?.(out, input)).toEqual([]);
  });

  it('빈 출력·바이트 초과·2차 코드 검사 위반·과도한 개작을 반려함', () => {
    const input = baseInput({ maxBytes: 180 });
    expect(polishTask.check?.({ polished: '   ', changes: [], factSuspects: [], unresolved: [] }, input).length).toBeGreaterThan(0);

    // 바이트 초과
    const longDraft = '철이 산소와 결합해 녹스는 산화 반응을 실험 자료로 분석하고 표로 정리해 발표함. '.repeat(5);
    expect(polishTask.check?.({ polished: longDraft, changes: [], factSuspects: [], unresolved: [] }, input).some((p) => p.includes('바이트 한도 초과'))).toBe(true);

    // 2차 코드 검사 위반(상대 시간어 잔존)
    const stillBad = {
      polished: '올겨울 철이 공기 중 산소와 반응해 녹스는 현상을 산화 반응으로 해석함. 실험 결과를 표로 정리해 전자 이동 원리를 설명함.',
      changes: [],
      factSuspects: [],
      unresolved: [],
    };
    expect(polishTask.check?.(stillBad, baseInput()).some((p) => p.includes('relative-time'))).toBe(true);

    // 과도한 전면 개작(어절 유사도 하한 미달)
    const rewritten = {
      polished: '지구 복사 평형과 대기 대순환의 원리를 도표로 분석해 기후 변화의 인과관계를 논리적으로 제시함.',
      changes: [],
      factSuspects: [],
      unresolved: [],
    };
    expect(polishTask.check?.(rewritten, baseInput()).some((p) => p.includes('어절 유사도'))).toBe(true);
  });

  it('지적이 문장 절반 이상에 몰리면 어절 유사도 하한을 완화함', () => {
    expect(minPolishSimilarity(baseInput({ codeIssues: ['1건'], reviewIssues: [] }))).toBe(MIN_POLISH_SIMILARITY);
    expect(minPolishSimilarity(baseInput({ codeIssues: ['1건', '2건'], reviewIssues: [] }))).toBe(MIN_POLISH_SIMILARITY_HEAVY);
  });
});

describe('reviewTask 문항 전제·제안 문구 보강', () => {
  it('프롬프트에 문항 전제 인정 기준과 제안 문구 상대 시간어·구어체 금지가 들어감', () => {
    const req = reviewTask.build({
      mode: 'subject',
      subjectName: '통합과학',
      questions: [{ no: 1, text: '처음에 어렵게 느꼈던 내용은?' }],
      student: { label: '학생 A', answers: [{ no: 1, text: '전자기 유도' }] },
      draft: '전자기 유도 실험에서 코일과 자석의 운동 방향을 비교해 원리를 정리함.',
    });
    expect(req.system).toContain('설문 문항 질문 자체에 전제된 내용');
    expect(req.system).toContain('상대 시간어');
    expect(req.system).toContain('교정 단계 참고용');
  });
});
