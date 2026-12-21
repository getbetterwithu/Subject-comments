// 화면 확인에서 나온 결함 4개: 근거 부족 표시 일치, 키가 없을 때 빈 구분선, 작업 없이 화면만 옮겨도 「저장됨」, 파일 칸 문항 수. 합성 자료만 씀.
import { describe, it, expect, beforeEach } from 'vitest';
import * as XLSX from 'xlsx';
import '../../src/app/screens/start';
import '../../src/app/screens/upload';
import '../../src/app/screens/work';
import '../../src/app/screens/settings';
import { mountShell, show, setTab } from '../../src/app/router';
import { clearAll, emptyState, replaceState, setInitial, state, update, isDirty, hasAnyWork, setMaskAll } from '../../src/app/store';
import { setMock } from '../../src/app/ai';
import { setMockDelay } from '../../src/app/mockAi';
import { takeFile } from '../../src/app/screens/upload';
import { reviewInfo, FILTERS } from '../../src/app/screens/work.logic';
import type { Work } from '../../src/types';

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const RICH = '철이 녹스는 산화 반응을 실험으로 관찰하고 온도 변화를 표로 정리해 원리를 설명함';

function survey(): NonNullable<Work['survey']> {
  const students = Array.from({ length: 4 }, (_, i) => ({ row: i, studentId: `9030${i + 1}`, name: `학생${'가나다라'[i]}`, answers: { 1: i === 3 ? '모름' : RICH } }));
  return {
    fileName: 'sample.xlsx',
    table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '활동'], rows: students.map((s) => [s.studentId, s.name, s.answers[1]]) },
    detected: { columns: [], questions: [{ no: 1, col: 2, title: '활동', short: false }], students, missingIdentity: false },
    useQuestions: [1],
    title: '통합과학',
    common: false,
    firstSemester: '',
  } as never;
}

beforeEach(async () => {
  await clearAll();
  replaceState(emptyState());
  setMock(true);
  setMockDelay(0);
  document.body.innerHTML = '<div id="app"></div>';
  mountShell(document.getElementById('app')!);
});

describe('1. 근거 부족 학생은 어디서나 「답이 모자람」', () => {
  it('초안을 만들기 전에도 위쪽 제외 수·걸러 보기 숫자·타일·상세 칩이 같음', () => {
    update((w) => void (w.survey = survey()));
    show('work');
    const infos = reviewInfo('subj', state().works.subj);
    expect(infos.map((i) => i.status)).toEqual(['대기', '대기', '대기', '근거 부족']);
    expect($('#batchWhy')!.textContent).toBe('제외: 답이 모자람 1명');
    expect(FILTERS.map((f) => f.label)).toEqual(['전체', '확인할 학생', '바이트 초과', '답이 모자람', '확인 전']);
    const thinBtn = $('#filters [data-f="thin"]')!;
    expect(thinBtn.querySelector('.c')!.textContent).toBe('1');
    const tiles = $$('#rows [data-row]');
    expect(tiles[3]!.textContent).toContain('답이 모자람');
    expect(tiles[3]!.textContent).not.toContain('초안 없음');
    expect(tiles[0]!.textContent).toContain('초안 없음');
    // 상세: 그 학생을 고르면 칩도 답이 모자람, 초안 칸은 「초안 만들지 않음」
    tiles[3]!.click();
    expect($('#pills')!.textContent).toContain('답이 모자람');
    expect($('#pills')!.textContent).not.toContain('초안 없음');
    expect($('#detail')!.textContent).toContain('초안 만들지 않음');
  });

  it('저장된 상태(오류·초안)가 있으면 그대로 보임', () => {
    update((w) => {
      w.survey = survey();
      w.students['3'] = { draft: '', status: '오류', comps: [], picked: [], review: null, reviewedDraft: '', instruction: '', instructions: [], error: 'x' } as never;
    });
    expect(reviewInfo('subj', state().works.subj)[3]!.status).toBe('오류');
  });
});

describe('2. 키가 없으면 AI 연결 카드 맨 위에 빈 구분선이 없음', () => {
  it('키 목록 칸을 그리지 않아 첫 줄이 카드의 첫 요소(구분선 없음)', () => {
    show('settings');
    expect($('#keys')).toBeNull();
    const panel = $('.set-row[data-p="ai"] .set-panel')!;
    const first = panel.firstElementChild as HTMLElement;
    expect(first.classList.contains('line')).toBe(true);
    expect(first.matches('.line:first-child')).toBe(true);
    expect(first.textContent).toContain('API 키 붙여 넣기');
  });
});

describe('3. 작업이 없으면 화면만 옮겨도 저장 표시가 바뀌지 않음', () => {
  it('설정을 열고 탭을 바꾸고 가림 스위치를 눌러도 저장하지 않음(「저장 전」 그대로)', async () => {
    // 앱을 처음 연 것처럼: 저장된 작업이 없을 때 main.ts가 쓰는 시작 상태
    await wait(400); // 앞 준비 단계의 저장 예약을 흘려보냄
    setInitial(emptyState());
    expect(isDirty()).toBe(false);
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.getElementById('app')!);
    expect(hasAnyWork()).toBe(false);
    show('settings');
    setTab('club');
    setMaskAll(false);
    setMaskAll(true);
    expect(isDirty()).toBe(false);
    await wait(400);
    expect(state().savedAt).toBeNull();
    expect($('[data-sc-time]')!.textContent).toBe('저장 전');
    expect(state().screen).toBe('settings');
    expect(state().tab).toBe('subj');
  });

  it('작업이 있으면 화면을 옮길 때 지금처럼 저장함', async () => {
    update((w) => void (w.survey = survey()));
    await wait(400);
    const before = state().savedAt;
    expect(before).not.toBeNull();
    show('settings');
    expect(isDirty()).toBe(true);
  });
});

describe('4. 파일 칸 문항 수는 학번·이름 칸을 빼고 셈', () => {
  it('학번·이름 칸 + 문항 5개 파일이면 「문항 5개」로, 아래 「선택한 문항 5개」와 같음', async () => {
    const aoa = [
      ['타임스탬프', '자신의 학번과 이름을 쓰시오.(*)', '기억에 남는 활동은?(*)', '흥미로운 개념은?(*)', '생활 속 화학 반응 사례는?', '진로와 연결해 보면?', '공부 태도는 어떻게 바뀌었나요?'],
      ...Array.from({ length: 3 }, (_, i) => ['2026-12-07 09:10:11', `1010${i + 1} 학생${'가나다'[i]}`, RICH, RICH + '가', RICH + '나', RICH + '다', RICH + '라']),
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '설문');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    show('upload');
    await takeFile(new File([buf], '통합과학.xlsx'), 'subj');
    await wait(0);
    const meta = $('.drop-meta')!.textContent!;
    expect(meta).toContain('응답 3명 · 문항 5개 · 학번·이름 칸 찾음');
    expect($('#todo')!.textContent).toContain('선택한 문항 5개');
  });
});
