// @vitest-environment node
// 동아리 모드(접수 3): 다섯 작업 프롬프트가 동아리 기준으로 바뀌고, 동아리명·이수시간은 본문에서 거부.
import { describe, expect, it } from 'vitest';
import {
  CLUB_COMPETENCIES, clubBodyProblems, draftTask, keywordsTask, modeFocus, reviewTask, roleQuestionNos, runTask,
  sentencePairTask, validateSchema, virtualStudentsTask, type GenerateJSONParams, type Provider,
} from '../../src/ai';

function seqProvider(replies: unknown[]): Provider & { calls: GenerateJSONParams[] } {
  const calls: GenerateJSONParams[] = [];
  return {
    id: 'anthropic',
    model: 'fake',
    calls,
    async generateJSON<T>(params: GenerateJSONParams) {
      calls.push(params);
      const data = replies[Math.min(calls.length - 1, replies.length - 1)];
      const errs = validateSchema(params.schema, data);
      if (errs.length) throw new Error(errs.join('; '));
      return { data: data as T, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }, model: 'fake' };
    },
  };
}

const questions = [
  { no: 1, text: '동아리에서 맡은 역할은 무엇인가요?' },
  { no: 2, text: '활동하며 달라진 점은?' },
];
const students = [
  { label: '학생 A', answers: [{ no: 1, text: '촬영 담당' }, { no: 2, text: '편집을 배움' }] },
  { label: '학생 B', answers: [{ no: 1, text: '기록 담당' }, { no: 2, text: '회의를 정리함' }] },
];
const base = { subjectName: '방송반', questions, students, competencyOrder: ['역할 수행', '협력', '성장', '책임감'] };

describe('역할 문항 찾기', () => {
  it('문항 글에 역할·맡은·담당이 있으면 역할 문항', () => {
    expect(roleQuestionNos(questions)).toEqual([1]);
    expect(roleQuestionNos([{ no: 3, text: '어떤 일을 담당했나요?' }, { no: 4, text: '느낀 점' }])).toEqual([3]);
  });
});

describe('모드별 프롬프트', () => {
  it('과목 모드는 추가 지시 없음', () => {
    for (const k of ['keywords', 'virtual', 'sentence', 'draft', 'review'] as const) expect(modeFocus('subject', k, questions)).toBe('');
  });

  it('다섯 작업 모두 club이면 동아리 기준이 들어가고 subject면 없음', () => {
    const vs = { label: '가상 학생 1', competencies: ['역할 수행'], answers: [{ questionNo: 1, text: '촬영 담당', sourceStudents: ['학생 A', '학생 B'] }] };
    const builds = (mode: 'subject' | 'club') => [
      keywordsTask.build({ mode, ...base }).system,
      virtualStudentsTask.build({ mode, ...base }).system,
      sentencePairTask.build({ mode, subjectName: '방송반', student: vs, questions, competency: '역할 수행', chosenSentences: [], rejectedSentences: [] }).system,
      draftTask.build({ mode, subjectName: '방송반', questions, student: students[0]!, competencyOrder: base.competencyOrder, styleGuide: '', targetBytes: 500, maxBytes: 1500 }).system,
      reviewTask.build({ mode, subjectName: '방송반', questions, student: students[0]!, draft: '촬영을 맡음.' }).system,
    ];
    const club = builds('club');
    for (const s of club) expect(s).toContain('## 동아리활동 기준');
    for (const s of club.slice(1)) expect(s).toContain('동아리명');
    const [kw, vsys, sp, dr, rv] = club;
    expect(kw).toContain(CLUB_COMPETENCIES.join(', '));
    expect(kw).toContain('문항 1');
    for (const s of [vsys, sp, dr]) {
      expect(s).toContain('맡은 실제 역할 → 그 역할로 한 일 → 그 뒤 달라진 점');
      expect(s).toContain('참여도, 협력도, 열성도, 특별한 활동실적');
      expect(s).toContain('역할을 묻는 문항(문항 1)');
      expect(s).toContain('이수시간');
    }
    expect(vsys).toContain('맡은 역할이 서로 다르게');
    expect(rv).toContain('동아리명·이수시간 본문 기재 금지');
    for (const s of builds('subject')) expect(s).not.toContain('## 동아리활동 기준');
  });
});

describe('동아리 본문 금지', () => {
  it('동아리명·이수시간 찾기', () => {
    expect(clubBodyProblems('방송 반에서 촬영을 맡음.', '방송반')).toEqual(['동아리명(방송반)을 본문에 씀']);
    expect(clubBodyProblems('34시간 동안 활동함.', '방송반')).toEqual(['이수시간을 본문에 씀']);
    expect(clubBodyProblems('12 차시에 걸쳐 참여함.', '방송반')).toEqual(['이수시간을 본문에 씀']);
    // 이름이 비었거나 일반 낱말 「동아리」면 이름 검사 안 함
    expect(clubBodyProblems('동아리 활동에 성실히 참여함.', '동아리')).toEqual([]);
    expect(clubBodyProblems('촬영을 맡음.', '')).toEqual([]);
  });

  it('동아리 초안에 동아리명이 있으면 받지 않고 다시 요청', async () => {
    const out = (text: string) => ({
      status: 'ok',
      evidencedCompetencies: [{ name: '역할 수행', reason: '촬영을 맡음', questionNos: [1] }],
      selected: ['역할 수행'],
      sentences: [{ text, questionNos: [1], evidence: '촬영 담당' }],
      insufficientReason: '',
      compliance: [],
    });
    const p = seqProvider([out('방송반에서 촬영을 맡아 편집을 배움.'), out('촬영을 맡아 편집을 배움.')]);
    const res = await runTask(p, draftTask, { mode: 'club', subjectName: '방송반', questions, student: students[0]!, competencyOrder: base.competencyOrder, styleGuide: '', targetBytes: 500, maxBytes: 1500 });
    expect(p.calls).toHaveLength(2);
    expect(p.calls[1]!.user).toContain('동아리명(방송반)을 본문에 씀');
    expect(res.data.sentences[0]!.text).toBe('촬영을 맡아 편집을 배움.');
  });

  it('과목 모드는 과목명이 본문에 있어도 이 검사로 거부하지 않음', async () => {
    const p = seqProvider([{ status: 'ok', evidencedCompetencies: [], selected: [], sentences: [{ text: '통합과학 실험을 설계함.', questionNos: [1], evidence: '촬영 담당' }], insufficientReason: '', compliance: [] }]);
    await runTask(p, draftTask, { mode: 'subject', subjectName: '통합과학', questions, student: students[0]!, competencyOrder: ['a'], styleGuide: '', targetBytes: 500, maxBytes: 1500 });
    expect(p.calls).toHaveLength(1);
  });
});
