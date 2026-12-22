import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../src/app/screens/subject';
import '../../src/app/screens/questions';
import '../../src/app/screens/formMake';
import '../../src/app/screens/upload';
import '../../src/app/screens/cup';
import '../../src/app/screens/pairs';
import '../../src/app/screens/toneCheck';
import '../../src/app/screens/work';
import { canOpen, mountShell, show } from '../../src/app/router';
import { activeFormJob, lockReason, todoLine } from '../../src/app/steps.logic';
import { clearAll, emptyState, exportJson, importJson, loadSaved, replaceState, saveNow, state, student, update, work } from '../../src/app/store';
import { FRAME_NAME, reviewInfo } from '../../src/app/screens/work.logic';
import { setMock, setRealAi, type DraftInput } from '../../src/app/ai';
import { mockAi, setMockDelay } from '../../src/app/mockAi';
import { takeFile } from '../../src/app/screens/upload';
import { draftBasisKey, isDraftStale, runDraft, setPolishRunner, toneOf } from '../../src/app/workLogic';
import type { FormJob, ToneWork } from '../../src/types';

vi.mock('../../src/app/features', () => ({ SHOW_BATCH_DRAFT: true }));

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const flush = async (n = 25): Promise<void> => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};

function csvFile(name: string, body = '학번,이름,기억에 남는 활동,배운 점\n10101,학생가,코일에 자석을 넣고 빼며 검류계 바늘의 움직임을 관찰함,자석의 방향에 따라 전류의 방향이 반대로 바뀌는 현상을 설명함'): File {
  return new File([new TextEncoder().encode(body)], name, { type: 'text/csv' });
}

function sampleToneWork(axisTitle = '끝맺음'): ToneWork {
  const pairs = Array.from({ length: 10 }, (_, i) => ({
    no: i + 1,
    axis: `${axisTitle}: 한 일 vs 드러남`,
    a: `${i + 1}번 문장 가.`,
    b: `${i + 1}번 문장 나.`,
  }));
  const picks = pairs.map((p) => ({ no: p.no, picked: 'a' as const }));
  const decision = {
    version: 1 as const,
    rules: [{ axis: 'ending', axisName: '끝맺음', side: 'act', sideName: '한 일', rule: '한 일로 맺음', evidenceNos: [1], requestNos: [], confidence: 'high' as const }],
    undecided: [],
    summary: '한 일로 맺는 말투입니다.',
    requests: [],
    samples: pairs.map((p) => ({ no: p.no, text: p.a })),
    rejected: pairs.map((p) => ({ no: p.no, text: p.b })),
  };
  return {
    pairs,
    seed: 1,
    picks,
    requests: [],
    decision,
    decidedKey: 'k1',
    preview: '짧은 미리보기 글.',
    confirmed: true,
    applied: structuredClone(decision),
  };
}

function sampleForm(id: string, made = false): FormJob {
  return {
    id,
    createdAt: '2026-12-21T00:00:00.000Z',
    template: { subject: '과학', title: '과학 설문', intro: '안내', items: [] },
    ...(made ? { made: { formId: 'gf_1', editUrl: 'https://example.invalid/edit', shareUrl: 'https://example.invalid/view', at: '2026-12-21T00:05:00.000Z' } } : {}),
  };
}

