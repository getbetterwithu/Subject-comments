import { checkWords } from '../rules/checkWords';
import { hasBlock, type Finding } from '../rules/types';
import { FACT_NOTE, FACT_RULES, PRIVATE_RULES, renameEvents } from '../rules/wordRules';
import { maskNames, type MaskResult, type NameDecision, type Student } from './maskNames';

// AI에 보내기 전 단계: 명단 대조로 이름 가리기 → 행사 이름 바꾸기(「체육대회」 → 「체육 행사」) → 낱말 검사 → 담임이 나갈 글을 읽고 확인.
// 개인 사정(병·가정·상담·학교폭력·가족 직업)이 적힌 칸은 보내지 않고 빼기만 함. 다음 단계를 막지 않음.
// 성적·대회와 상 같은 기재할 수 없는 사실은 칸을 막지 않고 보내며, AI가 초안에서 그 사실만 빼고 씀.
// 명단 밖 이름 후보는 참고로만 보여 줌. 담임이 「가리기」를 고르면 가림.

/** 설문은 q1~q13(q13이 자유 문항) */
export const isItemId = (id: string): boolean => /^q(?:[1-9]|1[0-3])$/.test(id);
/** 메모는 M1부터 */
export const isMemoId = (id: string): boolean => /^M[1-9]\d*$/.test(id);

export interface TextInput {
  text: string;
  /** 이 글에서 나온 이름 의심에 대한 담임의 결정 */
  decisions?: readonly NameDecision[];
}

export interface MemoInput extends TextInput {
  id: string;
  /** 담임이 고치기 전의 글. 막힌 이야기를 고쳐 지운 뒤에도 다른 칸을 확인하게 함 */
  original?: string;
  /** 예전 「막힌 이야기와 관련 없음」 확인 열쇠. 이제 보지 않음(서버 자료와 맞추려고 남겨 둠) */
  unrelatedKey?: string | null;
}

export interface ItemInput extends MemoInput {
  /** 담임이 골랐는지 */
  selected: boolean;
}

export interface PrepareInput {
  roster: readonly Student[];
  selfId: string;
  items: readonly ItemInput[];
  memos?: readonly MemoInput[];
  /** 담임의 추가 요청(말투·강조할 점). 근거로 쓰지 않지만 AI로 나가므로 똑같이 거침 */
  request?: TextInput;
  schoolWords?: readonly string[];
  /** 담임이 나갈 글을 읽고 「읽었고 이름이 없음」을 누른 때의 PrepareResult.readKey. 나갈 글이 한 글자라도 바뀌면 확인이 풀림 */
  confirmedReadKey?: string | null;
}

/** AI로 나가는 글 전부 */
export interface Outgoing {
  sources: { id: string; text: string }[];
  request: string;
}

export interface PreparedText extends MaskResult {
  /** 기재할 수 없는 사실(FACT_RULES)은 level을 warn으로 낮추고 이유를 FACT_NOTE로 바꿔 둠 */
  findings: Finding[];
  /** 개인 사정이 적혀 AI로 보내지 않는 칸. 골라도 나가지 않음 */
  locked: boolean;
}

export interface PreparedItem extends PreparedText {
  id: string;
  selected: boolean;
  /** 추천해도 되는지(빈칸·개인 사정·주의가 없음. AI가 빼고 쓸 사실과 이름 후보는 추천을 막지 않음) */
  recommendable: boolean;
  /** 예전 「막힌 이야기와 관련 없음」 관문(W11). 이제 늘 null·false */
  relatedKey: string | null;
  relatedRequired: boolean;
  relatedConfirmed: boolean;
}

/**
 * blocked: 담임의 추가 요청에 개인 사정이 있음(요청은 빼고 보낼 수 없는 한 덩어리라서).
 * read-check: 담임이 나갈 글을 읽고 확인하지 않음.
 * name-check·related-check: 예전 관문. 이제 내지 않음(서버 코드와 맞추려고 남겨 둠).
 */
export type NotReady = 'blocked' | 'name-check' | 'related-check' | 'read-check' | 'nothing-selected';

export interface PrepareResult {
  items: PreparedItem[];
  request: PreparedText | null;
  notReady: NotReady[];
  /** 담임에게 보일, 실제로 나갈 글 전체(고른 칸, 메모, 추가 요청). 개인 사정이 적힌 칸은 들지 않음 */
  preview: Outgoing;
  /** 이 학생의 preview를 읽었다는 확인 열쇠. 고른 글이 없으면 null */
  readKey: string | null;
  /** 보낼 글. notReady가 비어 있을 때만 있으며 preview와 같음 */
  send: Outgoing | null;
}

/** 기재할 수 없는 사실은 칸을 막지 않고 AI가 빼고 쓴다는 안내로 바꿈 */
const soften = (f: Finding): Finding => (FACT_RULES.has(f.rule) && f.level === 'block' ? { ...f, level: 'warn', reason: FACT_NOTE } : f);
const isFactNote = (f: Finding): boolean => FACT_RULES.has(f.rule);

export function prepareForAi(input: PrepareInput): PrepareResult {
  const prepareText = (src: TextInput): PreparedText => {
    const masked = maskNames(src.text, { roster: input.roster, selfId: input.selfId, decisions: src.decisions });
    const text = renameEvents(masked.text);
    const raw = checkWords(text, { stage: 'input', schoolWords: input.schoolWords });
    const findings = raw.map(soften);
    return { ...masked, text, findings, locked: raw.some((f) => f.level === 'block' && PRIVATE_RULES.has(f.rule)) };
  };

  const ids = new Set<string>();
  const prepareItem = (src: MemoInput, selected: boolean, valid: boolean): PreparedItem => {
    if (!valid) throw new Error(`근거 번호가 맞지 않음: ${src.id}`);
    if (ids.has(src.id)) throw new Error(`근거 번호가 겹침: ${src.id}`);
    ids.add(src.id);
    const p = prepareText(src);
    const filled = !!p.text.trim();
    return {
      ...p,
      id: src.id,
      // 개인 사정이 적힌 칸은 골라도 나가지 않음. 다른 칸은 막지 않음
      selected: filled && selected && !p.locked,
      recommendable: filled && !p.locked && p.findings.every(isFactNote),
      relatedKey: null,
      relatedRequired: false,
      relatedConfirmed: false,
    };
  };
  const items = [
    ...input.items.map((x) => prepareItem(x, x.selected, isItemId(x.id))),
    // 메모는 적어 두면 고른 것으로 봄
    ...(input.memos ?? []).map((x) => prepareItem(x, true, isMemoId(x.id))),
  ];

  const request = input.request?.text.trim() ? prepareText(input.request) : null;
  const chosen = items.filter((x) => x.selected);
  const notReady: NotReady[] = [];
  if (!chosen.length) notReady.push('nothing-selected');
  if (request?.locked || (request && hasBlock(request.findings))) notReady.push('blocked');
  const preview: Outgoing = { sources: chosen.map(({ id, text }) => ({ id, text })), request: request?.text ?? '' };
  // 두 학생의 글이 같아도 확인은 학생마다 받음
  const readKey = chosen.length ? JSON.stringify([input.selfId, preview]) : null;
  if (readKey !== null && input.confirmedReadKey !== readKey) notReady.push('read-check');
  return { items, request, notReady, preview, readKey, send: notReady.length ? null : preview };
}
