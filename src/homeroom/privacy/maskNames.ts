import { findMails, findShortNumbers, shortNo, type FoundNumber } from './identifiers';
import { CHAIN, findFullNames, findNameLike, isModifier } from './nameLike';

// AI에 보내기 전에 이 컴퓨터 안에서 이름을 지움. 기본은 반 명단 대조.
// N01: 명단에 있는 이름(성+이름, 이름만, 조사 붙은 꼴)과 학번, 전화번호, 메일 주소는 자동으로 바꿈.
// N02: 명단에 없는데 성+이름 꼴이 뚜렷한 말, 흔한 낱말과 같은 명단 이름은 참고로만 보여 주고 담임이 고르면 가림. 다음 단계를 막지 않음.
// guess를 켜면 평범한 낱말까지 이름으로 의심하는 짐작을 더함. AI가 쓴 초안에 이름이 새는지 볼 때만 씀.

export interface Student {
  /** 프로그램 안에서만 쓰는 번호 */
  id: string;
  /** 성과 이름 */
  name: string;
  /** 학번. 네 자리 미만은 사람을 가리키는 것이 분명할 때만 지우고, 단위가 붙지 않은 같은 수는 담임에게 물음 */
  studentNo?: string;
}

/** 이름 의심에 대한 담임의 결정. text는 NameSuspect.text와 글자까지 같아야 함 */
export interface NameDecision {
  text: string;
  action: 'mask' | 'not-name';
}

export interface NameMask {
  rule: 'N01' | 'N02';
  /** 처음 글에서의 위치 */
  start: number;
  end: number;
  replacement: string;
  /** 성 없이 이름만 맞은 낱말 꼴(「노을 사진」). 기본은 가리되 담임이 「그대로 두기」로 되돌릴 수 있음 */
  held?: true;
}

export interface NameSuspect {
  rule: 'N02';
  /** 처음 글에서의 위치와 말 */
  start: number;
  end: number;
  text: string;
  /** 「이름 지우기」를 고르면 바뀔 말 */
  replacement: string;
}

export interface MaskResult {
  text: string;
  masks: NameMask[];
  /** 참고로 보여 줄 이름 후보. 담임이 정하기 전에는 그대로 나감(기본). guess를 켜면 짐작한 것까지 들어감 */
  suspects: NameSuspect[];
  /** 담임이 「이름 아님」을 골라 그대로 나가는 말. 보내기 전 화면에 다시 보여 줄 것 */
  kept: NameSuspect[];
}

export interface MaskOptions {
  roster: readonly Student[];
  /** 이 글의 주인. 본인 이름은 「친구」로 바꾸지 않음 */
  selfId: string;
  decisions?: readonly NameDecision[];
  /** 명단 밖 이름을 짐작으로도 찾음. 평범한 낱말도 걸리므로 초안 검사에만 씀 */
  guess?: boolean;
}

const TWO_SYLLABLE_SURNAMES = ['남궁', '황보', '제갈', '선우', '독고', '사공', '서문'];

/** 흔한 낱말과 같은 이름. 자동으로 바꾸면 글이 망가질 수 있어 담임에게 물음 */
const COMMON_WORD_NAMES = new Set([
  '가람', '가온', '가을', '겨울', '고은', '구슬', '기대', '나라', '나래', '누리', '다운', '다정', '도움', '마루', '미리', '미소', '바다', '바른',
  '보람', '보배', '사랑', '새벽', '소리', '소망', '소원', '수지', '슬기', '시원', '아름', '여름', '여유', '영재', '우리', '우주', '유리', '유지',
  '은하', '은혜', '이슬', '자유', '재미', '정성', '정의', '주연', '지도', '지우', '지원', '지혜', '진리', '진실', '진주', '차분', '하나', '하늘',
  '하루', '한결', '한별', '해결', '행복', '화해', '희망',
]);

