// @vitest-environment node
// 작업군51 묶음 2(A4·C11) 회귀 및 학생 이름 유출 방지 시험. 가명만 사용함.
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  findSameStemHeld, isPersonCallingForm, isRosterFullName, maskNames,
  type AiCall, type NameDecision, type Student,
} from '../../src/homeroom';
import { DEFAULTS } from '../../src/homeroom/ai/knowledge';
import type { AiLink } from '../../src/homeroom/ai/link';
import { createApp } from '../../src/homeroom/server/app';
import { Store } from '../../src/homeroom/server/store';

const roster: Student[] = [
  { id: 'a', name: '강민준', studentNo: '91001' },
  { id: 'b', name: '윤서연', studentNo: '91002' },
  { id: 'c', name: '변노을', studentNo: '91003' },
  { id: 'd', name: '김바다', studentNo: '91004' },
];
const guess = (text: string, decisions?: NameDecision[], selfId = 'a') => maskNames(text, { roster, selfId, decisions, guess: true });
const basic = (text: string, decisions?: NameDecision[], selfId = 'a') => maskNames(text, { roster, selfId, decisions });

describe('A4: 반에 흔한 일반 낱말 오탐 완화(이름 유출 없음)', () => {
  it.each([
    '학급 일을 먼저 찾아 맡음.',
    '친구를 챙기는 모습이 꾸준함.',
    '준비를 챙겨와 모둠을 도움.',
    '발표에서 적극성이 보인다는 말을 들음.',
    '부장들에게 일정 변경을 먼저 알림.',
    '조장이 역할을 나누어 진행함.',
    '조장은 회의 결과를 정리함.',
    '조장에게 준비물을 전달함.',
    '위원들에게 안내문을 나눔.',
    '당번에게 칠판 지우개를 건넴.',
    '총무에게 영수증을 넘김.',
    '참가자들에게 순서를 알림.',
    '축제 장기자랑 준비를 맡아 진행함.',
    '장기자랑을 앞두고 순서를 정리함.',
    '다 같이 하자는 의견을 먼저 냄.',
    '분필과 지우개를 아침마다 채움.',
    '대청소 날 창닦이를 끝까지 맡음.',
  ])('흔한 낱말은 짐작 모드에서도 이름으로 잡지 않음: %s', (text) => {
    expect(guess(text).suspects).toEqual([]);
    expect(guess(text).masks).toEqual([]);
  });

  it.each([
    ['강민준은 발표함.', '발표함.'],
    ['윤서연과 함께 청소함.', '친구와 함께 청소함.'],
    ['변노을이 게시판 정리를 도움.', '친구가 게시판 정리를 도움.'],
    ['김바다에게 노트를 빌려줌.', '친구에게 노트를 빌려줌.'],
    ['노을이가 먼저 손을 듦.', '친구가 먼저 손을 듦.'],
    ['바다랑 같이 정리함.', '친구랑 같이 정리함.'],
    ['노을님께 자료를 전달함.', '친구님께 자료를 전달함.'],
    ['노을 쌤에게 여쭘.', '선생님에게 여쭘.'],
  ])('유출 방지: 실제 명단 이름과 사람 부름 꼴은 계속 가림: %s', (text, expected) => {
    const r = basic(text);
    expect(r.text).toBe(expected);
    expect(r.masks.length).toBeGreaterThan(0);
    expect(r.masks.every((m) => !m.held)).toBe(true);
  });

  it.each([
    ['김태윤은 발표함.', '김태윤은'],
    ['박서연이랑 달림.', '박서연이랑'],
    ['김보인과 모둠 활동을 함.', '김보인과'],
    ['보인이가 발표를 도움.', '보인이가'],
    ['보인과 함께 조사함.', '보인과'],
    ['영자는 칠판을 닦음.', '영자는'],
    ['순자는 자료를 모음.', '순자는'],
    ['연두에게 설명해 줌.', '연두에게'],
    ['조장우에게 물어봤다', '조장우에게'],
    ['조장훈은 발표했다', '조장훈은'],
    ['위원준이가 도왔다', '위원준이가'],
    ['부장혁이가 도왔다', '부장혁이가'],
    ['박서준에게 물어봤다', '박서준에게'],
    ['조장서에게 물어봤다', '조장서에게'],
    ['조장도에게 물어봤다', '조장도에게'],
  ])('유출 방지: 명단 밖 성+이름과 이름 꼴은 계속 잡아냄: %s', (text, suspect) => {
    expect(guess(text).suspects.map((s) => s.text)).toContain(suspect);
  });

  it('유출 방지: 기본 가림(명단 대조)에서도 「박서준에게」 같은 명단 밖 성+이름은 참고 목록에 오름', () => {
    expect(basic('박서준에게 물어봤다').suspects.map((s) => s.text)).toContain('박서준에게');
  });
});

