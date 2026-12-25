// 학생부 작업실 스킬(skills/seteuk-studio) 시험: 합성 설문으로 한 학생 처음부터 끝까지.
// AI 답은 모의(claude -p를 부르지 않음). 학생 이름·학번이 요청·결과 어디에도 나가지 않는지 확인.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import * as XLSX from 'xlsx';
import { main, parseArgs, identityGuard } from '../../skills/seteuk-studio/scripts/studio';
import { AgentBridge, loadGuide, type AgentRequest } from '../../skills/seteuk-studio/scripts/agent';
import { demoState } from '../../src/app/demo';
import { LocalBridge, Roster, serve } from '../../skills/seteuk-studio/scripts/serve';
import { buildHtml } from '../../skills/seteuk-studio/scripts/publish';

const SKILL = resolve(__dirname, '../../skills/seteuk-studio');
const NAMES = ['김하늘', '이바다', '박구름'];
const IDS = ['10101', '10102', '10103'];
const Q = ['1. 이번 학기 가장 기억에 남는 실험은 무엇인가요?', '2. 그 실험에서 어떻게 했나요?', '3. 다음에 더 해 보고 싶은 것은?'];
const ANSWERS = [
  ['얼음이 녹는 시간을 재는 상태 변화 실험이 기억에 남는다', '이바다랑 모둠에서 온도를 1분마다 재서 표로 정리했고 예상과 달라서 온도계 위치를 바꿔 다시 쟀다', '다른 물질로도 녹는 시간을 비교해 보고 싶다'],
  ['산과 염기 중화 실험', '지시약 색이 바뀌는 걸 보고 친구에게 설명해 줬다', '생활 속 중화 반응을 더 찾아보고 싶다'],
  ['없음', '모르겠다', '없음'],
];

const D1 = '물질의 상태 변화 실험에서 얼음이 녹는 시간을 모둠원과 함께 측정하고 온도 변화를 표로 정리하여 보고서로 제출함.';
const D2 = '측정값이 예상과 다르게 나온 이유를 찾기 위해 실험 과정을 다시 살펴보고 온도계 위치를 바꾸어 다시 측정함.';

function surveyFile(dir: string): string {
  const aoa = [
    ['타임스탬프', '학번', '이름', ...Q],
    ...NAMES.map((n, i) => [`2026. 12. ${10 + i}. 오후 1:00:00`, IDS[i], n, ...ANSWERS[i]!]),
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '응답');
  const file = join(dir, 'survey.xlsx');
  writeFileSync(file, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer);
  return file;
}

/** 응답 형식(schema)으로 작업을 알아보고 모의 답을 만듦. 검수는 첫 번에 하나를 짚고 고친 뒤에는 통과 */
function mockAgent() {
  const seen: AgentRequest[] = [];
  let reviews = 0;
  const answer = async (req: AgentRequest): Promise<unknown> => {
    seen.push(req);
    const props = Object.keys((req.schema as { properties: Record<string, unknown> }).properties);
    if (props.includes('candidates')) {
      return {
        candidates: [
          { id: 1, name: '탐구심', description: '실험 결과를 다시 확인함', action: '재측정', criterion: '과정 점검', coreCompetency: '지식정보처리 역량', examples: [{ student: '학생 A', questionNo: 2, quote: '온도계 위치를 바꿔 다시 쟀다' }] },
          { id: 2, name: '협력', description: '모둠에서 함께 측정함', action: '함께 측정', criterion: '역할 분담', coreCompetency: '협력적 소통 역량', examples: [{ student: '학생 A', questionNo: 2, quote: '모둠에서 온도를 1분마다 재서' }] },
        ],
      };
    }
    if (props.includes('evidencedCompetencies')) {
      return {
        status: 'ok',
        evidencedCompetencies: [{ name: '탐구심', reason: '예상과 다른 값을 다시 측정함', questionNos: [2] }],
        selected: ['탐구심'],
        sentences: [
          { text: D1, questionNos: [1, 2], evidence: '온도를 1분마다 재서 표로 정리했고' },
          { text: D2, questionNos: [2], evidence: '온도계 위치를 바꿔 다시 쟀다' },
        ],
        insufficientReason: '',
        compliance: [],
      };
    }
    if (props.includes('violations')) {
      reviews++;
      return reviews === 1
        ? { violations: [], evidenceIssues: [{ quote: '모둠원과 함께 측정하고', type: 'exaggerated', reason: '함께 측정한 범위가 응답보다 넓음', suggestion: '모둠에서 측정하고' }] }
        : { violations: [], evidenceIssues: [] };
    }
    if (props.includes('polished')) {
      const before = req.user.match(/얼음이 녹는 시간을 모둠원과 함께 측정하고/) ? '모둠원과 함께 측정하고' : '';
      const polished = `${D1.replace('모둠원과 함께 측정하고', '모둠에서 측정하고')} ${D2}`;
      return { polished, changes: before ? [{ before, after: '모둠에서 측정하고', reason: '응답 범위에 맞춤' }] : [], factSuspects: [], unresolved: [] };
    }
    throw new Error('모르는 작업');
  };
  return { seen, answer };
}

