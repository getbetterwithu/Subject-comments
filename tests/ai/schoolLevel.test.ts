// 280: 학교급·학년이 AI 지시문에 들어가는지(중1 수학 말투 미리보기에 이차함수·판별식이 나오던 것)
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CACHEABLE_PREFIX, CACHEABLE_PREFIX_MIDDLE, COMMON_WRITING_RULES, GISAEYORYEONG_KNOWLEDGE, GISAEYORYEONG_MIDDLE_KNOWLEDGE,
  type Provider, type GenerateJSONParams, type ToneDecision,
  curriculumScope, draftTask, materialTask, modeName, reviewTask, runTask, schoolLabel, schoolOfInput, tonePairsTask, tonePreviewTask,
  verifyTask, writeTask, emptyUsage,
} from '../../src/ai';

const MIDDLE1 = { level: 'middle' as const, grade: 1 };
const tone: ToneDecision = { readings: [], rules: [], undecided: [], samples: [], rejected: [], past: [], requests: [] } as unknown as ToneDecision;

/** 보낸 요청을 적어 두고 정한 답을 돌려주는 가짜 프로바이더 */
function fake(data: unknown): Provider & { seen: GenerateJSONParams[] } {
  const p: Provider & { seen: GenerateJSONParams[] } = {
    id: 'anthropic', model: 'fake', seen: [],
    async generateJSON<T>(params: GenerateJSONParams) {
      p.seen.push(params);
      return { data: data as T, usage: emptyUsage(), model: 'fake' };
    },
  };
  return p;
}

describe('학교급 이름과 지어내기 범위', () => {
  it('학교급이 있어야 이름을 붙이고, 학년은 1~3만', () => {
    expect(schoolLabel(MIDDLE1)).toBe('중학교 1학년');
    expect(schoolLabel({ level: 'high' })).toBe('고등학교');
    expect(schoolLabel({ level: 'middle', grade: 5 })).toBe('중학교');
    expect(schoolLabel({ grade: 1 })).toBe('');
    expect(schoolLabel(undefined)).toBe('');
  });

  it('기록 이름: 학교급을 모르면 예전 그대로, 알면 과목 이름 뒤에 붙음', () => {
    expect(modeName('subject', '수학')).toBe('과목별 세부능력 및 특기사항(과목: 수학)');
    expect(modeName('subject', '수학', MIDDLE1)).toBe('과목별 세부능력 및 특기사항(과목: 수학, 중학교 1학년)');
    expect(modeName('club', '과학탐구반', { level: 'middle' })).toBe('동아리활동 특기사항(동아리: 과학탐구반, 중학교)');
  });

  it('지어내기 범위: 중학교면 중학교 교육과정 안, 모르면 고등 과목 내용 금지', () => {
    expect(curriculumScope(MIDDLE1)).toContain('중학교 1학년 학생이 배우는 중학교 교육과정 안에서만');
    expect(curriculumScope(MIDDLE1)).toContain('고등학교 과목(공통수학, 통합과학 등)에서 처음 배우는 개념은 쓰지 않고');
    expect(curriculumScope({ level: 'high', grade: 2 })).toContain('고등학교 2학년 학생이 배우는 고등학교 교육과정');
    expect(curriculumScope(undefined)).toContain('고등학교 과목에서 처음 배우는 개념은 쓰지 않는다');
  });

  it('입력에서 학교급 읽기(단계별 쓰기는 base 안)', () => {
    expect(schoolOfInput({ school: MIDDLE1 })).toEqual(MIDDLE1);
    expect(schoolOfInput({ base: { school: MIDDLE1 } })).toEqual(MIDDLE1);
    expect(schoolOfInput({})).toBeUndefined();
    expect(schoolOfInput(null)).toBeUndefined();
  });
});