describe('C11: 같은 뿌리말 묶음 후보(사람 부름 꼴·명단 성+이름 반드시 제외)', () => {
  it('사람 부름 꼴 판별: ~이가·~아·~야·~에게·~한테·~랑·~이랑·~님·~쌤 등은 true, 일반 조사 꼴은 false', () => {
    for (const calling of [
      '노을이가', '노을이', '노을아', '바다야', '노을에게', '노을한테', '바다랑', '노을이랑',
      '노을님', '노을님이', '노을 쌤', '노을쌤', '노을 선배', '바다네', '노을 씨',
    ]) {
      expect(isPersonCallingForm(calling), calling).toBe(true);
    }
    for (const plain of ['노을', '노을과', '노을을', '노을은', '노을의', '노을에', '바다', '바다가', '바다를']) {
      expect(isPersonCallingForm(plain), plain).toBe(false);
    }
  });

  it('명단 성+이름 판별: 변노을·변노을과·변 노을은 true, 이름만 있는 노을과·노을은 false', () => {
    for (const full of ['변노을', '변노을과', '변노을을', '변 노을', '김바다와']) {
      expect(isRosterFullName(full, roster), full).toBe(true);
    }
    for (const partial of ['노을', '노을과', '노을을', '바다', '바다를']) {
      expect(isRosterFullName(partial, roster), partial).toBe(false);
    }
  });

  it('findSameStemHeld: 같은 뿌리말 held 목록만 돌려주고, 사람 부름 꼴·명단 성+이름·이미 푼 항목은 뺌', () => {
    const candidates = [
      { studentId: 'a', itemId: 'q1', text: '노을', held: true, decision: '' as const },
      { studentId: 'a', itemId: 'q2', text: '노을과', held: true, decision: '' as const },
      { studentId: 'b', itemId: 'q1', text: '노을을', held: true, decision: '' as const },
      { studentId: 'b', itemId: 'q2', text: '노을은', held: true, decision: 'not-name' as const },
      { studentId: 'b', itemId: 'q12', text: '노을의', held: true, decision: 'mask' as const },
      // 아래 항목들은 억지로 held: true로 들어오더라도 안전하게 제외되어야 함
      { studentId: 'b', itemId: 'q3', text: '노을이가', held: true, decision: '' as const },
      { studentId: 'b', itemId: 'q4', text: '노을아', held: true, decision: '' as const },
      { studentId: 'b', itemId: 'q5', text: '노을에게', held: true, decision: '' as const },
      { studentId: 'b', itemId: 'q6', text: '노을한테', held: true, decision: '' as const },
      { studentId: 'b', itemId: 'q7', text: '노을이랑', held: true, decision: '' as const },
      { studentId: 'b', itemId: 'q8', text: '노을님', held: true, decision: '' as const },
      { studentId: 'b', itemId: 'q9', text: '노을 쌤', held: true, decision: '' as const },
      { studentId: 'b', itemId: 'q10', text: '변노을과', held: true, decision: '' as const },
      { studentId: 'b', itemId: 'q11', text: '노을을', held: false, decision: '' as const },
    ];
    const found = findSameStemHeld({ studentId: 'a', itemId: 'q1', text: '노을' }, candidates, roster);
    expect(found.map((x) => `${x.studentId}:${x.itemId}:${x.text}`)).toEqual([
      'a:q2:노을과',
      'b:q1:노을을',
    ]);
    // 대상 자체가 사람 부름 꼴이거나 명단 성+이름이면 빈 목록
    expect(findSameStemHeld({ text: '노을이가' }, candidates, roster)).toEqual([]);
    expect(findSameStemHeld({ text: '변노을과' }, candidates, roster)).toEqual([]);
  });

  it('유출 방지: maskNames는 「노을」만 not-name이어도 다른 꼴(노을과·노을을)과 부름 꼴(노을이가·바다랑·노을님)을 자동 해제하지 않음', () => {
    const keep: NameDecision[] = [
      { text: '노을', action: 'not-name' },
      { text: '바다', action: 'not-name' },
      { text: '바다랑', action: 'not-name' },
      { text: '노을님', action: 'not-name' },
      { text: '노을이가', action: 'not-name' },
    ];
    const r = basic('노을 사진을 찍고 노을과 구름을 그림. 노을이가 오고 노을님께 인사함. 바다랑 청소함.', keep);
    expect(r.text).toBe('노을 사진을 찍고 친구와 구름을 그림. 친구가 오고 친구님께 인사함. 친구랑 청소함.');
  });
});

