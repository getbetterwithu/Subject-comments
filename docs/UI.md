# 화면 만들기 규칙 (한 장)

화면을 맡은 대원은 **자기 화면 파일 하나**만 고칩니다. 틀·상태·부품은 메인(Fable)이 고칩니다. 필요한 것이 없으면 직접 고치지 말고 보고에 적어 주세요.

| 화면 | 파일 | 담당 |
|---|---|---|
| 설문 올리기 | `src/app/screens/upload.ts` | Opus A |
| 역량 월드컵 | `src/app/screens/cup.ts` | Opus A |
| 말투 | `src/app/screens/tone.ts` | Opus B |
| 표현 월드컵 | `src/app/screens/expr.ts` | Opus B |
| 시작·작업 표·내보내기·설정 | `start.ts` `work.ts` `export.ts` `settings.ts` | 메인 |

화면에 딸린 순수 계산(대진 진행, 순위 등)은 `src/app/screens/<화면>.logic.ts`로 따로 두고 시험은 `tests/app/<화면>.test.ts`. 커밋은 메인만 합니다.

## 1. 화면 파일의 모양

```ts
import { registerScreen, refresh, show, nextStep } from '../router';
import { work, update } from '../store';
import { html, on, aiLoad, isBusy, setBusy } from '../ui';
import { ai } from '../ai';

registerScreen({
  id: 'cup',
  render(root) {
    root.classList.add('body');          // 안쪽 여백. 작업 표처럼 꽉 채울 때만 뺌
    const w = work();                    // 지금 탭(과목 세특/동아리)의 작업
    root.innerHTML = html`<h2 class="h2">역량 월드컵</h2> ...`.s;
    on(root, 'click', '[data-act="next"]', () => show(nextStep()!));
  },
});
```

- `render(root)`는 화면에 들어올 때와 `refresh()`를 부를 때마다 불립니다. `root`는 **매번 새 빈 요소**라서, 여기서 건 이벤트는 겹치지 않습니다. 전역(`document`, `window`)에는 이벤트를 걸지 마세요.
- 다시 그리기는 `refresh()` 하나(화면 전체). 글을 치는 칸이 있는 화면은 입력할 때마다 `refresh()`하지 말고, `update()`로 값만 저장하고 필요한 부분(바이트 수 등)만 DOM으로 고치세요. 다시 그리면 커서가 사라집니다.
- 화면 이동: `show('work')`, 다음 단계 `show(nextStep()!)`. 탭은 틀이 처리합니다(`setTab`). 설문을 올리기 전에는 뒤 단계가 잠깁니다(`canOpen`). 동아리 탭에는 표현 월드컵이 없습니다(`stepsFor`) → 말투의 「다음」은 `nextStep()`을 쓰면 알아서 맞습니다.
- 위 막대(이름, 탭, 저장 시각, 설정)와 단계 막대는 틀이 그립니다. 화면 안에 같은 메뉴를 또 두지 마세요.

## 2. 상태 (`src/app/store.ts`, 타입은 `src/types.ts`)

- 읽기: `work()` = 지금 탭의 `Work`, `state()` = 전체, `tab()`.
- 쓰기: **`update((w, s) => { w.cup = ... })` 한 길만.** 부르면 0.3초 뒤 IndexedDB에 자동 저장됩니다. `update`는 화면을 다시 그리지 않습니다.
- 저장되는 값은 JSON으로 옮길 수 있어야 합니다(함수·Map·Set·Date 금지). JSON 내려받기·올리기에 그대로 들어갑니다. **API 키는 상태에 넣지 않습니다.**
- 로딩 중 같은 잠깐의 값은 상태에 넣지 말고 화면 파일 안 변수나 `setBusy`로.
- 자기 조각: A = `w.survey`(SurveySlice), `w.mask`, `w.cup`(CupSlice) / B = `w.tone`(ToneSlice), `w.expr`(ExprSlice), `w.styleGuide`. `src/types.ts`에서 자기 조각 타입만 고칠 수 있습니다(「A 소유」「B 소유」 표시). `play: unknown`은 화면이 정한 진행 상태를 그대로 넣는 자리입니다.
- 다음 화면이 기대하는 것
  - 설문 올리기 → `w.survey`(table, detected, useQuestions, title, common, firstSemester), `w.mask`. 다른 파일을 올리면 `w.cup`, `w.expr`, `w.students`를 비워 주세요.
  - 역량 월드컵 → `w.cup.candidates`와 「이 순서로 정하기」 때 `w.cup.order`(candidates 위치를 1위부터).
  - 말투·표현 월드컵 → `w.styleGuide`(초안 호출에 그대로 들어가는 말투 지침 글).

## 3. AI (`src/app/ai.ts`)

