/**
 * 앱의 규칙(src/rules)·상한값(src/app/workLogic)·AI 지시문과 JSON 스키마(src/ai/tasks)를
 * 스킬용 JSON(skills/seteuk-studio/generated/{rules,prompts,version}.json)으로 추출한다.
 *
 * 지시문은 완성 문장이 아니라 입력 자리 표시({{modeName}}, {{targetBytes}} 등)가 있는 틀로 내보낸다.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { GISAEYORYEONG_KNOWLEDGE, GISAEYORYEONG_VERSION } from '../src/ai/knowledge';
import {
  CACHEABLE_PREFIX,
  CLUB_COMPETENCIES,
  COMMON_WRITING_RULES,
  CORE_COMPETENCIES,
  CUMULATIVE_REQUEST_RULES,
  columnRolesTask,
  draftTask,
  KEYWORD_NAME_MAX_CHARS,
  keywordsTask,
  MAX_COMPETENCIES_PER_VIRTUAL,
  MAX_CONNECTOR_CHAIN,
  MAX_CORE_TOPICS,
  MAX_MODIFIER_CLAUSE_CHARS,
  maxAttempts,
  MIN_REFINE_WORD_SIMILARITY,
  modeFocus,
  modeName,
  PAIR_LENGTH_MAX_DIFF_CHARS,
  PAIR_LENGTH_MAX_RATIO,
  reviewTask,
  SENTENCE_PAIR_MAX_CHARS,
  sentencePairReviewTask,
  sentencePairTask,
  styleGuideTask,
  virtualStudentsTask,
  type FocusKind,
  type Question,
  type StudentResponses,
} from '../src/ai/tasks';
import {
  MIN_POLISH_SIMILARITY,
  MIN_POLISH_SIMILARITY_HEAVY,
  polishTask,
} from '../src/ai/tasks/polish';
import {
  ACTIVITY_PRESET_DATA,
  BATCH_PARALLEL,
  DRAFT_CALL_BUDGET,
  MAX_AI_CALLS_PER_STUDENT,
  MAX_FIX_ROUNDS,
  MIN_TARGET_BYTES,
  POLISH_CALL_BUDGET,
  REVIEW_CALL_BUDGET,
} from '../src/app/workLogic';
import {
  HARD_CONCEPTS,
  MAX_ACTIVITIES_PER_DRAFT,
  RANK1,
  RANK2,
  RANK3,
  RICH_CAP,
  SIZE_TOLERANCE,
  TOP_MIN_SCORE,
  TOP_RATIO,
  sizeRange,
} from '../src/rules/activityUse';
import { BYTE_LIMIT, RULES as CHECK_RULES } from '../src/rules/check';
import {
  QUALITY_RULES,
  SHORT_SENTENCE_CHARS,
} from '../src/rules/qualityRules';

export const GENERATED_DIR = path.join('skills', 'seteuk-studio', 'generated');
export const REGEN_COMMAND = 'node scripts/export-skill-data.mjs';

const SENTINEL_SUBJECT = '__SKILL_SUBJECT_NAME__';
const SENTINEL_TARGET_BYTES = 777711;
const SENTINEL_TARGET_CHARS = Math.round(SENTINEL_TARGET_BYTES / 3); // 259237
const SENTINEL_MAX_BYTES = 888822;
const SENTINEL_MAX_CHARS = Math.floor(SENTINEL_MAX_BYTES / 3); // 296274
/** 48-24: 목표에서 계산한 허용 범위(하한·상한)도 자리 표시로 바꿈(전에는 699940~855482가 그대로 박힘) */
const SENTINEL_RANGE = sizeRange(SENTINEL_TARGET_BYTES, SENTINEL_MAX_BYTES);

const SAMPLE_QUESTIONS: Question[] = [
  { no: 1, text: '수업에서 기억에 남는 활동과 이유' },
  { no: 2, text: '맡은 역할과 수행한 내용' },
];
const SAMPLE_STUDENT: StudentResponses = {
  label: '학생 A',
  answers: [
    { no: 1, text: '산화 반응 실험을 수행하고 결과를 표로 정리함.' },
    { no: 2, text: '모둠 자료를 모아 발표를 준비함.' },
  ],
};

function findPlaceholders(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of text.matchAll(/\{\{([a-zA-Z0-9_]+)\}\}/g)) {
    const name = m[1]!;
    if (!seen.has(name)) {
      seen.add(name);
      out.push(name);
    }
  }
  return out;
}