describe('서버 API: A4 구체적 이름 경고 + C11 묶음 조회·확정 일괄 저장(하위 호환)', () => {
  const undo: (() => void)[] = [];
  afterEach(() => {
    while (undo.length) undo.pop()!();
  });

  const HEAD = ['타임스탬프', '이메일 주소', '학번', '이름', ...DEFAULTS.survey.questions.map((q) => q.title)];
  const row = (no: string, name: string, answers: Record<string, string>): string[] =>
    ['2026. 12. 25', 'test@example.invalid', no, name, ...DEFAULTS.survey.questions.map((q) => answers[q.id] ?? '')];
  const csv = (...rows: string[][]): string => [HEAD, ...rows].map((r) => r.map((c) => `"${c.replaceAll('"', '""')}"`).join(',')).join('\n');

  const smart: AiCall = async ({ role, user }) => {
    if (role === 'grounding') return JSON.stringify({ sentences: [1, 2].map((n) => ({ n, pass: true, reason: '' })) });
    if (role === 'quality') return '{"pass":true,"reasons":[]}';
    const q1 = /^q1 [^\n]*?\) (.+)$/m.exec(user)?.[1] ?? '우유 당번을 맡음.';
    const q2 = /^q2 [^\n]*?\) (.+)$/m.exec(user)?.[1] ?? '칠판을 닦음.';
    if (role === 'plan') {
      return JSON.stringify({
        facts: [
          { source: 'q1', quote: q1, competency: '성실·책임', strength: 'repeated' },
          { source: 'q2', quote: q2, competency: '배려·공감', strength: 'once' },
        ],
        skipped: [], conflicts: [],
      });
    }
    const offered = (name: string): string => new RegExp(`- ${name}: .*\\n  판단 문구: ([^/\\n]+)`).exec(user)![1]!.trim();
    const [a, b] = [offered('성실·책임'), offered('배려·공감')];
    return JSON.stringify({
      status: 'ok', competencies: ['성실·책임', '배려·공감'], missing: [], conflicts: [], blocked: [], notes: [],
      sentences: [
        { role: 'strength1', text: `${a}, ${q1}`, sources: ['q1'], evidence: [{ source: 'q1', quote: q1 }], competency: '성실·책임', judgment: a, strength: 'repeated' },
        { role: 'strength2', text: `${q2} ${b}.`, sources: ['q2'], evidence: [{ source: 'q2', quote: q2 }], competency: '배려·공감', judgment: b, strength: 'once' },
      ],
    });
  };

  async function open(call: AiCall = smart) {
    const root = mkdtempSync(join(tmpdir(), 'hr-r51-names-'));
    undo.push(() => rmSync(root, { recursive: true, force: true }));
    const store = new Store(join(root, 'data'));
    const status = async () => ({ chosen: 'claude' as const, chosenLabel: 'Anthropic (Claude)', list: [] });
    const ai: AiLink = { status, choose: status, login: status, close: async () => ({ leftover: false }), current: () => call };
    const { server, queue } = createApp({ store, ai, webDir: join(root, 'web'), google: { env: {} } });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    undo.push(() => {
      queue.close();
      server.close();
      server.closeAllConnections();
    });
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const send = async (method: string, path: string, body?: unknown, type = 'application/json') => {
      const r = await fetch(base + path, {
        method,
        ...(body === undefined ? {} : { headers: { 'Content-Type': type }, body: type === 'application/json' ? JSON.stringify(body) : (body as string) }),
      });
      const text = await r.text();
      return { status: r.status, json: (/json/.test(r.headers.get('content-type') ?? '') ? JSON.parse(text) : null) as any };
    };
    return { send };
  }

  it('C11: related는 안전한 held 뿌리말만 돌려주고, batch는 확정 목록만 저장하며, 사람 부름 꼴·명단 성+이름은 409로 거절함', async () => {
    const a = await open();
    const { json: created } = await a.send('POST', '/api/classes', { grade: 2, classNo: '7' });
    const at = `/api/classes/${created.id}`;
    const data = csv(
      row('91001', '강민준', {
        q1: '노을 사진을 찍어 게시판에 붙임.',
        q2: '저녁 노을과 하늘을 수채화로 그림.',
        q3: '노을이가 발표를 도왔고 변노을과 함께 정리함.',
      }),
      row('91002', '윤서연', {
        q1: '창밖 노을을 바라보며 시를 씀.',
        q2: '노을에게 공책을 빌려주고 노을님께 자료를 전함.',
      }),
      row('91003', '변노을', { q1: '우유 당번을 1년 동안 맡음.' }),
    );
    const up = await a.send('POST', `${at}/responses?name=r.csv`, data, 'application/octet-stream');
    expect(up.status).toBe(200);
    const [s1, s2] = up.json.summary.students.map((x: any) => x.id) as [string, string];

    // 1. 기존 단일 건 API는 정확히 그 항목만 그대로 두고 다른 꼴은 자동 해제하지 않음
    const single = await a.send('POST', `${at}/students/${s1}/names`, { itemId: 'q1', text: '노을', action: 'not-name' });
    expect(single.status).toBe(200);
    expect(single.json.student.outgoing.find((x: any) => x.itemId === 'q1').text).toBe('노을 사진을 찍어 게시판에 붙임.');
    expect(single.json.student.outgoing.find((x: any) => x.itemId === 'q2').text).toBe('저녁 친구와 하늘을 수채화로 그림.');

    // 2. related 조회: 노을과·노을을만 나오고, 노을이가·변노을과·노을에게·노을님은 절대 나오지 않음
    const rel = await a.send('POST', `${at}/names/related`, { studentId: s1, itemId: 'q1', text: '노을' });
    expect(rel.status).toBe(200);
    expect(rel.json.stem).toBe('노을');
    expect(rel.json.items.map((x: any) => `${x.studentId}:${x.itemId}:${x.text}`)).toEqual([
      `${s1}:q2:노을과`,
      `${s2}:q1:노을을`,
    ]);

    // 3. 사람 부름 꼴·명단 성+이름을 batch not-name에 넣으면 409 protected-name으로 막음
    for (const bad of [
      { studentId: s1, itemId: 'q3', text: '노을이가' },
      { studentId: s1, itemId: 'q3', text: '변노을과' },
      { studentId: s2, itemId: 'q2', text: '노을에게' },
      { studentId: s2, itemId: 'q2', text: '노을님께' },
    ]) {
      const rej = await a.send('POST', `${at}/names/batch`, { action: 'not-name', items: [bad] });
      expect(rej.status, bad.text).toBe(409);
      expect(rej.json.error.code, bad.text).toBe('protected-name');
    }

    // 4. 담임이 확인한 held 목록만 batch로 한 번에 저장
    const batch = await a.send('POST', `${at}/names/batch`, {
      action: 'not-name',
      items: [
        { studentId: s1, itemId: 'q2', text: '노을과' },
        { studentId: s2, itemId: 'q1', text: '노을을' },
      ],
    });
    expect(batch.status).toBe(200);
    expect(batch.json.applied).toBe(2);
    const v1 = (await a.send('GET', `${at}/students/${s1}`)).json.student;
    const v2 = (await a.send('GET', `${at}/students/${s2}`)).json.student;
    expect(v1.outgoing.find((x: any) => x.itemId === 'q2').text).toBe('저녁 노을과 하늘을 수채화로 그림.');
    expect(v2.outgoing.find((x: any) => x.itemId === 'q1').text).toBe('창밖 노을을 바라보며 시를 씀.');
    // 사람 부름 꼴과 명단 성+이름은 끝까지 가려져 있음
    expect(v1.outgoing.find((x: any) => x.itemId === 'q3').text).toBe('친구가 발표를 도왔고 친구와 함께 정리함.');
    expect(v2.outgoing.find((x: any) => x.itemId === 'q2').text).toBe('친구에게 공책을 빌려주고 친구님께 자료를 전함.');
  });

  it('C11 batch 원자적 재검증: ①이미 다른 결정으로 바뀐 항목 포함 ②다른 뿌리말·보호 대상 혼합 시 전체 거절·무변경', async () => {
    const a = await open();
    const { json: created } = await a.send('POST', '/api/classes', { grade: 2, classNo: '9' });
    const at = `/api/classes/${created.id}`;
    const data = csv(
      row('91001', '강민준', {
        q1: '노을 사진을 찍어 게시판에 붙임.',
        q2: '저녁 노을과 하늘을 수채화로 그림.',
        q3: '노을이가 발표를 도왔고 변노을과 함께 정리함.',
      }),
      row('91002', '윤서연', {
        q1: '창밖 노을을 바라보며 시를 씀.',
        q2: '여름 바다를 주제로 포스터를 그림.',
      }),
      row('91003', '변노을', { q1: '우유 당번을 맡음.' }),
      row('91004', '김바다', { q1: '칠판을 닦음.' }),
    );
    const up = await a.send('POST', `${at}/responses?name=atomic.csv`, data, 'application/octet-stream');
    expect(up.status).toBe(200);
    const [s1, s2] = up.json.summary.students.map((x: any) => x.id) as [string, string];

    // ②-a 다른 뿌리말(노을 + 바다를)이 섞이면 409 group-mismatch로 전체 거절·무변경
    const mixedStem = await a.send('POST', `${at}/names/batch`, {
      action: 'not-name',
      items: [
        { studentId: s1, itemId: 'q1', text: '노을' },
        { studentId: s2, itemId: 'q2', text: '바다를' },
      ],
    });
    expect(mixedStem.status).toBe(409);
    expect(mixedStem.json.error.code).toBe('group-mismatch');
    expect((await a.send('GET', `${at}/students/${s1}`)).json.student.outgoing.find((x: any) => x.itemId === 'q1').text).toBe('친구 사진을 찍어 게시판에 붙임.');
    expect((await a.send('GET', `${at}/students/${s2}`)).json.student.outgoing.find((x: any) => x.itemId === 'q2').text).toBe('여름 친구를 주제로 포스터를 그림.');

    // ②-b 정상 held 항목과 보호 대상(노을이가 / 변노을과)이 함께 들어와도 409 protected-name으로 전체 거절·무변경
    const mixedProtected = await a.send('POST', `${at}/names/batch`, {
      action: 'not-name',
      items: [
        { studentId: s1, itemId: 'q1', text: '노을' },
        { studentId: s1, itemId: 'q3', text: '노을이가' },
      ],
    });
    expect(mixedProtected.status).toBe(409);
    expect(mixedProtected.json.error.code).toBe('protected-name');
    expect((await a.send('GET', `${at}/students/${s1}`)).json.student.outgoing.find((x: any) => x.itemId === 'q1').text).toBe('친구 사진을 찍어 게시판에 붙임.');

    // ① 다른 창에서 s1:q2:노을과가 이미 mask로 결정된 뒤 batch not-name 요청 → 409 changed, s1:q1·s2:q1도 무변경
    const decidedMask = await a.send('POST', `${at}/students/${s1}/names`, { itemId: 'q2', text: '노을과', action: 'mask' });
    expect(decidedMask.status).toBe(200);
    const staleBatch = await a.send('POST', `${at}/names/batch`, {
      action: 'not-name',
      items: [
        { studentId: s1, itemId: 'q1', text: '노을' },
        { studentId: s1, itemId: 'q2', text: '노을과' },
        { studentId: s2, itemId: 'q1', text: '노을을' },
      ],
    });
    expect(staleBatch.status).toBe(409);
    expect(staleBatch.json.error.code).toBe('changed');
    // 어느 항목도 덮어쓰거나 풀지 않았음
    const cvAfter = (await a.send('GET', at)).json;
    const findName = (sid: string, itemId: string, text: string) =>
      cvAfter.names.find((n: any) => n.studentId === sid && n.itemId === itemId && n.text === text);
    expect(findName(s1, 'q1', '노을').decision).toBe('');
    expect(findName(s1, 'q2', '노을과').decision).toBe('mask');
    expect(findName(s2, 'q1', '노을을').decision).toBe('');
  });

  it('A4: C06 이름 경고 문구에 어느 말인지·몇 번째 문장인지·누를 단추가 구체적으로 담김', async () => {
    const a = await open();
    const { json: created } = await a.send('POST', '/api/classes', { grade: 2, classNo: '8' });
    const at = `/api/classes/${created.id}`;
    const data = csv(
      row('91001', '강민준', {
        q1: '1년 동안 우유 당번을 맡아 정리함.',
        q2: '가로와 세로 길이를 재어 게시판 틀을 맞춤.',
      }),
      row('91002', '윤서연', { q1: '칠판을 매일 지움.' }),
    );
    const up = await a.send('POST', `${at}/responses?name=w.csv`, data, 'application/octet-stream');
    const s1 = up.json.summary.students[0].id as string;
    await a.send('POST', `${at}/drafts`, { studentIds: [s1] });
    await vi.waitFor(async () => {
      const { json } = await a.send('GET', `${at}/summary`);
      expect(json.summary.busy).toBe(0);
    }, { timeout: 5000, interval: 20 });

    // 2번째 문장에 「가로와」가 있는 글로 수정 → warn 문구에 낱말·문장 번호·단추 안내가 모두 들어감
    const edited = await a.send('PUT', `${at}/students/${s1}/draft`, {
      text: '1년 동안 우유 당번을 맡아 정리함. 가로와 세로의 길이로 게시판 틀을 맞춤.',
    });
    const warn = edited.json.student.draft.problems.find((p: any) => p.level === 'warn' && p.text.includes('가로와'));
    expect(warn).toBeTruthy();
    expect(warn.text).toBe('「가로와」가 사람 이름인지 확인해 주세요(2번째 문장). 이름이 아니면 「그대로 두기」를 누르세요.');
    expect(warn.nameItemId).toBe('q2');
    expect(warn.nameText).toBe('가로와');

    // 1번째 문장에 사람 자리 명단 밖 이름이 들어가면 block 문구에도 낱말·문장 번호가 들어가고 nameItemId는 주지 않음
    const blocked = await a.send('PUT', `${at}/students/${s1}/draft`, {
      text: '친구 연두와 함께 1년 동안 우유 당번을 맡아 정리함.',
    });
    const blk = blocked.json.student.draft.problems.find((p: any) => p.level === 'block' && p.text.includes('연두와'));
    expect(blk).toBeTruthy();
    expect(blk.text).toBe('「연두와」가 사람 이름으로 보입니다(1번째 문장). 사람 이름이면 초안에서 지워 주세요.');
    expect(blk.nameItemId).toBeUndefined();
  });
});
