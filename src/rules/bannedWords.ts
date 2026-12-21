// 소유자가 절대 쓰지 않는 말(2026-12-21). 이 말은 이 파일과 시험 하나(tests/rules/bannedWords.test.ts)에만 적음.
// 다른 자리에 다시 들어오면 그 시험이 떨어짐.

/** 글을 쓰거나 고치는 지시문에 붙이는 한 줄. 지시문마다 따로 적지 않고 여기 것만 씀 */
export const BANNED_NOTE = '「까닭」과 「견주다」는 어떤 꼴로도 쓰지 않는다. 학생이 썼어도 「이유」, 「비교하다」로 바꾼다.';
export const BANNED_REASON = '「까닭」과 「견주다」는 쓰지 않음 — 「이유」나 「원인」, 「비교하다」로 쓸 것.';
export const BANNED_BASIS = '소유자 규칙: 「까닭」과 「견주다」는 절대 쓰지 않고 「이유」「원인」, 「비교하다」로 쓴다.';
export const BANNED_EXAMPLE = '멸종위기종을 보호하는 까닭을 정리해 보고서로 제출함.';

/**
 * 「견주다」의 꼴. 낱말 첫머리만 봄(「의견 주」, 「발견 준」은 다른 말).
 * 개를 기르는 사람을 이르는 「견주(가, 를, 와, 에게)」도 다른 말이라 어미가 붙은 것만 봄
 */
const COMPARE = '(?<![가-힣])견(?:줘|줬|줌|준|줄|줍|주(?:어|었|고|며|면|는|던|지|기|게|거|자|려|도록|니|다|되|듯|시))';
const COMPARE_RE = new RegExp(COMPARE);
/** 이 말이 있으면 「견주는」을 개를 기르는 사람으로 봄 */
const DOG_RE = /강아지|반려견|애견|목줄|배변/;

/** 따옴표로 묶인 이름(작품 제목 따위) */
const QUOTED = /‘[^‘’\n]*’|“[^“”\n]*”|"[^"\n]*"|「[^「」\n]*」|『[^『』\n]*』|《[^《》\n]*》|〈[^〈〉\n]*〉|(?<![A-Za-z0-9가-힣])'[^'\n]*'/g;

/** 규칙이 일부러 그 말을 따옴표로 보여 주는 글(지시문 한 줄, 걸린 이유, 근거). 검사에서 뺌. 나쁜 예(BANNED_EXAMPLE)는 잡혀야 하므로 넣지 않음 */
const OWN_TEXT = [BANNED_NOTE, BANNED_REASON, BANNED_BASIS];

/**
 * 쓰지 않는 말이 있는지. 산출물로 나가는 글을 보므로 따옴표 안(작품 이름, 학생 말을 옮긴 곳)도 봄.
 * 규칙이 일부러 보여 주는 글(OWN_TEXT)만 뺌. 따옴표 안을 빼고 보려면 skipQuoted
 */
export function hasBanned(text: string, opts: { skipQuoted?: boolean } = {}): boolean {
  const own = OWN_TEXT.reduce((x, t) => x.split(t).join(' '), text);
  const s = opts.skipQuoted ? own.replace(QUOTED, '') : own;
  return /까닭/.test(s) || COMPARE_RE.test(DOG_RE.test(s) ? s.replace(/견주는/g, '') : s);
}

/** 받침이 있는지(숫자와 영문은 읽는 소리로) */
function hasFinal(ch: string): boolean {
  if (/[가-힣]/.test(ch)) return (ch.charCodeAt(0) - 0xac00) % 28 > 0;
  return /[013678LMNRlmnr]/.test(ch);
}
/** 이름 뒤에 붙는 조사 */
export const eunNeun = (word: string): string => (hasFinal(word.trim().at(-1) ?? '') ? '은' : '는');
export const eulReul = (word: string): string => (hasFinal(word.trim().at(-1) ?? '') ? '을' : '를');

