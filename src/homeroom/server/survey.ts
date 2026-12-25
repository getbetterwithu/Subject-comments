import type { Survey } from '../ai/knowledge';
import { checkSurveyText } from '../rules/survey';
import { FileError } from './files';

const squeeze = (s: string): string => s.replace(/^\s*(?:Q?\d{1,2}\s*[.):번]\s*)?/i, '').replace(/[^\p{L}\p{N}]/gu, '');
const NO = /^(?:학번|번호|출석번호|학번\/번호)$/;
const NAME = /^(?:이름|성명|학생이름|학생성명)$/;
/** 「1인 1역」이 든 제목, 또는 「맡은 역할」 */
const ROLE = /1인1역|^(?:학급에서)?맡은역할$/;

type Question = Survey['questions'][number];
const isIdQuestion = (q: Question): boolean => NO.test(squeeze(q.title)) || NAME.test(squeeze(q.title));
export const isRoleTitle = (title: string): boolean => ROLE.test(squeeze(title));
/** 자료의 문항에 1인 1역이 없을 때 넣는 문항 */
export const ROLE_QUESTION = { title: '올해 맡은 1인 1역은 무엇이었나요? 그 일을 하던 장면 하나를 골라 언제, 무엇을 했는지 적어 주세요.', required: false } as const;

/** 선생님이 지우거나 순서·제목을 바꿀 수 없는 문항(학번·이름·1인 1역, 자료에 fixed로 적힌 것) */
export function isFixedQuestion(q: Question): boolean {
  return (q as { fixed?: unknown }).fixed === true || isIdQuestion(q) || isRoleTitle(q.title);
}

export interface FormItem {
  /** 설문 문항 번호. 학번·이름처럼 따로 읽는 칸이나 자료에 없는 1인 1역은 null */
  id: string | null;
  title: string;
  required: boolean;
  /** 긴 글 칸인지 */
  paragraph: boolean;
  fixed: boolean;
}

/**
 * 학생 설문에 들어갈 문항 차례: 1 학번, 2 이름, 3 1인 1역(고정, 선택) 다음에 나머지 문항.
 * 문항 수와 제목은 자료(survey.questions)에서 읽음. 자료에 학번·이름·1인 1역이 있으면 그것을 씀.
 */
export function formItems(s: Survey): FormItem[] {
  const role = s.questions.find((q) => isRoleTitle(q.title));
  const head: FormItem[] = [
    { id: null, title: '학번', required: true, paragraph: false, fixed: true },
    { id: null, title: '이름', required: true, paragraph: false, fixed: true },
    role ? { id: role.id, title: role.title, required: ROLE_QUESTION.required, paragraph: true, fixed: true } : { id: null, ...ROLE_QUESTION, paragraph: true, fixed: true },
  ];
  const rest = s.questions
    .filter((q) => q !== role && !isIdQuestion(q))
    .map((q): FormItem => ({ id: q.id, title: q.title, required: q.required, paragraph: true, fixed: isFixedQuestion(q) }));
  return [...head, ...rest];
}

/** 설문이 생기부 문장을 써 내게 하는지. 비어야 설문을 만들 수 있음. 보조설명(help)은 설문에 넣지 않으므로 보지 않음 */
export function surveyProblems(s: Survey): { where: string; text: string; reason: string }[] {
  const parts: [string, string][] = [['title', s.title], ['notice', s.notice], ...s.questions.map((q): [string, string] => [q.id, q.title])];
  return parts.flatMap(([where, text]) => checkSurveyText(text).map((f) => ({ where, text: f.text, reason: f.reason })));
}

/** 구글 연결이 안 될 때 쓰는 길: 선생님이 스크립트를 붙여 넣어 만듦 */
export const SCRIPT_STEPS = [
  '「Apps Script 글 복사」를 누릅니다.',
  '선생님 구글 계정으로 script.google.com에 들어가 「새 프로젝트」를 누릅니다.',
  '있던 글을 모두 지우고 붙여 넣은 뒤 「실행」을 누릅니다. 처음 한 번은 구글이 권한을 묻습니다.',
  '아래쪽 실행 기록에 나온 주소를 학생에게 보냅니다. 설문은 선생님 구글 드라이브에 생깁니다.',
  '응답이 모이면 설문의 「응답」에서 CSV나 엑셀 파일로 내려받아 다음 단계에 올립니다.',
];

/** 선생님 구글 계정에서 설문을 만드는 스크립트. 이 프로그램은 구글 계정에 들어가지 않음 */
export function formScript(s: Survey, className: string): string {
  const j = JSON.stringify;
  return [
    'function makeSurvey() {',
    `  var form = FormApp.create(${j(`${className} ${s.title}`)});`,
    `  form.setTitle(${j(s.title)}).setDescription(${j(s.notice)});`,
    // 문항 아래 보조설명은 넣지 않음. 안내는 첫머리 안내문 한 곳에서만
    ...formItems(s).map((q) => `  form.${q.paragraph ? 'addParagraphTextItem' : 'addTextItem'}().setTitle(${j(q.title)}).setRequired(${q.required});`),
    "  Logger.log('학생에게 보낼 주소: ' + form.getPublishedUrl());",
    "  Logger.log('고치는 주소(선생님만): ' + form.getEditUrl());",
    '}',
  ].join('\n');
}

export interface ReadStudent {
  no: string;
  name: string;
  /** 1인 1역. 열이 없거나 비었으면 없음 */
  role?: string;
  answers: Record<string, string>;
}

