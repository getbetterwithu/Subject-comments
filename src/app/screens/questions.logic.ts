/** 문항 고치기 화면의 순수 로직(검사·문항 더하기·순서 바꾸기). 화면은 questions.ts */
import type { SurveyItem, SurveyTemplate } from '../../forms/types';
import { UNIT_WRITE_EXAMPLE } from '../../ai/tasks/unitQuestions';

export const NA = '해당 없음';

export interface FormIssue {
  /** 칸 이름. 문항 i의 고르기 질문 `i.pick`, 쓰기 질문 `i.write`, 보기 j `i.oj`, 보기 개수 `i.opts`, 문항 없음 `items` */
  key: string;
  /** 칸 바로 아래에 보일 짧은 말 */
  text: string;
  /** 다음 단계 단추 옆에 보일 말(문항 번호 포함) */
  why: string;
}

const norm = (s: string): string => s.replace(/\s+/g, ' ').trim().toLowerCase();

/** 다음 단계로 못 가게 하는 문제 전부(문항 순서대로). 없으면 빈 배열 */
export function issuesOf(t: SurveyTemplate): FormIssue[] {
  const out: FormIssue[] = [];
  if(!t.title.trim())out.push({key:'title',text:'설문 제목을 적어 주세요',why:'설문 제목을 적어 주세요'});
  if (!t.items.length) out.push({ key: 'items', text: '문항이 없습니다', why: '문항을 하나 이상 더해 주세요' });
  t.items.forEach((it, i) => {
    const n = i + 1;
    if (it.choice && !it.choice.question.trim()) out.push({ key: `${i}.pick`, text: '고르기 질문이 비어 있습니다', why: `문항 ${n}의 고르기 질문이 비어 있습니다` });
    if (!it.write.question.trim()) out.push({ key: `${i}.write`, text: '쓰기 질문이 비어 있습니다', why: `문항 ${n}의 쓰기 질문이 비어 있습니다` });
    if (!it.choice) return;
    const seen = new Map<string, number>();
    let filled = 0;
    it.choice.options.forEach((o, j) => {
      if (!o.trim()) {
        out.push({ key: `${i}.o${j}`, text: '빈 보기입니다. 적거나 빼 주세요', why: `문항 ${n}의 보기 ${j + 1}이 비어 있습니다` });
        return;
      }
      filled++;
      const k = norm(o);
      const first = seen.get(k);
      if (first !== undefined) out.push({ key: `${i}.o${j}`, text: `보기 ${first + 1}과 같습니다`, why: `문항 ${n}의 보기 ${j + 1}이 보기 ${first + 1}과 같습니다` });
      else seen.set(k, j);
    });
    if (filled + (it.choice.other ? 1 : 0) < 2) out.push({ key: `${i}.opts`, text: '보기는 2개 이상 있어야 합니다', why: `문항 ${n}은 보기가 2개 이상 있어야 합니다` });
  });
  // 질문 글이 같은 칸이 둘이면 응답 시트 칸 제목이 겹침
  const asked = new Map<string, number>();
  t.items.forEach((it, i) => {
    for (const [f, text] of [['pick', it.choice?.question], ['write', it.write.question]] as const) {
      const k = norm(text ?? '');
      if (!k) continue;
      const first = asked.get(k);
      if (first !== undefined) out.push({ key: `${i}.${f}`, text: `문항 ${first + 1}과 질문 글이 같습니다`, why: `문항 ${i + 1}의 질문이 문항 ${first + 1}과 같아 응답 칸이 겹칩니다` });
      else asked.set(k, i);
    }
  });
  return out;
}

/** 다음 단계 단추 옆 이유 한 줄(문제가 없으면 null) */
export function nextWhy(issues: FormIssue[]): string | null {
  if (!issues.length) return null;
  return issues.length === 1 ? issues[0]!.why : `${issues[0]!.why} 외 ${issues.length - 1}건`;
}

/** 새 문항의 id: 기존 id 앞부분을 따르고 번호는 가장 큰 것 다음 */
function nextId(items: SurveyItem[]): string {
  const prefix = items[0]?.id.replace(/-\d+$/, '') || 'item';
  let max = 0;
  for (const it of items) {
    const m = /-(\d+)$/.exec(it.id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  let id = `${prefix}-${max + 1}`;
  const ids = new Set(items.map((x) => x.id));
  while (ids.has(id)) id = `${prefix}-${Number(id.slice(prefix.length + 1)) + 1}`;
  return id;
}

/** 「문항 더하기」로 들어오는 문항. 접수35: 고르기 없이 서술형 하나 */
export function newItem(items: SurveyItem[]): SurveyItem {
  return {
    id: nextId(items),
    competency: '수업에서 새로 시도한 점',
    write: { question: '이번 수업에서 배운 것 중 가장 기억에 남는 것을 써 주세요.' },
    example: UNIT_WRITE_EXAMPLE,
    teacherHint: '단원 이름을 넣으면 학생이 떠올리기 쉽습니다. 예) 「일차함수 단원을 통해 배운 것 중」',
  };
}

/** 보기 하나를 더함. 마지막이 「해당 없음」이면 그 앞에 넣고, 넣은 자리를 돌려줌. 고르기 질문이 없는 문항이면 -1 */
export function addOption(item: SurveyItem): number {
  if (!item.choice) return -1;
  const opts = item.choice.options;
  const at = opts.length && opts[opts.length - 1] === NA ? opts.length - 1 : opts.length;
  opts.splice(at, 0, '');
  return at;
}

/** 문항을 d칸(-1 위, 1 아래) 옮김. 옮겼으면 true */
export function moveItem(items: SurveyItem[], i: number, d: number): boolean {
  const j = i + d;
  if (i < 0 || i >= items.length || j < 0 || j >= items.length) return false;
  [items[i], items[j]] = [items[j]!, items[i]!];
  return true;
}
