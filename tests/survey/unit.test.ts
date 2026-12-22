import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import {
  parseSurveyFile, detectSurvey, parseTimestampMs, splitIdName, cleanTitle, maskSurvey, unmaskText, letterCode,
  assessFidelity, isNoneLike, isMeaningless, shouldSkipDraft, decodeCsv,
} from '../../src/survey';
import type { SheetTable } from '../../src/survey';

function table(headers: string[], rows: string[][]): SheetTable {
  return { sheetName: 'S', sheetNames: ['S'], headers, rows };
}

describe('parse', () => {
  it('xlsx 두 시트: 첫 시트 기본, 이름으로 고르기', () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['a', 'b'], ['1', '2'], ['', '']]), '첫');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['x'], ['y']]), '둘');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const t = parseSurveyFile(buf);
    expect(t.sheetNames).toEqual(['첫', '둘']);
    expect(t.headers).toEqual(['a', 'b']);
    expect(t.rows).toEqual([['1', '2']]);
    expect(parseSurveyFile(buf, { sheet: '둘' }).headers).toEqual(['x']);
    expect(parseSurveyFile(buf, { sheet: 1 }).rows).toEqual([['y']]);
  });

  it('UTF-8 BOM CSV', () => {
    const csv = '﻿응답일시,학번 이름,느낀 점\n2026-12-07 10:00:00,10201 김가나,재미있었음\n';
    const buf = new TextEncoder().encode(csv).buffer as ArrayBuffer;
    const t = parseSurveyFile(buf);
    expect(t.headers).toEqual(['응답일시', '학번 이름', '느낀 점']);
    expect(t.rows[0][1]).toBe('10201 김가나');
  });

  it('EUC-KR CSV 풀기', () => {
    // 「가」 = B0A1 (EUC-KR)
    expect(decodeCsv(new Uint8Array([0xb0, 0xa1]))).toBe('가');
  });
});

describe('detect', () => {
  it('제목 (*) 제거', () => {
    expect(cleanTitle('느낀 점은?(*)')).toBe('느낀 점은?');
    expect(cleanTitle('느낀 점 *')).toBe('느낀 점');
  });

  it('학번·이름 나누기', () => {
    expect(splitIdName('10201 김가나')).toEqual({ studentId: '10201', name: '김가나' });
    expect(splitIdName('10514김가나')).toEqual({ studentId: '10514', name: '김가나' });
    expect(splitIdName('김가나 10201')).toEqual({ studentId: '10201', name: '김가나' });
    expect(splitIdName('10201-남궁가나')).toEqual({ studentId: '10201', name: '남궁가나' });
  });

  it('학번·이름 따로 있는 설문, 번호 유지', () => {
    const t = table(
      ['타임스탬프', '학번', '이름', '좋았던 점', '1번과 관련해…'],
      [
        ['2026. 12. 7 오후 1:00:00', '10201', '김가나', '실험이 좋았음', '어쩌구'],
        ['2026. 12. 7 오후 1:01:00', '10202', '이다라', '토론', '저쩌구'],
      ],
    );
    const s = detectSurvey(t);
    expect(s.columns.map((c) => c.role)).toEqual(['meta', 'id', 'name', 'question', 'question']);
    expect(s.questions.map((q) => q.no)).toEqual([3, 4]);
    expect(s.students[1]).toMatchObject({ studentId: '10202', name: '이다라' });
  });

  it('제목에 학번이 없어도 값 꼴로 판별', () => {
    const t = table(['누구인가요', '소감'], [['10201 김가나', '좋음'], ['10202 이다라', '보통']]);
    expect(detectSurvey(t).columns[0].role).toBe('idName');
  });
});

