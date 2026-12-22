// 종합의견 2단계 네 화면(생활역량 순서·표현 정하기·항목·메모·초안·내보내기)을 가짜 hrApi로 시험. 지어낸 이름만 씀.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { hrRankScreen } from '../../src/homeroom/screens/rank';
import { hrToneScreen, resetHrTone } from '../../src/homeroom/screens/tone';
import { hrItemsScreen, resetHrItems } from '../../src/homeroom/screens/items';
import { hrDraftsScreen, resetHrDrafts, SAVE_MS } from '../../src/homeroom/screens/drafts';
import { hr, openHrClass, resetHr, setHrApi, type HrApi } from '../../src/homeroom/screens/hrState';
import { COMPETENCIES } from '../../src/homeroom/rules/competencies';
import type { Screen } from '../../src/app/router';

const flush = async (n = 6): Promise<void> => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
const $ = <T extends Element = HTMLElement>(s: string): T => document.querySelector(s) as T;
const $$ = (s: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(s)];

type Draft = 'ok' | 'none' | 'writing' | 'insufficient';
interface Stu { id: string; no: string; name: string; draft: Draft; text: string; checked: boolean; edited: boolean; selected: string[]; memo: string }

const PAIRS = [
  { id: 1, focus: '판단 위치', a: { text: '책임감이 강해 맡은 일을 끝까지 해냄.', diff: '책임감이 강해' }, b: { text: '맡은 일을 끝까지 해내는 책임감을 보임.', diff: '책임감을 보임' } },
  { id: 2, focus: '문장 길이', a: { text: '친구를 도움.', diff: '도움' }, b: { text: '어려워하는 친구 곁에서 차근차근 도와줌.', diff: '차근차근 도와줌' } },
];

