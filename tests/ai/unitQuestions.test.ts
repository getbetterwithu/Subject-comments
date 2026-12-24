import { describe, expect, it } from 'vitest';
import { UNIT_WRITE_EXAMPLE, unitExample, unitItem, unitPickQuestion, unitReasonQuestion, unitWriteQuestion } from '../../src/ai/tasks';
import type { Unit } from '../../src/curriculum/types';
import { checkSurvey } from '../../src/forms/edit';
import { splitSentences } from '../../src/rules/toneMatch';
import { hasBanned } from '../../src/rules/bannedWords';
import { TEMPLATES } from '../../src/forms/templates';

const std = (code: string, text: string) => ({ code, text, short: text.slice(0, 18) });
const LINEAR: Unit = {
  id: '2022-수학-02-4', area: '변화와 관계', name: '일차함수와 그 그래프',
  standards: [
    std('9수02-14', '함수의 개념을 이해하고, 함숫값을 구할 수 있다.'),
    std('9수02-15', '일차함수의 개념을 이해하고, 그 그래프를 그릴 수 있다.'),
    std('9수02-16', '일차함수의 그래프의 성질을 이해하고, 이를 활용하여 문제를 해결할 수 있다.'),
  ],
};

describe('단원 문항(3칸: 묶음 제목, 가장 기억에 남는 활동 고르기, 그 활동에 대한 쓰기)', () => {
  it('고른 활동이 보기가 되고 맨 끝에 기타 칸이 붙으며, 쓰기 질문은 고른 이유·바뀐 생각·더 해 본 것을 묻는다', () => {
    const it0 = unitItem(LINEAR, '수학', '수학 도구 쓰기', ['일차함수 그래프로 두 요금제 비교하기', ' ', '기울기와 절편을 움직이며 직선의 변화 살펴보기', '일차함수 그래프로 두 요금제 비교하기']);
    expect(it0.group).toBe(LINEAR.name);
    expect(it0.choice).toEqual({ question: unitPickQuestion(LINEAR.name, 2), multiple: false, maxSelect: 1, options: ['일차함수 그래프로 두 요금제 비교하기', '기울기와 절편을 움직이며 직선의 변화 살펴보기'], other: true });
    expect(it0.choice!.question).toBe('‘일차함수와 그 그래프’ 단원에서 가장 기억에 남는 활동을 한 개 골라 주세요.');
    expect(it0.write.question).toBe(unitReasonQuestion(LINEAR.name, 2));
    expect(it0.write.question).toMatch(/고른 활동을 선택한 이유, 하면서 알게 되거나 생각이 바뀐 점, 그 뒤에 더 찾아보거나 해 본 것이 있으면 함께 써 주세요/);
    expect(it0.write.question).not.toMatch(/느낀 점/);
    expect(it0.activities).toEqual(it0.choice!.options);
    expect(it0).toMatchObject({ id: `${LINEAR.id}-q`, unitId: LINEAR.id, codes: LINEAR.standards.map((x) => x.code) });
    // 활동 하나에 기타 칸을 더하면 보기 둘(고를 수 있음)
    const one = unitItem(LINEAR, '수학', '수학 도구 쓰기', ['일차함수 그래프로 두 요금제 비교하기']);
    expect(checkSurvey({ subject: '수학', title: '설문', intro: '', items: [one] })).toEqual([]);
    const three = unitItem(LINEAR, '수학', '수학 도구 쓰기', ['활동 가', '활동 나', '활동 다']);
    expect(three.choice).toMatchObject({ multiple: true, maxSelect: 2 });
    expect(three.write.question).toContain('(1~2개)');
  });

  it('단원마다 쓰기 질문이 달라 응답 칸이 섞이지 않는다', () => {
    const other: Unit = { ...LINEAR, id: '2022-수학-02-6', name: '연립일차방정식' };
    const a = unitItem(LINEAR, '수학', '역량', ['가']);
    const b = unitItem(other, '수학', '역량', ['나']);
    expect(a.write.question).not.toBe(b.write.question);
    expect(a.choice!.question).not.toBe(b.choice!.question);
  });

  it('고른 활동이 없으면 예전처럼 서술형 하나', () => {
    const it0 = unitItem(LINEAR, '수학', '수학 도구 쓰기', [' ']);
    expect(it0.choice).toBeUndefined();
    expect(it0).not.toHaveProperty('group');
    expect(it0.write.question).toBe(unitWriteQuestion(LINEAR.name));
    expect(it0.example).toBeUndefined();
    expect(splitSentences(UNIT_WRITE_EXAMPLE)).toHaveLength(1);
  });

  it('답의 예는 과목마다 다르고, 고른 이유와 바뀐 생각·더 해 본 것을 담는다', () => {
    const exs = TEMPLATES.map((t) => unitExample(t.subject));
    expect(new Set(exs).size).toBe(14);
    expect(unitExample('논리')).toBeTruthy();
    for (const e of exs) {
      expect(e, e).toMatch(/골랐|기억에 남/);
      expect(hasBanned(e), e).toBe(false);
      expect(e, e).not.toMatch(/느꼈어요|중요하다고 생각했/);
    }
    // 같은 첫머리를 되풀이하지 않음
    const heads = exs.map((e) => e.split(/\s+/).slice(0, 2).join(' '));
    expect(new Set(heads).size).toBe(14);
  });
});

describe('과목 기본 문항(14과목)', () => {
  const all = TEMPLATES.flatMap((t) => t.items.map((it) => ({ subject: t.subject, it })));

  it('고르기 질문과 보기가 없고, 서술형 질문만 있다', () => {
    expect(TEMPLATES).toHaveLength(14);
    for (const { it } of all) {
      expect(it.choice, it.id).toBeUndefined();
      expect(it.write.question.trim().length, it.id).toBeGreaterThan(10);
    }
    for (const t of TEMPLATES) expect(checkSurvey(t), t.subject).toEqual([]);
  });

  it('고르기 답을 전제하지 않고 혼자 읽히며, 수업 장면 하나를 묻는다(접수40: 「떠올려 … 써 주세요」 틀을 걷어 냄)', () => {
    for (const { it } of all) {
      expect(it.write.question, it.id).not.toMatch(/^그 (?:일|때|활동)|위에서 고른|고른 것|그 일을 했던/);
      expect(it.write.question, it.id).toMatch(/(\?|주세요\.)$/);
      expect(hasBanned(it.write.question), it.id).toBe(false);
    }
  });

  it('같은 틀 문장을 과목마다 되풀이하지 않는다(질문이 모두 다르고, 같은 첫머리가 세 과목 넘게 나오지 않음)', () => {
    const qs = all.map(({ it }) => it.write.question);
    expect(new Set(qs).size).toBe(qs.length);
    const heads = new Map<string, Set<string>>();
    for (const { subject, it } of all) {
      const head = it.write.question.split(/\s+/).slice(0, 2).join(' ');
      heads.set(head, (heads.get(head) ?? new Set()).add(subject));
    }
    for (const [head, subjects] of heads) expect(subjects.size, head).toBeLessThanOrEqual(3);
  });
});
