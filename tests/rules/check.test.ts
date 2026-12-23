import { describe, it, expect } from 'vitest';
import { niceBytes, byteLimit, checkText } from '../../src/rules/check';

const kinds = (t: string, o = { kind: 'subject' as const }) => checkText(t, o).issues.map((i) => i.kind);
const banned = (t: string) => checkText(t, { kind: 'subject' }).issues.filter((i) => i.kind === 'banned').map((i) => i.text);

describe('바이트', () => {
  it('한글 3, 영문·숫자 1, 줄바꿈 1', () => {
    expect(niceBytes('가')).toBe(3);
    expect(niceBytes('a1 ')).toBe(3);
    expect(niceBytes('가\n나')).toBe(7);
    expect(niceBytes('가\r\n나')).toBe(7);
    expect(niceBytes('·')).toBe(3);
  });
  it('한도와 경계', () => {
    // 280 소유자 규칙: 학교급과 상관없이 한 학기 750, 1·2학기 합산 1,500
    expect(byteLimit('subject')).toBe(750);
    expect(byteLimit('club')).toBe(1500);
    expect(byteLimit('commonSubject')).toBe(1500);
    expect(byteLimit('commonSubject', '   ')).toBe(1500);
    expect(byteLimit('commonSubject', '가'.repeat(100))).toBe(1200); // 1학기 300B → 남은 1,200
    expect(byteLimit('commonSubject', '가'.repeat(300))).toBe(600); // 1학기 900B → 600
    expect(byteLimit('commonSubject', '가'.repeat(500))).toBe(0);   // 1학기 1,500B → 0
    expect(byteLimit('commonSubject', '가'.repeat(600))).toBe(0);
    expect(checkText('가'.repeat(400) + '함', { kind: 'commonSubject', firstSemesterText: '가'.repeat(100) }).issues.map((i) => i.kind)).toContain('bytes'); // 1,203 > 1,200
    expect(checkText('가'.repeat(399) + '함', { kind: 'commonSubject', firstSemesterText: '가'.repeat(100) }).issues.map((i) => i.kind)).not.toContain('bytes');
    expect(checkText('가'.repeat(250) + '함', { kind: 'subject' }).issues.map((i) => i.kind)).toContain('bytes'); // 753 > 750
    expect(checkText('가'.repeat(249) + '함', { kind: 'subject' }).issues.map((i) => i.kind)).not.toContain('bytes');
    const at = '가'.repeat(499) + '함'; // 1500
    expect(niceBytes(at)).toBe(1500);
    expect(kinds(at, { kind: 'commonSubject' } as never)).not.toContain('bytes');
    const over = '가'.repeat(499) + '함.';
    const r = checkText(over, { kind: 'commonSubject' });
    const b = r.issues.find((i) => i.kind === 'bytes')!;
    expect(b.start).toBe(500);
    expect(b.end).toBe(501);
    expect(r.bytes).toBe(1501);
  });
});

describe('명사형 어미', () => {
  it('~함/~임/~음/~됨/~느낌/~이끎 통과', () => {
    for (const t of ['열심히 참여함.', '성실한 학생임.', '이해가 깊음.', '향상됨.', '흥미를 느낌.', '토론을 이끎.', '가능성을 보임.']) {
      expect(kinds(t)).toEqual([]);
    }
  });
  it('~다/~요 걸림, 위치', () => {
    const t = '실험에 참여함. 결과를 정리하였다.';
    const r = checkText(t, { kind: 'subject' });
    expect(r.issues).toHaveLength(1);
    expect(r.issues[0].kind).toBe('ending');
    expect(t.slice(r.issues[0].start, r.issues[0].end)).toBe('정리하였다');
  });
  it('소수점·괄호 끝 처리, 줄 끝 검사', () => {
    expect(kinds('pH 7.5를 측정함.')).toEqual([]);
    expect(kinds('원리를 설명함(에너지 보존).')).toContain('ending');
    expect(kinds('원리를 설명함\n발표를 함')).toEqual([]);
  });
});

