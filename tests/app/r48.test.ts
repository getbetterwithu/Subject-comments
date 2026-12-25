/** 작업군48 화면 고침 1~8(웹 화면 기준). 시험 자료는 모두 지어낸 것 */
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import '../../src/app/screens/start';
import '../../src/app/screens/subject';
import '../../src/app/screens/units';
import '../../src/app/screens/questions';
import '../../src/app/screens/formMake';
import '../../src/app/screens/upload';
import '../../src/app/screens/cup';
import '../../src/app/screens/pairs';
import '../../src/app/screens/toneCheck';
import '../../src/app/screens/work';
import '../../src/app/screens/export';
import '../../src/app/screens/settings';
import '../../src/app/screens/home';
import { mountShell, show } from '../../src/app/router';
import { setMock } from '../../src/app/ai';
import { setMockDelay } from '../../src/app/mockAi';
import { refreshAiStatus, resetAiPickerForTest } from '../../src/app/screens/aiPicker';
import { aiGap, aiGapFor, isNoAiMessage } from '../../src/app/aiNeed';
import { addKey, clearKeys } from '../../src/app/keyStore';
import { clearAll, emptyState, replaceState, state, student, update, work } from '../../src/app/store';
import { takeFile } from '../../src/app/screens/upload';
import { stepState } from '../../src/app/steps.logic';
import { batchTargets, runBatch, runDraft } from '../../src/app/workLogic';
import { activityMismatch, draftCounts, reviewInfo } from '../../src/app/screens/work.logic';
import { summarize } from '../../src/app/screens/export.logic';
import { renderFormMake } from '../../src/app/screens/formMake';
import { startJob } from '../../src/app/screens/subject.logic';
import { templateOf } from '../../src/forms/templates';

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const flush = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
};

/** 지어낸 응답 파일(학생 3명) */
function surveyFile(name: string, subjectWord: string): File {
  const q1 = `${subjectWord} 수업에서 가장 기억에 남는 활동은?(*)`;
  const q2 = '그 활동에서 무엇을 배웠고 어떻게 바뀌었나요?(*)';
  const aoa = [
    ['응답일시', '참여자', '자신의 학번과 이름을 쓰시오.(*)', q1, q2],
    ['2026-12-01 09:00:00', '1', '30101 가상하나', '모둠 토의에서 자료를 비교하며 근거를 정리한 활동', '친구 의견과 내 근거를 표로 비교하며 주장을 고쳐 쓰는 방법을 배웠고 발표 전에 근거를 다시 확인하게 되었음'],
    ['2026-12-01 09:01:00', '2', '30102 가상두리', '보고서를 쓰며 그래프를 해석한 활동', '그래프의 변화 원인을 두 가지로 나누어 설명하는 방법을 익혔고 다른 자료와 비교해 결론을 고쳤음'],
    ['2026-12-01 09:02:00', '3', '30103 가상세나', '실험 결과를 발표한 활동', '실험이 예상과 다르게 나온 이유를 조원과 함께 찾아보며 변인을 다시 정해 실험을 반복했음'],
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '설문');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new File([buf], name);
}

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  clearKeys();
  setMockDelay(0);
  setMock(false);
  await clearAll();
  replaceState(emptyState());
  document.body.innerHTML = '<div id="app"></div>';
  mountShell(document.getElementById('app')!);
});

afterEach(() => {
  setMock(false);
  clearKeys();
});

