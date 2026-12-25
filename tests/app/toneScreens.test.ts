// 문장 고르기 · 말투 확인 화면과 초안 연결. 합성 자료만 씀.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../src/app/screens/upload';
import { resetPairsDiff } from '../../src/app/screens/pairs';
import '../../src/app/screens/toneCheck';
import '../../src/app/screens/work';
import { mountShell, refresh } from '../../src/app/router';
import { clearAll, emptyState, replaceState, state, update, work } from '../../src/app/store';
import { setMock, setRealAi, type AiTasks, type DraftInput, type ToneTasks } from '../../src/app/ai';
import { mockAi, setMockDelay } from '../../src/app/mockAi';
import { decideTone, diffWords, readToneWork, toneError, toneMaterials, toneStale } from '../../src/app/toneFlow';
import { FIXED_SEED, defaultTonePairs, fixedTonePairs } from '../../src/app/tonePairsFixed';
import { stepState } from '../../src/app/steps.logic';
import { pressTwice, CONFIRM_MS } from '../../src/app/ui';
import { runDraft, toneForAi, toneOf } from '../../src/app/workLogic';
import type { ScreenId, Work } from '../../src/types';

const $ = (s: string): HTMLElement | null => document.querySelector(s);
const $$ = (s: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(s)];
const flush = async (): Promise<void> => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0));
};
// 가짜 시계는 setTimeout·setInterval만 바꿈. 기본값은 setImmediate까지 바꾸는데, fake-indexeddb가 setImmediate로 일을 이어 가므로
// 가짜 시계 동안 시작한 저장이 진짜 시계로 돌아온 뒤 끝나지 않아 다음 시험의 clearAll이 멈춤(배포 시험 시간 초과)
const TIMERS_ONLY: ('setTimeout' | 'clearTimeout' | 'setInterval' | 'clearInterval')[] = ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'];
const LONG = '산성 용액과 염기성 용액에 지시약을 넣고 색이 어떻게 달라지는지 표로 적어 비교했다';

function survey(): NonNullable<Work['survey']> {
  const students = ['학생가', '학생나'].map((name, i) => ({ row: i, studentId: `9020${i + 1}`, name, answers: { 1: `${LONG} ${i + 1}번째로 학생가와 함께 했다`, 2: LONG } }));
  return {
    fileName: 's.xlsx',
    table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '활동', '배운 점'], rows: students.map((s) => [s.studentId, s.name, s.answers[1], s.answers[2]]) },
    detected: { columns: [], questions: [{ no: 1, col: 2, title: '활동', short: false }, { no: 2, col: 3, title: '배운 점', short: false }], students, missingIdentity: false },
    useQuestions: [1, 2], title: '통합과학', common: false, firstSemester: '',
  } as never;
}

/** 부른 일을 적어 두는 연결 */
function stub(over: Partial<ToneTasks> = {}): { calls: string[]; drafts: DraftInput[]; asked: string[][] } {
  const seen = { calls: [] as string[], drafts: [] as DraftInput[], asked: [] as string[][] };
  const t = mockAi as AiTasks & ToneTasks;
  setMock(false);
  setRealAi({
    ...mockAi,
    tonePairs: (a) => (seen.calls.push('pairs'), (over.tonePairs ?? t.tonePairs)(a)),
    toneDecide: (a) => (seen.calls.push('decide'), seen.asked.push(a.requests), (over.toneDecide ?? t.toneDecide)(a)),
    tonePreview: (a) => (seen.calls.push('preview'), (over.tonePreview ?? t.tonePreview)(a)),
    draft: (a) => (seen.drafts.push(a), mockAi.draft(a)),
  });
  return seen;
}

/** 단계 막대의 잠금과 상관없이 이 화면을 그림(새 단계는 공통 틀이 붙을 때 열림) */
function open(id: ScreenId): void {
  state().screen = id;
  refresh();
}
const pickAll = (side: 'a' | 'b' = 'a'): void => $$(`.pr-opt[data-side="${side}"]`).forEach((b) => b.click());

