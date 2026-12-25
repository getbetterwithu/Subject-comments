// 글이 기계처럼 읽히는 자리 찾기(접수19): 같은 틀 되풀이, 이웃한 문장의 같은 구절, 「~고 ~고 ~고」, 이어지는 토막 문장, 조사 겹침,
// 자료에 없는 말하기 서술어. 순수 함수만 있음(AI·화면 없음). 막지 않고 다시 쓸 이유로만 씀.
// 원칙: 선생님이 고른 말투보다 앞섬. 뚜렷한 것만 잡고, 애매하면 잡지 않음.

import { findOverlaps } from './overlap';
import { sentenceLength, splitSentences } from './toneMatch';

/** 이보다 짧은 문장이 둘 이어지면 토막 문장(마침표 제외, 공백 포함) */
export const FRAGMENT_CHARS = 20;
/** 이보다 짧은 문장이 셋 이어져도 토막 문장 */
export const SHORT_RUN_CHARS = 24;

const QUOTED_RE = /['‘“「"][^'’”」"]*['’”」"]/g;
const PARTICLE_RE = /(?:에서는|으로는|에서|으로|에게|까지|부터|처럼|보다|에는|과는|와는|은|는|이|가|을|를|의|에|와|과|로|도|만)$/;

const words = (s: string): string[] => s.trim().replace(/[.?!。…]+$/, '').split(/\s+/).map((w) => w.replace(/[,，·]+$/, '')).filter(Boolean);
/** 두 음절 넘게 남을 때만 조사를 뗌(한 음절 낱말이 엉뚱하게 같아지지 않게) */
const bare = (w: string): string => {
  const t = w.replace(PARTICLE_RE, '');
  return t.length >= 2 ? t : w;
};

/** 문장 끝 두 어절(「원리를 설명함」). 두 어절이 안 되면 빈 문자열 */
function tail(s: string): string {
  const w = words(s);
  return w.length >= 4 ? w.slice(-2).join(' ') : '';
}

/** 이웃한 두 문장에 똑같이 나오는 가장 긴 어절 묶음. 마지막 어절은 조사가 달라도 같은 것으로 봄 */
export function sharedRun(a: string, b: string): string[] {
  const x = words(a);
  const y = words(b);
  let best: string[] = [];
  for (let i = 0; i < x.length; i++) {
    for (let j = 0; j < y.length; j++) {
      let n = 0;
      while (i + n < x.length && j + n < y.length && x[i + n] === y[j + n]) n++;
      if (i + n < x.length && j + n < y.length && bare(x[i + n]!) === bare(y[j + n]!)) n++;
      if (n > best.length) best = x.slice(i, i + n);
    }
  }
  return best;
}

/** 「산성 용액과 염기성 용액」처럼 이름만 이어진 묶음은 다시 나와도 됨 */
const onlyNames = (run: readonly string[]): boolean => run.slice(0, -1).every((w) => /(?:와|과|의|및)$/.test(w) || !/(?:은|는|던|고|며|서|게|을|를|이|가|에|로|마다)$/.test(w));

/** 「~하고」로 이은 자리 수. 「~라고 봄」, 「~하려고」, 「~하고 있음」은 세지 않음 */
export function countGo(sentence: string): number {
  const w = words(sentence.replace(QUOTED_RE, ' '));
  return w.filter((x, i) => /[가-힣]고$/.test(x) && !/(?:다고|라고|냐고|자고|려고|최고|창고|사고|참고|광고|경고)$/.test(x) && !/^있/.test(w[i + 1] ?? '')
    // 이음말 「그리고」는 빼고 「표를 그리고」는 셈
    && (x !== '그리고' || /[을를]$/.test(w[i - 1] ?? ''))).length;
}

/** 「와·과」로 끝나는 이름(조사가 아님) */
const NOUN_GWA = /(?:효과|결과|사과|교과|통과|성과|여과|투과|경과|학과|초과|부과|기와|대화와)$/;
const joinsWa = (w: string): boolean => /[가-힣][와과]$/.test(w) && !NOUN_GWA.test(w);