/** 서버 흉내: 반 하나와 학생 셋. 초안 만들기는 서버처럼 글이 없는 학생만 시작함 */
function fakeServer() {
  const calls: { name: string; args: unknown[] }[] = [];
  let ranks = COMPETENCIES.map((name, i) => ({ name, count: 6 - i, hint: `${name} 설명` }));
  let cutoff = ranks.length;
  let tone = { picks: {} as Record<string, 'a' | 'b'>, sample: '', confirmed: false };
  const studs: Stu[] = [
    { id: 's1', no: '99201', name: '가온별', draft: 'ok', text: '선생님이 고친 글로 학급 일을 맡아 해냄.', checked: false, edited: true, selected: ['q1'], memo: '' },
    { id: 's2', no: '99202', name: '나린솔', draft: 'none', text: '', checked: false, edited: false, selected: [], memo: '' },
    { id: 's3', no: '99203', name: '다온하', draft: 'none', text: '', checked: false, edited: false, selected: ['q1', 'q2'], memo: '' },
  ];
  const items = ['q1', 'q2', 'q3'];
  const n = (f: (s: Stu) => boolean): number => studs.filter(f).length;
  const summary = () => ({
    steps: { namesLeft: 0, toneLeft: PAIRS.length - Object.keys(tone.picks).length },
    busy: n((s) => s.draft === 'writing'),
    students: studs.map((s) => ({
      id: s.id, no: s.no, name: s.name, answered: true, blocked: false, attention: false, modified: false, hasMemo: !!s.memo, picked: s.selected.length,
      fewAnswers: s.id === 's2', draft: s.draft, text: s.draft === 'ok' ? s.text : '', chars: s.draft === 'ok' ? [...s.text].length : 0, problem: null,
      canCheck: s.draft === 'ok', checked: s.checked, exportable: s.checked, hadEdited: false, issue: false,
    })),
    counts6: { total: 3, few: 1, modified: 0, memo: n((s) => !!s.memo), none: 0 },
    counts7: { total: 3, ok: n((s) => s.draft === 'ok'), checked: n((s) => s.checked), issue: 0, unchecked: n((s) => s.draft === 'ok' && !s.checked), pending: n((s) => s.draft === 'none'), writing: n((s) => s.draft === 'writing'), insufficient: 0, editedPending: 0, charLimit: 300 },
  });
  const classView = () => ({ id: 'c1', settings: { grade: 2, classNo: '3', semester: '2학기', hasPrevTerm: 'none', charLimit: 300, level: 'hs' }, ranks, cutoff, tone, summary: summary(), names: [], maskSample: [], survey: {}, file: null, formItems: [] });
  const studentView = (s: Stu) => ({
    id: s.id, no: s.no, name: s.name, fewAnswers: s.id === 's2', modified: false, freeCompetency: '', outgoing: [], names: [], problem: null,
    items: items.map((id, i) => ({ id, number: i + 1, short: false, competencies: [], competency: COMPETENCIES[i], text: `${s.name}의 ${i + 1}번 답: 우유 당번을 맡아 상자를 옮김`, edited: false, selected: s.selected.includes(id), recommended: false, blocked: false, lowEffort: false, messages: [], names: [] })),
    memo: { text: s.memo, blocked: false, messages: [], names: [] },
    existing: { text: '', bytes: 0, limitBytes: 900, remainBytes: 900, remainChars: 300, problem: null },
    draft: {
      status: s.draft, message: '', questions: [], fixItems: [], text: s.text, edited: s.edited, canRestore: s.edited, previousText: '', sentences: [], unused: [],
      chars: [...s.text].length, charLimit: 300, totalBytes: 0, limitBytes: 900, overLimit: false, problems: [], overlaps: [], checked: s.checked, canCheck: s.draft === 'ok', exportable: s.checked, exportProblem: null,
    },
  });
  const reply = (s: Stu) => ({ student: studentView(s), summary: summary() });
  const get = (sid: string) => studs.find((x) => x.id === sid)!;
  const rec = (name: string, args: unknown[]) => void calls.push({ name, args });

  const api = {
    getApp: async () => (rec('getApp', []), { app: 'haengteuk', competencies: COMPETENCIES, tonePairs: PAIRS, dataDir: '' }),
    getClass: async (id: string) => (rec('getClass', [id]), classView()),
    putRanks: async (id: string, order: string[] | null, cut: number) => {
      rec('putRanks', [id, order, cut]);
      ranks = order ? order.map((nm) => ranks.find((r) => r.name === nm)!) : [...ranks].sort((a, b) => b.count - a.count);
      cutoff = cut;
      return classView();
    },
    putTone: async (id: string, p: { picks?: Record<string, 'a' | 'b'>; sample?: string; confirmed?: boolean }) => {
      rec('putTone', [id, p]);
      if (p.picks) {
        tone = { ...tone, picks: p.picks, confirmed: false };
        if (Object.keys(p.picks).length === PAIRS.length && !tone.sample) tone.sample = '본보기: 맡은 일을 끝까지 해냄.';
      }
      if (p.sample !== undefined) tone = { ...tone, sample: p.sample };
      if (p.confirmed !== undefined) tone = { ...tone, confirmed: p.confirmed };
      return classView();
    },
    rewriteTone: async (id: string, note: string, sample: string) => (rec('rewriteTone', [id, note, sample]), { sample: '짧게 고친 본보기.' }),
    getSummary: async (id: string) => (rec('getSummary', [id]), { summary: summary() }),
    getStudent: async (id: string, sid: string) => (rec('getStudent', [id, sid]), reply(get(sid))),
    patchStudent: async (id: string, sid: string, p: { selected?: string[]; memo?: string }) => {
      rec('patchStudent', [id, sid, p]);
      const s = get(sid);
      if (p.selected) s.selected = p.selected;
      if (p.memo !== undefined) s.memo = p.memo;
      return reply(s);
    },
    postDrafts: async (id: string, ids?: string[], fresh = false) => {
      rec('postDrafts', [id, ids, fresh]);
      // 서버처럼: 고르지 않으면 글이 없는 학생만, 골라도 이미 쓴 글은 다시 쓰지 않음
      const chosen = studs.filter((s) => (ids ? ids.includes(s.id) : true) && s.draft === 'none');
      for (const s of chosen) s.draft = 'writing';
      return { started: chosen.length, summary: summary() };
    },
    putDraft: async (id: string, sid: string, text: string) => {
      rec('putDraft', [id, sid, text]);
      const s = get(sid);
      Object.assign(s, { text, edited: true, checked: false });
      return reply(s);
    },
    checkDraft: async (id: string, sid: string, text: string | null) => {
      rec('checkDraft', [id, sid, text]);
      get(sid).checked = text !== null;
      return reply(get(sid));
    },
    restoreDraft: async (id: string, sid: string) => (rec('restoreDraft', [id, sid]), reply(get(sid))),
    getExportPreview: async (id: string) => {
      rec('getExportPreview', [id]);
      const rows = studs.map((s) => ({ no: s.no, name: s.name, text: s.checked ? s.text : '', chars: 0, status: s.checked ? '내보냄' : '빈칸: 읽고 확인 전' }));
      return { fileName: '2학년_3반_행동특성_엑셀용(CSV).csv', ready: rows.filter((r) => r.text).length, total: rows.length, rows };
    },
    exportCsvUrl: (id: string) => `/api/hr/classes/${id}/export.csv`,
  };
  return { api: api as unknown as HrApi, calls, studs, called: (name: string) => calls.filter((c) => c.name === name) };
}