function replaceModeName(system: string): string {
  const rendered = modeName('subject', SENTINEL_SUBJECT);
  return system.split(rendered).join('{{modeName}}');
}

/**
 * subject와 club의 build().system을 비교해 modeFocus가 삽입된 정확한 위치에 {{modeFocus}}를 넣는다.
 */
function insertModeFocusPlaceholder(subjectSystem: string, clubSystem: string): string {
  const subj = replaceModeName(subjectSystem);
  const club = clubSystem.split(modeName('club', SENTINEL_SUBJECT)).join('{{modeName}}');
  if (subj === club) return subj;

  let prefix = 0;
  const minLen = Math.min(subj.length, club.length);
  while (prefix < minLen && subj[prefix] === club[prefix]) prefix++;

  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    subj[subj.length - 1 - suffix] === club[club.length - 1 - suffix]
  ) {
    suffix++;
  }

  const before = subj.slice(0, prefix);
  const after = suffix > 0 ? subj.slice(subj.length - suffix) : '';
  return `${before}{{modeFocus}}${after}`;
}

function extractUserSections(user: string): string[] {
  return user
    .split('\n')
    .filter((line) => line.startsWith('## '))
    .map((line) => line.slice(3).trim());
}

function assertNoLeakedSentinels(taskName: string, template: string): void {
  const leaked = [
    SENTINEL_SUBJECT,
    String(SENTINEL_TARGET_BYTES),
    String(SENTINEL_TARGET_CHARS),
    String(SENTINEL_MAX_BYTES),
    String(SENTINEL_MAX_CHARS),
    String(SENTINEL_RANGE.min),
    String(SENTINEL_RANGE.max),
  ].filter((s) => template.includes(s));
  if (leaked.length) {
    throw new Error(`${taskName}: 치환되지 않은 자리 표시자 값이 남았습니다: ${leaked.join(', ')}`);
  }
}

export function buildLimitsData() {
  return {
    MAX_FIX_ROUNDS,
    DRAFT_CALL_BUDGET,
    REVIEW_CALL_BUDGET,
    POLISH_CALL_BUDGET,
    MAX_AI_CALLS_PER_STUDENT,
    BATCH_PARALLEL,
    BYTE_LIMIT: { ...BYTE_LIMIT },
    MIN_TARGET_BYTES,
    SHORT_SENTENCE_CHARS,
    MAX_ACTIVITIES_PER_DRAFT,
    SIZE_TOLERANCE,
    TOP_RATIO,
    TOP_MIN_SCORE,
    MIN_POLISH_SIMILARITY,
    MIN_POLISH_SIMILARITY_HEAVY,
    MIN_REFINE_WORD_SIMILARITY,
    SENTENCE_PAIR_MAX_CHARS,
    MAX_CONNECTOR_CHAIN,
    MAX_CORE_TOPICS,
    MAX_MODIFIER_CLAUSE_CHARS,
    PAIR_LENGTH_MAX_RATIO,
    PAIR_LENGTH_MAX_DIFF_CHARS,
    KEYWORD_NAME_MAX_CHARS,
    MAX_COMPETENCIES_PER_VIRTUAL,
  };
}