describe('mask', () => {
  const t = table(
    ['학번 이름', '함께한 친구', '고마운 사람'],
    [
      ['10201 김민수', '박지민이랑 실험했음', '이지은쌤이 도와주심'],
      ['10202 박지민', '민수가 계산을 맡았고 지민이는 정리', '담임선생님과 과학쌤'],
      ['10203 최하늘', '10201 김민수와 같이 함', '지민아 고마워'],
    ],
  );
  const s = detectSurvey(t);
  const m = maskSurvey(s);

  it('학번·이름 → 학생 A, B, C', () => {
    expect(m.students.map((x) => x.label)).toEqual(['학생 A', '학생 B', '학생 C']);
    expect(letterCode(26)).toBe('AA');
  });

  it('본문 속 성명, 이름+조사, 호칭+이름 가림', () => {
    const all = m.students.flatMap((x) => Object.values(x.answers)).join('\n');
    for (const n of ['김민수', '박지민', '최하늘', '민수가', '지민이', '지민아', '이지은', '10201']) expect(all).not.toContain(n);
    expect(m.students[0].answers[2]).toBe('학생 B이랑 실험했음');
    expect(m.students[1].answers[3]).toBe('담임선생님과 과학쌤'); // 과목·직함은 그대로
    expect(m.students[0].answers[3]).toMatch(/^인물1쌤/);
  });

  it('되돌림 표', () => {
    expect(unmaskText('학생 B는 성실함. 인물1쌤', m.table)).toBe('박지민는 성실함. 이지은쌤');
    expect(m.table.some((e) => e.masked === '학생 A' && e.original === '10201' && e.kind === 'studentId')).toBe(true);
  });

  it('스위치 끄면 그대로', () => {
    const off = maskSurvey(s, { identity: false, bodyNames: false });
    expect(off.students[0].label).toBe('10201 김민수');
    expect(off.students[0].answers[2]).toBe('박지민이랑 실험했음');
  });
});

