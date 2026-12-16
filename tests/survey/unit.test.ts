import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import {
  parseSurveyFile, detectSurvey, splitIdName, cleanTitle, maskSurvey, unmaskText, letterCode,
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
    const poor = assessFidelity({ 1: '없음', 2: '모름', 3: '-', 4: '그냥', 5: '실험' }, qs);
    expect(poor.level).toBe('부족');
    expect(shouldSkipDraft(poor)).toBe(true);
    const long = '산화 환원 반응을 배우고 철이 녹스는 과정을 집에서 직접 관찰해 보았고 그 원리를 설명할 수 있게 되었다.';
    const good = assessFidelity({ 1: long, 2: long + '1', 3: long + '2', 4: long + '3', 5: long + '4' }, qs);
    expect(good.level).toBe('충실');
    const rep = assessFidelity({ 1: long, 2: long, 3: long, 4: long, 5: long }, qs);
    expect(rep.flags.filter((f) => f.kind === '반복').length).toBe(4);
    expect(rep.level).toBe('부족');
  });
});