export function buildRulesData() {
  const checkRules = Object.entries(CHECK_RULES).map(([id, description]) => ({
    id,
    level: 'block' as const,
    source: 'src/rules/check.ts',
    description,
  }));

  const qualityRules = QUALITY_RULES.map((r) => ({
    id: r.id,
    category: r.category,
    method: r.method,
    level: r.level,
    basis: r.basis,
    badExample: r.badExample,
    goodExamples: [...r.goodExamples],
    ...(r.exampleContext ? { exampleContext: r.exampleContext } : {}),
  }));

  const extraRules = [
    {
      id: 'short-sentence',
      category: '문장 길이',
      level: 'block' as const,
      source: 'src/rules/qualityRules.ts',
      threshold: { maxChars: SHORT_SENTENCE_CHARS },
      basis: `2문장 이상인 초안에서 공백·마침표 포함 ${SHORT_SENTENCE_CHARS}자 미만 짧은 문장은 바로 앞이나 뒤 문장과 합쳐 쓴다.`,
    },
    {
      id: 'activity-missing',
      category: '활동 반영',
      level: 'block' as const,
      source: 'src/rules/activityUse.ts',
      threshold: { maxActivitiesPerDraft: MAX_ACTIVITIES_PER_DRAFT },
      basis: `체크된 수업 활동이 있는데 문장에 하나도 쓰이지 않으면 다시 쓴다(응답과 이어지는 1~${MAX_ACTIVITIES_PER_DRAFT}개가 기본).`,
    },
    {
      id: 'size-range',
      category: '목표 분량 -10%~나이스 한도',
      level: 'block' as const,
      source: 'src/rules/activityUse.ts',
      threshold: { tolerance: SIZE_TOLERANCE },
      basis: `초안 바이트가 목표 분량의 -${Math.round(SIZE_TOLERANCE * 100)}%보다 적거나 그 과목의 나이스 한도를 넘으면 다시 쓴다(과목은 목표의 ±${Math.round(SIZE_TOLERANCE * 100)}%: 1·2학기 합산 1500이면 1350~1650, 한 학기 750이면 675~825. 학교급과 상관없음). 상한은 목표의 +${Math.round(SIZE_TOLERANCE * 100)}%이되 그 기록의 한도를 넘지 않는다. 모자랄 때는 학생 응답 전체가 목표 이상일 때만 늘리고, 응답이 모자라면 지어내지 않고 선생님 확인(분량)으로 남긴다.`,
    },
    {
      id: 'means-rank',
      category: '수단 순위',
      level: 'block' as const,
      source: 'src/rules/activityUse.ts',
      threshold: { rank1: [...RANK1], rank2: [...RANK2], rank3: [...RANK3], topRatio: TOP_RATIO, topMinScore: TOP_MIN_SCORE },
      basis: `1순위(${RANK1.join('·')})와 2순위(${RANK2.join('·')})에서 각각 정확히 하나만 쓰고, 3순위(${RANK3.join('·')})는 응답이 아주 알찬 학생(반 상위 ${Math.round(TOP_RATIO * 100)}% 안이면서 점수 ${TOP_MIN_SCORE} 이상)만 쓴다. 같은 순위 중복과 상위권 밖 3순위는 막고, 1·2순위 누락과 2순위 선택(어려운 개념은 교사에게, 친숙한 내용은 친구에게)은 경고한다.`,
    },
  ];

  const qualityBlock = qualityRules.filter((r) => r.level === 'block').length;
  const qualityWarn = qualityRules.filter((r) => r.level === 'warn').length;

  return {
    schemaVersion: 1,
    gisaeyoryeongVersion: GISAEYORYEONG_VERSION,
    counts: {
      total: checkRules.length + qualityRules.length + extraRules.length,
      checkRules: checkRules.length,
      qualityRules: qualityRules.length,
      qualityBlock,
      qualityWarn,
      extraRules: extraRules.length,
    },
    byteLimits: { ...BYTE_LIMIT },
    checkRules,
    qualityRules,
    extraRules,
    activityUse: {
      source: 'src/rules/activityUse.ts',
      maxActivitiesPerDraft: MAX_ACTIVITIES_PER_DRAFT,
      sizeTolerance: SIZE_TOLERANCE,
      rank: { rank1: [...RANK1], rank2: [...RANK2], rank3: [...RANK3], hardConcepts: [...HARD_CONCEPTS], richCap: RICH_CAP, topRatio: TOP_RATIO, topMinScore: TOP_MIN_SCORE },
      presets: ACTIVITY_PRESET_DATA.map((p) => ({ name: p.name, common: p.common })),
      matchingSummary: '띄어쓰기·조사 차이를 허용하며 활동 첫 어절(및 2어절 이상 「~하기」 끝 어간, 명사형 「만듦」 포함)이 한 문장 안에서 순서대로 20자 안에 있으면 사용된 것으로 판정한다. 학생별로 1순위 후보 순서를 줄 번호 홀짝으로 바꿔 섞는다.',
    },
    limits: buildLimitsData(),
  };
}

function buildModeFocusTemplates(): Record<FocusKind, { withRoleQuestions: string; withoutRoleQuestions: string }> {
  const kinds: FocusKind[] = ['keywords', 'virtual', 'sentence', 'draft', 'review'];
  const out = {} as Record<FocusKind, { withRoleQuestions: string; withoutRoleQuestions: string }>;
  for (const kind of kinds) {
    const withRole = modeFocus('club', kind, [{ no: 9991, text: '맡은 역할' }]).replace(
      '문항 9991',
      '{{roleQuestionNos}}',
    );
    const withoutRole = modeFocus('club', kind, [{ no: 1, text: '기억에 남는 활동' }]);
    out[kind] = { withRoleQuestions: withRole, withoutRoleQuestions: withoutRole };
  }
  return out;
}

