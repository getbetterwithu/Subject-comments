import type { DetectedSurvey } from './types';

export interface MaskOptions {
  /** 학번·이름을 「학생 A」로 바꿈(기본 켬) */
  identity?: boolean;
  /** 응답 본문 속 같은 반 학생 이름, 호칭+이름을 가림(기본 켬) */
  bodyNames?: boolean;
  /** 본문에서 더 가릴 이름(선생님이 따로 넣은 이름 등) */
  extraNames?: string[];
}

export type MaskKind = 'student' | 'studentId' | 'person';

/** 되돌림 표 한 줄: 가린 말 → 원래 말 */
export interface MaskEntry {
  masked: string;
  original: string;
  kind: MaskKind;
}

export interface MaskedStudent {
  /** AI에 보낼 이름표(「학생 A」, 스위치를 끄면 「10201 홍길동」) */
  label: string;
  /** detectSurvey 결과 students 위치 */
  index: number;
  /** 문항 번호 → 가린 답 */
  answers: Record<number, string>;
}

export interface MaskResult {
  students: MaskedStudent[];
  /** 긴 가린 말부터 정렬된 되돌림 표 */
  table: MaskEntry[];
}

/** 0 → A, 25 → Z, 26 → AA … */
export function letterCode(i: number): string {
  let n = i;
  let s = '';
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

export function studentLabel(i: number): string {
  return `학생 ${letterCode(i)}`;
}

function hasBatchim(syllable: string): boolean {
  const code = syllable.charCodeAt(0) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 !== 0;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 이름 앞에 붙어 호칭으로 쓰이지만 사람 이름이 아닌 말 */
const HONORIFIC_STOP = new Set(
  (
    '담임 부담임 과학 국어 수학 영어 체육 음악 미술 사회 역사 한국사 기술 가정 기가 정보 물리 화학 생명 생물 지구 지학 ' +
    '통과 통사 통합 교장 교감 부장 담당 보건 상담 사서 영양 진로 원어민 우리 저희 모든 다른 여러 동아리 방송반 방송부 ' +
    '지도 학년 전공 교과 과목 우리반 옆반 친한 좋은 멋진 무서운 착한 친절한 동기 친구 학교 학원 과외 멘토 윤리 경제 ' +
    '지리 정치 독서 문학 작문 화법 확통 미적 기하 일본어 중국어 독일어 한문 작년 올해 예전 개인 반장 부반장 그 ' +
    '이 저 각 두 세 여자 남자 우리학교 실험 탐구 인문 자연 국사 세계사 동아시아 체험 보조 교생 실습 강사 기간제 ' +
    '대학 고등 중학 초등 선배 후배 형 언니 오빠 누나 쌤 선생님 교과서 많은 어떤 어느 새로운 그런 이런 저런 어린 나이든 젊은 같은 반 친구들 학원 지난 이번 다음 현재 지금 요즘 항상 평소 같이 함께 정말 진짜 제일 가장 너무 아주'
  ).split(/\s+/),
);

const HONORIFIC_RE = /(?<![가-힣])([가-힣]{2,3})(\s?)(쌤|선생님|선배님|선배|후배|언니|오빠|누나)(?=[^가-힣]|$|께|이|가|은|는|을|를|과|와|도|의|한테|에게|랑|이랑|들)|(?<![가-힣])([가-힣]{2,3})(쌤|선생님|선배님?|후배|언니|오빠|누나)/g;

/** 「○○ 선생님」「○○쌤」 꼴의 앞말이 사람 이름으로 보이는지 */
function isHonorificName(nameTok: string, gap: string): boolean {
  if (HONORIFIC_STOP.has(nameTok) || /^(학생|인물)/.test(nameTok)) return false;
  // 띄어 쓴 「○○ 선생님」에서 앞말이 조사·어미로 끝나면 이름이 아님(「이유는 선생님」「보고 선배」)
  if (gap && /[는을를고서에게며면의께한던할된]$/.test(nameTok)) return false;
  // 앞 글자가 과목·직함으로 끝나면(「통합과학쌤」의 앞부분 등) 두지 않음
  if ([...HONORIFIC_STOP].some((w) => w.length >= 2 && nameTok.endsWith(w))) return false;
  return true;
}

/** 글에서 「○○ 선생님」「○○쌤」「○○ 선배」 꼴로 불린 이름(명단과 관계없이) */
export function honorificNames(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(HONORIFIC_RE)) {
    const nameTok = m[1] ?? m[4] ?? '';
    if (nameTok && isHonorificName(nameTok, m[2] ?? '') && !out.includes(nameTok)) out.push(nameTok);
  }
  return out;
}

export { hasBatchim, escapeRe };

interface NameRule {
  re: RegExp;
  label: string;
}

/** 같은 반 학생 이름 규칙: 성명 전체는 어디서나, 성 뗀 이름은 호칭·조사가 붙을 때만 */
function rosterRules(names: { name: string; label: string }[]): NameRule[] {
  const rules: NameRule[] = [];
  const givenCount = new Map<string, number>();
  for (const { name } of names) {
    if (name.length >= 3) {
      const g = name.slice(-2);
      givenCount.set(g, (givenCount.get(g) ?? 0) + 1);
    }
  }
  const seenFull = new Set<string>();
  // 긴 이름부터(「남궁민수」가 「민수」보다 먼저)
  const sorted = [...names].filter((n) => n.name.length >= 2).sort((a, b) => b.name.length - a.name.length);
  for (const { name, label } of sorted) {
    if (seenFull.has(name)) continue;
    seenFull.add(name);
    rules.push({ re: new RegExp(escapeRe(name), 'g'), label });
  }
  // 성 뗀 이름 뒤에 오는 조사·호칭
  const P = '가|는|랑|와|도|를|한테|에게|의|하고|처럼|보다|만|네|께서|님|씨|쌤|로|나|야|고|면|라고';
  const end = '(?=[^가-힣]|$)';
  for (const { name, label } of sorted) {
    if (name.length < 3) continue;
    const g = name.slice(-2);
    const lbl = (givenCount.get(g) ?? 0) > 1 ? '학생' : label;
    const e = escapeRe(g);
    // 받침 있는 이름(지민): 지민이가·지민이야·지민이고·지민이라고·지민으로·지민아 / 없는 이름(민수): 민수가·민수로·민수나·민수라고·민수야
    const re = hasBatchim(g.slice(-1))
      ? new RegExp(`(?<![가-힣])(?:${e}이(?=${P}|[^가-힣]|$)|${e}아${end}|${e}(?=은|을|과|으로|이랑|님|씨|쌤)|${e}${end})`, 'g')
      : new RegExp(`(?<![가-힣])(?:${e}야${end}|${e}(?=${P})|${e}${end})`, 'g');
    rules.push({ re, label: lbl });
  }
  return rules;
}

/** 설문 학생 응답을 AI에 보낼 꼴로 가림. 되돌림 표도 함께 */
export function maskSurvey(survey: DetectedSurvey, opts: MaskOptions = {}): MaskResult {
  const identity = opts.identity ?? true;
  const bodyNames = opts.bodyNames ?? true;
  const table: MaskEntry[] = [];
  const addEntry = (e: MaskEntry) => {
    if (!table.some((t) => t.masked === e.masked && t.original === e.original)) table.push(e);
  };

  const labels = survey.students.map((s, i) =>
    identity ? studentLabel(i) : `${s.studentId} ${s.name}`.trim(),
  );

  const roster = survey.students
    .map((s, i) => ({ name: s.name, label: labels[i] }))
    .filter((s) => s.name);
  for (const extra of opts.extraNames ?? []) {
    if (extra.trim() && !roster.some((r) => r.name === extra.trim())) {
      roster.push({ name: extra.trim(), label: '' });
    }
  }
  // 따로 넣은 이름에는 인물 번호
  let personNo = 0;
  const personLabels = new Map<string, string>();
  const personLabel = (orig: string) => {
    let l = personLabels.get(orig);
    if (!l) {
      personNo += 1;
      l = `인물${personNo}`;
      personLabels.set(orig, l);
      addEntry({ masked: l, original: orig, kind: 'person' });
    }
    return l;
  };
  for (const r of roster) if (!r.label) r.label = personLabel(r.name);

  survey.students.forEach((s, i) => {
    if (identity && s.name) addEntry({ masked: labels[i], original: s.name, kind: 'student' });
    if (identity && s.studentId) addEntry({ masked: labels[i], original: s.studentId, kind: 'studentId' });
  });

  const rules = bodyNames ? rosterRules(roster) : [];
  const ids = bodyNames
    ? survey.students
        .map((s, i) => ({ id: s.studentId, label: labels[i] }))
        .filter((x) => x.id.length >= 4)
    : [];

  const maskOne = (text: string): string => {
    if (!bodyNames || !text) return text;
    let out = text;
    for (const { id, label } of ids) {
      out = out.replace(new RegExp(`(?<!\\d)${escapeRe(id)}(?!\\d)`, 'g'), label);
    }
    for (const { re, label } of rules) {
      out = out.replace(re, (m) => {
        if (label === '학생') addEntry({ masked: '학생', original: m, kind: 'student' });
        return label;
      });
    }
    out = out.replace(HONORIFIC_RE, (m, a1, sp, t1, a2, t2) => {
      const nameTok: string = a1 ?? a2;
      const title: string = t1 ?? t2;
      const gap: string = sp ?? '';
      if (!isHonorificName(nameTok, gap)) return m;
      return `${personLabel(nameTok)}${gap}${title}`;
    });
    return out;
  };

  const students: MaskedStudent[] = survey.students.map((s, i) => {
    const answers: Record<number, string> = {};
    for (const [k, v] of Object.entries(s.answers)) answers[Number(k)] = maskOne(v);
    return { label: labels[i], index: i, answers };
  });

  table.sort((a, b) => b.masked.length - a.masked.length);
  return { students, table };
}

/**
 * AI 결과 글의 가린 말을 원래 말로. 학생 이름표는 이름으로 되돌림(학번은 되돌리지 않음).
 * 「학생 A」가 「학생 AB」 안에서 바뀌지 않도록 긴 이름표부터, 뒤에 영문이 붙지 않을 때만 바꿈.
 */
export function unmaskText(text: string, table: MaskEntry[]): string {
  let out = text;
  const entries = table
    .filter((e) => e.kind !== 'studentId' && e.masked !== '학생')
    .sort((a, b) => b.masked.length - a.masked.length);
  for (const e of entries) {
    out = out.replace(new RegExp(`${escapeRe(e.masked)}(?![A-Za-z0-9])`, 'g'), e.original);
  }
  return out;
}