const TITLES = '선배|후배|형|누나|언니|오빠|쌤|선생님';
const START = '(?<![가-힣])';
const END = '(?![가-힣])';
/** 숫자 앞의 「학번」「학번은」「학번:」 */
const STUDENT_NO = '(?:학번(?:은|이)?\\s*:?\\s*)';
const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 조사 묶음을 받침 없는 말(「친구」) 뒤의 꼴로 바꿈. 「이가」 「이네」의 「이」는 이름에 붙은 말이라 뺌 */
function openChain(chain: string): string {
  if (chain === '이') return '가';
  if (chain.startsWith('이었')) return `였${chain.slice(2)}`;
  if (chain.startsWith('이')) return chain.slice(1);
  if (chain.startsWith('으로')) return chain.slice(1);
  const swap: Record<string, string> = { 은: '는', 을: '를', 과: '와', 아: '야' };
  return (swap[chain[0]!] ?? chain[0] ?? '') + chain.slice(1);
}

function withParticle(noun: string, chain: string): string {
  const open = openChain(chain);
  const code = noun.charCodeAt(noun.length - 1) - 0xac00;
  if (!(code >= 0 && code <= 11171 && code % 28 !== 0)) return noun + open;
  // 받침으로 끝난 말(「본인」 「선생님」)
  const swap: Record<string, string> = { 는: '은', 가: '이', 를: '을', 와: '과', 야: '아' };
  if (/^(?:랑|네|나|든|라|란|며|고|로(?!$))/.test(open)) return `${noun}${open.startsWith('로') ? '으' : '이'}${open}`;
  return noun + (swap[open[0]!] ?? open[0] ?? '') + open.slice(1);
}

function titleNoun(title: string | undefined): string {
  if (!title) return '친구';
  if (title === '후배') return '후배';
  if (title === '쌤' || title === '선생님') return '선생님';
  return '선배'; // 선배, 형, 누나, 언니, 오빠
}

/** 이름 뒤에 오는 말: (이)(호칭)(님)(조사 묶음). 「민준이가」 「지훈이 형은」 「예린이랑은」 */
const TAIL = `(?:이?\\s*(?<title>${TITLES})님?)?(?<particle>${CHAIN})?${END}`;

function splitName(raw: string): { full: string; given: string; surname: string } {
  const full = raw.replace(/\s+/g, '');
  const surname = TWO_SYLLABLE_SURNAMES.find((s) => full.startsWith(s) && full.length > s.length) ?? full.slice(0, 1);
  return { full, surname, given: full.slice(surname.length) };
}

/**
 * held: 성 없이 이름만 맞았고 사람을 부르는 꼴(「~이가」「~아」「~에게」, 호칭)이 아닌 것(「노을 사진」 「노을을」).
 *   보통 낱말일 수 있어 기본은 가리되, 담임이 그 글자 그대로 「그대로 두기」(not-name)를 고르면 그대로 둠. 짐작 모드에서도 가림.
 * heldCommon: held 가운데 흔한 낱말과 같은 이름(「지우는」). 짐작 모드에서는 물음(예전 auto와 같음).
 * sure: 언제나 자동으로 바꿈.
 * auto: 명단 이름이나 식별 번호인데 경계가 흐린 것. 기본은 자동으로 바꾸고, 짐작 모드에서는 물음.
 * ask: 참고로 보여 줌. 담임이 「가리기」를 골라야 바꿈.
 */
type Kind = 'sure' | 'auto' | 'ask' | 'held' | 'heldCommon';

interface Hit {
  start: number;
  end: number;
  replacement: string;
  kind: Kind;
}

/** 사람을 부르는 꼴: 호칭, 「~이가」「~이」처럼 이름에 붙는 「이」, 부르는 「아·야」, 사람에게 붙는 「에게·한테·더러·께·랑·님·네」 */
const CALLING_PARTICLE = /^(?:이|아|야|에게|한테|더러|께|랑|님|네)/;
const CALLING_TITLE = new RegExp(`(?:이?\\s*(?:${TITLES})|님)(?:${CHAIN})?${END}|\\s+씨(?:${CHAIN})?${END}`);
const calledForm = (title: string | undefined, particle: string): boolean => !!title || CALLING_PARTICLE.test(particle);

