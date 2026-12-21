// question-bank.mjs의 본체. 이 컴퓨터에 로그인된 AI 하나로 문항을 만들고(앱과 같은 지침), 코드 검사와 사실 확인을 거친 것만 넣음.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { antigravityBackend } from '../skills/seteuk-studio/scripts/backends/antigravity';
import { claudeBackend } from '../skills/seteuk-studio/scripts/backends/claude';
import { codexBackend } from '../skills/seteuk-studio/scripts/backends/codex';
import { AiError } from '../src/ai/errors';
import { parseJsonText, trimToMaxItems, validateSchema } from '../src/ai/schema';
import { type TaskDef, reviewProblems, runTask, unitQuestionReviewTask, writeUnitQuestions } from '../src/ai/tasks';
import { type Provider, emptyUsage } from '../src/ai/types';
import { type BankBundle, type BankItem, type QuestionBank, bankItemId, planBank } from '../src/curriculum/bank';
import type { Revision, SubjectUnits } from '../src/curriculum/types';
import { templateOf } from '../src/forms/templates';

const BACKENDS = { claude: claudeBackend, codex: codexBackend, antigravity: antigravityBackend } as const;
type AiName = keyof typeof BACKENDS;
const CALL_TIMEOUT_MS = 6 * 60_000;
/** 연달아 이만큼 실패하면 한도나 로그인 문제로 보고 멈춤 */
const STOP_AFTER = 3;

export const providerOf = (ai: AiName, model = ''): Provider => ({
  id: 'anthropic',
  model: model || ai,
  async generateJSON<T>(p: Parameters<Provider['generateJSON']>[0]) {
    const text = await BACKENDS[ai].run({ ...(model ? { model } : {}), system: [p.cacheable, p.system].filter(Boolean).join('\n\n'), user: p.user, schema: p.schema, effort: p.effort, timeoutMs: CALL_TIMEOUT_MS });
    const parsed = parseJsonText(text);
    if (!parsed.ok) throw new AiError('schema', parsed.error);
    const data = trimToMaxItems(p.schema, parsed.value);
    const errors = validateSchema(p.schema, data);
    if (errors.length) throw new AiError('schema', '형식이 맞지 않음', { details: errors });
    return { data: data as T, usage: emptyUsage(), model: model || ai };
  },
});

const bankFile = (root: string, subject: string, revision: Revision): string => join(root, 'src/curriculum/questions', `${revision}-${subject}.json`);
const readBank = (file: string, subject: string, revision: Revision): QuestionBank =>
  existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as QuestionBank) : { subject, revision, items: [] };

/** 단원 차례대로 놓고, 쓰다가 끊겨도 앞 파일이 깨지지 않게 옆에 쓴 뒤 바꿈 */
export function saveBank(file: string, bank: QuestionBank, order: readonly BankBundle[]): void {
  const at = new Map(order.flatMap((b, i) => b.slots.map((s): [string, number] => [bankItemId(b.key, s.no), i * 10 + s.no])));
  bank.items.sort((a, b) => (at.get(a.id) ?? 1e6) - (at.get(b.id) ?? 1e6));
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, `${JSON.stringify(bank, null, 2)}\n`, 'utf8');
  renameSync(`${file}.tmp`, file);
}

