import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { DEFAULTS, type Survey } from '../ai/knowledge';
import { aiFailure, isAiId, isChoiceError, type AiId, type AiLink } from '../ai/link';
import { rewriteTone, sampleOf, toneProblem } from '../ai/tone';
import { findSameStemHeld, isPersonCallingForm, isRosterFullName, maskNames, nameStem } from '../privacy/maskNames';
import { COMPETENCIES, isCompetency } from '../rules/competencies';
import type { Finding } from '../rules/types';
import { DraftQueue } from './drafts';
import { FileError, readTable } from './files';
import { createForm, GOOGLE_SCOPES, GoogleError, isClientId, readClientId, readSheet, saveClientId, tokenIn, type FetchLike } from './google';
import { bad, conflict, createListener, Download, Refusal, type Ctx, type Json, type Listener, type Route } from './http';
import {
  classCard, className, classView, draftStatus, exportCsv, exportView, findingsOf, nameChecks, newClass, newStudent,
  isCurrentBasis, otherPhrases, prepare, ranksByCount, recordForm, restyleOf, stateOf, studentView, styleBasisOf, summaryView, type Cell, type ClassRec, type ClassState, type Settings, type StudentRec,
} from './model';
import type { Store } from './store';
import { formItems, formScript, isFixedQuestion, isRoleTitle, readResponses, SCRIPT_STEPS, surveyProblems, type ReadStudent } from './survey';

const MAX_TEXT = 3000;
const textIn = (v: unknown, what: string, max = MAX_TEXT): string => {
  if (typeof v !== 'string') throw bad(`${what} 값이 없습니다.`);
  if (v.length > max) throw bad(`글이 너무 깁니다. ${what}은(는) ${max}자까지 적을 수 있습니다.`);
  return v;
};
const oneOf = <T extends string | number>(v: unknown, list: readonly T[], what: string): T => {
  if (!list.includes(v as T)) throw bad(`${what} 값이 맞지 않습니다.`);
  return v as T;
};

/** 2026 기재요령: 중·고 모두 학년 300자(900바이트). 정하는 칸 없이 늘 이 값 */
const CHAR_LIMIT = 300;
const FIRST: Settings = { level: 'hs', grade: 1, semester: '2학기', classNo: '1', charLimit: CHAR_LIMIT, hasPrevTerm: 'none' };
function settingsIn(b: Json, old: Settings): Settings {
  const s = { ...old };
  // 학교급은 고르지 않음(중·고 모두 300자). 옛 반 파일에 남은 값은 읽기만 하고 보낸 값은 받지 않음
  // 작성 시기·다른 학기 글 칸은 화면에서 뺐음(28-②). 옛 화면이 보내면 받아 두기만 하고 어디에도 쓰지 않음
  if ('grade' in b) s.grade = oneOf(Number(b.grade), [1, 2, 3], '학년');
  if ('semester' in b) s.semester = oneOf(b.semester, ['1학기', '2학기', '학년 전체'], '학기');
  if ('classNo' in b) s.classNo = textIn(String(b.classNo), '반', 10).trim() || old.classNo;
  if ('hasPrevTerm' in b) s.hasPrevTerm = oneOf(b.hasPrevTerm, ['none', 'some'], '다른 학기 글');
  // 보내온 charLimit는 받지 않음. 예전에 다른 값으로 저장한 반도 고칠 때 300자로 맞춤
  s.charLimit = CHAR_LIMIT;
  return s;
}

function surveyIn(b: Json, old: Survey): Survey {
  if (!Array.isArray(b.questions) || b.questions.length !== old.questions.length) throw bad(`설문은 ${old.questions.length}문항이어야 합니다.`);
  const left = new Map(old.questions.map((q) => [q.id, q]));
  const questions = b.questions.map((x: unknown, i: number) => {
    const q = (x ?? {}) as Json;
    const base = left.get(String(q.id));
    if (!base) throw bad('설문 문항 번호가 맞지 않습니다.');
    left.delete(base.id);
    // 학번·이름·1인 1역 같은 고정 문항은 자리·제목을 바꾸지 않으며 1인 1역은 선택
    if (isFixedQuestion(base)) {
      if (old.questions[i]?.id !== base.id) throw bad('고정 문항은 순서를 바꿀 수 없습니다.');
      return { ...base, required: !isRoleTitle(base.title) };
    }
    const title = textIn(q.title, '질문', 300).trim();
    if (!title) throw bad('빈 질문이 있습니다.');
    const competencies: unknown[] = Array.isArray(q.competencies) ? q.competencies : base.competencies;
    if (!competencies.every((n): n is string => typeof n === 'string' && isCompetency(n))) throw bad('없는 역량 이름입니다.');
    return { ...base, title, help: textIn(q.help ?? '', '도움말', 500).trim(), competencies: [...new Set(competencies)], required: q.required === true };
  });
  return { title: textIn(b.title, '설문 제목', 200).trim() || old.title, notice: textIn(b.notice, '안내 문구', 1000).trim(), questions };
}