let srv: ReturnType<typeof fakeServer>;
const anchorClick = HTMLAnchorElement.prototype.click;

function mount(screen: Screen): void {
  document.body.innerHTML = '';
  const root = document.createElement('section');
  root.className = 'screen';
  document.body.append(root);
  screen.render(root);
}

beforeEach(async () => {
  resetHr();
  resetHrTone();
  resetHrItems();
  resetHrDrafts();
  srv = fakeServer();
  setHrApi(srv.api);
  openHrClass('c1');
});
afterEach(() => {
  setHrApi(null);
  resetHrDrafts();
  vi.unstubAllGlobals();
  HTMLAnchorElement.prototype.click = anchorClick;
});

describe('반이 열리지 않았을 때', () => {
  it('1단계에서 반을 정하라는 안내만 보이고 서버를 부르지 않음', async () => {
    openHrClass(null);
    mount(hrRankScreen);
    await flush();
    expect(document.body.textContent).toContain('열린 반이 없습니다');
    expect(srv.calls).toHaveLength(0);
  });
});

describe('생활역량 순서', () => {
  it('6묶음과 설명·응답 수를 보이고, 옮기기·빼기·되돌리기를 서버에 저장함', async () => {
    mount(hrRankScreen);
    await flush();
    const rows = $$('.rk-row');
    expect(rows).toHaveLength(6);
    expect(rows[0]!.textContent).toContain('배려·공감');
    expect(rows[0]!.textContent).toContain('배려·공감 설명');
    expect(document.body.textContent).toContain('1인 1역');
    // 첫째를 한 칸 아래로
    $('.rk-row[data-idx="0"] [data-act=down]').click();
    await flush();
    expect(srv.called('putRanks')[0]!.args).toEqual(['c1', ['성실·책임', '배려·공감', ...COMPETENCIES.slice(2)], 6]);
    expect($$('.rk-row')[0]!.textContent).toContain('성실·책임');
    // 마지막 것을 빼면 기준선이 하나 올라감
    $('.rk-row[data-idx="5"] [data-act=toggle]').click();
    await flush();
    expect(srv.called('putRanks')[1]!.args[2]).toBe(5);
    expect($$('.rk-row.unused')).toHaveLength(1);
    $('[data-act=reset]').click();
    await flush();
    expect(srv.called('putRanks')[2]!.args).toEqual(['c1', null, 6]);
  });
});

