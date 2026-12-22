/**
 * 「연습 반」: 응답을 받기 전에도 2단계(생활역량 순서·표현·항목·초안)를 해 보는 반.
 * 지어낸 학생 20명의 응답(실제 학생 자료가 아님)을 올려 둔 반을 하나 만들어 씀. 이미 있으면 그 반을 엶.
 */
import { hrApi, type ClassView } from './api';
import fakeAnswers from './practice/fake-answers.csv?raw';
import { openHrClass, PRACTICE_CLASS_NO, refreshHrClasses, setHrView } from './session';

export const PRACTICE_FILE = '연습반_지어낸응답.csv';

export async function openPractice(): Promise<ClassView> {
  const list = await refreshHrClasses();
  const have = list.find((c) => c.settings.classNo === PRACTICE_CLASS_NO);
  if (have && have.students > 0) return openHrClass(have.id);
  const v = have ? await hrApi.getClass(have.id) : await hrApi.createClass({ classNo: PRACTICE_CLASS_NO });
  const up = await hrApi.uploadResponses(v.id, new File([fakeAnswers], PRACTICE_FILE, { type: 'text/csv' }), false);
  setHrView(up);
  await refreshHrClasses();
  return up;
}
