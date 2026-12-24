/**
 * 종합의견 1단계 「학년·반」: 학년·반을 정해 반을 만들거나, 저장된 반을 이어 엶. 모양은 세특 「과목 고르기」(app/screens/subject.ts)의 sj- 부품을 씀.
 * 학교급·작성 시기는 고르지 않음(중·고 모두 1년에 한 번, 300자·900바이트). 응답 전에 해 볼 「연습 반」(샘플 응답)도 여기서 엶.
 */
import '../../app/screens/subject.css';
import { refresh, registerScreen, show } from '../../app/router';
import { html, on, raw, ICON } from '../../app/ui';
import { hrApi, type ClassView } from '../api';
import { openPractice } from '../practice';
import { hrClasses, hrView, isPracticeView, openHrClass, PRACTICE_CLASS_NO, refreshHrClasses, setHrView } from '../session';
import { busy, ensureHr, errLine, failText } from './common';

type Grade = 1 | 2 | 3;

const GRADES: Grade[] = [1, 2, 3];

/** 칸에 고른 학년·반. 단추를 누르기 전에는 열린 반을 바꾸지 않음(241) */
const draft: { grade: Grade; classNo: string } = { grade: 1, classNo: '1' };
/** draft를 어느 반 값으로 채웠는지(열린 반이 바뀌면 그 반 값으로 다시 채움) */
let draftFor: string | null = null;
let err = '';

/** 시험용 */
export function resetHrClassForTest(): void {
  draft.grade = 1;
  draft.classNo = '1';
  draftFor = null;
  err = '';
}

type Card = { id: string; settings: { grade: number; classNo: string } };
/** 같은 학년·반의 저장된 반(연습 반 제외) */
const sameClass = (list: readonly Card[], d: { grade: Grade; classNo: string }): Card | undefined =>
  list.find((c) => c.settings.classNo !== PRACTICE_CLASS_NO && c.settings.grade === d.grade && c.settings.classNo === d.classNo);
/** 열린 반(연습 반 제외)이 칸에 고른 학년·반과 같은지 */
const isOpenOne = (d: { grade: Grade; classNo: string }): boolean => {
  const now = hrView();
  return !!now && !isPracticeView(now) && now.settings.grade === d.grade && now.settings.classNo === d.classNo;
};

const timeOf = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