/** 본인: 「가나다는 청소를 함」은 이름과 조사를 함께 빼고, 빼면 뜻이 바뀌는 자리(에게·과 …)는 「본인」으로 둠 */
function selfReplacement(particle: string): string {
  return /^(?:|는|가|의)$/.test(openChain(particle)) ? '' : withParticle('본인', particle);
}

function numberReplacement(x: FoundNumber, self: boolean): string {
  if (x.keep) return x.keep;
  // 괄호 앞의 이름이 「친구」로 바뀌므로 조사만 맞춤
  if (x.keep === '') return self && !selfReplacement(x.particle) ? '' : openChain(x.particle);
  return self ? selfReplacement(x.particle) : withParticle('친구', x.particle);
}

function rosterHits(text: string, opts: MaskOptions): Hit[] {
  const names = opts.roster.filter((s) => s.name.trim()).map((s) => ({ ...splitName(s.name), self: s.id === opts.selfId }));
  const selfGiven = new Set(names.filter((n) => n.self).map((n) => n.given));
  const otherGiven = new Set(names.filter((n) => !n.self).map((n) => n.given));
  const out: Hit[] = [];

  const add = (source: string, self: boolean, kind: Kind | ((title: string | undefined, particle: string) => Kind)): void => {
    for (const m of text.matchAll(new RegExp(START + source + TAIL, 'g'))) {
      const title = m.groups?.title;
      const particle = m.groups?.particle ?? '';
      out.push({
        start: m.index,
        end: m.index + m[0].length,
        replacement: self && !title ? selfReplacement(particle) : withParticle(titleNoun(title), particle),
        kind: typeof kind === 'function' ? kind(title, particle) : kind,
      });
    }
  };

  for (const n of names) {
    if (!n.given) continue;
    add(`${esc(n.surname)}\\s?${esc(n.given)}`, n.self, 'sure');
    // 다른 글자와 붙어 있어 경계가 흐린 성+이름. 성까지 같으면 이름이 거의 분명함
    if (n.full.length >= 3) {
      for (const m of text.matchAll(new RegExp(esc(n.full), 'g'))) {
        out.push({ start: m.index, end: m.index + m[0].length, replacement: n.self ? '본인' : '친구', kind: 'auto' });
      }
    }
    if (n.given.length >= 2) {
      // 본인과 이름이 같은 친구가 있으면 누구인지 알 수 없어 「친구」로 가림.
      // 흔한 낱말과 같은 이름(「가온의」 「지우는」)도 명단 이름이므로 가림. 낱말이 함께 가려질 수 있음
      const shared = selfGiven.has(n.given) && otherGiven.has(n.given);
      // 사람을 부르는 꼴이 아니면(「노을 사진」 「노을을」) 낱말일 수 있어 담임이 되돌릴 수 있게 둠(held)
      add(esc(n.given), n.self, (title, particle) =>
        shared ? 'auto' : !calledForm(title, particle) ? (COMMON_WORD_NAMES.has(n.given) ? 'heldCommon' : 'held') : COMMON_WORD_NAMES.has(n.given) ? 'auto' : 'sure');
      // 아는 조사가 아닌 말이 붙은 꼴(「서연표」 「현수막」)은 낱말일 수 있어 참고로만 보임
      if (!COMMON_WORD_NAMES.has(n.given)) {
        for (const m of text.matchAll(new RegExp(`${START}${esc(n.given)}[가-힣]+`, 'g'))) {
          out.push({ start: m.index, end: m.index + n.given.length, replacement: n.self ? '본인' : '친구', kind: 'ask' });
        }
      }
    } else {
      // 한 글자 이름은 조사나 호칭이 붙은 꼴(「준이가」「준과」「준 선배」)만 가림
      add(`${esc(n.given)}(?=${CHAIN}${END}|이?\\s*(?:${TITLES}))`, n.self, 'auto');
    }
  }

  for (const s of opts.roster) {
    const no = s.studentNo?.trim();
    if (!no) continue;
    const label = `${STUDENT_NO}${no.length < 4 ? '' : '?'}`;
    for (const m of text.matchAll(new RegExp(`${label}(?<!\\d)${esc(no)}(?!\\d)번?`, 'g'))) {
      out.push({ start: m.index, end: m.index + m[0].length, replacement: '', kind: 'sure' });
    }
  }
  const short = new Map(opts.roster.flatMap((s) => (shortNo(s.studentNo) ? [[shortNo(s.studentNo)!, s.id === opts.selfId] as const] : [])));
  for (const x of findShortNumbers(text, new Set(short.keys()), names.flatMap((n) => [n.full, n.given]).filter((n) => n.length >= 2))) {
    out.push({ start: x.start, end: x.end, replacement: numberReplacement(x, short.get(x.key) === true), kind: x.sure ? 'sure' : 'auto' });
  }
  // 메일 주소와 전화번호는 담임이 정할 것 없이 언제나 지움
  for (const x of findMails(text, CHAIN)) out.push({ start: x.start, end: x.end, replacement: withParticle('메일 주소', x.particle), kind: 'sure' });
  for (const m of text.matchAll(PHONE)) {
    out.push({ start: m.index, end: m.index + m[0].length, replacement: withParticle('전화번호', m.groups?.particle ?? ''), kind: 'sure' });
  }
  return out;
}

