/** 작업군46 2안(따뜻한 페이퍼) · 1·2단계 전환 · 종료 단추 및 확인 창 · 바로 1단계로 */
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../src/app/screens/start';
import '../../src/app/screens/subject';
import '../../src/app/screens/units';
import '../../src/app/screens/questions';
import '../../src/app/screens/formMake';
import '../../src/app/screens/upload';
import '../../src/app/screens/home';
import { mountShell, openQuitModal, show } from '../../src/app/router';
import { formDonePanel } from '../../src/app/screens/formDone';
import { resetHomeForTest } from '../../src/app/screens/home';
import { startJob } from '../../src/app/screens/subject.logic';
import { CLOSE_NOTICE } from '../../src/app/quitSave';
import { HR_FORM_STEPS, HR_WRITE_STEPS, hrGroupOf } from '../../src/homeroom/steps';
import { hrLockReason } from '../../src/homeroom/nav';
import type { ClassView } from '../../src/homeroom/api';
import { setMock } from '../../src/app/ai';
import { templateOf } from '../../src/forms/templates';
import { clearAll, emptyState, replaceState, state, update } from '../../src/app/store';
import { clearKeys } from '../../src/app/keyStore';
import { createJob, currentJob, isDemo, listJobs, startDemo } from '../../src/app/jobs';
import { _resetPreDemoJobForTest, rememberPreDemoJob } from '../../src/app/jobAction';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s);

function setLocalCsp(local: boolean): void {
  document.head.querySelectorAll('meta[http-equiv="Content-Security-Policy"]').forEach((m) => m.remove());
  if (!local) return;
  const meta = document.createElement('meta');
  meta.setAttribute('http-equiv', 'Content-Security-Policy');
  meta.setAttribute('content', "default-src 'self'; connect-src 'self' https://forms.googleapis.com");
  document.head.append(meta);
}