export function buildPromptsData() {
  // 1. keywords
  const kwSubj = keywordsTask.build({
    mode: 'subject',
    subjectName: SENTINEL_SUBJECT,
    questions: SAMPLE_QUESTIONS,
    students: [SAMPLE_STUDENT],
  });
  const kwClub = keywordsTask.build({
    mode: 'club',
    subjectName: SENTINEL_SUBJECT,
    questions: SAMPLE_QUESTIONS,
    students: [SAMPLE_STUDENT],
  });
  const kwTemplate = insertModeFocusPlaceholder(kwSubj.system, kwClub.system);

  // 2. virtualStudents (perStudentMax 자리 표시자 치환 포함)
  const vs1 = virtualStudentsTask.build({
    mode: 'subject',
    subjectName: SENTINEL_SUBJECT,
    questions: SAMPLE_QUESTIONS,
    students: [SAMPLE_STUDENT],
    competencyOrder: ['역량1'],
  });
  const vs3Subj = virtualStudentsTask.build({
    mode: 'subject',
    subjectName: SENTINEL_SUBJECT,
    questions: SAMPLE_QUESTIONS,
    students: [SAMPLE_STUDENT],
    competencyOrder: ['역량1', '역량2', '역량3'],
  });
  const vs3Club = virtualStudentsTask.build({
    mode: 'club',
    subjectName: SENTINEL_SUBJECT,
    questions: SAMPLE_QUESTIONS,
    students: [SAMPLE_STUDENT],
    competencyOrder: ['역량1', '역량2', '역량3'],
  });
  if (vs1.system === vs3Subj.system) {
    throw new Error('virtualStudents: perStudentMax 자리 표시자를 찾지 못했습니다.');
  }
  const vsSubjWithK = vs3Subj.system.replace('1~3개', '1~{{perStudentMax}}개');
  const vsClubWithK = vs3Club.system.replace('1~3개', '1~{{perStudentMax}}개');
  const vsTemplate = insertModeFocusPlaceholder(vsSubjWithK, vsClubWithK);

  // 3. sentencePair
  const spInput = {
    mode: 'subject' as const,
    subjectName: SENTINEL_SUBJECT,
    student: {
      label: '가상 학생 1',
      competencies: ['탐구심'],
      answers: [{ questionNo: 1, text: '산화 반응 실험을 정리함.', sourceStudents: ['학생 A', '학생 B'] }],
    },
    questions: SAMPLE_QUESTIONS,
    competency: '탐구심',
    chosenSentences: [],
    rejectedSentences: [],
  };
  const spSubj = sentencePairTask.build(spInput);
  const spClub = sentencePairTask.build({ ...spInput, mode: 'club' });
  const spTemplate = insertModeFocusPlaceholder(spSubj.system, spClub.system);

  // 3b. sentencePairReview
  const sprReq = sentencePairReviewTask.build({
    competency: '탐구심',
    studentAnswers: '문항 1: 산화 반응 실험을 정리함.',
    options: ['표현 1.', '표현 2.'],
  });

  // 4. styleGuide
  const sgSubj = styleGuideTask.build({
    mode: 'subject',
    subjectName: SENTINEL_SUBJECT,
    chosenSentences: ['산화 반응 실험 결과를 정리함.'],
    pastWritings: [],
    requests: [],
  });
  const sgClub = styleGuideTask.build({
    mode: 'club',
    subjectName: SENTINEL_SUBJECT,
    chosenSentences: ['산화 반응 실험 결과를 정리함.'],
    pastWritings: [],
    requests: [],
  });
  const sgTemplate = insertModeFocusPlaceholder(sgSubj.system, sgClub.system);

  // 5. draft
  const drInput = {
    mode: 'subject' as const,
    subjectName: SENTINEL_SUBJECT,
    questions: SAMPLE_QUESTIONS,
    student: SAMPLE_STUDENT,
    competencyOrder: ['탐구심'],
    styleGuide: '',
    targetBytes: SENTINEL_TARGET_BYTES,
    maxBytes: SENTINEL_MAX_BYTES,
    sampleSentences: [],
    classActivities: ['발표'],
  };
  const drSubj = draftTask.build(drInput);
  const drClub = draftTask.build({ ...drInput, mode: 'club' });
  const drTemplate = insertModeFocusPlaceholder(drSubj.system, drClub.system)
    .split(String(SENTINEL_RANGE.min)).join('{{minBytes}}')
    .split(String(SENTINEL_RANGE.max)).join('{{rangeMaxBytes}}')
    .split(String(SENTINEL_TARGET_BYTES)).join('{{targetBytes}}')
    .split(String(SENTINEL_TARGET_CHARS)).join('{{targetChars}}')
    .split(String(SENTINEL_MAX_BYTES)).join('{{maxBytes}}')
    .split(String(SENTINEL_MAX_CHARS)).join('{{maxChars}}');

  // 6. review
  const rvInput = {
    mode: 'subject' as const,
    subjectName: SENTINEL_SUBJECT,
    questions: SAMPLE_QUESTIONS,
    student: SAMPLE_STUDENT,
    draft: '산화 반응 실험을 정리하여 발표함.',
    classActivities: ['발표'],
  };
  const rvSubj = reviewTask.build(rvInput);
  const rvClub = reviewTask.build({ ...rvInput, mode: 'club' });
  const rvTemplate = insertModeFocusPlaceholder(rvSubj.system, rvClub.system);

  // 7. polish
  const plReq = polishTask.build({
    mode: 'subject',
    subjectName: SENTINEL_SUBJECT,
    questions: SAMPLE_QUESTIONS,
    student: SAMPLE_STUDENT,
    draft: '산화 반응 실험을 정리하여 발표함.',
    maxBytes: SENTINEL_MAX_BYTES,
    // 48-24: 앱은 고쳐 쓰기에 늘 목표 분량을 넘김. 생성물도 같은 문장(목표·허용 범위)을 자리 표시로 담음
    targetBytes: SENTINEL_TARGET_BYTES,
    codeIssues: [],
    reviewIssues: [],
    classActivities: ['발표'],
  });
  const plTemplate = replaceModeName(plReq.system)
    .split(String(SENTINEL_RANGE.min)).join('{{minBytes}}')
    .split(String(SENTINEL_RANGE.max)).join('{{rangeMaxBytes}}')
    .split(String(SENTINEL_TARGET_BYTES)).join('{{targetBytes}}')
    .split(String(SENTINEL_MAX_BYTES)).join('{{maxBytes}}')
    .split(String(SENTINEL_MAX_CHARS)).join('{{maxChars}}');

  // 8. columnRoles
  const crReq = columnRolesTask.build({
    allTitles: ['응답일시', '학번', '활동 내용'],
    columns: [{ col: 1, title: '학번', current: 'id', filled: 10, distinct: 10, avgLen: 5, samples: ['10101'] }],
  });

  const makeEntry = (
    source: string,
    task: { name: string; retryOnCheck?: number },
    req: { effort: string; maxTokens: number; schema: unknown; user: string },
    systemTemplate: string,
  ) => {
    assertNoLeakedSentinels(task.name, systemTemplate);
    return {
      name: task.name,
      source,
      effort: req.effort,
      maxTokens: req.maxTokens,
      retryOnCheck: task.retryOnCheck ?? 0,
      maxAttempts: maxAttempts(task),
      placeholders: findPlaceholders(systemTemplate),
      systemTemplate,
      userSections: extractUserSections(req.user),
      schema: req.schema,
    };
  };

  const tasks = {
    keywords: makeEntry('src/ai/tasks/keywords.ts', keywordsTask, kwSubj, kwTemplate),
    virtualStudents: makeEntry('src/ai/tasks/virtualStudents.ts', virtualStudentsTask, vs3Subj, vsTemplate),
    sentencePair: makeEntry('src/ai/tasks/sentencePair.ts', sentencePairTask, spSubj, spTemplate),
    sentencePairReview: makeEntry('src/ai/tasks/sentencePair.ts', sentencePairReviewTask, sprReq, sprReq.system),
    styleGuide: makeEntry('src/ai/tasks/styleGuide.ts', styleGuideTask, sgSubj, sgTemplate),
    draft: makeEntry('src/ai/tasks/draft.ts', draftTask, drSubj, drTemplate),
    review: makeEntry('src/ai/tasks/review.ts', reviewTask, rvSubj, rvTemplate),
    polish: makeEntry('src/ai/tasks/polish.ts', polishTask, plReq, plTemplate),
    columnRoles: makeEntry('src/ai/tasks/columnRoles.ts', columnRolesTask, crReq, crReq.system),
  };

  return {
    schemaVersion: 1,
    assembleEntrypoint: 'scripts/skill-run.mjs',
    shared: {
      gisaeyoryeongVersion: GISAEYORYEONG_VERSION,
      gisaeyoryeongKnowledge: GISAEYORYEONG_KNOWLEDGE,
      commonWritingRules: COMMON_WRITING_RULES,
      cacheablePrefix: CACHEABLE_PREFIX,
      cumulativeRequestRules: CUMULATIVE_REQUEST_RULES,
      coreCompetencies: [...CORE_COMPETENCIES],
      clubCompetencies: [...CLUB_COMPETENCIES],
      modeNameTemplates: {
        subject: modeName('subject', '{{subjectName}}'),
        club: modeName('club', '{{subjectName}}'),
      },
      modeFocusClub: buildModeFocusTemplates(),
    },
    limits: buildLimitsData(),
    tasks,
  };
}