describe('fidelity', () => {
  const qs = [1, 2, 3, 4, 5].map((no) => ({ no, col: no, title: `문항 ${no} 설명하시오`, short: false }));
  it('없음류·의미 없는 답', () => {
    expect(isNoneLike('없음')).toBe(true);
    expect(isNoneLike('딱히 없어요.')).toBe(true);
    expect(isNoneLike('-')).toBe(true);
    expect(isNoneLike('없음을 알게 되었다')).toBe(false);
    expect(isMeaningless('ㅋㅋㅋㅋ')).toBe(true);
    expect(isMeaningless('ㅁㄴㅇㄹ')).toBe(true);
  });
  it('부족·충실', () => {
    const emptyOnly = assessFidelity({ 1: '없음', 2: '모름', 3: '-', 4: '그냥', 5: 'ㅋㅋㅋ' }, qs);
    expect(emptyOnly.level).toBe('부족');
    expect(shouldSkipDraft(emptyOnly)).toBe(true);
    const oneWord = assessFidelity({ 1: '없음', 2: '모름', 3: '-', 4: '그냥', 5: '실험' }, qs);
    expect(oneWord.level).toBe('보통');
    expect(shouldSkipDraft(oneWord)).toBe(false);
    const long = '산화 환원 반응을 배우고 철이 녹스는 과정을 집에서 직접 관찰해 보았고 그 원리를 설명할 수 있게 되었다.';
    const good = assessFidelity({ 1: long, 2: long + '1', 3: long + '2', 4: long + '3', 5: long + '4' }, qs);
    expect(good.level).toBe('충실');
    const rep = assessFidelity({ 1: long, 2: long, 3: long, 4: long, 5: long }, qs);
    expect(rep.flags.filter((f) => f.kind === '반복').length).toBe(4);
    expect(rep.level).toBe('보통');
    expect(shouldSkipDraft(rep)).toBe(false);
  });

  it('짧게 쓴 학생: 쓸 만한 답이 하나라도 있으면(펼친 설문·고르기만 답한 경우 포함) 막지 않고, 쓸 만한 답이 없을 때만 막음', () => {
    const qs = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((no) => ({ no, col: no, title: `문항 ${no}`, short: false, choice: no % 2 === 1 }));
    const skip = (a: Record<number, string>): boolean => shouldSkipDraft(assessFidelity(a, qs));
    const picked = { 1: '제목과 단위부터 확인함', 3: '두 자료를 비교함', 5: '질문을 하나로 좁혀서 다시 정함', 7: '사례를 들어 말함', 9: '선택지를 모두 적고 비교함' };
    const one = '키가 작은 콩이 더 빨리 자랐다';
    expect([...one].length).toBeGreaterThanOrEqual(15);
    expect(skip(picked)).toBe(false);
    expect(skip({ 1: '비교함', 2: one })).toBe(false);
    expect(skip({ 2: one, 4: '물을 줬다' })).toBe(false);
    expect(skip({ 2: one, 4: '물을 매일 주니 뿌리가 썩었다' })).toBe(false);
    // 되풀이한 답·없음류·뜻 없는 답이 섞여도 첫 쓸 만한 답이 있으면 막지 않음
    expect(skip({ 2: one, 4: one })).toBe(false);
    expect(skip({ 2: one, 4: '없음', 6: 'ㅋㅋㅋㅋㅋㅋㅋㅋㅋㅋㅋㅋㅋㅋㅋㅋ' })).toBe(false);
    const long = '콩을 키우며 알게 된 것 한 가지를 쓰세요';
    expect(shouldSkipDraft(assessFidelity({ 2: one, 4: long }, qs.map((q) => (q.no === 4 ? { ...q, title: long } : q))))).toBe(false);
    // 쓸 만한 답이 하나도 없을 때만 막음
    expect(skip({})).toBe(true);
    expect(shouldSkipDraft(assessFidelity(
      { 1: '없음', 2: '모름', 3: 'ㅋㅋㅋㅋ', 4: '그냥', 6: long },
      qs.map((q) => (q.no === 6 ? { ...q, title: long } : q)),
    ))).toBe(true);
  });

  it('펼친 설문(쓰기 칸 6개): 한 칸에만 짧게 답해도 막지 않음', () => {
    const unfolded = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((no) => ({
      no, col: no, title: `문항 ${no}`, short: false, choice: no % 2 === 1,
    }));
    const r = assessFidelity({ 2: '폭을 바꿈.' }, unfolded);
    expect(r.level).toBe('보통');
    expect(shouldSkipDraft(r)).toBe(false);
    expect(r.flags).toContainEqual({ no: 2, kind: '짧은 답' });
    // 쓸 만한 답이 하나도 없으면 막음
    expect(shouldSkipDraft(assessFidelity({ 1: '', 2: '없음', 4: '모름' }, unfolded))).toBe(true);
  });

  it('쓰기 칸이 하나뿐인 설문(옛 접기 설문 포함): 직접 쓴 답이 한두 단어라도 있으면 막지 않고, 쓸 만한 답이 없으면 막음', () => {
    const folded = [
      { no: 3, col: 3, title: '가장 기억에 남는 활동은 무엇인가요?', short: false, choice: true },
      { no: 4, col: 4, title: '배운 점과 느낀 점을 써 주세요.', short: false, choice: false },
    ];
    for (const shortAns of ['핵.', '안 보임.', '폭을 바꿈.']) {
      const r1 = assessFidelity({ 3: '양파 표피 관찰하기', 4: shortAns }, folded);
      expect(r1.level, shortAns).toBe('보통');
      expect(shouldSkipDraft(r1), shortAns).toBe(false);
      // 고르는 문항이 비어 있어도 직접 쓴 답이 있으면 막지 않음
      const r2 = assessFidelity({ 4: shortAns }, folded);
      expect(r2.level, `only ${shortAns}`).toBe('보통');
      expect(shouldSkipDraft(r2), `only ${shortAns}`).toBe(false);
    }
    // 쓰기 문항 1개만 있는 설문
    const single = [{ no: 1, col: 1, title: '배운 점을 써 주세요.', short: false, choice: false }];
    expect(shouldSkipDraft(assessFidelity({ 1: '폭을 바꿈.' }, single))).toBe(false);
    expect(shouldSkipDraft(assessFidelity({ 1: '' }, single))).toBe(true);
    // 모든 문항이 빈 답·없음류·의미 없는 답뿐이면 막음
    expect(shouldSkipDraft(assessFidelity({ 3: '', 4: '' }, folded))).toBe(true);
    expect(shouldSkipDraft(assessFidelity({ 3: '없음', 4: '모름' }, folded))).toBe(true);
    expect(shouldSkipDraft(assessFidelity({ 3: '-', 4: 'ㅋㅋㅋㅋ' }, folded))).toBe(true);
  });
});