/** 「화장지와 신문지와 코팅지」 */
function doubledWa(s: string): string {
  const w = words(s.replace(QUOTED_RE, ' '));
  for (let i = 0; i + 2 < w.length; i++) {
    if (joinsWa(w[i]!) && joinsWa(w[i + 1]!) && !/^(?:함께|같이|더불어|달리|비교|협력|협의|의논|상의)/.test(w[i + 2]!)) return `${w[i]} ${w[i + 1]} ${bare(w[i + 2]!)}`;
  }
  return '';
}

/** 「드리블하는 법을 동작을 나누어」처럼 바로 이어진 두 목적어. 「가을」, 「마을」처럼 을로 끝나는 이름은 뺌 */
function doubledObject(s: string): string {
  const w = words(s.replace(QUOTED_RE, ' '));
  const obj = (x: string): boolean => /[가-힣](?:을|를)$/.test(x) && !/^(?:가을|마을|노을|고을|개울|이를|서를)$/.test(x) && !/(?:마을|노을)$/.test(x);
  // 「이유를 근거를 들어 설명함」처럼 굳어진 말
  const idiom = (i: number): boolean => /^(?:근거|예|사례)를$/.test(w[i]!) && /^들/.test(w[i + 1] ?? '');
  // 쉼표로 나뉜 것(「표를, 그래프를」)은 늘어놓은 것
  const raw = s.trim().split(/\s+/);
  for (let i = 0; i + 1 < w.length; i++) if (obj(w[i]!) && obj(w[i + 1]!) && !idiom(i + 1) && !raw.includes(`${w[i]},`)) return `${w[i]} ${w[i + 1]}`;
  return '';
}

/** 앞에 둔 「~다는 것을」과 문장 끝 서술어 사이가 이보다 멀면 읽기 어려움 */
export const FAR_OBJECT_CHARS = 40;
const FRONT_OBJECT_RE = /[가-힣]는\s(?:것|점|사실|원리|이유|모습|과정)(?:을|은)?를?\s/;

/** 앞에 둔 목적어와 서술어가 멀리 떨어졌는지. 그 사이에 다른 「을·를」이 있을 때만(다른 일이 끼어든 것) */
function farObject(s: string): string {
  const m = FRONT_OBJECT_RE.exec(s);
  if (!m || m.index > 45) return '';
  const rest = s.slice(m.index + m[0].length);
  const next = /[가-힣](?:을|를)\s/.exec(rest);
  if (!next || sentenceLength(rest) < FAR_OBJECT_CHARS) return '';
  // 「~다는 것을 알아내고 표를 그림」처럼 제 서술어가 바로 이어지면 괜찮음
  const own = words(rest.slice(0, next.index)).some((w) => /(?:고|며|여|해|어|아|뒤|으나|지만)$/.test(w));
  return own ? '' : `~${m[0].trim()}`;
}