describe('작업군46 2안 실제 화면', () => {
  const origFetch = globalThis.fetch;

  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    clearKeys();
    resetHomeForTest();
    setMock(true);
    setLocalCsp(false);
    await clearAll();
    replaceState(emptyState());
    document.body.innerHTML = '<div id="app"></div>';
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    setLocalCsp(false);
    document.querySelector('#quitModal')?.remove();
    vi.restoreAllMocks();
  });

  it('2안(따뜻한 페이퍼) 색 변수와 좁은 화면(390px) 상단 고정 규칙을 적용함', () => {
    const css = readFileSync(resolve('src/app/styles.css'), 'utf8');
    expect(css).toContain('--bg: #F6F3EC;');
    expect(css).toContain('--primary: #1F4E46;');
    expect(css).toContain('--s2-accent: #7A4B2A;');
    expect(css).toContain('--s1-bg:');
    expect(css).toContain('--s2-bg:');

    const studio = readFileSync(resolve('src/app/styles.studio.css'), 'utf8');
    expect(studio).toContain('.app[data-stage="form"] { background: var(--s1-bg); }');
    expect(studio).toContain('.app[data-stage="write"] { background: var(--s2-bg); }');
    expect(studio).toMatch(/"left phase actions"\s*"meta meta meta"/);
    expect(studio).toMatch(/"brand actions"\s*"phase phase"/);
    expect(css).toContain('#D8E9E1');
    expect(css).toContain('#F4DFCC');

    const mainTs = readFileSync(resolve('src/app/main.ts'), 'utf8');
    expect(mainTs).not.toContain('CLOSE_NOTICE');
  });

  it('위쪽 막대 가운데 1·2단계 전환과 data-stage 배경 구분', () => {
    mountShell($('#app')!);
    show('subject');
    expect($('.app')?.getAttribute('data-stage')).toBe('form');
    const btns = [...document.querySelectorAll<HTMLButtonElement>('#tabs [data-group]')];
    expect(btns.map((b) => b.querySelector('.phase-label')?.textContent)).toEqual(['1단계 설문 만들기', '2단계 세특 쓰기']);
    expect($('.phase-arrow')?.textContent).toBe('→');
    expect(btns[0]?.classList.contains('on')).toBe(true);

    btns[1]!.click();
    expect($('.app')?.getAttribute('data-stage')).toBe('write');
    expect(state().screen).toBe('upload');
    expect(document.querySelector('#tabs [data-group="write"]')?.classList.contains('on')).toBe(true);

    show('home');
    expect($('.app')?.getAttribute('data-stage')).toBe('home');
    expect($('#tabs')?.classList.contains('hide')).toBe(true);
    expect($('#topbarMeta')?.classList.contains('hide')).toBe(true);

    show('subject');
    expect($('#topbarMeta')?.classList.contains('hide')).toBe(false);
    expect([...document.querySelectorAll('.topbar-right > *')].map((el) => el.id)).toEqual(['aiBadge', 'setBtn', 'quitBtn']);
    expect([...document.querySelectorAll('.topbar-meta > *')].map((el) => el.id)).toEqual([
      'demoTopBadge', 'exitDemoBtn', 'mySubjectBtn', 'manage', 'saved',
    ]);
  });

  it('설문 완료 칸에 「1단계를 마쳤습니다」 알림과 「2단계 시작하기 →」 단추 표시', () => {
    const out = formDonePanel({
      shareUrl: 'https://docs.google.com/forms/d/e/1/viewform',
      editUrl: 'https://docs.google.com/forms/d/1/edit',
      title: '과학 설문',
      subject: '과학',
      shareNote: '안내',
      nextStage: { go: 'upload', label: '2단계 시작하기 →', desc: '설문이 준비되었습니다.' },
    }).s;
    const host = document.createElement('div');
    host.innerHTML = out;
    expect(host.querySelector('.stage-done-banner h3')?.textContent).toBe('1단계를 마쳤습니다');
    const nextBtn = host.querySelector<HTMLButtonElement>('.btn-next-stage');
    expect(nextBtn?.textContent).toBe('2단계 시작하기 →');
    expect(nextBtn?.dataset.go).toBe('upload');
  });

  it('종료 단추는 설치된 화면(isLocalApp)에서만 보이고 체험·웹 화면에서는 숨김', () => {
    mountShell($('#app')!);
    expect($('#quitBtn')?.classList.contains('hide')).toBe(true);

    setLocalCsp(true);
    show('home');
    expect($('#quitBtn')?.classList.contains('hide')).toBe(false);
    expect($('#quitBtn')?.textContent).toContain('종료');
    expect($('#setBtn')?.nextElementSibling?.id).toBe('quitBtn');
    expect($('.home-close-notice')?.textContent).toContain(CLOSE_NOTICE);
    expect(CLOSE_NOTICE).toBe('창을 닫아도 작업실은 계속 켜져 있습니다. 완전히 끝내려면 오른쪽 위 「설정」 옆 「종료」를 눌러 주세요.');
  });

  it('종료 확인 창: 「저장하고 종료」 성공/실패 안내', async () => {
    setLocalCsp(true);
    mountShell($('#app')!);
    show('subject');

    globalThis.fetch = vi.fn(async () => new Response('{}', { status: 500 })) as typeof fetch;
    openQuitModal();
    expect($('#quitModalTitle')?.textContent).toBe('학생부 작업실을 종료할까요?');
    $('#quitConfirm')!.click();
    await new Promise((r) => setTimeout(r, 20));
    expect($('#quitModalErr')?.classList.contains('hide')).toBe(false);
    expect($('#quitModalErr')?.textContent).toContain('종료하지 못했습니다');

    globalThis.fetch = vi.fn(async () => new Response('{}', { status: 200 })) as typeof fetch;
    $('#quitConfirm')!.click();
    await new Promise((r) => setTimeout(r, 20));
    expect($('#quitModalDesc')?.textContent).toContain('종료하고 있습니다');
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/quit', expect.objectContaining({ method: 'POST' }));
  });

  it('종합의견 단계: hrUpload가 2단계 첫 칸이고 응답 0명일 때도 열림(나머지 2단계는 잠김)', () => {
    expect(HR_FORM_STEPS.map((s) => s.id)).toEqual(['hrClass', 'hrQuestions', 'hrSurvey']);
    expect(HR_WRITE_STEPS[0]?.id).toBe('hrUpload');
    expect(hrGroupOf('hrUpload')).toBe('write');
    const emptyClass = { summary: { students: [] } } as unknown as ClassView;
    expect(hrLockReason('hrUpload', emptyClass)).toBeNull();
    expect(hrLockReason('hrRank', emptyClass)).toBe('응답을 올리거나 「연습 반」으로 해 보세요');
    expect(hrLockReason('hrUpload', null)).toBe('학년·반을 먼저 정해 주세요');
  });

  it('대문에서 세특 「시작하기」를 누르면 중간 화면(start)을 거치지 않고 바로 1단계로 감', () => {
    mountShell($('#app')!);
    show('home');
    $('[data-home-start="seteuk"]')!.click();
    expect(state().screen).toBe('subject');

    const tpl = templateOf('과학');
    if (tpl) {
      const f = startJob(tpl);
      update((_w, s) => {
        s.forms = [f];
        s.formId = f.id;
      });
      show('home');
      $('[data-home-start="seteuk"]')!.click();
      expect(['units', 'questions']).toContain(state().screen);
    }
  });

  it('체험 중 대문으로 나가면 체험을 끝내 「종료」가 보이고, 체험 기록은 남으며, 세특 1단계에 체험 띠가 남지 않음(C6)', async () => {
    setLocalCsp(true);
    mountShell($('#app')!);
    _resetPreDemoJobForTest();
    const demo = await startDemo('한문');
    show('cup');
    expect(isDemo()).toBe(true);
    expect($('#demoTopBadge')?.classList.contains('hide')).toBe(false);
    expect($('#quitBtn')?.classList.contains('hide')).toBe(true);

    show('home');
    await new Promise((r) => setTimeout(r, 30));
    expect(isDemo()).toBe(false);
    expect($('#quitBtn')?.classList.contains('hide')).toBe(false);
    expect(listJobs().some((j) => j.id === demo.id && j.kind === 'demo')).toBe(true);

    $('[data-home-start="seteuk"]')!.click();
    expect(state().screen).toBe('subject');
    expect($('#demoTopBadge')?.classList.contains('hide')).toBe(true);
    expect($('#exitDemoBtn')?.classList.contains('hide')).toBe(true);
  });

  it('대문으로 나간 뒤 비동기 복원 전에 다른 화면으로 옮기면 이전 실제 작업으로 덮어쓰지 않음(경합 방지)', async () => {
    setLocalCsp(true);
    mountShell($('#app')!);
    _resetPreDemoJobForTest();
    const prev = await createJob({ subject: '한문' });
    update((w) => {
      w.activities = ['이전 활동'];
    });
    rememberPreDemoJob();
    await startDemo('한문');
    show('cup');

    // 대문으로 나간 직후 곧바로 세특 1단계로 이동(비동기 복원이 끝나기 전)
    show('home');
    $('[data-home-start="seteuk"]')!.click();
    expect(state().screen).toBe('subject');
    await new Promise((r) => setTimeout(r, 40));
    expect(state().screen).toBe('subject');
    expect(currentJob()?.id).not.toBe(prev.id);
    expect(isDemo()).toBe(false);
  });
});
