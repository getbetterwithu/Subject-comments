/**
 * 268a 기록 원칙: AI가 만든 글이 왜 그렇게 나왔는지(이름 검사로 뺀 문장 수·판정 종류, 분량 보호로 막은 고침, 글감 분량 판정)를
 * 이 컴퓨터의 ai-trace.jsonl에 남김. 내 컴퓨터 서버로 띄운 화면에서만 서버가 넣어 준 window.seteukTrace로 보내고,
 * 그 밖(공개 웹사이트·시험)에서는 아무 데도 보내지 않음.
 * 글(초안·응답·잡힌 말·학생 이름)은 넣지 않음. 숫자와 고정 문구만.
 */
import type { NameLeak } from '../survey/nameGuard';
import type { StagedResult } from '../ai/tasks/staged';

export interface DecisionMeta {
  materialTier?: string;
  blocked?: { stage: string; reason: string; beforeBytes: number; afterBytes: number }[];
  nameGuard?: { dropped: number; kinds: Record<string, number>; regenerated?: boolean; outcome: string };
  /** 265e: 하한 회복(268b·268d) 결과. 불렀는지, 보탠 문장 수·바이트, 버린 후보 수, 건너뛴 이유(고정 문구) */
  recovery?: { attempted: boolean; addedCount: number; addedBytes: number; droppedCount: number; skippedReason?: string };
  /** 265d: 쓰기에 건넨 교사 체크 활동 수 */
  checkedActivities?: number;
  /** 280: 단계별 바뀐 문장 수와 종류(「verify:ungrounded」처럼 단계:종류 → 개수). 글은 넣지 않음 */
  changes?: Record<string, number>;
}

export type DecisionSink = (task: string, meta: DecisionMeta) => void;

let sink: DecisionSink | null = null;

/** 시험용: 기록을 받을 곳을 바꿈(null이면 화면의 window.seteukTrace) */
export function setDecisionSink(fn: DecisionSink | null): void {
  sink = fn;
}

export function noteDecision(task: string, meta: DecisionMeta): void {
  const fn = sink ?? (globalThis as { seteukTrace?: unknown }).seteukTrace;
  if (typeof fn !== 'function') return;
  try {
    (fn as DecisionSink)(task, meta);
  } catch {
    // 기록 실패는 글쓰기에 영향을 주지 않음
  }
}

/** 이름 검사 판정 종류별 개수(잡힌 말은 세기만 함) */
export function leakKinds(leaks: readonly NameLeak[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of leaks) out[l.kind] = (out[l.kind] ?? 0) + 1;
  return out;
}

/** 단계를 나누어 쓴 결과에서 기록할 칸: 글감 분량 판정과 막힌 고침(글 없이 단계·사유·바이트) */
export function stagedDecisionMeta(res: Pick<StagedResult, 'materialTier' | 'blocked' | 'recovery' | 'checkedActivities'> & Partial<Pick<StagedResult, 'changes'>>): DecisionMeta {
  const changes: Record<string, number> = {};
  for (const c of res.changes ?? []) {
    const key = `${c.stage ?? 'other'}:${c.kind ?? 'other'}`;
    changes[key] = (changes[key] ?? 0) + 1;
  }
  return {
    ...(Object.keys(changes).length ? { changes } : {}),
    ...(res.materialTier ? { materialTier: res.materialTier } : {}),
    ...(res.checkedActivities !== undefined ? { checkedActivities: res.checkedActivities } : {}),
    ...(res.recovery ? { recovery: { ...res.recovery } } : {}),
    blocked: (res.blocked ?? []).map((b) => ({ stage: b.stage, reason: b.reason, beforeBytes: b.beforeBytes, afterBytes: b.afterBytes })),
  };
}
