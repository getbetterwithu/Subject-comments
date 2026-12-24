/** 작업군47(제미나이): 세기 우선 정렬, 빈약한 답 집계 제외, 표현 앞/뒤 집계 정정, 설정 지문 분리 및 재작성 안내 */
import { describe, expect, it } from 'vitest';
import { DEFAULTS } from '../../src/homeroom/ai/knowledge';
import { buildSkeleton, type Plan } from '../../src/homeroom/verify/plan';
import { basisOf, countAnswers, newClass, newStudent, prepare, ranksByCount, stateOf, styleBasisOf, summaryView, type SavedDraft } from '../../src/homeroom/server/model';
import { hrToneScreen, resetHrTone } from '../../src/homeroom/screens/tone';
import { hrDraftsScreen, resetHrDrafts } from '../../src/homeroom/screens/drafts';
import { hr, setHrApi, type HrApi } from '../../src/homeroom/screens/hrState';
import { createApp } from '../../src/homeroom/server/app';
import { Store } from '../../src/homeroom/server/store';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const makeClass = () =>
  newClass('c1', { level: 'ms', grade: 2, semester: '2학기', classNo: '1', charLimit: 300, hasPrevTerm: 'none' });

const savedOk = (basis: string, styleBasis: string | undefined, text: string, original = text): SavedDraft => ({
  status: 'ok',
  basis,
  ...(styleBasis ? { styleBasis } : {}),
  message: '',
  questions: [],
  fixItems: [],
  text,
  original,
  sentences: [],
  sources: [{ id: 'q1', text: '1년 동안 학급 달력을 매일 넘김.' }],
  unused: [],
  warnings: [],
  dismissed: [],
  checkedText: null,
  previousText: '',
});

