// 답 문장에 적힌 메일 주소와 짧은 학번을 찾음. 네 자리 이상 학번은 다른 수와 겹칠 일이 드물어 maskNames가 바로 지움.

export interface Found {
  start: number;
  end: number;
  /** 뒤에 붙은 조사 */
  particle: string;
}

export interface FoundNumber extends Found {
  /** 명단의 학번과 같은 수(앞의 0은 뺌) */
  key: string;
  /** 바꿀 말. null이면 명단 이름과 같은 방법으로 바꿈 */
  keep: string | null;
  /** 사람을 가리키는 것이 분명함 */
  sure: boolean;
}

const LATIN = 'A-Za-z0-9\\uFF10-\\uFF19\\uFF21-\\uFF3A\\uFF41-\\uFF5A';
const KOREAN_HOST = '네이버|다음|한메일|지메일|구글|카카오|네이트';
const DOT = '(?:[.．]|닷|점)';
/** 앞에 적은 「메일 주소는」까지 함께 바꿔 「메일 메일 주소」가 되지 않게 함 */
const MAIL_LABEL = '(?:(?:이?메일|e-?mail)(?:\\s*주소)?[은는이]?\\s*:?\\s*)?';
const MAILS = [
  // minsu@naver.com, 민수@naver.com, minsu@네이버
  `${MAIL_LABEL}[${LATIN}가-힣._%+-]+[@＠](?:[${LATIN}]*[A-Za-z\\uFF21-\\uFF3A\\uFF41-\\uFF5A][${LATIN}-]*|${KOREAN_HOST})(?:${DOT}[${LATIN}-]+|닷컴|닷넷)*`,
  // minsu @ naver.com, minsu 골뱅이 네이버 닷컴, minsu(at)naver.com
  `${MAIL_LABEL}[${LATIN}._%+-]+\\s*(?:[@＠]|골뱅이|\\(at\\)|\\[at\\])\\s*(?:[${LATIN}-]+(?:\\s?${DOT}\\s?[${LATIN}-]+)+|(?:${KOREAN_HOST})(?:\\s*(?:닷컴|닷넷|${DOT}\\s?[${LATIN}]+))?)`,
];

export function findMails(text: string, chain: string): Found[] {
  return MAILS.flatMap((re) =>
    [...text.matchAll(new RegExp(`${re}(?:(?<particle>${chain})(?![가-힣]))?`, 'gi'))].map((m) => ({ start: m.index, end: m.index + m[0].length, particle: m.groups?.particle ?? '' })),
  );
}

/** 수 뒤에 바로 붙거나 「번」 뒤에 붙는 조사 */
const PARTICLE = '에게서|한테서|에게는|한테는|에게도|한테도|에게|한테|이랑|랑|하고|이가|이|가|은|는|과|와|을|를|의|께|네|도|만|처럼|보다';
const TO_PERSON = /^(?:에게|한테|이랑|랑)/;
const PERSON = '친구|학생(?!회)|짝꿍|짝';
/** 띄어 쓴 단위. 붙여 쓴 단위(「3개」 「12월」)는 조사가 아닌 한글이 바로 오므로 따로 적지 않음 */
const UNIT = '년|월|시간|분|초|주|개|명|회|차례|쪽|장|권|등|점|반|학년|학기|교시|층|호|대|세트|바퀴|가지|킬로|미터|센티|퍼센트|원|인|팀|모둠|단원|조|줄|칸|판|병|잔|마리|문제|곡|편|곳|군데|단계';
const NOT_PERSON_NO = /^\s?번(?:째|\s*(?:문제|문항|이상|이하|정도|넘|연속))/;
const JOINED = '[.:/~∼〜+×=%-]';

const plain = (no: string): string => no.replace(/^0+(?=\d)/, '');
/** 네 자리보다 짧은 학번이면 앞의 0을 뺀 수, 아니면 null */
export const shortNo = (no: string | undefined): string | null => (/^\d{1,3}$/.test(no?.trim() ?? '') ? plain(no!.trim()) : null);