describe('표현 정하기', () => {
  it('이름이 「표현 정하기」이고, 고를 때마다 저장하며, 다 고르면 본보기를 고쳐 확정함', async () => {
    mount(hrToneScreen);
    await flush();
    expect($('h2').textContent).toBe('표현 정하기');
    $('.pr-opt[data-pair="1"][data-side="b"]').click();
    await flush();
    expect(srv.called('putTone')[0]!.args[1]).toEqual({ picks: { 1: 'b' }, confirmed: false });
    expect($('.pr-opt[data-pair="1"][data-side="b"]').classList.contains('on')).toBe(true);
    expect($<HTMLButtonElement>('[data-act=confirm]').disabled).toBe(true);
    $('.pr-opt[data-pair="2"][data-side="a"]').click();
    await flush();
    const ta = $<HTMLTextAreaElement>('#hrToneSample');
    expect(ta.value).toContain('본보기');
    // 말로 다듬기
    const note = $<HTMLInputElement>('#hrToneNote');
    note.value = '더 짧게';
    note.dispatchEvent(new Event('input', { bubbles: true }));
    $('[data-act=rewrite]').click();
    await flush();
    expect(srv.called('rewriteTone')[0]!.args).toEqual(['c1', '더 짧게', '본보기: 맡은 일을 끝까지 해냄.']);
    expect($<HTMLTextAreaElement>('#hrToneSample').value).toBe('짧게 고친 본보기.');
    // 직접 고쳐 확정
    const ta2 = $<HTMLTextAreaElement>('#hrToneSample');
    ta2.value = '선생님이 고친 본보기.';
    ta2.dispatchEvent(new Event('input', { bubbles: true }));
    $('[data-act=confirm]').click();
    await flush();
    expect(srv.called('putTone').at(-1)!.args[1]).toEqual({ sample: '선생님이 고친 본보기.', confirmed: true });
    expect($('#hrToneState').textContent).toBe('표현 확정됨');
  });
});

describe('항목·메모', () => {
  it('답 카드를 누르면 고른 것이 저장되고, 메모를 적고 떠나면 저장되며, 다음 학생으로 감', async () => {
    mount(hrItemsScreen);
    await flush();
    expect($$('.tile')).toHaveLength(3);
    expect($('.tile.sel').textContent).toContain('가온별');
    const cards = $$('[data-item]');
    expect(cards).toHaveLength(3);
    expect(cards[0]!.classList.contains('on')).toBe(true);
    // 둘째 답을 더 고름
    $('[data-item="q2"]').click();
    await flush();
    expect(srv.called('patchStudent')[0]!.args).toEqual(['c1', 's1', { selected: ['q1', 'q2'] }]);
    expect($('[data-item="q2"]').classList.contains('on')).toBe(true);
    // 메모
    const memo = $<HTMLTextAreaElement>('#hrMemo');
    memo.value = '아침마다 교실 창문을 열었음.';
    memo.dispatchEvent(new Event('change', { bubbles: true }));
    await flush();
    expect(srv.called('patchStudent')[1]!.args).toEqual(['c1', 's1', { memo: '아침마다 교실 창문을 열었음.' }]);
    expect($<HTMLTextAreaElement>('#hrMemo').value).toBe('아침마다 교실 창문을 열었음.');
    // 다음 학생
    $('[data-act=next]').click();
    await flush();
    expect($('.tile.sel').textContent).toContain('나린솔');
    expect(srv.called('getStudent').map((c) => c.args[1])).toContain('s2');
    // 일괄 선택
    $('[data-act=all]').click();
    await flush();
    expect(srv.called('patchStudent').at(-1)!.args).toEqual(['c1', 's2', { selected: ['q1', 'q2', 'q3'] }]);
  });
});

