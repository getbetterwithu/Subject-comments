import { flat } from '../rules/text';
import type { Finding } from '../rules/types';

// 떨어진 이유를 유형으로 나누고, 유형마다 정해 둔 처방을 골라 AI에 보냄.
// 처방은 코드 밖 파일(처방표.json)에 쌓음. 첫 쓰기에는 first 항목을, 다시 쓰기에는 걸린 유형만 보냄.

// 「행동만 있음」은 판단을 붙이려다 문장과 어긋난 것(L01)이나 심사가 판단이 빠졌다고 본 것. judgment를 빈 글로 둔 문장은 맞는 판단이 없어 일부러 뺀 것이라 이 흠이 아님(작업군51)
export const FLAW_TYPES = [
  '행동만 있음', '판단만 있음', '역량 불일치', '학생 입장', '없는 사실', '부풀림', '앞날', '하지 않은 일', '섞음', '뒤바뀜', '메모와 어긋남', '단점', '쓸 수 없는 내용',
  '전하는 말투', '나열', '되풀이', '같은 판단', '어색한 말', '말끝', '이름', '인용', '분량', '모양', '기타',
] as const;
export type FlawType = (typeof FLAW_TYPES)[number];

export interface Flaw {
  type: FlawType;
  by: 'program' | 'grounding' | 'quality';
  /** 프로그램 검사의 규칙 번호 */
  rule?: string;
  /** 문장 번호(0부터) */
  sentence?: number;
  /** AI에 보낼 이유 한 줄 */
  reason: string;
}

/** 기록에 남겨도 되는 모양. 학생 글과 심사 AI가 적은 말은 넣지 않음 */
export interface FlawRecord {
  /** 몇 번째 쓰기에서 나왔는지 */
  write: number;
  type: FlawType;
  by: Flaw['by'];
  rule?: string;
}

export interface Remedy {
  type: FlawType;
  /** 어떻게 고칠지 */
  how: string;
  /** 같은 유형이 다시 나왔을 때 쓰는 다른 방법 */
  again: string;
  evidence: string;
  before: string;
  after: string;
  /** 첫 쓰기 지시문에도 넣을지 */
  first: boolean;
}

const MAX_REASON = 200;
const clip = (s: string): string => Array.from(flat(s)).slice(0, MAX_REASON).join('');

const BANNED_TYPE: Record<string, FlawType> = { 빈말: '판단만 있음', 지어낸칭찬: '부풀림', 추측: '앞날', 기재금지: '쓸 수 없는 내용' };
const RULE_TYPE: Record<string, FlawType> = {
  C01: '분량', C02: '인용', C03: '메모와 어긋남', C04: '단점', C06: '이름', C09: '말끝', C10: '하지 않은 일', C11: '모양', B12: '전하는 말투',
  L01: '행동만 있음', L02: '판단만 있음', L03: '역량 불일치', L04: '부풀림', L05: '되풀이', L06: '학생 입장', L07: '없는 사실', L08: '어색한 말', L09: '같은 판단',
};

export function flawOfFinding(f: Finding): Flaw {
  const banned = /^금지표현\((.+)\)$/.exec(f.basis)?.[1];
  const type: FlawType = banned
    ? (BANNED_TYPE[banned] ?? '기타')
    : f.rule === 'C02' && f.reason.startsWith('아직 일어나지')
      ? '앞날'
      : (RULE_TYPE[f.rule] ?? (f.rule.startsWith('B') ? '쓸 수 없는 내용' : '기타'));
  // 이름과 민감한 말은 옮겨 적지 않음
  const quote = f.text && !/^(?:B|C06)/.test(f.rule) && Array.from(f.text).length <= 30 ? ` (「${flat(f.text)}」)` : '';
  return { type, by: 'program', rule: f.rule, reason: clip(f.reason) + quote, ...(f.sentence === undefined ? {} : { sentence: f.sentence }) };
}

