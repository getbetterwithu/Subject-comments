import type { Draft } from '../rules/draft';
import { flat } from '../rules/text';
import type { Finding } from '../rules/types';

// 학생 답의 감정·생각·바람·깨달음을 그대로 옮긴 말을 찾음. 종합의견은 교사가 본 모습으로 써야 함.
// 「무서워하는 모습」 「속상해하는 친구」처럼 「-어하다」 꼴은 밖에서 본 말이므로 걸리지 않음.

type Kind = 'felt' | 'thought' | 'tried';

/** 학생이 느낀 것 */
const FELT = new RegExp(
  [
    '(?<!목소리[가도]\\s?|손[이도]\\s?)떨(?:렸|려(?!\\s?하)|림|리(?!는\\s*(?:모습|기색|목소리)))',
    '(?:무서|두려|부끄러|아쉬|자랑스러|부담스러|고마)(?:웠|워(?!\\s?하)|움을?(?=[\\s,.])|운(?=\\s*(?:마음|기분|생각)))',
    '(?:어려|즐거|괴로|외로|지루|쑥스러)(?:웠|워(?:서|도)(?![가-힣]))',
    '(?:힘들|재미있|재밌|싫|귀찮)(?:었|어서|어도|었음)',
    '좋았|좋아서',
    '(?:긴장|당황|답답|불안|속상|미안|궁금|창피|초조|실망|만족|행복|뿌듯|억울|우울|섭섭|서운)(?:했|하였|해서|해도|함(?=[\\s,.]|$))',
    '(?:긴장|걱정)(?:됐|되었|돼|됨|이\\s*(?:됐|되었))',
    '기뻤|기뻐서|놀랐|신났|설렜|설레었|슬펐',
    '자신(?:이|감이)?\\s*없(?:었|어|음)',
    '들렸|들림(?=[\\s,.]|$)',
    '(?:기분|마음)이\\s*(?:들|좋|편)',
  ].join('|'),
);
/** 「~하려고」 뒤에 오면 해 보려 한 일이 되는 말. 「했다·함·해 봄·해 봤어요·노력함·애씀」을 한 묶음으로 보고 THOUGHT와 TRIED가 같이 씀 */
const TRIED_TAIL = '(?:했|함|하였|해\\s?(?:봄|봤|보았|보려|보기도)|시도|노력|애썼|애씀|애쓰|힘\\s?(?:썼|씀|쓰))';
/** 학생의 생각, 의도, 바람, 깨달음, 자기 말 */
const THOUGHT = new RegExp(
  [
    '느(?:꼈|낌(?=[\\s,.]|$)|껴)|깨달|알게\\s*(?:됨|되|된|됐)',
    '생각(?:함|했|하였|이\\s*(?:들|났)|됨|되었)|[다라]고\\s*(?:생각|여기|여겨|믿|보고(?=\\s))',
    '(?:다는|라는|[은는])\\s생각(?:에|으로)(?=[\\s,])|고픈',
    '마음\\s?먹|결심|다짐',
    '고\\s?싶|(?:기를|길)\\s*(?:바라|바람)|희망(?:함|해서|하여)',
    // 목적으로 쓴 「~하려고」(「줄이려고 알람을 맞춤」)는 빼고 한 행동만 씀. 「~하려고 했다·해 봄·노력했다」는 아래 TRIED
    `[가-힣]려고(?=[\\s,])(?!\\s*${TRIED_TAIL})`,
    '(?<![가-힣])(?:나는|내가|나를|저는|제가|저를)(?=\\s)',
    '[은는한른]\\s편(?=이|임|\\.|\\s*$)',
  ].join('|'),
);
/** 해 보려 한 일(「말하려고 했다」 「말하려고 해 봄」 「줄이려고 노력함」). 해낸 일로 단정하지 않고 「~하려 함」 「~하고자 함」처럼 시도로 씀(작업군49: 근거 심사와 같은 기준) */
const TRIED = new RegExp(`[가-힣]려고(?=\\s*${TRIED_TAIL})`);
/** 「처음에는」 뒤에 달라진 행동이 이어지지 않음 */
const AT_FIRST = /처음에는(?![^.]*(?:으나|지만|다가|는데|더니|었음에도))/;

