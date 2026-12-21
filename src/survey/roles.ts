import type { ColumnInfo, ColumnRole, Confidence, DetectedSurvey, RoleSource, SheetTable } from './types';
import { buildSurvey, isChoiceColumn, looksIdentity, mayHoldNames, splitIdName, SURNAMES } from './detect';

// ───────────────────────── AI 보조: 칸 역할 묻기 ─────────────────────────

/**
 * AI가 돌려줄 칸 역할 낱말(src/ai/tasks/columnRoles.ts와 같은 모양).
 * choice는 객관식 문항(역할은 question + choice 표시).
 */
export type AiColumnRole =
  | 'id'
  | 'name'
  | 'idName'
  | 'grade'
  | 'class'
  | 'number'
  | 'meta'
  | 'question'
  | 'choice'
  | 'exclude';

export const AI_COLUMN_ROLES: readonly AiColumnRole[] = [
  'id', 'name', 'idName', 'grade', 'class', 'number', 'meta', 'question', 'choice', 'exclude',
];

/** AI에 보낼 칸 하나: 제목, 가린 값 몇 개, 지금 코드가 본 역할 */
export interface ColumnRoleQueryColumn {
  /** 시트에서의 칸 위치(0부터). 답에서 같은 값으로 돌려받음 */
  col: number;
  /** 칸 제목(「(*)」 뗀 것) */
  title: string;
  /** 이름·학번·이메일을 가린 값 3~5개(서로 다른 원래 값에서 고름, 긴 값은 줄임). 값 종류가 적으면 더 적을 수 있음 */
  samples: string[];
  /** 코드가 지금 본 역할 */
  current: ColumnRole;
  /** 값이 있는 줄 수, 서로 다른 값 수, 평균 글자 수 */
  filled: number;
  distinct: number;
  avgLen: number;
}

export interface ColumnRoleQuery {
  /** 설문 전체 칸 제목(순서대로). 앞뒤 맥락용, 값은 없음 */
  allTitles: string[];
  /** 확신이 낮은 칸만 */
  columns: ColumnRoleQueryColumn[];
}

/** AI 답 한 칸 */
export interface ColumnRoleAnswerColumn {
  col: number;
  role: AiColumnRole;
  confidence: Confidence;
  /** 왜 그렇게 봤는지 한 줄(선생님 확인 표에 보여 줄 수 있음) */
  reason?: string;
}

export interface ColumnRoleAnswer {
  columns: ColumnRoleAnswerColumn[];
}