/** 심사 AI가 이유에 쓰지 않기로 한 말을 적으면 바꿈. 이유는 담임에게도 보임 */
const plainWords = (t: string): string =>
  t
    .replace(/\uae4c\ub2ed(\uc740|\uc774|\uc744|\uacfc|\uc73c\ub85c)?/g, (_, j?: string) => `이유${j ? { 은: '는', 이: '가', 을: '를', 과: '와', 으로: '로' }[j] : ''}`)
    .replace(/(?<![가-힣])\uacac(주|준|줄|줌|줘)/g, (_, e: string) => `비교${{ 주: '하', 준: '한', 줄: '할', 줌: '함', 줘: '해' }[e]}`)
    .replace(/비교하어/g, '비교해');

/** 심사 AI가 이유 앞에 붙인 「[부풀림]」을 읽음. 모르는 유형이면 기타 */
export function flawOfReason(by: 'grounding' | 'quality', reason: string, sentence?: number): Flaw {
  reason = plainWords(reason);
  const label = /\[([^\]]+)\]/.exec(reason)?.[1]?.trim();
  const type = FLAW_TYPES.find((t) => t === label) ?? '기타';
  const at = sentence ?? (/^\D{0,12}(\d+)번/.exec(reason) ? Number(/(\d+)번/.exec(reason)![1]) - 1 : undefined);
  return { type, by, reason: clip(reason.replace(/\s*\[[^\]]+\]\s*/, ' ').replace(/^\s*\d+번(?:\s*문장)?\s*:?\s*/, '')), ...(at === undefined ? {} : { sentence: at }) };
}

export const flawLine = (f: Flaw): string => `${f.sentence === undefined ? '' : `${f.sentence + 1}번 문장 `}[${f.type}] ${f.reason}`;

/** 처방표.json을 읽음. 모양이 다르면 오류 */
export function parseRemedies(json: string): Remedy[] {
  const list: unknown = JSON.parse(json.replace(/^\uFEFF/, ''));
  if (!Array.isArray(list)) throw new Error('처방표: 배열이 아님');
  const seen = new Set<string>();
  return list.map((x: unknown, i): Remedy => {
    const r = x as Remedy;
    const texts = ['how', 'again', 'evidence', 'before', 'after'] as const;
    if (typeof x !== 'object' || x === null || !FLAW_TYPES.includes(r.type) || typeof r.first !== 'boolean' || texts.some((k) => typeof r[k] !== 'string') || !r.how.trim()) {
      throw new Error(`처방표 ${i + 1}번째: 모양이 다름`);
    }
    if (seen.has(r.type)) throw new Error(`처방표: 유형이 겹침: ${r.type}`);
    seen.add(r.type);
    return { type: r.type, how: r.how, again: r.again, evidence: r.evidence, before: r.before, after: r.after, first: r.first };
  });
}

const sample = (r: Remedy): string =>
  r.before ? `\n  보기) ${r.evidence ? `근거 「${r.evidence}」 / ` : ''}나쁨 「${r.before}」 / ${r.after ? `고침 「${r.after}」` : '고침: 문장을 지움'}` : '';

/** 첫 쓰기 지시문 끝에 붙이는 글. 지금까지 자주 떨어진 이유와 막는 법 */
export function knowledgeSection(remedies: readonly Remedy[]): string {
  const xs = remedies.filter((r) => r.first);
  if (!xs.length) return '';
  return [
    '\n\n---\n\n## 자주 떨어지는 이유와 막는 법',
    '앞서 쓴 초안들이 심사에서 떨어진 이유다. 내기 전에 문장마다 하나씩 비교해 본다. 보기의 낱말과 장면은 가져오지 않는다.',
    ...xs.map((r) => `- [${r.type}] ${r.how}${sample(r)}`),
  ].join('\n');
}

/** 걸린 유형의 처방. 앞에서도 걸렸던 유형이면 다른 방법을 보냄 */
export function prescribe(flaws: readonly Flaw[], remedies: readonly Remedy[], seenBefore: ReadonlySet<FlawType>): string[] {
  const types = new Set(flaws.map((f) => f.type));
  return remedies.filter((r) => types.has(r.type)).map((r) => `[${r.type}] ${seenBefore.has(r.type) && r.again ? r.again : r.how}${sample(r)}`);
}