describe('학번·이름 칸 판별 보강', () => {
  const t = (headers: string[], rows: string[][]) => ({ sheetName: 'S', sheetNames: ['S'], headers, rows });

  it('긴 이름 칸 제목(30자 넘음)도 학번·이름 칸', () => {
    const h = '이번 설문에 답하는 자신의 학번과 이름을 빠짐없이 정확하게 적어 주세요(예: 10201 홍길동)';
    expect(h.length).toBeGreaterThan(30);
    const s = detectSurvey(t([h, '느낀 점'], [['10201 김가나', '좋았음'], ['10202 이다라', '보통']]));
    expect(s.columns[0]!.role).toBe('idName');
    expect(s.questions.map((q) => q.col)).toEqual([1]);
  });

  it('「10201 이름」과 「이름」이 섞여 각각 70% 미만이어도 합쳐서 학번·이름 칸', () => {
    const rows = [['10201 김가나'], ['10202 이다라'], ['박마바'], ['최사아'], ['10205 정자차']].map((r) => [...r, '답']);
    const s = detectSurvey(t(['이름', '느낀 점'], rows));
    expect(s.columns[0]!.role).toBe('idName');
    expect(s.students.map((x) => x.name)).toEqual(['김가나', '이다라', '박마바', '최사아', '정자차']);
    expect(s.students[2]!.studentId).toBe('');
    // 제목이 없어도 섞인 값이면
    const s2 = detectSurvey(t(['누구', '느낀 점'], rows));
    expect(s2.columns[0]!.role).toBe('idName');
  });

  it('학번 4~8자리', () => {
    expect(splitIdName('2026010201 김가나').studentId).toBe('20260102'.slice(0, 8));
    expect(splitIdName('20260102 김가나')).toEqual({ studentId: '20260102', name: '김가나' });
    expect(splitIdName('1021 김가나')).toEqual({ studentId: '1021', name: '김가나' });
  });

  it('「2학년 3반 홍길동」: 학년·반을 이름으로 잡지 않고 마지막 이름', () => {
    expect(splitIdName('2학년 3반 김가나')).toEqual({ studentId: '', name: '김가나' });
    expect(splitIdName('2학년 3반 5번 김가나')).toEqual({ studentId: '20305', name: '김가나' });
    const s = detectSurvey(t(['학번 이름', '느낀 점'], [['2학년 3반 김가나', '답'], ['2학년 3반 이다라', '답']]));
    expect(s.columns[0]!.role).toBe('idName');
    expect(s.students.map((x) => x.name)).toEqual(['김가나', '이다라']);
  });

  it('애매하면 문항으로 보내지 않고 「확인 필요」(AI 문항 아님)', () => {
    const rows = [['김가나라고 불러 주세요 저는 과학을 좋아해요', '답'], ['이다라', '답'], ['잘 모르겠어요 그냥 써요', '답']];
    const s = detectSurvey(t(['이름을 적고 자기소개도 해 주세요', '느낀 점'], rows));
    expect(s.columns[0]!.role).toBe('unsure');
    expect(s.questions.map((q) => q.col)).toEqual([1]);
    expect(s.unsureCols).toEqual([0]);
    // 다른 학번·이름 칸이 없으면 꺼낼 수 있는 이름은 가리기 명단에 씀
    expect(s.students[1]!.name).toBe('이다라');
    const m = maskSurvey(s);
    expect(JSON.stringify(m.students)).not.toContain('이다라');
  });

  it('제목에 이름이 없는 보통 문항은 그대로 문항', () => {
    const s = detectSurvey(t(['학번 이름', '좋아하는 과목'], [['10201 김가나', '과학'], ['10202 이다라', '수학']]));
    expect(s.columns[1]!.role).toBe('question');
  });
});

describe('가리기 조사·호칭 보강', () => {
  const t = (rows: string[][]) => ({ sheetName: 'S', sheetNames: ['S'], headers: ['학번 이름', '함께한 친구'], rows });
  it('로·으로·나·이나·야·이야·고·이고·면·이면·라고·이라고, 선배님', () => {
    const s = detectSurvey(t([
      ['10201 김민수', '민수로 정했고 민수나 지민이나 상관없음. 민수라고 부름. 민수고 지민이고 다 좋음'],
      ['10202 박지민', '지민으로 정함. 지민이야 말로 최고. 지민이면 됨. 지민이라고 함. 민수면 됨'],
      ['10203 최하늘', '오세훈 선배님께 배움. 오세훈선배님도'],
    ]));
    const m = maskSurvey(s);
    const all = m.students.flatMap((x) => Object.values(x.answers)).join('\n');
    for (const n of ['민수', '지민', '오세훈']) expect(all).not.toContain(n);
    expect(all).toContain('인물1 선배님');
  });
});

describe('호칭 오탐 줄이기', () => {
  it('띄어 쓴 앞말이 조사·어미로 끝나거나 흔한 말이면 그대로', () => {
    const s = detectSurvey({ sheetName: 'S', sheetNames: ['S'], headers: ['학번 이름', '소감'], rows: [
      ['10201 김가나', '그 이유는 선생님이 잘 가르쳐서임. 실험을 보고 선배가 놀람. 현재 선생님께 감사함. 많은 선생님들'],
    ] });
    const m = maskSurvey(s);
    expect(m.students[0]!.answers[2]).toBe('그 이유는 선생님이 잘 가르쳐서임. 실험을 보고 선배가 놀람. 현재 선생님께 감사함. 많은 선생님들');
    expect(m.table.filter((e) => e.kind === 'person')).toEqual([]);
  });
});

