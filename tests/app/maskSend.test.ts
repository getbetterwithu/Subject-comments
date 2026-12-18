// 검토 반영: 여러 명을 쓰는 도중에 가림을 켜도 남은 학생은 가려서 나감, 문항 제목·설문 제목·고른 표현도 가림,
// 「작업 모두 지우기」가 브라우저 저장소에서 실패하면 안내하고 다시 누를 수 있음. 합성 자료만 씀.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import '../../src/app/screens/cup';
import '../../src/app/screens/settings';
import { mountShell, show } from '../../src/app/router';
import { clearAll, emptyState, replaceState, state, update, work } from '../../src/app/store';
import { setMock, setRealAi, type AiTasks, type DraftInput, type AiQuestion } from '../../src/app/ai';
import { setMockDelay } from '../../src/app/mockAi';
import { runBatch, runDraft, aiTitle, aiQuestions, setPolishRunner } from '../../src/app/workLogic';
import { CLEAR_FAILED } from '../../src/app/screens/settings';
import type { Work } from '../../src/types';

// 브라우저 저장소 지우기를 시험에서 실패시킬 수 있게
const fail = vi.hoisted(() => ({ del: false }));
vi.mock('../../src/app/storage', async (orig) => {
  const real = await orig<typeof import('../../src/app/storage')>();
  return { ...real, idbDel: (k: string) => (fail.del ? Promise.reject(new Error('blocked')) : real.idbDel(k)) };
});

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const flush = async (n = 8) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
const LONG = '철이 녹스는 산화 반응을 실험으로 관찰하고 원리를 정리함';
const NAMES = /학생가|학생나|학생다|학생라|학생마|9010\d/;

function survey(n: number, qTitle = '활동', title = '통합과학'): NonNullable<Work['survey']> {
  const students = Array.from({ length: n }, (_, i) => ({ row: i, studentId: `9010${i + 1}`, name: `학생${'가나다라마'[i]}`, answers: { 1: LONG } }));
  return {
    fileName: 'sample.xlsx',
    table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', qTitle], rows: students.map((s) => [s.studentId, s.name, s.answers[1]]) },
    detected: { columns: [], questions: [{ no: 1, col: 2, title: qTitle, short: false }], students, missingIdentity: false },
    useQuestions: [1],
    title,
    common: false,
    firstSemester: '',
  } as never;
}

type Seen = { draft: DraftInput[]; review: { questions: AiQuestion[]; student: unknown }[]; keywords: AiQuestion[][] };
function stub(onDraft?: (a: DraftInput) => void): Seen {
  const seen: Seen = { draft: [], review: [], keywords: [] };
  setMock(false);
  setRealAi({
    keywords: async ({ questions }) => (seen.keywords.push(questions), [{ name: '탐구력', count: 1 }] as never),
    virtualStudents: async () => [],
    sentencePair: async () => ['a', 'b'],
    styleGuide: async () => '',
    columnRoles: async ({ detected }) => detected,
    draft: async (a) => {
      seen.draft.push(a);
      onDraft?.(a);
      await new Promise((r) => setTimeout(r, 0));
      return { enough: true, comps: [], picked: [], draft: '산화 반응을 관찰함.' };
    },
    review: async (a) => (seen.review.push({ questions: a.questions, student: a.student }), []),
  } satisfies AiTasks);
  return seen;
}

beforeEach(async () => {
  fail.del = false;
  await clearAll();
  replaceState(emptyState(false));
  setMock(true);
  setMockDelay(0);
  setPolishRunner(null);
  document.body.innerHTML = '<div id="app"></div>';
  mountShell(document.getElementById('app')!);
});
afterEach(() => {
  setRealAi(null);
  setMock(true);
});

describe('1. 여러 명을 쓰는 도중에 가림을 켜면', () => {
  it('아직 차례가 오지 않은 학생은 그때의 가림 상태로 다시 만들어 가려서 나감', async () => {
    update((w) => {
      w.survey = survey(5);
      w.mask = false;
    });
    // 첫 요청이 나가는 순간 선생님이 가림을 켬
    const seen = stub(() => void (work().mask = true));
    await runBatch('subj', work());
    expect(seen.draft.length).toBe(5);
    // 첫 학생은 가림을 켜기 전에 나갔음(원문)
    expect(JSON.stringify(seen.draft[0]!.student)).toMatch(NAMES);
    // 나머지는 모두 가려서 나감
    for (const a of seen.draft.slice(1)) expect(JSON.stringify(a.student)).not.toMatch(NAMES);
    // 첫 학생도 쓰기 뒤 검수 요청은 가린 뒤라 가려서 나감
    expect(seen.review.length).toBe(5);
    for (const r of seen.review) expect(JSON.stringify(r.student)).not.toMatch(NAMES);
  });

  it('한 학생 안에서도 쓰기 → 검수 사이에 켠 가림이 검수 요청에 먹음', async () => {
    update((w) => {
      w.survey = survey(2);
      w.mask = false;
    });
    const seen = stub(() => void (work().mask = true));
    await runDraft('subj', work(), 1);
    expect(JSON.stringify(seen.draft[0]!.student)).toMatch(NAMES);
    expect(JSON.stringify(seen.review[0]!.student)).not.toMatch(NAMES);
  });
});