/** 다시 쓸 이유. 앞에 「문장 N」(1부터)이 붙음 */
export function flowProblems(sentences: readonly string[]): string[] {
  const ss = sentences.flatMap(splitSentences);
  const out: string[] = [];

  const byTail = new Map<string, number[]>();
  ss.forEach((s, i) => {
    const t = tail(s);
    if (t) byTail.set(t, [...(byTail.get(t) ?? []), i + 1]);
  });
  for (const [t, nos] of byTail) {
    if (nos.length > 1) out.push(`문장 ${nos.at(-1)}: 문장 ${nos[0]}처럼 「${t}」으로 맺어 같은 틀이 되풀이됨. 문장 짜임과 끝말을 다르게 쓸 것`);
  }

  for (let i = 1; i < ss.length; i++) {
    const run = sharedRun(ss[i - 1]!, ss[i]!);
    if (run.length >= 3 && !onlyNames(run)) out.push(`문장 ${i + 1}: 바로 앞 문장의 「${run.join(' ')}」을 되풀이함. 두 문장을 합치거나 다시 나온 말을 뺄 것`);
  }

  const go = ss.map(countGo);
  const twice = go.flatMap((n, i) => (n === 2 ? [i + 1] : []));
  go.forEach((n, i) => {
    if (n >= 3) out.push(`문장 ${i + 1}: 「~고」로 ${n}번 이음. 「~한 뒤」, 「~하여」로 바꾸거나 문장을 나눌 것`);
  });
  if (twice.length >= 2) out.push(`문장 ${twice[1]}: 「~고 ~고 ~함」 짜임이 문장 ${twice[0]}에 이어 또 나옴. 한쪽은 「~한 뒤」, 「~하여」로 바꿀 것`);

  const len = ss.map(sentenceLength);
  for (let i = 1; i < ss.length; i++) {
    const two = len[i - 1]! < FRAGMENT_CHARS && len[i]! < FRAGMENT_CHARS;
    const three = i >= 2 && [i - 2, i - 1, i].every((k) => len[k]! < SHORT_RUN_CHARS);
    if (two || three) {
      out.push(`문장 ${i + 1}: 앞 문장과 함께 토막 문장이 이어짐. 이어지는 일은 한 문장으로 합칠 것`);
      break;
    }
  }

  ss.forEach((s, i) => {
    const m = farObject(s.replace(QUOTED_RE, '이름'));
    if (m) out.push(`문장 ${i + 1}: 앞에 둔 「${m}」이 문장 끝 서술어와 너무 멀어 읽기 어려움. 순서는 그대로 두고 그 사이에 낀 활동 설명을 짧게 줄일 것`);
    // 「줄이자라는 글」: 풀어 옮긴 말에 「라는」이 덧붙음(「자라는 식물」, 「모자라는」은 아님)
    const q = /(?<![가-힣])(?!모자라는)[가-힣]+자라는(?=\s(?:글|건의문|주장|의견|제목|광고|말))/.exec(s);
    if (q) out.push(`문장 ${i + 1}: 「${q[0]}」은 어색함. 「~자는」으로 쓸 것`);
    const o = doubledObject(s);
    if (o) out.push(`문장 ${i + 1}: 「${o}」에서 목적어가 겹침. 하나로 줄이거나 짜임을 바꿀 것`);
    const w = doubledWa(s);
    if (w) out.push(`문장 ${i + 1}: 「${w}」에서 「와·과」가 겹침. 쉼표로 늘어놓을 것`);
  });
  return out;
}

/** 보기 문구를 이만큼 넘게 이어서 옮기면 베낀 것(반 학생 모두의 글에 같은 구절이 생김) */
export const COPIED_CHOICE_WORDS = 4;

/** 보기에서 고른 답을 글자 그대로 옮긴 문장 */
export function copiedChoices(sentences: readonly string[], chosen: readonly string[]): string[] {
  const picks = chosen.join('\n').trim();
  if (!picks) return [];
  return sentences.flatMap(splitSentences).flatMap((s, i) => {
    const hit = findOverlaps([{ id: 's', text: s }, { id: 'c', text: picks }], { minWords: COPIED_CHOICE_WORDS })[0];
    return hit ? [`문장 ${i + 1}: 보기 문구 「${hit.phrase}」을 그대로 옮김. 여러 학생의 글에 같은 구절이 생기니, 직접 쓴 답만으로 충분하면 빼고 아니면 짧게 풀어 쓸 것`] : [];
  });
}

/** 자료보다 이만큼 넘게 길어지면 늘여 쓴 것(고르기 답처럼 짧은 말은 문장이 되며 조금 길어짐) */
export const PADDING_RATIO = 1.3;
/** 작업군51: 이보다 짧은 글은 늘여 쓴 것으로 보지 않음(낱말 하나뿐인 답도 한 문장으로 쓰면 응답의 몇 배가 됨) */
export const PADDING_MIN_BYTES = 150;

/** 응답이 목표 분량보다 적은 학생의 글이 응답보다 훨씬 길어졌는지(바이트) */
export function paddingProblem(draftBytes: number, materialBytes: number, targetBytes: number): string | null {
  if (!materialBytes || materialBytes >= targetBytes || draftBytes <= materialBytes * PADDING_RATIO || draftBytes <= PADDING_MIN_BYTES) return null;
  return `글(${draftBytes}바이트)이 학생 응답(${materialBytes}바이트)보다 크게 길어짐. 되풀이한 말과 응답에 없는 풀이를 빼고 짧게 쓸 것`;
}