describe('작업군47(제미나이) 순서 · 표현 집계 · 설정 변경 안내', () => {
  it('buildSkeleton: 뽑는 줄은 근거 세기(repeated) 우선 그대로, 고른 줄의 문장 차례만 담임 순서대로(작업군49: 1순위가 한 번 줄이면 첫 문장)', () => {
    const plan: Plan = {
      facts: [
        { source: 'q1', quote: '창문을 한 번 닫음', competency: '성실·책임', strength: 'once' },
        { source: 'q2', quote: '친구를 한 번 도왔음', competency: '배려·공감', strength: 'once' },
        { source: 'q4', quote: '한 학기 동안 매일 아침 환기함', competency: '자기주도', strength: 'repeated' },
        { source: 'q5', quote: '두 달 동안 매일 알림장을 기록함', competency: '끈기·성장', strength: 'repeated' },
      ],
      skipped: [],
      conflicts: [],
    };
    // 담임 1순위는 한 번 한 일(성실·책임)이고, 뽑히는 줄은 예전처럼 반복 두 줄과 한 번 한 줄 그대로
    const rows = buildSkeleton(plan, ['성실·책임', '배려·공감', '끈기·성장', '자기주도']).rows;
    expect(rows.map((r) => [r.competency, r.strength])).toEqual([
      ['성실·책임', 'once'],
      ['끈기·성장', 'repeated'],
      ['자기주도', 'repeated'],
    ]);
    // 뽑히는 줄 자체는 예전과 같은 세 줄(성실·끈기·자기주도)이고, 담임 순서로 차례만 바뀜
    expect(rows.map((r) => r.competency).sort()).toEqual(['성실·책임', '자기주도', '끈기·성장'].sort());
  });

  it('countAnswers/ranksByCount: 없음·모름·ㅇㅇ 같은 빈약한 답은 응답 수에서 뺌', () => {
    const c = makeClass();
    c.students = [
      newStudent('s1', '10101', '가학생', { q1: '없음', q2: '속상한 친구 이야기를 끝까지 들어 줌.' }),
      newStudent('s2', '10102', '나학생', { q1: '모름', q2: '전학 온 친구에게 급식실 길을 안내함.' }),
      newStudent('s3', '10103', '다학생', { q1: 'ㅇㅇ', q3: '학급 회의에서 자리 배치 의견을 모아 정리함.' }),
      newStudent('s4', '10104', '라학생', { q1: '1년 동안 우유 당번을 맡아 매일 개수를 세어 반납함.' }),
    ];
    const counts = countAnswers(c);
    expect(counts.get('성실·책임')).toBe(1);
    expect(counts.get('배려·공감')).toBe(2);
    expect(counts.get('협력·리더십')).toBe(1);
    expect(ranksByCount(c)[0]).toBe('배려·공감');
  });

  it('defaults.json tonePairs: 모든 보기에 judgmentPos가 있고, 3·6·7번은 a=back, b=front', () => {
    expect(DEFAULTS.tonePairs).toHaveLength(10);
    for (const p of DEFAULTS.tonePairs) {
      expect(['front', 'back']).toContain(p.a.judgmentPos);
      expect(['front', 'back']).toContain(p.b.judgmentPos);
      expect(p.a.judgmentPos).not.toBe(p.b.judgmentPos);
    }
    for (const id of [3, 6, 7]) {
      const p = DEFAULTS.tonePairs.find((x) => x.id === id)!;
      expect(p.a.judgmentPos).toBe('back');
      expect(p.b.judgmentPos).toBe('front');
    }
  });

  it('tone.ts: a만 10개 고르면 「앞쪽 판단 7 · 뒤쪽 판단 3」, b만 10개 고르면 「앞쪽 판단 3 · 뒤쪽 판단 7」', () => {
    resetHrTone();
    const mount = (side: 'a' | 'b') => {
      const picks = Object.fromEntries(DEFAULTS.tonePairs.map((p) => [String(p.id), side]));
      hr.app = { app: 'haengteuk', competencies: [], tonePairs: DEFAULTS.tonePairs, dataDir: '' };
      hr.classId = 'c1';
      hr.cv = {
        id: 'c1',
        tone: { picks, sample: '예시 글.', confirmed: false },
        summary: { steps: { toneLeft: 0 } },
      } as never;
      const root = document.createElement('div');
      hrToneScreen.render(root);
      return root.textContent ?? '';
    };
    expect(mount('a')).toContain('앞쪽 판단 7 · 뒤쪽 판단 3');
    expect(mount('b')).toContain('앞쪽 판단 3 · 뒤쪽 판단 7');
  });

  it('styleBasisOf·summary.styleSync: 확정된 표현/순서 변경 시 미수정 초안만 stale, 직접 고친 글은 edited로 구분', () => {
    const c = makeClass();
    const s1 = newStudent('s1', '10101', '가학생', { q1: '1년 동안 학급 달력을 매일 아침 넘김.' });
    const s2 = newStudent('s2', '10102', '나학생', { q1: '한 학기 동안 우유 당번을 맡아 매일 반납함.' });
    const s3 = newStudent('s3', '10103', '다학생', { q1: '두 달 동안 창문 닫기를 종례마다 확인함.' });
    c.students = [s1, s2, s3];
    const oldStyle = styleBasisOf(c);
    s1.draft = savedOk(basisOf(s1, prepare(c, s1)), oldStyle, '초안 1.');
    s2.draft = savedOk(basisOf(s2, prepare(c, s2)), oldStyle, '선생님이 고친 글.', '초안 2.');
    s3.draft = savedOk(basisOf(s3, prepare(c, s3)), undefined, '옛 저장본.');

    // 확정 전 표현 변경은 stale 아님
    c.tone = { picks: {}, sample: '바꾼 미확정 글.', confirmed: false };
    expect(summaryView(c, stateOf(c)).styleSync).toEqual({ stale: 0, edited: 0, legacy: 1, legacyEdited: 0 });

    // 순서를 바꾸면 styleBasis가 있는 초안만 stale, 수정본은 edited로 분리. 지문 없는 옛 저장본은 legacy(예전 기준)로 따로 셈
    c.ranks = [...c.ranks].reverse();
    expect(summaryView(c, stateOf(c)).styleSync).toEqual({ stale: 1, edited: 1, legacy: 1, legacyEdited: 0 });

    // 확정된 표현을 바꾸어도 동일하게 감지
    c.ranks = [...c.ranks].reverse();
    c.tone = { picks: {}, sample: '확정한 새 표현.', confirmed: true };
    expect(summaryView(c, stateOf(c)).styleSync).toEqual({ stale: 1, edited: 1, legacy: 1, legacyEdited: 0 });
  });

  it('POST /api/classes/:c/drafts forceStyle: 미수정 stale 초안만 다시 쓰고 직접 고친 글은 보존', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hr-r47-'));
    const store = new Store(dir);
    const c = makeClass();
    const s1 = newStudent('s1', '10101', '가학생', { q1: '1년 동안 학급 달력을 매일 아침 넘김.' });
    const s2 = newStudent('s2', '10102', '나학생', { q1: '한 학기 동안 우유 당번을 맡아 매일 반납함.' });
    c.students = [s1, s2];
    const oldStyle = styleBasisOf(c);
    s1.draft = savedOk(basisOf(s1, prepare(c, s1)), oldStyle, '기존 초안 1.');
    s2.draft = savedOk(basisOf(s2, prepare(c, s2)), oldStyle, '교사가 고친 글.', '원래 초안 2.');
    c.ranks = [...c.ranks].reverse();
    store.save(c);

    const ai = {
      current: () => async () => { throw new Error('test-stop'); },
      status: () => ({ chosen: null, list: [] }),
      choose: () => ({ chosen: null, list: [] }),
      login: () => ({ chosen: null, list: [] }),
    };
    const { server, queue } = createApp({ store, ai: ai as never, webDir: dir });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const addr = server.address() as { port: number };
    try {
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/classes/c1/drafts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ forceStyle: true }),
      });
      const json = (await res.json()) as { started: number; summary: { styleSync: { stale: number; edited: number } } };
      expect(res.status).toBe(200);
      expect(json.started).toBe(1);
      expect(s1.draft?.previousText).toBe('기존 초안 1.');
      expect(s2.draft?.text).toBe('교사가 고친 글.');
    } finally {
      queue.close();
      await new Promise<void>((r) => server.close(() => r()));
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('drafts.ts: 순서·표현 변경 안내 띠와 「바뀐 기준으로 다시 만들기」 단추 동작', async () => {
    resetHrDrafts();
    const calls: unknown[][] = [];
    const api = {
      postDrafts: async (...args: unknown[]) => {
        calls.push(args);
        return { started: 2, summary: hr.cv!.summary };
      },
      getSummary: async () => ({ summary: hr.cv!.summary }),
    } as unknown as HrApi;
    setHrApi(api);
    hr.classId = 'c1';
    hr.draftsAuto = true;
    hr.busy = '';
    hr.notice = '';
    hr.error = '';
    hr.cv = {
      id: 'c1',
      summary: {
        busy: 0,
        students: [
          { id: 's1', no: '10101', name: '가학생', draft: 'ok', text: '글.', chars: 2, canCheck: true, checked: false, issue: false, fewAnswers: false, problem: null },
        ],
        counts7: { total: 3, ok: 3, checked: 0, issue: 0, unchecked: 3, pending: 0, writing: 0, insufficient: 0, editedPending: 0, charLimit: 300 },
        styleSync: { stale: 2, edited: 1 },
      },
    } as never;
    const root = document.createElement('div');
    hrDraftsScreen.render(root);
    const bar = root.querySelector('.hr-style-sync');
    expect(bar?.textContent).toContain('순서·표현을 바꾸기 전에 쓴 초안 2명');
    expect(bar?.textContent).toContain('직접 고친 글 1명 제외');
    const btn = bar?.querySelector<HTMLButtonElement>('[data-act="rerun-style"]')!;
    expect(btn.textContent).toBe('바뀐 기준으로 다시 만들기');
    btn.click();
    await new Promise((r) => setTimeout(r, 20));
    expect(calls[0]).toEqual(['c1', undefined, false, true]);
  });
});
