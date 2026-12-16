/**
 * 실제 AI 연결: src/app/ai.ts의 AiTasks를 src/ai(runTask, KeyRing, 프로바이더)로 구현해 setRealAi()로 꽂음.
 * - 키는 keyStore의 목록 순서대로. 맨 위 키의 종류가 쓸 프로바이더이고, 같은 종류 키끼리만 순환.
 * - 모든 키가 막히면 다른 프로바이더로 넘어가지 않고 AiUnavailable(이름과 끝 4자리, 상태만. 키 값 없음).
 */
import type { Competency, ReviewIssue, Tab, VirtualStudent } from '../types';
import { setRealAi, setKeyTester, AiUnavailable, type AiTasks, type AiQuestion, type AiStudent } from './ai';
import { listKeys, setKeyStatus, last4, type KeyEntry, type KeyKind } from './keyStore';
import { settings } from './settings';
import { work, tab } from './store';
import {
  KeyRing, KEY_STATUS_LABEL, runTask, createAnthropicProvider, createGeminiProvider, classifyAnthropicError, classifyGeminiError,
  redactSecrets, redactAiError,
  keywordsTask, virtualStudentsTask, sentencePairTask, styleGuideTask, draftTask, reviewTask, draftText, obj,
  isAiError,
  type Provider, type TaskDef, type KeyStatus, type WritingMode, type Question, type StudentResponses,
} from '../ai';
import type { VirtualStudent as AiVirtualStudent } from '../ai/tasks/virtualStudents';
import type { GeminiLikeClient } from '../ai/providers/gemini';

export interface RealAiDeps {
  /** 시험용 fetch(Anthropic·게이트웨이) */
  fetch?: typeof fetch;
  /** 시험용 Gemini 클라이언트 */
  geminiClient?: (apiKey: string) => GeminiLikeClient;
  /** 시험용 대기(재시도 사이) */
  sleep?: (ms: number) => Promise<void>;
}

type Weight = 'write' | 'light';

const KIND_NAME: Record<KeyKind, string> = { anthropic: 'Claude', gemini: 'Gemini', gateway: '직접 설정' };
const BLOCKED: KeyStatus[] = ['credit', 'spend_limit', 'invalid'];

const modeOf = (k: Tab): WritingMode => (k === 'club' ? 'club' : 'subject');

/** 프로바이더가 받지 않는 정보(과목명, 탭)는 지금 작업에서 읽음 */
const curTitle = (): string => work().survey?.title.trim() || (tab() === 'club' ? '동아리' : '과목');

function toQuestions(qs: AiQuestion[]): Question[] {
  return qs.map((q) => ({ no: q.no, text: q.title }));
}

function toStudent(s: AiStudent, qs: AiQuestion[]): StudentResponses {
  const nos = qs.length ? qs.map((q) => q.no) : Object.keys(s.answers).map(Number);
  return { label: s.label, answers: nos.map((no) => ({ no, text: s.answers[no] ?? '' })) };
}

function toAiVirtual(v: VirtualStudent): AiVirtualStudent {
  return {
    label: v.name,
    competencies: v.comps,
    answers: Object.entries(v.answers).map(([no, text]) => ({ questionNo: Number(no), text, sourceStudents: [] })),
  };
}

/** 키 하나 + 무게 → 프로바이더 */
export function providerFor(entry: KeyEntry, weight: Weight, deps: RealAiDeps = {}): Provider {
  const s = settings();
  const want = weight === 'write' ? s.modelWrite : s.modelLight;
  if (entry.kind === 'gemini') {
    const model = weight === 'write' ? s.geminiWrite : s.geminiLight;
    if (!model) throw new AiUnavailable('설정에서 Gemini 모델을 넣어 주세요');
    return createGeminiProvider({ apiKey: entry.value, model, client: deps.geminiClient?.(entry.value) });
  }
  if (entry.kind === 'gateway') {
    const cfg = entry.gateway;
    if (!cfg || !cfg.models.length) throw new AiUnavailable(`${entry.name}: 직접 설정의 모델이 없습니다`);
    const model = cfg.models.includes(want) ? want : cfg.models[0]!;
    return createAnthropicProvider({
      apiKey: entry.value,
      model,
      baseUrl: cfg.baseUrl,
      authHeader: cfg.authHeader,
      compat: cfg.compat,
      refusalFallback: false,
      fetch: deps.fetch,
    });
  }
  return createAnthropicProvider({ apiKey: entry.value, model: want, fetch: deps.fetch });
}

