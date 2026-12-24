/**
 * 학생부 작업실 스킬 실행기 본체. 앱 코드(src)를 그대로 불러 앱과 같은 순서로 돈다:
 * 설문 읽기 → 학번·이름 가림 → 역량 후보 → 학생별 runDraft(초안 → 코드 검사 → 검수 → 자동 수정 순환) → 내보내기.
 * AI 호출은 앱의 실제 연결(makeRealAi)이 만든 요청을 AgentBridge가 가로채 에이전트에게 넘긴다(키 없음).
 * 출력·결과 파일에는 학생 이름·학번을 쓰지 않는다(응답 번호만).
 */
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { detectSurvey, parseSurveyFile, shouldSkipDraft } from '../../../src/survey';
import { emptyState, setInitial, setMemoryOnly, student } from '../../../src/app/store';
import { setMock, setRealAi } from '../../../src/app/ai';
import { makePolishRunner, makeRealAi } from '../../../src/app/realAi';
import { addKey, clearKeys } from '../../../src/app/keyStore';
import { aiInputs, rankedNames } from '../../../src/app/screens/cup.logic';
import {
  BATCH_PARALLEL, aiQuestions, aiStudents, checkedActivities, fidelityOf, limitBytes, maskQuestions, reviewSummary,
  runDraft, setPolishRunner, targetBytes,
} from '../../../src/app/workLogic';
import { niceBytes } from '../../../src/rules/check';
import { AgentBridge, StudioError, claudeAnswerer, loadGuide, type Answerer } from './agent';
import { publish, type StudentResult } from './publish';

export { StudioError };

export interface Options {
  survey: string;
  out: string;
  title: string;
  /** 학교급(48-9): 기재요령 발췌·교육과정 범위가 갈리므로 반드시 정함 */
  school: 'middle' | 'high' | '';
  common: boolean;
  rows: number[] | null;
  random: number | null;
  seed: number;
  all: boolean;
  activities: string[];
  agent: 'claude' | 'answers';
  parallel: number;
  notes: string | null;
}

const USAGE = [
  '사용법: node skills/seteuk-studio/scripts/run.mjs --survey 설문.xlsx --out 결과폴더 --title 과목명 --school middle|high',
  '        (--rows 3,7 | --random 5 [--seed 1234] | --all) [--common] [--activities "발표,보고서 제출"]',
  '        [--agent claude|answers] [--parallel 3] [--notes comments.json]',
].join('\n');

/** --school 값으로 받는 말 */
const SCHOOL_WORDS: Record<string, 'middle' | 'high'> = {
  middle: 'middle', '중': 'middle', '중학교': 'middle',
  high: 'high', '고': 'high', '고등학교': 'high',
};
const NO_SCHOOL = '학교급을 정해 주세요: --school middle(중학교) 또는 --school high(고등학교). 학교급에 따라 기재요령과 교육과정 범위가 달라서, 정하지 않으면 작성하지 않고 멈춥니다.';

export function parseArgs(argv: string[]): Options {
  const o: Options = {
    survey: '', out: '', title: '', school: '', common: false, rows: null, random: null, seed: 1, all: false,
    activities: [], agent: 'claude', parallel: BATCH_PARALLEL, notes: null,
  };
  const num = (v: string | undefined, min: number): number => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < min) throw new StudioError(USAGE);
    return n;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const v = (): string => {
      const x = argv[++i];
      if (x === undefined) throw new StudioError(USAGE);
      return x;
    };
    if (a === '--survey') o.survey = v();
    else if (a === '--out') o.out = v();
    else if (a === '--title') o.title = v().trim();
    else if (a === '--school') {
      const x = v().trim();
      const level = SCHOOL_WORDS[x];
      if (!level) throw new StudioError(NO_SCHOOL);
      o.school = level;
    } else if (a === '--common') o.common = true;
    else if (a === '--rows') {
      const s = v();
      if (!/^[1-9]\d*(,[1-9]\d*)*$/.test(s)) throw new StudioError(USAGE);
      o.rows = [...new Set(s.split(',').map(Number))];
    } else if (a === '--random') o.random = num(v(), 1);
    else if (a === '--seed') o.seed = num(v(), 0);
    else if (a === '--all') o.all = true;
    else if (a === '--activities') o.activities = [...new Set(v().split(',').map((x) => x.trim()).filter(Boolean))];
    else if (a === '--agent') {
      const x = v();
      if (x !== 'claude' && x !== 'answers') throw new StudioError(USAGE);
      o.agent = x;
    } else if (a === '--parallel') o.parallel = Math.min(num(v(), 1), 6);
    else if (a === '--notes') o.notes = v();
    else throw new StudioError(USAGE);
  }
  const picks = [o.rows, o.random, o.all || null].filter((x) => x !== null).length;
  if (!o.survey || !o.out || !o.title || (picks !== 1 && !(picks === 0 && o.notes))) throw new StudioError(USAGE);
  // 48-9: 학교급을 모르고 돌리면 중학교 작업에 고등학교 기재요령이 들어감. 짐작하지 않고 멈춤
  if (!o.school) throw new StudioError(NO_SCHOOL);
  return o;
}