/** 휴대전화와 지역 번호 */
const PHONE = new RegExp(`(?<![\\d-])(?:01[016789]|0[2-6]\\d?)[-.\\s]?\\d{3,4}[-.\\s]?\\d{4}(?![\\d-])(?<particle>${CHAIN})?${END}`, 'g');

const NOT_NAME =
  '친구|동생|선생|후배|선배|모두|서로|아이|부모|어른|상대|다른|주변|학생|짝꿍|반장|모둠|팀원|조원|이웃|누구|본인|자신|우리|가족|할머|할아|아버|어머|엄마|아빠|담임|동아리|학교|같은|전학|옆자|여러|사람|급우|학우|반원|부원|교사|담당자|사회자|발표자|진행자|관객|손님|주민|감독|심판|회장|임원|팀장|대표';
/** 직책·역할 낱말은 뒤에 끝·들·맞는 조사만 붙을 때만 뺌(「조장우」「조장훈」「위원준」「부장혁」 같은 성+이름은 절대 빼지 않음) */
const CLOSED_ROLE = '부반장|부장|조장|당번|위원|구성원';
const OPEN_ROLE = '총무|참가자';
const CLOSED_ROLE_PARTICLE =
  '(?:에게서|한테서|에게|한테|더러|이랑|하고|처럼|보다|부터|까지|마저|조차|만큼|밖에|대로|마다|같이|같은|커녕|이라는|이라고|이라서|이라며|이라도|이란|이라|이나|이든|이며|이고|이지만|인데|인지|이었|께서|에서|으로|에|께|과)(?:은|는|도|만|부터|까지)?|(?:이|은|을|의|도|만|쯤|뿐)';
const OPEN_ROLE_PARTICLE =
  '(?:에게서|한테서|에게|한테|더러|랑|하고|처럼|보다|부터|까지|마저|조차|만큼|밖에|대로|마다|같이|같은|커녕|라는|라고|라서|라며|라도|란|라|나|든|며|고|지만|인데|인지|였|께서|에서|로|에|께|와)(?:은|는|도|만|부터|까지)?|(?:가|는|를|의|도|만|쯤|뿐)';
const ROLE_NOT_NAME =
  `(?:${CLOSED_ROLE})(?:님)?(?:들)?(?:${CLOSED_ROLE_PARTICLE})?(?![가-힣])|(?:${OPEN_ROLE})(?:님)?(?:들(?:${CLOSED_ROLE_PARTICLE})?|(?:${OPEN_ROLE_PARTICLE})?)(?![가-힣])`;
const NOT_NAME_GUARD = `${NOT_NAME}|${ROLE_NOT_NAME}`;
const SURNAMES = '김이박최정강조윤장임한오서신권황안송류홍전고문양손배백허유남심노하곽성차주우구';

