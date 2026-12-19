import { randomInt } from 'node:crypto';
import { setMock } from '../src/app/ai';
import { demoState } from '../src/app/demo';
import { setMockDelay } from '../src/app/mockAi';
import { setInitial, setMemoryOnly } from '../src/app/store';
import { html, type Safe } from '../src/app/ui';
import { batchTargets, runDraft } from '../src/app/workLogic';

/** 합성 설문의 행 번호(1부터 시작)만 표기한다. */
export async function sampleDrafts(count: number): Promise<string> {
  setMock(true);
  setMockDelay(0);
  setMemoryOnly(true);
  const state = demoState();
  setInitial(state);
  const work = state.works.subj;
  const pool = batchTargets(work, 'subj');
  if (!Number.isInteger(count) || count < 3 || count > 5 || count > pool.length) {
    throw new Error('작성 가능한 인원 안에서 3~5명을 지정해 주세요.');
  }

  const entries: Safe[] = [];
  const identities = work.survey!.detected.students.flatMap((s) => [s.name, s.studentId]).filter(Boolean);
  while (entries.length < count) {
    const [row] = pool.splice(randomInt(pool.length), 1);
    const ok = await runDraft('subj', work, row);
    const result = work.students[String(row)];
    if (!ok || result?.error || !result?.draft.trim()) throw new Error(`${row + 1}번 초안 작성 실패`);
    if (identities.some((value) => result.draft.includes(value))) throw new Error('초안에 식별 정보가 있습니다.');
    entries.push(html`<article><h2>${row + 1}번</h2><p>${result.draft}</p></article>`);
  }
  return html`<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>세특 초안</title>
<style>
body{margin:2rem auto;padding:0 1.25rem;max-width:44rem;color:#202733;font:1rem/1.8 system-ui,sans-serif;word-break:keep-all;overflow-wrap:anywhere}
article{break-inside:avoid;padding:1.25rem 0;border-bottom:1px solid #d6dce3}
h2{font-size:1.1rem;color:#245583;margin:0}p{margin:.5rem 0 0;white-space:pre-wrap}
</style>
</head>
<body><main>${entries}</main></body>
</html>`.s;
}