describe('같은 학번 중복 응답', () => {
  it('응답일시 파싱(한글 오전·오후, AM·PM, ISO)', () => {
    expect(parseTimestampMs('2026-12-07 10:00:00')).toBeLessThan(parseTimestampMs('2026-12-07 10:05:00')!);
    expect(parseTimestampMs('2026. 12. 7. 오전 12:05:00')).toBeLessThan(parseTimestampMs('2026. 12. 7. 오후 1:05:00')!);
    expect(parseTimestampMs('12/7/2026 11:00:00 AM')).toBeLessThan(parseTimestampMs('12/7/2026 1:00:00 PM')!);
    expect(parseTimestampMs('알 수 없음')).toBeNull();
  });

  it('같은 학번 2줄: 두 응답 모두 보관, 기본값은 마지막에 낸 응답, dupPicks로 변경 가능', () => {
    const t = table(
      ['응답일시', '학번 이름', '배운 점'],
      [
        ['2026-12-07 10:00:00', '20101 김가나', '첫 번째 응답 내용'],
        ['2026-12-07 10:05:00', '20102 박다라', '다른 학생 응답'],
        ['2026-12-07 10:10:00', '20101 김가나', '두 번째 응답 내용'],
      ],
    );
    const s = detectSurvey(t);
    expect(s.duplicates).toHaveLength(1);
    expect(s.duplicates![0]!.studentId).toBe('20101');
    expect(s.duplicates![0]!.candidates.map((c) => c.row)).toEqual([0, 2]);
    expect(s.duplicates![0]!.latestRow).toBe(2);
    expect(s.duplicates![0]!.pickedRow).toBe(2);
    expect(s.students.map((x) => [x.studentId, x.row])).toEqual([['20102', 1], ['20101', 2]]);

    // 앞 응답으로 고르면 앞 응답이 들어가고 두 후보는 그대로 남음
    const s2 = detectSurvey(t, { '20101': 0 });
    expect(s2.duplicates![0]!.candidates.map((c) => c.row)).toEqual([0, 2]);
    expect(s2.duplicates![0]!.pickedRow).toBe(0);
    expect(s2.students.map((x) => [x.studentId, x.row])).toEqual([['20101', 0], ['20102', 1]]);
  });

  it('응답일시가 역순으로 정렬돼 있어도 더 늦은 시각 응답이 기본값, 일시 칸이 없으면 마지막 줄', () => {
    const rev = table(
      ['응답일시', '학번 이름', '배운 점'],
      [
        ['2026-12-07 11:00:00', '20101 김가나', '나중 응답'],
        ['2026-12-07 09:00:00', '20101 김가나', '먼저 낸 응답'],
      ],
    );
    expect(detectSurvey(rev).duplicates![0]!.latestRow).toBe(0);

    const noTs = table(
      ['학번 이름', '배운 점'],
      [
        ['20101 김가나', '첫 응답'],
        ['20101 김가나', '둘째 응답'],
        ['20101 김가나', '셋째 응답'],
      ],
    );
    const s = detectSurvey(noTs);
    expect(s.duplicates![0]!.candidates).toHaveLength(3);
    expect(s.duplicates![0]!.latestRow).toBe(2);
    expect(s.students.map((x) => x.row)).toEqual([2]);
  });

  it('학번 없이 이름만 있는 동명이인·학번 칸 없음은 건드리지 않음', () => {
    const nameOnly = table(
      ['이름', '배운 점'],
      [
        ['김가나', '앞 학생 답'],
        ['김가나', '뒤 학생 답'],
      ],
    );
    const s1 = detectSurvey(nameOnly);
    expect(s1.duplicates).toBeUndefined();
    expect(s1.students).toHaveLength(2);

    const noIdCol = table(
      ['응답일시', '이메일 주소', '배운 점'],
      [
        ['2026-12-07 10:00', 's20101@example.school', '첫 답'],
        ['2026-12-07 10:05', 's20101@example.school', '둘째 답'],
      ],
    );
    const s2 = detectSurvey(noIdCol);
    expect(s2.missingIdentity).toBe(true);
    expect(s2.duplicates).toBeUndefined();
    expect(s2.students).toHaveLength(2);
  });
});
