// 진행 표시 1안: AI를 기다리는 동안 도는 표시 · 무엇을 하는지 한 줄 · 지난 시간, 40초가 넘으면 늦음 안내,
// 움직임 줄이기면 돌지 않음. 탭 아이콘은 data: 주소로 빌드에 들어감. 합성 자료만 씀.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import '../../src/app/screens/work';
import { mountShell, show } from '../../src/app/router';
import { clearAll, emptyState, replaceState, update, work, student } from '../../src/app/store';
import { setMock } from '../../src/app/ai';
import { setMockDelay } from '../../src/app/mockAi';
import { aiLoad, aiClockStop, setBusy, isBusy, clockText, AI_LATE_SEC, AI_LATE_TEXT } from '../../src/app/ui';
import { isLoading, loadInfo } from '../../src/app/workLogic';
import { inlineIcons } from '../../vite.config';
import type { Work } from '../../src/types';

// 일괄 작성이 다시 켜진 경우의 기존 동작도 검증한다.
vi.mock('../../src/app/features', () => ({ SHOW_BATCH_DRAFT: true }));

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const CSS = fs.readFileSync('src/app/styles.claude.css', 'utf8');
const LONG = '철이 녹스는 산화 반응을 실험으로 관찰하고 원리를 정리함';
const tick = () => new Promise((r) => setTimeout(r, 0));

function survey(n: number): NonNullable<Work['survey']> {
  const students = Array.from({ length: n }, (_, i) => ({ row: i, studentId: `9020${i + 1}`, name: `학생${i + 1}`, answers: { 1: LONG } }));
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

describe('aiLoad: 도는 표시 · 문구 · 지난 시간', () => {
  // 앞 시험이 진짜 시계로 띄운 1초 고침을 멈춰야 가짜 시계가 그 일을 맡음
  beforeEach(() => aiClockStop());
  afterEach(() => {
    aiClockStop();
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('도는 표시, 하는 일 한 줄, 0:00부터 흐르는 시간이 함께 보임', () => {
    document.body.innerHTML = aiLoad('AI가 말투를 분석하고 있어요').s;
    const el = $('.ai-load')!;
    expect(el.getAttribute('role')).toBe('status');
    expect(el.querySelector('.ai-spin')).not.toBeNull();
    expect(el.querySelector('.ai-msg')!.textContent).toBe('AI가 말투를 분석하고 있어요');
    expect(el.querySelector('time.ai-time')!.textContent).toBe('0:00');
    // 1초마다 바뀌는 시간은 화면 읽기 프로그램이 매번 읽지 않게 숨김
    expect(el.querySelector('.ai-time')!.getAttribute('aria-hidden')).toBe('true');
    expect(el.dataset.aiSince).toMatch(/^\d+$/);
    expect(el.querySelector('.ai-late')).toBeNull();
  });

  it('시간이 1초마다 흐르고, 40초가 넘으면 「평소보다 오래 걸리고 있습니다」를 덧붙임', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-18T10:00:00Z'));
    document.body.innerHTML = aiLoad('AI가 응답에서 역량을 찾고 있어요', { key: 't1' }).s;
    vi.advanceTimersByTime(7000);
    expect($('.ai-time')!.textContent).toBe('0:07');
    expect($('.ai-late')).toBeNull();
    vi.advanceTimersByTime((AI_LATE_SEC - 7) * 1000);
    expect($('.ai-time')!.textContent).toBe('0:40');
    expect($('.ai-late')!.textContent).toBe(AI_LATE_TEXT);
    expect(AI_LATE_TEXT).toBe('평소보다 오래 걸리고 있습니다');
    vi.advanceTimersByTime(5000);
    expect(document.querySelectorAll('.ai-late').length).toBe(1);
  });

  it('같은 key면 화면을 다시 그려도 시간이 이어지고, setBusy로 끝내면 다음 일은 0:00부터', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-18T10:00:00Z'));
    setBusy('t2', true);
    vi.advanceTimersByTime(12_000);
    document.body.innerHTML = aiLoad('AI가 문장을 쓰고 있어요', { key: 't2' }).s;
    expect($('.ai-time')!.textContent).toBe('0:12');
    document.body.innerHTML = aiLoad('AI가 문장을 쓰고 있어요', { key: 't2' }).s;
    expect($('.ai-time')!.textContent).toBe('0:12');
    setBusy('t2', false);
    expect(isBusy('t2')).toBe(false);
    setBusy('t2', true);
    document.body.innerHTML = aiLoad('AI가 문장을 쓰고 있어요', { key: 't2' }).s;
    expect($('.ai-time')!.textContent).toBe('0:00');
    setBusy('t2', false);
  });

  it('다시 그릴 때 이미 40초가 지났으면 늦음 안내가 바로 보임', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-18T10:00:00Z'));
    const since = Date.now() - 65_000;
    document.body.innerHTML = aiLoad('AI가 초안을 쓰고 있어요', { since }).s;
    expect($('.ai-time')!.textContent).toBe('1:05');
    expect($('.ai-late')).not.toBeNull();
  });

  it('하는 일이 중간에 바뀌면(쓰기 → 검수) 다시 그리지 않아도 1초 안에 문구가 따라 바뀜', () => {
    vi.useFakeTimers();
    let what = 'AI가 초안을 쓰고 있어요';
    document.body.innerHTML = aiLoad(what, { msgKey: 'subj:3', msgOf: () => what }).s;
    expect($('.ai-msg')!.textContent).toBe('AI가 초안을 쓰고 있어요');
    what = 'AI가 초안을 검수하고 있어요';
    vi.advanceTimersByTime(1000);
    expect($('.ai-msg')!.textContent).toBe('AI가 초안을 검수하고 있어요');
  });

  it('clockText: 분:초', () => {
    expect(clockText(0)).toBe('0:00');
    expect(clockText(9.9)).toBe('0:09');
    expect(clockText(75)).toBe('1:15');
    expect(clockText(-3)).toBe('0:00');
  });
});