describe('특수문자·문단 번호', () => {
  it('일반 문장부호 허용', () => {
    expect(kinds('산화·환원, 중화(염기) 반응을 「탐구」함.')).toEqual([]);
  });
  it('①·▶·★·이모지 걸림', () => {
    const r = checkText('①실험함. ▶정리함. ★발표함. 즐거움😀.', { kind: 'subject' });
    expect(r.issues.filter((i) => i.kind === 'symbol').map((i) => i.text)).toEqual(['①', '▶', '★', '😀']);
  });
  it('줄 머리 번호', () => {
    const r = checkText('1. 실험함.\n가) 발표함.\n- 정리함.', { kind: 'subject' });
    expect(r.issues.filter((i) => i.kind === 'numbering').map((i) => i.text)).toEqual(['1.', '가)', '-']);
    // 이름 안의 점은 번호가 아님
    expect(checkText('3.1운동을 다룬 두 자료를 비교함.', { kind: 'subject' }).issues.filter((i) => i.kind === 'numbering')).toEqual([]);
  });
});

describe('금지어', () => {
  it('아마존은 회사일 때만', () => {
    expect(banned('아마존의 물류를 조사함.')).toEqual(['아마존']);
    expect(banned('아마존 지역의 기후와 아마존강을 지도에서 찾음.')).toEqual([]);
  });
  it('걸려야 하는 말', () => {
    expect(banned('과학 탐구 대회에서 금상을 받음.')).toEqual(['대회', '금상']);
    expect(banned('TOEIC 900점, 토플 응시함.')).toEqual(['TOEIC', '토플']);
    expect(banned('모의고사 성적이 오름.')).toEqual(['모의고사']);
    expect(banned('소논문을 학회에서 발표함.')).toEqual(['논문', '학회']);
    expect(banned('특허 출원, 실용신안 등록함.')).toEqual(['특허', '실용신안']);
    expect(banned('해외 어학연수를 다녀옴.')).toEqual(['해외', '어학연수']);
    expect(banned('장학생으로 선발됨.')).toEqual(['장학']);
    expect(banned('정보처리기능사 자격증 취득함.')).toEqual(['자격증']);
    expect(banned('서울대 교수의 강연을 들음.')).toEqual(['서울대']);
    expect(banned('한국과학기술대학교 견학함.')).toEqual(['한국과학기술대학교']);
    expect(banned('삼성 반도체 공장을 견학함.')).toEqual(['삼성']);
    expect(banned('전국연합학력평가 성적 향상.')).toEqual(['전국연합학력평가']);
    expect(banned('책을 출간함.')).toEqual(['출간']);
  });
  it('오탐 줄이기', () => {
    for (const t of [
      '수상한 현상을 관찰함.', '수상 생물의 특징을 조사함.', '기대 이상의 결과를 냄.', '현대 사회의 문제를 탐구함.',
      '시대 변화와 세대 차이를 분석함.', '반대 의견을 존중함.', '최대한 노력함.', '대학 진학을 희망함.',
      '장학사 방문 수업에 참여함.', '대상을 분석함.', '절대 온도를 이해함.', '상대 속도를 계산함.',
    ]) {
      expect(banned(t), t).toEqual([]);
    }
  });
  it('사용자 설정 학교명·축제명', () => {
    const r = checkText('한빛고 축제인 한빛제에서 공연함.', { kind: 'club', custom: [{ words: ['한빛고', '한빛제'] }] });
    const c = r.issues.filter((i) => i.kind === 'custom');
    expect(c.map((i) => i.text)).toEqual(['한빛고', '한빛제']);
    expect(c[0].rule).toContain('학교명');
  });
  it('위치·근거 한 줄', () => {
    const t = '교내 대회에 참가함.';
    const i = checkText(t, { kind: 'subject' }).issues[0];
    expect(t.slice(i.start, i.end)).toBe('대회');
    expect(i.rule.length).toBeGreaterThan(10);
    expect(i.rule).not.toContain('\n');
  });
});

it('작은따옴표는 특수문자로 걸리지 않고 3바이트로 셈', () => {
  const s = '‘왜 쓰는가?’를 주제로 글을 씀.';
  expect(checkText(s, { kind: 'subject' }).issues).toEqual([]);
  expect(niceBytes('‘’')).toBe(6);
  expect(niceBytes(s)).toBe(new TextEncoder().encode(s).length);
});