/** 영문으로 쓰지만 이름이 아닌 말. 여기 없으면 물음 */
const ENGLISH_WORDS =
  'ai|chatgpt|gpt|gemini|claude|copilot|python|java|javascript|canva|excel|word|powerpoint|google|youtube|scratch|arduino|padlet|notion|zoom|entry|tinkercad|kahoot|quizlet|classroom|meet|docs|slides|sheets|instagram|naver|kakao|miricanvas|ppt|pptx|ucc|sns|pc|tv|cd|dvd|usb|qr|led|diy|mbti|ebs|fifa|nba|nie|stem|steam|dna|rna|co|ph|ufo|vr|ar|it|pd|cctv|pdf|hwp|url|app|web|html|css|id|ok|vs|km|cm|mm|ml|kg|mg|lp|pop|hip|hop|rap|art|book|day|best|the|and|of|to|in|is|are|you|we|my|speaking|reading|writing|listening|toeic|toefl|teps|hsk|jlpt|adhd|kaist|postech|unist|dgist|gist|mooc|kmooc|wee|we';

const SUSPECTS: readonly RegExp[] = [
  // 민준이에게, 서연한테만
  new RegExp(`${START}(?!${NOT_NAME_GUARD})[가-힣]{2,4}?(?<particle>(?:에게|한테|이랑)(?:${CHAIN})?)${END}`, 'g'),
  // 민준이가, 서연이네는 (창닦이·손잡이 같은 낱말은 뺌)
  new RegExp(`${START}(?!${NOT_NAME_GUARD}|사이|차이|높이|깊이|길이|종이|놀이|풀이|먹이|나이|창닦이|손잡이|길잡이|책꽂이|눈높이|물놀이|줄놀이|해돋이)[가-힣]{2}(?<particle>이(?:가|는|를|의|도|랑|와|네|에게|한테|만큼|보다|처럼)(?:${CHAIN})?)${END}`, 'g'),
  // 지훈 선배가
  new RegExp(`${START}(?!${NOT_NAME_GUARD}|졸업|학년|부서|대학)(?<before>[가-힣]{2,3})\\s*(?<title>선배|후배|형|누나|언니|오빠|쌤)님?(?<particle>${CHAIN})?${END}`, 'g'),
  // 성+이름 선생님
  new RegExp(`${START}(?!${NOT_NAME_GUARD})(?<before>[${SURNAMES}][가-힣]{2})\\s*(?<title>선생님)(?<particle>${CHAIN})?${END}`, 'g'),
  // Sophia 옆에서, James네, minsu한테, Emma Lee
  new RegExp(`(?<![A-Za-z0-9])(?!(?:${ENGLISH_WORDS})(?![A-Za-z]))[A-Za-z]{2,}(?:\\s[A-Z][a-z]+)*(?:(?<particle>${CHAIN})${END})?`, 'gi'),
  // K양, J군
  new RegExp(`(?<![A-Za-z0-9가-힣])[A-Z]\\s?(?:군|양|씨)(?<particle>${CHAIN})?${END}`, 'g'),
  // 한자나 일본 글자로 쓴 이름
  /[\u3040-\u30ff\u4e00-\u9fff]{2,}/g,
];

/** 별명. 지우면 별명만 빠짐 */
const NICKNAMES: readonly { re: RegExp; keep: string }[] = [
  { re: /\(\s*(?:별명|애칭|별칭|닉네임|일명)[은이]?\s*:?\s*[^()]{1,15}\)/g, keep: '' },
  { re: new RegExp(`(?<![가-힣])(?:별명|애칭|별칭|닉네임)\\s*[은이]\\s*['"‘“「]?[가-힣A-Za-z0-9]{1,8}?(?=['"’”」]?(?:이?었|였|임|인|이?라|이?고|이?며)(?![^\\s]{4}))`, 'g'), keep: '별명은 (지움)' },
  { re: new RegExp(`(?<![가-힣])(?:별명|애칭|별칭|닉네임|일명)\\s*:?\\s*['"‘“「]?(?!(?:때문|짓|부르|불|하나|대신|없|있|많|생|덕분|이야기|놀이))[가-힣A-Za-z0-9]{2,8}['"’”」]?`, 'g'), keep: '친구' },
];

const NOT_NAME_WORD = new RegExp(`^(?:${NOT_NAME_GUARD})`);
/** SUSPECTS 가운데 성+이름 꼴이 뚜렷한 것: 「박도윤 선생님께」 */
const FULL_TEACHER = SUSPECTS[3]!;