/** 명단의 짧은 학번과 같은 수. 날짜·횟수처럼 단위가 붙은 수는 뺌 */
export function findShortNumbers(text: string, numbers: ReadonlySet<string>, names: readonly string[]): FoundNumber[] {
  if (!numbers.size) return [];
  const out: FoundNumber[] = [];
  // 「12, 15번」처럼 이어 적은 수는 뒤의 말을 함께 가짐
  for (const g of text.matchAll(/\d+(?:\s*[,·]\s*\d+)*/g)) {
    const parts = [...g[0].matchAll(/\d+/g)];
    if (!parts.some((p) => numbers.has(plain(p[0])))) continue;
    // 3,000
    if (/^\d{1,3}(?:,\d{3})+$/.test(g[0]) && !parts.every((p) => numbers.has(plain(p[0])))) continue;
    const before = text.slice(0, g.index);
    const after = text.slice(g.index + g[0].length);
    for (const p of parts) {
      const key = plain(p[0]);
      if (!numbers.has(key)) continue;
      const start = g.index + p.index;
      const last = p === parts.at(-1);
      const long = p[0].length >= 3;
      const hit = (tail: string, more: Partial<FoundNumber> = {}): void => {
        out.push({ key, start, end: start + p[0].length + (last ? tail.length : 0), particle: '', keep: null, sure: false, ...more });
      };

      const person = new RegExp(`^\\s*번?\\s*(${PERSON})`).exec(after);
      if (person) {
        hit(person[0], { keep: last ? person[1]! : null, sure: long });
        continue;
      }
      // 「갈유빈(12번)」
      const open = /\s*\(\s*$/.exec(before);
      const close = new RegExp(`^\\s*번?\\s*\\)(?:(${PARTICLE})(?![가-힣]))?`).exec(after);
      if (open && close && parts.length === 1 && names.some((n) => before.slice(0, open.index).endsWith(n))) {
        out.push({ key, start: open.index, end: start + p[0].length + close[0].length, particle: close[1] ?? '', keep: '', sure: true });
        continue;
      }
      if (NOT_PERSON_NO.test(after)) continue;
      const numbered = new RegExp(`^\\s?번(${PARTICLE})?(?![가-힣])`).exec(after);
      if (numbered) {
        const particle = last ? (numbered[1] ?? '') : '';
        hit(numbered[0], { particle, sure: long && TO_PERSON.test(numbered[1] ?? '') });
        continue;
      }

      // 여기부터는 「번」이 없는 수
      if (new RegExp(`[A-Za-z]$|\\d\\s*(?:${JOINED}|대)\\s*$`).test(before) || new RegExp(`^\\s*${JOINED}\\s*\\d|^\\s*(?:%|℃|[A-Za-z])`).test(after)) continue;
      if (/월\s*$/.test(before) || new RegExp(`^\\s+(?:${UNIT})`).test(after)) continue;
      // 줄 앞에 매긴 차례 「1. 」 「2) 」
      if (!long && /^[.)]\s*\S/.test(after) && (/(?:^|[\n.?!]\s*)\(?$/.test(before) || new RegExp(`(?<!\\d)${Number(key) - 1}[.)]\\s*\\S`).test(before))) continue;
      // 「코로나19」 「수학1」
      if (!long && /[가-힣]$/.test(before) && !/(?:친구|학생|짝)$/.test(before) && !names.some((n) => before.endsWith(n))) continue;
      const bare = new RegExp(`^(${PARTICLE})?(?![가-힣])`).exec(after);
      // 「36도」 「5만」
      if (!bare || (!long && /^[도만]$/.test(bare[1] ?? ''))) continue;
      hit(bare[0], { particle: last ? (bare[1] ?? '') : '', sure: long && TO_PERSON.test(bare[1] ?? '') });
    }
  }
  return out;
}
