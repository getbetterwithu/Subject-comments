// 접수7 7-11: 스킬 생성물(rules.json · prompts.json · version.json) 어긋남 검사 및 skill-run 진입점 시험.
import { describe, it, expect } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  buildAllSkillData,
  exportSkillData,
  GENERATED_DIR,
  REGEN_COMMAND,
} from '../../scripts/skill-data';
import {
  listSkillTasks,
  runSkillBuild,
  runSkillCheck,
  runSkillValidate,
} from '../../scripts/skill-runner';
import { draftTask } from '../../src/ai/tasks/draft';
import { BANNED_EXAMPLE } from '../../src/rules/bannedWords';
import { QUALITY_RULES } from '../../src/rules/qualityRules';
import { MAX_FIX_ROUNDS, MAX_AI_CALLS_PER_STUDENT } from '../../src/app/workLogic';

const ROOT = process.cwd();
const GEN_DIR = path.resolve(ROOT, GENERATED_DIR);

describe('스킬 생성물 어긋남 검사(7-11)', () => {
  it('rules.json · prompts.json · version.json이 현재 코드와 일치함(어긋나면 재생성 명령 안내)', async () => {
    const built = buildAllSkillData(ROOT);
    const hint = `스킬 생성물이 현재 코드와 다릅니다. 아래 명령으로 다시 생성해 주세요:\n  ${REGEN_COMMAND}`;

    const curRules = await readFile(path.join(GEN_DIR, 'rules.json'), 'utf8');
    expect(curRules, `rules.json 불일치. ${hint}`).toBe(built.rulesJson);

    const curPrompts = await readFile(path.join(GEN_DIR, 'prompts.json'), 'utf8');
    expect(curPrompts, `prompts.json 불일치. ${hint}`).toBe(built.promptsJson);

    const curVersion = JSON.parse(await readFile(path.join(GEN_DIR, 'version.json'), 'utf8')) as {
      schemaVersion: number;
      commit: string;
      shortCommit: string;
      sourceHash: string;
      generatedAt: string;
      generator: string;
    };
    expect(curVersion.schemaVersion, hint).toBe(1);
    expect(curVersion.sourceHash, `version.json sourceHash 불일치. ${hint}`).toBe(built.version.sourceHash);
    expect(curVersion.commit, hint).toMatch(/^[0-9a-f]{40}$|^unknown$/);
    expect(Number.isNaN(Date.parse(curVersion.generatedAt)), hint).toBe(false);
    expect(curVersion.generator, hint).toBe(REGEN_COMMAND);

    const checkRes = await exportSkillData(ROOT, { check: true });
    expect(checkRes.ok, `어긋난 파일: ${checkRes.diffs.join(', ')}. ${hint}`).toBe(true);
  });

  it.each(['rules.json', 'prompts.json', 'version.json'])('%s가 유효한 JSON이어도 변경을 감지하고 재생성하면 통과한다', async file => {
    const tmp = await mkdtemp(path.join(ROOT, '.skill-drift-'));
    try {
      await exportSkillData(tmp);
      expect((await exportSkillData(tmp, { check: true })).ok).toBe(true);
      const target = path.join(tmp, GENERATED_DIR, file);
      const data = JSON.parse(await readFile(target, 'utf8'));
      if (file === 'rules.json') data.qualityRules[0].basis += ' 변경';
      else if (file === 'prompts.json') data.tasks.review.systemTemplate += ' 변경';
      else data.sourceHash = '0'.repeat(64);
      const changed = JSON.stringify(data, null, 2) + '\n';
      await writeFile(target, changed);
      const result = await exportSkillData(tmp, { check: true });
      expect(result.ok).toBe(false);
      expect(result.diffs).toEqual([expect.stringContaining(file)]);
      expect(await readFile(target, 'utf8')).toBe(changed);
      await exportSkillData(tmp);
      expect((await exportSkillData(tmp, { check: true })).diffs).toEqual([]);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  }, 30000);

  it('rules.json에 QUALITY_RULES·activityUse·상한값이 빠짐없이 들어 있음', async () => {
    const rules = JSON.parse(await readFile(path.join(GEN_DIR, 'rules.json'), 'utf8'));
    expect(rules.qualityRules).toHaveLength(QUALITY_RULES.length);
    expect(rules.counts.qualityRules).toBe(QUALITY_RULES.length);
    expect(rules.counts.total).toBe(rules.checkRules.length + rules.qualityRules.length + rules.extraRules.length);
    expect(rules.limits.MAX_FIX_ROUNDS).toBe(MAX_FIX_ROUNDS);
    expect(rules.limits.MAX_AI_CALLS_PER_STUDENT).toBe(MAX_AI_CALLS_PER_STUDENT);
    expect(rules.activityUse.maxActivitiesPerDraft).toBeGreaterThan(0);
    expect(rules.activityUse.presets.length).toBeGreaterThan(0);
  });

  it('prompts.json 지시문은 완성 문장이 아닌 입력 자리 표시자 틀이며 모든 작업 스키마가 포함됨', async () => {
    const prompts = JSON.parse(await readFile(path.join(GEN_DIR, 'prompts.json'), 'utf8'));
    const names = Object.keys(prompts.tasks);
    expect(names).toEqual([
      'keywords',
      'virtualStudents',
      'sentencePair',
      'sentencePairReview',
      'styleGuide',
      'draft',
      'review',
      'polish',
      'columnRoles',
    ]);
    expect(prompts.tasks.draft.placeholders).toEqual([
      'modeName',
      'targetBytes',
      'targetChars',
      'minBytes',
      'rangeMaxBytes',
      'maxBytes',
      'maxChars',
      'modeFocus',
    ]);
    // 48-24: 계산한 허용 범위 숫자(699940~855482)가 박히지 않고 자리 표시로 나감
    expect(JSON.stringify(prompts)).not.toMatch(/699940|855482/);
    expect(prompts.tasks.draft.systemTemplate).toContain('{{targetBytes}}');
    expect(prompts.tasks.draft.systemTemplate).toContain('{{modeName}}');
    expect(prompts.tasks.polish.placeholders).toEqual(['modeName', 'maxBytes', 'maxChars', 'targetBytes', 'minBytes', 'rangeMaxBytes']);
    expect(prompts.tasks.virtualStudents.placeholders).toContain('perStudentMax');
    for (const task of Object.values(prompts.tasks) as { placeholders: string[]; systemTemplate: string; schema: { type: string } }[]) {
      expect(task.schema.type).toBe('object');
      for (const ph of task.placeholders) {
        expect(task.systemTemplate).toContain(`{{${ph}}}`);
      }
    }
  });

  it('생성물에 API 키·시험 산출물 이름이 섞이지 않음', async () => {
    for (const file of ['rules.json', 'prompts.json', 'version.json']) {
      const raw = await readFile(path.join(GEN_DIR, file), 'utf8');
      expect(raw).not.toMatch(/sk-ant-|AIza[0-9A-Za-z_-]{20,}/);
      expect(raw).not.toMatch(/round\d+\.html|calls\.log|\btrial1\b/);
    }
  });
});

describe('스킬 실행 진입점(scripts/skill-run)', () => {
  it('build가 앱의 실제 task.build()와 같은 지시문·스키마를 조립함', () => {
    expect(listSkillTasks().tasks.map((t) => t.name)).toContain('draft');
    const input = {
      mode: 'subject' as const,
      subjectName: '통합과학',
      questions: [{ no: 1, text: '기억에 남는 활동' }],
      student: { label: '학생 A', answers: [{ no: 1, text: '산화 반응 실험을 관찰하고 원리를 정리함.' }] },
      competencyOrder: ['탐구심'],
      styleGuide: '',
      targetBytes: 750,
      maxBytes: 1500,
      classActivities: ['발표'],
    };
    const built = runSkillBuild('draft', input);
    const direct = draftTask.build(input);
    expect(built.system).toBe(direct.system);
    expect(built.user).toBe(direct.user);
    expect(built.schema).toEqual(direct.schema);
    expect(built.cacheable).toContain('기재요령');
  });

  it('check가 규칙 위반(쓰지 않는 말·활동 미반영)을 잡고 정상 초안은 통과시킴', () => {
    const bad = runSkillCheck({
      text: BANNED_EXAMPLE,
      mode: 'subject',
      activities: ['발표'],
    });
    expect(bad.ok).toBe(false);
    expect(bad.qualityIssues.some((q) => q.id === 'no-kkadak')).toBe(true);
    expect(bad.activityMissing).toBeTruthy();

    const good = runSkillCheck({
      text: '철이 녹스는 산화 반응 실험을 관찰하고 온도 변화 자료를 표로 정리하여 수업 시간에 발표함.',
      mode: 'subject',
      activities: ['발표'],
    });
    expect(good.ok).toBe(true);
    expect(good.usedActivities).toEqual(['발표']);
    // 4회차: 목표를 주면 분량 ±10%(750이면 675~825)도 봄 — 이 예문은 짧아 분량 부족
    const short = runSkillCheck({ text: '철이 녹스는 산화 반응 실험을 관찰하고 온도 변화 자료를 표로 정리하여 수업 시간에 발표함.', mode: 'subject', activities: ['발표'], targetBytes: 750 });
    expect(short.size).toContain('분량 부족');
    // 4회차: 같은 순위 수단 중복은 막음
    const dup = runSkillCheck({ text: '산화 반응 실험 결과를 정리하여 보고서로 제출함. 같은 결과를 수업 시간에 발표함.', mode: 'subject', activities: ['발표', '보고서 제출'] });
    expect(dup.means.block.join()).toContain('1순위 수단 중복');
  });

  it('validate가 task.check·softCheck 결과를 돌려줌', () => {
    const input = {
      mode: 'subject' as const,
      subjectName: '통합과학',
      questions: [{ no: 1, text: '기억에 남는 활동' }],
      student: { label: '학생 A', answers: [{ no: 1, text: '산화 반응 실험을 관찰하고 원리를 정리함.' }] },
      competencyOrder: ['탐구심'],
      styleGuide: '',
      targetBytes: 750,
      maxBytes: 1500,
      classActivities: ['발표'],
    };
    const res = runSkillValidate('draft', {
      input,
      output: {
        status: 'ok',
        evidencedCompetencies: [{ name: '탐구심', reason: '실험 결과를 정리함', questionNos: [1] }],
        selected: ['없는역량'],
        sentences: [{ text: '산화 반응 실험을 관찰하고 원리를 정리함.', questionNos: [1], evidence: '산화 반응 실험을 관찰하고 원리를 정리함' }],
        insufficientReason: '',
        compliance: [],
      },
    });
    expect(res.ok).toBe(false);
    expect(res.hard.some((m) => m.includes('없는역량'))).toBe(true);
    expect(res.soft.fix.some((m) => m.includes('참여한 활동'))).toBe(true);
  });
});
