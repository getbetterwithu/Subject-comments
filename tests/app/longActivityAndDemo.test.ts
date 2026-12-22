/** 긴 활동 이름이 잘리지 않는 틀, 체험의 모든 단계에 있는 「체험 처음부터」, 체험 자리의 AI 안내. 지어낸 자료만 씀. */
import 'fake-indexeddb/auto';
import fs from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import '../../src/app/screens/start';
import '../../src/app/screens/subject';
import '../../src/app/screens/upload';
import '../../src/app/screens/cup';
import '../../src/app/screens/pairs';
import '../../src/app/screens/toneCheck';
import '../../src/app/screens/work';
import '../../src/app/screens/export';
import { mountShell, show, stepsFor } from '../../src/app/router';
import { clearAll, emptyState, replaceState, state, student, update, work } from '../../src/app/store';
import { createJob, currentJob, restoreJob, startDemo } from '../../src/app/jobs';
import { setMock } from '../../src/app/ai';
import { setMockDelay } from '../../src/app/mockAi';

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[];
const settle = async () => {
  await new Promise((r) => setTimeout(r, 0));
  await restoreJob('없는 작업').catch(() => undefined);
  await new Promise((r) => setTimeout(r, 0));
};
const RESTART = '#todo [data-act="demo-restart"]';
const LONG = '우리 동네 하천의 물을 떠서 산성도를 재고 지도에 나타내기';

beforeEach(async () => {
  await clearAll();
  replaceState(emptyState());
  setMock(true);
  setMockDelay(0);
  document.body.innerHTML = '<div id="app"></div>';
  mountShell(document.getElementById('app')!);
});

describe('긴 활동 이름', () => {
  it('응답 올리기와 작업 표의 칩이 이름을 줄바꿈되는 칸에 온전히 담음', async () => {
    await startDemo('과학');
    update((w) => void (w.activities = [LONG, '발표']));
    show('upload');
    const chip = $(`[data-act-del="${LONG}"]`)!.closest('.act-chip')!;
    expect(chip.querySelector('.act-name')?.textContent).toBe(LONG);
    expect(chip.querySelectorAll('.act-tools button')).toHaveLength(2);
    update((w) => void (w.selected = w.survey!.detected.students[0]!.row));
    show('work');
    expect($$('.act-strip .act-name').map((x) => x.textContent)).toContain(LONG);
  });

  it('칩의 높이를 고정하지 않음', () => {
    const rule = (file: string, selector: string) => {
      const css = fs.readFileSync(file, 'utf8');
      const at = css.indexOf(`\n${selector}`);
      expect(at).toBeGreaterThan(-1);
      return css.slice(at, css.indexOf('}', at));
    };
    for (const r of [rule('src/app/styles.css', '.act-chip {'), rule('src/app/styles.claude.css', '.up2 .act-chip{')]) {
      expect(r).not.toMatch(/[\s;{]height:/);
      expect(r).toMatch(/min-height:/);
      expect(r).toMatch(/max-width:\s*100%/);
    }
    expect(rule('src/app/styles.css', '.act-name {')).toContain('overflow-wrap: break-word');
  });
});

describe('체험 처음부터', () => {
  it('체험의 모든 단계에 하나씩 있고, 첫 화면과 내 작업에는 없음', async () => {
    await startDemo('과학');
    const seen: string[] = [];
    for (const { id } of stepsFor('write')) {
      show(id);
      if (state().screen !== id) continue;
      seen.push(id);
      expect($$('[data-act="demo-restart"]'), id).toHaveLength(1);
      expect($(RESTART), id).not.toBeNull();
    }
    expect(seen).toEqual(expect.arrayContaining(['upload', 'cup', 'work']));
    show('start');
    expect($(RESTART)).toBeNull();
    await createJob({ subject: '과학' });
    show('upload');
    expect($(RESTART)).toBeNull();
  });

  it('한 번 눌러서는 지우지 않고, 두 번 누르면 처음 상태로 돌아감', async () => {
    const demo = await startDemo('과학');
    const row = work().survey!.detected.students[0]!.row;
    update((w) => void (student(w, row).draft = '지어낸 초안임.'));
    show('upload');
    $(RESTART)!.click();
    await settle();
    expect(work().students[String(row)]?.draft).toBe('지어낸 초안임.');
    expect($(RESTART)!.textContent).toContain('한 번 더');
    $(RESTART)!.click();
    await settle();
    expect(work().students[String(row)]?.draft ?? '').toBe('');
    expect(currentJob()?.id).toBe(demo.id);
    expect(state().screen).toBe('cup');
  });
});

it('체험해 보기 자리에서 AI를 골라야 한다고 미리 알림', async () => {
  show('start');
  expect($('.door-bridge-note')?.textContent).toContain('AI를 골라야');
  await createJob({ subject: '과학' });
  show('subject');
  expect($('.sj-demo-panel')?.textContent).toContain('AI를 골라야');
  await startDemo('과학');
  show('start');
  expect($('.door-bridge-note')?.textContent).toContain('AI를 골라야');
});
