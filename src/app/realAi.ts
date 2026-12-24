/**
 * 실제 AI 연결: src/app/ai.ts의 AiTasks를 src/ai(runTask, KeyRing, 프로바이더)로 구현해 setRealAi()로 꽂음.
 * - 키는 keyStore의 목록 순서대로. 맨 위 키의 종류가 쓸 프로바이더이고, 같은 종류 키끼리만 순환.
 * - 모든 키가 막히면 다른 프로바이더로 넘어가지 않고 AiUnavailable(이름과 끝 4자리, 상태만. 키 값 없음).
 */
import type { Competency, ReviewIssue, Tab, VirtualStudent } from '../types';
import { setRealAi, setKeyTester, chooseAiNow, AiNotChosen, AiUnavailable, noteCalls, noteWarnings, type AiTasks, type ToneTasks, type AiQuestion, type AiStudent, type DraftInput, type DraftOutput } from './ai';
import { listKeys, setKeyStatus, last4, type KeyEntry, type KeyKind } from './keyStore';
import { work, tab, state } from './store';
import { currentModelMode, type ModelMode } from './aiChoice';
import { fixSpelling } from '../rules/spelling';
import { schoolOf } from './schoolInfo';
import {
  KeyRing, KEY_STATUS_LABEL, runTask, maxAttempts, createAnthropicProvider, createGeminiProvider, classifyAnthropicError, classifyGeminiError,
  redactSecrets, redactAiError,
  surveyKeywordsTask, virtualStudentsTask, sentencePairTask, sentencePairReviewTask, styleGuideTask, draftTask, reviewTask,
  tonePairsTask, finalizeTonePairs, toneDecisionTask, finalizeToneDecision, tonePreviewTask, tonePreviewText,
  sanitizeReviewOutput, reconcileReviewIssues, draftText, obj,
  runStaged, canRescue, UNPOLISHED_NOTE, runTwoCall,
  columnRolesTask, needsColumnRoles, chooseGeminiModels, listGeminiModels, claudeModelFor,
  isAiError,
  type AiError,
  type ToneDecision,
  type Provider, type TaskDef, type KeyStatus, type WritingMode, type Question, type StudentResponses, type SchoolInfo,
  type GeminiChoice, type GeminiModelInfo,
} from '../ai';
import { applyAiColumnRoles, buildColumnRoleQuery } from '../survey/roles';
import type { VirtualStudent as AiVirtualStudent } from '../ai/tasks/virtualStudents';
import { polishTask } from '../ai/tasks/polish';
import { compName } from '../ai/tasks/common';
import { setPolishRunner, maskTexts, type PolishRunner } from './workLogic';
import { noteDecision, stagedDecisionMeta } from './decisionLog';
import type { GeminiLikeClient } from '../ai/providers/gemini';

export interface RealAiDeps {
  /** 시험용 fetch(Anthropic·게이트웨이) */
  fetch?: typeof fetch;
  /** 시험용 Gemini 클라이언트 */
  geminiClient?: (apiKey: string) => GeminiLikeClient;
  /** 시험용 대기(재시도 사이) */
  sleep?: (ms: number) => Promise<void>;
  /** 시험용 Gemini 모델 목록(키 → 목록) */
  geminiModels?: (apiKey: string) => Promise<GeminiModelInfo[]>;
}

/** Gemini 키별로 고른 모델(이 창이 열려 있는 동안). 키 id와 끝 4자리로 구분 */
const geminiChoices = new Map<string, GeminiChoice>();
const choiceKey = (e: KeyEntry): string => `${e.id}:${last4(e)}`;

/** 시험용: 기억한 Gemini 모델 선택을 비움 */
export function forgetGeminiChoices(): void {
  geminiChoices.clear();
}

/** 이 Gemini 키로 쓸 모델(처음 한 번 목록을 받아 고르고 기억) */
async function geminiChoiceFor(entry: KeyEntry, deps: RealAiDeps): Promise<GeminiChoice> {
  const k = choiceKey(entry);
  const known = geminiChoices.get(k);
  if (known) return known;
  let list: GeminiModelInfo[];
  try {
    list = deps.geminiModels ? await deps.geminiModels(entry.value) : await listGeminiModels(entry.value);
  } catch (err) {
    throw classifyGeminiError(err, [entry.value]);
  }
  const choice = chooseGeminiModels(list);
  if (!choice) throw new AiUnavailable(`${entry.name}: 이 Gemini 키로는 글을 쓸 수 있는 AI를 찾지 못했습니다`);
  geminiChoices.set(k, choice);
  return choice;
}

