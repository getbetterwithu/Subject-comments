/** 2안 앱 틀 · 두 묶음 단계 막대 · 잠금 · 옛 저장본 호환 · 127.0.0.1 API 키 안내 숨김 검증. */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.hoisted(() => {
  class MemStorage {
    private m = new Map<string, string>();
    get length() { return this.m.size; }
    key(i: number) { return [...this.m.keys()][i] ?? null; }
    getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
    setItem(k: string, v: string) { this.m.set(k, String(v)); }
    removeItem(k: string) { this.m.delete(k); }
    clear() { this.m.clear(); }
  }
  for (const name of ['localStorage', 'sessionStorage']) {
    Object.defineProperty(globalThis, name, { value: new MemStorage(), configurable: true, writable: true });
  }
});

import '../../src/app/screens/start';
import '../../src/app/screens/subject';
import '../../src/app/screens/questions';
import '../../src/app/screens/upload';
import '../../src/app/screens/cup';
import '../../src/app/screens/work';
import '../../src/app/screens/export';
import '../../src/app/screens/settings';
import '../../src/app/screens/subject';
import '../../src/app/screens/questions';
import '../../src/app/screens/formMake';
import '../../src/app/screens/pairs';
import '../../src/app/screens/toneCheck';
import { mountShell, show, canOpen, stepsFor } from '../../src/app/router';
import { lockReason } from '../../src/app/steps.logic';
import { clearAll, emptyState, emptyWork, exportJson, importJson, replaceState, state, update } from '../../src/app/store';
import { clearKeys } from '../../src/app/keyStore';
import { _resetJobsForTest, createJob } from '../../src/app/jobs';
import { setMock } from '../../src/app/ai';
import { stateJson } from '../../src/drive/sheets';
import type { FormJob } from '../../src/types';

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[];

function fakeSurvey(title = '과학') {
  return {
    fileName: 'science.xlsx',
    table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '질문'], rows: [['10101', '학생가', '실험을 다시 해 보며 원인을 찾음']] },
    detected: {
      columns: [],
      questions: [{ no: 1, col: 2, title: '질문', short: false }],
      students: [{ row: 0, studentId: '10101', name: '학생가', answers: { 1: '실험을 다시 해 보며 원인을 찾음' } }],
      missingIdentity: false,
    },
    useQuestions: [1],
    title,
    common: false,
    firstSemester: '',
  };
}

function sampleForm(made: boolean): FormJob {
  return {
    id: made ? 'f_made' : 'f_draft',
    createdAt: '2026-12-21T01:00:00.000Z',
    template: { subject: '과학', title: made ? '2학년 3반 과학 설문' : '만드는 중 설문', intro: '안내', items: [] },
    ...(made
      ? {
          made: {
            formId: 'gf_123',
            editUrl: 'https://docs.google.com/forms/d/gf_123/edit',
            shareUrl: 'https://docs.google.com/forms/d/e/gf_123/viewform',
            at: '2026-12-21T01:05:00.000Z',
          },
        }
      : {}),
  };
}