/** 씨앗 고정 난수(mulberry32, 시험 1~3회차와 같음) */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 결과 폴더: 앱 저장소 밖, 본인만 읽는 새 폴더(이미 있으면 비공개여야 하고 결과가 없어야 함) */
function prepareOut(skill: string, out: string): string {
  const root = realpathSync(resolve(skill, '../..'));
  const abs = resolve(out);
  if (!existsSync(dirname(abs))) throw new StudioError('결과 폴더의 상위 폴더가 없습니다.');
  const dest = join(realpathSync(dirname(abs)), abs.split(sep).pop()!);
  if (dest === root || dest.startsWith(root + sep)) throw new StudioError('결과 폴더는 앱 저장소 밖에 두세요.');
  for (const d of [dest, join(dest, '.answers')]) {
    if (!existsSync(d)) mkdirSync(d, { mode: 0o700 });
    const info = lstatSync(d);
    if (!info.isDirectory() || (process.platform !== 'win32' && info.mode & 0o077)) {
      throw new StudioError('결과 폴더는 본인만 읽을 수 있는 폴더(권한 700)여야 합니다.');
    }
  }
  if (['result.html', 'result.xlsx'].some((f) => existsSync(join(dest, f)))) {
    throw new StudioError('결과 폴더에 이미 결과가 있습니다. 새 폴더를 지정하세요(.answers만 옮기면 받은 답을 다시 씁니다).');
  }
  return dest;
}

/** 이름·학번 검사기(공백·보이지 않는 글자를 빼고 비교, 2자 이상만) */
export function identityGuard(ids: string[]) {
  const compact = (s: string): string => s.normalize('NFKC').replace(/[\s​-‍﻿]/g, '');
  const list = [...new Set(ids.map(compact).filter((x) => x.length >= 2))].sort((a, b) => b.length - a.length);
  const contact = /[\w.+-]+@[\w-]+(\.[\w-]+)+|01[016789]-?\d{3,4}-?\d{4}/i;
  return {
    size: list.length,
    hits(text: string): number {
      const t = compact(text);
      return list.filter((x) => t.includes(x)).length + (contact.test(text) ? 1 : 0);
    },
    check(text: string): void {
      if (this.hits(text)) throw new StudioError('보낼 글에서 학생 식별 정보가 감지되어 보내지 않고 멈췄습니다.');
    },
    /** 결과 글에서 이름·학번을 ○○로 바꿈(바꾼 수를 셈) */
    redact(text: string): { text: string; count: number } {
      let count = 0;
      let outText = text;
      for (const x of list) {
        const parts = outText.split(x);
        count += parts.length - 1;
        outText = parts.join('○○');
      }
      return { text: outText, count };
    },
  };
}

export interface RunDeps {
  /** 시험용: claude -p 대신 쓸 답 만들기 */
  answerer?: Answerer;
  /** 시험용: 오늘 날짜 */
  now?: Date;
}