const patternHit = (m: RegExpMatchArray & { index: number }, kind: Kind): Hit => ({
  start: m.index,
  end: m.index + m[0].length,
  replacement: withParticle(titleNoun(m.groups?.title), m.groups?.particle ?? ''),
  kind,
});
const notModifier = (m: RegExpMatchArray): boolean => !m.groups?.before || !isModifier(m.groups.before);

function patternHits(text: string, guess: boolean): Hit[] {
  const hits: Hit[] = [];
  if (guess) {
    for (const re of SUSPECTS) for (const m of text.matchAll(re)) if (notModifier(m)) hits.push(patternHit(m, 'ask'));
    for (const n of findNameLike(text, NOT_NAME_WORD)) {
      hits.push({ start: n.start, end: n.end, replacement: withParticle('친구', n.chain), kind: 'ask' });
    }
  } else {
    for (const m of text.matchAll(FULL_TEACHER)) if (notModifier(m)) hits.push(patternHit(m, 'ask'));
    for (const n of findFullNames(text, NOT_NAME_WORD)) {
      hits.push({ start: n.start, end: n.end, replacement: withParticle('친구', n.chain), kind: 'ask' });
    }
  }
  // 별명과 명단에 없는 학번은 사람을 가리키는 것이 분명하므로 기본으로 가림
  for (const { re, keep } of NICKNAMES) {
    for (const m of text.matchAll(re)) hits.push({ start: m.index, end: m.index + m[0].length, replacement: keep, kind: 'auto' });
  }
  for (const m of text.matchAll(new RegExp(`${STUDENT_NO}\\d+번?`, 'g'))) {
    hits.push({ start: m.index, end: m.index + m[0].length, replacement: '', kind: 'auto' });
  }
  return hits;
}

/** 바꾼 뒤 「친구 친구가」처럼 겹친 말과 남은 공백을 정리 */
function tidy(text: string): string {
  return text
    .replace(/(?<![가-힣])(친구|선배|후배|선생님)(?:인)?\s+(?=\1)/g, '')
    .replace(/(?<![가-힣])친구\s+(?:걔|얘|쟤|그\s?애)(?=[가는를네도랑와의]|\s|$)/g, '친구')
    .replace(/(?<![가-힣])친구\s+[군양](?=(?:이|은|의|과|에게|한테)(?![가-힣]))(이|은|과)?/g, (_m, p?: string) => `친구${p ? { 이: '가', 은: '는', 과: '와' }[p] : ''}`)
    .replace(/(?<![가-힣])친구\s+(?=[와는가를의](?![가-힣]))/g, '친구')
    .replace(/(?<![가-힣])친구라는\s+(?=친구)/g, '')
    .replace(/(?<![가-힣])친구\s+씨(?=(?:가|는|를|의|도|와|랑|네|에게|한테|라고|라는)|\s|$)/g, '친구')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([.,?!])/g, '$1')
    .trim();
}

/** 조사를 뗀 말. 「선율은」을 이름이 아니라고 정했으면 「선율을」도 이름이 아님 */
export const nameStem = (text: string): string => {
  const m = new RegExp(`^(..+?)${CHAIN}$`).exec(text);
  return m ? m[1]! : text;
};

/** 사람을 부르는 꼴인지(호칭·~이가·~아·~야·~에게·~한테·~랑·~이랑·~님·~쌤 등). 같은 뿌리말 묶음에서 반드시 뺌 */
export function isPersonCallingForm(text: string, stem?: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (CALLING_TITLE.test(trimmed)) return true;
  const base = stem ?? nameStem(trimmed);
  if (!base || !trimmed.startsWith(base)) return false;
  const tail = trimmed.slice(base.length).trim();
  return !!tail && CALLING_PARTICLE.test(tail);
}