const TELLING_END_RE = /(설명|발표|제시|소개|풀이|전달|안내)(?:함|해\s*냄|해\s*줌)\s*[.?!]*$/;
/** 말하거나 써서 내보인 일의 근거로 보는 말(활동 이름 포함) */
const TELLING_BASIS_RE = /설명|발표|제시|소개|풀이|풀어|전달|안내|말하|말했|말해|말함|이야기|얘기|알려|알렸|가르|토의|토론|질문|대답|답했|답함|의견|보고서|포스터|글쓰기|글을\s*[쓰썼씀]|문제\s*만들|영상\s*만들|신문\s*만들/;

/**
 * 자료에 말하거나 써서 내보인 일이 전혀 없는데 「설명함」, 「제시함」으로 맺은 문장.
 * 배운 점을 「설명함」으로 바꾸면 하지 않은 일을 했다고 적는 것이 됨
 */
export function ungroundedTelling(sentences: readonly string[], facts: readonly string[]): string[] {
  if (facts.some((f) => TELLING_BASIS_RE.test(f))) return [];
  return sentences.flatMap(splitSentences).flatMap((s, i) => {
    const m = s.match(TELLING_END_RE);
    return m ? [`문장 ${i + 1}: 자료에 없는 행위 「${m[0].replace(/[\s.?!]+$/, '')}」으로 맺음. 자료에 적힌 한 일이나 알게 된 것으로 쓸 것`] : [];
  });
}

/** 문장을 맺은 말이 같은 문장 앞에서 이미 서술어로 나옴(「익히며 ~ 익힘」, 「사용하기 위해 ~ 사용함」) */
function echoedEnd(sentence: string): string {
  const w = words(sentence.replace(QUOTED_RE, ' '));
  const last = w.pop() ?? '';
  const noun = /^([가-힣]{2,})함$/.exec(last)?.[1];
  if (noun) return w.some((x) => new RegExp(`^${noun}(?:하|한|함|해|했|할)`).test(x)) ? last : '';
  const eum = /^([가-힣]*[가-힣])음$/.exec(last)?.[1];
  const c = last.charCodeAt(last.length - 1) - 0xac00;
  // 「익힘」 → 「익히」, 「넣음」 → 「넣」
  const base = eum ?? (last.length >= 2 && c >= 0 && c % 28 === 16 ? last.slice(0, -1) + String.fromCharCode(0xac00 + c - 16) : '');
  if (!base || /^(?:있|없|같|많|않|싶|하|되)$/.test(base) || /[하되]$/.test(base)) return '';
  return w.some((x) => x.startsWith(base)) ? last : '';
}

/** 설문에 답한 일을 학생이 한 일처럼 옮긴 말(「쉽게 외웠다고 밝힘」) */
const SURVEY_VOICE_RE = /[가-힣]*[가-힣]다고\s(?:밝히|밝힘|밝혔|답하|답함)/;
const PAST_RE = /[았었였했됐갔왔봤났렸겼쳤졌냈웠꼈켰뒀]다고\s/;
/** 문장 끝이 남이 한 일(「친구가 득점함」) */
const OTHERS_END_RE = /(?:친구|짝|상대|상대편|팀원|동료|선생님|교사)(?:들)?[이가]\s(?:[^\s,]+\s){0,3}[^\s,]+[가-힣]\.?$/;

/** 문장 하나 안에서 말이 걸리는 자리(같은 낱말 세 번은 A를 받은 문장도 열에 하나가 걸려 세지 않음. 2026-12-21 A를 받은 문장 308개와 공식 예시 273개로 헛잡음을 잼) */
export function wordProblems(sentence: string): string[] {
  const end = echoedEnd(sentence);
  const bareText = sentence.replace(QUOTED_RE, ' ');
  const said = SURVEY_VOICE_RE.exec(bareText)?.[0];
  const other = OTHERS_END_RE.exec(sentence.trim())?.[0];
  return [
    ...(end ? [`「${end}」으로 맺은 말이 같은 문장 앞에 이미 나옴. 한쪽을 빼거나 짜임을 바꿀 것`] : []),
    ...(said && PAST_RE.test(said) ? [`「${said}」은 설문에 답한 말투임. 그때 한 일로 쓸 것`] : []),
    ...(other ? [`「${other.replace(/\.$/, '')}」처럼 남이 한 일로 끝남. 이 학생이 한 일이나 알아낸 것으로 맺을 것`] : []),
  ];
}
