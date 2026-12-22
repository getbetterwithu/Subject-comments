/** 직접 시험판(r20-ui): 1안 목록형 · 날짜·차수·새 차수 · 과목 고르기 · AI 고르기 · QR 생성/복호화 · 체험 제한 검증. */
import 'fake-indexeddb/auto';
import fs from 'node:fs';
import { inflateSync } from 'node:zlib';
import jsQR from 'jsqr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../src/app/screens/start';
import '../../src/app/screens/subject';
import '../../src/app/screens/units';
import '../../src/app/screens/questions';
import '../../src/app/screens/formMake';
import { takeFile } from '../../src/app/screens/upload';
import '../../src/app/screens/cup';
import '../../src/app/screens/pairs';
import '../../src/app/screens/toneCheck';
import '../../src/app/screens/work';
import '../../src/app/screens/export';
import '../../src/app/screens/settings';
import { mountShell, show } from '../../src/app/router';
import { FORM_STEPS, WRITE_STEPS } from '../../src/app/steps.logic';
import { clearAll, emptyState, loadSaved, replaceState, saveBlock, saveNow, setMemoryOnly, state, student, unblockSave, update, work } from '../../src/app/store';
import { idbGet, idbSet } from '../../src/app/storage';
import { createJob, currentJob, DEMO_DRAFT_LIMIT, exportBase, listJobs, mySubject, newVersion, openJob, removeJob, renameJob, restoreJob, restartDemo, setMySubject, startDemo } from '../../src/app/jobs';
import { _resetPreDemoJobForTest } from '../../src/app/jobAction';

const origJobs = vi.hoisted(() => ({ current: null as null | typeof import('../../src/app/jobs') }));
vi.mock('../../src/app/jobs', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../src/app/jobs')>();
  origJobs.current = mod;
  return {
    ...mod,
    openJob: vi.fn((...a: Parameters<typeof mod.openJob>) => mod.openJob(...a)),
    createJob: vi.fn((...a: Parameters<typeof mod.createJob>) => mod.createJob(...a)),
    newVersion: vi.fn((...a: Parameters<typeof mod.newVersion>) => mod.newVersion(...a)),
    startDemo: vi.fn((...a: Parameters<typeof mod.startDemo>) => mod.startDemo(...a)),
    restartDemo: vi.fn((...a: Parameters<typeof mod.restartDemo>) => mod.restartDemo(...a)),
    removeJob: vi.fn((...a: Parameters<typeof mod.removeJob>) => mod.removeJob(...a)),
    restoreJob: vi.fn((...a: Parameters<typeof mod.restoreJob>) => mod.restoreJob(...a)),
    renameJob: vi.fn((...a: Parameters<typeof mod.renameJob>) => mod.renameJob(...a)),
    setMySubject: vi.fn((...a: Parameters<typeof mod.setMySubject>) => mod.setMySubject(...a)),
  };
});
import type { AiStatus } from '../../src/app/aiChoice';
import { refreshAiStatus, resetAiPickerForTest } from '../../src/app/screens/aiPicker';
import { fidelityOf } from '../../src/app/workLogic';
import { shouldSkipDraft } from '../../src/survey';
import { setMock } from '../../src/app/ai';
import { renderFormMake } from '../../src/app/screens/formMake';
import { jobFrom } from '../../src/app/screens/subject.logic';
import { TEMPLATES } from '../../src/forms/templates';
import { buildQrPng } from '../../src/app/screens/qr';

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[];
/** 누른 단추의 일이 끝날 때까지. 작업 함수는 차례대로 돌므로, 없는 작업을 되살리는 일이 끝나면 앞의 것도 끝난 것 */
const flush = async (n = 4) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
  await origJobs.current!.restoreJob('없는 작업').catch(() => undefined);
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
/** 지금 작업에서 그 과목의 설문을 만들기 시작함(과목 화면에서 고른 것과 같음) */
const pickForm = (subject: string) => update((_w, s) => {
  const f = jobFrom(TEMPLATES.find((t) => t.subject === subject)!);
  s.forms = [f];
  s.formId = f.id;
});

const origLoc = window.location;
function setHostname(hostname: string): void {
  Object.defineProperty(window, 'location', {
    value: { ...origLoc, hostname, protocol: hostname === '127.0.0.1' ? 'http:' : 'https:', origin: hostname === '127.0.0.1' ? 'http://127.0.0.1:4780' : 'https://seteuk.example.org', pathname: '/' },
    configurable: true,
  });
}

/** 이 컴퓨터에 설치한 작업실 흉내: 그 서버가 넣는 접속 정책과 AI 고르기 주소 셋. null이면 공개 웹사이트 */
const origFetch = globalThis.fetch;
const aiCalls: string[] = [];
function setLocalServer(st: AiStatus | null): void {
  document.querySelectorAll('meta[data-test-local]').forEach((m) => m.remove());
  aiCalls.length = 0;
  globalThis.fetch = origFetch;
  if (!st) return;
  const meta = document.createElement('meta');
  meta.httpEquiv = 'Content-Security-Policy';
  meta.content = "connect-src https://127.0.0.1 'self'";
  meta.dataset.testLocal = '';
  document.head.append(meta);
  let now = structuredClone(st);
  globalThis.fetch = (async (u: RequestInfo | URL, o?: RequestInit) => {
    const path = String(u).split('?')[0]!;
    aiCalls.push(`${o?.method ?? 'GET'} ${path}`);
    const id = o?.body ? (JSON.parse(String(o.body)) as { id: string }).id : '';
    const ai = now.list.find((x) => x.id === id);
    if (path === '/api/choose') {
      if (ai?.state !== 'ready') return new Response(JSON.stringify({ error: '아직 쓸 수 없습니다.' }), { status: 400 });
      now = { ...now, chosen: ai.id };
    } else if (path === '/api/login') {
      // 새 창에서 로그인을 마친 것으로 봄
      if (ai) ai.state = 'ready';
      return new Response('{}');
    } else if (path !== '/api/status') return new Response('{}', { status: 404 });
    return new Response(JSON.stringify(now));
  }) as typeof fetch;
}

function decodePngToRgba(png: Uint8Array): { width: number; height: number; rgba: Uint8ClampedArray } {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  expect([...png.subarray(0, 8)]).toEqual(sig);
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let pos = 8;
  let width = 0;
  let height = 0;
  const idatParts: Uint8Array[] = [];
  while (pos < png.length) {
    const len = view.getUint32(pos);
    const type = String.fromCharCode(png[pos + 4]!, png[pos + 5]!, png[pos + 6]!, png[pos + 7]!);
    const data = png.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      const iv = new DataView(data.buffer, data.byteOffset, data.byteLength);
      width = iv.getUint32(0);
      height = iv.getUint32(4);
    } else if (type === 'IDAT') {
      idatParts.push(data);
    } else if (type === 'IEND') {
      break;
    }
    pos += 12 + len;
  }
  const merged = new Uint8Array(idatParts.reduce((a, b) => a + b.length, 0));
  let off = 0;
  for (const part of idatParts) {
    merged.set(part, off);
    off += part.length;
  }
  const raw = inflateSync(merged);
  const rgba = new Uint8ClampedArray(width * height * 4);
  const rowStride = 1 + width * 3;
  for (let y = 0; y < height; y++) {
    expect(raw[y * rowStride]).toBe(0);
    for (let x = 0; x < width; x++) {
      const src = y * rowStride + 1 + x * 3;
      const dst = (y * width + x) * 4;
      rgba[dst] = raw[src]!;
      rgba[dst + 1] = raw[src + 1]!;
      rgba[dst + 2] = raw[src + 2]!;
      rgba[dst + 3] = 255;
    }
  }
  return { width, height, rgba };
}

