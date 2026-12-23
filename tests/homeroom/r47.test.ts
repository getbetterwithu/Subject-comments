import { describe, expect, it } from 'vitest';
import { KNOWLEDGE } from '../../src/homeroom/ai/knowledge';
import { fixJudgment, formOf, JudgmentBook, writerMessage, type Outgoing, type SkeletonRow } from '../../src/homeroom';

// 작업군47: 고정 문장 폐지·분량 재촉 제거·과장 줄이기. 모두 지어낸 자료.

const guides = KNOWLEDGE.guides;
const send: Outgoing = { sources: [{ id: 'q1', text: '1년 동안 칠판 지우개를 매일 털어 둠.' }, { id: 'q2', text: '쉬는 시간에 친구 필통을 같이 주워 줌.' }, { id: 'q3', text: '한 학기 동안 화분에 물을 줌.' }], request: '' };
const row = (competency: string, strength: 'repeated' | 'once', source: string): SkeletonRow => ({ competency, strength, facts: [{ source, quote: send.sources.find((s) => s.id === source)!.text, competency, strength }] });
const placeLines = (msg: string): string[] => msg.split('\n').filter((l) => l.trim().startsWith('자리:'));

describe('역량판정표 문구', () => {
  it('사람됨을 크게 말하는 평가어를 쓰지 않음', () => {
    const all = JSON.stringify(guides);
    for (const w of ['포용력', '포용적', '믿음직', '자율적인', '성찰적인', '회복탄력성', '창의적인', '호기심 많은', '끈질긴', '능력이 있는', '능력을 지닌']) expect(all).not.toContain(w);
  });
  it('반복 문구는 역량마다 12개를 지키고, 「~학생으로」 한 꼴에 몰리지 않음', () => {
    for (const g of guides) {
      expect(g.wording_repeated).toHaveLength(12);
      const forms = new Set(g.wording_repeated.map(formOf));
      expect([...forms].sort()).toEqual(['front', 'manner', 'tail']);
      expect(g.wording_repeated.filter((w) => w.endsWith('학생으로')).length).toBeLessThanOrEqual(4);
    }
  });
  it('협력·리더십은 혼자 한 일이 아니라고 구별함', () => {
    const coop = guides.find((g) => g.name === '협력·리더십')!;
    expect(coop.not_this).toContain('혼자 한 봉사');
  });
});

describe('판단 자리(placeOf)', () => {
  it('반복한 일은 받은 문구의 첫 꼴을 따르므로 학생마다 첫 문장 틀이 달라짐', () => {
    const book = new JudgmentBook();
    const firsts = Array.from({ length: 6 }, (_, i) => {
      const rows = [row('성실·책임', 'repeated', 'q1')];
      const msg = writerMessage(send, { grade: 1 }, rows, guides, (r, g) => book.offer(`s${i}`, g, r.strength));
      return placeLines(msg)[0]!;
    });
    expect(new Set(firsts).size).toBe(3);
  });
  it('「보임」으로 맺는 줄이 셋 이어지지 않게 함', () => {
    const tailFirst = (g: { wording_repeated: string[] }) => [...g.wording_repeated].sort((a, b) => Number(formOf(b) === 'tail') - Number(formOf(a) === 'tail'));
    const rows = [row('성실·책임', 'repeated', 'q1'), row('자기주도', 'repeated', 'q3'), row('배려·공감', 'once', 'q2')];
    const msg = writerMessage(send, { grade: 1 }, rows, guides, (r, g) => (r.strength === 'repeated' ? tailFirst(g).slice(0, 3) : g.wording_once.slice(0, 3)));
    const lines = placeLines(msg);
    expect(lines.filter((l) => l.includes('보임」') && l.includes('맺음') && l.startsWith('   자리: 행동을 앞에')).length).toBeLessThan(3);
  });
  it('「~학생으로,」만 강제하던 말이 없음', () => {
    const msg = writerMessage(send, { grade: 1 }, [row('성실·책임', 'repeated', 'q1')], guides);
    expect(msg).not.toContain('판단을 앞에 「~한 학생으로,」로 두고');
  });
  it('한 학생 안에서 반복한 일의 꼴을 되풀이하지 않음(「~학생으로」 세 번 같은 글)', () => {
    const rows = [row('성실·책임', 'repeated', 'q1'), row('자기주도', 'repeated', 'q3')];
    const lines = placeLines(writerMessage(send, { grade: 1 }, rows, guides));
    expect(lines[0]).not.toBe(lines[1]);
  });
  it('한 번 한 일의 판단 자리는 반 안의 차례에 따라 엇갈림(첫 문장이 「~모습을 보임」에 몰리지 않게)', () => {
    const rows = [row('배려·공감', 'once', 'q2')];
    const at = (variant: number) => placeLines(writerMessage(send, { grade: 1, variant }, rows, guides))[0];
    expect(at(0)).not.toBe(at(1));
    expect(at(0)).toBe(at(2));
  });
});

describe('새 꼴의 판단 찾기', () => {
  it('「~모습을 꾸준히 보임」과 「~태도로」도 문장에서 판단으로 찾음', () => {
    expect(fixJudgment({ text: '1년 동안 칠판 지우개를 매일 털며 정한 일과를 이어 가는 모습을 꾸준히 보임.', judgment: '엉뚱함' }).judgment).toBe('일과를 이어 가는 모습을 꾸준히 보임');
    expect(fixJudgment({ text: '맡은 역할을 끝까지 마무리하는 태도로 1년 동안 칠판 지우개를 매일 털어 둠.', judgment: '엉뚱함' }).judgment).toBe('맡은 역할을 끝까지 마무리하는 태도로');
  });
});

describe('지시문', () => {
  it('작성지침은 분량을 채우라고 하지 않음', () => {
    expect(KNOWLEDGE.prompts.write).not.toContain('목표 분량에 가깝게');
    expect(KNOWLEDGE.prompts.write).not.toContain('{{목표_최소}}');
    expect(KNOWLEDGE.prompts.write).toContain('근거가 적으면 짧게 쓴다');
  });
  it('근거 판정은 괄호 역량을 먼저 보지 않고, 근거 대조는 repeated 면제를 세기 표현에만 둠', () => {
    expect(KNOWLEDGE.prompts.plan).not.toContain('괄호 안의 역량을 먼저 본다');
    expect(KNOWLEDGE.prompts.grounding).toContain('이 면제는 세기 표현에만 적용한다');
    expect(KNOWLEDGE.prompts.grounding).toContain('혼자 화단 쓰레기를 주움');
  });
});