const leaks = (text: string): number => [...NAMES, ...IDS].filter((x) => text.includes(x)).length;

describe('학생부 작업실 스킬', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'seteuk-skill-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('인자: 학생 범위는 하나만, 기본 활동 없음', () => {
    const o = parseArgs(['--survey', 'a.xlsx', '--out', 'o', '--title', '통합과학', '--school', 'high', '--random', '3', '--seed', '7']);
    expect(o).toMatchObject({ random: 3, seed: 7, rows: null, all: false, activities: [], agent: 'claude' });
    expect(() => parseArgs(['--survey', 'a.xlsx', '--out', 'o', '--title', 'x', '--rows', '1', '--all'])).toThrow(/사용법/);
    expect(() => parseArgs(['--survey', 'a.xlsx', '--out', 'o', '--title', 'x'])).toThrow(/사용법/);
  });

  it('48-9: 학교급(--school)이 없거나 모르는 값이면 짐작하지 않고 멈춤, 중·고 말을 받음', () => {
    const base = ['--survey', 'a.xlsx', '--out', 'o', '--title', '수학', '--rows', '1'];
    expect(() => parseArgs(base)).toThrow(/학교급을 정해 주세요/);
    expect(() => parseArgs([...base, '--school', '초등학교'])).toThrow(/학교급을 정해 주세요/);
    expect(parseArgs([...base, '--school', 'middle']).school).toBe('middle');
    expect(parseArgs([...base, '--school', '중학교']).school).toBe('middle');
    expect(parseArgs([...base, '--school', '고']).school).toBe('high');
  });

  it('48-9: 중학교로 돌리면 모든 요청이 중학교 기재요령으로 시작하고 고등학교 발췌는 들어가지 않음', async () => {
    const file = surveyFile(dir);
    const agent = mockAgent();
    const res = await main(SKILL, ['--survey', file, '--out', join(dir, 'outm'), '--title', '과학', '--school', 'middle', '--rows', '1'], { answerer: agent.answer });
    expect(res.status).toBe('done');
    expect(res.school).toBe('middle');
    expect((res.guide as { drift: string[] }).drift).toEqual([]);
    expect(agent.seen.length).toBeGreaterThan(0);
    for (const r of agent.seen) {
      expect(r.system.startsWith('# 학교생활기록부 기재요령 발췌(중학교)')).toBe(true);
      expect(r.system).not.toContain('기재요령(고등학교) 발췌');
    }
    // 고등학교로 돌리면 고등학교 발췌로 시작함
    const hi = mockAgent();
    await main(SKILL, ['--survey', file, '--out', join(dir, 'outh'), '--title', '과학', '--school', 'high', '--rows', '1'], { answerer: hi.answer });
    expect(hi.seen.every((r) => r.system.startsWith('# 2026학년도 학교생활기록부 기재요령(고등학교) 발췌'))).toBe(true);
  });

  it('합성 설문 한 명: 초안 → 검수 → 자동 수정 → 재검수 → 엑셀·HTML, 이름·학번 0건', async () => {
    const file = surveyFile(dir);
    const out = join(dir, 'out');
    const agent = mockAgent();
    const res = await main(SKILL, ['--survey', file, '--out', out, '--title', '통합과학', '--school', 'high', '--rows', '1', '--activities', '보고서 제출'], { answerer: agent.answer, now: new Date(2026, 11, 19) });
    expect(res.status).toBe('done');
    // 48-24: 다시 만든 생성물과 앱이 보낸 지시문·답변 형식이 같음(개수 제약을 빼고 보내는 것도 같게 봄)
    expect(res.guide).toMatchObject({ intact: true, drift: [] });
    const tasks = (res.agent as { byTask: Record<string, number> }).byTask;
    expect(Object.keys(tasks).sort()).toEqual(['draft', 'keywords', 'polish', 'review']);
    expect(tasks.review).toBeGreaterThanOrEqual(2);
    // 앱이 고른 모델 그대로(초안 Opus, 나머지 Sonnet)
    const models = new Map(agent.seen.map((r) => [r.task, r.model]));
    expect(models.get('draft')).toBe('claude-opus-5-5');
    expect(models.get('review')).toBe('claude-sonnet-5-5');
    expect(models.get('keywords')).toBe('claude-sonnet-5-5');
    // 보낸 요청에 이름·학번이 없음(본문 속 친구 이름도 가림)
    for (const r of agent.seen) expect(leaks(r.system + r.user)).toBe(0);
    expect(agent.seen.some((r) => r.user.includes('얼음이 녹는 시간'))).toBe(true);
    // 4회차 규칙이 스킬에서도 쓰임: 초안 요청에 수단 계획(순위)과 분량 허용 범위가 들어감
    const draftReq = agent.seen.find((r) => r.task === 'draft')!;
    // 접수42·43 남은 위험 1(공격대장 결정 (가)): 이 학생 답에는 보고서 이야기가 없으므로 「꼭 하나」가 아니라 「쓰지 않아도 됨」
    expect(draftReq.user).toContain('## 수단 계획(순위 규칙)\n- 1순위(쓰지 않아도 됨): 보고서 제출');
    expect(draftReq.system).not.toContain('체크된 활동이 하나도 들어가지 않은 초안은 받지 않는다');
    expect(draftReq.system).toMatch(/허용 범위 \d+~\d+바이트/);
    // 48-13 다시 고침: 분량이 모자라면 같은 장면을 늘리지 않고, 응답에 있는데 아직 쓰지 않은 장면을 더 담음
    expect(draftReq.system).not.toContain('장면마다 두 문장까지');
    expect(draftReq.system).toContain('아직 쓰지 않은 장면');
    expect(draftReq.system).toContain('이미 쓴 장면을 다시 풀어 쓰거나 평가 말을 덧붙여 늘리지 않는다');
    expect(draftReq.system).toContain('더 담을 장면이 없으면 하한보다 짧아도 그대로 둔다');
    expect(draftReq.system).toContain('응답이 적으면 적게 쓰고, 분량을 채우려고 지어내지 않는다');
    // 코덱스 검토: 이어 쓴 문장에도 새 근거가 있어야 하고 되풀이로 채우지 않음
    expect(draftReq.system).toContain('같은 말을 되풀이해 분량을 채우지 않는다');

    const rows = res.rows as { no: number; status: string; autoFixed: number }[];
    expect(rows).toHaveLength(1);
    expect(rows[0]!.no).toBe(1);
    expect(rows[0]!.autoFixed).toBeGreaterThan(0);
    const html = readFileSync(join(out, 'result.html'), 'utf8');
    expect(html).toContain('모둠에서 측정하고');
    expect(html).toContain('응답 1번');
    expect(html).toContain('textarea data-row="1"');
    const wb = XLSX.read(readFileSync(join(out, 'result.xlsx')));
    expect(wb.SheetNames).toEqual(['통합과학', '검수']);
    const sheet = XLSX.utils.sheet_to_json<string[]>(wb.Sheets['통합과학']!, { header: 1 });
    expect(sheet[0]![0]).toBe('응답 번호');
    expect(sheet[1]![0]).toBe('1');
    expect(String(sheet[1]![2])).toContain('모둠에서 측정하고');
    // 48-13: 두 문장 초안은 하한(675바이트)에 못 미치므로 「분량 부족」을 따로 표시(검수 시트 칸, HTML 표)
    const check = XLSX.utils.sheet_to_json<string[]>(wb.Sheets['검수']!, { header: 1 });
    expect(check[0]![3]).toBe('분량');
    expect(check[1]![3]).toBe('분량 부족');
    expect(html).toContain('<span class="state short">분량 부족</span>');
    expect(html).toContain('앱과 같음');
    // 결과 폴더 전체(받은 답 보관 포함)에 이름·학번 0건
    const all = [join(out, 'result.html'), ...readdirSync(join(out, '.answers')).map((f) => join(out, '.answers', f))];
    const csv = wb.SheetNames.map((n) => XLSX.utils.sheet_to_csv(wb.Sheets[n]!)).join('\n');
    expect(all.reduce((n, f) => n + leaks(readFileSync(f, 'utf8')), 0) + leaks(csv)).toBe(0);
    // 이미 결과가 있는 폴더에는 다시 쓰지 않음
    await expect(main(SKILL, ['--survey', file, '--out', out, '--title', '통합과학', '--school', 'high', '--rows', '1'], { answerer: agent.answer })).rejects.toThrow(/이미 결과/);
  });

  it('answers 방식: 요청 파일을 남기고 멈춤 → 답을 쓰고 다시 돌리면 이어서 끝까지', async () => {
    const file = surveyFile(dir);
    const out = join(dir, 'out2');
    const agent = mockAgent();
    const args = ['--survey', file, '--out', out, '--title', '통합과학', '--school', 'high', '--rows', '1', '--agent', 'answers'];
    let res: Record<string, unknown> = {};
    for (let i = 0; i < 20; i++) {
      res = await main(SKILL, args);
      if (res.status !== 'need-answers') break;
      for (const p of res.pending as { request: string; answer: string }[]) {
        const req = JSON.parse(readFileSync(join(out, p.request), 'utf8')) as AgentRequest;
        expect(leaks(req.system + req.user)).toBe(0);
        writeFileSync(join(out, p.answer), JSON.stringify(await agent.answer(req)));
      }
    }
    expect(res.status).toBe('done');
    expect(existsSync(join(out, 'result.xlsx'))).toBe(true);
    expect((res.agent as { cached: number }).cached).toBeGreaterThan(0);
  });

  it('근거 부족 학생은 AI를 부르지 않고 근거 부족으로 남김', async () => {
    const file = surveyFile(dir);
    const agent = mockAgent();
    const out = join(dir, 'out3');
    const res = await main(SKILL, ['--survey', file, '--out', out, '--title', '통합과학', '--school', 'high', '--rows', '3'], { answerer: agent.answer });
    expect((res.rows as { status: string }[])[0]!.status).toBe('근거 부족');
    expect(agent.seen).toHaveLength(0);
    // 초안이 없어도 결과 엑셀에 빈 행과 사유가 남고, 결과 화면에도 사유가 보임
    const wb = XLSX.read(readFileSync(join(out, 'result.xlsx')));
    const sheet = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['통합과학']!, { header: 1 });
    expect(sheet).toHaveLength(2);
    expect(sheet[1]![0]).toBe('3');
    expect(sheet[1]![2] ?? '').toBe('');
    expect(String(sheet[1]![4])).toContain('「없음·모름」 답');
    const rev = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['검수']!, { header: 1 });
    expect(rev[1]![5]).toBe(sheet[1]![4]);
    expect(readFileSync(join(out, 'result.html'), 'utf8')).toContain('초안 없음: 「없음·모름」 답');
  });

  it('결과 엑셀: 초안 있는 학생과 근거 부족 학생이 함께 있어도 모든 응답 번호 행이 남고 줄바꿈 스타일이 들어감', async () => {
    const file = surveyFile(dir);
    const out = join(dir, 'out4');
    const agent = mockAgent();
    const res = await main(SKILL, ['--survey', file, '--out', out, '--title', '통합과학', '--school', 'high', '--rows', '1,3'], { answerer: agent.answer, now: new Date(2026, 11, 24) });
    expect(res.status).toBe('done');
    const bytes = readFileSync(join(out, 'result.xlsx'));
    const wb = XLSX.read(bytes);
    const sheet = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['통합과학']!, { header: 1 });
    expect(sheet).toHaveLength(3);
    expect(sheet.slice(1).map((r) => r[0])).toEqual(['1', '3']);
    expect(String(sheet[1]![2])).toContain('모둠에서 측정하고');
    expect(sheet[2]![2] ?? '').toBe('');
    expect(String(sheet[2]![4])).toContain('「없음·모름」 답');
    const cfb = XLSX.CFB.read(new Uint8Array(bytes), { type: 'array' });
    const xml = (path: string): string => {
      const i = cfb.FullPaths.findIndex((p: string) => String(p).replace(/^Root Entry\/?/, '') === path);
      return new TextDecoder().decode(cfb.FileIndex[i].content);
    };
    expect(xml('xl/styles.xml')).toContain('wrapText="1"');
    expect(xml('xl/worksheets/sheet1.xml')).toMatch(/<c r="C2"[^>]*\bs="1"/);
    const html = readFileSync(join(out, 'result.html'), 'utf8');
    expect(html).toContain('모든 학생 공통 활동: 없음(학생이 고른 활동은 각 초안에 들어 있음)');
  });

  it('결과 폴더는 앱 저장소 안에 둘 수 없음', async () => {
    const file = surveyFile(dir);
    await expect(main(SKILL, ['--survey', file, '--out', join(SKILL, 'tmp-out'), '--title', '통합과학', '--school', 'high', '--rows', '1'])).rejects.toThrow(/저장소 밖/);
    expect(existsSync(join(SKILL, 'tmp-out'))).toBe(false);
  });

  it('식별 정보 검사기: 공백을 끼워도 찾고, 결과 글에서는 ○○로 가림', () => {
    const g = identityGuard([...NAMES, ...IDS, '']);
    expect(g.hits('김 하늘이 발표함')).toBe(1);
    expect(() => g.check('학번 10102')).toThrow(/식별 정보/);
    expect(g.redact('이바다와 함께').text).toBe('○○와 함께');
  });

  it.each([
    ['이름', 'system', [...NAMES[0]!].join(' ')],
    ['학번', 'user', [...IDS[0]!].join('\u200b')],
    ['전화번호', 'user', '010-0000-0000'],
    ['전자우편', 'system', 'example@example.invalid'],
  ])('화면 없이 돌리기에서도 %s 발견 시 호출·파일 저장 전에 멈춘다', async (_, field, value) => {
    const guard = identityGuard([...NAMES, ...IDS]);
    let calls = 0;
    const bridge = new AgentBridge(dir, loadGuide(SKILL), guard.check.bind(guard), async () => {
      calls++;
      return {};
    });
    const request = (system: string, user: string) => bridge.fetch('/api/ai', {
      body: JSON.stringify({
        model: 'test', system: [{ text: system }], messages: [{ content: [{ text: user }] }],
        output_config: { format: { schema: { type: 'object' } } },
      }),
    });
    const response = await request(field === 'system' ? value : '검수', field === 'user' ? value : '학생 A');
    expect(response.status).toBe(400);
    expect(bridge.failure?.message).toContain('식별 정보');
    expect((await response.text()).includes(value)).toBe(false);
    expect((await request('검수', '학생 A')).status).toBe(400);
    expect(calls).toBe(0);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('HTML: 글은 모두 이스케이프하고 외부 연결을 막는 보안 정책을 씀', () => {
    const html = buildHtml({
      title: '<b>과학</b>', date: new Date(2026, 11, 19), limit: 1500, target: 1500, common: false, activities: [],
      guide: { commit: 'abc1234', generatedAt: '2026-12-19', intact: true, drift: [] },
      results: [{ no: 2, status: '검수 통과', draft: '<script>alert(1)</script>', bytes: 10, autoFixed: 0, rounds: 0, calls: 3, checks: [], fixes: [], activities: [], answers: [], note: '' }],
    });
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;b&gt;과학');
    expect(html).toMatch(/default-src 'none'/);
  });

  it('C3: 화면 없이 돌리기 결과 HTML에 「이름인지 확인 / 보통 낱말」 확인 길과 CSP 해시가 들어가며 학생 실명은 노출되지 않음', () => {
    const html = buildHtml({
      title: '국어', date: new Date(2026, 11, 25), limit: 1500, target: 1500, common: true, activities: [],
      guide: { commit: 'abc1234', generatedAt: '2026-12-25', intact: true, drift: [] },
      results: [{
        no: 4,
        status: '선생님 확인 1건',
        draft: '표○○와 지역 말의 차이를 정리하여 발표함.',
        bytes: 60,
        autoFixed: 0,
        rounds: 0,
        calls: 2,
        checks: ['사람 이름인지 확인: 「표○○」(1번째 문장) — 사람 이름이면 그 자리를 지워 주세요. 흔한 낱말이면 「보통 낱말」을 누르면 원래 말로 돌아옵니다.'],
        fixes: [],
        activities: [],
        answers: [],
        note: '',
      }],
    });
    expect(html).toContain('이름인지 확인 (보통 낱말 지정)');
    expect(html).toContain('data-plain-row="4" data-plain-mask="표○○"');
    expect(html).toContain('보통 낱말로 코멘트에 넣기');
    expect(html).toContain('--notes');
    // 인라인 스크립트 SHA-256이 CSP와 정확히 일치함
    const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1]!;
    const expectedHash = createHash('sha256').update(script, 'utf8').digest('base64');
    expect(html).toContain(`script-src 'sha256-${expectedHash}'`);
    expect(leaks(html)).toBe(0);
  });
});