describe('2. 문항 제목·설문 제목도 가림', () => {
  it('가림을 켜면 초안·검수·역량 뽑기 요청의 문항 제목과 과목 이름에서 이 반 이름이 빠짐', async () => {
    update((w) => {
      w.survey = survey(3, '학생가와 함께한 실험 활동', '통합과학 학생나 모둠');
      w.mask = true;
    });
    const seen = stub();
    await runDraft('subj', work(), 2);
    const d = seen.draft[0]!;
    expect(d.title).toContain('통합과학');
    expect(d.title).not.toMatch(NAMES);
    expect(d.questions[0]!.title).toContain('실험 활동');
    expect(d.questions[0]!.title).not.toMatch(NAMES);
    expect(JSON.stringify(seen.review[0]!.questions)).not.toMatch(NAMES);
    // 역량 뽑기(cup → keywords)
    show('cup');
    await flush();
    expect(seen.keywords.length).toBeGreaterThan(0);
    expect(seen.keywords[0]![0]!.title).toContain('실험 활동');
    expect(JSON.stringify(seen.keywords[0])).not.toMatch(NAMES);
  });

  it('가림을 끄면 그대로, 화면·코드 검사용 원래 제목은 바뀌지 않음', () => {
    update((w) => {
      w.survey = survey(3, '학생가와 함께한 실험 활동', '통합과학 학생나 모둠');
      w.mask = false;
    });
    expect(aiTitle(work())).toBe('통합과학 학생나 모둠');
    expect(aiQuestions(work())[0]!.title).toBe('학생가와 함께한 실험 활동');
    update((w) => void (w.mask = true));
    expect(aiTitle(work())).not.toMatch(NAMES);
    expect(work().survey!.title).toBe('통합과학 학생나 모둠');
    expect(work().survey!.detected.questions[0]!.title).toBe('학생가와 함께한 실험 활동');
  });
});

describe('3. 고른 표현(samples)도 가림', () => {
  it('가림을 켜면 고른 표현 속 이 반 이름이 초안 요청에 나가지 않음, 끄면 그대로', async () => {
    update((w) => {
      w.survey = survey(3);
      w.mask = true;
      w.expr = { ...(w.expr ?? {}), chosen: ['학생가처럼 실험 결과를 꼼꼼히 정리함'] } as never;
    });
    let seen = stub();
    await runDraft('subj', work(), 1);
    expect(seen.draft[0]!.samples[0]).toContain('꼼꼼히 정리함');
    expect(JSON.stringify(seen.draft[0]!.samples)).not.toMatch(NAMES);
    // 저장된 고른 표현은 원래 글 그대로
    expect(work().expr!.chosen[0]).toContain('학생가');
    update((w) => void (w.mask = false));
    seen = stub();
    await runDraft('subj', work(), 1);
    expect(seen.draft[0]!.samples[0]).toContain('학생가');
  });
});

describe('4. 작업 모두 지우기 실패 안내', () => {
  it('브라우저 저장소에서 지우지 못하면 안내가 뜨고, 다시 누르면 지워지며 안내가 사라짐', async () => {
    update((w) => void (w.survey = survey(2)));
    await flush();
    show('settings');
    fail.del = true;
    $('[data-act="clearWork"]')!.click();
    $('[data-act="clearWork"]')!.click();
    await flush();
    // 지우지 못했으므로 작업은 그대로, 설정 화면에 안내
    expect(state().works.subj.survey).not.toBeNull();
    const err = $('.clear-err')!;
    expect(err).not.toBeNull();
    expect(err.getAttribute('role')).toBe('alert');
    expect(err.textContent).toBe(CLEAR_FAILED);
    const b = $('[data-act="clearWork"]') as HTMLButtonElement;
    expect(b.disabled).toBe(false);
    // 다시 누름(이번에는 성공)
    fail.del = false;
    b.click();
    $('[data-act="clearWork"]')!.click();
    for (let i = 0; i < 200 && state().works.subj.survey; i++) await flush(2);
    await flush();
    expect($('.clear-err')).toBeNull();
    expect(state().works.subj.survey).toBeNull();
  });
});