describe('새 흐름 2안 앱 틀', () => {
  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    clearKeys();
    _resetJobsForTest();
    setMock(true);
    await clearAll();
    replaceState(emptyState());
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.getElementById('app')!);
  });

  it('두 묶음 단계 막대: 속한 묶음만 보이고 상단 전환 길과 응답 올리기 바로 가기 제공', () => {
    show('subject');
    expect(stepsFor('form').map((s) => s.id)).toEqual(['subject', 'questions', 'formMake']);
    expect($$('#steps .step').map((b) => b.dataset.go)).toEqual(['subject', 'questions', 'formMake']);
    expect($('.group-tabs [data-group="form"]')?.classList.contains('on')).toBe(true);
    expect($('.quick-upload-btn')).not.toBeNull();

    // 설문 만들기를 거치지 않고 바로 응답 올리기로 이동
    ($('.group-tabs [data-group="write"]') as HTMLButtonElement).click();
    expect(state().screen).toBe('upload');
    expect($$('#steps .step').map((b) => b.dataset.go)).toEqual([
      'upload', 'cup', 'pairs', 'toneCheck', 'work', 'export',
    ]);
  });

  it('잠금 규칙: pairs는 역량 순서, toneCheck는 문장 고르기 완료 필요, 말투 없이도 work 열림', () => {
    expect(canOpen('subject')).toBe(true);
    expect(canOpen('upload')).toBe(true);
    expect(canOpen('work')).toBe(false);

    update((w) => void (w.survey = fakeSurvey() as never));
    expect(canOpen('cup')).toBe(true);
    expect(canOpen('pairs')).toBe(false);
    expect(canOpen('toneCheck')).toBe(false);
    expect(canOpen('work')).toBe(true);
    expect(lockReason(state().works.subj, 'work')).toBeNull();

    update((w) => void (w.cup = { candidates: [{ name: '탐구', core: '탐구', example: '' }], play: null, order: [0], used: 1 }));
    expect(canOpen('pairs')).toBe(true);
    expect(canOpen('toneCheck')).toBe(false);
  });

  it('시작 화면: 작업 줄로 응답 대기·작성 중 설문과 진입점을 표시(옛 waitingFormCard/legacySavedRow 없음)', async () => {
    await createJob({ subject: '과학' });
    update((_w, s) => {
      s.forms = [sampleForm(true)];
    });
    await createJob({ subject: '과학' });
    update((_w, s) => {
      s.forms = [sampleForm(false)];
    });
    show('start');
    const txt = document.body.textContent ?? '';
    expect(txt).toContain('새 설문 만들기');
    expect(txt).toContain('받은 응답 파일로 바로 시작');
    expect(txt).toContain('체험해 보기');
    expect(txt).toContain('응답 대기');
    expect(txt).toContain('설문 작성 중');
    expect($$('.job-row')).toHaveLength(2);
    expect($$('.sc-form-item')).toHaveLength(0);
    expect(txt).not.toContain('응답을 기다리는 설문');
  });

  it('127.0.0.1 스킬 환경에서는 시작 화면에 AI 연결 설정 안내를 띄우지 않음', () => {
    setMock(false);
    const orig = window.location;
    Object.defineProperty(window, 'location', {
      value: { ...orig, hostname: '127.0.0.1', protocol: 'http:', origin: 'http://127.0.0.1:4780', pathname: '/' },
      configurable: true,
    });
    try {
      show('start');
      expect(document.body.textContent).not.toContain('AI 연결 설정');
      expect(document.body.textContent).not.toContain('API 키 등록');
    } finally {
      Object.defineProperty(window, 'location', { value: orig, configurable: true });
    }
  });

  it('옛 저장본 호환: tone/expr -> pairs, tab club -> subj, club 작업·forms·formId·cup.used 왕복 보존', () => {
    const legacy = emptyState();
    legacy.tab = 'club';
    legacy.screen = 'tone';
    legacy.forms = [sampleForm(true)];
    legacy.formId = 'f_made';
    legacy.works.subj.cup = {
      candidates: [{ name: 'A', core: '', example: '' }, { name: 'B', core: '', example: '' }],
      play: null,
      order: [1, 0],
      used: 1,
    };
    const clubWork = emptyWork();
    clubWork.survey = fakeSurvey('방송반') as never;
    clubWork.students['0'] = {
 draft:'관찰한 결과를 표로 정리함.', status:'초안', comps:[], picked:[], review:null,
 reviewedDraft:'', instruction:'', instructions:[], error:'', activityChecks:['발표']
};
clubWork.styleGuide='관찰 근거를 먼저 씀.';
legacy.works.club = clubWork;

    // 작업 파일 왕복
    importJson(JSON.stringify(legacy));
    expect(state().tab).toBe('subj');
    expect(state().screen).toBe('pairs');
    expect(state().works.club.survey?.title).toBe('방송반');
    expect(state().works.club.students['0']?.draft).toBe('관찰한 결과를 표로 정리함.');
    expect(state().works.club.students['0']?.activityChecks).toEqual(['발표']);
    expect(state().works.club.styleGuide).toBe('관찰 근거를 먼저 씀.');
    expect(state().works.subj.cup?.used).toBe(1);
    expect(state().forms).toHaveLength(1);
    expect(state().formId).toBe('f_made');

    // 드라이브 JSON 왕복
    const drivePayload = stateJson(state());
    replaceState(emptyState());
    importJson(drivePayload);
    expect(state().works.club.survey?.title).toBe('방송반');
    expect(state().works.club.students['0']?.draft).toBe('관찰한 결과를 표로 정리함.');
    expect(state().works.club.students['0']?.activityChecks).toEqual(['발표']);
    expect(state().works.club.styleGuide).toBe('관찰 근거를 먼저 씀.');
    expect(state().works.subj.cup?.used).toBe(1);
    expect(state().forms?.[0]?.made?.formId).toBe('gf_123');
    expect(state().formId).toBe('f_made');

    // expr도 pairs로 열림
    const legacyExpr = JSON.parse(exportJson());
    legacyExpr.screen = 'expr';
    importJson(JSON.stringify(legacyExpr));
    expect(state().screen).toBe('pairs');
  });
});