beforeEach(async () => {
  await clearAll();
  resetPairsDiff();
  replaceState(emptyState(true));
  setMock(true);
  setMockDelay(0);
  toneError.pairs = toneError.tone = '';
  document.body.innerHTML = '<div id="app"></div>';
  mountShell(document.getElementById('app')!);
  update((w) => {
    w.survey = survey();
    w.mask = true;
  });
});
afterEach(() => {
  vi.useRealTimers();
  setRealAi(null);
  setMock(true);
});

/** 들어오면 고정 10문제가 바로 떠 있음 */
async function readyPairs(): Promise<void> {
  open('pairs');
  // 예전 방식으로 정해 둔 표현이 있는 작업은 시작을 눌러야 뜸
  $('[data-act="ready"]')?.click();
  await flush();
}
async function decided(): Promise<void> {
  await readyPairs();
  pickAll();
  await decideTone('subj', refresh);
  open('toneCheck');
}

describe('문장 고르기', () => {
  it('새 문제 확인은 8초 유지하고 취소하면 선택을 보존함', async () => {
    update((w) => void (w.survey!.title = '철학'));
    await readyPairs();
    $$('.pr-opt')[0]!.click();
    vi.useFakeTimers({ toFake: TIMERS_ONLY });
    $('[data-act="fresh"]')!.click();
    expect($('.pr-confirm')!.textContent).toContain('고른 결과가 지워집니다');
    await vi.advanceTimersByTimeAsync(7999);
    expect($('[data-act="cancel-fresh"]')).not.toBeNull();
    $('[data-act="cancel-fresh"]')!.click();
    expect($('.pr-confirm')).toBeNull();
    expect(work().pairs!.picks).toHaveLength(1);
    $('[data-act="fresh"]')!.click();
    await vi.advanceTimersByTimeAsync(8000);
    expect($('.pr-confirm')).toBeNull();
    expect($('[data-act="fresh"]')!.textContent).toBe('새 문제 받기');
  });

  it('같은 두 번 누르기 단추도 8초 동안 확인을 기다림', () => {
    vi.useFakeTimers({ toFake: TIMERS_ONLY });
    const b = document.createElement('button'); b.textContent='지우기';
    expect(pressTwice(b,'정말 지우기')).toBe(false);
    vi.advanceTimersByTime(CONFIRM_MS - 1);
    expect(b.textContent).toBe('정말 지우기');
    vi.advanceTimersByTime(1);
    expect(b.textContent).toBe('지우기');
  });

  it('새 문제를 만드는 동안 이전 보기는 사라지고 문제 자리에 진행 표시가 나옴', async () => {
    update((w) => void (w.survey!.title = '철학'));
    await readyPairs();
    const old = work().pairs!.pairs;
    const option = $$('.pr-opt')[0]!;
    option.click();
    let finish!: (pairs: typeof old) => void;
    stub({tonePairs: () => new Promise(resolve => { finish=resolve; })});
    $('[data-act="fresh"]')!.click();
    $('[data-act="fresh"]')!.click();
    expect($$('.pr-opt')).toHaveLength(0);
    expect($('.pr-list')!.getAttribute('aria-busy')).toBe('true');
    expect($('.pr-list')!.textContent).toContain('새 보기를 만들고 있어요');
    option.click();
    expect(work().pairs!.picks).toHaveLength(1);
    finish(old);
    await flush();
    expect($$('.pr-card')).toHaveLength(10);
    expect(work().pairs!.picks).toHaveLength(0);
  });

  it('들어오면 AI를 부르지 않고 과목의 고정 10문제를 바로 띄움. 「새 문제 받기」에서만 부름. 축 이름은 보이지 않음', async () => {
    const seen = stub();
    open('pairs');
    expect(seen.calls).toEqual([]);
    expect($('[data-act="make"]')).toBeNull();
    expect($$('.pr-card')).toHaveLength(10);
    expect(work().pairs!.seed).toBe(FIXED_SEED);
    // 과목 이름이 「통합과학」이므로 과학 소재의 3축 묶음 10판 — 「새 문제 받기」 단추와 설명을 숨김
    expect(work().pairs!.pairs.map((p) => [p.a, p.b])).toEqual(defaultTonePairs('통합과학').map((p) => [p.a, p.b]));
    expect($('.pr-list')!.textContent).not.toMatch(/opening|ending|문장 끝맺음|잇기와 나누기|문장을 여는 순서|꾸미는 말|판단의 자리/);
    expect($('[data-act="fresh"]')).toBeNull();
    // 새 자료가 없는 과목(철학)은 예전 고정 쌍과 「새 문제 받기」를 그대로 둠
    update((w) => void (w.survey!.title = '철학'));
    open('pairs');
    expect($('[data-act="fresh"]')).not.toBeNull();
    $('[data-act="fresh"]')!.click();
    await flush();
    expect(seen.calls).toEqual(['pairs']);
    expect(work().pairs!.seed).toBe(1);
    expect($$('.pr-card')).toHaveLength(10);
    expect($('.pr-list')!.textContent).not.toMatch(/opening|ending|문장 끝맺음|잇기와 나누기|문장을 여는 순서|꾸미는 말/);
    expect($('.pr')!.innerHTML).not.toContain('learned');
  });

  it('고르면 바로 바뀌고, 다 골라야 말투 확인이 켜짐. 다시 그리지 않아 보던 단추가 그대로', async () => {
    await readyPairs();
    const check = $('[data-act="check"]') as HTMLButtonElement;
    expect(check.disabled).toBe(true);
    const [a, b] = $$('.pr-card')[0]!.querySelectorAll<HTMLElement>('.pr-opt');
    a!.click();
    expect(a!.getAttribute('aria-pressed')).toBe('true');
    expect($('[data-left]')!.textContent).toBe('9개 남았습니다');
    b!.click();
    expect(a!.isConnected).toBe(true);
    expect([a!, b!].map((x) => x.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
    expect(work().pairs!.picks).toEqual([{ no: 1, picked: 'b' }]);
    pickAll();
    expect(work().pairs!.picks).toHaveLength(10);
    expect(($('[data-act="check"]') as HTMLButtonElement).disabled).toBe(false);
  });

  it('다른 부분 표시의 기본값은 꺼짐이고, 켜고 끔 선택을 기억함', async () => {
    await readyPairs();
    expect($('.pr-list')!.classList.contains('show-diff')).toBe(false);
    expect($('[data-act="diff"]')!.getAttribute('aria-pressed')).toBe('false');
    $('[data-act="diff"]')!.click();
    expect($('.pr-list')!.classList.contains('show-diff')).toBe(true);
    expect($('[data-act="diff"]')!.getAttribute('aria-pressed')).toBe('true');
    // 화면을 다시 그려도 선택한 상태를 유지
    open('pairs');
    expect($('.pr-list')!.classList.contains('show-diff')).toBe(true);
    expect($('[data-act="diff"]')!.getAttribute('aria-pressed')).toBe('true');
    $('[data-act="diff"]')!.click();
    expect($('.pr-list')!.classList.contains('show-diff')).toBe(false);
    expect($('[data-act="diff"]')!.getAttribute('aria-pressed')).toBe('false');
    open('pairs');
    expect($('.pr-list')!.classList.contains('show-diff')).toBe(false);
    const [x, y] = diffWords('잎을 재고 표를 그림.', '잎을 잼. 표를 그림.');
    expect(x.filter((p) => p.diff).map((p) => p.text)).toEqual(['재고']);
    expect(y.filter((p) => p.diff).map((p) => p.text)).toEqual(['잼.']);
  });

  it('새 문제는 두 번 눌러야 받고, 고친 말과 확정한 말투는 남음', async () => {
    update((w) => void (w.survey!.title = '철학'));
    await decided();
    $('[data-act="confirm"]')!.click();
    update((w) => void (w.pairs!.requests = ['짧게 써 주세요']));
    open('pairs');
    $('[data-act="fresh"]')!.click();
    await flush();
    expect(work().pairs!.picks).toHaveLength(10);
    $('[data-act="fresh"]')!.click();
    await flush();
    expect(work().pairs!.picks).toEqual([]);
    expect(work().pairs!.requests).toEqual(['짧게 써 주세요']);
    expect(toneOf(work())).not.toBeNull();
  });

  it('새 문제를 받지 못하면 이유를 보이고 보던 10문제는 그대로 남음', async () => {
    stub({ tonePairs: () => Promise.reject(new Error('잠시 뒤 다시 해 주세요')) });
    update((w) => void (w.survey!.title = '철학'));
    await readyPairs();
    const before = structuredClone(work().pairs!.pairs);
    $('[data-act="fresh"]')!.click();
    await flush();
    expect($('.err')!.textContent).toBe('잠시 뒤 다시 해 주세요');
    expect($$('.pr-card')).toHaveLength(10);
    expect(work().pairs!.pairs).toEqual(before);
  });

  it('과목이 목록에 없거나 동아리면 과목 소재가 없는 공통 쌍을 띄움', async () => {
    update((w) => void (w.survey!.title = '철학'));
    await readyPairs();
    expect(work().pairs!.pairs.map((p) => p.a)).toEqual(fixedTonePairs('').map((p) => p.a));
    expect(fixedTonePairs('과학', true)).toEqual(fixedTonePairs(''));
  });

  it('아직 고르지 않은 고정 문제는 과목 이름을 바꾸면 그 과목의 것으로 바뀌고, 하나라도 골랐으면 그대로', async () => {
    await readyPairs();
    update((w) => void (w.survey!.title = '2학년 수학'));
    refresh();
    expect(work().pairs!.pairs.map((p) => p.a)).toEqual(defaultTonePairs('2학년 수학').map((p) => p.a));
    $$('.pr-opt')[0]!.click();
    update((w) => void (w.survey!.title = '음악'));
    refresh();
    expect(work().pairs!.pairs.map((p) => p.a)).toEqual(defaultTonePairs('2학년 수학').map((p) => p.a));
    expect(work().pairs!.picks).toHaveLength(1);
  });

  it('받아 둔 문제와 고른 것, 정한 표현은 다시 들어와도 덮지 않음', async () => {
    await decided();
    $('[data-act="confirm"]')!.click();
    const saved = structuredClone(work().pairs!);
    update((w) => void (w.survey!.title = '미술'));
    open('pairs');
    expect(work().pairs).toEqual(saved);
    // AI가 만든 문제(씨앗 1 이상)는 고르기 전이어도 그대로
    const ai = fixedTonePairs('국어');
    update((w) => void (w.pairs = { pairs: ai, seed: 3, picks: [], requests: [], decision: null, decidedKey: '', preview: '', confirmed: false }));
    open('pairs');
    expect(work().pairs!.pairs).toEqual(ai);
    expect(work().pairs!.seed).toBe(3);
  });

  it('예전 방식으로 표현을 정해 둔 작업에는 저절로 넣지 않고, 시작을 눌러야 고정 10문제를 띄움', async () => {
    const seen = stub();
    update((w) => void (w.styleGuide = '문장 끝: 명사형 어미'));
    open('pairs');
    expect(work().pairs).toBeUndefined();
    expect(stepState(work(), 'toneCheck')).toBe('done');
    expect($$('.pr-card')).toHaveLength(0);
    $('[data-act="ready"]')!.click();
    expect($$('.pr-card')).toHaveLength(10);
    expect(seen.calls).toEqual([]);
  });

  it('소재는 가린 응답에서만 뽑음', () => {
    const m = toneMaterials(work(), 1);
    expect(m.length).toBeGreaterThan(0);
    expect(m.join()).not.toMatch(/학생가|학생나|9020/);
  });

  it('예전 세특 칸은 접혀 있고, 적으면 저장됨', async () => {
    await readyPairs();
    expect(($('.pr-past') as HTMLDetailsElement).open).toBe(false);
    const ta = $('.pr-past textarea') as HTMLTextAreaElement;
    ta.value = '예전에 쓴 글을 정리함.';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    expect(work().tone.samples).toEqual(['예전에 쓴 글을 정리함.']);
  });
});

describe('말투 확인', () => {
  it('정하기 한 번에 두 번 부르고, 규칙과 근거 문제와 짧은 글을 보임', async () => {
    const seen = stub();
    await readyPairs();
    pickAll();
    await decideTone('subj', refresh);
    expect(seen.calls).toEqual(['decide', 'preview']);
    open('toneCheck');
    // 새 3축 묶음 10판에서 모두 왼쪽만 고르면, 3:2로 갈린 축(undecided)과 4:1·5:0 확정 축(rules)을 합쳐 6축 모두 표시됨
    const d = work().pairs!.decision!;
    expect($$('.tc-rules.open > li')).toHaveLength(d.undecided.length);
    expect($$('.tc-rules:not(.open) > li')).toHaveLength(d.rules.length);
    expect(d.undecided.length + d.rules.length).toBe(6);
    expect($('.tc-ev')!.textContent).toMatch(/번에서 고른 문장/);
    expect($('.tc-sample p')!.textContent!.length).toBeGreaterThan(20);
    // 다시 열어도 또 부르지 않음
    open('toneCheck');
    expect(seen.calls).toHaveLength(2);
  });

  it('이대로 쓰기 뒤에만 다음 단계가 켜지고, 확정 전에는 건너뛰기 단추로 작업 표로 갈 수 있음', async () => {
    await decided();
    expect(work().pairs!.confirmed).toBe(false);
    const skip = $('[data-act="skip-tone"]')!;
    expect(skip).not.toBeNull();
    expect(skip.classList.contains('sm')).toBe(true);
    expect(skip.classList.contains('tc-wide')).toBe(false);
    expect($('[data-act="confirm"]')!.classList.contains('primary')).toBe(true);
    $('[data-act="confirm"]')!.click();
    expect(work().pairs!.confirmed).toBe(true);
    expect($('[data-act="go"]')).not.toBeNull();
    expect($('[data-act="skip-tone"]')).toBeNull();
  });

  it('말로 고치면 다시 정하고, 고친 말은 다음에 또 정해도 함께 감(이름은 가림)', async () => {
    const seen = stub();
    await decided();
    const say = async (text: string): Promise<void> => {
      const ta = $('[data-note]') as HTMLTextAreaElement;
      ta.value = text;
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      $('[data-act="fix"]')!.click();
      await flush();
    };
    await say('학생가 글처럼 짧게 써 주세요');
    await say('꾸미는 말을 줄여 주세요');
    expect(work().pairs!.requests).toEqual(['학생가 글처럼 짧게 써 주세요', '꾸미는 말을 줄여 주세요']);
    expect(work().pairs!.decision!.requests).toEqual(work().pairs!.requests);
    expect(seen.asked.at(-1)).toHaveLength(2);
    expect(seen.asked.at(-1)!.join()).not.toContain('학생가');
    expect($$('.tc-asked li')).toHaveLength(2);
    expect(seen.calls.filter((c) => c === 'decide')).toHaveLength(3);
  });

  it('고른 것이 바뀌면 다시 정하라고 하고, 확정은 막음. 초안은 앞서 확정한 말투를 씀', async () => {
    await decided();
    $('[data-act="confirm"]')!.click();
    const applied = work().pairs!.applied;
    open('pairs');
    $$('.pr-opt[data-side="b"]')[0]!.click();
    expect(toneStale(work())).toBe(true);
    open('toneCheck');
    expect($('.tc-stale')).not.toBeNull();
    expect(($('[data-act="confirm"]') as HTMLButtonElement).disabled).toBe(true);
    expect(toneOf(work())).toEqual(applied);
    // 되돌리면 다시 맞음
    open('pairs');
    $$('.pr-opt[data-side="a"]')[0]!.click();
    expect(toneStale(work())).toBe(false);
  });

  it('짧은 글을 받지 못해도 정한 말투와 고친 말은 남고, 글만 다시 받음', async () => {
    let fail = true;
    const seen = stub({ tonePreview: (a) => (fail ? Promise.reject(new Error('연결이 끊겼습니다')) : (mockAi as unknown as ToneTasks).tonePreview(a)) });
    await decided();
    expect(work().pairs!.decision).not.toBeNull();
    expect($('.err')!.textContent).toBe('연결이 끊겼습니다');
    fail = false;
    $('[data-act="preview"]')!.click();
    await flush();
    expect(seen.calls).toEqual(['decide', 'preview', 'preview']);
    expect($('.tc-sample')).not.toBeNull();
  });

  it('말투 미리보기(writePreview)에서도 rules·samples·rejected·requests의 학생 이름을 모두 가림', async () => {
    let previewArg: unknown = null;
    await decided();
    setMock(false);
    setRealAi({
      ...mockAi,
      tonePreview: ((a: unknown) => {
        previewArg = a;
        return Promise.resolve('미리보기');
      }) as ToneTasks['tonePreview'],
    });
    update((w) => {
      const d = w.pairs!.decision!;
      w.pairs!.preview = '';
      d.requests = ['학생가 말투로 써 주세요'];
      d.rules = [{ axis: 'ending', axisName: '끝맺음', side: 'act', sideName: '한 일', rule: '학생가처럼 끝맺음', evidenceNos: [1], requestNos: [], confidence: 'high' }];
      d.samples = [{ no: 1, text: '학생가가 실험함.' }];
      d.rejected = [{ no: 1, text: '학생나가 정리함.' }];
    });
    refresh();
    $('[data-act="preview"]')!.click();
    await flush();
    expect(previewArg).not.toBeNull();
    expect(JSON.stringify(previewArg)).not.toMatch(/학생가|학생나/);
  });
  it('화면에 만드는 쪽 말이 없음', async () => {
    await decided();
    expect($('.tc')!.textContent).not.toMatch(/AI|축|확신|토큰|모델/);
  });
});

describe('초안과 저장', () => {
  it('확정(이대로 쓰기) 전 말투는 초안에 들어가지 않고, 확정한 말투만 모든 학생에게 같게 감', async () => {
    const seen = stub();
    update((w) => {
      w.styleGuide = '옛 말투 지침';
      w.expr = { students: [], play: null, chosen: ['옛날에 고른 문장을 정리함.'], requests: ['옛 요청'] };
    });
    await runDraft('subj', work(), 0);
    expect(seen.drafts[0]).toMatchObject({ styleGuide: '옛 말투 지침', samples: ['옛날에 고른 문장을 정리함.'], requests: ['옛 요청'] });
    expect(seen.drafts[0]!.tone).toBeUndefined();

    // decision만 있고 확정하지 않았으면 toneOf는 null이고 옛 styleGuide 유지
    await decided();
    seen.drafts.length = 0;
    await runDraft('subj', work(), 0);
    expect(seen.drafts[0]!.tone).toBeUndefined();
    expect(seen.drafts[0]!.styleGuide).toBe('옛 말투 지침');

    // 이대로 쓰기(확정) 뒤에는 확정한 말투(applied)가 가고 옛 말투 지침과 고른 문장은 물러남
    $('[data-act="confirm"]')!.click();
    update((w) => void (w.pairs!.applied!.requests = ['학생가처럼 써 주세요']));
    seen.drafts.length = 0;
    await runDraft('subj', work(), 0);
    await runDraft('subj', work(), 1);
    const [x, y] = [seen.drafts[0]!, seen.drafts.at(-1)!];
    expect(x.tone).toEqual(y.tone);
    expect(x.tone!.samples).toHaveLength(10);
    expect(JSON.stringify(x.tone)).not.toContain('학생가');
    expect(x).toMatchObject({ styleGuide: '', requests: [] });
    expect(work().styleGuide).toBe('옛 말투 지침');
  });

  it('저장했다 읽어도 같고, 모양이 틀린 것은 버림', async () => {
    await decided();
    $('[data-act="confirm"]')!.click();
    const saved = JSON.parse(JSON.stringify(work().pairs));
    expect(readToneWork(saved)).toEqual(work().pairs);
    expect(readToneWork({ ...saved, picks: [{ no: 99, picked: 'a' }, { no: 1, picked: 'c' }], applied: null })).toMatchObject({ picks: [], confirmed: false });
    for (const bad of [undefined, null, 1, {}, { pairs: [] }, { pairs: [{ no: 1 }] }]) expect(readToneWork(bad)).toBeUndefined();
    expect(toneForAi(emptyState().works.subj)).toBeUndefined();
  });
});