function blockedMessage(kind: KeyKind, keys: KeyEntry[]): string {
  const list = keys.map((k) => `${k.name} …${last4(k)} ${KEY_STATUS_LABEL[k.status]}`).join(', ');
  return `${KIND_NAME[kind]} 키가 모두 막혔습니다(${list})`;
}

/** 쓸 키 목록(맨 위 키의 종류와 같은 것만, 목록 순서) */
function activeKeys(): { kind: KeyKind; keys: KeyEntry[] } {
  const all = listKeys();
  if (!all.length) throw new AiUnavailable('API 키가 없습니다');
  const kind = all[0]!.kind;
  return { kind, keys: all.filter((k) => k.kind === kind) };
}

/** 키 순환으로 작업 하나 실행 */
export async function runWithKeys<In, Out>(task: TaskDef<In, Out>, input: In, weight: Weight, deps: RealAiDeps = {}): Promise<Out> {
  const { kind, keys } = activeKeys();
  const usable = keys.filter((k) => !BLOCKED.includes(k.status));
  if (!usable.length) throw new AiUnavailable(blockedMessage(kind, keys));
  // 같은 값의 키가 둘이어도 첫 것으로 충분
  const byValue = new Map(usable.map((k) => [k.value.trim(), k] as const));
  const secrets = keys.map((k) => k.value);
  const ring = new KeyRing(kind === 'gemini' ? 'gemini' : 'anthropic', usable.map((k) => ({ id: k.id, label: k.name, value: k.value })));
  const res = await ring.run(
    async (value) => {
      const entry = byValue.get(value)!;
      const p = providerFor(entry, weight, deps);
      return (await runTask(p, task, input)).data;
    },
    { sleep: deps.sleep },
  );
  // 키 상태를 보관소에 반영(값 없음)
  for (const st of res.keys) {
    const before = usable.find((k) => k.id === st.id);
    if (before && (before.status !== st.status || (st.lastError ?? '') !== (before.lastError ?? ''))) {
      // 오류 글에 키 값이 섞여 있어도 저장 전에 가림
      setKeyStatus(st.id, st.status, st.status === 'ok' || !st.lastError ? undefined : redactSecrets(st.lastError, secrets));
    }
  }
  if (res.status === 'ok') return res.value;
  if (res.status === 'ask') throw new AiUnavailable(blockedMessage(kind, listKeys().filter((k) => k.kind === kind)));
  // 화면에는 message만 쓰지만, 키 값이 섞였을 수 있어 가린 오류로 던짐
  throw redactAiError(res.error, secrets);
}