/** 「견주어 보다」의 「보다」. 「보고서」, 「보여 주다」, 「보완함」, 「본보기」는 아님 */
const LOOK = '보고(?![서하함한했])|보(?:니|며|면|았|기|아|는|던|지|게|도록|려|자(?!료))|봄(?![철날꽃])|본(?![보문론인래부격교성질])|볼(?![륨펜])|봤|봐|봅';
const FORMS: [RegExp, string][] = [
  [new RegExp(`견(?:주어|줘)\\s*(?=${LOOK})`), '비교해'],
  [/견(?:주어|줘)지/, '비교되'], [/견(?:주어|줘)진/, '비교된'], [/견(?:주어|줘)짐/, '비교됨'], [/견(?:주어|줘)졌/, '비교됐'],
  // 「비교하여 가며」는 어색하므로 뒤에 도움말이 오면 줄임
  [/견(?:주어|줘)(?=[도야서]|\s+(?:가[며면]|놓|두|둠|내|냄|낸|냈|주|줌|준|줬))/, '비교해'],
  [/견(?:주었|줬)/, '비교했'],
  [/견(?:주어|줘)/, '비교하여'],
  [/견줌/, '비교함'], [/견준/, '비교한'], [/견줄/, '비교할'], [/견줍/, '비교합'], [/견주/, '비교하'],
];
/** 「~에 견주어」가 아니라 때나 자리를 말하는 「~에」 */
const NOT_PARTNER = /(?:뒤|후|전|때|중|끝|날|시간|다음|처음|마지막|나중|동안|사이|번|한눈|기존|가운데|안|밖|표|그래프)$/;
const PARTICLE: Record<string, string> = { 은: '는', 이: '가', 을: '를', 과: '와' };

function swap(s: string): string {
  const dog = DOG_RE.test(s);
  return s
    .replace(/까닭이(?=었)/g, '이유이').replace(/이유이었/g, '이유였')
    .replace(/까닭으로/g, '이유로').replace(/까닭이(?=라|란|나(?![가-힣]))/g, '이유')
    .replace(/까닭(은|이|을|과)(?=는?(?![가-힣]))/g, (_, p: string) => `이유${PARTICLE[p]}`)
    .replace(/까닭/g, '이유')
    .replace(new RegExp(`(?:([^\\s]+)에(?:게|다가?)?(\\s+))?(${COMPARE})(지|진|짐|졌)?(\\s*(?:${LOOK}))?`, 'g'), (all: string, noun: string | undefined, gap: string | undefined, _w, _t, _l, at: number, whole: string) => {
      const from = all.search(COMPARE_RE);
      if (dog && all.startsWith('견주는', from)) return all;
      // 뒤에 오는 말까지 보고 꼴을 정함
      const rest = whole.slice(at + from);
      const f = FORMS.find(([re]) => rest.search(re) === 0)!;
      const word = all.slice(from).replace(f[0], f[1]);
      const fixed = rest.replace(f[0], f[1]);
      const tail = fixed.slice(0, fixed.length - (rest.length - (all.length - from)));
      const head = all.slice(0, from);
      const last = noun?.replace(/[^가-힣A-Za-z0-9]+$/, '').at(-1);
      return `${noun && last && !NOT_PARTNER.test(noun) ? `${noun}${hasFinal(last) ? '과' : '와'}${gap}` : head}${tail || word}`;
    });
}

/** 쓰지 않는 말을 부르지 않고 바로 바꿈(조사도 함께). 따옴표 안의 이름은 그대로. all이면 따옴표 안도 바꿈(말투 규칙처럼 낱말을 묶어 보인 글) */
export function plainWords(text: string, all = false): string {
  if (!/까닭|견[주줘줬줌준줄줍]/.test(text)) return text;
  if (all) return swap(text);
  const kept: string[] = [];
  // 묶인 이름을 자리표로 바꿔 두되, 뒤 조사를 고르도록 마지막 글자는 남겨 둠
  const masked = text.replace(QUOTED, (q) => {
    kept.push(q);
    return `\uE000${kept.length - 1}\uE001${q.replace(/[^가-힣A-Za-z0-9]+$/, '').at(-1) ?? ''}\uE002`;
  });
  return swap(masked).replace(/\uE000(\d+)\uE001[^\uE002]*\uE002/g, (_, i: string) => kept[Number(i)]!);
}