- 화면은 `src/ai`를 직접 부르지 않고 **`ai().keywords(...)`, `ai().virtualStudents(...)`, `ai().sentencePair(...)`, `ai().styleGuide(...)`, `ai().draft(...)`, `ai().review(...)`** 만 씁니다. 입력·출력 모양은 `AiTasks`에 있습니다.
- 주소 끝에 `#mock`(또는 `#demo`)을 붙이면 가짜 응답으로 돕니다. 시험에서는 `setMock(true)`, `setMockDelay(0)`.
- AI에 보내는 학생은 `AiStudent { label: '학생 A', answers }`. `w.mask`가 켜져 있으면 `maskSurvey`로 가린 것을, 꺼져 있으면 원래 응답을 넣습니다.
- 실패하면 `Error`가 던져집니다. `message`를 `<p class="err">`로 보여 주고 단추를 다시 누를 수 있게 하세요.
- AI가 일하는 자리마다 `aiLoad('AI가 다듬고 있어요')`를 보이고, 그동안 같은 단추는 `disabled`.

```ts
if (isBusy('cup.keywords')) return;
setBusy('cup.keywords', true); refresh();
try { const c = await ai().keywords({...}); update((w) => { w.cup = { candidates: c, play: null, order: null }; }); }
catch (e) { errMsg = (e as Error).message; }
finally { setBusy('cup.keywords', false); refresh(); }
```

## 4. 부품 (`src/app/ui.ts`)과 CSS (`src/app/styles.css`)

- `` html`...` ``: 값이 자동으로 이스케이프됩니다. **학생 응답·AI 응답은 반드시 이 템플릿의 `${}`로만** 넣으세요. 배열은 이어 붙고 `false`·`null`은 빈 칸. 결과는 `.s`로 꺼냅니다. `raw()`는 직접 쓴 고정 HTML에만.
- `on(root, 'click', '[data-act="x"]', (el, ev) => ...)`: 이벤트 받기.
- `aiLoad(msg, { pct?, count?, inline? })`, `isBusy(key)` / `setBusy(key, v)`.
- `nisBytes(s)`, `sizeText(s)`(「1,234바이트 · 411자」), `download(name, blob)`, `pickFile('.xlsx,.csv')`, `pressTwice(btn, '모두 지우기')`(지우기 전 한 번 더 누르기), `flash(btn, '불러오기 실패')`.
- CSS 클래스는 **와이어프레임과 같은 이름**입니다(`.h2 .lead .em-key .em-ask .em-stu .em-comp .btn .btn.primary .btn.sm .btns .grid2 .card .label .chip .drop .qtable .cup .pick .round .brk .final .tone .chosen-box .vers .ver .ver-actions .ver-ta .ai-load .toggle .select .check .hide` 등). 와이어프레임의 HTML을 그대로 옮겨 쓰면 됩니다. 새 클래스가 필요하면 화면 파일이 아니라 보고에 적어 주세요(메인이 `styles.css`에 넣음). `style="..."`는 폭·여백처럼 한두 군데만.
- 추가된 것: `.input`(한 줄 입력), `.field`(이름표+입력), `.err`, `.rowline`, `.h3`, `.narrow`, `.lead.stack`(강조 문구를 다음 줄로).

## 5. 지킬 것

- 화면 문구는 와이어프레임의 것과 소유자가 정한 안내 문장만. 사용법·동작 설명 문장을 새로 넣지 않습니다.
- 모양은 디자인 안 2(왼쪽 단계 기둥 + 흰 작업지, 둥근 모서리, 초록 강조). 본문 18px, 읽는 글(초안·응답·보기 문장)은 20px 이상, 입력칸·단추 높이는 44px 한 가지(`.btn`과 `.btn.sm`이 같은 모양), 같은 이름의 단추는 같은 모양, 390px에서 가로 스크롤 없음(표 안만).
- 색의 뜻: 학생 이름은 굵은 먹색(`.em-stu`), 역량 이름은 초록(`.em-comp`), 할 일·확인할 곳은 갈색(`.chip.warn`, `.em-ask`), 오류만 빨강(`.err`).
- 새 부품: `.seg`(나란히 고르기, 고른 것에 `.on`), `.word`/`.words`(지울 수 있는 말 조각), `.chip.keep`(이어진 요청), `.set-row`/`.set-panel`/`.line`(설정 묶음과 줄), `.stats`/`.stat`(수치 한 묶음), `ICON`(ui.ts의 인라인 그림).
- 작업 표의 순수 계산은 `src/app/screens/work.logic.ts`(확인할 곳, 걸러 보기, 순서, 같은 지적 묶음, 한 번에 다시 만들기).
- 외부 주소의 글꼴·그림·스크립트를 쓰지 않습니다(보안 정책이 막습니다). 그림은 인라인 SVG.
- 학생 이름을 `console`이나 시험 출력에 찍지 않습니다.
- 확인: `npx tsc --noEmit`, `npx vitest run tests/app`, `npx vite build`(결과는 `dist/index.html` 한 파일). 브라우저는 띄우지 않습니다.
