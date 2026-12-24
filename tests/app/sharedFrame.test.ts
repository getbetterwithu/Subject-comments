// 두 앱 공통 틀: 단계 메뉴(완료·하는 중·아직 안 함), 「표현 정하기」 이름, 큰 이전·다음 단추,
// 단계 목록 한곳(STEP_GROUPS), 고른 카드 강조, 창 안 스크롤 없애기. 합성 자료만 씀.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import '../../src/app/screens/upload';
import '../../src/app/screens/cup';
import '../../src/app/screens/pairs';
import '../../src/app/screens/toneCheck';
import '../../src/app/screens/work';
import '../../src/app/screens/export';
import '../../src/app/screens/subject';
import { mountShell, show, stepLabel, stepsFor } from '../../src/app/router';
import { clearAll, emptyState, replaceState, state, update } from '../../src/app/store';
import { setMock } from '../../src/app/ai';
import { setMockDelay } from '../../src/app/mockAi';
import { BAR_WORD, STEP_GROUPS, WRITE_STEPS, allSteps, barStates, lockNotes } from '../../src/app/steps.logic';
import { MODE_COPY } from '../../src/app/copy';

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[];

function survey(): NonNullable<ReturnType<typeof state>['works']['subj']['survey']> {
  const students = [0, 1].map((i) => ({ row: i, studentId: `9990${i + 1}`, name: `학생${'가나'[i]}`, answers: { 1: '실험으로 산화 반응을 관찰하고 원리를 정리함' } }));
  return {
    fileName: 'sample.xlsx',
    table: { sheetName: 's', sheetNames: ['s'], headers: ['학번', '이름', '활동'], rows: students.map((s) => [s.studentId, s.name, s.answers[1]]) },
    detected: { columns: [], questions: [{ no: 1, col: 2, title: '활동', short: false }], students, missingIdentity: false },
    useQuestions: [1],
    title: '통합과학',
    common: true,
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
  update((w) => void (w.survey = survey()));
  update((w) => void (w.cup = { candidates: [{ name: '가', core: '지식정보처리', example: '' }], play: null, order: [0] }));
});
afterEach(() => setMock(false));

