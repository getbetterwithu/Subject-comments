import { recordAiTrace } from '../../../skills/seteuk-studio/scripts/backends/trace';
import { KNOWLEDGE } from '../ai/knowledge';
import { aiFailure, type AiLink } from '../ai/link';
import { toneProblem } from '../ai/tone';
import { maskNames } from '../privacy/maskNames';
import { checkWords } from '../rules/checkWords';
import { hasBlock } from '../rules/types';
import { JudgmentBook } from '../verify/judgments';
import { writeVerified, type AiCall, type VerifyResult } from '../verify/pipeline';
import type { JudgedSentence } from '../verify/plan';
import { basisOf, budgetOf, draftProblem, prepare, styleBasisOf, type ClassRec, type SavedDraft, type SavedSentence, type StudentRec } from './model';

/** 한꺼번에 쓰는 학생 수. 한 학생이 많게는 AI 둘을 함께 부름 */
const AT_ONCE = 3;

interface Job {
  c: ClassRec;
  s: StudentRec;
  basis: string;
  styleBasis: string;
  stop: AbortController;
}

/** AI에 보낼 1인 1역. 명단 이름은 가리고, 이름 같은 말이 남거나 쓸 수 없는 말이 있으면 보내지 않음 */
export function roleForAi(c: ClassRec, s: StudentRec): string | undefined {
  const role = (s.role ?? '').trim();
  if (!role) return undefined;
  const m = maskNames(role, { roster: c.students, selfId: s.id });
  if (m.suspects.length || hasBlock(checkWords(m.text, { stage: 'input' }))) return undefined;
  return m.text;
}

const blank = (basis: string, over: Partial<SavedDraft>): SavedDraft => ({
  status: 'writing', basis, message: '', questions: [], fixItems: [], text: '', original: '', sentences: [], sources: [], unused: [],
  warnings: [], dismissed: [], checkedText: null, previousText: '', ...over,
});

/** 쓸 장면이 없을 때 5단계에 보이는 안내. 아래 칸이 장면 한 줄을 받음 */
/** 떨어진 이유를 「1번 문장(없는 사실)」처럼 문장 번호와 유형만 남겨 정리함. 심사 AI가 옮겨 적은 학생 글은 담임 안내에 싣지 않음 */
export function tidyReasons(reasons: readonly string[]): string {
  const xs = [...new Set(reasons.map((r) => {
    const m = /^(?:(\d+)번 문장 )?\[([^\]]+)\]/.exec(r.trim());
    return m ? (m[1] ? `${m[1]}번 문장(${m[2]})` : m[2]!) : '';
  }).filter(Boolean))];
  if (!xs.length) return '검사 미통과';
  return xs.length > 3 ? `${xs.slice(0, 3).join(', ')} 외 ${xs.length - 3}곳` : xs.join(', ');
}

const NO_SCENE = '쓸 수 있는 장면이 없어 초안을 쓰지 않았습니다. 기억나는 장면을 한 줄 적어 주시면 그 장면으로 씁니다.';

const NO_MATERIAL = [
  '이 학생에 대해 기억나는 장면이 있으면 한 줄로 적어 주세요.',
];

/** 학생들의 글을 뒤에서 차례로 씀(한 번에 AT_ONCE명). 재료가 바뀌면 쓰던 것을 멈추고 결과를 버림 */
export class DraftQueue {
  private waiting: Job[] = [];
  private readonly running = new Set<Job>();
  private readonly books = new WeakMap<ClassRec, JudgmentBook>();
  private closed = false;

  constructor(private readonly ai: AiLink, private readonly save: (c: ClassRec) => void) {}

  get activeCount(): number {
    return this.running.size + this.waiting.length;
  }

  private book(c: ClassRec): JudgmentBook {
    let b = this.books.get(c);
    if (!b) {
      b = new JudgmentBook(c.students.flatMap((s) => (s.draft?.status === 'ok' ? [{ id: s.id, judgments: s.draft.sentences.map((x) => x.judgment) }] : [])));
      this.books.set(c, b);
    }
    return b;
  }

  /** 이 학생의 판단 문구를 장부에 적음 */
  note(c: ClassRec, s: StudentRec): void {
    this.book(c).set(s.id, s.draft?.sentences.map((x) => x.judgment) ?? []);
  }