describe('움직임 줄이기 · 화면 배치', () => {
  it('움직임 줄이기면 도는 표시를 숨기고 멈춘 점 세 개를 보임', () => {
    const rm = CSS.slice(CSS.indexOf('AI 진행 표시 1안'));
    const block = rm.slice(rm.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(block).toMatch(/\.ai-spin\s*\{\s*display:\s*none/);
    expect(block).toMatch(/\.ai-load \.ai-dots[^{]*\{\s*display:\s*inline-flex/);
    expect(block).toMatch(/\.ai-dots i\s*\{\s*animation:\s*none/);
    expect(block).toMatch(/\.ai-bar\.indet i\s*\{\s*animation:\s*none/);
    // 평소에는 도는 표시만(점은 숨김)
    expect(rm).toMatch(/\.ai-load \.ai-dots, \.batch-bar \.ai-dots\s*\{\s*display:\s*none/);
    expect(rm).toMatch(/\.ai-spin\s*\{[^}]*animation:\s*aispin/);
  });

  it('AI를 부르는 화면은 모두 시작 시각을 이어 받는 key를 넘김(다시 그려도 0:00으로 돌아가지 않음)', () => {
    const src = (f: string) => fs.readFileSync(`src/app/screens/${f}`, 'utf8');
    expect(src('cup.ts')).toMatch(/aiLoad\(`응답에서 \$\{c\.competency\}을 찾고 있어요`, \{ key: `cup:\$\{t\}` \}\)/);
    expect(src('tone.ts')).toMatch(/aiLoad\('AI가 표현을 분석하고 있어요', \{ inline: true, key: BUSY \}\)/);
    expect(src('upload.ts')).toMatch(/aiLoad\('설문을 읽고 있어요', \{ key: `upload:\$\{t\}` \}\)/);
    const expr = src('expr.ts');
    expect(expr).toContain('aiLoad(loadMsg, { key: BUSY_STUDENTS })');
    expect(expr).toContain('aiLoad(loadMsg, { key: BUSY_PAIR })');
    expect(expr).toContain('aiLoad(loadMsg, { inline: true, key: BUSY_GUIDE })');
    // 손으로 만든 옛 표시(점 세 개만)는 남지 않음
    for (const f of ['upload.ts', 'work.ts']) expect(src(f)).not.toContain('<span class="ai-dots"><i></i><i></i><i></i></span>');
  });
});

describe('작업 화면: 초안 쓰기·다시 만들기·검수·전체 초안', () => {
  beforeEach(async () => {
    await clearAll();
    replaceState(emptyState());
    setMock(true);
    // 컴퓨터가 바쁘면 눌러 보기도 전에 끝나 버리므로 넉넉히
    setMockDelay(200);
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.getElementById('app')!);
    update((w) => {
      w.survey = survey(6);
      const st = student(w, 0);
      st.draft = '산화 반응을 관찰함.';
      st.status = '초안';
      st.review = [];
      st.reviewedDraft = st.draft;
      w.selected = 1;
    });
    show('work');
  });
  afterEach(async () => {
    const w = work();
    for (let n = 0; n < 200 && [0, 1, 2, 3, 4, 5].some((r) => isLoading(w, r)); n++) await new Promise((r) => setTimeout(r, 20));
    setMockDelay(0);
  });

  it('초안이 없는 학생: 초안 칸에 도는 표시와 「AI가 초안을 쓰고 있어요」, 지난 시간', async () => {
    ($('#detail [data-act="draft"]') as HTMLButtonElement).click();
    await tick();
    expect(isLoading(work(), 1)).toBe(true);
    expect(loadInfo(work(), 1)!.what).toBe('draft');
    const el = $('#detail .ai-load')!;
    expect(el).not.toBeNull();
    expect(el.querySelector('.ai-spin')).not.toBeNull();
    expect(el.querySelector('.ai-msg')!.textContent).toBe('AI가 초안을 쓰고 있어요');
    expect(el.querySelector('.ai-time')!.textContent).toMatch(/^0:0\d$/);
    expect(Number(el.dataset.aiSince)).toBe(loadInfo(work(), 1)!.since);
  });

  it('초안이 있는 학생의 다시 만들기: 검수 칸 맨 위에 「AI가 초안을 다시 쓰고 있어요」', async () => {
    update((w) => void (w.selected = 0));
    show('work');
    ($('#detail [data-act="draft"]') as HTMLButtonElement).click();
    await tick();
    expect(loadInfo(work(), 0)!.what).toBe('redo');
    const el = $('#checks > .ai-load.inline')!;
    expect(el).not.toBeNull();
    expect(el.querySelector('.ai-msg')!.textContent).toBe('AI가 초안을 다시 쓰고 있어요');
    expect(el.querySelector('.ai-spin')).not.toBeNull();
  });

  it('다시 검수: 「AI가 초안을 검수하고 있어요」', async () => {
    update((w) => {
      w.selected = 0;
      student(w, 0).draft = '산화 반응을 실험으로 관찰함.';
    });
    show('work');
    const btn = $('#detail [data-act="review"]') as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    btn.click();
    await tick();
    expect(loadInfo(work(), 0)!.what).toBe('review');
    expect($('#checks > .ai-load .ai-msg')!.textContent).toBe('AI가 초안을 검수하고 있어요');
  });

  it('전체 초안: 위쪽 띠에 도는 표시 · 몇 명 중 몇 명 · 지난 시간', async () => {
    ($('[data-act="batch"]') as HTMLButtonElement).click();
    await tick();
    const bar = $('#batchLoad')!;
    expect(bar.classList.contains('hide')).toBe(false);
    expect(bar.dataset.aiSince).toMatch(/^\d+$/);
    expect(bar.querySelector('.ai-spin')).not.toBeNull();
    expect(bar.querySelector('.ai-msg')!.textContent).toBe('AI가 초안을 쓰고 있어요');
    expect(bar.querySelector('.ai-cnt')!.textContent).toMatch(/^학생 \d+\/\d+명 완료$/);
    expect(bar.querySelector('.ai-time')).not.toBeNull();
    for (let n = 0; n < 200 && !bar.classList.contains('hide'); n++) await new Promise((r) => setTimeout(r, 20));
    expect(bar.classList.contains('hide')).toBe(true);
    // 끝나면 시간도 멈춤(시간 표시 대상에서 빠짐)
    expect(bar.dataset.aiSince).toBeUndefined();
  });
});

describe('탭 아이콘 1안', () => {
  const INDEX = fs.readFileSync('index.html', 'utf8');

  it('index.html이 16·32 아이콘과 180 apple-touch-icon을 연결', () => {
    expect(INDEX).toContain('<link rel="icon" type="image/png" sizes="16x16" href="./src/app/icons/favicon-16.png">');
    expect(INDEX).toContain('<link rel="icon" type="image/png" sizes="32x32" href="./src/app/icons/favicon-32.png">');
    expect(INDEX).toContain('<link rel="apple-touch-icon" sizes="180x180" href="./src/app/icons/favicon-180.png">');
    for (const n of [16, 32, 48, 180]) {
      const b = fs.readFileSync(`src/app/icons/favicon-${n}.png`);
      expect(b.subarray(1, 4).toString()).toBe('PNG');
      expect(b.readUInt32BE(16)).toBe(n);
      expect(b.readUInt32BE(20)).toBe(n);
    }
  });

  it('빌드 때 data: 주소로 바뀜(보안 정책이 그림을 data:로만 허용하므로 따로 둔 파일은 막힘)', () => {
    const out = inlineIcons(INDEX, process.cwd());
    expect(out).not.toContain('src/app/icons/');
    const links = [...out.matchAll(/<link rel="(icon|apple-touch-icon)"[^>]*sizes="(\d+)x\d+"[^>]*href="data:image\/png;base64,([^"]+)"/g)];
    expect(links.map((m) => `${m[1]}:${m[2]}`)).toEqual(['icon:16', 'icon:32', 'apple-touch-icon:180']);
    for (const m of links) expect(Buffer.from(m[3]!, 'base64').equals(fs.readFileSync(`src/app/icons/favicon-${m[2]}.png`))).toBe(true);
    expect(fs.readFileSync('vite.config.ts', 'utf8')).toContain("'img-src data:'");
  });
});