type Weight = 'write' | 'light';

const KIND_NAME: Record<KeyKind, string> = { anthropic: 'Claude', gemini: 'Gemini', gateway: '직접 설정' };
const BLOCKED: KeyStatus[] = ['credit', 'spend_limit', 'invalid'];

const modeOf = (k: Tab): WritingMode => (k === 'club' ? 'club' : 'subject');

/** 프로바이더가 받지 않는 정보(과목명, 탭)는 지금 작업에서 읽음 */
/** 지금 작업의 과목·동아리 이름. 가림이 켜져 있으면 이 반 이름을 가려 보냄 */
const curTitle = (): string => {
  const w = work();
  const t = w.survey?.title.trim();
  return t ? (maskTexts(w, [t]).texts[0] ?? t) : tab() === 'club' ? '동아리' : '과목';
};

/**
 * 그 탭의 지금 작업에서 읽은 학교급·학년(280: 「중학교」 토글이 분량에만 쓰이고 AI에는 가지 않던 것).
 * 학교급을 모르면 없음(맨 앞 고정 문서는 예전 그대로)
 */
const schoolFor = (kind?: Tab): { school?: SchoolInfo } => {
  const s = schoolOf(kind ? state().works[kind] : work());
  return s ? { school: s } : {};
};

function toQuestions(qs: AiQuestion[]): Question[] {
  return qs.map((q) => ({ no: q.no, text: q.title, ...(q.choice ? { choice: true } : {}) }));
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

/**
 * 키 하나 + 무게 → 프로바이더. 모델은 앱이 정함(설정값은 쓰지 않음).
 * Claude: 쓰기 claude-opus-5-5, 가벼움 claude-sonnet-5-5. Gemini: 키로 받은 목록에서 고름(키별로 기억).
 * 직접 설정(게이트웨이): 그 목록에 Claude 고정 모델이 있으면 그것, 없으면 목록의 첫 모델.
 */
export async function providerFor(entry: KeyEntry, weight: Weight, deps: RealAiDeps = {}): Promise<Provider> {
  const want = claudeModelFor(weight);
  if (entry.kind === 'gemini') {
    const choice = await geminiChoiceFor(entry, deps);
    const model = weight === 'write' ? choice.write : choice.light;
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

const isGeminiLimitError = (err: unknown): boolean =>
  isAiError(err) && (err.kind === 'spend_limit' || err.kind === 'rate_limit' || err.status === 429);

/** 키 순환으로 작업 하나 실행 */
export async function runWithKeys<In, Out>(task: TaskDef<In, Out>, input: In, weight: Weight, deps: RealAiDeps = {}): Promise<Out> {
  return (await runWithKeysFull(task, input, weight, deps)).data;
}

/** 작업실(serve.ts)이 아직 AI를 고르지 않았다고 알리는 말 */
const isNotChosen = (err: unknown): boolean => err instanceof Error && err.message.includes('어떤 AI로 쓸지 먼저 골라 주세요');

type RunOpts = { maxAttempts?: number; /** AI를 고르는 창을 띄우지 않음(못 쓰면 코드로 대신하는 일) */ quiet?: boolean };

/**
 * runWithKeys와 같되 품질 경고(warnings)도 함께 돌려줌.
 * 아직 AI를 고르지 않았으면 그 자리에서 고르게 하고, 고른 뒤 같은 일을 한 번 더 해서 이어 감
 */
export async function runWithKeysFull<In, Out>(
  task: TaskDef<In, Out>, input: In, weight: Weight, deps: RealAiDeps = {}, opts: RunOpts = {},
): Promise<{ data: Out; warnings: string[]; calls: number; rescued?: AiError }> {
  try {
    return await runOnKeys(task, input, weight, deps, opts);
  } catch (err) {
    if (!isNotChosen(err)) throw err;
    if (opts.quiet) throw new AiNotChosen();
  }
  await chooseAiNow();
  try {
    return await runOnKeys(task, input, weight, deps, opts);
  } catch (err) {
    throw isNotChosen(err) ? new AiNotChosen() : err;
  }
}

async function runOnKeys<In, Out>(
  task: TaskDef<In, Out>, input: In, weight: Weight, deps: RealAiDeps, opts: RunOpts,
): Promise<{ data: Out; warnings: string[]; calls: number; rescued?: AiError }> {
  let calls = 0;
  /** 프로바이더 호출을 세는 겉싸개(키 순환·가벼운 모델로 내려가기까지 모두 셈) */
  const counted = (p: Provider): Provider => {
    const wrapped = Object.create(p) as Provider;
    wrapped.generateJSON = <T,>(params: Parameters<Provider['generateJSON']>[0]) => {
      calls++;
      return p.generateJSON<T>(params);
    };
    return wrapped;
  };
  const left = (): number | undefined => (opts.maxAttempts === undefined ? undefined : Math.max(1, opts.maxAttempts - calls));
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
      const p = await providerFor(entry, weight, deps);
      try {
        return await runTask(counted(p), task, input, { maxAttempts: left() });
      } catch (err) {
        // 무료 Gemini 키는 pro 한도가 0이거나 작아 쓰기(pro)가 429로 막히기 쉬우므로, 같은 키로 가벼운 모델(flash)로 내려가 다시 시도(키는 막지 않음)
        if (entry.kind === 'gemini' && weight === 'write' && isGeminiLimitError(err)) {
          const fallback = await providerFor(entry, 'light', deps);
          if (fallback.model !== p.model && (opts.maxAttempts === undefined || calls < opts.maxAttempts)) {
            return await runTask(counted(fallback), task, input, { maxAttempts: left() });
          }
        }
        throw err;
      }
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
  if (res.status === 'ok') return { ...res.value, calls };
  if (res.status === 'ask') throw new AiUnavailable(blockedMessage(kind, listKeys().filter((k) => k.kind === kind)));
  // 화면에는 message만 쓰지만, 키 값이 섞였을 수 있어 가린 오류로 던짐
  throw redactAiError(res.error, secrets);
}

/** 표현 월드컵 한 번(한 쌍)의 실제 AI 호출 상한: 첫 생성·되읽기·재생성·키 순환·Gemini 내려가기까지 합산 */
export const PAIR_CALL_BUDGET = 7;
/** 되읽기 뒤 재생성 시도 상한 */
const PAIR_REGEN_ATTEMPTS = 2;

/** 실패한 호출도 프로바이더를 부른 만큼 예산에 넣음(모르면 1) */
const callsOfError = (err: unknown): number => (err && typeof err === 'object' && typeof (err as { calls?: unknown }).calls === 'number' ? (err as { calls: number }).calls : 1);

/** 정한 말투가 있으면 초안을 단계로 나누어 씀. 한 번에 쓰는 예전 방식과 비교할 때만 끔 */
let stagedDraft = true;
export function setStagedDraft(on: boolean): void {
  stagedDraft = on;
}

/**
 * 생성 1번 + 검증 1번 경로(접수41 시험판 → 접수45 가벼운 모델 기본).
 * null(기본) = 자동: 이 컴퓨터의 학생부 작업실에서 모델 방식이 「빠르게(기본)」이면 이 경로, 「꼼꼼하게」이거나 모르면 단계 쓰기(runStaged).
 * true/false는 방식과 상관없이 켜고 끔(시험·비교용)
 */
let twoCallDraft: boolean | null = null;
export function setTwoCallDraft(on: boolean | null): void {
  twoCallDraft = on;
}
/** 지금 설정(null이면 자동) */
export function isTwoCallDraft(): boolean | null {
  return twoCallDraft;
}
let modelModeProbe: () => Promise<ModelMode | null> = currentModelMode;
/** 시험용: 모델 방식을 알아내는 함수를 바꿈(null이면 원래대로) */
export function setModelModeProbe(fn: (() => Promise<ModelMode | null>) | null): void {
  modelModeProbe = fn ?? currentModelMode;
}
/** 이번 초안을 생성 1번 + 검증 1번으로 쓸지 */
export async function useTwoCallDraft(): Promise<boolean> {
  if (twoCallDraft !== null) return twoCallDraft;
  try {
    return (await modelModeProbe()) === 'fast';
  } catch {
    return false;
  }
}

/** 시험판(생성 1번 + 검증 1번)으로 초안을 씀 */
async function draftInTwoCalls(a: DraftInput, tone: ToneDecision, deps: RealAiDeps): Promise<DraftOutput> {
  let calls = 0;
  const res = await runTwoCall(
    async (task, input, weight) => {
      if (task.name === 'twoCallGenerate') a.onPhase?.('write');
      if (task.name === 'twoCallVerify') a.onPhase?.('verify');
      const r = await runWithKeysFull(task, input, weight, deps);
      calls += r.calls;
      return r.data;
    },
    {
      mode: modeOf(a.kind),
      subjectName: a.title,
      ...(a.school ? { school: a.school } : schoolFor(a.kind)),
      questions: toQuestions(a.questions),
      student: toStudent(a.student, a.questions),
      competencyOrder: a.order,
      targetBytes: a.targetBytes,
      maxBytes: a.limitBytes,
      tone,
      classActivities: a.classActivities,
      meansPlan: a.meansPlan,
      instructions: a.instructions,
      ...(a.unitHints?.length ? { unitHints: a.unitHints } : {}),
    },
    (err) => err instanceof AiUnavailable || canRescue(err),
  );
  if (!res.enough) {
    const reason = res.insufficientReason.trim();
    return noteCalls({ enough: false, comps: [], picked: [], draft: '', ...(reason ? { warnings: [reason] } : {}) }, calls);
  }
  return noteCalls({
    enough: true,
    comps: res.judged.map((j) => ({ name: j.competency, reason: j.judgment, questions: j.questionNos })),
    picked: res.picked,
    draft: res.sentences.join(' '),
  }, calls);
}

const STAGE3_NAME = { not_in_response: '응답에 없음', exaggerated: '부풀림' } as const;

/** 단계를 나누어 쓰기: 단계마다 키 순환을 거치고, 검수까지 끝난 글을 돌려줌 */
async function draftInStages(a: DraftInput, tone: ToneDecision, deps: RealAiDeps): Promise<DraftOutput> {
  let calls = 0;
  const res = await runStaged(
    async (task, input, weight) => {
      if (task.name === 'material' || task.name === 'write' || task.name === 'read' || task.name === 'verify') {
        a.onPhase?.(task.name);
      }
      const r = await runWithKeysFull(task, input, weight, deps);
      calls += r.calls;
      return r.data;
    },
    {
      mode: modeOf(a.kind),
      subjectName: a.title,
      ...(a.school ? { school: a.school } : schoolFor(a.kind)),
      questions: toQuestions(a.questions),
      student: toStudent(a.student, a.questions),
      competencyOrder: a.order,
      targetBytes: a.targetBytes,
      maxBytes: a.limitBytes,
      tone,
      classActivities: a.classActivities,
      meansPlan: a.meansPlan,
      instructions: a.instructions,
      ...(a.unitHints?.length ? { unitHints: a.unitHints } : {}),
    },
    // 키가 모두 막힌 것도 한도이므로 앞 단계의 글을 살림
    (err) => err instanceof AiUnavailable || canRescue(err),
  );
  // 268a: 왜 이 글이 나왔는지(글감 분량 판정·분량 보호로 막은 고침)를 ai-trace.jsonl에 남김
  noteDecision('초안 단계 결과', stagedDecisionMeta(res));
  if (!res.enough) {
    const reason = res.insufficientReason.trim();
    return noteCalls({ enough: false, comps: [], picked: [], draft: '', ...(reason ? { warnings: [reason] } : {}) }, calls);
  }
  const rescued = res.rescued === undefined ? undefined : redactSecrets(res.rescued instanceof Error ? res.rescued.message : '실패', listKeys().map((k) => k.value));
  const review = res.open.map((x): ReviewIssue => (x.kind === 'rule'
    ? { stage: 2, quote: x.quote, message: x.reason, basis: x.clause }
    : { stage: 3, quote: x.quote, message: `${STAGE3_NAME[x.kind]}: ${x.reason}` }));
  const written = res.judged.filter((j) => j.kept && j.competency);
  return noteCalls({
    enough: true,
    // 글에 쓴 역량(판단이 글에 남은 것)은 교사의 판단을, 쓰지 않은 역량은 근거 한 줄을 보임. 화면은 picked로 둘을 나눔
    comps: [
      ...written.map((j) => ({ name: j.competency, reason: j.judgment, questions: j.questionNos })),
      ...res.competencies.filter((c) => !written.some((j) => compName(j.competency) === compName(c.name))).map((c) => ({ name: c.name, reason: c.reason, questions: c.questionNos })),
    ],
    picked: [...new Set(written.map((j) => j.competency))],
    draft: res.sentences.join(' '),
    // 끝까지 읽고 맞대어 보지 못한 글은 검수가 끝난 것으로 치지 않음
    ...(rescued === undefined ? { staged: { first: res.first, changes: res.changes, review } } : { rescued, warnings: [UNPOLISHED_NOTE] }),
  }, calls);
}

/** AiTasks 구현 */
export function makeRealAi(deps: RealAiDeps = {}): AiTasks & ToneTasks {
  const impl = makeRealAiInner(deps);
  const inner = impl.draft.bind(impl);
  // 접수45: 어느 쓰기 경로든 비표준 표기(대표값 등)는 초안에서 바로 고침(뜻이 바뀌지 않는 말만. rules/spelling.ts)
  impl.draft = async (a) => {
    const out = await inner(a);
    if (out.draft) out.draft = fixSpelling(out.draft);
    return out;
  };
  return impl;
}

function makeRealAiInner(deps: RealAiDeps): AiTasks & ToneTasks {
  return {
    async keywords({ kind, questions, students }) {
      const out = await runWithKeys(
        surveyKeywordsTask(),
        { mode: modeOf(kind), subjectName: curTitle(), ...schoolFor(kind), questions: toQuestions(questions), students: students.map((s) => toStudent(s, questions)) },
        'light',
        deps,
      );
      return out.candidates.map((c) => {
        const candidate = {
          id: c.id,
          name: c.name,
          core: c.coreCompetency.replace(/\s*역량$/, ''),
          example: c.examples[0]?.quote ?? c.description,
        };
        return candidate satisfies Competency;
      });
    },

    async virtualStudents({ questions, students, order }) {
      const out = await runWithKeys(
        virtualStudentsTask,
        {
          mode: modeOf(tab()),
          subjectName: curTitle(),
          ...schoolFor(),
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

    async sentencePair({ questions, student, comp, chosen, carried, rejected, base, requests, globalRequests, trail }) {
      const aiStudent = toAiVirtual(student);
      const aiQs = toQuestions(questions);
      const pairInput = {
        mode: modeOf(tab()),
        subjectName: curTitle(),
        ...schoolFor(),
        student: aiStudent,
        questions: aiQs,
        competency: comp,
        chosenSentences: chosen,
        carriedSentences: carried,
        rejectedSentences: rejected,
        refineFrom: base,
        requests,
        globalRequests,
        choiceTrail: trail,
      };
      // 4-33(라): 첫 생성 → 경량 모델 되읽기 → 부자연스러우면 1회 재생성. 실제 프로바이더 호출 수(키 순환·Gemini 내려가기 포함)를
      // used로 세고 PAIR_CALL_BUDGET을 넘기지 않음. 예산이 모자라거나 실패하면 마지막 후보를 쓰고 그 사실을 경고로 남김(화면에 보임)
      const warnings: string[] = [];
      let used = 0;
      const left = (): number => PAIR_CALL_BUDGET - used;
      const first = await runWithKeysFull(sentencePairTask, pairInput, 'write', deps, { maxAttempts: Math.min(maxAttempts(sentencePairTask), left()) });
      used += first.calls;
      let out = first.data;
      const answerSummary = aiStudent.answers.map((a) => `문항 ${a.questionNo}: ${a.text}`).join('\n');
      if (left() < 1) {
        warnings.push('호출 한도에 닿아 표현 되읽기 검토를 하지 못했습니다');
      } else {
        let rev: { natural: boolean; issues: string[] } | null = null;
        try {
          const r = await runWithKeysFull(
            sentencePairReviewTask,
            { mode: pairInput.mode, ...(pairInput.school ? { school: pairInput.school } : {}), competency: comp, studentAnswers: answerSummary, options: [out.options[0]!.text, out.options[1]!.text] },
            'light',
            deps,
            { maxAttempts: Math.min(maxAttempts(sentencePairReviewTask), left()) },
          );
          used += r.calls;
          rev = r.data;
        } catch (err) {
          used += callsOfError(err);
          if (err instanceof AiUnavailable) throw err;
          warnings.push('표현 되읽기 검토에 실패해 처음 받은 표현을 보입니다');
        }
        if (rev && !rev.natural && rev.issues.length > 0) {
          if (left() < 1) {
            warnings.push('호출 한도에 닿아 어색한 표현을 다시 쓰지 못했습니다');
          } else {
            try {
              const retryRes = await runWithKeysFull(
                sentencePairTask,
                {
                  ...pairInput,
                  rejectedSentences: [...pairInput.rejectedSentences, out.options[0]!.text, out.options[1]!.text],
                  reviewFeedback: rev.issues,
                },
                'write',
                deps,
                { maxAttempts: Math.min(PAIR_REGEN_ATTEMPTS, left()) },
              );
              used += retryRes.calls;
              out = retryRes.data;
            } catch (err) {
              used += callsOfError(err);
              if (err instanceof AiUnavailable) throw err;
              warnings.push('어색한 표현을 다시 쓰는 데 실패해 처음 받은 표현을 보입니다');
            }
          }
        }
      }
      return noteWarnings(noteCalls([out.options[0]!.text, out.options[1]!.text] as [string, string], used), warnings);
    },

    async styleGuide({ chosen, toneSamples, requests }) {
      const out = await runWithKeys(
        styleGuideTask,
        {
          mode: modeOf(tab()),
          subjectName: curTitle(),
          ...schoolFor(),
          chosenSentences: chosen,
          pastWritings: toneSamples.filter((t) => t.trim()),
          requests,
        },
        'write',
        deps,
      );
      return out.text;
    },

    async tonePairs({ kind, questions, materials, seed }) {
      const input = { mode: modeOf(kind), subjectName: curTitle(), ...schoolFor(kind), questions: toQuestions(questions), materials, seed };
      return finalizeTonePairs(input, await runWithKeys(tonePairsTask, input, 'write', deps)).pairs;
    },

    async toneDecide({ kind, pairs, picks, pastWritings, requests }) {
      const input = { mode: modeOf(kind), subjectName: curTitle(), ...schoolFor(kind), pairs, picks, pastWritings, requests };
      return finalizeToneDecision(input, await runWithKeys(toneDecisionTask, input, 'write', deps)).decision;
    },

    async tonePreview({ kind, tone, material, activities }) {
      // 280: 학교급·학년과 선생님이 넣은 수업 활동을 함께 넘김(지어낼 때 그 학교급·학년 교육과정 안에서만)
      const input = { mode: modeOf(kind), subjectName: curTitle(), ...schoolFor(kind), tone, material, ...(activities?.length ? { activities } : {}) };
      return tonePreviewText(await runWithKeys(tonePreviewTask, input, 'write', deps));
    },

    async draft(a) {
      if (a.tone && (await useTwoCallDraft())) return draftInTwoCalls(a, a.tone, deps);
      if (stagedDraft && a.tone) return draftInStages(a, a.tone, deps);
      const { data: out, warnings, calls, rescued } = await runWithKeysFull(
        draftTask,
        {
          mode: modeOf(a.kind),
          subjectName: a.title,
          ...(a.school ? { school: a.school } : schoolFor(a.kind)),
          questions: toQuestions(a.questions),
          student: toStudent(a.student, a.questions),
          competencyOrder: a.order,
          styleGuide: a.styleGuide,
          targetBytes: a.targetBytes,
          maxBytes: a.limitBytes,
          sampleSentences: a.samples,
          classActivities: a.classActivities,
          meansPlan: a.meansPlan,
          tone: a.tone,
          requests: a.requests,
          instructions: a.instructions,
          ...(a.unitHints?.length ? { unitHints: a.unitHints } : {}),
        },
        'write',
        deps,
        { maxAttempts: a.maxCalls },
      );
      if (out.status !== 'ok') {
        const reason = out.insufficientReason.trim();
        const allWarnings = reason ? [...warnings, reason] : warnings;
        return noteCalls({ enough: false, comps: [], picked: [], draft: '', ...(allWarnings.length ? { warnings: allWarnings } : {}) }, calls);
      }
      const result = {
        enough: true,
        comps: out.evidencedCompetencies.map((c) => ({ name: c.name, reason: c.reason, questions: c.questionNos })),
        picked: out.selected,
        draft: draftText(out),
        warnings,
        // 화면에 보일 수 있으므로 키를 가린 말만
        ...(rescued ? { rescued: redactAiError(rescued, listKeys().map((k) => k.value)).message } : {}),
      };
      return noteCalls(result, calls);
    },

    async review({ kind, title, questions, student, draft, classActivities }) {
      const { data: out, calls } = await runWithKeysFull(
        reviewTask,
        {
          mode: modeOf(kind),
          // 쓰는 동안 다른 작업을 열 수 있으므로 지금 작업이 아니라 이 학생이 든 작업의 과목 이름을 씀
          subjectName: title?.trim() || curTitle(),
          ...schoolFor(kind),
          questions: toQuestions(questions),
          student: toStudent(student, questions),
          draft,
          classActivities,
        },
        'light',
        deps,
      );
      const clean = sanitizeReviewOutput(out);
      // 7-9: AI 이유가 쌍점·기호로 시작해도 「부풀림: :…」처럼 겹치지 않게 앞 기호를 지움
      const tidy = (x: string): string => x.trim().replace(/^[:：;,.·\-–—\s]+/, '');
      const withFix = (reason: string, fix: string): string => (fix.trim() ? `${tidy(reason)} → ${fix.trim()}` : tidy(reason));
      const rawIssues: ReviewIssue[] = [
        ...clean.violations.map((v): ReviewIssue => ({ stage: 2, quote: v.quote, message: withFix(v.reason, v.suggestion), basis: v.clause })),
        ...clean.evidenceIssues.map(
          (e): ReviewIssue => ({
            stage: 3,
            quote: e.quote,
            message: withFix(`${e.type === 'exaggerated' ? '부풀림' : '응답에 없음'}: ${tidy(e.reason)}`, e.suggestion),
          }),
        ),
      ];
      const issues = reconcileReviewIssues(rawIssues, draft);
      return noteCalls(issues, calls);
    },

    async columnRoles({ table, detected, extraNames }) {
      const q = buildColumnRoleQuery(table, detected, { extraNames });
      if (!needsColumnRoles(q)) return detected;
      try {
        const answer = (await runWithKeysFull(columnRolesTask, q, 'light', deps, { quiet: true })).data;
        return applyAiColumnRoles(table, detected, answer, q);
      } catch {
        // 키가 없거나 막혔거나 응답이 틀리면 코드 판별 그대로: 「확인 필요」 칸은 선생님이 정함
        return detected;
      }
    },
  };
}

/** 교정 단계 실행기(경량 모델) */
export function makePolishRunner(deps: RealAiDeps = {}): PolishRunner {
  return async (a) => {
    const { data, calls } = await runWithKeysFull(
      polishTask,
      {
        mode: modeOf(a.kind),
        recordKind: a.recordKind,
        subjectName: a.title.trim() || curTitle(),
        ...schoolFor(a.kind),
        questions: toQuestions(a.questions),
        student: toStudent(a.student, a.questions),
        draft: a.draft,
        maxBytes: a.limitBytes,
        codeIssues: a.codeIssues,
        reviewIssues: a.reviewIssues,
        styleSamples: a.samples,
        classActivities: a.classActivities,
        customBanned: a.customBanned,
        targetBytes: a.targetBytes,
        meansPlan: a.meansPlan,
      },
      'light',
      deps,
    );
    return noteCalls(data, calls);
  };
}

/** main.ts가 부름: 작업 여섯 개와 설정 화면 「시험」을 꽂음 */
export function installRealAi(deps: RealAiDeps = {}): AiTasks {
  const impl = makeRealAi(deps);
  setRealAi(impl, { usesKeys: true });
  setPolishRunner(makePolishRunner(deps));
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
    // Gemini는 시험할 때마다 모델 목록을 다시 받아 고름(키를 바꿨거나 새 모델이 나왔을 때)
    if (entry.kind === 'gemini') geminiChoices.delete(choiceKey(entry));
    const p = await providerFor(entry, 'light', deps);
    await p.generateJSON({
      system: '연결 시험. {"ok": true}만 돌려준다.',
      cacheable: '',
      user: '연결 시험',
      schema: PING_SCHEMA,
      effort: 'low',
      // 생각(thinking)도 이 한도 안에서 쓰므로 넉넉히: 모자라면 「잘림」으로 실패해 키가 안 되는 것처럼 보임
      maxTokens: 2048,
    });
    setKeyStatus(entry.id, 'ok');
    // 모델 이름은 화면에 보이지 않음
    return { ok: true, message: KEY_STATUS_LABEL.ok };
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