describe('초안·내보내기', () => {
  it('들어오면 글이 없는 학생만 한꺼번에 만들고(한 번만), 선생님이 고친 글은 그대로 둠', async () => {
    mount(hrDraftsScreen);
    await flush();
    const posts = srv.called('postDrafts');
    expect(posts).toHaveLength(1);
    expect(posts[0]!.args).toEqual(['c1', undefined, true]);
    expect(srv.studs.map((s) => s.draft)).toEqual(['ok', 'writing', 'writing']);
    expect(srv.studs[0]!.text).toBe('선생님이 고친 글로 학급 일을 맡아 해냄.');
    // 글을 고치거나 저장하라고 부르지 않음
    expect(srv.called('putDraft')).toHaveLength(0);
    // 다시 그려도 또 시작하지 않음
    $('[data-filter=checked]').click();
    await flush();
    expect(srv.called('postDrafts')).toHaveLength(1);
    expect(document.body.textContent).toContain('2명의 초안을 만들기 시작했습니다');
    // 「남은 초안 모두 만들기」는 쓰는 중이면 누를 수 없음
    expect($<HTMLButtonElement>('[data-act=batch]').disabled).toBe(true);
  });

  it('반 전체 카드에서 「읽고 확인함」을 누르고, 글을 고치면 잠시 뒤 저장됨', async () => {
    srv.studs[1]!.draft = 'insufficient';
    srv.studs[2]!.draft = 'insufficient';
    mount(hrDraftsScreen);
    await flush();
    expect(srv.called('postDrafts')).toHaveLength(0);
    const card = $('[data-card="s1"]');
    expect(card.textContent).toContain('선생님이 고친 글');
    expect(card.textContent).toContain('/ 300자');
    const box = $<HTMLInputElement>('[data-check="s1"]');
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    await flush();
    expect(srv.called('checkDraft')[0]!.args).toEqual(['c1', 's1', '선생님이 고친 글로 학급 일을 맡아 해냄.']);
    // 크게 열어 고치기
    $('[data-open="s1"]').click();
    await flush();
    const ta = $<HTMLTextAreaElement>('#hrDraftText');
    expect(ta.value).toContain('선생님이 고친 글');
    ta.value = '다시 고친 글로 학급 일을 꾸준히 맡아 해냄.';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    expect(srv.called('putDraft')).toHaveLength(0);
    await new Promise((r) => setTimeout(r, SAVE_MS + 50));
    await flush();
    expect(srv.called('putDraft')[0]!.args).toEqual(['c1', 's1', '다시 고친 글로 학급 일을 꾸준히 맡아 해냄.']);
    // 고치면 확인이 풀린 채로 저장되고, 다시 확인함
    const chk = $<HTMLInputElement>('#hrReadCheck');
    chk.checked = true;
    chk.dispatchEvent(new Event('change', { bubbles: true }));
    await flush();
    expect(srv.called('checkDraft').at(-1)!.args).toEqual(['c1', 's1', '다시 고친 글로 학급 일을 꾸준히 맡아 해냄.']);
  });

  it('근거 부족 학생은 메모를 적어 그 학생만 초안을 만듦', async () => {
    srv.studs[1]!.draft = 'insufficient';
    srv.studs[2]!.draft = 'insufficient';
    mount(hrDraftsScreen);
    await flush();
    $('[data-open="s2"]').click();
    await flush();
    const m = $<HTMLTextAreaElement>('#hrAddMemo');
    m.value = '쉬는 시간마다 칠판을 지웠음.';
    m.dispatchEvent(new Event('input', { bubbles: true }));
    srv.studs[1]!.draft = 'none';
    $('[data-act=memo-make]').click();
    await flush();
    expect(srv.called('patchStudent')[0]!.args).toEqual(['c1', 's2', { memo: '쉬는 시간마다 칠판을 지웠음.' }]);
    expect(srv.called('postDrafts')[0]!.args).toEqual(['c1', ['s2'], false]);
    expect(srv.studs[0]!.draft).toBe('ok');
  });

  it('내보내기: 미리 보기 표를 보이고, 내려받기는 CSV 주소를 받아 파일로 저장함', async () => {
    srv.studs[0]!.checked = true;
    srv.studs[1]!.draft = 'insufficient';
    srv.studs[2]!.draft = 'insufficient';
    mount(hrDraftsScreen);
    await flush();
    expect($('[data-act=export]').textContent).toContain('1명 / 전체 3명');
    $('[data-act=export]').click();
    await flush();
    const rows = $$('#hrExport tbody tr');
    expect(rows).toHaveLength(3);
    expect(rows[0]!.textContent).toContain('선생님이 고친 글');
    expect(rows[1]!.textContent).toContain('빈칸으로 남김');
    const fetchMock = vi.fn(async () => new Response('\uFEFF학번,이름\r\n', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const urls: string[] = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }));
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      urls.push(this.download);
    };
    $('[data-act=download]').click();
    await flush();
    expect(fetchMock).toHaveBeenCalledWith('/api/hr/classes/c1/export.csv');
    expect(urls).toEqual(['2학년_3반_행동특성_엑셀용(CSV).csv']);
    expect(document.body.textContent).toContain('엑셀용 파일(CSV)을 내려받았습니다');
    expect(hr.error).toBe('');
  });
});