describe('1. AI가 없을 때 무엇이 비었는지와 설정 단추', () => {
  it('웹에서 키가 없으면 비었다고 알리고, 키를 넣거나 가짜 AI면 알리지 않음', () => {
    const gap = aiGap();
    expect(gap?.title).toBe('연결된 AI가 없습니다');
    expect(gap?.items).toContain('넣은 API 키: 없음');
    expect(isNoAiMessage('API 키가 없습니다')).toBe(true);
    expect(isNoAiMessage('클로드 키가 모두 막혔습니다(…)')).toBe(false);
    // 키가 없을 때는 지난 오류가 아니어도 지금 상태로 안내
    expect(aiGapFor('API 키가 없습니다')?.items).toContain('넣은 API 키: 없음');
    addKey({ name: '시험 키', value: 'sk-ant-fake-0000', kind: 'anthropic' });
    expect(aiGap()).toBeNull();
    // 작업군51 C2: 키를 넣은 뒤에는 지난 키 없음 오류가 남아 있어도 지금 상태를 보고 안내하지 않음
    expect(aiGapFor('API 키가 없습니다')).toBeNull();
    clearKeys();
    setMock(true);
    expect(aiGap()).toBeNull();
  });

  it('설치 앱에서 AI 상태를 아직 못 읽으면 키 없음 오류로 안내 카드를 보이고, 직접 키나 읽은 AI 상태가 있으면 카드를 띄우지 않음(작업군51 C2 보완)', async () => {
    // 설치 앱은 local-bridge 항목이 키 목록 맨 앞에 늘 있음(serve.ts:82-104와 같게 흉내 냄)
    const putBridge = (): void => {
      const entry = { id: 'local-bridge', name: '내 컴퓨터', value: 'local-bridge', kind: 'gateway', status: 'ok' };
      for (const s of [sessionStorage, localStorage]) {
        s.setItem('seteuk.keys', JSON.stringify([entry]));
        s.setItem('seteuk.gateways', '[]');
      }
    };
    // 설치 앱이지만 아직 AI 상태를 읽지 못한 상태(이 시험 틀에서 저절로 읽은 상태를 지움)
    resetAiPickerForTest();
    const origFetch = globalThis.fetch;
    const meta = document.createElement('meta');
    meta.httpEquiv = 'Content-Security-Policy';
    meta.content = "connect-src 'self'";
    document.head.append(meta);
    try {
      putBridge();
      expect(aiGap()).toBeNull();
      // ⓐ 상태 null·키 없음 오류 → local-bridge가 있어도 안내 카드가 나옴
      const gap = aiGapFor('API 키가 없습니다');
      expect(gap?.items).toContain('넣은 API 키: 없음');
      // ⓑ 직접 키를 넣은 뒤 지난 키 없음 오류 → 카드 없음
      addKey({ name: '시험 키', value: 'sk-ant-fake-0000', kind: 'anthropic' });
      expect(aiGapFor('API 키가 없습니다')).toBeNull();
      clearKeys();
      putBridge();
      // ⓒ AI 상태를 읽어 쓸 수 있는 AI가 있으면 → 카드 없음
      globalThis.fetch = (async () => new Response(JSON.stringify({ local: true, chosen: 'claude', list: [{ id: 'claude', label: '클로드 코드', state: 'ready', hint: '' }] }), { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch;
      await refreshAiStatus(true);
      expect(aiGapFor('API 키가 없습니다')).toBeNull();
    } finally {
      globalThis.fetch = origFetch;
      meta.remove();
      clearKeys();
      resetAiPickerForTest();
    }
  });

  it('역량 순서 정하기: AI를 부르지 않고 안내 카드와 설정 단추를 보임', async () => {
    show('upload');
    await takeFile(surveyFile('국어 응답.xlsx', '국어'), 'subj');
    expect(work().survey).toBeTruthy();
    show('cup');
    await flush();
    const card = $('[data-ai-gap]');
    expect(card).not.toBeNull();
    expect(card!.textContent).toContain('역량 순서 정하기에는 AI가 필요합니다');
    expect(card!.textContent).toContain('넣은 API 키: 없음');
    expect($('.ai-load')).toBeNull();
    expect($('#screen')!.textContent).not.toContain('다시 시도');
    $('[data-ai-gap-settings]')!.click();
    expect(state().screen).toBe('settings');
  });

  it('표현 정하기: 들어가기만 해도 「API 키가 없습니다」가 뜨지 않고 안내 카드를 보임', async () => {
    setMock(true);
    show('upload');
    await takeFile(surveyFile('국어 응답.xlsx', '국어'), 'subj');
    show('cup');
    await flush();
    // 역량 순서를 저장하고, 문장 고르기 10문제를 모두 고른 상태로 만듦(고정 문제)
    update((w) => void (w.cup!.order = w.cup!.candidates.map((_, i) => i)));
    show('pairs');
    expect(state().screen).toBe('pairs');
    const tw = work().pairs!;
    for (const p of tw.pairs) $(`.pr-opt[data-no="${p.no}"][data-side="a"]`)?.click();
    setMock(false);
    $('[data-act="check"]')!.click();
    await flush();
    expect(state().screen).toBe('toneCheck');
    const text = $('#screen')!.textContent ?? '';
    expect($('[data-ai-gap]')).not.toBeNull();
    expect(text).toContain('표현 정하기에는 AI가 필요합니다');
    expect($('#screen .err')).toBeNull();
  });

  it('1단계 과목 고르기 화면에서 미리 알림(1단계와 응답 올리기는 지금 할 수 있음)', () => {
    show('subject');
    const card = $('[data-ai-gap]');
    expect(card).not.toBeNull();
    expect(card!.textContent).toContain('1단계(과목·단원 고르기, 문항 고치기, 설문 만들기)와 응답 올리기는 지금 바로 하실 수 있습니다');
    // 과목 카드는 그대로 누를 수 있음
    expect(document.querySelector('[data-pick]')).not.toBeNull();
  });
});

describe('3. 구글 설문 로그인 실패 뒤 대안', () => {
  it('실패 문구 바로 아래에 Apps Script 복사 단추와 게시·응답 받기 알림이 있고 고친 문항은 그대로', async () => {
    const tpl = templateOf('과학')!;
    const job = startJob(tpl);
    job.template = { ...job.template, title: '고친 제목 시험' };
    update((_w, s) => {
      s.forms = [job];
      s.formId = job.id;
    });
    const root = document.createElement('div');
    document.body.append(root);
    let copied = '';
    renderFormMake(root, {
      page: { protocol: 'https:', hostname: 'seteuk.example.org', origin: 'https://seteuk.example.org', pathname: '/', redirectUri: '', clientIdPresent: true, connectSrc: null },
      hasToken: () => false,
      requestToken: async () => {
        throw new Error('팝업이 막혀 구글 로그인 창을 열지 못했습니다.');
      },
      copy: async (t) => void (copied = t),
    });
    const create = root.querySelector<HTMLButtonElement>('#fm-create')!;
    expect(create.disabled).toBe(false);
    create.click();
    await flush();
    const warn = root.querySelector('.fm-warn[role="alert"]');
    expect(warn?.textContent).toContain('팝업');
    const box = warn?.nextElementSibling as HTMLElement | null;
    expect(box?.id).toBe('fm-fallback');
    expect(box?.textContent).toContain('게시');
    expect(box?.textContent).toContain('응답 받기가 켜진');
    box!.querySelector<HTMLButtonElement>('#fm-copy-script-near')!.click();
    await flush();
    expect(copied).toContain('고친 제목 시험');
    expect((state().forms ?? [])[0]!.template.title).toBe('고친 제목 시험');
  });
});

describe('4. 과목이 바뀌면 활동 선택을 비움', () => {
  it('진로 응답 뒤 한문 응답을 올리면 진로 활동이 남지 않고, 같은 과목이면 고친 목록을 그대로 둠', async () => {
    show('upload');
    await takeFile(surveyFile('진로 응답.xlsx', '진로'), 'subj');
    update((w) => {
      w.survey!.title = '진로';
      w.activities = [...(w.activities ?? []), '진로 탐색 활동', '직업 인터뷰'];
      w.commonActivities = [...(w.commonActivities ?? []), '진로 탐색 활동', '직업 인터뷰'];
      w.activitiesFor = '진로';
    });
    await takeFile(surveyFile('한문 응답.xlsx', '한문'), 'subj');
    expect(work().activities).not.toContain('진로 탐색 활동');
    expect(work().commonActivities).not.toContain('직업 인터뷰');
    expect(work().activitiesFor).toBe(work().survey!.title.trim());

    // 같은 과목 파일을 다시 올리면(응답이 늘어남) 선생님이 더한 활동은 남음
    update((w) => void (w.activities = [...(w.activities ?? []), '한자 카드 만들기']));
    await takeFile(surveyFile('한문 응답.xlsx', '한문'), 'subj');
    expect(work().activities).toContain('한자 카드 만들기');
  });

  it('딥시크 검토: 제목을 고친 뒤 다른 과목 파일을 올려도 앞 과목 활동·고친 제목이 따라오지 않고, 같은 과목이면 고친 제목과 활동이 남음', async () => {
    show('upload');
    await takeFile(surveyFile('진로 응답.xlsx', '진로'), 'subj');
    const typeTitle = (v: string): void => {
      const input = document.querySelector<HTMLInputElement>('[data-act=title]')!;
      input.value = v;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    typeTitle('2학기 진로 수업');
    update((w) => {
      w.activities = [...(w.activities ?? []), '진로 탐색 활동'];
      w.commonActivities = [...(w.commonActivities ?? []), '진로 탐색 활동'];
    });
    // 같은 과목 파일을 다시 올리면 고친 제목과 더한 활동이 남음
    await takeFile(surveyFile('진로 응답.xlsx', '진로'), 'subj');
    expect(work().survey!.title).toBe('2학기 진로 수업');
    expect(work().activities).toContain('진로 탐색 활동');
    // 다른 과목 파일: 고친 제목이 남지 않고 앞 과목 활동도 비움
    typeTitle('2학기 진로 수업');
    await takeFile(surveyFile('한문 응답.xlsx', '한문'), 'subj');
    expect(work().survey!.title).not.toBe('2학기 진로 수업');
    expect(work().activities).not.toContain('진로 탐색 활동');
    expect(work().commonActivities).not.toContain('진로 탐색 활동');
  });

  it('초안 만들기 직전 검사: 활동을 맞춘 과목과 지금 과목이 다르면 막고 알림', async () => {
    setMock(true);
    show('upload');
    await takeFile(surveyFile('국어 응답.xlsx', '국어'), 'subj');
    update((w) => {
      w.activitiesFor = '진로';
      w.survey!.title = '국어';
    });
    expect(activityMismatch(work())).toContain('「진로」');
    show('work');
    expect($('#workGate')!.textContent).toContain('「진로」 과목 것으로 남아 있습니다');
    expect(($('#batchBtn') as HTMLButtonElement).disabled).toBe(true);
    $('[data-act="acts-ok"]')!.click();
    expect(activityMismatch(work())).toBe('');
    expect($('#workGate')!.hidden).toBe(true);
  });
});

describe('5. 문장 고르기 진행 막대가 두 줄 머리글 아래에 붙음', () => {
  it('고정 62px 대신 머리글 높이(--topbar-h)를 따름', () => {
    const css = readFileSync(resolve('src/app/screens/pairs.css'), 'utf8');
    expect(css).not.toMatch(/\.pr-bar\s*\{[^}]*top:\s*62px/);
    expect(css).toMatch(/\.pr-bar\s*\{[^}]*top:\s*var\(--topbar-h/);
    const router = readFileSync(resolve('src/app/router.ts'), 'utf8');
    expect(router).toContain("setProperty('--topbar-h'");
  });
});

describe('6. 단계 표시', () => {
  it('「하는 중 · 완료」를 함께 쓰지 않고, 잠긴 단계는 「완료」로 보이지 않음', async () => {
    setMock(true);
    show('upload');
    await takeFile(surveyFile('국어 응답.xlsx', '국어'), 'subj');
    show('cup');
    await flush();
    const words = [...document.querySelectorAll('#steps .step-state')].map((x) => x.textContent);
    expect(words.join('|')).not.toContain('하는 중 · 완료');
    for (const b of document.querySelectorAll<HTMLButtonElement>('#steps button[disabled]')) {
      expect(b.querySelector('.step-state')?.textContent).not.toBe('완료');
    }
  });
});

describe('7·8. AI 없이 전체 초안 · 작업 표 숫자', () => {
  const setup = async () => {
    setMock(true);
    show('upload');
    await takeFile(surveyFile('국어 응답.xlsx', '국어'), 'subj');
    setMock(false);
    const rows = work().survey!.detected.students.map((s) => s.row);
    // 첫 학생: AI가 「근거 부족」이라고 한 학생, 둘째: 초안 있음, 셋째: 아직 없음
    update((w) => {
      const a = student(w, rows[0]!);
      a.status = '근거 부족';
      a.draftWarnings = ['답이 짧아 활동 근거를 찾지 못했습니다'];
      const b = student(w, rows[1]!);
      b.draft = '그래프의 변화 원인을 두 갈래로 나누어 설명함.';
      b.status = '초안';
    });
    return rows;
  };

  it('AI가 없어 못 부른 학생은 상태를 그대로 두고, 「답이 모자람」 학생은 「오류」로 바뀌지 않음', async () => {
    const rows = await setup();
    expect(batchTargets(work(), 'subj')).toEqual([rows[2]]);
    await runBatch('subj', work());
    expect(work().students[String(rows[0])]!.status).toBe('근거 부족');
    expect(work().students[String(rows[0])]!.error ?? '').toBe('');
    expect(work().students[String(rows[2])]?.status ?? '대기').toBe('대기');
    // 단독 초안 만들기도 같음
    await runDraft('subj', work(), rows[2]!);
    expect(work().students[String(rows[2])]!.status).toBe('대기');
    const sum = summarize('subj', work());
    expect(sum.notEnough).toBe(1);
    expect(sum.noDraft).toBe(1);
  });

  it('머리 줄과 진행 막대가 같은 기준으로 셈(더하면 전체 학생 수)', async () => {
    await setup();
    const c = draftCounts(reviewInfo('subj', work()));
    expect(c).toMatchObject({ total: 3, done: 1, thin: 1, error: 0, noRoom: 0, none: 1 });
    expect(c.done + c.thin + c.error + c.noRoom + c.none).toBe(c.total);
    show('work');
    // 딥시크 검토: 막대 글은 두 숫자를 함께, 막대 폭은 끝난 학생(초안 + 답이 모자람)으로 채움
    expect($('#prog .fig')!.textContent!.replace(/\s+/g, ' ').trim()).toBe('1 · 답이 모자람 1 / 3');
    expect(($('#prog .bar i') as HTMLElement).style.width).toBe('66.7%');
    const meta = $('#meta')!.textContent ?? '';
    expect(meta).toContain('초안 완료 1');
    expect(meta).toContain('답이 모자람 1');
    expect(meta).toContain('아직 없음 1');
    // AI가 없으면 전체 초안 단추를 잠그고 안내를 보임
    expect(($('#batchBtn') as HTMLButtonElement).disabled).toBe(true);
    expect($('#workGate [data-ai-gap]')).not.toBeNull();
  });

  it('딥시크 검토: 전체 초안을 누르지 않고 개별로만 써도, 응답이 모자라 초안을 만들지 않을 학생이 섞여 있으면 작업 표 단계가 끝남', async () => {
    const rows = await setup();
    update((w) => {
      // 셋째 학생은 응답을 비워 「답이 모자람」(저장 상태는 대기), 첫 학생도 저장 상태를 대기로 되돌림
      const third = w.survey!.detected.students.find((s) => s.row === rows[2])!;
      for (const k of Object.keys(third.answers)) third.answers[Number(k)] = '';
      student(w, rows[0]!).status = '대기';
      for (const k of Object.keys(w.survey!.detected.students.find((s) => s.row === rows[0])!.answers)) w.survey!.detected.students.find((s) => s.row === rows[0])!.answers[Number(k)] = '몰라';
    });
    expect(work().students[String(rows[2])]?.status ?? '대기').toBe('대기');
    expect(stepState(work(), 'work')).toBe('done');
    // 초안도 없고 응답도 충분한 학생이 있으면 아직 끝나지 않음
    update((w) => void (student(w, rows[1]!).draft = ''));
    expect(stepState(work(), 'work')).toBe('todo');
  });
});

describe('Aside 확인 반영: 화면에 보이는 과목 표기 「기술·가정」', () => {
  it('머리글 작업 이름·작업 표 소제목·내 과목 바꾸기 안내에 「기술가정」이 보이지 않음(저장된 제목은 그대로)', async () => {
    setMock(true);
    show('upload');
    await takeFile(surveyFile('기술 응답.xlsx', '기술'), 'subj');
    update((w) => void (w.survey!.title = '기술가정'));
    show('work');
    const head = document.querySelector('.sc-name')?.textContent ?? '';
    expect(head).toBe('기술·가정');
    expect(document.querySelector('h2.h1')?.textContent).toBe('기술·가정');
    expect(work().survey!.title).toBe('기술가정');
    const btn = document.querySelector<HTMLElement>('#mySubjectBtn')!;
    btn.dataset.jobSubj = '기술가정';
    btn.click();
    const modal = document.querySelector('#subjModal')?.textContent ?? '';
    expect(modal).toContain('지금 열린 「기술·가정」 작업');
    expect(modal).not.toContain('「기술가정」');
  });

  it('응답 올리기 저장값은 원 열쇠 「기술가정」을 유지하고 표시·내보내기에서만 「기술·가정」으로 보임(C3)', async () => {
    setMock(true);
    show('upload');
    const techTpl = templateOf('기술가정')!;
    const aoa = [
      ['응답일시', '참여자', '자신의 학번과 이름을 쓰시오.(*)', ...techTpl.items.map((it) => it.write.question)],
      ['2026-12-01 09:00:00', '1', '30101 가상하나', ...techTpl.items.map(() => '모둠 활동에서 설계도를 비교하고 재료를 골라 작품을 완성했음')],
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '설문');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    await takeFile(new File([buf], '응답.xlsx'), 'subj');
    expect(work().survey!.title).toBe('기술가정');
    expect(templateOf(work().survey!.title)?.subject).toBe('기술가정');
    expect(document.querySelector<HTMLInputElement>('[data-act="title"]')?.value).toBe('기술·가정');
    expect(summarize('subj', work()).input.subjectName).toBe('기술·가정');
    // 표시 이름(기술·가정)으로 저장돼 있던 설문 위에 다시 올려도 같은 과목으로 봄
    update((w) => {
      w.survey!.title = '기술·가정';
      w.activities = [...(w.activities ?? []), '기술 작품 설계'];
    });
    await takeFile(new File([buf], '응답.xlsx'), 'subj');
    expect(work().survey!.title).toBe('기술가정');
    expect(work().activities).toContain('기술 작품 설계');
  });
});