describe('직접 시험판 1안 목록 · 날짜차수 · AI/과목 · QR · 체험', () => {
  beforeEach(async () => {
    const mod = origJobs.current;
    if (mod) {
      vi.mocked(openJob).mockReset().mockImplementation((...a) => mod.openJob(...a));
      vi.mocked(createJob).mockReset().mockImplementation((...a) => mod.createJob(...a));
      vi.mocked(newVersion).mockReset().mockImplementation((...a) => mod.newVersion(...a));
      vi.mocked(startDemo).mockReset().mockImplementation((...a) => mod.startDemo(...a));
      vi.mocked(restartDemo).mockReset().mockImplementation((...a) => mod.restartDemo(...a));
      vi.mocked(removeJob).mockReset().mockImplementation((...a) => mod.removeJob(...a));
      vi.mocked(restoreJob).mockReset().mockImplementation((...a) => mod.restoreJob(...a));
      vi.mocked(renameJob).mockReset().mockImplementation((...a) => mod.renameJob(...a));
      vi.mocked(setMySubject).mockReset().mockImplementation((...a) => mod.setMySubject(...a));
    }
    _resetPreDemoJobForTest();
    setHostname('seteuk.example.org');
    localStorage.removeItem('seteuk.subject');
    setLocalServer(null);
    resetAiPickerForTest();
    setMock(true);
    unblockSave();
    setMemoryOnly(false);
    await clearAll();
    replaceState(emptyState());
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.getElementById('app')!);
  });

  afterEach(() => {
    setHostname(origLoc.hostname || 'localhost');
    localStorage.removeItem('seteuk.subject');
    setLocalServer(null);
    resetAiPickerForTest();
    document.querySelector('#qrModal')?.remove();
    document.querySelector('#subjModal')?.remove();
  });

  it('빈 처음 화면과 저장 멈춤(saveBlock) 알림을 표시한다', async () => {
    show('start');
    expect($('.door-gate-grid')?.textContent).toContain('세특 작성');
    expect($('.door-gate-grid')?.textContent).toContain('행동특성 및');
    expect($('.door-gate-card.homeroom button')?.hasAttribute('disabled')).toBe(true);
    expect($('#appFooter')?.textContent).toContain('© 2026 서울대학교사범대학부설중학교. All rights reserved.');
    expect($('#appFooter img.school-mark')).not.toBeNull();
    expect($('[data-act="newForm"]')).not.toBeNull();
    expect($('[data-act="startUpload"]')).not.toBeNull();
    expect($('[data-act="startDemo"]')).not.toBeNull();

    await idbSet('state', { app: 'seteuk-studio', version: 99, works: {} });
    expect(await loadSaved()).toBe('failed');
    expect(saveBlock()).toBe('load');
    show('start');
    expect(document.body.textContent).toContain('이 브라우저에 남은 작업을 읽지 못해 자동 저장을 멈췄습니다');

    unblockSave();
    replaceState(emptyState());
    await saveNow();
    // 다른 창에서 같은 작업을 더 새로 저장함
    await createJob({ subject: '한문' });
    pickForm('한문');
    await saveNow();
    const key = `meta:${currentJob()!.id}`;
    const mine = (await idbGet<{ saved: string }>(key))!;
    expect(mine.saved).toBeTruthy();
    await idbSet(key, { ...mine, saved: new Date(Date.now() + 60_000).toISOString() });
    update((w) => void (w.mask = !w.mask));
    await saveNow();
    expect(saveBlock()).toBe('newer');
    show('start');
    expect(document.body.textContent).toContain('다른 창에서 더 새로 저장해 자동 저장을 멈췄습니다');
  });

  it('1안 목록형: 날짜·차수·반 정보 · 새 차수로 다시 쓰기 · 묶음 · 이름 고치기 · 휴지통·되살리기 · 내보내기 파일명', async () => {
    const job1 = await createJob({ subject: '한문' });
    update((_w, s) => {
      s.works.subj.survey = {
        fileName: 'hanmun.xlsx',
        table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '질문'], rows: [['10301', '학생가', '성어를 풀이함'], ['10302', '학생나', '예문을 지음']] },
        detected: {
          columns: [],
          questions: [{ no: 1, col: 2, title: '질문', short: false }],
          students: [
            { row: 0, studentId: '10301', name: '학생가', answers: { 1: '성어를 풀이함' } },
            { row: 1, studentId: '10302', name: '학생나', answers: { 1: '예문을 지음' } },
          ],
          missingIdentity: false,
        },
        useQuestions: [1],
        title: '한문',
        common: false,
        firstSemester: '',
      } as never;
      student(s.works.subj, 0).draft = '초안 문장임.';
      s.screen = 'work';
    });

    const job2 = await createJob({ subject: '한문' });
    pickForm('한문');
    update((_w, s) => {
      s.forms![0]!.made = { formId: 'gf-w', editUrl: 'https://docs.google.com/forms/d/gf-w/edit', shareUrl: 'https://docs.google.com/forms/d/e/gf-w/viewform', at: '2026-12-21T00:00:00.000Z' };
    });

    show('start');
    expect($('.job-list')).not.toBeNull();
    expect($$('.job-row')).toHaveLength(2);
    expect(document.body.textContent).toContain('1차');
    expect(document.body.textContent).toContain('1학년 3반 · 2명');
    expect(document.body.textContent).toContain('설문 응답 기다리는 중');
    // 같은 과목뿐이므로 목록 줄에 과목을 적지 않음
    expect($(`[data-job-id="${job2.id}"] .job-meta`)?.textContent).toBe('설문 응답 기다리는 중');

    // 대기 작업에서 QR 보기 모달 띄우기 & Esc 닫기
    $(`[data-job-qr="${job2.id}"]`)!.click();
    expect($('#qrModal')).not.toBeNull();
    expect($('#qrModal')?.textContent).toContain('한문');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect($('#qrModal')).toBeNull();

    // 새 차수로 다시 쓰기: 2차가 새 행으로 생기고 1차는 아래 작은 줄로 남으며 초안은 비워짐
    $(`[data-job-new-ver="${job1.id}"]`)!.click();
    await flush();
    // 이 작업은 역량 순서를 정하지 않았으므로 그 단계부터 이어 함
    expect(state().screen).toBe('cup');
    expect(currentJob()).toMatchObject({ version: 2, groupId: job1.groupId });
    expect(student(work(), 0).draft).toBe('');

    // 2차에 초안을 쓰고 내보내기 파일 이름 확인
    update((w) => {
      student(w, 0).draft = '성어의 뜻을 생활 사례와 연결해 설명함.';
    });
    const blobs: { name: string }[] = [];
    const origCreate = URL.createObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock-xlsx') as typeof URL.createObjectURL;
    const origClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      blobs.push({ name: this.download });
    };
    try {
      show('export');
      $('[data-act="xlsx"]')!.click();
      expect(blobs[0]?.name).toMatch(/^세특_한문_1학년3반_\d{8}_2차\.xlsx$/);
    } finally {
      URL.createObjectURL = origCreate;
      HTMLAnchorElement.prototype.click = origClick;
    }

    // 목록에서 2차는 위, 1차는 아래(older-version), 2차 지워도 1차 번호 그대로
    show('start');
    const rows = $$('.job-row');
    expect(rows).toHaveLength(3);
    expect(rows.some((r) => r.classList.contains('is-older-version'))).toBe(true);

    // 이름 고치기
    $(`[data-job-edit="${job1.id}"]`)!.click();
    const inp = $(`[data-rename-input="${job1.id}"]`) as HTMLInputElement;
    inp.value = '한문 1학년 3반 확정본';
    $(`[data-job-rename-form="${job1.id}"]`)!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();
    expect(document.body.textContent).toContain('한문 1학년 3반 확정본');

    // 휴지통 및 되살리기
    $(`[data-job-remove="${job2.id}"]`)!.click();
    await flush();
    expect($$('.job-row')).toHaveLength(2);
    $('[data-act="toggleTrash"]')!.click();
    $(`[data-job-restore="${job2.id}"]`)!.click();
    await flush();
    expect($$('.job-row')).toHaveLength(3);
  });

  it('127.0.0.1에서는 AI 고르기 → 과목 고르기 순으로 진행하고 위 막대에서 AI·과목을 바꾼다(local=false 숨김)', async () => {
    await refreshAiStatus(true);
    show('start');
    expect($('.ai-picker')).toBeNull();
    expect($('#aiBadge')?.classList.contains('hide')).toBe(true);

    setHostname('127.0.0.1');
    const st: AiStatus = {
      local: true,
      chosen: null,
      list: [
        { id: 'codex', label: 'GPT', state: 'ready', hint: '바로 쓸 수 있습니다.' },
        { id: 'claude', label: '클로드', state: 'login', hint: '로그인이 필요합니다.' },
        { id: 'antigravity', label: '구글', state: 'install', hint: '설치가 필요합니다.' },
      ],
    };
    setLocalServer(st);
    await refreshAiStatus(true);
    show('start');
    expect(document.body.textContent).toContain('함께 쓸 AI를 골라 주세요');
    expect($('.ai-picker')!.textContent).toContain('Claude는 유료 요금제(Pro 이상)에 가입한 계정이어야 쓸 수 있습니다');
    // 14번: GPT(ready) 카드에는 칩 외에 본문에 「바로 쓸 수 있습니다」가 중복되지 않음
    expect($('[data-ai-id="codex"] .ai-hint')).toBeNull();

    $('[data-ai-choose="codex"]')!.click();
    await flush();
    // 단추가 이 컴퓨터 프로그램의 진짜 주소에 닿음(그 주소가 하는 일은 tests/skill/aiChoice.test.ts)
    expect(aiCalls).toContain('POST /api/choose');
    expect(aiCalls).not.toContain('POST /api/login');
    expect($('#aiBadgeText')?.textContent).toBe('GPT');
    expect(document.body.textContent).toContain('어느 과목을 가르치시나요?');

    // 과목 고르기 후 위 막대에 과목 표시
    $('[data-first-subj="한문"]')!.click();
    await flush();
    expect(mySubject()).toBe('한문');
    expect($('#mySubjectBtn')?.classList.contains('hide')).toBe(false);
    expect($('#mySubjectBtn')?.textContent).toBe('한문');
    expect($('.door-gate-grid')).not.toBeNull();

    // 위 막대 과목 눌러 바꾸기
    $('#mySubjectBtn')!.click();
    expect($('#subjModal')).not.toBeNull();
    $('[data-choose-subj="국어"]')!.click();
    await flush();
    expect(mySubject()).toBe('국어');
    expect($('#mySubjectBtn')?.textContent).toBe('국어');

    // 설정 화면 AI 연결에서도 같은 고르기
    show('settings');
    expect($('#screen [data-p="ai"] .ai-picker')).not.toBeNull();
    $('[data-ai-login="claude"]')!.click();
    await flush();
    expect(aiCalls).toContain('POST /api/login');
    $('[data-ai-choose="claude"]')!.click();
    await flush();
    expect($('#aiBadgeText')?.textContent).toBe('클로드');
  });

  it('QR코드: 설문 직후 저절로 보이고, 짧은/긴 구글 주소를 1000px 이상 PNG로 저장해 다시 읽어도 일치한다', () => {
    const shortUrl = 'https://forms.gle/abc123';
    const longUrl = 'https://docs.google.com/forms/d/e/1FAIpQLScLongSurveyIdentifierExampleWithManyCharactersForClassroom1234567890/viewform?usp=pp_url&entry.104928371=10101&entry.204928372=student';
    for (const url of [shortUrl, longUrl]) {
      const { bytes, width, height } = buildQrPng(url);
      expect(width).toBeGreaterThanOrEqual(1000);
      expect(height).toBeGreaterThanOrEqual(1000);
      const img = decodePngToRgba(bytes);
      // 둘레 흰 여백(0,0 픽셀은 흰색)
      expect([img.rgba[0], img.rgba[1], img.rgba[2]]).toEqual([255, 255, 255]);
      const decoded = jsQR(img.rgba, img.width, img.height);
      expect(decoded?.data).toBe(url);
    }

    replaceState({
      ...emptyState(),
      formId: 'f1',
      forms: [{
        id: 'f1',
        createdAt: '2026-12-21T00:00:00.000Z',
        template: { subject: '한문', title: '1학년 3반 한문 설문', intro: '', items: [] },
        made: { formId: 'gf1', editUrl: 'https://docs.google.com/forms/d/gf1/edit', shareUrl: longUrl, at: '2026-12-21T00:00:00.000Z' },
      }],
    });
    const fmRoot = document.createElement('div');
    document.body.append(fmRoot);
    renderFormMake(fmRoot, { page: { protocol: 'https:', hostname: 'seteuk.example.org', origin: 'https://seteuk.example.org', pathname: '/', redirectUri: '', clientIdPresent: true, connectSrc: null } });
    expect(fmRoot.querySelector('#fm-qr-box svg.qr-svg')).not.toBeNull();
    fmRoot.querySelector<HTMLElement>('#fm-qr-big')!.click();
    expect($('#qrModal svg.qr-svg')).not.toBeNull();
    expect($('#qrModal')?.textContent).toContain('1학년 3반 한문 설문');
    $('#qrModalClose')!.click();
    expect($('#qrModal')).toBeNull();
    fmRoot.remove();
  });

  it('체험: 과목 고르기에서 시작하고 위 막대 표시 · 3명 제한 · 내 작업 복귀가 동작한다', async () => {
    await setMySubject('한문');
    const real = await createJob({ subject: '한문' });
    pickForm('한문');
    show('subject');
    expect($('#sj-try-demo')).not.toBeNull();
    $('#sj-try-demo')!.click();
    await flush();

    // 응답이 올라온 상태로 시작하므로 다음 할 일은 과목 역량 순서 정하기
    expect(state().screen).toBe('cup');
    expect($('#demoTopBadge')?.classList.contains('hide')).toBe(false);
    expect($('#exitDemoBtn')?.classList.contains('hide')).toBe(false);
    show('work');
    expect($('#demoBanner')?.textContent).toContain(`${DEMO_DRAFT_LIMIT}명까지만`);

    const rows = work().survey!.detected.students.slice(0, DEMO_DRAFT_LIMIT).map((x) => x.row);
    update((w) => {
      for (const r of rows) student(w, r).draft = '체험 초안임.';
      w.selected = work().survey!.detected.students[DEMO_DRAFT_LIMIT]!.row;
    });
    show('work');
    expect(($('[data-act="draft"]') as HTMLButtonElement).disabled).toBe(true);
    expect($('#demoLimitWhy')?.textContent).toContain(`${DEMO_DRAFT_LIMIT}명까지만`);
    // 세 명 제한으로 빠진 학생을 「근거 부족」으로 세지 않음
    expect(($('#batchBtn') as HTMLButtonElement).title).toMatch(/체험은 3명까지/);
    const thinNow = work().survey!.detected.students.filter((x) => shouldSkipDraft(fidelityOf(work(), x)) && !work().students[String(x.row)]?.draft).length;
    expect(/답이 모자람 (\d+)명/.exec(($('#batchBtn') as HTMLButtonElement).title)?.[1] ?? '0').toBe(String(thinNow));

    // 8번: 작업 목록으로 나가면 위 막대의 「체험」·「내 작업으로 돌아가기」를 숨김
    show('start');
    expect($('#demoTopBadge')?.classList.contains('hide')).toBe(true);
    expect($('#exitDemoBtn')?.classList.contains('hide')).toBe(true);
    // 15번: 이름 고치기 단추에 「이름」 글자가 보임
    expect($(`[data-job-edit="${real.id}"]`)?.textContent).toContain('이름');
    show('work');

    $('#exitDemoBtn')!.click();
    await flush();
    expect(listJobs().some((j) => j.id === real.id)).toBe(true);
    expect($('#demoTopBadge')?.classList.contains('hide')).toBe(true);
    const d = await startDemo('미술');
    expect(d.kind).toBe('demo');
  });

  it('작은 고침 1·4·5: stage=form 문구, startUpload 새 작업 보존, 휴지통 안내·되돌리기', async () => {
    await setMySubject('한문');
    const formJob = await createJob({ subject: '한문' });
    show('start');
    expect($(`[data-job-id="${formJob.id}"] .job-meta`)?.textContent).toBe('설문 만드는 중');

    // 기존 작업에 설문·초안을 채워 두고 「받은 응답 파일로 바로 시작」 한 번 클릭
    update((_w, s) => {
      s.works.subj.survey = {
        fileName: 'hanmun.xlsx',
        table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '질문'], rows: [['10301', '학생가', '성어 풀이']] },
        detected: {
          columns: [],
          questions: [{ no: 1, col: 2, title: '질문', short: false }],
          students: [{ row: 0, studentId: '10301', name: '학생가', answers: { 1: '성어 풀이' } }],
          missingIdentity: false,
        },
        useQuestions: [1],
        title: '한문',
        common: false,
        firstSemester: '',
      } as never;
      student(s.works.subj, 0).draft = '기존 한문 초안임.';
    });
    show('start');
    $('[data-act="startUpload"]')!.click();
    await flush();

    // 두 번 누르지 않아도 upload로 가며, 새 작업이 생기고 앞 작업 응답·초안은 그대로 남음
    expect(state().screen).toBe('upload');
    expect(work().survey).toBeNull();
    expect(listJobs()).toHaveLength(2);

    await openJob(formJob.id);
    expect(work().survey?.fileName).toBe('hanmun.xlsx');
    expect(student(work(), 0).draft).toBe('기존 한문 초안임.');

    // 휴지통 이동 시 안내 한 줄 + 되돌리기 복구
    show('start');
    $(`[data-job-remove="${formJob.id}"]`)!.click();
    await flush();
    expect($('#trashToast')?.textContent).toContain('휴지통으로 옮겼습니다');
    expect($('#trashToast [data-job-restore]')?.textContent).toBe('되돌리기');
    $(`#trashToast [data-job-restore="${formJob.id}"]`)!.click();
    await flush();
    expect($('#trashToast')).toBeNull();
    expect($$(`.job-row[data-job-id="${formJob.id}"]`)).toHaveLength(1);
  });

  it('작은 고침 2: 주소 복사는 성공 시 「복사됨」, 실패·미지원 시 「복사 실패」를 보인다', async () => {
    const j = await createJob({ subject: '한문' });
    pickForm('한문');
    update((_w, s) => {
      s.forms![0]!.made = {
        formId: 'gf-copy',
        editUrl: 'https://docs.google.com/forms/d/gf-copy/edit',
        shareUrl: 'https://docs.google.com/forms/d/e/gf-copy/viewform',
        at: '2026-12-21T00:00:00.000Z',
      };
    });
    show('start');
    const copyBtn = $(`[data-job-id="${j.id}"] [data-act="copyForm"]`)!;
    const origClip = navigator.clipboard;

    try {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: vi.fn().mockResolvedValue(undefined) },
      });
      copyBtn.click();
      await flush();
      expect(copyBtn.textContent).toBe('복사됨');

      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
      });
      copyBtn.click();
      await flush();
      expect(copyBtn.textContent).toBe('복사 실패');

      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: undefined,
      });
      copyBtn.click();
      await flush();
      expect(copyBtn.textContent).toBe('복사 실패');
    } finally {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: origClip });
    }
  });

  it('작은 고침 3: 작업 함수 7종 실패 시 오류 한 줄을 보이고, 처리 중 중복 누름은 한 번만 실행한다', async () => {
    await setMySubject('한문');
    const j = await createJob({ subject: '한문' });
    update((_w, s) => {
      s.works.subj.survey = {
        fileName: 'h.xlsx',
        table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '질문'], rows: [['10301', '학생가', '답']] },
        detected: {
          columns: [],
          questions: [{ no: 1, col: 2, title: '질문', short: false }],
          students: [{ row: 0, studentId: '10301', name: '학생가', answers: { 1: '답' } }],
          missingIdentity: false,
        },
        useQuestions: [1],
        title: '한문',
        common: false,
        firstSemester: '',
      } as never;
    });
    show('start');

    // 실패 안내(7종 모두)
    vi.mocked(openJob).mockRejectedValueOnce(new Error('fail'));
    $(`[data-job-open="${j.id}"]`)!.click();
    await flush();
    expect($('[data-job-err]')?.textContent).toContain('작업을 열지 못했습니다');

    $('[data-door-view="seteuk"]')!.click();
    vi.mocked(createJob).mockRejectedValueOnce(new Error('fail'));
    $('[data-act="newForm"]')!.click();
    await flush();
    expect($('[data-job-err]')?.textContent).toContain('새 설문 작업을 만들지 못했습니다');

    vi.mocked(newVersion).mockRejectedValueOnce(new Error('fail'));
    $(`[data-job-new-ver="${j.id}"]`)!.click();
    await flush();
    expect($('[data-job-err]')?.textContent).toContain('새 차수 작업을 만들지 못했습니다');

    vi.mocked(startDemo).mockRejectedValueOnce(new Error('fail'));
    $('[data-act="startDemo"]')!.click();
    await flush();
    expect($('[data-job-err]')?.textContent).toContain('체험을 시작하지 못했습니다');

    vi.mocked(removeJob).mockRejectedValueOnce(new Error('fail'));
    $(`[data-job-remove="${j.id}"]`)!.click();
    await flush();
    expect($('[data-job-err]')?.textContent).toContain('휴지통으로 옮기지 못했습니다');

    vi.mocked(renameJob).mockRejectedValueOnce(new Error('fail'));
    $(`[data-job-edit="${j.id}"]`)!.click();
    const form = $(`[data-job-rename-form="${j.id}"]`)!;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();
    expect($('[data-job-err]')?.textContent).toContain('작업 이름을 바꾸지 못했습니다');
    $('[data-rename-cancel]')!.click();

    // 처리 중 중복 실행 방지(연타 시 1회만 호출)
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const realRemove = origJobs.current!.removeJob;
    const remMock = vi.mocked(removeJob);
    remMock.mockClear();
    remMock.mockImplementationOnce(async (id) => {
      await gate;
      return realRemove(id);
    });
    const rmBtn = $(`[data-job-remove="${j.id}"]`) as HTMLButtonElement;
    rmBtn.click();
    rmBtn.click();
    expect(remMock).toHaveBeenCalledTimes(1);
    expect(rmBtn.disabled).toBe(true);
    release();
    await flush();

    // 휴지통 되살리기 실패 안내
    $('[data-act="toggleTrash"]')!.click();
    vi.mocked(restoreJob).mockRejectedValueOnce(new Error('fail'));
    $(`[data-job-restore="${j.id}"]`)!.click();
    await flush();
    expect($('[data-job-err]')?.textContent).toContain('되살리지 못했습니다');
  });

  it('화면 고침 둘째(1·2·6·7·8): 카드 제거, subject 새 작업, exportBase, AI 연결 설정, newer 허용', async () => {
    setMock(false);
    // 1 & 7: jobs가 없고 state에 forms/survey만 있어도 옛 카드/줄 대신 empty-hero, 단추는 「AI 연결 설정」
    update((_w, s) => {
      s.forms = [{
        id: 'f-old',
        createdAt: '2026-12-21T00:00:00.000Z',
        template: { subject: '국어', title: '옛 설문', intro: '', items: [] },
        made: { formId: 'gf', editUrl: 'https://docs.google.com/forms/d/gf/edit', shareUrl: 'https://docs.google.com/forms/d/e/gf/viewform', at: '2026-12-21T00:00:00.000Z' },
      }];
    });
    show('start');
    expect($('.sc-form-item')).toBeNull();
    expect($('.door-gate-grid')).not.toBeNull();
    expect(document.body.textContent).toContain('AI 연결 설정');
    expect(document.body.textContent).not.toContain('API 키 등록');

    // 이 옛 상태도 저장되면 작업 한 줄이 되므로, 아래에서 세는 줄과 섞이지 않게 비움
    await clearAll();
    // 2: subject.ts의 startNew — 이미 made 설문이 있는 작업이면 새 작업(createJob)을 만들어 넣음
    const j1 = await createJob({ subject: '한문' });
    pickForm('한문');
    update((_w, s) => {
      s.forms![0]!.made = { formId: 'gf1', editUrl: 'https://docs.google.com/forms/d/gf1/edit', shareUrl: 'https://docs.google.com/forms/d/e/gf1/viewform', at: '2026-12-21T00:00:00.000Z' };
    });
    show('subject');
    $('[data-pick="영어"]')!.click();
    await flush();
    expect(listJobs()).toHaveLength(2);
    expect(currentJob()?.id).not.toBe(j1.id);
    expect(currentJob()?.subject).toBe('영어');
    expect(state().screen).toBe('units');

    // 6: exportBase() 동작 확인
    expect(exportBase()).toMatch(/^세특_영어_\d{8}_1차$/);

    // 8: saveBlock === 'newer'여도 안내 줄을 남긴 채 새 설문/체험/열기를 막지 않음
    await clearAll();
    const keepJob = await createJob({ subject: '국어' });
    pickForm('국어');
    await saveNow();
    const key = `meta:${keepJob.id}`;
    const mine = (await idbGet<{ saved: string }>(key))!;
    await idbSet(key, { ...mine, saved: new Date(Date.now() + 60_000).toISOString() });
    update((w) => void (w.mask = !w.mask));
    await saveNow();
    expect(saveBlock()).toBe('newer');
    show('start');
    expect(document.body.textContent).toContain('다른 창에서 더 새로 저장해 자동 저장을 멈췄습니다');
    $('[data-door-view="seteuk"]')!.click();
    $('[data-act="newForm"]')!.click();
    await flush();
    expect(listJobs()).toHaveLength(2);
    expect(currentJob()?.id).not.toBe(keepJob.id);
    // 과목을 이미 골랐으면 그 과목의 단원부터 고름
    expect(currentJob()).toMatchObject({ subject: mySubject(), screen: 'units' });
    expect(state().screen).toBe('units');
  });

  it('화면 고침 둘째(3·4·5): 뒤로 가기 작업 불일치 시 첫 화면, 체험 직전 작업 복귀, 과목·QR 저장 실패 안내', async () => {
    const jobA = await createJob({ subject: '국어' });
    pickForm('국어');
    const jobB = await createJob({ subject: '수학' });
    pickForm('수학');

    // 3: jobA → start → jobB 연 뒤 jobA 기록으로 popstate 시 jobB 화면을 그리지 않고 start로 감
    await openJob(jobA.id);
    show('questions');
    show('start');
    await openJob(jobB.id);
    show('questions');
    window.dispatchEvent(new PopStateEvent('popstate', { state: { screen: 'questions', jobId: jobA.id } }));
    expect(state().screen).toBe('start');
    expect(currentJob()?.id).toBe(jobB.id);

    // 같은 작업 안의 뒤로 가기는 정상 이동
    show('questions');
    show('formMake');
    window.dispatchEvent(new PopStateEvent('popstate', { state: { screen: 'questions', jobId: jobB.id } }));
    expect(state().screen).toBe('questions');

    // 4: 체험 진입 직전의 작업(jobB)으로 돌아감 (router 상단 & work 화면 모두 같은 도우미)
    show('subject');
    $('#sj-try-demo')!.click();
    await flush();
    expect(currentJob()?.kind).toBe('demo');
    show('work');
    $('[data-act="demo-exit"]')!.click();
    await flush();
    expect(currentJob()?.id).toBe(jobB.id);

    // 직전 작업이 삭제되었으면 작업 목록('start')으로 감
    show('subject');
    $('#sj-try-demo')!.click();
    await flush();
    await removeJob(jobB.id);
    $('#exitDemoBtn')!.click();
    await flush();
    expect(state().screen).toBe('start');

    // 5: subject 체험 실패, 과목 모달 실패, 첫 화면 과목 실패, QR PNG 저장 실패
    show('subject');
    vi.mocked(startDemo).mockRejectedValueOnce(new Error('fail'));
    $('#sj-try-demo')!.click();
    await flush();
    expect($('.sj-demo-panel [data-job-err]')?.textContent).toContain('체험을 시작하지 못했습니다');

    $('#mySubjectBtn')!.click();
    vi.mocked(setMySubject).mockRejectedValueOnce(new Error('fail'));
    $('#subjModal [data-choose-subj="음악"]')!.click();
    await flush();
    expect($('#subjModal')).not.toBeNull();
    expect($('#subjModal [data-job-err]')?.textContent).toContain('과목을 저장하지 못했습니다');
    $('#subjModalClose')!.click();

    setHostname('127.0.0.1');
    setLocalServer({ local: true, chosen: 'codex', list: [{ id: 'codex', label: 'GPT', state: 'ready', hint: 'ok' }] });
    await refreshAiStatus(true);
    await setMySubject('');
    await clearAll();
    show('start');
    vi.mocked(setMySubject).mockRejectedValueOnce(new Error('fail'));
    $('[data-first-subj="과학"]')!.click();
    await flush();
    expect($('[data-job-err]')?.textContent).toContain('과목을 저장하지 못했습니다');

    // QR 그림 저장 실패 안내(모달)
    const origCreateUrl = URL.createObjectURL;
    URL.createObjectURL = vi.fn(() => { throw new Error('disk full'); }) as typeof URL.createObjectURL;
    try {
      const jobQ = await createJob({ subject: '한문' });
      pickForm('한문');
      update((_w, s) => {
        s.forms![0]!.made = { formId: 'gf-q', editUrl: 'https://docs.google.com/forms/d/gf-q/edit', shareUrl: 'https://forms.gle/abc123', at: '2026-12-21T00:00:00.000Z' };
      });
      show('start');
      $(`[data-job-qr="${jobQ.id}"]`)!.click();
      $('#qrModalSave')!.click();
      await flush();
      expect($('#qrModal [data-job-err]')?.textContent).toContain('QR 그림을 저장하지 못했습니다');
      $('#qrModalClose')!.click();
    } finally {
      URL.createObjectURL = origCreateUrl;
    }
  });

  it('위쪽 막대 과목 표시: 작업이 열려 있으면 그 작업의 과목을, 작업 목록에서는 내 과목을 보임', async () => {
    await setMySubject('국어');
    const sciJob = await createJob({ subject: '과학' });
    pickForm('과학');
    show('units');
    expect($('#mySubjectBtn')?.textContent).toBe('과학');

    show('start');
    expect($('#mySubjectBtn')?.textContent).toBe('국어');

    const screen = await openJob(sciJob.id);
    show(screen);
    expect($('#mySubjectBtn')?.textContent).toBe('과학');
  });

  it('대문 2안: 종합의견 비활성, 세특 작성 선택 후 실제 단계 이름·체험 입구·필터·버튼 통일', async () => {
    const j1 = await createJob({ subject: '과학' });
    update((_w, s) => {
      s.works.subj.survey = {
        fileName: 'sci.xlsx',
        table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '질문'], rows: [['10101', '학생가', '실험함']] },
        detected: {
          columns: [],
          questions: [{ no: 1, col: 2, title: '질문', short: false }],
          students: [{ row: 0, studentId: '10101', name: '학생가', answers: { 1: '실험함' } }],
          missingIdentity: false,
        },
        useQuestions: [1],
        title: '과학',
        common: false,
        firstSemester: '',
      } as never;
    });
    const d1 = await startDemo('과학');
    show('start');

    // 대문 첫 모습: 종합의견 카드는 열리지 않음
    const homeBtn = $('.door-gate-card.homeroom button') as HTMLButtonElement;
    expect(homeBtn.disabled).toBe(true);
    homeBtn.click();
    expect($('.door-flow-board')).toBeNull();
    expect($('.job-row.is-demo .chip.demo')?.textContent).toBe('체험');

    // 세특 작성 열기 → 실제 단계 이름 및 체험 입구 표시
    $('[data-door-view="seteuk"]')!.click();
    const board = $('.door-flow-board')!;
    expect(board).not.toBeNull();
    for (const st of FORM_STEPS) expect(board.textContent).toContain(st.label);
    for (const st of WRITE_STEPS) expect(board.textContent).toContain(st.label);
    expect($('.door-bridge-card [data-act="startDemo"]')?.textContent).toContain('지어낸 응답으로 먼저 체험해 보기');

    // 상태 필터 동작
    $('[data-door-filter="demo"]')!.click();
    expect([...document.querySelectorAll('.job-row')].map((el) => el.getAttribute('data-job-id'))).toEqual([d1.id]);
    $('[data-door-filter="writing"]')!.click();
    expect([...document.querySelectorAll('.job-row')].map((el) => el.getAttribute('data-job-id'))).toEqual([j1.id]);
    $('[data-door-filter="all"]')!.click();
    expect(document.querySelectorAll('.job-row')).toHaveLength(2);

    // 같은 이름 단추는 같은 모양(className 일치)
    const byLabel = new Map<string, Set<string>>();
    for (const btn of document.querySelectorAll<HTMLButtonElement>('.door-page button')) {
      const label = (btn.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (!label) continue;
      const set = byLabel.get(label) ?? new Set<string>();
      set.add([...btn.classList].sort().join(' '));
      byLabel.set(label, set);
    }
    const mismatches = [...byLabel.entries()].filter(([, s]) => s.size > 1);
    expect(mismatches).toEqual([]);
  });

  it('158: 설문 작성 중/응답 대기 분리, QR 대상 작업명 표시, 4건 이상 나머지 안내, 두 열 같은 너비·모바일 스타일', async () => {
    const fJob = await createJob({ subject: '과학' });
    update((_w, s) => {
      s.forms = [{
        id: 'f_draft',
        createdAt: '2026-12-22T00:00:00.000Z',
        template: { subject: '과학', title: '초안 설문', intro: '', items: [] },
      }];
    });
    const wJob = await createJob({ subject: '과학' });
    update((_w, s) => {
      s.forms = [{
        id: 'f_wait',
        createdAt: '2026-12-22T00:00:00.000Z',
        template: { subject: '과학', title: '배포 설문', intro: '', items: [] },
        made: { formId: 'fid1', editUrl: 'https://docs.google.com/forms/d/e/1/edit', shareUrl: 'https://docs.google.com/forms/d/e/1/viewform', at: '2026-12-22T00:00:00.000Z' },
      }];
    });
    const j3 = await createJob({ subject: '과학' });
    update((w) => {
      w.survey = {
        fileName: 's3.xlsx',
        table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '질문'], rows: [['10101', '학생가', '실험']] },
        detected: {
          columns: [],
          questions: [{ no: 1, col: 2, title: '질문', short: false }],
          students: [{ row: 0, studentId: '10101', name: '학생가', answers: { 1: '실험' } }],
          missingIdentity: false,
        },
        useQuestions: [1],
        title: '과학',
        common: false,
        firstSemester: '',
      } as never;
    });
    const j4 = await createJob({ subject: '과학' });
    update((w) => {
      w.survey = {
        fileName: 's4.xlsx',
        table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '질문'], rows: [['10101', '학생가', '관찰']] },
        detected: {
          columns: [],
          questions: [{ no: 1, col: 2, title: '질문', short: false }],
          students: [{ row: 0, studentId: '10101', name: '학생가', answers: { 1: '관찰' } }],
          missingIdentity: false,
        },
        useQuestions: [1],
        title: '과학',
        common: false,
        firstSemester: '',
      } as never;
    });
    await renameJob(wJob.id, '2학년 대기 설문');

    show('start');
    // 상단 칩: 설문 작성 중과 응답 대기가 따로 세어짐
    const metaText = $('.door-hero-meta')?.textContent ?? '';
    expect(metaText).toContain('설문 작성 중 1');
    expect(metaText).toContain('응답 대기 1');
    expect(metaText).toContain('쓰는 중 2');
    expect([j3.id, j4.id]).toHaveLength(2);
    // 4건 이상 안내와 전체 보기 단추
    const more = $('.door-more-row')?.textContent ?? '';
    expect(more).toContain('외 1건');
    expect(more).toContain('전체 4건 보기');

    // 세특 작성 화면: 필터 분리 & 1단계 QR 대상 작업명 표시
    $('[data-door-view="seteuk"]')!.click();
    $('[data-door-filter="form"]')!.click();
    expect([...document.querySelectorAll('.job-row')].map((el) => el.getAttribute('data-job-id'))).toEqual([fJob.id]);
    $('[data-door-filter="waiting"]')!.click();
    expect([...document.querySelectorAll('.job-row')].map((el) => el.getAttribute('data-job-id'))).toEqual([wJob.id]);
    expect($('.door-stage-qr-name')?.textContent).toBe('2학년 대기 설문');

    // CSS 핵심 규칙 점검
    const css = fs.readFileSync('src/app/screens/start.css', 'utf8');
    expect(css).toContain('grid-template-columns: repeat(2, minmax(0, 1fr));');
    expect(css).toMatch(/\.door-flow-board\s*\{[^}]*minmax\(0,\s*1fr\)\s+minmax\([^)]+\)\s+minmax\(0,\s*1fr\)/);
    expect(css).toMatch(/\.door-bridge-note\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/);
    expect(css).toMatch(/\.door-bridge-card\s+\.btn\.demo\s*\{[^}]*white-space:\s*nowrap/);
    expect(css).toMatch(/\.door-page\s+\.quiet-links\s+\.sc-drive\s*\{[^}]*flex-wrap:\s*nowrap/);
    expect(css).toMatch(/\.door-stage-foot\s+\.btn\[data-job-qr\]\s*\{[^}]*width:\s*auto/);
  });

  it('171: 다른 설문 작업에서 고른 활동이 응답 올리기 수업 활동에 꺼진 채로 넘어오고, 빈 설문 작업이 쌓이지 않음', async () => {
    // 1) 수학 설문 작업 A: 활동 3개를 고른 상태로 설문 저장
    const formJob = await createJob({ subject: '수학' });
    update((_w, s) => {
      s.forms = [{
        id: 'form-math-171',
        createdAt: '2026-12-22T00:00:00.000Z',
        template: {
          subject: '수학',
          title: '수학 수업 돌아보기',
          intro: '솔직하게 적어 주세요',
          items: [
            { id: 'm1', competency: '문제 해결', activity: '체로 거르기', choice: { question: '에라토스테네스의 체 활동에서 무엇이 도움이 됐나요?', options: ['표시 순서', '배수 지우기'], multiple: false }, write: { question: '체로 거르기 활동에서 발견한 점을 적어 주세요.' } },
            { id: 'm2', competency: '추론', activity: '소인수분해 나무', choice: { question: '소인수분해 나무를 그릴 때 먼저 본 것은 무엇인가요?', options: ['작은 수', '짝수 여부'], multiple: false }, write: { question: '소인수분해 나무로 풀며 알게 된 점을 적어 주세요.' } },
            { id: 'm3', competency: '의사소통', activity: '소인수 카드', choice: { question: '소인수 카드 놀이에서 어떤 점을 확인했나요?', options: ['카드 짝', '거듭제곱'], multiple: false }, write: { question: '소인수 카드 활동 소감을 적어 주세요.' } },
          ],
        },
        made: { formId: 'gf-math', editUrl: 'https://docs.google.com/forms/d/gf-math/edit', shareUrl: 'https://docs.google.com/forms/d/e/gf-math/viewform', at: '2026-12-22T00:00:00.000Z' },
      }];
      s.formId = 'form-math-171';
    });
    await saveNow();

    // 2) 대문의 「받은 응답 파일로 바로 시작」처럼 새 작업 B를 열어 응답 CSV 업로드
    const uploadJob = await createJob({ subject: '수학' });
    expect(uploadJob.id).not.toBe(formJob.id);
    const csv = [
      '학번,이름,에라토스테네스의 체 활동에서 무엇이 도움이 됐나요?,체로 거르기 활동에서 발견한 점을 적어 주세요.,소인수분해 나무를 그릴 때 먼저 본 것은 무엇인가요?,소인수분해 나무로 풀며 알게 된 점을 적어 주세요.,소인수 카드 놀이에서 어떤 점을 확인했나요?,소인수 카드 활동 소감을 적어 주세요.',
      '10101,학생가,배수 지우기,소수만 남는 규칙을 찾았어요.,작은 수,나누는 순서가 달라도 결과가 같았어요.,카드 짝,지수로 묶으니 보기 편했어요.',
    ].join('\n');
    const file = new File([csv], 'math_resp.csv', { type: 'text/csv' });
    await takeFile(file, 'subj');

    expect(work().activities).toEqual(expect.arrayContaining(['체로 거르기', '소인수분해 나무', '소인수 카드']));
    expect(work().commonActivities ?? []).not.toContain('체로 거르기');
    expect(work().commonActivities ?? []).not.toContain('소인수분해 나무');
    expect(work().commonActivities ?? []).not.toContain('소인수 카드');
    expect(listJobs().some((j) => j.id === formJob.id)).toBe(true);

    // 3) 빈 설문 작업 쌓임 방지: 같은 과목으로 「새 설문 만들기」를 3번 눌러도 작성 중 1건만 유지
    await setMySubject('수학');
    show('start');
    $('[data-door-view="seteuk"]')!.click();
    $('[data-act="newForm"]')!.click();
    await flush();
    const firstFormId = currentJob()!.id;
    show('start');
    $('[data-door-view="seteuk"]')!.click();
    $('[data-act="newForm"]')!.click();
    await flush();
    expect(currentJob()!.id).toBe(firstFormId);
    show('start');
    $('[data-door-view="seteuk"]')!.click();
    $('[data-act="newForm"]')!.click();
    await flush();
    expect(currentJob()!.id).toBe(firstFormId);
    expect(listJobs().filter((j) => j.stage === 'form')).toHaveLength(1);

    // 이미 단원을 고른 작업은 지워지지 않고, 다시 「새 설문 만들기」를 누르면 새 작업이 열림
    update((_w, s) => {
      s.forms![0]!.units = { picked: [{ id: 'u1', acts: [{ id: 'a1', name: '체로 거르기' }] }] };
    });
    await saveNow();
    show('start');
    $('[data-door-view="seteuk"]')!.click();
    $('[data-act="newForm"]')!.click();
    await flush();
    expect(currentJob()!.id).not.toBe(firstFormId);
    expect(listJobs().filter((j) => j.stage === 'form')).toHaveLength(2);

    // 4) 대문 작은 고침: 390px 체험 카드 제목 띄어쓰기, 1440px 2단계 2열 기준 폭
    const startTs = fs.readFileSync('src/app/screens/start.ts', 'utf8');
    expect(startTs).toContain('<h3>2단계 미리 <br>체험해 보기</h3>');
    const startCss = fs.readFileSync('src/app/screens/start.css', 'utf8');
    expect(startCss).toMatch(/@media\s*\(max-width:\s*1520px\)\s*\{\s*\.door-step-track\.col3/);
  });

  it('203: 로컬 앱에서 쓸 수 있는 AI가 하나도 없으면 맨 위 고정 카드로 안내하고 작업 시작을 막되 지난 작업 열기는 허용한다', async () => {
    await setMySubject('과학');
    const oldJob = await createJob({ subject: '과학' });
    update((_w, s) => {
      s.works.subj.survey = {
        fileName: 'sci.xlsx',
        table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '질문'], rows: [['10101', '학생가', '관찰']] },
        detected: {
          columns: [],
          questions: [{ no: 1, col: 2, title: '질문', short: false }],
          students: [{ row: 0, studentId: '10101', name: '학생가', answers: { 1: '관찰' } }],
          missingIdentity: false,
        },
        useQuestions: [1],
        title: '과학',
        common: false,
        firstSemester: '',
      } as never;
    });
    await saveNow();

    // 1) 시험용 가짜(isMock=true)에서는 묻지 않음
    setHostname('127.0.0.1');
    setLocalServer({
      local: true,
      chosen: null,
      list: [
        { id: 'codex', label: 'GPT', state: 'login', hint: '로그인이 필요합니다.' },
        { id: 'claude', label: '클로드', state: 'install', hint: '설치가 필요합니다.' },
        { id: 'antigravity', label: '구글', state: 'install', hint: '설치가 필요합니다.' },
      ],
    });
    await refreshAiStatus(true);
    setMock(true);
    show('start');
    expect($('#aiRequiredCard')).toBeNull();

    // 2) 실제 로컬 앱(isMock=false)에서 ready 0개면 맨 위 고정 카드 + 시작 차단
    setMock(false);
    show('start');
    const card = $('#aiRequiredCard');
    expect(card).not.toBeNull();
    expect(card!.textContent).toContain('AI 프로그램이 하나 있어야 글을 쓸 수 있습니다');
    expect(card!.textContent).toContain('로그인 필요');
    expect(card!.textContent).toContain('설치 필요');
    expect(card!.textContent).toContain('로그인 창 열기');
    // 설치 안내는 설정 한 곳에만: 대문에서는 그리로 가는 단추만 둠
    expect(card!.textContent).toContain('설치 안내 보기');
    expect(card!.textContent).not.toContain('공식 설치 안내');
    expect(card!.textContent).toContain('다시 확인');
    expect(card!.querySelector('button[aria-label="닫기"]')).toBeNull();
    // 대문 카드보다 위에 놓임
    const pageKids = [...document.querySelectorAll('.door-page > *')];
    expect(pageKids.indexOf(card!)).toBeLessThan(pageKids.findIndex((el) => el.classList.contains('door-gate-grid')));

    // 새 작업·응답 올리기·체험 시작은 막고 카드로 안내
    const countBefore = listJobs().length;
    $('[data-act="startDemo"]')!.click();
    await flush();
    expect(listJobs()).toHaveLength(countBefore);
    expect($('[data-ai-gate-warn]')?.textContent).toContain('먼저 위에서 AI 프로그램을 하나 연결해 주세요.');

    $('[data-door-view="seteuk"]')!.click();
    $('[data-act="newForm"]')!.click();
    await flush();
    expect(listJobs()).toHaveLength(countBefore);
    $('[data-act="startUpload"]')!.click();
    await flush();
    expect(listJobs()).toHaveLength(countBefore);

    // 지난 작업 열기는 막지 않음
    $(`[data-job-open="${oldJob.id}"]`)!.click();
    await flush();
    expect(currentJob()?.id).toBe(oldJob.id);

    // 3) 로그인 뒤 「다시 확인」으로 ready가 생기면 카드가 바로 풀림
    show('start');
    setLocalServer({
      local: true,
      chosen: 'codex',
      list: [
        { id: 'codex', label: 'GPT', state: 'ready', hint: '바로 쓸 수 있습니다.' },
        { id: 'claude', label: '클로드', state: 'install', hint: '설치가 필요합니다.' },
        { id: 'antigravity', label: '구글', state: 'install', hint: '설치가 필요합니다.' },
      ],
    });
    $('[data-ai-refresh]')!.click();
    await flush();
    expect($('#aiRequiredCard')).toBeNull();
  });
});
