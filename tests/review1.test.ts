// 검토 1차 반영(제미나이 발견 1~8): 예전 저장본 대진, 부전승 분산, 역량 이름 형식, 문장 번호 맞춤, 근거 경계, 두 표현 부정 비교.
// 모두 합성 자료이며 실제 AI를 부르지 않는다.
import { describe, expect, it } from 'vitest';
import { acceptPlay, candidateKey, choose, curPair, newPlay, ranking, totalMatches, validOrder, type Play } from '../src/app/screens/cup.logic';
import { compName } from '../src/ai/tasks/common';
import { draftTask, pieceOwners, rankProblems, remapSentenceNo, structureWarnings, type DraftInput, type DraftOutput } from '../src/ai/tasks/draft';
import { virtualStudentsTask } from '../src/ai/tasks/virtualStudents';
import { quoteInAnswers, normalizeQuote } from '../src/rules/evidence';
import { countSentences, endsNegated, negationCount, sentencePairTask } from '../src/ai/tasks/sentencePair';
import { splitSentences as qualitySplit } from '../src/rules/qualityRules';
import type { Competency } from '../src/types';

const comps = (n: number): Competency[] => Array.from({ length: n }, (_, i) => ({ name: `역량${i + 1}`, core: '지식정보처리', example: '예' }));

/** 첫 자리가 늘 이기게 끝까지 진행 */
function playAll(p: Play): Play {
  let q = p;
  for (let guard = 0; !q.b.done && guard < 200; guard++) {
    const [x, y] = curPair(q.b);
    q = choose(q, x, y);
  }
  return q;
}

describe('1. 예전 저장본(candidateKey 없음) 대진', () => {
  const cs = comps(4);
  const old = (): unknown => {
    const p = playAll(newPlay(4, cs));
    return { b: p.b, hist: p.hist }; // 예전 저장본: b·hist 두 키뿐
  };
  it('후보 수가 맞으면 받아 주고 candidateKey를 채움', () => {
    const p = acceptPlay(cs, old());
    expect(p).not.toBeNull();
    expect(p!.candidateKey).toBe(candidateKey(cs));
  });
  it('완료된 예전 대진의 순위를 그대로 씀(빈 목록이 되지 않음)', () => {
    const o = old() as Play;
    expect(validOrder(cs, ranking(o.b), o)).toEqual(ranking(o.b));
  });
  it('후보 수가 다르면 받지 않음', () => {
    expect(acceptPlay(comps(5), old())).toBeNull();
  });
  it('키가 있는데 다르면 받지 않음', () => {
    const p = newPlay(4, cs);
    expect(acceptPlay(comps(4).map((c) => ({ ...c, name: c.name + '!' })), p)).toBeNull();
  });
});

describe('4. 홀수 후보 부전승 분산', () => {
  const byeCounts = (n: number): Map<number, number> => {
    const p = playAll(newPlay(n, comps(n)));
    const m = new Map<number, number>();
    for (const i of p.b.byes ?? []) m.set(i, (m.get(i) ?? 0) + 1);
    return m;
  };
  it.each([5, 17])('후보 %i개: 한 후보가 부전승을 두 번 받지 않고 대진이 끝남', (n) => {
    const p = playAll(newPlay(n, comps(n)));
    expect(p.b.done).toBe(true);
    expect(ranking(p.b)).toHaveLength(n);
    expect(Object.keys(p.b.out).length + (p.b.third !== null ? 1 : 0)).toBe(totalMatches(n));
    expect(Math.max(...byeCounts(n).values())).toBe(1);
  });
});

describe('2. 역량 이름 형식(「번호: 이름」과 「이름」)', () => {
  it('compName이 번호를 뗌', () => {
    expect(compName('1: 자료 해석력')).toBe('자료 해석력');
    expect(compName(' 자료  해석력 ')).toBe('자료 해석력');
  });
  const input: DraftInput = {
    mode: 'subject', subjectName: '통합과학', questions: [{ no: 1, text: '활동은?' }],
    student: { label: '학생 A', answers: [{ no: 1, text: '자석으로 자기장을 관찰했다' }] },
    competencyOrder: ['1: 자료 해석력', '2: 탐구력'], styleGuide: '', targetBytes: 600, maxBytes: 900,
  };
  const out = (names: string[], selected: string[]): DraftOutput => ({
    status: 'ok', evidencedCompetencies: names.map((name) => ({ name, reason: '근거', questionNos: [1] })), selected,
    sentences: [{ text: '자기장을 관찰함.', questionNos: [1], evidence: '자기장을 관찰했다' }], insufficientReason: '', compliance: [],
  });
  it('초안: 순수 이름을 내도 형식 오류가 아님', () => {
    expect(draftTask.check!(out(['자료 해석력'], ['자료 해석력']), input)).toEqual([]);
    expect(draftTask.check!(out(['1: 자료 해석력'], ['1: 자료 해석력']), input)).toEqual([]);
    expect(rankProblems(out(['자료 해석력', '탐구력'], ['자료 해석력']), input)).toEqual([]);
  });
  it('초안 프롬프트에 번호가 겹쳐 나가지 않음', () => {
    const user = draftTask.build(input).user;
    expect(user).toContain('1. 자료 해석력');
    expect(user).not.toContain('1. 1:');
  });
  it('가상 학생: 순수 이름 허용, 프롬프트 번호 겹침 없음', () => {
    const vin = { mode: 'subject' as const, subjectName: '통합과학', questions: [{ no: 1, text: '활동은?' }], students: [], competencyOrder: ['1: 가', '2: 나'] };
    const vs = { students: [['가'], ['나'], ['가', '나']].map((competencies, i) => ({ label: `가상 학생 ${i + 1}`, competencies, answers: [{ questionNo: 1, text: `섞음${i}`, sourceStudents: ['학생 A', '학생 B'] }] })) };
    expect(virtualStudentsTask.check!(vs, vin)).toEqual([]);
    expect(virtualStudentsTask.build(vin).user).not.toContain('1. 1:');
  });
});