const iga = (word: string): string => {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 === 0 ? '가' : '이';
};

/** C06 이름 경고 문구를 어느 말인지·몇 번째 문장인지·누를 단추가 드러나게 다듬고, 안전하게 「그대로 두기」할 수 있는 칸을 찾음 */
function enrichStudentView(c: ClassRec, s: StudentRec, st: ClassState) {
  const sv = studentView(c, s, st);
  const findings = st.findings.get(s.id) ?? [];
  if (!findings.length || !sv.draft.problems.length) return sv;
  const findItemWith = (word: string): string | undefined => {
    for (const q of c.survey.questions) if (s.cells[q.id]?.text.includes(word)) return q.id;
    if (s.memo.text.includes(word)) return 'M1';
    return undefined;
  };
  const problems = sv.draft.problems.map((p, i) => {
    const f = i < findings.length ? findings[i] : undefined;
    if (!f || f.rule !== 'C06') return p;
    const word = f.text.trim();
    const sent = f.sentence !== undefined ? `(${f.sentence + 1}번째 문장)` : '';
    if (f.level === 'warn') {
      const text = word
        ? `「${word}」${iga(word)} 사람 이름인지 확인해 주세요${sent}. 이름이 아니면 「그대로 두기」를 누르세요.`
        : `사람 이름인지 확인해 주세요${sent}. 이름이 아니면 「그대로 두기」를 누르세요.`;
      const itemId = word && !isRosterFullName(word, c.students) && !isPersonCallingForm(word) ? findItemWith(word) : undefined;
      return itemId ? { ...p, text, nameItemId: itemId, nameText: word } : { ...p, text };
    }
    const text = word
      ? `「${word}」${iga(word)} 사람 이름으로 보입니다${sent}. 사람 이름이면 초안에서 지워 주세요.`
      : `사람 이름으로 보입니다${sent}. 초안에서 확인해 주세요.`;
    return { ...p, text };
  });
  return { ...sv, draft: { ...sv.draft, problems } };
}

export interface AppOptions {
  store: Store;
  ai: AiLink;
  webDir: string;
  /** 구글 연결. 시험에서 가짜로 바꿔 끼움. clientId: 합친 앱은 세특의 구글 클라이언트를 씀(자료 폴더의 google.json보다 먼저) */
  google?: { fetch?: FetchLike; env?: NodeJS.ProcessEnv; clientId?: string };
}

