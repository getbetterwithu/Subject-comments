/**
 * 스킬 실행 진입점 코어: 앱의 실제 TaskDef.build / check / softCheck 및 src/rules 검사를 그대로 호출한다.
 * 개인정보·API 키·네트워크 호출·브라우저 실행 없음(순수 로컬 결정론적 조립·검증).
 */
import {
  CACHEABLE_PREFIX,
  columnRolesTask,
  draftTask,
  keywordsTask,
  maxAttempts,
  reviewTask,
  sentencePairReviewTask,
  sentencePairTask,
  styleGuideTask,
  virtualStudentsTask,
  type TaskDef,
} from '../src/ai/tasks';
import { polishTask } from '../src/ai/tasks/polish';
import { AVOID_CATEGORY } from '../src/app/workLogic';
import {
  activityMissingReason,
  meansProblems,
  sizeReason,
  usedActivities,
} from '../src/rules/activityUse';
import {
  byteLimit,
  checkText,
  niceBytes,
  toleratedMax,
  type RecordKind,
} from '../src/rules/check';
import {
  checkQuality,
  shortSentenceIssues,
} from '../src/rules/qualityRules';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TASK_MAP: Record<string, TaskDef<any, any>> = {
  keywords: keywordsTask,
  virtualStudents: virtualStudentsTask,
  sentencePair: sentencePairTask,
  sentencePairReview: sentencePairReviewTask,
  styleGuide: styleGuideTask,
  draft: draftTask,
  review: reviewTask,
  polish: polishTask,
  columnRoles: columnRolesTask,
};

export type SkillTaskName = keyof typeof TASK_MAP;

export function listSkillTasks(): {
  commands: string[];
  tasks: { name: string; retryOnCheck: number; maxAttempts: number }[];
} {
  return {
    commands: ['--list', 'build <task>', 'validate <task>', 'check'],
    tasks: Object.values(TASK_MAP).map((t) => ({
      name: t.name,
      retryOnCheck: t.retryOnCheck ?? 0,
      maxAttempts: maxAttempts(t),
    })),
  };
}

function getTask(name: string): TaskDef<unknown, unknown> {
  const task = TASK_MAP[name];
  if (!task) {
    throw new Error(`알 수 없는 작업: ${name} (가능: ${Object.keys(TASK_MAP).join(', ')})`);
  }
  return task;
}

/** 실제 앱의 task.build(input)을 호출해 조립된 system/user/schema를 돌려준다. */
export function runSkillBuild(
  taskName: string,
  input: unknown,
  opts: { includeCacheable?: boolean } = {},
) {
  const task = getTask(taskName);
  const req = task.build(input);
  return {
    task: task.name,
    ...(opts.includeCacheable === false ? {} : { cacheable: CACHEABLE_PREFIX }),
    system: req.system,
    user: req.user,
    schema: req.schema,
    effort: req.effort,
    maxTokens: req.maxTokens,
    retryOnCheck: task.retryOnCheck ?? 0,
    maxAttempts: maxAttempts(task),
  };
}

/** 실제 앱의 task.check(output, input)과 task.softCheck(output, input)을 실행한다. */
export function runSkillValidate(
  taskName: string,
  payload: { input: unknown; output: unknown },
) {
  const task = getTask(taskName);
  const hard = task.check ? task.check(payload.output, payload.input) : [];
  const soft = task.softCheck ? task.softCheck(payload.output, payload.input) : { fix: [], note: [] };
  return {
    task: task.name,
    ok: hard.length === 0 && soft.fix.length === 0,
    hard,
    soft,
  };
}

export interface SkillCheckInput {
  text: string;
  mode?: 'subject' | 'club';
  common?: boolean;
  firstSemesterText?: string;
  targetBytes?: number;
  maxBytes?: number;
  activities?: string[];
  /** 4회차: 응답이 아주 알찬 학생(3순위 문제 만들기 허용)인가 */
  top?: boolean;
  samples?: string[];
  questionTexts?: string[];
  avoidWords?: string[];
}

/** 초안 텍스트에 대해 앱의 코드 검사(checkText · checkQuality · shortSentence · activityUse · 분량 ±10% · 수단 순위)를 한 번에 실행한다. */
export function runSkillCheck(input: SkillCheckInput) {
  const text = typeof input.text === 'string' ? input.text : '';
  const kind: RecordKind = input.mode === 'club' ? 'club' : input.common ? 'commonSubject' : 'subject';
  // 280: 앱과 같은 한도. 과목은 기준(한 학기 750 / 1·2학기 합산 1,500)의 +10%, 동아리는 기준 그대로
  const base = byteLimit(kind, input.firstSemesterText ?? '');
  const limit = input.maxBytes ?? (kind === 'club' ? base : toleratedMax(base));
  const custom = input.avoidWords?.length ? [{ words: input.avoidWords, category: AVOID_CATEGORY }] : [];
  const ruleRes = checkText(text, { kind, firstSemesterText: input.firstSemesterText, limit, custom });
  const qualityIssues = checkQuality(text, {
    samples: input.samples,
    activities: input.activities,
    questionTexts: input.questionTexts,
  });
  const shortIssues = shortSentenceIssues(text);
  const acts = (input.activities ?? []).map((a) => a.trim()).filter(Boolean);
  const used = usedActivities(text, acts);
  const activityMissing = activityMissingReason(text, acts);
  const bytes = niceBytes(text);
  const size = input.targetBytes ? sizeReason(bytes, input.targetBytes) : null;
  const means = acts.length ? meansProblems(text, acts, !!input.top) : { block: [], warn: [] };

  const qualityBlocks = qualityIssues.filter((q) => q.level === 'block');
  const qualityWarns = qualityIssues.filter((q) => q.level === 'warn');
  const blockingCount =
    ruleRes.issues.length +
    qualityBlocks.length +
    shortIssues.length +
    (activityMissing ? 1 : 0) +
    (size ? 1 : 0) +
    means.block.length;

  return {
    ok: blockingCount === 0,
    bytes,
    limit,
    blockingCount,
    warningCount: qualityWarns.length + means.warn.length,
    ruleIssues: ruleRes.issues,
    qualityIssues,
    shortSentenceIssues: shortIssues,
    usedActivities: used,
    activityMissing,
    size,
    means,
  };
}
