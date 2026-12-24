// 작업군48 딥시크대장: 결과 엑셀의 빈 행·사유·응답 번호·확인할 곳, 자동 줄바꿈·열 너비, 결과 화면 문구
import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { buildHtml, buildXlsx, type Report } from '../../skills/seteuk-studio/scripts/publish';
import { exportXlsx } from '../../src/export/xlsx';

const xmlOf = (bytes: Uint8Array, path: string): string => {
  const cfb = XLSX.CFB.read(bytes, { type: 'array' });
  const i = cfb.FullPaths.findIndex((p: string) => String(p).replace(/^Root Entry\/?/, '') === path);
  return new TextDecoder().decode(cfb.FileIndex[i].content);
};

const reason = '「없음·모름」 답 때문에 초안을 쓰지 않았습니다.';

const report = (activities: string[] = []): Report => ({
  title: '통합과학', date: new Date(2026, 11, 24), limit: 1500, target: 1500, common: false, activities,
  guide: { commit: 'abc1234', generatedAt: '2026-12-24', intact: true, drift: [] },
  results: [
    { no: 1, status: '검수 통과', draft: '실험 결과를 표로 정리하여 보고서로 제출함.', bytes: 60, autoFixed: 0, rounds: 0, calls: 1, checks: [], fixes: [], activities: [], answers: [], note: '' },
    { no: 2, status: '선생님 확인 1건', draft: '탐구한 내용.', bytes: 20, autoFixed: 1, rounds: 1, calls: 2, checks: ['「탐구」 교과 사실 확인: 확인이 필요함.'], fixes: [], activities: [], answers: [], note: '' },
    { no: 3, status: '근거 부족', draft: '', bytes: 0, autoFixed: 0, rounds: 0, calls: 0, checks: [], fixes: [], activities: [], answers: [], note: '', reason },
  ],
});

describe('결과 엑셀(작업군48)', () => {
  it('근거 부족 학생도 초안 시트에 빈 행으로 남고, 사유가 초안 시트와 검수 시트 확인할 곳에 보임', () => {
    const wb = XLSX.read(buildXlsx(report()), { type: 'array' });
    expect(wb.SheetNames).toEqual(['통합과학', '검수']);
    const sheet = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['통합과학']!, { header: 1 });
    expect(sheet).toHaveLength(4);
    expect(sheet[0]).toEqual(['응답 번호', '이름(직접 입력)', '최종 세특', '바이트', '사유']);
    // 이름 칸은 비고 응답 번호로 행과 맞춤
    expect(sheet.slice(1).map((r) => r[0])).toEqual(['1', '2', '3']);
    expect(sheet.slice(1).map((r) => r[1])).toEqual(['', '', '']);
    expect(sheet[1]![2]).toContain('표로 정리');
    expect(sheet[3]![2] ?? '').toBe('');
    expect(sheet[3]![4]).toBe(reason);
    const rev = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['검수']!, { header: 1 });
    expect(rev).toHaveLength(4);
    expect(rev[1]![4] ?? '').toBe('');
    expect(rev[2]![4]).toContain('교과 사실 확인');
    expect(rev[3]![1]).toBe('근거 부족');
    expect(rev[3]![4]).toBe(reason);
  });

  it('결과 엑셀 최종 세특 칸에 자동 줄바꿈 스타일과 줄 높이를 넣고, 열 너비를 읽기 좋게 맞춤', () => {
    const bytes = buildXlsx(report());
    expect(xmlOf(bytes, 'xl/styles.xml')).toContain('wrapText="1"');
    const sh = xmlOf(bytes, 'xl/worksheets/sheet1.xml');
    expect(sh).toMatch(/<c r="C2"[^>]*\bs="1"/);
    expect(sh).toMatch(/<c r="C4"[^>]*\bs="1"/);
    expect(sh).toContain('width="80.83203125"');
    expect(sh).toMatch(/<row r="2"[^>]*\bht="/);
    const rev = xmlOf(bytes, 'xl/worksheets/sheet2.xml');
    expect(rev).toMatch(/<c r="E4"[^>]*\bs="1"/);
  });

  it('앱 화면의 엑셀 내보내기도 같은 자동 줄바꿈·열 너비를 씀(과목 C열, 동아리 D열)', () => {
    const { data } = exportXlsx({
      subjectName: '통합과학',
      subject: [{ studentId: '10101', name: '가상학생', text: '긴 세특 문장을 여러 줄로 보이게 함.'.repeat(8) }],
      club: [{ studentId: '10101', name: '가상학생', clubName: '과학탐구반', text: '동아리 활동 내용을 여러 줄로 보이게 함.'.repeat(8) }],
    });
    expect(xmlOf(data, 'xl/styles.xml')).toContain('wrapText="1"');
    expect(xmlOf(data, 'xl/worksheets/sheet1.xml')).toMatch(/<c r="C2"[^>]*\bs="1"/);
    expect(xmlOf(data, 'xl/worksheets/sheet2.xml')).toMatch(/<c r="D2"[^>]*\bs="1"/);
    const wb = XLSX.read(data, { type: 'array' });
    expect(XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['통합과학']!, { header: 1 })[1]![2]).toContain('긴 세특');
  });

  it('결과 화면 문구: 공통 활동 없음의 뜻을 밝히고, 초안이 없는 학생의 사유를 보임', () => {
    const html = buildHtml(report());
    expect(html).not.toContain('수업 활동 없음');
    expect(html).toContain('모든 학생 공통 활동: 없음(학생이 고른 활동은 각 초안에 들어 있음)');
    expect(html).toContain(`초안 없음: ${reason}`);
    const withActs = buildHtml(report(['발표', '보고서 제출']));
    expect(withActs).toContain('모든 학생 공통 활동: 발표, 보고서 제출');
  });
});