describe('5. 문장 번호를 sentences[] 기준으로', () => {
  const sentences = [
    { text: '수치 3.5를 비교함. 결과를 정리함.', questionNos: [1] },
    { text: '규칙을 설명함.', questionNos: [1] },
  ];
  it('한 요소 안에 두 문장이 있어도 뒤 요소 번호가 맞음', () => {
    const owners = pieceOwners(sentences, qualitySplit);
    const pieces = qualitySplit(sentences.map((s) => s.text).join(' '));
    expect(owners[pieces.length - 1]).toBe(1);
    expect(remapSentenceNo(`문장 ${pieces.length}: 사유`, owners, sentences)).toMatch(/^문장 2\(「규칙을 설명함\.…」\): 사유/);
  });
  it('어긋나지 않는 경우는 번호 그대로', () => {
    const plain = [{ text: '가를 함.', questionNos: [1] }, { text: '나를 함.', questionNos: [1] }];
    expect(remapSentenceNo('문장 2: 사유', pieceOwners(plain, qualitySplit), plain)).toMatch(/^문장 2\(/);
  });
});

describe('6. 근거 검사 경계', () => {
  it('(가) 응답 전체가 2자이고 그대로 인용하면 허용', () => {
    expect(quoteInAnswers('산화', [{ no: 1, text: '산화' }])).toBe(true);
    expect(quoteInAnswers('「산화」', [{ no: 1, text: ' 산화 ' }])).toBe(true);
  });
  it('(가) 2자 인용이 긴 응답의 일부일 뿐이면 근거로 보지 않음', () => {
    expect(quoteInAnswers('산화', [{ no: 1, text: '산화 반응을 관찰했다' }])).toBe(false);
  });
  it('(가) 짝이 안 맞는 괄호는 벗기지 않음', () => {
    expect(normalizeQuote('전류(I)')).toBe('전류(I)');
    expect(normalizeQuote('「전류(I)」')).toBe('전류(I)');
  });
  const base = (qText: string, answer: string): DraftInput => ({
    mode: 'subject', subjectName: '통합과학', questions: [{ no: 1, text: qText }],
    student: { label: '학생 A', answers: [{ no: 1, text: answer }] },
    competencyOrder: ['가'], styleGuide: '', targetBytes: 600, maxBytes: 900,
  });
  const o = (text: string): DraftOutput => ({
    status: 'ok', evidencedCompetencies: [], selected: [], sentences: [{ text, questionNos: [1], evidence: '' }], insufficientReason: '', compliance: [],
  });
  const S = '처음에는 막막했으나 예시를 비교하며 정리함.';
  it('(나) 어려움을 묻는 문항에 실제로 답했으면 근거 있는 어려움', () => {
    expect(structureWarnings(o(S), base('처음에 어려웠던 내용은?', '전자 배치 규칙')).fix).toEqual([]);
  });
  it('(나) 어려움을 묻는 문항이라도 「없음」이면 근거 없음', () => {
    expect(structureWarnings(o(S), base('처음에 어려웠던 내용은?', '없음')).fix.join()).toContain('근거 없는 어려움');
  });
  it('(나) 어려움을 묻지 않는 문항이고 응답에도 없으면 근거 없음', () => {
    expect(structureWarnings(o(S), base('기억에 남는 활동은?', '전자 배치 규칙')).fix.join()).toContain('근거 없는 어려움');
  });
});

describe('7. 두 표현 비교', () => {
  it('좋은 예 3: 문장 속 부정 낱말 차이는 막지 않음', () => {
    expect(endsNegated('바다의 변화에 그치지 않고 생태계까지 살펴봄.')).toBe(endsNegated('바다의 변화를 벗어나 생태계까지 살펴봄.'));
    expect(endsNegated('실험 과정을 빠짐없이 기록함.')).toBe(endsNegated('실험 과정을 꼼꼼히 기록함.'));
    expect(endsNegated('오류가 없는지 다시 확인함.')).toBe(endsNegated('오류를 다시 확인함.'));
  });
  it('나쁜 예: 끝 서술의 부정 여부가 다르면 막음', () => {
    expect(endsNegated('개념을 이해함.')).toBe(false);
    expect(endsNegated('개념을 이해하지 못함.')).toBe(true);
    expect(endsNegated('개념을 이해하지 못했음.')).toBe(true);
  });
  it('「빠짐없이」는 부정 낱말로 세지 않음(경고용 수)', () => {
    expect(negationCount('빠짐없이 기록함.')).toBe(0);
  });
  it('문장 수: 소수점·영문 한 글자 약어는 자르지 않고 두 문장은 두 문장', () => {
    expect(countSentences('U.S. 자료를 비교함.')).toBe(1);
    expect(countSentences('3.5배 차이를 설명함.')).toBe(1);
    expect(countSentences('분석함. 발표함.')).toBe(2);
  });
  it('두 표현이 모두 두 문장이면 막음', () => {
    const opt = (text: string) => ({ text, evidenceQuestionNos: [1], compliance: [] });
    const problems = sentencePairTask.check!(
      { options: [opt('자료를 분석함. 결과를 발표함.'), opt('자료를 살핌. 결과를 알림함.')] } as never,
      { student: { answers: [{ questionNo: 1 }] }, rejectedSentences: [], mode: 'subject', subjectName: '통합과학' } as never,
    );
    expect(problems.join()).toContain('한 문장이 아님');
  });
});