export async function main(argv: string[], unitsOf: (subject: string, revision: Revision) => SubjectUnits | null): Promise<number> {
  const opt = (name: string): string => { const i = argv.indexOf(`--${name}`); return i < 0 ? '' : argv[i + 1] ?? ''; };
  const list = (name: string): string[] => opt(name).split(',').filter(Boolean);
  const subject = argv[0] ?? '';
  const revision = (opt('revision') || '2022') as Revision;
  const ai = (opt('ai') || 'claude') as AiName;
  const template = templateOf(subject);
  if (!template || !(ai in BACKENDS) || !['2022', '2015'].includes(revision)) {
    console.error('사용법: node scripts/question-bank.mjs <과목> [--ai claude|codex|antigravity] [--revision 2022|2015] [--jobs 3] [--limit 묶음수] [--only 단원id,…] [--redo 문항id,…] [--plan]');
    return 1;
  }
  const root = process.cwd();
  const data = opt('units') ? (JSON.parse(readFileSync(opt('units'), 'utf8')) as SubjectUnits) : unitsOf(subject, revision);
  if (!data) { console.error(`${revision} ${subject}: 단원 자료가 아직 없습니다.`); return 1; }

  const file = opt('out') || bankFile(root, subject, revision);
  const plan = planBank(data, template.items);
  const bank = readBank(file, subject, revision);
  const redo = list('redo');
  bank.items = bank.items.filter((x) => !redo.includes(x.id));
  const only = list('only');
  const have = (): Set<string> => new Set(bank.items.map((x) => x.id));
  const left = plan
    .filter((b) => !only.length || only.includes(b.unit.id))
    .map((b) => ({ ...b, slots: b.slots.filter((s) => !have().has(bankItemId(b.key, s.no))) }))
    .filter((b) => b.slots.length)
    .slice(0, Number(opt('limit')) || undefined);
  console.log(`${revision} ${subject}: 단원 ${data.units.length}개, 묶음 ${plan.length}개, 문항 ${plan.length * 3}개 가운데 ${bank.items.length}개 있음. 이번에 ${left.length}묶음(${ai})`);
  if (argv.includes('--plan')) {
    for (const b of plan) console.log(`${b.key} ${b.unit.name}: ${b.slots.map((s) => `${s.competency.competency}(${s.standards.map((x) => x.code).join(' ')})`).join(' | ')}`);
    return 0;
  }

  const provider = providerOf(ai, opt('model'));
  const call = async <I, O>(task: TaskDef<I, O>, input: I): Promise<O> => (await runTask(provider, task, input)).data;
  const started = Date.now();
  let failedInRow = 0;
  let done = 0;
  const missed: string[] = [];
  const queue = [...left];
  const worker = async (): Promise<void> => {
    for (let b = queue.shift(); b && failedInRow < STOP_AFTER; b = queue.shift()) {
      const t0 = Date.now();
      try {
        const res = await writeUnitQuestions(call, { subject, ...(b.unit.grade ? { grade: b.unit.grade } : {}), slots: b.slots }, {
          rewrites: 2,
          onProblems: (no, p) => console.log(`  걸림 ${bankItemId(b!.key, no)}: ${p.join(' / ')}`),
          review: async (drafts, slots, last) => reviewProblems(await call(unitQuestionReviewTask, { subject, slots, drafts }), last),
        });
        const lost = new Map(res.replaced.map((r) => [r.no, r.problems]));
        const items = b.slots.flatMap((s, i): BankItem[] => {
          const id = bankItemId(b.key, s.no);
          if (lost.has(s.no)) { missed.push(`${id} ${s.competency.competency}: ${lost.get(s.no)!.join(' / ')}`); return []; }
          return [{ ...res.items[i]!, id, focus: s.focus } as BankItem];
        });
        bank.items.push(...items);
        saveBank(file, bank, plan);
        failedInRow = 0;
        console.log(`[${++done}/${left.length}] ${b.key} ${b.unit.name}: ${items.length}개, 다시 씀 ${res.rewritten}개, ${Math.round((Date.now() - t0) / 1000)}초`);
      } catch (e) {
        failedInRow++;
        const err = e as Error & { details?: string[] };
        missed.push(`${b.key}: ${err.message} ${(err.details ?? []).join(' / ')}`);
        console.error(`[실패] ${b.key} ${b.unit.name}: ${err.message} ${(err.details ?? []).join(' / ')}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(Number(opt('jobs')) || 3, 6) }, worker));
  console.log(`끝: 문항 ${bank.items.length}/${plan.length * 3}개, ${Math.round((Date.now() - started) / 1000)}초`);
  for (const m of missed) console.log(`  못 넣음 ${m}`);
  if (failedInRow >= STOP_AFTER) console.error(`연달아 ${STOP_AFTER}번 실패해 멈췄습니다. 한도나 로그인을 확인한 뒤 같은 명령을 다시 치면 남은 것부터 이어집니다.`);
  return missed.length ? 2 : 0;
}