export async function main(skill: string, argv: string[], deps: RunDeps = {}): Promise<Record<string, unknown>> {
  const o = parseArgs(argv);
  const guide = loadGuide(skill);
  const out = prepareOut(skill, o.out);
  const answersDir = join(out, '.answers');

  let buf: Buffer;
  try {
    buf = readFileSync(o.survey);
  } catch {
    throw new StudioError('설문 파일을 읽지 못했습니다.');
  }
  const table = parseSurveyFile(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
  const detected = detectSurvey(table);
  if (detected.missingIdentity) throw new StudioError('학번·이름 칸을 찾지 못해 가림을 할 수 없습니다. 요청을 만들지 않았습니다.');
  if (!detected.questions.length) throw new StudioError('설문 문항을 찾지 못했습니다.');
  const roster = [...detected.students, ...(detected.duplicates ?? []).flatMap((g) => g.candidates)];
  const guard = identityGuard(roster.flatMap((s) => [s.name, s.studentId]));

  // 앱 상태: 가림 켬(emptyState(true)), 메모리에만 둠
  setMemoryOnly(true);
  const state = emptyState(true);
  const w = state.works.subj;
  w.survey = { fileName: 'survey.xlsx', table, detected, useQuestions: detected.questions.map((q) => q.no), title: o.title, common: o.common, firstSemester: '', level: o.school || undefined };
  if (o.activities.length) {
    w.activities = [...o.activities];
    w.commonActivities = [...o.activities];
  }
  if (!w.mask) throw new StudioError('가림이 꺼져 있습니다.');
  setInitial(state);

  // 선생님 코멘트(결과 HTML에서 내려받은 파일): 해당 학생의 「다시 만들기」 지시로 넣음
  const notes = new Map<number, string>();
  if (o.notes) {
    try {
      const j = JSON.parse(readFileSync(o.notes, 'utf8')) as { rows?: Record<string, unknown> };
      for (const [k, v] of Object.entries(j.rows ?? {})) {
        if (/^[1-9]\d*$/.test(k) && typeof v === 'string' && v.trim()) notes.set(Number(k), v.trim().slice(0, 1000));
      }
    } catch {
      throw new StudioError('코멘트 파일(--notes)을 읽지 못했습니다.');
    }
  }

  const all = detected.students.map((s) => s.row);
  const eligible = detected.students.filter((s) => !shouldSkipDraft(fidelityOf(w, s))).map((s) => s.row);
  let selected: number[];
  if (o.rows) selected = o.rows.map((n) => n - 1);
  else if (o.all) selected = [...all];
  else if (o.random) {
    const left = [...eligible];
    const r = rng(o.seed);
    selected = [];
    while (selected.length < o.random && left.length) selected.push(left.splice(Math.floor(r() * left.length), 1)[0]!);
  } else selected = [...notes.keys()].map((n) => n - 1);
  if (!selected.length || selected.some((r) => !all.includes(r))) {
    throw new StudioError(`응답 번호는 1~${table.rows.length} 중 학생 응답이 있는 줄이어야 합니다(같은 학번 중복 제출은 마지막 응답만 남음).`);
  }
  selected.sort((a, b) => a - b);
  for (const [n, text] of notes) if (all.includes(n - 1)) student(w, n - 1).instruction = text;

  // AI 연결: 앱의 실제 연결 + 가짜 fetch. 키 목록에는 자리표시만 넣음(실제 키 아님, 밖으로 나가지 않음)
  const bridge = new AgentBridge(answersDir, guide, (t) => guard.check(t), o.agent === 'answers' ? null : deps.answerer ?? claudeAnswerer(), o.parallel + 1);
  const aiDeps = { fetch: bridge.fetch as typeof fetch, sleep: async () => {} };
  clearKeys();
  addKey({ name: '에이전트', value: 'local-agent-placeholder-not-a-key', kind: 'anthropic' });
  setMock(false);
  const impl = makeRealAi(aiDeps);
  setPolishRunner(makePolishRunner(aiDeps));

  // 역량 후보: 앱의 역량 월드컵 화면과 같은 입력(전체 학생, 가림). 월드컵 대신 후보 순서를 그대로 순위로 씀
  let order: string[] = [];
  let candidates: { name: string; core: string }[] = [];
  const willDraft = selected.filter((r) => eligible.includes(r));
  if (willDraft.length) {
    const { questions, students } = aiInputs(w);
    try {
      const cands = await impl.keywords({ kind: 'subj', questions: maskQuestions(w, questions), students });
      candidates = cands.map((c) => ({ name: c.name, core: c.core }));
      order = rankedNames(cands, cands.map((_, i) => i));
    } catch {
      // 아래에서 bridge 상태로 판단
    }
  }
  const stop = (): Record<string, unknown> | null => {
    if (bridge.failure) throw bridge.failure;
    if (bridge.pending.length) {
      return {
        status: 'need-answers',
        message: `.answers 폴더의 *.request.json ${bridge.pending.length}건에 답(같은 이름의 .json)을 쓰고 같은 명령을 다시 실행하세요.`,
        pending: bridge.pending.map((p) => ({ request: `.answers/${p.key}.request.json`, answer: `.answers/${p.key}.json`, task: p.task, model: p.model })),
      };
    }
    return null;
  };
  if (willDraft.length && !order.length) {
    const s = stop();
    if (s) return s;
    throw new StudioError('역량 후보를 받지 못했습니다.');
  }
  setRealAi({ ...impl, draft: (a) => impl.draft({ ...a, order: a.order.length ? a.order : order }) });

  // 학생별 초안: 앱의 전체 초안처럼 동시에 몇 명씩
  let next = 0;
  let halted = false;
  const worker = async (): Promise<void> => {
    while (!halted && next < selected.length) {
      const row = selected[next++]!;
      try {
        if (!(await runDraft('subj', w, row))) halted = true;
      } catch {
        student(w, row).status = '오류';
      }
      if (bridge.failure) halted = true;
    }
  };
  await Promise.all(Array.from({ length: Math.min(o.parallel, selected.length) }, worker));
  const s = stop();
  if (s) return s;

  // 결과(응답 번호만, 이름·학번은 ○○로 바꾸고 센다)
  const limit = limitBytes('subj', w);
  const target = targetBytes('subj', w);
  const aiQ = aiQuestions(w);
  const masked = aiStudents(w);
  let redacted = 0;
  const clean = (t: string): string => {
    const r = guard.redact(t);
    redacted += r.count;
    return r.text;
  };
  const FLAG_LABEL: Record<string, string> = {
    '빈 답': '비어 있는 답',
    없음류: '「없음·모름」 답',
    '짧은 답': '너무 짧은 답',
    '의미 없는 답': '자음·기호만 쓴 답',
    '문항 무관 답': '질문과 어긋난 답',
    반복: '같은 답 반복',
  };
  /** 초안을 만들지 않은 사유(앱 작업 표와 같은 말). 기록된 이유가 먼저, 없으면 응답 충실도 깃발 */
  const thinReason = (row: number): string => {
    const st = student(w, row);
    const saved = (st.draftWarnings ?? []).map((x) => x.trim()).filter(Boolean).join(' ');
    if (saved) return saved;
    const src = detected.students.find((s) => s.row === row);
    const kinds = src ? [...new Set(fidelityOf(w, src).flags.map((f) => FLAG_LABEL[f.kind] ?? f.kind))] : [];
    if (kinds.length) return `${kinds.join(', ')} 때문에 초안을 쓰지 않았습니다.`;
    const err = st.error?.trim();
    if (err) return err;
    return '초안을 쓰지 못한 자세한 이유가 기록되어 있지 않습니다.';
  };
  const results: StudentResult[] = selected.map((row) => {
    const st = student(w, row);
    const sum = reviewSummary('subj', w, row, false);
    const meta = st.polishMeta;
    const d = guard.redact(st.draft);
    redacted += d.count;
    const checks = sum.items.map((i) => clean(i.quote ? `「${i.quote}」 ${i.reason}` : i.reason));
    if (d.count) checks.unshift('초안에 학생 이름·학번으로 보이는 말이 있어 ○○로 가렸습니다. 원문을 확인하세요.');
    const status = st.status === '근거 부족' ? '근거 부족'
      : !st.draft.trim() ? (st.status === '오류' || st.error ? '오류' : '작성 안 됨')
        : sum.state === 'pass' && !d.count ? '검수 통과' : sum.state === 'wait' ? '검수 대기' : `선생님 확인 ${checks.length}건`;
    const reason = st.status === '근거 부족' ? clean(thinReason(row))
      : !st.draft.trim() && st.error ? clean(st.error.trim()) : '';
    const ans = masked.get(row)?.answers ?? {};
    return {
      no: row + 1,
      status,
      draft: d.text,
      bytes: niceBytes(st.draft),
      short: !!sum.short,
      autoFixed: sum.autoFixed,
      rounds: meta?.rounds ?? 0,
      calls: meta?.callsUsed ?? 0,
      checks,
      fixes: (meta?.fixLog ?? []).map((f) => ({
        reasons: f.reasons.map(clean),
        changes: (f.changes ?? []).map((c) => ({ before: clean(c.before), after: clean(c.after), reason: clean(c.reason) })),
      })),
      activities: checkedActivities(w, row),
      answers: aiQ.map((q) => ({ q: clean(`${q.no}. ${q.title}`), a: clean(ans[q.no] ?? '') })),
      note: notes.get(row + 1) ? clean(notes.get(row + 1)!) : '',
      reason,
    };
  });

  const drift = [...bridge.drift].sort();
  const files = publish(out, {
    title: o.title,
    date: deps.now ?? new Date(),
    limit,
    target,
    common: o.common,
    activities: o.activities,
    guide: { commit: guide.commit, generatedAt: guide.generatedAt, intact: guide.intact, drift },
    results,
  }, (t) => guard.hits(t));

  return {
    status: 'done',
    out,
    files,
    count: results.length,
    rows: results.map((r) => ({ no: r.no, status: r.status, bytes: r.bytes, autoFixed: r.autoFixed })),
    limit,
    target,
    agent: { mode: o.agent, calls: bridge.stats.calls, cached: bridge.stats.cached, byModel: bridge.stats.byModel, byTask: bridge.stats.byTask },
    guide: { commit: guide.commit, intact: guide.intact, drift },
    redacted,
    school: o.school,
    candidates: candidates.length,
  };
}
