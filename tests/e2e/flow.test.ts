/**
 * 처음부터 끝까지(모의 AI): 시작 → 설문 올리기(실제 통합과학 파일) → 역량 월드컵 → 말투(건너뛰기)
 * → 표현 월드컵 → 작업 표 전체 초안 → 엑셀 내보내기.
 * 화면이 아직 없는 단계는 it.todo. 화면이 나오면 todo를 it으로 바꿔 채움(단계끼리 상태를 이어 씀).
 * 실제 파일은 레포에 복사하지 않고 Downloads에서 읽음. 없으면 건너뜀. 학생 이름은 출력하지 않음.
 */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import * as XLSX from 'xlsx';
import '../../src/app/screens/start';
import '../../src/app/screens/upload';
import '../../src/app/screens/cup';
import '../../src/app/screens/tone';
import '../../src/app/screens/expr';
import '../../src/app/screens/work';
import '../../src/app/screens/export';
import '../../src/app/screens/settings';
import { mountShell, show } from '../../src/app/router';
import { state, replaceState, emptyState, clearAll, work } from '../../src/app/store';
import { ai, setMock } from '../../src/app/ai';
import { setMockDelay } from '../../src/app/mockAi';
import { takeFile } from '../../src/app/screens/upload';
import { aiInputs } from '../../src/app/screens/cup.logic';
import { checkText, byteLimit } from '../../src/rules/check';
import { exportXlsx } from '../../src/export/xlsx';
import { assessFidelity, shouldSkipDraft } from '../../src/survey';

const SCI = '/Users/cholhohuh/Downloads/TalkFile_2026 2학기 통합과학 수업 돌아보기!.xlsx.xlsx';
const FILE_NAME = 'TalkFile_2026 2학기 통합과학 수업 돌아보기!.xlsx.xlsx';

const flush = async (n = 3): Promise<void> => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[];
/** 원래 이름이 글에 몇 번 나오는지(이름 자체는 출력하지 않음) */
const nameHits = (text: string): number => {
  const names = work().survey!.detected.students.map((s) => s.name).filter(Boolean);
  return names.filter((n) => text.includes(n)).length;
};

describe.runIf(fs.existsSync(SCI))('처음부터 끝까지(모의 AI, 통합과학)', () => {
  beforeAll(async () => {
    setMock(true);
    setMockDelay(0);
    await clearAll();
    replaceState(emptyState());
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.getElementById('app')!);
  });

  it('0 시작 화면이 열림', () => {
    show('start');
    expect(state().screen).toBe('start');
    expect($('#screen h2')).not.toBeNull();
  });
  it.todo('0 시작 화면에서 「시작」(또는 해당 단추)을 누르면 설문 올리기로 감');

  it('1 설문 올리기: 56명 · 13문항, 학번·이름 칸, 가리기 켬', async () => {
    show('upload');
    await takeFile(new File([fs.readFileSync(SCI)], FILE_NAME), 'subj');
    expect($('.drop-meta')?.textContent).toBe('응답 56명 · 문항 13개 · 학번·이름 칸 찾음');
    expect(work().survey!.title).toBe('통합과학');
    expect(work().mask).toBe(true);
    $('[data-act=next]')!.click();
    expect(state().screen).toBe('cup');
    console.log('[e2e] 1 설문: 응답', work().survey!.detected.students.length, '명, 쓸 문항', work().survey!.useQuestions.length, '개');
  });

  it('2 역량 월드컵: 후보 16개, 16번 고르고 순서 정함 → 말투', async () => {
    await flush();
    expect($$('.pick').length).toBe(2);
    let n = 0;
    while ($$('.pick').length && n < 40) {
      $$('.pick')[n % 2]!.click(); // 왼쪽·오른쪽 번갈아
      n++;
    }
    expect(n).toBe(16);
    $('[data-act=save]')!.click();
    expect(work().cup!.order!.length).toBe(16);
    expect(state().screen).toBe('tone');
    const top = work().cup!.order!.slice(0, 3).map((i) => work().cup!.candidates[i]!.name);
    console.log('[e2e] 2 역량 순서 1~3위:', top.join(', '));
  });

  it.todo('3 말투: 예전 세특 없이 「건너뛰기」 → 표현 월드컵으로 감(Opus B 화면)');
  it.todo('4 표현 월드컵: 가상 학생 3명 × 문장 하나씩 고름, 한 번은 「더 다듬어볼게요」+요청, 떨어진 표현 재등장 없음 → w.styleGuide 채워짐(Opus B 화면)');
  it.todo('5 작업 표: 전체 초안 → 모든 학생 상태가 초안 또는 근거 부족, 초안 1단계 검수 결과 표시(메인 화면)');
  it.todo('5 작업 표: 학생 상세에서 초안 고치기 → 바이트·검수 바로 다시 계산(메인 화면)');
  it.todo('6 내보내기: 엑셀 내려받기 → 과목 탭 학번·이름·최종 세특·바이트, 파일 이름 「통합과학_세특_날짜.xlsx」(메인 화면)');

  // 화면이 나오기 전까지 3~6단계를 모듈로 이어 봄: 가린 응답 → 모의 초안 → 1단계 검수 → 엑셀
  it('3~6 모듈로 잇기: 모의 초안 전원 → 검수 → 엑셀(화면 대신)', async () => {
    const w = work();
    const sv = w.survey!;
    const { questions, students } = aiInputs(w);
    expect(nameHits(JSON.stringify(students))).toBe(0);
    const order = w.cup!.order!.map((i) => w.cup!.candidates[i]!.name);
    const limit = byteLimit(sv.common ? 'commonSubject' : 'subject', sv.firstSemester);
    const rows: { studentId: string; name: string; text: string }[] = [];
    let skipped = 0;
    let notEnough = 0;
    let issues = 0;
    for (let i = 0; i < students.length; i++) {
      const orig = sv.detected.students[i]!;
      if (shouldSkipDraft(assessFidelity(orig.answers, sv.detected.questions))) {
        skipped++;
        continue;
      }
      const out = await ai().draft({
        kind: 'subj', title: sv.title, questions, student: students[i]!, order,
        styleGuide: '', targetBytes: 750, limitBytes: limit, instruction: '',
      });
      if (!out.enough) {
        notEnough++;
        continue;
      }
      expect(nameHits(out.draft)).toBe(0);
      const r = checkText(out.draft, { kind: 'subject', limit });
      issues += r.issues.length;
      rows.push({ studentId: orig.studentId, name: orig.name, text: out.draft });
    }
    const { fileName, data } = exportXlsx({ subjectName: sv.title, subject: rows, date: new Date(2026, 11, 16) });
    expect(fileName).toBe('통합과학_세특_20261216.xlsx');
    const wb = XLSX.read(data, { type: 'array' });
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['과목']!, { header: 1 });
    expect(aoa[0]).toEqual(['학번', '이름', '최종 세특', '바이트']);
    expect(aoa.length - 1).toBe(rows.length);
    console.log(`[e2e] 3~6 모듈: 초안 ${rows.length}명, 충실도 부족으로 건너뜀 ${skipped}명, 모의 AI 근거 부족 ${notEnough}명, 1단계 검수 지적 ${issues}건, 엑셀 줄 ${aoa.length - 1}`);
  });
});