/** AiTasks 구현 */
export function makeRealAi(deps: RealAiDeps = {}): AiTasks {
  return {
    async keywords({ kind, questions, students }) {
      const out = await runWithKeys(
        keywordsTask,
        { mode: modeOf(kind), subjectName: curTitle(), questions: toQuestions(questions), students: students.map((s) => toStudent(s, questions)) },
        'light',
        deps,
      );
      return out.candidates.map(
        (c): Competency => ({
          name: c.name,
          core: c.coreCompetency.replace(/\s*역량$/, ''),
          example: c.examples[0]?.quote ?? c.description,
        }),
      );
    },

    async virtualStudents({ questions, students, order }) {
      const out = await runWithKeys(
        virtualStudentsTask,
        {
          mode: modeOf(tab()),
          subjectName: curTitle(),
          questions: toQuestions(questions),
          students: students.map((s) => toStudent(s, questions)),
          competencyOrder: order,
        },
        'write',
        deps,
      );
      return out.students.map(
        (v): VirtualStudent => ({
          name: v.label,
          comps: v.competencies,
          answers: Object.fromEntries(v.answers.map((a) => [a.questionNo, a.text])),
        }),
      );
    },

    async sentencePair({ student, comp, chosen, rejected, base, request }) {
      const out = await runWithKeys(
        sentencePairTask,
        {
          mode: modeOf(tab()),
          subjectName: curTitle(),
          student: toAiVirtual(student),
          competency: comp,
          chosenSentences: chosen,
          rejectedSentences: rejected,
          refineFrom: base,
          request,
        },
        'write',
        deps,
      );
      return [out.options[0]!.text, out.options[1]!.text];
    },

    async styleGuide({ chosen, toneSamples, requests }) {
      const out = await runWithKeys(
        styleGuideTask,
        {
          mode: modeOf(tab()),
          subjectName: curTitle(),
          chosenSentences: chosen,
          pastWritings: toneSamples.filter((t) => t.trim()),
          requests,
        },
        'write',
        deps,
      );
      return out.text;
    },

    async draft(a) {
      const out = await runWithKeys(
        draftTask,
        {
          mode: modeOf(a.kind),
          subjectName: a.title,
          questions: toQuestions(a.questions),
          student: toStudent(a.student, a.questions),
          competencyOrder: a.order,
          styleGuide: a.styleGuide,
          targetBytes: a.targetBytes,
          maxBytes: a.limitBytes,
          instruction: a.instruction,
        },
        'write',
        deps,
      );
      if (out.status !== 'ok') return { enough: false, comps: [], picked: [], draft: '' };
      return {
        enough: true,
        comps: out.evidencedCompetencies.map((c) => ({ name: c.name, reason: c.reason, questions: c.questionNos })),
        picked: out.selected,
        draft: draftText(out),
      };
    },

    async review({ kind, questions, student, draft }) {
      const out = await runWithKeys(
        reviewTask,
        {
          mode: modeOf(kind),
          subjectName: curTitle(),
          questions: toQuestions(questions),
          student: toStudent(student, questions),
          draft,
        },
        'light',
        deps,
      );
      const withFix = (reason: string, fix: string): string => (fix.trim() ? `${reason} → ${fix.trim()}` : reason);
      const issues: ReviewIssue[] = [
        ...out.violations.map((v): ReviewIssue => ({ stage: 2, quote: v.quote, message: withFix(v.reason, v.suggestion), basis: v.clause })),
        ...out.evidenceIssues.map(
          (e): ReviewIssue => ({
            stage: 3,
            quote: e.quote,
            message: withFix(`${e.type === 'exaggerated' ? '부풀림' : '응답에 없음'}: ${e.reason}`, e.suggestion),
          }),
        ),
      ];
      return issues;
    },
  };
}

/** main.ts가 부름: 작업 여섯 개와 설정 화면 「시험」을 꽂음 */
export function installRealAi(deps: RealAiDeps = {}): AiTasks {
  const impl = makeRealAi(deps);
  setRealAi(impl);
  setKeyTester((k) => testKey(k, deps));
  return impl;
}

/* ───── 설정 화면 「시험」 ───── */

const PING_SCHEMA = obj({ ok: { type: 'boolean' } });

const STATUS_OF: Partial<Record<string, KeyStatus>> = {
  credit: 'credit',
  spend_limit: 'spend_limit',
  invalid_key: 'invalid',
  rate_limit: 'temporary',
  overloaded: 'temporary',
  network: 'temporary',
};

/** 키 하나로 가장 싼 호출 한 번. 결과를 키 상태에 반영 */
export async function testKey(entry: KeyEntry, deps: RealAiDeps = {}): Promise<{ ok: boolean; message: string }> {
  try {
    const p = providerFor(entry, 'light', deps);
    await p.generateJSON({
      system: '연결 시험. {"ok": true}만 돌려준다.',
      cacheable: '',
      user: '연결 시험',
      schema: PING_SCHEMA,
      effort: 'low',
      maxTokens: 256,
    });
    setKeyStatus(entry.id, 'ok');
    return { ok: true, message: `${KEY_STATUS_LABEL.ok} · ${p.model}` };
  } catch (raw) {
    if (raw instanceof AiUnavailable) return { ok: false, message: raw.message };
    const err = isAiError(raw)
      ? redactAiError(raw, [entry.value])
      : entry.kind === 'gemini'
        ? classifyGeminiError(raw, [entry.value])
        : classifyAnthropicError(raw, [entry.value]);
    const st = STATUS_OF[err.kind];
    if (st) setKeyStatus(entry.id, st, err.message);
    return { ok: false, message: st ? `${KEY_STATUS_LABEL[st]}: ${err.message}` : err.message };
  }
}
