/** 체험 작업의 처음 모습: 활동 문항 네 개로 만든 설문에 지어낸 10명의 응답이 올라온 상태 */
import type { AppState, Work } from '../types';
import type { SheetTable } from '../survey/types';
import { applyColumnRoles, assessFidelity, detectSurvey, shouldSkipDraft } from '../survey';
import { STUDENT_ID_TITLE, STUDENT_NAME_TITLE } from '../forms/googleForm';
import { SAMPLES, type Sample } from '../samples';
import { applyTemplateChoiceKinds, matchSurveyTemplate, surveyActivityNames } from './screens/upload.logic';
import { ACTIVITY_PRESET_DATA } from './activityPresets';
import { DEMO_SHEET } from './jobId';

export const sampleOf = (subject: string): Sample | undefined => SAMPLES.find((s) => s.subject === subject);

/** 지어낸 이름: 성과 이름을 따로 섞어 붙임. 답에 자주 나오는 낱말(하늘·나래·마루, 「새로운」에 든 로운 등)은 가림과 헷갈려 쓰지 않음 */
const FAMILY = [...'김이박최정강조윤장임한오서신권황안송류전홍고문양손배백허'];
const GIVEN = '가온 다솜 라온 해솔 도담 슬찬 빛솔 새론 예솔 은솔 한별 다온 하율 시온 하람 소담 세찬 유안 도율 리안 하린 재윤 태린 아윤 서율 은결 지안 나율'.split(' ');

/** 과목마다 늘 같은 순서로 섞음(체험을 다시 시작해도 같은 학생) */
function shuffled<T>(list: readonly T[], seed: string): T[] {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.codePointAt(0)!, 16777619);
  const next = (): number => {
    h = Math.imul(h ^ (h >>> 15), 2246822507) + 0x6d2b79f5;
    return ((h ^ (h >>> 13)) >>> 0) / 2 ** 32;
  };
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export function demoTable(sample: Sample): SheetTable {
  const family = shuffled(FAMILY, `${sample.subject}성`);
  const given = shuffled(GIVEN, `${sample.subject}이름`);
  return {
    sheetName: DEMO_SHEET,
    sheetNames: [DEMO_SHEET],
    headers: ['타임스탬프', STUDENT_ID_TITLE, STUDENT_NAME_TITLE, ...sample.items.flatMap((it) => [it.choice.question.trim(), it.write.question.trim()])],
    rows: sample.students.map((s, i) => [
      `2026. 12. 18. 오전 10:${String(5 + Math.floor(i / 4)).padStart(2, '0')}:${String((i * 17) % 60).padStart(2, '0')}`,
      String(10101 + i),
      `${family[i % family.length]}${given[i % given.length]}`,
      ...s.map((v, k) => (typeof v === 'string' ? v : v.map((n) => sample.items[k / 2]!.choice.options[n] ?? '').join(', '))),
    ]),
  };
}

function detectDemo(table: SheetTable, sample: Sample) {
  let detected = detectSurvey(table, undefined, table.headers.slice(3));
  // 「지역 이름」을 묻는 문항의 답(「제주도 한라산」)이 사람 이름 꼴이라 확인이 필요하다고 나옴.
  // 표를 우리가 만들었으므로 어느 칸이 문항인지 이미 앎
  const unsure = detected.columns.filter((c) => c.col >= 3 && c.role !== 'question');
  if (unsure.length) detected = applyColumnRoles(table, detected, Object.fromEntries(unsure.map((c) => [c.col, { role: 'question' as const, choice: c.col % 2 === 1 }])), 'teacher');
  const match = matchSurveyTemplate(detected.questions, [], null, [{ subject: sample.subject, title: '', intro: '', items: sample.items }]);
  if (match) detected = applyTemplateChoiceKinds(table, detected, match.choiceMap);
  return detected;
}

export function fillDemo(s: AppState, sample: Sample): AppState {
  let table = demoTable(sample);
  let detected = detectDemo(table, sample);
  // 바로 쓸 수 있는(근거가 충분한) 학생이 표 맨 앞에 오도록 정렬해 처음 세 명이 바로 선택 가능하게 함
  const readyRows: string[][] = [];
  const skipRows: string[][] = [];
  for (const st of detected.students) {
    const rawRow = table.rows[st.row];
    if (!rawRow) continue;
    if (shouldSkipDraft(assessFidelity(st.answers, detected.questions))) skipRows.push(rawRow);
    else readyRows.push(rawRow);
  }
  if (skipRows.length && readyRows.length) {
    table = { ...table, rows: [...readyRows, ...skipRows] };
    detected = detectDemo(table, sample);
  }
  const w: Work = s.works.subj;
  w.survey = {
    fileName: `${sample.subject} 체험 응답.xlsx`,
    table,
    detected,
    useQuestions: detected.questions.map((q) => q.no),
    title: sample.subject,
    common: false,
    firstSemester: '',
    // 280: 설문 올리기 화면과 같이 중학교가 기본(분량은 학교급과 상관없이 한 학기 750, 합산이면 1,500)
    level: 'middle',
  };
  w.selected = detected.students[0]?.row ?? null;
  // 활동 네 개를 골라 설문을 만든 뒤 응답을 올린 모습
  w.activities = [...ACTIVITY_PRESET_DATA.map((p) => p.name), ...surveyActivityNames(sample.items)];
  w.commonActivities = ACTIVITY_PRESET_DATA.filter((p) => p.common).map((p) => p.name);
  s.screen = 'cup';
  return s;
}
