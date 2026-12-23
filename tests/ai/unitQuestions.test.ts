import { describe, expect, it } from 'vitest';
import { UNIT_WRITE_EXAMPLE, unitItem, unitWriteQuestion } from '../../src/ai/tasks';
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

describe('단원 서술형 문항', () => {
  it('고르기와 보기 없이 단원 이름이 든 쓰기 질문 하나, 활동은 떠올릴 거리로만 남음', () => {
    const it0 = unitItem(LINEAR, '수학 도구 쓰기', ['일차함수 그래프로 두 요금제 비교하기', ' ']);
    expect(it0.choice).toBeUndefined();
    expect(it0.write.question).toBe(`${LINEAR.name} 단원을 통해 배운 것 중 가장 기억에 남는 것을 써 주세요.`);
    expect(it0.write.question).toBe(unitWriteQuestion(LINEAR.name));
    expect(it0.activities).toEqual(['일차함수 그래프로 두 요금제 비교하기']);
    expect(it0).toMatchObject({ id: `${LINEAR.id}-q`, unitId: LINEAR.id, codes: LINEAR.standards.map((x) => x.code) });
    expect(unitItem(LINEAR, '수학 도구 쓰기', [])).not.toHaveProperty('activities');
    // 답의 예는 한 가지를 구체적으로 쓴 예 하나. 「배웠어요·느꼈어요·알았어요·중요하다고 생각했어요」를 줄줄이 채우지 않음
    expect(splitSentences(UNIT_WRITE_EXAMPLE)).toHaveLength(1);
    expect(UNIT_WRITE_EXAMPLE).not.toMatch(/느꼈|중요하다고 생각했/);
    expect(checkSurvey({ subject: '수학', title: '설문', intro: '', items: [it0] })).toEqual([]);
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

  it('고르기 답을 전제하지 않고 혼자 읽히며, 「써 주세요」로 장면을 묻는다', () => {
    for (const { it } of all) {
      expect(it.write.question, it.id).not.toMatch(/^그 (?:일|때|활동)|위에서 고른|고른 것|그 일을 했던/);
      expect(it.write.question, it.id).toMatch(/써 주세요|적어 주세요/);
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