describe('단계 메뉴: 완료 · 하는 중 · 아직 안 함', () => {
  it('역량 순서 화면에서 앞은 완료, 지금은 하는 중, 뒤는 아직 안 함', () => {
    show('cup');
    const byId = (id: string) => $(`#steps [data-go="${id}"]`)!;
    expect(byId('upload').classList.contains('done')).toBe(true);
    expect(byId('upload').dataset.state).toBe('done');
    expect(byId('upload').querySelector('.step-state')?.textContent).toBe('완료');
    expect(byId('cup').classList.contains('cur')).toBe(true);
    expect(byId('cup').getAttribute('aria-current')).toBe('step');
    // 작업군48: 지금 단계를 이미 마쳤으면 「완료」 하나만, 아니면 「하는 중」(지금 단계인 것은 cur 색과 aria-current로 알림)
    expect(['하는 중', '완료']).toContain(byId('cup').querySelector('.step-state')?.textContent);
    for (const id of ['pairs', 'toneCheck', 'work', 'export']) {
      expect(byId(id).classList.contains('todo')).toBe(true);
      expect(byId(id).querySelector('.step-state')?.textContent).toBe('아직 안 함');
    }
  });

  it('칸마다 「N단계」 · 이름 · 상태를 종합의견과 같은 class로 그림', () => {
    show('pairs');
    const btns = $$('#steps .step-btn');
    expect(btns.map((b) => b.dataset.go)).toEqual(WRITE_STEPS.map((s) => s.id));
    btns.forEach((b, i) => {
      expect(b.querySelector('.step-num')?.textContent).toBe(`${i + 1}단계`);
      expect(b.querySelector('.step-label')?.textContent).toBe(stepsFor('write')[i]!.label);
      expect(b.querySelector('.step-state')).not.toBeNull();
    });
    expect($$('#steps .step-btn.cur')).toHaveLength(1);
  });

  it('상태 낱말과 계산은 한곳에서', () => {
    expect(BAR_WORD).toEqual({ done: '완료', cur: '하는 중', todo: '아직 안 함', skip: '건너뜀' });
    expect(barStates(['done', 'done', 'todo', 'todo'], 1)).toEqual(['done', 'cur', 'todo', 'todo']);
    expect(barStates(['done', 'skip', 'todo'], -1)).toEqual(['done', 'skip', 'todo']);
  });

  it('이전·다음 단추는 크게(step-nav-btn)', () => {
    show('pairs');
    expect($('.task-nav [data-nav="prev"]')!.classList.contains('step-nav-btn')).toBe(true);
    expect($('.task-nav [data-nav="next"]')!.classList.contains('step-nav-btn')).toBe(true);
  });

  it('CSS: 완료 초록 ✓, 하는 중 남색, 아직 안 함 점선', () => {
    const css = readFileSync(resolve('src/app/styles.studio.css'), 'utf8');
    expect(css).toMatch(/\.step\.step-btn\.done,[\s\S]*?border: 2px solid var\(--primary\)/);
    expect(css).toMatch(/\.step-btn\.done \.step-state::before[\s\S]*?content: '✓'/);
    expect(css).toMatch(/--step-navy: #1E3A5F/);
    expect(css).toMatch(/\.step\.step-btn\.todo \{[\s\S]*?border: 2px dashed/);
    expect(css).toMatch(/\.btn\.step-nav-btn \{ height: 50px/);
  });
});

describe('「말투 확인」을 「표현 정하기」로', () => {
  it('단계 이름 · 다음 단추 · 잠금 안내', () => {
    expect(stepLabel('toneCheck')).toBe('표현 정하기');
    expect(allSteps().some((s) => s.label.includes('말투'))).toBe(false);
    expect(lockNotes({ ...emptyState().works.subj, survey: survey(), cup: { candidates: [{ name: '가', core: '', example: '' }], play: null, order: [0] } } as never, true)).toEqual([
      '표현 정하기는 문장 고르기를 모두 마치면 열립니다',
    ]);
    show('work');
    expect($('#steps [data-go="toneCheck"] .step-label')?.textContent).toBe('표현 정하기');
    expect($('#app')!.textContent).not.toContain('말투');
  });

  it('표현 정하기 화면과 문구 표에 「말투」가 남지 않음', () => {
    for (const c of Object.values(MODE_COPY)) {
      for (const v of Object.values(c)) if (typeof v === 'string') expect(v).not.toContain('말투');
    }
    const src = readFileSync(resolve('src/app/screens/toneCheck.ts'), 'utf8')
      .split('\n')
      .filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l))
      .join('\n');
    expect(src).not.toContain('말투');
  });
});

describe('단계 목록은 한곳(STEP_GROUPS)에서', () => {
  it('위 묶음 단추 이름과 차례가 배열을 따름', () => {
    show('cup');
    expect($$('#tabs [data-group]').map((b) => [b.dataset.group, b.querySelector('.phase-label')?.textContent])).toEqual(
      STEP_GROUPS.map((g, i) => [g.id, `${i + 1}단계 ${g.label}`]),
    );
    expect(allSteps().map((s) => s.id)).toEqual(STEP_GROUPS.flatMap((g) => g.steps.map((s) => s.id)));
  });
});

describe('고른 카드 강조 · 창 안 스크롤 없애기', () => {
  it('고른 카드는 진한 테두리와 체크, 고르지 않은 쪽은 흐림', () => {
    const css = readFileSync(resolve('src/app/styles.studio.css'), 'utf8');
    expect(css).toMatch(/\.pr-opt, \.dup-opt, \.ver, \.un-act, \.un-unit, \.sj-subj, \.pick-card\)\.on \{[\s\S]*?box-shadow: 0 0 0 2px var\(--primary\)/);
    expect(css).toMatch(/\.pr-opt\.off \{ opacity: 0\.5/);
    expect(css).toMatch(/\.pr-opt\.on \.pick-mark \{ display: grid; \}/);
    const pairs = readFileSync(resolve('src/app/screens/pairs.ts'), 'utf8');
    expect(pairs).toContain(`picked === side ? ' on' : picked ? ' off' : ''`);
    expect(pairs).toContain('<span class="pick-mark" aria-hidden="true">✓</span>');
  });

  it('화면 속 여러 줄 칸은 스크롤 없이 늘어나고, 화면 CSS에 따로 도는 스크롤 상자가 없음', () => {
    const studio = readFileSync(resolve('src/app/styles.studio.css'), 'utf8');
    expect(studio).toContain('.app #screen textarea { overflow-y: hidden; resize: none; }');
    expect(studio).toContain('.app .fm-script { overflow: hidden;');
    for (const f of ['pairs', 'questions', 'rank', 'start', 'subject', 'toneCheck', 'units']) {
      const css = readFileSync(resolve(`src/app/screens/${f}.css`), 'utf8');
      expect(css, f).not.toMatch(/overflow(-y)?:\s*(auto|scroll)/);
    }
  });
});

describe('줄바뀜: 단추 글자는 한 줄, 한국어는 낱말 중간에서 끊지 않음', () => {
  const read = (f: string) => readFileSync(resolve(f), 'utf8');
  it('공통 규칙이 단추·칩·꼬리표에 nowrap, 단추 묶음에 flex-wrap, 글에 keep-all', () => {
    const css = read('src/app/styles.studio.css');
    const block = css.slice(css.indexOf('줄바뀜 규칙(두 앱 공통'));
    expect(block).toMatch(/\.app :is\(\.btn, \.chip, \.tag,[^{]*\{[^}]*white-space: nowrap !important/);
    expect(block).toMatch(/\.step-num, \.step-state/);
    expect(block).toMatch(/\.app :is\(\.btns, \.acts, \.sc-actions,[^{]*\{\s*flex-wrap: wrap;/);
    expect(block).toMatch(/\.app, \.qr-modal-backdrop \{\s*word-break: keep-all;\s*overflow-wrap: break-word;/);
    expect(block).toMatch(/a\[href\], \.file-name[^{]*\{\s*overflow-wrap: anywhere;/);
  });
  it('두 앱의 화면 CSS에 단추·칩을 여러 줄로 푸는 규칙이나 글자 단위로 끊는 규칙이 남지 않음', () => {
    const files = ['src/app/styles.css', 'src/app/styles.claude.css', 'src/app/styles.codex.css', 'src/app/styles.studio.css', 'src/homeroom/screens/hr.css',
      ...['formMake', 'pairs', 'questions', 'rank', 'start', 'subject', 'toneCheck', 'units'].map((f) => `src/app/screens/${f}.css`)];
    for (const f of files) {
      const css = read(f);
      // 줄바뀜 규칙의 주소용 한 줄만 anywhere를 씀
      expect(css.replace(/\.app :is\(a\[href\][^{]*\{[^}]*\}/, ''), f).not.toMatch(/overflow-wrap:\s*anywhere|word-break:\s*break-all/);
      expect(css, f).not.toMatch(/\.(btn|chip)[^{]*\{[^}]*white-space:\s*normal/);
    }
  });
});