export function createApp({ store, ai, webDir, google = {} }: AppOptions): { server: Server; listener: Listener; queue: DraftQueue } {
  const queue = new DraftQueue(ai, (c) => store.save(c));
  const googleFetch: FetchLike = google.fetch ?? ((url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(30_000) }));
  const clientId = (): string => google.clientId?.trim() || readClientId(store.root, google.env);
  const needClientId = (): void => {
    if (!clientId()) throw conflict('no-google', '구글 연결 설정이 없습니다. 클라이언트 ID를 먼저 넣어 주세요.');
  };

  const classOf = (x: Ctx): ClassRec => {
    const c = store.classes.get(x.params.c!);
    if (!c) throw new Refusal(404, 'no-class', '반을 찾지 못했습니다. 처음 화면에서 다시 골라 주세요.');
    return c;
  };
  const studentOf = (x: Ctx): { c: ClassRec; s: StudentRec } => {
    const c = classOf(x);
    const s = c.students.find((y) => y.id === x.params.s);
    if (!s) throw new Refusal(404, 'no-student', '학생을 찾지 못했습니다. 화면을 새로 고쳐 주세요.');
    return { c, s };
  };
  /** 재료가 바뀐 학생의 쓰던 글을 멈춘 뒤 저장함 */
  const settle = (c: ClassRec): ClassState => {
    const st = stateOf(c);
    for (const s of c.students) if (s.draft?.status === 'writing' && !isCurrentBasis(s, st)) queue.cancel(c, s);
    store.save(c);
    return st;
  };
  // formItems: 학생 설문에 들어갈 차례(고정 1~3번 포함). 화면은 번호·잠금을 이것으로 그림
  const wholeReply = (c: ClassRec, more: object = {}): object => ({ ...classView(c, settle(c)), formItems: formItems(c.survey), ...more });
  const reply = (c: ClassRec, s: StudentRec): object => {
    const st = settle(c);
    return { student: enrichStudentView(c, s, st), summary: summaryView(c, st) };
  };
  const cellAt = (s: StudentRec, itemId: unknown): Cell | StudentRec['memo'] => {
    const x = itemId === 'M1' || itemId === 'memo' ? s.memo : typeof itemId === 'string' && Object.hasOwn(s.cells, itemId) ? s.cells[itemId] : undefined;
    if (!x) throw bad('그 칸을 찾지 못했습니다.');
    return x;
  };
  /** 검사를 통과한 글이 있는 학생만 */
  const written = (x: Ctx) => {
    const { c, s } = studentOf(x);
    const st = stateOf(c);
    if (draftStatus(s, st) !== 'ok') throw conflict('no-draft', '아직 검사를 통과한 초안이 없습니다.');
    return { c, s, st, d: s.draft! };
  };
  const needAi = () => {
    const call = ai.current();
    if (!call) throw conflict('no-ai', '글을 쓸 AI를 먼저 골라 주세요. 설정에서 고를 수 있습니다.');
    return call;
  };
  /** 올린 응답으로 학생 목록을 바꿈. 이미 있으면 replace일 때만 */
  const takeResponses = (c: ClassRec, name: string, table: string[][], replace: boolean): object => {
    const { students, notices } = readResponses(table, c.survey);
    if (c.students.length) {
      if (!replace) throw conflict('already-uploaded', '이미 올린 응답이 있습니다. 바꾸면 학생 목록을 새로 만들어, 학생별로 고른 항목, 관찰 메모, 자유 문항에 고른 역량, 이름 확인 결과, 초안과 「읽고 확인함」 표시가 모두 지워집니다. 생활역량 순서를 직접 정하지 않았다면 새 응답에 맞춰 다시 정해집니다. 바꾸기 전 파일은 따로 남겨 둡니다.');
      store.backup(c.id);
      for (const s of c.students) {
        queue.cancel(c, s);
        s.draft = null;
        queue.note(c, s);
      }
    }
    // 번호를 새로 매겨 앞 파일의 학생에게 한 확인이 이어지지 않게 함
    c.students = students.map((s: ReadStudent) => {
      const rec = newStudent(randomUUID().slice(0, 8), s.no, s.name, s.answers);
      if (s.role) rec.role = s.role;
      return rec;
    });
    c.file = { name, at: new Date().toISOString() };
    if (!c.ranksTouched) c.ranks = ranksByCount(c);
    return wholeReply(c, { upload: { students: students.length, answered: students.filter((s) => Object.keys(s.answers).length).length, notices } });
  };
  const aiIdIn = (x: Ctx): AiId => {
    if (!isAiId(x.body.id)) throw bad('고를 수 없는 AI입니다.');
    return x.body.id;
  };

  const routes: Route[] = [
    ['GET', '/api/app', () => ({ app: 'haengteuk', competencies: COMPETENCIES, tonePairs: DEFAULTS.tonePairs, dataDir: store.root })],
    ['GET', '/api/ai', (x) => ai.status(x.query.get('refresh') === '1')],
    ['POST', '/api/ai', (x) => ai.choose(aiIdIn(x))],
    ['POST', '/api/ai/login', (x) => ai.login(aiIdIn(x))],

    /* 구글 연결: 클라이언트 ID는 비밀값이 아님. 토큰은 받지도 두지도 않음 */
    ['GET', '/api/google', () => ({ clientId: clientId(), scopes: GOOGLE_SCOPES })],
    ['PUT', '/api/google', (x) => {
      if (!isClientId(x.body.clientId)) throw bad('클라이언트 ID 모양이 맞지 않습니다. 「….apps.googleusercontent.com」으로 끝나는 값을 넣어 주세요.');
      saveClientId(store.root, x.body.clientId);
      return { clientId: clientId(), scopes: GOOGLE_SCOPES };
    }],

    /* 1단계 */
    ['GET', '/api/classes', () => ({ classes: [...store.classes.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((c) => classCard(c, stateOf(c))) })],
    ['POST', '/api/classes', (x) => {
      const s = settingsIn(x.body, FIRST);
      // 241: 같은 학년·반이 이미 있으면 새로 만들지 않음(화면은 그 반을 엶)
      if ([...store.classes.values()].some((c) => c.settings.grade === s.grade && c.settings.classNo === s.classNo))
        throw conflict('class-exists', `${className(s)}은 이미 있습니다. 「저장된 반 이어 열기」에서 열어 주세요.`);
      return wholeReply(newClass(randomUUID(), s));
    }],
    ['GET', '/api/classes/:c', (x) => {
      const c = classOf(x);
      return { ...classView(c, stateOf(c)), formItems: formItems(c.survey) };
    }],
    ['PATCH', '/api/classes/:c', (x) => {
      const c = classOf(x);
      const s = settingsIn(x.body, c.settings);
      // 241: 만든 반의 학년·반은 바꾸지 않음. 바꾸면 이 반의 응답·초안이 다른 반 이름으로 넘어가 그 반처럼 보임
      if (s.grade !== c.settings.grade || s.classNo !== c.settings.classNo)
        throw conflict('class-fixed', '만든 반의 학년·반은 바꿀 수 없습니다. 다른 반은 새로 만들어 주세요.');
      c.settings = s;
      return wholeReply(c);
    }],

    /* 2단계 */
    ['PUT', '/api/classes/:c/survey', (x) => {
      const c = classOf(x);
      c.survey = surveyIn(x.body, c.survey);
      return wholeReply(c);
    }],
    ['GET', '/api/classes/:c/survey/script', (x) => {
      const c = classOf(x);
      const problem = surveyProblems(c.survey)[0];
      if (problem) throw conflict('survey-problem', `「${problem.text}」 ${problem.reason}`);
      return { script: formScript(c.survey, className(c.settings)), steps: SCRIPT_STEPS };
    }],
    /* 「설문 만들기」: 화면이 구글 권한 창에서 받은 토큰으로 선생님 드라이브에 바로 만듦 */
    ['POST', '/api/classes/:c/survey/google', async (x) => {
      const c = classOf(x);
      needClientId();
      const problem = surveyProblems(c.survey)[0];
      if (problem) throw conflict('survey-problem', `「${problem.text}」 ${problem.reason}`);
      const form = await createForm(c.survey, className(c.settings), tokenIn(x.body.token), googleFetch);
      // 새로 고쳐도 주소가 남게 반 파일에 기록(앞서 만든 설문은 formsBefore에 남김)
      recordForm(c, { formId: form.formId, shareUrl: form.responderUrl, editUrl: form.editUrl, madeAt: new Date().toISOString() });
      return wholeReply(c, { form });
    }],

    /* 3단계 */
    ['POST', '/api/classes/:c/responses', (x) => {
      const c = classOf(x);
      const name = (x.query.get('name') ?? '').slice(0, 200);
      return takeResponses(c, name, readTable(name, x.raw), x.query.get('replace') === '1');
    }],
    /* 응답 스프레드시트 주소로 올리기. 「파일 올리기」와 같은 차례로 학생을 넣음 */
    ['POST', '/api/classes/:c/responses/sheet', async (x) => {
      const c = classOf(x);
      needClientId();
      const address = textIn(x.body.url, '시트 주소', 500);
      // 이미 올린 반이면 구글을 부르기 전에 먼저 물음
      if (c.students.length && x.body.replace !== true) throw conflict('already-uploaded', '이미 올린 응답이 있습니다. 바꾸면 학생별로 고른 항목, 관찰 메모, 초안이 모두 지워집니다.');
      const { name, table } = await readSheet(address, tokenIn(x.body.token), googleFetch);
      return takeResponses(c, name, table, x.body.replace === true);
    }],

    /* 4단계 */
    ['PUT', '/api/classes/:c/ranks', (x) => {
      const c = classOf(x);
      const { order, cutoff } = x.body;
      if (order !== null && (!Array.isArray(order) || order.length !== COMPETENCIES.length || COMPETENCIES.some((n) => !order.includes(n)))) throw bad(`역량 ${COMPETENCIES.length}개가 모두 있어야 합니다.`);
      if (typeof cutoff !== 'number' || !Number.isInteger(cutoff) || cutoff < 1 || cutoff > COMPETENCIES.length) throw bad('역량을 하나는 남겨 주세요.');
      // null이면 응답 많은 순으로 되돌림
      c.ranks = order === null ? ranksByCount(c) : (order as string[]);
      c.ranksTouched = order !== null;
      c.ranksSaved = true;
      c.cutoff = cutoff;
      return wholeReply(c);
    }],

    /* 5단계 */
    ['PUT', '/api/classes/:c/tone', (x) => {
      const c = classOf(x);
      const tone = { ...c.tone };
      const { picks, sample, confirmed } = x.body;
      if (picks !== undefined) {
        const list = Object.entries((picks ?? {}) as Json);
        if (!list.every(([k, v]) => DEFAULTS.tonePairs.some((p) => String(p.id) === k) && (v === 'a' || v === 'b'))) throw bad('고른 문장이 맞지 않습니다.');
        const before = sampleOf(tone.picks);
        tone.picks = Object.fromEntries(list) as typeof tone.picks;
        tone.confirmed = false;
        // 선생님이 고쳐 쓴 본보기는 덮어쓰지 않음
        if (list.length === DEFAULTS.tonePairs.length && (!tone.sample.trim() || tone.sample === before)) tone.sample = sampleOf(tone.picks);
      }
      if (sample !== undefined) {
        const next = textIn(sample, '표현 본보기', 1000);
        if (next !== tone.sample) tone.confirmed = false;
        tone.sample = next;
      }
      if (confirmed === true) {
        if (Object.keys(tone.picks).length < DEFAULTS.tonePairs.length) throw conflict('tone-left', '10문제를 모두 고른 뒤 확정해 주세요.');
        if (!tone.sample.trim()) throw conflict('tone-empty', '표현 본보기 글이 비어 있습니다.');
        const problem = toneProblem(tone.sample, c.students);
        if (problem) throw conflict('tone-problem', problem);
      }
      if (confirmed !== undefined) tone.confirmed = confirmed === true;
      c.tone = tone;
      return wholeReply(c);
    }],
    ['POST', '/api/classes/:c/tone/rewrite', async (x) => {
      const c = classOf(x);
      const note = textIn(x.body.note, '요청', 300).trim();
      const sample = textIn(x.body.sample, '표현 본보기', 1000).trim();
      if (!note || !sample) throw bad('본보기와 다듬을 요청을 모두 적어 주세요.');
      const problem = toneProblem(note, c.students) ?? toneProblem(sample, c.students);
      if (problem) throw conflict('tone-problem', problem);
      const call = needAi();
      const out = await rewriteTone(call, sample, note, c.students).catch((e: unknown) => {
        throw conflict('ai-failed', aiFailure(e).message);
      });
      if (!out) throw conflict('ai-failed', '요청에 맞는 본보기를 받지 못했습니다. 요청을 조금 바꾸거나 글을 직접 고쳐 주세요.');
      return { sample: out };
    }],

    /* 6단계 */
    ['GET', '/api/classes/:c/summary', (x) => {
      const c = classOf(x);
      return { summary: summaryView(c, stateOf(c)) };
    }],
    ['GET', '/api/classes/:c/students/:s', (x) => {
      const { c, s } = studentOf(x);
      const st = stateOf(c);
      return { student: enrichStudentView(c, s, st), summary: summaryView(c, st) };
    }],
    ['PATCH', '/api/classes/:c/students/:s', (x) => {
      const { c, s } = studentOf(x);
      const { selected, memo, existingText, freeCompetency } = x.body;
      // 하나라도 맞지 않으면 아무것도 바꾸지 않게 먼저 모두 봄
      const nextMemo = memo === undefined ? s.memo.text : textIn(memo, '메모');
      const nextExisting = existingText === undefined ? s.existing : textIn(existingText, '다른 학기 글');
      const nextFree = freeCompetency === undefined ? s.freeCompetency : freeCompetency === '' ? '' : oneOf(freeCompetency, COMPETENCIES, '역량');
      if (selected !== undefined && selected !== null) {
        if (!Array.isArray(selected)) throw bad('고른 칸이 맞지 않습니다.');
        const now = prepare(c, s);
        const items = new Map(now.result.items.map((i) => [i.id, i]));
        for (const id of selected as unknown[]) {
          const item = typeof id === 'string' && id !== 'M1' ? items.get(id) : undefined;
          if (!item) throw bad('응답이 없는 칸은 고를 수 없습니다.');
          if (item.locked && !now.selected.includes(item.id)) throw conflict('locked', '막힌 칸입니다. 글을 고치거나 이름을 정한 뒤 골라 주세요.');
        }
      }
      if (selected !== undefined) s.selected = selected === null ? null : [...new Set(selected as string[])];
      s.memo.text = nextMemo;
      s.existing = nextExisting;
      s.freeCompetency = nextFree;
      if (selected !== undefined || memo !== undefined || freeCompetency !== undefined) c.itemsSaved = true;
      return reply(c, s);
    }],
    ['PUT', '/api/classes/:c/students/:s/items/:item', (x) => {
      const { c, s } = studentOf(x);
      const cell = cellAt(s, x.params.item);
      const text = textIn(x.body.text, '글').trim();
      if (!text && cell !== s.memo) throw bad('빈 글로는 바꿀 수 없습니다. 쓰지 않으려면 고르기를 빼 주세요.');
      cell.text = text;
      return reply(c, s);
    }],
    ['POST', '/api/classes/:c/students/:s/names', (x) => {
      const { c, s } = studentOf(x);
      const cell = cellAt(s, x.body.itemId);
      const text = textIn(x.body.text, '말', 100);
      const action = oneOf(x.body.action, ['mask', 'not-name'], '이름 확인');
      if (!text || !cell.text.includes(text)) throw conflict('changed', '그 칸의 글이 바뀌었습니다. 다시 확인해 주세요.');
      cell.decisions = [...cell.decisions.filter((d) => d.text !== text), { text, action }];
      return reply(c, s);
    }],
    /* C11: 같은 뿌리말을 공유하는 다른 held 낱말 목록 조회(사람을 부르는 꼴·명단 성+이름 제외, 자동 해제 안 함) */
    ['POST', '/api/classes/:c/names/related', (x) => {
      const c = classOf(x);
      const text = textIn(x.body.text, '말', 100).trim();
      if (!text) throw bad('확인할 말이 비어 있습니다.');
      const studentId = typeof x.body.studentId === 'string' ? x.body.studentId : undefined;
      const itemId = typeof x.body.itemId === 'string' ? x.body.itemId : undefined;
      const items = findSameStemHeld({ text, studentId, itemId }, nameChecks(c), c.students);
      return { stem: nameStem(text), items };
    }],
    /* C11: 담임이 눈으로 확인하고 확정한 항목들만 저장 직전 자격·뿌리말·결정 상태를 다시 검증해 원자적으로 저장 */
    ['POST', '/api/classes/:c/names/batch', (x) => {
      const c = classOf(x);
      const action = oneOf(x.body.action, ['mask', 'not-name'], '이름 확인');
      if (!Array.isArray(x.body.items) || !x.body.items.length) throw bad('저장할 항목이 없습니다.');
      if (x.body.items.length > 200) throw bad('한 번에 저장할 수 있는 항목 수를 넘었습니다.');
      const keyOf = (sid: string, itemId: string, text: string): string => `${sid}|${itemId}|${text}`;
      const liveChecks = nameChecks(c);
      const liveMap = new Map(liveChecks.map((n) => [keyOf(n.studentId, n.itemId, n.text), n]));
      const entries: { key: string; cell: Cell | StudentRec['memo']; text: string }[] = [];
      const seen = new Set<string>();
      let anchorText = '';
      let anchorStem = '';
      let eligibleGroup: Set<string> | null = null;
      for (const raw of x.body.items as unknown[]) {
        const it = (raw ?? {}) as Json;
        const sid = textIn(it.studentId, '학생 번호', 100);
        const s = c.students.find((y) => y.id === sid);
        if (!s) throw new Refusal(404, 'no-student', '학생을 찾지 못했습니다. 화면을 새로 고쳐 주세요.');
        const itemId = textIn(it.itemId, '칸 번호', 100);
        const cell = cellAt(s, itemId);
        const text = textIn(it.text, '말', 100);
        if (!text || !cell.text.includes(text)) throw conflict('changed', '그 칸의 글이 바뀌었습니다. 다시 확인해 주세요.');
        const k = keyOf(sid, itemId, text);
        if (seen.has(k)) continue;
        seen.add(k);
        if (action === 'not-name') {
          if (isRosterFullName(text, c.students) || isPersonCallingForm(text)) {
            throw conflict('protected-name', '실제 명단 성+이름이나 사람을 부르는 꼴은 한 번에 그대로 둘 수 없습니다.');
          }
          // 명단 가림 결과에서 held가 아닌 확실한 가림(sure/auto)은 일괄 해제에서 막음
          const masked = maskNames(cell.text, { roster: c.students, selfId: s.id });
          const blockedMask = masked.masks.some((m) => !m.held && cell.text.slice(m.start, m.end) === text);
          if (blockedMask) throw conflict('protected-name', '명단 이름이나 사람을 부르는 꼴은 한 번에 그대로 둘 수 없습니다.');
        }
        const live = liveMap.get(k);
        if (!live) throw conflict('changed', '이름 확인 대상이 바뀌었습니다. 화면을 새로 고쳐 다시 확인해 주세요.');
        if (live.decision) throw conflict('changed', '이미 다른 결정으로 바뀐 항목이 있어 저장하지 않았습니다. 화면을 새로 고쳐 다시 확인해 주세요.');
        const stem = nameStem(text);
        if (!anchorText) {
          anchorText = text;
          anchorStem = stem;
          if (action === 'not-name') {
            eligibleGroup = new Set(findSameStemHeld({ text: anchorText }, liveChecks, c.students).map((n) => keyOf(n.studentId, n.itemId, n.text)));
          }
        } else if (stem !== anchorStem) {
          throw conflict('group-mismatch', '서로 다른 뿌리말이 섞여 있어 한 번에 저장할 수 없습니다.');
        }
        if (action === 'not-name' && (!eligibleGroup || !eligibleGroup.has(k))) {
          throw conflict('group-mismatch', '같은 뿌리말 묶음 자격이 맞지 않는 항목이 있어 저장하지 않았습니다.');
        }
        entries.push({ key: k, cell, text });
      }
      for (const { cell, text } of entries) {
        cell.decisions = [...cell.decisions.filter((d) => d.text !== text), { text, action }];
      }
      return wholeReply(c, { applied: entries.length });
    }],

    /* 7단계 */
    ['POST', '/api/classes/:c/drafts', (x) => {
      const c = classOf(x);
      const st = settle(c);
      const ids = x.body.studentIds;
      if (ids !== undefined && !Array.isArray(ids)) throw bad('학생이 맞지 않습니다.');
      // 학생을 고르지 않으면 아직 글이 없거나 실패한 학생 모두(fresh면 실패한 학생은 빼고). 이미 지금 재료로 쓴 글은 덮지 않음
      const want = x.body.fresh === true ? ['none'] : ['none', 'error'];
      // forceStyle이면 순서·표현 변경 전에 쓴 초안과 어느 기준으로 썼는지 모르는 예전 초안 중 교사가 직접 고치지 않은 글만 다시 씀
      const curStyle = styleBasisOf(c);
      const chosen = x.body.forceStyle === true
        ? c.students.filter((s) => !!restyleOf(s, draftStatus(s, st), curStyle) && s.draft!.text === s.draft!.original)
        : c.students.filter((s) => (ids ? ids.includes(s.id) && !['ok', 'writing'].includes(draftStatus(s, st)) : want.includes(draftStatus(s, st))));
      if (!chosen.length) throw conflict('nothing', x.body.forceStyle === true ? '바뀐 기준으로 다시 만들 학생이 없습니다.' : ids ? '이미 초안이 있거나 쓰는 중입니다.' : '새로 만들 학생이 없습니다.');
      needAi();
      // 한 번에 AT_ONCE명씩 차례로 씀
      for (const s of chosen) queue.start(c, s, st.basis.get(s.id)!, curStyle);
      return { started: chosen.length, summary: summaryView(c, settle(c)) };
    }],
    ['PUT', '/api/classes/:c/students/:s/draft', (x) => {
      const { c, s, d } = written(x);
      d.text = textIn(x.body.text, '글');
      return reply(c, s);
    }],
    ['POST', '/api/classes/:c/students/:s/draft/restore', (x) => {
      const { c, s, d } = written(x);
      if (d.text !== d.original) d.previousText = d.text;
      if (d.first) {
        const { text, sentences, warnings } = d.first;
        Object.assign(d, { text, original: text, sentences, warnings });
        delete d.first;
        queue.note(c, s);
      } else d.text = d.original;
      return reply(c, s);
    }],
    ['POST', '/api/classes/:c/students/:s/draft/overlap', (x) => {
      const { c, s, d } = written(x);
      const at = Number(x.body.sentence);
      const sentence = d.sentences[at];
      if (!sentence || !d.text.includes(sentence.judgment)) throw conflict('changed', '그 문구를 글에서 찾지 못했습니다. 글을 직접 고쳐 주세요.');
      const blocks = (list: readonly Finding[]): number => list.filter((f) => f.level === 'block').length;
      const before = blocks(findingsOf(c, s, d));
      for (const phrase of otherPhrases(c, d, at)) {
        const swap = (t: string): string => t.replace(sentence.judgment, () => phrase);
        const text = swap(d.text);
        // 바꾼 글도 프로그램 검사를 다시 거침(처음 초안과 다른 글로 보아 모두 검사함)
        if (blocks(findingsOf(c, s, { ...d, text, original: '' })) > before) continue;
        s.draft = {
          ...d, text, original: swap(d.original), first: d.first ?? { text: d.original, sentences: d.sentences, warnings: d.warnings }, warnings: d.warnings.filter((f) => f.rule !== 'L09'),
          sentences: d.sentences.map((y, i) => (i === at ? { ...y, text: swap(y.text), judgment: phrase } : y)),
        };
        queue.note(c, s);
        return reply(c, s);
      }
      throw conflict('no-phrase', '바꿀 만한 다른 문구가 남아 있지 않습니다. 글을 직접 고쳐 주세요.');
    }],
    ['POST', '/api/classes/:c/students/:s/draft/dismiss', (x) => {
      const { c, s, st, d } = written(x);
      const key = textIn(x.body.key, '걸린 말', 20_000);
      if (x.body.dismissed === false) d.dismissed = d.dismissed.filter((k) => k !== key);
      else {
        if (!studentView(c, s, st).draft.problems.some((p) => p.key === key)) throw conflict('changed', '글이 바뀌었습니다. 다시 확인해 주세요.');
        d.dismissed = [...new Set([...d.dismissed, key])];
      }
      return reply(c, s);
    }],
    ['POST', '/api/classes/:c/students/:s/draft/check', (x) => {
      const { c, s, st, d } = written(x);
      if (x.body.text === null) d.checkedText = null;
      else {
        if (x.body.text !== d.text) throw conflict('changed', '저장된 글과 화면의 글이 다릅니다. 다시 읽고 눌러 주세요.');
        const problem = st.problems.get(s.id);
        if (problem) throw conflict('not-ready', problem);
        d.checkedText = d.text;
      }
      return reply(c, s);
    }],
    ['GET', '/api/classes/:c/export', (x) => {
      const c = classOf(x);
      return exportView(c, stateOf(c));
    }],
    ['GET', '/api/classes/:c/export.csv', (x) => {
      const c = classOf(x);
      const v = exportView(c, stateOf(c));
      return new Download(v.fileName, 'text/csv; charset=utf-8', exportCsv(v.rows));
    }],
  ];

  const listener = createListener(routes, webDir, (e) => (e instanceof FileError ? bad(e.message) : e instanceof GoogleError ? new Refusal(e.status, 'google', e.message) : isChoiceError(e) ? conflict('ai', e.message) : null));
  return { server: createServer(listener), listener, queue };
}