describe('화면 연결부의 개인정보 보호', () => {
  it('전송 대기 중에 등록된 학번도 호출 직전에 차단한다', async () => {
    const roster = new Roster();
    const register = (studentId: string) => roster.add([{ detected: { students: [{ studentId }] } }]);
    register('99001');
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let calls = 0;
    const bridge = new LocalBridge({
      roster, parallel: 1,
      adapter: { name: 'claude', async run() { calls++; await gate; return '{}'; } },
    });
    const ask = (content: string) => bridge.handle(JSON.stringify({
      model: 'test', messages: [{ role: 'user', content }],
      output_config: { format: { schema: { type: 'object' } } },
    }));
    const first = ask('학생 A');
    const queued = ask('99002');
    // 두 요청이 모두 검사와 자리 신청을 마친 뒤 새 명부가 도착한다.
    await new Promise<void>(resolve => setImmediate(resolve));
    register('99002');
    release();
    await first;
    expect((await queued)[0]).toBe(400);
    expect(calls).toBe(1);
    expect(bridge.stopped).toBe(true);
  });

  // 실제 로그인·모델 호출 없이 브라우저에서 서버로 가는 두 요청을 그대로 보낸다.
  it.each(['이름', '학번', '연락처'])('%s가 있으면 도구로 보내지 않고 이후 요청도 차단한다', async kind => {
    const { subj, club } = demoState().works;
    const surveys = [subj.survey!, club.survey!].map(({ table, detected }) => ({ table, detected }));
    const name = surveys[0]!.detected.students[0]!.name;
    const id = surveys[1]!.detected.students[0]!.studentId;
    const contact = 'example@example.invalid';
    const logs: string[] = [];
    const sent: string[] = [];
    // 실제 빌드의 첫 스크립트에도 반복문 비교 연산자(<)가 있다.
    const original = 'if (1 < 2) { const policy = "connect-src https://example.invalid"; }';
    const hash = createHash('sha256').update(original).digest('base64');
    const app = await serve(['--port', '0'], {
      rosterWaitMs: 0,
      build: async () => `<meta http-equiv="Content-Security-Policy" content="script-src 'sha256-${hash}'"><script>${original}</script>`,
      pick: async () => ({
        name: 'claude',
        async run(input) { sent.push(JSON.stringify(input)); return '{"ok":true}'; },
      }),
      log: line => logs.push(line),
    });
    try {
      expect(app.server.address()).toMatchObject({ address: '127.0.0.1' });
      const origin = new URL(app.url).origin;
      expect(origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      const page = await (await fetch(app.url, { redirect: 'error' })).text();
      expect(page).not.toContain('example.invalid');
      const boot = /<script>([\s\S]*?)<\/script>/.exec(page)![1]!;
      expect(page).toContain(`'sha256-${createHash('sha256').update(boot).digest('base64')}'`);
      const policy = /connect-src ([^";]+)/.exec(page)?.[1]?.trim().split(/\s+/);
      expect(policy).toContain("'self'");
      expect(policy).toContain('https://forms.googleapis.com');
      expect(policy).toContain('https://sheets.googleapis.com');
      expect(policy?.every(token => token === "'self'" || token === 'https://127.0.0.1' || token === 'https://forms.googleapis.com' || token === 'https://sheets.googleapis.com')).toBe(true);
      expect(page).toContain('/api/roster');
      expect(page).toContain('/api/ai');
      const post = (path: string, data: unknown, from = origin) => fetch(origin + path, {
        method: 'POST', redirect: 'error', headers: { origin: from, 'content-type': 'application/json' },
        body: JSON.stringify(data),
      });
      const ask = (user: string, system = '검수') => post('/api/ai/v1/messages', {
        model: 'claude-sonnet-5-5', system: [{ text: system }], messages: [{ role: 'user', content: [{ text: user }] }],
        output_config: { format: { schema: { type: 'object' } } },
      });
      expect((await post('/api/roster', { surveys }, 'https://example.invalid')).status).toBe(403);
      expect((await ask('학생 A')).ok).toBe(false);
      expect(sent).toHaveLength(0);
      const registered = await post('/api/roster', { surveys });
      expect(registered.ok).toBe(true);
      const ack = await registered.text();
      expect((await ask('학생 A')).ok).toBe(true);
      expect(sent).toHaveLength(1);
      const blocked = kind === '이름' ? await ask('학생 A', [...name].join(' '))
        : await ask(kind === '학번' ? [...id].join('\u200b') : contact);
      expect(blocked.status).toBe(400);
      expect((await ask('학생 B')).ok).toBe(false);
      expect(sent).toHaveLength(1);
      const output = [ack, await blocked.text(), ...logs, ...sent].join('\n');
      expect([name, id, contact].some(v => output.includes(v))).toBe(false);
    } finally {
      await new Promise<void>(done => app.server.close(() => done()));
    }
  });
});