export function formatJson(data: unknown): string {
  return `${JSON.stringify(data, null, 2)}\n`;
}

export function computeSourceHash(rulesJson: string, promptsJson: string): string {
  return createHash('sha256').update(rulesJson).update('\n---\n').update(promptsJson).digest('hex');
}

export function readGitHead(cwd: string): { commit: string; shortCommit: string } {
  try {
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim();
    const shortCommit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd, encoding: 'utf8' }).trim();
    return { commit, shortCommit };
  } catch {
    return { commit: 'unknown', shortCommit: 'unknown' };
  }
}

export function buildAllSkillData(cwd: string, generatedAt: string = new Date().toISOString()) {
  const rules = buildRulesData();
  const prompts = buildPromptsData();
  const rulesJson = formatJson(rules);
  const promptsJson = formatJson(prompts);
  const sourceHash = computeSourceHash(rulesJson, promptsJson);
  const { commit, shortCommit } = readGitHead(cwd);
  const version = {
    schemaVersion: 1,
    commit,
    shortCommit,
    sourceHash,
    generatedAt,
    generator: REGEN_COMMAND,
    files: ['rules.json', 'prompts.json'],
  };
  const versionJson = formatJson(version);
  return { rules, prompts, version, rulesJson, promptsJson, versionJson };
}