export interface ColumnRoleQueryOptions {
  /** 칸마다 보낼 값 수(3~5, 기본 5) */
  samples?: number;
  /** 값 하나 최대 글자 수(기본 60) */
  maxLen?: number;
  /** 더 가릴 이름 */
  extraNames?: string[];
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 설문 표에서 이름 후보 모으기(판별된 학생 이름 + 학번·이름처럼 보이는 모든 값의 이름 부분) */
function collectNames(table: SheetTable, detected: DetectedSurvey, extra: string[]): string[] {
  const names = new Set<string>();
  for (const s of detected.students) if (s.name.length >= 2) names.add(s.name);
  for (const r of table.rows) {
    for (const v of r) {
      const t = v.trim();
      if (t === '' || [...t].length > 20 || !looksIdentity(t)) continue;
      const { name } = splitIdName(t);
      if (name.length >= 2 && SURNAMES.has(name[0])) names.add(name);
    }
  }
  for (const n of extra) if (n.trim().length >= 2) names.add(n.trim());
  return [...names].sort((a, b) => b.length - a.length);
}

/**
 * 값 하나를 AI에 보낼 꼴로 가림: 이메일 → ○○○@○○○, 네 자리 이상 숫자 → 같은 자리 수의 #,
 * 알려진 이름 → ○, 짧은 값 안의 이름처럼 보이는 낱말(흔한 성 + 1~3글자) → ○. 긴 값은 줄임.
 */
export function maskSample(value: string, names: string[], maxLen = 60): string {
  let v = value.replace(/\s+/g, ' ').trim();
  v = v.replace(/[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+/g, '○○○@○○○');
  v = v.replace(/\d{4,}/g, (m) => '#'.repeat(m.length));
  for (const n of names) v = v.replace(new RegExp(escapeRe(n), 'g'), '○'.repeat([...n].length));
  if ([...v].length <= 20) {
    v = v.replace(/(?<![가-힣])([가-힣]{2,4})(?![가-힣])/g, (m) => {
      const head2 = m.slice(0, 2);
      const isName = (SURNAMES.has(head2) && m.length >= 3) || (SURNAMES.has(m[0]) && m.length >= 3);
      return isName ? '○'.repeat(m.length) : m;
    });
  }
  const chars = [...v];
  return chars.length > maxLen ? `${chars.slice(0, maxLen).join('')}…` : v;
}

/** 서로 다른 값을 골고루(앞·가운데·뒤) 골라 n개 */
function spreadPick(values: string[], n: number): string[] {
  const uniq = [...new Set(values.map((v) => v.trim()).filter((v) => v !== ''))];
  if (uniq.length <= n) return uniq;
  const out: string[] = [];
  for (let i = 0; i < n; i++) out.push(uniq[Math.floor((i * uniq.length) / n)]);
  return out;
}

/**
 * 확신이 낮은 칸만 모아 AI에 칸 역할을 묻는 입력을 만듦.
 * 보내는 것: 칸 제목, 가린 값 3~5개, 값 개수 통계. 학생 이름·학번·이메일 원문은 보내지 않음.
 * 낮은 칸이 없으면 columns가 빈 배열(AI를 부르지 않아도 됨).
 */
export function buildColumnRoleQuery(
  table: SheetTable,
  detected: DetectedSurvey,
  opts: ColumnRoleQueryOptions = {},
): ColumnRoleQuery {
  const n = Math.min(5, Math.max(3, opts.samples ?? 5));
  const maxLen = opts.maxLen ?? 60;
  const names = collectNames(table, detected, opts.extraNames ?? []);
  const low = detected.columns.filter((c) => c.confidence === 'low' && c.source !== 'teacher');
  const columns = low.map((c) => {
    const raw = table.rows.map((r) => r[c.col] ?? '');
    const xs = raw.map((v) => v.trim()).filter((v) => v !== '');
    // 서로 다른 원래 값에서 고름(가린 뒤 같아 보여도 그대로 둬 값이 몇 가지인지 보이게)
    const samples = spreadPick(xs, n).map((v) => maskSample(v, names, maxLen));
    return {
      col: c.col,
      title: maskSample(c.title, names, 120),
      samples,
      current: c.role,
      filled: xs.length,
      distinct: new Set(xs).size,
      avgLen: xs.length ? Math.round(xs.reduce((a, v) => a + [...v].length, 0) / xs.length) : 0,
    };
  });
  return { allTitles: table.headers.map((h) => maskSample(h.replace(/\s*(\(\s*\*\s*\)|\*)\s*$/, ''), names, 120)), columns };
}

// ───────────────────────── 역할 바꾸기(선생님·AI) ─────────────────────────

/** 바꿀 역할. choice를 주면 객관식 표시도 바꿈 */
export type RoleChange = ColumnRole | { role: ColumnRole; choice?: boolean; reason?: string };

function defaultRoleReason(role: ColumnRole, choice?: boolean): string {
  switch (role) {
    case 'id': return '학번 칸으로 판단함';
    case 'name': return '학생 이름 칸으로 판단함';
    case 'idName': return '학번·이름 칸으로 판단함';
    case 'grade': return '학년 칸으로 판단함';
    case 'class': return '반 칸으로 판단함';
    case 'number': return '번호 칸으로 판단함';
    case 'meta': return '설문 관리용 칸으로 판단함';
    case 'exclude': return '초안 근거에서 제외할 칸으로 판단함';
    case 'question': return choice ? '객관식 문항으로 판단함' : '서술형 문항으로 판단함';
    default: return '';
  }
}

/**
 * 칸 역할을 바꾸고 판별 결과(문항 번호·문항·학생별 학번·이름·답)를 다시 계산하는 순수 함수.
 * - 바꾼 칸은 확신 high, 정한 곳(source)은 기본 teacher
 * - 메타 칸을 「제외」로 바꾸면 메타 그대로(번호가 밀리지 않게)
 * - 메타 칸을 문항·학생 칸으로 바꾸면 번호가 생겨 뒤 문항 번호가 하나씩 밀림
 * - 객관식 표시를 따로 주지 않고 문항으로 바꾸면 값으로 다시 봄
 */
export function applyColumnRoles(
  table: SheetTable,
  detected: DetectedSurvey,
  changes: Record<number, RoleChange>,
  source: RoleSource = 'teacher',
  dupPicks?: Record<string, number>,
): DetectedSurvey {
  const columns: ColumnInfo[] = detected.columns.map((c) => {
    const ch = changes[c.col];
    if (ch === undefined) return { ...c };
    const { role, choice, reason } = typeof ch === 'string' ? { role: ch, choice: undefined, reason: undefined } : ch;
    const next: ColumnInfo = { ...c, confidence: 'high', source };
    if (source === 'ai') {
      const r = reason?.trim() || defaultRoleReason(role, choice);
      if (r) next.reason = r;
    } else {
      delete next.reason;
    }
    if (role === 'exclude' && c.role === 'meta') return next;
    next.role = role;
    if (role !== 'meta') delete next.metaKind;
    else next.metaKind = c.metaKind ?? 'other';
    if (role === 'question') {
      next.choice = choice ?? isChoiceColumn(table.rows.map((r) => r[c.col] ?? ''));
    } else if (choice !== undefined) {
      next.choice = choice;
    } else {
      delete next.choice;
    }
    return next;
  });
  return buildSurvey(table, columns, dupPicks);
}

/** AI 낱말 → 칸 역할 */
export function aiRoleToChange(role: AiColumnRole): { role: ColumnRole; choice?: boolean } {
  if (role === 'choice') return { role: 'question', choice: true };
  if (role === 'question') return { role: 'question', choice: false };
  return { role };
}

/**
 * AI 답을 반영. 확신 high인 답만 바꾸고(source 'ai'), low인 답은 그대로 둬 선생님이 확인.
 * 묻지 않은 칸, 알 수 없는 낱말, 선생님이 이미 정한 칸은 무시.
 * 학생 이름이 든 칸일 수 있으면 AI가 문항이라고 해도 바꾸지 않음(선생님만 바꿀 수 있음).
 */
export function applyAiColumnRoles(
  table: SheetTable,
  detected: DetectedSurvey,
  answer: ColumnRoleAnswer,
  asked?: ColumnRoleQuery,
): DetectedSurvey {
  const askedCols = asked ? new Set(asked.columns.map((c) => c.col)) : null;
  const changes: Record<number, RoleChange> = {};
  for (const a of answer.columns ?? []) {
    if (!AI_COLUMN_ROLES.includes(a.role) || a.confidence !== 'high') continue;
    if (askedCols && !askedCols.has(a.col)) continue;
    const cur = detected.columns.find((c) => c.col === a.col);
    if (!cur || cur.source === 'teacher') continue;
    if ((a.role === 'question' || a.role === 'choice') && cur.role !== 'question' && mayHoldNames(table, detected.columns, a.col)) continue;
    changes[a.col] = { ...aiRoleToChange(a.role), ...(a.reason?.trim() ? { reason: a.reason.trim() } : {}) };
  }
  return applyColumnRoles(table, detected, changes, 'ai');
}