describe('합친 앱 검토 지적 수정 회귀 시험', () => {
  beforeEach(async () => {
    setMock(true);
    setMockDelay(0);
    setRealAi(null);
    setPolishRunner(null);
    await clearAll();
    replaceState(emptyState());
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.getElementById('app')!);
  });

  it('1번: 다른 과목 설문을 올리면 문장 문제·말투·styleGuide를 모두 비우고 이어 쓰기 선택을 띄우지 않음', async () => {
    show('upload');
    await takeFile(csvFile('2026 통합과학.csv'), 'subj');
    update((w) => {
      w.styleGuide = '예전 지침';
      w.pairs = sampleToneWork();
    });
    await takeFile(csvFile('2026 한국사.csv'), 'subj');
    expect(work().survey?.title).toBe('한국사');
    expect(work().pairs).toBeUndefined();
    expect(work().styleGuide).toBe('');
    expect($('#toneCarry')).toBeNull();
  });

  it('1번: 같은 과목 설문을 다시 올릴 때 기본은 새로 고르기이고, 「전에 정한 말투를 이어 쓰기」를 누를 때만 이어 씀', async () => {
    show('upload');
    await takeFile(csvFile('2026 통합과학 1반.csv'), 'subj');
    const firstTone = sampleToneWork();
    update((w) => {
      w.pairs = structuredClone(firstTone);
    });

    // 다시 올리면 기본(새로 고르기)으로 pairs 비워지고 선택 배너 표시
    await takeFile(csvFile('2026 통합과학 2반.csv'), 'subj');
    expect(work().pairs).toBeUndefined();
    expect($('#toneCarry')).not.toBeNull();
    expect($('#toneCarry')!.textContent).toContain('기본은 새로 고르기');
    // 「새로 고르기」 클릭 -> 계속 비어 있고 배너 닫힘
    $('[data-act="toneNew"]')!.click();
    expect(work().pairs).toBeUndefined();
    expect($('#toneCarry')).toBeNull();

    // 다시 확정한 뒤 한 번 더 같은 과목 파일 업로드 -> 「전에 정한 말투를 이어 쓰기」 선택
    update((w) => {
      w.pairs = structuredClone(firstTone);
    });
    await takeFile(csvFile('2026 통합과학 3반.csv'), 'subj');
    expect(work().pairs).toBeUndefined();
    expect($('#toneCarry')).not.toBeNull();
    $('[data-act="toneKeep"]')!.click();
    expect(work().pairs?.applied).toEqual(firstTone.applied);
    expect(work().pairs?.confirmed).toBe(true);
    expect($('#toneCarry')).toBeNull();
  });

  it('2번: forms가 남아 있어도 formId가 null이면 activeFormJob이 undefined이고 문항·설문 만들기 단계가 잠김', () => {
    update((_w, s) => {
      s.forms = [sampleForm('f_made', true)];
      s.formId = null;
    });
    expect(activeFormJob(state())).toBeUndefined();
    expect(lockReason(work(), 'questions', 'subj', state())).toBe('과목을 먼저 골라 주세요');
    expect(lockReason(work(), 'formMake', 'subj', state())).toBe('과목을 먼저 골라 주세요');
    expect(canOpen('questions')).toBe(false);
    expect(canOpen('formMake')).toBe(false);
  });

  it('4A: 말투를 확정하지 않으면 작업 표에 알리고 「말투 확인으로 가기」를 두며, 초안 만들기는 막지 않음', async () => {
    const sent: DraftInput[] = [];
    setMock(false);
    setRealAi({
      ...mockAi,
      draft: async (a) => {
        sent.push(a);
        return { enough: true, draft: '실험 활동을 수행하며 원리를 정리함.', comps: [], picked: [] };
      },
      review: async () => [],
    });
    setPolishRunner(async (a) => ({ polished: a.draft, changes: [], factSuspects: [], unresolved: [], calls: 1 }));

    await takeFile(csvFile('과학.csv'), 'subj');
    const unconfirmed = sampleToneWork();
    unconfirmed.confirmed = false;
    delete unconfirmed.applied;
    update((w) => {
      w.cup = { candidates: [{ name: '탐구력', core: '', example: '' }], play: null, order: [0], used: 1 };
      w.pairs = unconfirmed;
    });

    show('work');
    expect($('#toneNotice')?.classList.contains('hide')).toBe(false);
    expect($('#toneNotice')?.hidden).toBe(false);
    expect($('#toneNotice')!.textContent).toContain('이대로 쓰기');
    expect(toneOf(work())).toBeNull();

    // 초안 만들기는 막히지 않음
    expect(($('#batchBtn') as HTMLButtonElement).disabled).toBe(false);
    await runDraft('subj', work(), 0);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.tone).toBeUndefined();

    // 말투 확인으로 가는 단추 동작
    $('[data-act="go-tone"]')!.click();
    expect(state().screen).toBe('toneCheck');
  });

  it('4A: 옛 저장 자료의 styleGuide만 있고 pairs가 없으면 안내 배너를 띄우지 않고 styleGuide를 이어 씀', async () => {
    const sent: DraftInput[] = [];
    setMock(false);
    setRealAi({
      ...mockAi,
      draft: async (a) => {
        sent.push(a);
        return { enough: true, draft: '관찰 결과를 정리함.', comps: [], picked: [] };
      },
      review: async () => [],
    });
    setPolishRunner(async (a) => ({ polished: a.draft, changes: [], factSuspects: [], unresolved: [], calls: 1 }));

    await takeFile(csvFile('과학.csv'), 'subj');
    update((w) => {
      w.styleGuide = '옛 말투 지침';
    });
    show('work');
    expect($('#toneNotice')?.classList.contains('hide')).toBe(true);
    expect($('#toneNotice')?.hidden).toBe(true);
    expect($('#toneNotice span')?.textContent).toBe('');
    await runDraft('subj', work(), 0);
    expect(sent[0]!.styleGuide).toBe('옛 말투 지침');
  });

  it('4B: 초안 기준 지문(basisKey)을 저장·복원하고, 앞 단계 변경 시 「앞 단계를 바꾸기 전에 쓴 글」 표시(지문 없는 옛 초안은 미표시, 직접 수정 보존)', async () => {
    await takeFile(csvFile('과학.csv'), 'subj');
    update((w) => {
      w.cup = {
        candidates: [
          { name: '탐구력', core: '', example: '' },
          { name: '소통력', core: '', example: '' },
        ],
        play: null,
        order: [0, 1],
        used: 2,
      };
      w.pairs = sampleToneWork();
    });
    await runDraft('subj', work(), 0);
    await flush();
    const st0 = work().students['0']!;
    expect(st0.basisKey).toBe(draftBasisKey(work()));
    expect(isDraftStale(work(), st0)).toBe(false);

    // 선생님이 초안을 직접 고친 글 + 지문 없는 옛 초안(1번 학생 가정) 준비
    update((w) => {
      w.students['0']!.draft = '선생님이 직접 다듬은 초안 문장임.';
    });
    const savedBasis = st0.basisKey;

    // 저장·불러오기(IndexedDB + JSON) 후에도 basisKey 유지
    await saveNow();
    replaceState(emptyState());
    expect(await loadSaved()).toBe('loaded');
    expect(work().students['0']!.basisKey).toBe(savedBasis);
    const json = exportJson();
    replaceState(emptyState());
    importJson(json);
    expect(work().students['0']!.basisKey).toBe(savedBasis);

    // 앞 단계 변경(역량 하나를 쓰지 않음으로 내림)
    update((w) => {
      w.cup!.used = 1;
    });
    show('work');
    expect(isDraftStale(work(), work().students['0'])).toBe(true);
    expect($('#staleNotice')?.classList.contains('hide')).toBe(false);
    expect($('#staleNotice')?.hidden).toBe(false);
    expect($('#staleNotice')!.textContent).toContain('앞 단계를 바꾸기 전에 쓴 글');
    expect($('#pills')?.textContent).toContain('앞 단계를 바꾸기 전에 쓴 글');
    // 선생님이 고친 글은 지워지거나 덮어써지지 않음
    expect(work().students['0']!.draft).toBe('선생님이 직접 다듬은 초안 문장임.');

    // 지문이 없는 옛 초안에는 표시하지 않음
    update((w) => {
      delete w.students['0']!.basisKey;
    });
    show('work');
    expect(isDraftStale(work(), work().students['0'])).toBe(false);
    expect($('#staleNotice')?.classList.contains('hide')).toBe(true);
    expect($('#staleNotice')?.hidden).toBe(true);
    expect($('#staleNotice span')?.textContent).toBe('');
    expect($('#pills')?.textContent).not.toContain('앞 단계를 바꾸기 전에 쓴 글');
  });

  it('고치면 좋은 것 1: cup 안내 문구와 미저장 옛 대진의 헤더 안내 확인', async () => {
    await takeFile(csvFile('과학.csv'), 'subj');
    update((w) => {
      w.cup = { candidates: [{ name: '가', core: '', example: '' }], play: { b: { done: true }, hist: [] }, order: null };
    });
    expect(todoLine(work(), 'cup')).toContain('다음 단계');
    show('cup');
    expect(document.querySelector('.taskbar')?.textContent).toContain('다음 단계를 누르면 지금 순서가 저장됩니다');
  });

  it('r19-tone-4 합치기: 「앞 단계를 바꾸기 전에 쓴 글」과 「비슷한 문장 꼴」이 함께 떠도 확인할 곳은 겹쳐 세지 않음', async () => {
    const csv = [
      '학번,이름,기억에 남는 활동,배운 점',
      '10101,학생가,물의 높이를 재어 차이를 기록함,높이가 다르다고 판단함',
      '10102,학생나,그림자 길이를 재어 기록함,빛이 더 세다고 판단함',
      '10103,학생다,종이 떨림을 살펴 기록함,소리가 작다고 판단함',
    ].join('\n');
    await takeFile(csvFile('과학.csv', csv), 'subj');
    update((w) => {
      w.activities = [];
      w.commonActivities = [];
      w.cup = {
        candidates: [
          { name: '탐구력', core: '', example: '' },
          { name: '소통력', core: '', example: '' },
        ],
        play: null,
        order: [0, 1],
        used: 2,
      };
      w.pairs = sampleToneWork();
    });
    const basis = draftBasisKey(work());
    const drafts = [
      '물의 높이가 다르다고 판단하며 눈금의 차이를 근거로 듦.',
      '햇빛이 더 세다고 판단하며 그림자의 길이를 근거로 듦.',
      '소리가 작아졌다고 판단하며 종이의 떨림을 근거로 듦.',
    ];
    update((w) => {
      drafts.forEach((draft, row) => {
        Object.assign(student(w, row), { draft, basisKey: basis, status: '초안', review: [], reviewedDraft: draft });
      });
      // 앞 단계 변경: 역량 하나를 쓰지 않음으로 내림
      w.cup!.used = 1;
    });

    const infos = reviewInfo('subj', work());
    // 확인할 곳 수는 「비슷한 문장 꼴」 1건만 세고, 「앞 단계를 바꾸기 전에 쓴 글」은 더하지 않음
    expect(infos.map((i) => i.kinds)).toEqual([[FRAME_NAME], [FRAME_NAME], [FRAME_NAME]]);
    // 254: 세 글 모두 범위보다 짧아 분량 확인 1건씩 더함(앞 단계 변경은 여전히 더하지 않음)
    expect(infos.map((i) => i.todo)).toEqual([2, 2, 2]);

    show('work');
    expect($('#staleNotice')?.classList.contains('hide')).toBe(false);
    expect($('#staleNotice')!.textContent).toContain('앞 단계를 바꾸기 전에 쓴 글 3명');
    expect($('#same')!.textContent).toContain('비슷한 문장 꼴3명');
    expect($('#pills')!.textContent).toContain('확인할 곳 2');
    expect($('#pills')!.textContent).toContain('앞 단계를 바꾸기 전에 쓴 글');
    expect($('#checks')!.textContent).toContain('3명의 초안이 첫 문장에서');
  });
});