  /** 이 학생의 쓰던 글을 멈춤 */
  cancel(c: ClassRec, s: StudentRec): void {
    this.waiting = this.waiting.filter((j) => j.s !== s);
    for (const j of this.running) if (j.s === s) j.stop.abort();
    if (s.draft?.status === 'writing') s.draft = null;
    if (!s.draft) this.note(c, s);
  }

  /** 지금 재료로 새로 씀. 이미 같은 재료로 쓰는 중이면 그대로 둠 */
  start(c: ClassRec, s: StudentRec, basis: string, styleBasis: string = styleBasisOf(c)): void {
    if (s.draft?.status === 'writing' && s.draft.basis === basis && s.draft.styleBasis === styleBasis) return;
    const old = s.draft;
    // 통과한 초안은 고치지 않았어도 다시 쓰기 전 글로 남겨 되돌릴 수 있게 함
    const previousText = old?.status === 'ok' && old.text.trim() ? old.text : (old?.previousText ?? '');
    this.cancel(c, s);
    s.draft = blank(basis, { previousText, styleBasis });
    this.waiting.push({ c, s, basis, styleBasis, stop: new AbortController() });
    queueMicrotask(() => this.pump());
  }

  private pump(): void {
    while (!this.closed && this.running.size < AT_ONCE && this.waiting.length) {
      const job = this.waiting.shift()!;
      this.running.add(job);
      void this.run(job)
        .catch(() => this.finish(job, { status: 'error', message: '초안을 만들지 못했습니다. 다시 만들어 주세요.' }))
        // 저장까지 실패해도 나머지 학생은 이어서 씀
        .catch((e: unknown) => console.error(`초안을 저장하지 못했습니다 (${e instanceof Error ? e.name : typeof e})`))
        .finally(() => {
          this.running.delete(job);
          this.pump();
        });
    }
  }

  private finish(job: Job, over: Partial<SavedDraft>): void {
    const { c, s, basis } = job;
    // 쓰는 사이 고른 것이 바뀌었거나 새 글을 쓰기 시작했으면 버림
    if (job.stop.signal.aborted || this.closed || s.draft?.status !== 'writing' || s.draft.basis !== basis) return;
    s.draft = blank(basis, { previousText: s.draft.previousText, styleBasis: job.styleBasis, ...over });
    this.note(c, s);
    this.save(c);
  }