/** 실제 명단의 성+이름(또는 성+이름에 조사가 붙은 꼴)에 해당하는지 */
export function isRosterFullName(text: string, roster: readonly Pick<Student, 'name'>[]): boolean {
  const compact = text.replace(/\s+/g, '');
  if (!compact) return false;
  const stem = nameStem(compact);
  return roster.some((s) => {
    const { full } = splitName(s.name);
    return full.length >= 2 && (compact === full || stem === full || compact.startsWith(full));
  });
}

export interface HeldNameItem {
  studentId: string;
  itemId: string;
  text: string;
  held?: boolean;
  decision?: '' | 'mask' | 'not-name';
}

/**
 * 같은 뿌리말을 공유하는 다른 held 낱말 목록을 찾음(자동으로 풀지 않고 담임 확인 목록으로만 씀).
 * 사람을 부르는 꼴(~이가·~아·~야·~에게·~한테·~랑·~이랑·~님·~쌤 등)과 실제 명단 성+이름 꼴은 반드시 제외함.
 */
export function findSameStemHeld<T extends HeldNameItem>(
  target: { text: string; studentId?: string; itemId?: string },
  candidates: readonly T[],
  roster: readonly Pick<Student, 'name'>[] = [],
): T[] {
  const raw = target.text.trim();
  if (!raw || isRosterFullName(raw, roster) || isPersonCallingForm(raw)) return [];
  const stem = nameStem(raw);
  if (stem.length < 2) return [];
  return candidates.filter((c) => {
    if (!c.held || !!c.decision) return false;
    if (target.studentId !== undefined && target.itemId !== undefined && c.studentId === target.studentId && c.itemId === target.itemId && c.text === target.text) return false;
    if (isRosterFullName(c.text, roster) || isPersonCallingForm(c.text, stem)) return false;
    return nameStem(c.text) === stem;
  });
}

export function maskNames(text: string, opts: MaskOptions): MaskResult {
  const decided = new Map((opts.decisions ?? []).map((d) => [d.text, d.action]));
  const guess = opts.guess === true;
  /** 짐작 모드에서는 경계가 흐린 명단 이름도 묻던 대로 물음 */
  const sure = (h: Hit): boolean => h.kind === 'sure' || (h.kind === 'auto' && !guess);
  // 확실한 것 먼저, 같으면 긴 것 먼저 골라 겹치지 않게 함
  const isHeld = (h: Hit): boolean => h.kind === 'held' || h.kind === 'heldCommon';
  const rank = (h: Hit): number => (h.kind === 'sure' ? 2 : sure(h) || (isHeld(h) && !(guess && h.kind === 'heldCommon')) ? 1 : 0);
  const hits = [...rosterHits(text, opts), ...patternHits(text, guess)].sort(
    (a, b) => rank(b) - rank(a) || b.end - b.start - (a.end - a.start) || a.start - b.start,
  );
  const picked: Hit[] = [];
  for (const h of hits) if (!picked.some((p) => h.start < p.end && p.start < h.end)) picked.push(h);
  picked.sort((a, b) => a.start - b.start);

  const masks: NameMask[] = [];
  const suspects: NameSuspect[] = [];
  const kept: NameSuspect[] = [];
  let out = '';
  let at = 0;
  for (const h of picked) {
    const raw = text.slice(h.start, h.end);
    // 되돌림은 담임이 본 그 글자 그대로에만 적용함. 「노을」을 되돌려도 「노을과」 「노을을」은 따로 정할 때까지 가림
    const reverted = isHeld(h) && decided.get(raw) === 'not-name';
    const action = isHeld(h) ? (reverted ? 'not-name' : guess && h.kind === 'heldCommon' ? decided.get(raw) : 'mask') : sure(h) ? 'mask' : decided.get(raw);
    if (action === 'mask') {
      out += text.slice(at, h.start) + h.replacement;
      at = h.end;
      masks.push({ rule: sure(h) || isHeld(h) ? 'N01' : 'N02', start: h.start, end: h.end, replacement: h.replacement, ...(isHeld(h) ? { held: true as const } : {}) });
    } else {
      (action ? kept : suspects).push({ rule: 'N02', start: h.start, end: h.end, text: raw, replacement: h.replacement });
    }
  }
  out += text.slice(at);
  return { text: masks.length ? tidy(out) : text, masks, suspects, kept };
}