export async function exportSkillData(cwd: string, opts: { check?: boolean } = {}): Promise<{
  ok: boolean;
  dir: string;
  diffs: string[];
  ruleCount: number;
  taskCount: number;
}> {
  const dir = path.resolve(cwd, GENERATED_DIR);
  const built = buildAllSkillData(cwd);
  const rulesPath = path.join(dir, 'rules.json');
  const promptsPath = path.join(dir, 'prompts.json');
  const versionPath = path.join(dir, 'version.json');

  if (opts.check) {
    const diffs: string[] = [];
    const readOrNull = async (p: string): Promise<string | null> => {
      try {
        return await readFile(p, 'utf8');
      } catch {
        return null;
      }
    };
    const curRules = await readOrNull(rulesPath);
    const curPrompts = await readOrNull(promptsPath);
    const curVersionRaw = await readOrNull(versionPath);
    if (curRules !== built.rulesJson) diffs.push('rules.json');
    if (curPrompts !== built.promptsJson) diffs.push('prompts.json');
    if (!curVersionRaw) {
      diffs.push('version.json (파일 없음)');
    } else {
      try {
        const curVersion = JSON.parse(curVersionRaw) as Record<string, unknown>;
        if (curVersion.sourceHash !== built.version.sourceHash) diffs.push('version.json (sourceHash 불일치)');
        if (typeof curVersion.commit !== 'string' || !curVersion.commit.trim()) {
          diffs.push('version.json (commit 누락)');
        }
        if (typeof curVersion.generatedAt !== 'string' || Number.isNaN(Date.parse(curVersion.generatedAt))) {
          diffs.push('version.json (generatedAt 형식 오류)');
        }
      } catch {
        diffs.push('version.json (JSON 파싱 실패)');
      }
    }
    return {
      ok: diffs.length === 0,
      dir,
      diffs,
      ruleCount: built.rules.counts.total,
      taskCount: Object.keys(built.prompts.tasks).length,
    };
  }

  await mkdir(dir, { recursive: true });
  await writeFile(rulesPath, built.rulesJson, 'utf8');
  await writeFile(promptsPath, built.promptsJson, 'utf8');
  await writeFile(versionPath, built.versionJson, 'utf8');
  return {
    ok: true,
    dir,
    diffs: [],
    ruleCount: built.rules.counts.total,
    taskCount: Object.keys(built.prompts.tasks).length,
  };
}
