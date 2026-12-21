// 받은 실제 설문 엑셀로 시험. 파일이 없는 컴퓨터에서는 건너뜀. 학생 이름은 출력하지 않음(건수·학번 일부만).
import { describe, it, expect } from 'vitest';
import { parseSurveyFile, detectSurvey, maskSurvey, assessFidelity, unmaskText } from '../../src/survey';
import { BROAD_NAME, SCI_NAME, loadBuffer, realFile, responseRows, skipNoFile } from '../realSurvey';

const SCI = realFile(SCI_NAME);
const BROAD = realFile(BROAD_NAME);

describe('통합과학 설문', () => {
  if (!SCI) return void skipNoFile(SCI_NAME);
  const t = parseSurveyFile(loadBuffer(SCI));
  const s = detectSurvey(t);
  // 컴퓨터마다 받은 파일의 응답 수가 다름(56명, 55명). 파일에서 센 줄 수를 기대값으로 씀
  const rows = responseRows(loadBuffer(SCI));

  it('메타 2칸 제외, 학번·이름 문항 1번 + 문항 12개 = 13문항, 번호 유지', () => {
    expect(s.columns.filter((c) => c.role === 'meta').map((c) => c.title)).toEqual(['응답일시', '참여자']);
    const idName = s.columns.find((c) => c.role === 'idName')!;
    expect(idName.no).toBe(1);
    expect(s.questions.length).toBe(12);
    expect(s.questions.length + 1).toBe(13);
    expect(s.questions.map((q) => q.no)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    // 「3번에서 그 단원을…」는 4번, 3번은 단원 문항
    expect(s.questions.find((q) => q.no === 4)!.title.startsWith('3번에서')).toBe(true);
    expect(s.questions.find((q) => q.no === 3)!.title).toContain('단원');
    expect(s.questions.find((q) => q.no === 6)!.title.startsWith('5번의')).toBe(true);
    expect(s.questions.every((q) => !q.title.endsWith('(*)'))).toBe(true);
    console.log('[통합과학] 문항', s.questions.map((q) => `${q.no}${q.short ? '(짧은답)' : ''}`).join(' '));
  });

  it('과학부장 문항(2번)만 짧은 답', () => {
    expect(s.questions.filter((q) => q.short).map((q) => q.no)).toEqual([2]);
  });

  it('파일의 응답 줄 수만큼 학번·이름 분리', () => {
    expect(rows).toBeGreaterThan(0);
    expect(s.students.length).toBe(rows);
    console.log('[통합과학] 응답', rows, '명');
    expect(s.students.every((x) => /^\d{5}$/.test(x.studentId))).toBe(true);
    // 이름 없이 학번만 쓴 학생은 이름 '' (실제 파일에 2명)
    const noName = s.students.filter((x) => x.name === '').length;
    expect(s.students.every((x) => x.name === '' || /^[가-힣]{2,5}$/.test(x.name))).toBe(true);
    console.log('[통합과학] 이름 없이 학번만 쓴 학생', noName, '명');
    // 학번은 출력하지 않고 학년·반 묶음 수만 셈
    console.log('[통합과학] 학년·반 묶음', new Set(s.students.map((x) => x.studentId.slice(0, 3))).size, '개');
  });

  it('가리기 뒤 원래 이름·학번이 남지 않음, 되돌림 표로 복원', () => {
    const m = maskSurvey(s);
    const names = s.students.map((x) => x.name).filter(Boolean);
    const ids = s.students.map((x) => x.studentId);
    let before = 0;
    for (const st of s.students) for (const a of Object.values(st.answers)) for (const n of names) if (a.includes(n)) before++;
    let leftFull = 0;
    let leftGiven = 0;
    for (const st of m.students) {
      expect(st.label).toMatch(/^학생 [A-Z]+$/);
      for (const a of Object.values(st.answers)) {
        for (const n of names) {
          if (a.includes(n)) leftFull++;
          const g = n.slice(-2);
          if (n.length >= 3 && new RegExp(`(?<![가-힣])${g}(이가|이는|이랑|아|야|가|는)(?![가-힣])`).test(a)) leftGiven++;
        }
        for (const id of ids) expect(a.includes(id)).toBe(false);
      }
    }
    const persons = m.table.filter((e) => e.kind === 'person').length;
    console.log(`[통합과학] 본문 속 학생 성명 ${before}건 → 가린 뒤 ${leftFull}건, 이름+조사 남음 ${leftGiven}건, 호칭 인물 ${persons}명`);
    expect(leftFull).toBe(0);
    expect(leftGiven).toBe(0);
    // 되돌림
    const label = m.students[0].label;
    // 떨어져도 이름이 출력에 나오지 않게 참/거짓으로 비교
    expect(unmaskText(`${label}은 성실함.`, m.table) === `${s.students[0].name}은 성실함.`).toBe(true);
  });

  it('충실도 분포', () => {
    const dist: Record<string, number> = { 충실: 0, 보통: 0, 부족: 0 };
    let poor = 0;
    for (const st of s.students) {
      const r = assessFidelity(st.answers, s.questions);
      dist[r.level]++;
      if (r.level === '부족') poor++;
    }
    console.log('[통합과학] 충실도', JSON.stringify(dist), '부족', poor, '명');
    expect(dist['충실'] + dist['보통'] + dist['부족']).toBe(rows);
  });
});

describe('방송반 설문', () => {
  if (!BROAD) return void skipNoFile(BROAD_NAME);
  const t = parseSurveyFile(loadBuffer(BROAD));
  const s = detectSurvey(t);

  it('학번·이름 1번 + 4문항 = 5문항', () => {
    expect(s.columns.find((c) => c.role === 'idName')!.no).toBe(1);
    expect(s.questions.map((q) => q.no)).toEqual([2, 3, 4, 5]);
    expect(s.questions.find((q) => q.no === 3)!.title.startsWith('2번에서')).toBe(true);
  });

  it('8명 학번·이름 분리(띄어쓰기 없는 「10514이름」 포함)', () => {
    expect(s.students.length).toBe(8);
    expect(s.students.every((x) => /^\d{5}$/.test(x.studentId) && /^[가-힣]{2,5}$/.test(x.name))).toBe(true);
  });

  it('가리기 뒤 이름 없음, 충실도', () => {
    const m = maskSurvey(s);
    const names = s.students.map((x) => x.name).filter(Boolean);
    for (const st of m.students) for (const a of Object.values(st.answers)) for (const n of names) expect(a.includes(n)).toBe(false);
    const dist: Record<string, number> = { 충실: 0, 보통: 0, 부족: 0 };
    for (const st of s.students) dist[assessFidelity(st.answers, s.questions).level]++;
    console.log('[방송반] 문항', s.questions.map((q) => `${q.no}${q.short ? '(짧은답)' : ''}`).join(' '), '충실도', JSON.stringify(dist));
  });
});