  private async run(job: Job): Promise<void> {
    const { c, s } = job;
    const p = prepare(c, s);
    // 나가기 바로 전에 한 번 더: 대기열에 넣을 때의 재료와 글자까지 같을 때만 보냄
    if (basisOf(s, p) !== job.basis) return this.finish(job, { status: 'error', message: '6단계에서 고른 답이 바뀌었습니다. 다시 만들어 주세요.' });
    if (!p.result.send) {
      const why = draftProblem(c, s, p);
      if (why) {
        recordAiTrace({ app: 'homeroom', task: 'writeVerified', backend: 'rule', model: 'rule', ms: 0, ok: false, errorCode: 'blocked', meta: { status: 'error', blockedReason: why } });
        return this.finish(job, { status: 'error', message: why });
      }
      recordAiTrace({ app: 'homeroom', task: 'writeVerified', backend: 'rule', model: 'rule', ms: 0, ok: true, meta: { status: 'insufficient', insufficientReason: '선택된 근거 없음' } });
      return this.finish(job, { status: 'insufficient', message: NO_SCENE, questions: NO_MATERIAL });
    }
    const budget = budgetOf(c, s);
    if (!budget.ok) return this.finish(job, { status: 'error', message: '이미 적은 다른 학기 글이 길어 새로 쓸 자리가 모자랍니다.' });
    const call = this.ai.current();
    if (!call) return this.finish(job, { status: 'error', message: '글을 쓸 AI를 아직 고르지 않았습니다. 설정에서 골라 주세요.' });

    let failure = null as ReturnType<typeof aiFailure> | null;
    const ai: AiCall = async (req) => {
      job.stop.signal.throwIfAborted();
      if (failure?.stop) throw new Error('멈춤');
      try {
        return await call({ ...req, signal: AbortSignal.any([req.signal, job.stop.signal]) });
      } catch (e) {
        failure = aiFailure(e);
        throw e;
      }
    };
    const { settings, tone } = c;
    const role = roleForAi(c, s);
    const tDraft0 = Date.now();
    const result = await writeVerified({
      prepared: p.result,
      info: {
        grade: settings.grade,
        competencyOrder: c.ranks.slice(0, c.cutoff),
        itemCompetencies: Object.fromEntries(c.survey.questions.map((q) => [q.id, q.id === 'q13' ? [s.freeCompetency].filter(Boolean) : q.competencies])),
        // 확정한 뒤 명단이 바뀌어 이름이 걸리게 된 본보기는 보내지 않음
        ...(tone.confirmed && tone.sample.trim() && !toneProblem(tone.sample, c.students) ? { styleSample: tone.sample } : {}),
        ...(role ? { role } : {}),
        variant: c.students.indexOf(s),
      },
      context: { remainingBytes: budget.remainingBytes, targetMin: budget.targetMin, targetMax: budget.targetMax, roster: c.students, selfId: s.id },
      ...KNOWLEDGE,
      judgments: this.book(c),
      ai,
    });
    const saved = savedOf(result, p.result.send.sources, failure?.message);
    recordAiTrace({
      app: 'homeroom',
      task: 'writeVerified',
      backend: 'pipeline',
      model: 'light',
      ms: Date.now() - tDraft0,
      ok: result.status === 'passed',
      errorCode: result.status === 'passed' ? null : result.status,
      meta: {
        status: result.status,
        chars: result.status === 'passed' ? result.text.length : 0,
        flaws: result.flaws,
        retries: Math.max(0, result.writes - 1),
        ...(result.status === 'fix-source' ? { blockedReason: result.sources.map((x) => `${x.id}:${x.reason}`).join('; ') } : {}),
        ...(result.status === 'insufficient' || result.status === 'rejected' ? { insufficientReason: result.reasons.join('; ') } : {}),
      },
    });
    this.finish(job, saved);
    // 사용량이 떨어졌거나 로그인이 풀렸으면 기다리는 학생도 보내지 않음
    if (result.status === 'failed' && failure?.stop) {
      const rest = this.waiting;
      this.waiting = [];
      for (const j of rest) this.finish(j, { status: 'error', message: failure.message });
    }
  }

  close(): void {
    this.closed = true;
    this.waiting = [];
    for (const j of this.running) j.stop.abort();
  }
}

function savedOf(r: VerifyResult, sources: SavedDraft['sources'], failure: string | undefined): Partial<SavedDraft> {
  switch (r.status) {
    case 'passed':
      return {
        status: 'ok', text: r.text, original: r.text, sources, unused: r.unused.map(({ source, reason }) => ({ source, reason })), warnings: r.findings,
        sentences: (r.draft.sentences as ((typeof r.draft.sentences)[number] & Partial<JudgedSentence>)[]).map((x): SavedSentence => ({
          text: x.text.trim(), competency: x.competency ?? '', judgment: x.judgment ?? '', evidence: x.evidence,
          strength: r.rows.find((row) => row.competency === x.competency)?.strength ?? 'once',
        })),
      };
    case 'insufficient':
      // 쓸 장면이 없음. 글을 지어내지 않고 비운 채 담임에게 장면 한 줄을 물음
      return { status: 'insufficient', message: NO_SCENE, questions: r.questions };
    case 'rejected':
      // 근거는 있으나 검사를 통과한 문장이 없음. 근거 부족으로 돌리지 않고 걸린 점을 그대로 알림. 떨어진 글은 남기지 않음
      return { status: 'rejected', message: `${r.writes}번 써 보았지만 검사를 통과한 문장이 남지 않았습니다. 걸린 점: ${tidyReasons(r.reasons)}. 다시 만들거나 「항목·메모」에서 답을 고르고 장면을 보태 주세요.` };
    case 'fix-source':
      return { status: 'fix-source', fixItems: r.sources.map((x) => ({ source: x.id, reason: x.reason })) };
    case 'failed':
      return { status: 'error', message: failure ?? 'AI의 답을 읽지 못해 초안을 만들지 못했습니다. 다시 만들어 주세요.' };
  }
}