/** 교사가 본 모습으로 쓴 감정과, 그 감정이 근거에 있는지 볼 말 */
const SEEN: [RegExp, RegExp][] = [
  [/(?:무서워|두려워)[가-힣]*/, /무서|무섭|두려|두렵|겁/],
  [/(?:긴장|떨리)[가-힣]*/, /긴장|떨|초조/],
  [/(?:어려워|힘들어|힘겨워)[가-힣]*/, /어려|어렵|힘들|힘든|버거|안\s?[되됐돼됨]|못|않|서툴|서툰|느[리려]/],
  [/(?:속상해|실망|아쉬워|당황|부끄러워|쑥스러워|걱정|답답해|불안해|망설이)[가-힣]*/, /속상|실망|아쉬|아쉽|당황|부끄|쑥스|창피|걱정|답답|불안|망설/],
];
const SHOWN = /\s(?:모습|기색|태도)[을를]?\s*보/;
/** 뜻이 같은 꾸밈말이 겹침. 「살펴 돕는 배려하는 모습」 */
const STACKED = /[가-힣]+는\s(?:배려|성찰|협업|협력|봉사|참여|경청|도전|공감|소통)하는\s(?:모습|태도|마음)/;

/** 찾은 말과 종류. 말은 그 어절 전체 */
export function studentVoice(text: string): { word: string; kind: Kind }[] {
  const t = flat(text);
  return ([['felt', FELT], ['thought', THOUGHT], ['tried', TRIED]] as const).flatMap(([kind, re]) =>
    [...t.matchAll(new RegExp(re.source, 'g'))].map((m) => {
      const start = t.lastIndexOf(' ', m.index) + 1;
      const end = t.indexOf(' ', m.index + m[0].length);
      return { word: t.slice(start, end < 0 ? undefined : end).replace(/[.,]+$/, ''), kind };
    }),
  );
}

const HOW: Record<Kind, string> = {
  felt: '학생이 느낀 것입니다. 「~하는 모습을 보였으나」처럼 교사가 본 모습으로 바꾸거나 뺍니다.',
  thought: '학생의 생각이나 바람입니다. 빼고 한 행동만 씁니다.',
  tried: '학생이 해 보려 한 일입니다. 「~하려 함」, 「~하고자 함」처럼 해 보려 한 일로 쓰고, 해냈다고 단정하지 않습니다.',
};

/** 뼈대에 붙이는 말. 근거에 학생 입장의 말이 있으면 첫 쓰기부터 바꾸게 함 */
export function voiceHint(quotes: string): string {
  const xs = studentVoice(quotes).map((x) => `「${x.word}」은(는) ${HOW[x.kind]}`);
  return xs.length ? `\n   말투: ${[...new Set(xs)].join(' ')} 뒤에 달라진 행동이 있으면 앞에 「처음에는」을 둠. 적히지 않은 감정은 더하지 않음` : '';
}

export function checkVoice(draft: Draft): Finding[] {
  return draft.sentences.flatMap((s, sentence) => {
    const put = (reason: string, text: string): Finding => ({ rule: 'L06', level: 'block', reason, basis: '운영 규칙(교사가 본 모습)', text, start: 0, end: text.length, sentence });
    const at = AT_FIRST.exec(flat(s.text));
    return [
      ...studentVoice(s.text).map((x) => put(HOW[x.kind], x.word)),
      ...SEEN.flatMap(([word, inQuote]) => {
        const m = new RegExp(word.source + SHOWN.source).exec(flat(s.text));
        return m && !s.evidence.some((e) => inQuote.test(e.quote)) ? [{ ...put('근거에 없는 감정입니다. 지웁니다.', m[0]), rule: 'L07' }] : [];
      }),
      ...[STACKED.exec(flat(s.text))].flatMap((m) => (m ? [{ ...put('꾸밈말이 겹칩니다. 둘 가운데 하나만 씁니다.', m[0]), rule: 'L08' }] : [])),
      ...(at ? [put('「처음에는」은 뒤에 달라진 행동이 이어질 때만 씁니다.', at[0])] : []),
    ];
  });
}
