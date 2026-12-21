import { describe, it, expect, beforeEach } from 'vitest';
import '../../src/app/screens/start';
import '../../src/app/screens/upload';
import '../../src/app/screens/cup';
import '../../src/app/screens/tone';
import '../../src/app/screens/expr';
import '../../src/app/screens/work';
import '../../src/app/screens/export';
import '../../src/app/screens/settings';
import { mountShell, show, setTab, canOpen, stepsFor } from '../../src/app/router';
import { state, update, saveNow, loadSaved, replaceState, emptyState, exportJson, importJson, clearAll, FormatError, student } from '../../src/app/store';
import { html, raw, nisBytes } from '../../src/app/ui';

const fakeSurvey = () => ({
  fileName: 'a.xlsx',
  table: { sheetName: 's', sheetNames: ['s'], headers: [], rows: [] },
  detected: { columns: [], questions: [], students: [], missingIdentity: false },
  useQuestions: [],
  title: '통합과학2',
  common: true,
  firstSemester: '',
});

describe('화면 틀', () => {
  beforeEach(async () => {
    await clearAll();
    replaceState(emptyState());
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.getElementById('app')!);
  });

  it('설문을 올리기 전에는 다음 단계가 잠긴다', () => {
    expect(canOpen('work')).toBe(false);
    show('work');
    expect(state().screen).toBe('upload');
    const locked = [...document.querySelectorAll('#steps button')].filter((b) => (b as HTMLButtonElement).disabled);
    expect(locked.length).toBe(5);
  });

  it('설문을 올리면 작업 표가 열리고 동아리 전환은 무시함', () => {
    update((w) => void (w.survey = fakeSurvey()));
    show('work');
    expect(state().screen).toBe('work');
    expect(document.querySelector('#screen .work')).toBeTruthy();
    setTab('club');
    expect(stepsFor().map((s) => s.id)).toContain('pairs');
    expect(state().screen).toBe('work');
    expect(state().tab).toBe('subj');
  });

  it('자동 저장한 작업을 다시 불러온다', async () => {
    update((w) => {
      w.survey = fakeSurvey();
      student(w, 3).draft = '초안임.';
    });
    await saveNow();
    replaceState(emptyState());
    expect(await loadSaved()).toBe('loaded');
    expect(state().works.subj.students['3']?.draft).toBe('초안임.');
    expect(state().savedAt).toBeTruthy();
  });

  it('JSON으로 내보내고 다시 올린다. 형식이 다르면 거절한다', () => {
    update((w) => void (student(w, 1).draft = '가나다'));
    const text = exportJson();
    expect(JSON.parse(text).app).toBe('seteuk-studio');
    expect(JSON.parse(text).version).toBe(1);
    replaceState(emptyState());
    importJson(text);
    expect(state().works.subj.students['1']?.draft).toBe('가나다');
    expect(() => importJson('{"app":"other"}')).toThrow(FormatError);
    expect(() => importJson('x')).toThrow(FormatError);
  });

  it('html 템플릿은 값을 이스케이프한다', () => {
    expect(html`<p>${'<b>&"'}</p>${raw('<i></i>')}${[html`<u></u>`, 'a']}${false}`.s).toBe('<p>&lt;b&gt;&amp;&quot;</p><i></i><u></u>a');
    expect(nisBytes('가a\n')).toBe(5);
  });
});