function render(root: HTMLElement): void {
  root.classList.add('body');
  if (!ensureHr(root, '학년·반')) return;
  const v = hrView();
  // 열린 반이 바뀌면 칸을 그 반 값으로 채움. 연습 반이면 앞서 고른 값을 그대로 둠
  const openId = v && !isPracticeView(v) ? v.id : null;
  if (v && openId && draftFor !== openId) {
    draft.grade = v.settings.grade;
    draft.classNo = v.settings.classNo;
  }
  draftFor = openId;
  const cur = draft;
  const list = hrClasses() ?? [];
  const goLabel = (): string => (isOpenOne(draft) ? '이 반 문항 고치기' : sameClass(list, draft) ? '저장된 이 반 열기' : '이 반으로 설문 시작');
  const seg = <T extends string | number>(name: string, items: readonly T[], on: T, label: (x: T) => string) =>
    html`<div class="qe-seg" role="group" aria-label="${name}">${items.map((x) => html`<button type="button" class="${x === on ? 'on' : ''}" data-hr-set="${name}" data-val="${String(x)}" aria-pressed="${x === on ? 'true' : 'false'}">${label(x)}</button>`)}</div>`;

  const saved = list.length
    ? html`<div class="sj-list">${list.map((c) => {
        const open = v?.id === c.id;
        const practice = c.settings.classNo === PRACTICE_CLASS_NO;
        return html`<div class="sj-item">
          <div class="sj-item-head"><div><div class="sj-item-title">${c.title}</div>
            <div class="sj-item-sub">${c.answered} / ${c.students}명 응답 · 초안 ${c.drafted}명 · 읽고 확인 ${c.checked}명${timeOf(c.updatedAt) ? ` · ${timeOf(c.updatedAt)}` : ''}</div></div>
            ${practice ? html`<span class="chip demo">연습</span>` : open ? html`<span class="chip acc">지금 열린 반</span>` : ''}</div>
          <div class="sj-acts"><button type="button" class="btn sm ${open ? '' : 'primary'}" data-hr-open="${c.id}" ${open ? raw('disabled') : ''}>${open ? '지금 열린 반' : '이 반 이어 열기'}</button></div>
        </div>`;
      })}</div>`
    : html`<p class="sj-lead">저장된 반이 아직 없습니다. 왼쪽에서 학년과 반을 정해 시작해 주세요.</p>`;

  root.innerHTML = html`<div class="sj-page"><div class="sj-grid">
    <section class="sj-panel" aria-labelledby="hrClassT">
      <div class="sj-head"><h2 class="sj-title" id="hrClassT">우리 반 정하기</h2>
        <p class="sj-lead">학년과 반만 정하면 생활 설문 기본판이 바로 열립니다.</p></div>
      ${errLine(err)}
      <div class="sj-custom-row">
        <div class="sj-field"><span>학년</span>${seg('grade', GRADES, cur.grade, (g) => `${g}학년`)}</div>
        <label class="sj-field"><span>반</span><input class="input" id="hrClassNo" type="text" maxlength="10" value="${cur.classNo === PRACTICE_CLASS_NO ? '1' : cur.classNo}" aria-label="반 번호"></label>
        <div class="sj-go"><button type="button" class="btn primary" data-hr-act="start"><span class="hr-go-t">${goLabel()}</span>${raw(ICON.right)}</button></div>
      </div>
      <p class="sj-lead sj-custom">학생 이름과 학번은 이 컴퓨터에서 먼저 가린 뒤 선생님이 고른 AI로 보냅니다.</p>
    </section>
    <aside class="sj-side">
      <section class="sj-panel" aria-labelledby="hrSavedT"><h2 class="sj-title" id="hrSavedT">저장된 반 이어 열기</h2>
        ${saved}
      </section>
      <section class="sj-panel sj-demo-panel" aria-labelledby="hrDemoT"><h2 class="sj-title" id="hrDemoT">응답 전에 해 보기</h2>
        <p class="sj-lead">샘플 응답 20명을 넣은 「연습 반」으로 생활역량 순서와 표현을 정해 볼 수 있습니다. 표현을 AI로 다듬거나 초안을 만들 때는 AI가 필요합니다. 실제 반 자료와 섞이지 않습니다.</p>
        <div class="sj-acts"><button type="button" class="btn demo" data-hr-act="practice">연습 반으로 2단계 해 보기</button></div>
      </section>
    </aside>
  </div></div>`.s;

  const relabel = (): void => {
    const t = root.querySelector<HTMLElement>('.hr-go-t');
    if (t) t.textContent = goLabel();
  };
  const goTo = (cv: ClassView): void => show(cv.summary.students.length ? 'hrUpload' : cv.form ? 'hrSurvey' : 'hrQuestions');

  // 학년·반 칸은 고르기만 함. 열린 반에 저장하지 않음(단추를 눌러야 새 반을 만들거나 저장된 반을 엶)
  on(root, 'click', '[data-hr-set]', (b) => {
    if (b.dataset.hrSet !== 'grade') return;
    draft.grade = Number(b.dataset.val) as Grade;
    err = '';
    refresh();
  });
  root.querySelector<HTMLInputElement>('#hrClassNo')?.addEventListener('input', (e) => {
    draft.classNo = (e.target as HTMLInputElement).value.trim() || '1';
    relabel();
  });

  on(root, 'click', '[data-hr-act="start"]', (b) => {
    err = '';
    draft.classNo = root.querySelector<HTMLInputElement>('#hrClassNo')?.value.trim() || '1';
    if (draft.classNo === PRACTICE_CLASS_NO) {
      err = '「연습」은 연습 반 이름이라 쓸 수 없습니다. 반 번호를 적어 주세요.';
      refresh();
      return;
    }
    if (isOpenOne(draft)) {
      show('hrQuestions');
      return;
    }
    let made = true;
    void busy(b, '여는 중', async () => {
      const have = sameClass(await refreshHrClasses(), draft);
      if (have) {
        made = false;
        return openHrClass(have.id);
      }
      const cv = await hrApi.createClass({ ...draft });
      setHrView(cv);
      await refreshHrClasses();
      return cv;
    }).then(
      (cv) => (made ? show('hrQuestions') : goTo(cv)),
      (e: unknown) => {
        err = failText(e, '반을 만들지 못했습니다.');
        refresh();
      },
    );
  });

  on(root, 'click', '[data-hr-open]', (b) => {
    err = '';
    void busy(b, '여는 중', () => openHrClass(b.dataset.hrOpen!)).then(
      (cv) => goTo(cv),
      (e: unknown) => {
        err = failText(e, '반을 열지 못했습니다.');
        refresh();
      },
    );
  });

  on(root, 'click', '[data-hr-act="practice"]', (b) => {
    err = '';
    void busy(b, '연습 반을 여는 중', openPractice).then(
      () => show('hrRank'),
      (e: unknown) => {
        err = failText(e, '연습 반을 열지 못했습니다.');
        refresh();
      },
    );
  });
}

registerScreen({ id: 'hrClass', render });