const MAX_ROLE = 300;
const PERSONAL = /^(?:타임스탬프|timestamp|제출시각|이메일|이메일주소|email|emailaddress|사용자이름|username|점수|총점|score)$/i;
const MAX_STUDENTS = 60;
const MAX_ANSWER = 3000;

/** 표에서 학생과 답을 꺼냄. 이메일과 낸 시각은 읽지 않고 버림 */
export function readResponses(table: readonly string[][], survey: Survey): { students: ReadStudent[]; notices: string[] } {
  const [head, ...rows] = table;
  if (!head || !rows.length) throw new FileError('응답이 한 줄도 없습니다. 응답 파일이 맞는지 확인해 주세요.');
  const keys = head.map(squeeze);
  const noAt = keys.findIndex((k) => NO.test(k));
  const nameAt = keys.findIndex((k) => NAME.test(k));
  if (noAt < 0 && nameAt < 0) throw new FileError('「학번」이나 「이름」 열을 찾지 못했습니다. 첫 줄의 제목을 확인해 주세요.');
  // 학번·이름은 위에서 따로 읽음. 1인 1역이 설문 문항이면 다른 문항처럼 답으로 읽고, 아니면 따로 읽음
  const questions = survey.questions.filter((q) => !isIdQuestion(q));
  const roleAt = questions.some((q) => isRoleTitle(q.title)) ? -1 : keys.findIndex((k, i) => i !== noAt && i !== nameAt && ROLE.test(k));
  const numberOf = new Map(formItems(survey).flatMap((q, i): [string, number][] => (q.id ? [[q.id, i + 1]] : [])));

  const notices: string[] = [];
  const cols = new Map<string, number>();
  let rest = keys.map((_, i) => i).filter((i) => i !== noAt && i !== nameAt && i !== roleAt && keys[i] && !PERSONAL.test(keys[i]!));
  for (const q of questions) {
    const title = squeeze(q.title);
    const at = rest.find((i) => keys[i] === title);
    if (at === undefined) continue;
    cols.set(q.id, at);
    rest = rest.filter((i) => i !== at);
  }
  const left = questions.filter((q) => !cols.has(q.id));
  if (left.length && left.length === rest.length) {
    left.forEach((q, i) => cols.set(q.id, rest[i]!));
    notices.push(`제목이 설문과 다른 ${left.length}개 문항은 놓인 차례대로 이었습니다. 답이 맞는 문항에 들어갔는지 확인해 주세요.`);
    rest = [];
  }
  if (!cols.size) throw new FileError(`설문 문항과 맞는 열을 찾지 못했습니다. 문항 제목이 같거나 문항 수(${questions.length}개)가 같아야 합니다.`);
  const missing = questions.flatMap((q) => (cols.has(q.id) ? [] : [`${numberOf.get(q.id) ?? '?'}번`]));
  if (missing.length) notices.push(`파일에 없는 문항: ${missing.join(', ')}`);
  if (rest.length) notices.push(`설문에 없어 읽지 않은 열: ${rest.map((i) => `「${head[i]!.slice(0, 20)}」`).join(', ')}`);

  const byStudent = new Map<string, ReadStudent>();
  let again = 0;
  let cut = 0;
  let blank = 0;
  rows.forEach((r, i) => {
    const no = noAt < 0 ? '' : (r[noAt] ?? '').replace(/\.0+$/, '');
    const name = nameAt < 0 ? '' : (r[nameAt] ?? '');
    if (!no && !name) {
      blank++;
      return;
    }
    const answers: Record<string, string> = {};
    for (const [id, at] of cols) {
      const text = r[at] ?? '';
      if (text.length > MAX_ANSWER) cut++;
      if (text) answers[id] = text.slice(0, MAX_ANSWER);
    }
    const role = roleAt < 0 ? '' : (r[roleAt] ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_ROLE);
    const key = no || name;
    if (byStudent.delete(key)) again++;
    byStudent.set(key, { no: no || String(i + 1), name, ...(role ? { role } : {}), answers });
  });
  const students = [...byStudent.values()].sort((a, b) => a.no.localeCompare(b.no, 'ko', { numeric: true }));
  if (!students.length) throw new FileError('학번이나 이름이 적힌 줄이 없습니다.');
  if (students.length > MAX_STUDENTS) throw new FileError(`학생이 ${students.length}명입니다. 한 반씩 나누어 올려 주세요(${MAX_STUDENTS}명까지).`);
  if (blank) notices.push(`학번과 이름이 모두 빈 응답 ${blank}개는 누구 것인지 알 수 없어 뺐습니다.`);
  if (again) notices.push(`두 번 낸 응답 ${again}개는 나중에 낸 것만 썼습니다.`);
  if (cut) notices.push(`${MAX_ANSWER}자가 넘는 답 ${cut}개는 뒤를 잘랐습니다.`);
  const roleAsked = questions.some((q) => isRoleTitle(q.title));
  if (!roleAsked && roleAt < 0) notices.push('「1인 1역」 열이 없어 맡은 역할은 읽지 않았습니다.');
  if (roleAt >= 0) notices.push(`1인 1역을 ${students.filter((s) => s.role).length}명 읽었습니다.`);
  if (nameAt < 0) notices.push('이름 열이 없어 반 친구 이름을 자동으로 가리지 못합니다. 이름 확인을 꼼꼼히 해 주세요.');
  else notices.push('이 파일에 없는 학생의 이름은 명단에 없어 자동으로 가리지 못합니다. 이름 확인에서 살펴 주세요.');
  return { students, notices };
}