describe('말투 미리보기 지시문(중1 수학)', () => {
  it('자료가 없으면 학교급·학년과 선생님이 넣은 활동 안에서 지어내게 함', () => {
    const p = tonePreviewTask.build({ mode: 'subject', subjectName: '수학', tone, school: MIDDLE1, activities: ['소수 찾기 활동', '음수 계산 활동'] });
    expect(p.system).toContain('(과목: 수학, 중학교 1학년)');
    expect(p.system).toContain('「이 수업의 활동」 가운데 두 가지를 골라 지어낸다');
    expect(p.system).toContain('중학교 1학년 학생이 배우는 중학교 교육과정 안에서만');
    expect(p.system).not.toContain('흔히 볼 수 있는 활동 두 가지로');
    expect(p.user).toContain('## 학교급과 학년\n중학교 1학년');
    expect(p.user).toContain('## 이 수업의 활동(선생님이 넣은 것)\n- 소수 찾기 활동\n- 음수 계산 활동');
    expect(p.user).toContain('(없음: 지어낼 것)');
  });

  it('올린 응답이 있으면 그것을 담고 활동 목록은 넣지 않음', () => {
    const p = tonePreviewTask.build({ mode: 'subject', subjectName: '수학', tone, school: MIDDLE1, material: ['1부터 50까지 소수를 체로 걸러 찾음'], activities: ['소수 찾기 활동'] });
    expect(p.user).toContain('- 1부터 50까지 소수를 체로 걸러 찾음');
    expect(p.user).not.toContain('이 수업의 활동');
    expect(p.system).toContain('빠짐없이 담고');
    expect(p.user).toContain('## 학교급과 학년\n중학교 1학년');
  });

  it('학교급을 모르면 예전 지시에 고등 과목 내용 금지만 더함', () => {
    const p = tonePreviewTask.build({ mode: 'subject', subjectName: '수학', tone });
    expect(p.system).toContain('(과목: 수학)');
    expect(p.system).toContain('수업 장면에서 흔히 볼 수 있는 활동 두 가지로 지어낸다');
    expect(p.system).toContain('고등학교 과목에서 처음 배우는 개념은 쓰지 않는다');
    expect(p.user).not.toContain('학교급과 학년');
  });

  it('중학교 미리보기 호출은 맨 앞 고정 문서가 중학교 기재요령', async () => {
    const f = fake({ sentences: ['소수를 체로 걸러 찾아 표로 정리함.'] });
    await runTask(f, tonePreviewTask, { mode: 'subject', subjectName: '수학', tone, school: MIDDLE1 });
    expect(f.seen[0]!.cacheable).toBe(CACHEABLE_PREFIX_MIDDLE);
    expect(f.seen[0]!.cacheable).not.toContain('기재요령(고등학교)');
  });
});

describe('말투 고르기 10문제(소재를 지어낼 때)', () => {
  it('학교급·학년 교육과정 안에서 고르게 함', () => {
    const p = tonePairsTask.build({ mode: 'subject', subjectName: '수학', seed: 1, school: MIDDLE1 });
    expect(p.system).toContain('(과목: 수학, 중학교 1학년)');
    expect(p.system).toContain('교과 내용은 사실에 맞아야 한다. 교과 내용은 중학교 1학년 학생이 배우는 중학교 교육과정 안에서만');
  });
});

describe('단계별 쓰기의 쓰는 사람', () => {
  const base = { mode: 'subject' as const, subjectName: '수학', questions: [], student: { label: '학생 A', answers: [] }, competencyOrder: [], targetBytes: 750, maxBytes: 825, tone };
  it('중학교면 중학교 교사, 모르면 예전 그대로', () => {
    const mid = writeTask.build({ base: { ...base, school: MIDDLE1 }, scenes: [] });
    expect(mid.system).toContain('당신은 글을 잘 쓰는 중학교 교사다.');
    expect(mid.system).toContain('(과목: 수학, 중학교 1학년)');
    expect(mid.system).not.toContain('고등학교 교사');
    expect(writeTask.build({ base, scenes: [] }).system).toContain('당신은 글을 잘 쓰는 고등학교 교사다.');
  });
});

