// 작업군48 딥시크대장 몫: 단원 역량 문구 겹침(17), 기술·가정 표기(19), 작업 이름의 과목(20), 학생 안내 끝 문장
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { INTRO_TAIL, blankTemplate } from '../../src/app/screens/subject.logic';
import { PAST_TEMPLATES, TEMPLATES, copyTemplate, subjectName, templateOf } from '../../src/forms/templates';
import { unitCompetencies, unitCompetencyText, basisQuote } from '../../src/curriculum/unitCompetency';
import { makeMeta } from '../../src/app/jobStore';
import { clearAll, emptyState, replaceState, update } from '../../src/app/store';
import { mountShell, show } from '../../src/app/router';
import '../../src/app/screens/subject';
import '../../src/app/screens/questions';

const OLD_TAIL = '잘 모르면 빈칸으로 두어도 되고, 기억나지 않는 내용을 지어내지 않아도 됩니다.';
const NEW_TAIL = '직접 한 일만 쓰고, 하지 않았거나 기억나지 않는 활동은 비워 두세요.';

beforeEach(async () => {
  localStorage.clear();
  await clearAll();
  replaceState(emptyState());
  document.body.innerHTML = '<div id="app"></div>';
  mountShell(document.querySelector('#app') as HTMLElement);
});

describe('17. 단원 역량 문구의 겹침', () => {
  it('역사 단원에서 역량 이름과 같은 말을 되풀이하지 않음', () => {
    expect(unitCompetencyText('역사적 개념을 이해하고 활용하기', '2022 사회과(역사) 교육과정, 과정⋅기능 ‘역사적 개념을 이해하고 활용하기’')).toBe('역사적 개념을 이해하고 활용하기');
    const [a, b] = unitCompetencies('역사', '2022-역사-01-1');
    expect(unitCompetencyText(a!.competency, a!.basis)).toBe(a!.competency);
    expect(basisQuote(b!.basis)).toContain(b!.competency);
    expect(unitCompetencyText(b!.competency, b!.basis)).toBe(basisQuote(b!.basis));
    const shown = [unitCompetencyText(a!.competency, a!.basis), unitCompetencyText(b!.competency, b!.basis)].join(' · ');
    expect(shown).not.toMatch(/\(‘/);
  });

  it('겹치지 않는 근거는 그대로 괄호 안에 보임', () => {
    expect(unitCompetencyText('역사적 개념을 이해하고 활용하기', '2022 사회과(역사) 교육과정, 과정⋅기능 ‘다른 구절’')).toBe('역사적 개념을 이해하고 활용하기(‘다른 구절’)');
  });
});

describe('19. 기술·가정 표기', () => {
  it('교육과정 정식 이름 「기술·가정」으로 보이고, 자료 열쇠는 그대로', () => {
    expect(subjectName('기술가정')).toBe('기술·가정');
    expect(subjectName('국어')).toBe('국어');
    const tech = templateOf('기술가정')!;
    expect(tech.title).toContain('기술·가정');
    expect(tech.intro).toContain('기술·가정');
    expect(tech.title).not.toContain('기술가정');
    expect(tech.intro).not.toContain('기술가정');
  });

  it('과목 고르기 카드와 문항 고치기 제목에 「기술·가정」으로 보임', () => {
    show('subject');
    const card = document.querySelector('[data-pick="기술가정"] .sj-name');
    expect(card?.textContent).toBe('기술·가정');
    expect(document.querySelector('.sj-cards')?.textContent).not.toContain('기술가정');
    update((_w, s) => {
      s.forms = [{ id: 'f1', createdAt: '', template: copyTemplate(templateOf('기술가정')!) }];
      s.formId = 'f1';
    });
    show('questions');
    expect(document.querySelector('.qe-title')?.textContent).toBe('기술·가정 설문 문항 고치기');
    expect(document.querySelector('.qe-pv-intro')?.textContent).toContain('기술·가정');
  });
});

describe('20. 작업 이름에 과목', () => {
  it('새 작업의 자동 이름에는 과목이 붙고, 과목을 모르면 날짜와 차수만', () => {
    const now = new Date();
    const at = new Date(now.getFullYear(), now.getMonth(), 23, 9).toISOString();
    const day = `${now.getMonth() + 1}월 23일`;
    const st = emptyState();
    const meta = (seed: string) => makeMeta({ id: 'j1', kind: 'real', seed, state: st, blank: false, at, autoSubject: true });
    expect(meta('국어').name).toBe(`국어 · ${day} · 1차`);
    expect(meta('기술가정').name).toBe(`기술·가정 · ${day} · 1차`);
    expect(meta('').name).toBe(`${day} · 1차`);
  });

  it('예전 저장본(과목 표시 없음)의 작업 이름은 그대로 둠', () => {
    const now = new Date();
    const at = new Date(now.getFullYear(), now.getMonth(), 23, 9).toISOString();
    const day = `${now.getMonth() + 1}월 23일`;
    const st = emptyState();
    const old = makeMeta({ id: 'old1', kind: 'real', seed: '국어', state: st, blank: false, at });
    expect(old.autoSubject).toBe(false);
    expect(old.name).toBe(`${day} · 1차`);
    const next = makeMeta({ id: 'old1', kind: 'real', seed: '국어', state: st, blank: false, at: new Date(now.getTime() + 1000).toISOString() }, old);
    expect(next.name).toBe(`${day} · 1차`);
  });
});

describe('학생 안내 끝 문장', () => {
  it('14과목 기본 설문틀과 빈 설문에 새 문장이 들어가고, 옛 판(past)은 그대로', () => {
    expect(INTRO_TAIL).toBe(NEW_TAIL);
    for (const t of TEMPLATES) {
      expect(t.intro.endsWith(NEW_TAIL)).toBe(true);
      expect(t.intro).not.toContain(OLD_TAIL);
    }
    expect(blankTemplate('철학').intro).toContain(NEW_TAIL);
    expect(blankTemplate('철학').intro).not.toContain(OLD_TAIL);
    for (const t of PAST_TEMPLATES) {
      expect(t.intro).not.toContain(NEW_TAIL);
    }
  });
});