describe('맨 앞 고정 문서(학교급별 고정 문자열 둘)', () => {
  it('모르거나 고등학교면 예전 그대로, 중학교면 중학교 발췌', async () => {
    const out = { status: 'insufficient', evidencedCompetencies: [], selected: [], sentences: [], insufficientReason: '없음', compliance: [] };
    const base = { mode: 'subject' as const, subjectName: '수학', questions: [{ no: 1, text: '배운 점' }], student: { label: '학생 A', answers: [{ no: 1, text: '소수' }] }, competencyOrder: ['탐구'], styleGuide: '', targetBytes: 750, maxBytes: 825 };
    for (const [school, want] of [[undefined, CACHEABLE_PREFIX], [{ level: 'high' as const }, CACHEABLE_PREFIX], [MIDDLE1, CACHEABLE_PREFIX_MIDDLE]] as const) {
      const f = fake(out);
      await runTask(f, draftTask, { ...base, ...(school ? { school } : {}) }, { maxAttempts: 1 }).catch(() => undefined);
      expect(f.seen[0]!.cacheable).toBe(want);
    }
  });

  it('검수·사실 확인도 학교급을 따르고, 고정 문서를 쓰지 않는 작업은 그대로 빈 문자열', async () => {
    const f = fake({ violations: [], evidenceIssues: [] });
    await runTask(f, reviewTask, { mode: 'subject', subjectName: '수학', school: MIDDLE1, questions: [], student: { label: '학생 A', answers: [] }, draft: '소수를 찾음.' }).catch(() => undefined);
    expect(f.seen[0]!.cacheable).toBe(CACHEABLE_PREFIX_MIDDLE);
    expect(f.seen[0]!.system).toContain('(과목: 수학, 중학교 1학년)');
    const v = fake({ issues: [] });
    await runTask(v, verifyTask, { mode: 'subject', subjectName: '수학', school: MIDDLE1, questions: [], student: { label: '학생 A', answers: [] }, sentences: ['소수를 찾음.'] });
    expect(v.seen[0]!.cacheable).toBe(CACHEABLE_PREFIX_MIDDLE);
    expect(materialTask.prefix).toBe('');
    expect(writeTask.prefix).toBe('');
  });

  it('고정 문자열이고, 끝의 공통 작성 규칙은 학교급과 상관없이 같음', () => {
    expect(CACHEABLE_PREFIX_MIDDLE).toBe(`${GISAEYORYEONG_MIDDLE_KNOWLEDGE}\n\n${COMMON_WRITING_RULES}`);
    expect(CACHEABLE_PREFIX).toBe(`${GISAEYORYEONG_KNOWLEDGE}\n\n${COMMON_WRITING_RULES}`);
    expect(CACHEABLE_PREFIX_MIDDLE).not.toBe(CACHEABLE_PREFIX);
  });
});

describe('중학교 기재요령 발췌', () => {
  const src = readFileSync('docs/source-gisaeyoryeong-2026-hs.txt', 'utf8');
  const flat = (s: string) => s.replace(/\s+/g, '');

  it('필수 조항이 있고 고등학교 전용 내용은 없음', () => {
    for (const needle of ['명사형 어미', '특수문자', 'AI를 활용하여 생성한 자료', '자기평가서', '학교명, 재단명', '3Byte', '동아리활동 영역은', '중학교의 ‘세부능력 및 특기사항’']) {
      expect(GISAEYORYEONG_MIDDLE_KNOWLEDGE).toContain(needle);
    }
    expect(GISAEYORYEONG_MIDDLE_KNOWLEDGE.startsWith('# 학교생활기록부 기재요령 발췌(중학교)')).toBe(true);
    expect(GISAEYORYEONG_MIDDLE_KNOWLEDGE).not.toContain('기재요령(고등학교)');
    expect(GISAEYORYEONG_MIDDLE_KNOWLEDGE).not.toContain('1･2를 합산하여 500자');
    expect(GISAEYORYEONG_MIDDLE_KNOWLEDGE).not.toContain('고등학교를 알 수 있는');
    // 공통 규칙이 가리키는 조항 번호(1-3, 1-4)는 고등학교 문서와 같은 자리
    expect(GISAEYORYEONG_MIDDLE_KNOWLEDGE).toContain('1-3. 기재 금지 사항');
    expect(GISAEYORYEONG_MIDDLE_KNOWLEDGE).toContain('1-4. 학교명 금지');
  });

  it('「」 안의 문구는 원문에 그대로 있음', () => {
    const quotes = [...GISAEYORYEONG_MIDDLE_KNOWLEDGE.matchAll(/「([^「」]+)」/g)].map((m) => m[1]!)
      // 원문 줄바꿈·쪽 번호 때문에 붙여 비교. 예시 괄호와 ※ 표시는 원문 쪽에서도 같음
      .filter((q) => q.length >= 12);
    expect(quotes.length).toBeGreaterThan(20);
    // 원문의 각주 번호(「기관명1)」)는 발췌에서 뺌
    const whole = flat(src.replace(/([가-힣])\d\)/g, '$1'));
    const missing = quotes.filter((q) => !whole.includes(flat(q)));
    expect(missing).toEqual([]);
  });
});
