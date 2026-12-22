/**
 * 종합의견 1단계 「학년·반」: 학년·학기·반을 정해 반을 만들거나, 저장된 반을 이어 엶.
 * 학교급은 고르지 않음(중·고 모두 학년 300자, 900바이트로 고정). 응답 전에 해 볼 「연습 반」도 여기서 엶.
 */
import { refresh, registerScreen, show } from '../../app/router';
import { html, on, raw, ICON } from '../../app/ui';
import { hrApi } from '../api';
import { openPractice } from '../practice';
import { hrClasses, hrView, isPracticeView, openHrClass, PRACTICE_CLASS_NO, refreshHrClasses, setHrView } from '../session';
import { busy, ensureHr, errLine, failText } from './common';

type Grade = 1 | 2 | 3;
type Semester = '1학기' | '2학기' | '학년 전체';
type Prev = 'none' | 'some';

const GRADES: Grade[] = [1, 2, 3];
const SEMESTERS: Semester[] = ['1학기', '2학기', '학년 전체'];

/** 아직 반을 만들기 전에 고른 값 */
const draft: { grade: Grade; semester: Semester; classNo: string; hasPrevTerm: Prev } = { grade: 1, semester: '2학기', classNo: '1', hasPrevTerm: 'none' };
let err = '';

const timeOf = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

function render(root: HTMLElement): void {
  if (!ensureHr(root, '학년·반')) return;
  const v = hrView();
  // 열린 반이 연습 반이면 새 반을 정하는 칸은 비워 둔 값으로 보임
  const cur = v && !isPracticeView(v) ? v.settings : draft;
  const list = hrClasses() ?? [];
  const seg = <T extends string | number>(name: string, items: readonly T[], on: T, label: (x: T) => string) =>
    html`<div class="seg" role="group" aria-label="${name}">${items.map((x) => html`<button type="button" class="${x === on ? 'on' : ''}" data-hr-set="${name}" data-val="${String(x)}" aria-pressed="${x === on ? 'true' : 'false'}">${label(x)}</button>`)}</div>`;

  const saved = list.length
    ? list.map((c) => {
        const open = v?.id === c.id;
        const practice = c.settings.classNo === PRACTICE_CLASS_NO;
        return html`<div class="card soft hr-class-row ${open ? 'on' : ''}">
          <div class="title-row"><strong>${c.title}</strong>${practice ? html`<span class="chip demo">연습</span>` : ''}<span class="chip ${c.answered ? 'acc' : 'line'}">${c.answered} / ${c.students}명 응답</span></div>
          <p class="dim">초안 ${c.drafted}명 · 읽고 확인 ${c.checked}명 · ${timeOf(c.updatedAt)}</p>
          <button type="button" class="btn sm ${open ? '' : 'primary'}" data-hr-open="${c.id}" ${open ? raw('disabled') : ''}>${open ? '지금 열린 반' : '이 반 이어 열기'}</button>
        </div>`;
      })
    : html`<p class="dim">저장된 반이 아직 없습니다. 왼쪽에서 학년·학기·반을 정해 시작해 주세요.</p>`;

  root.innerHTML = html`<h2 class="h2">학년·반</h2>
    ${errLine(err)}
    <div class="grid2">
      <section class="card">
        <h3 class="h3">우리 반 정하기</h3>
        <p class="dim">학년·학기·반만 정하면 생활 설문 기본판이 바로 열립니다.</p>
        <div class="field"><span>학년</span>${seg('grade', GRADES, cur.grade, (g) => `${g}학년`)}</div>
        <div class="field"><span>작성 시기</span>${seg('semester', SEMESTERS, cur.semester, (s) => s)}</div>
        <label class="field short"><span>반</span><input class="input" id="hrClassNo" type="text" maxlength="10" value="${cur.classNo === PRACTICE_CLASS_NO ? '1' : cur.classNo}" aria-label="반 번호"></label>
        <div class="field"><span>이미 적은 다른 학기 글</span>${seg('hasPrevTerm', ['none', 'some'] as Prev[], cur.hasPrevTerm, (p) => (p === 'none' ? '없음' : '일부 학생 있음'))}</div>
        <p class="dim"><span class="chip line">학년 300자(900바이트)</span> 다른 학기 글이 있으면 남은 바이트에 맞춰 씁니다.</p>
        <div class="btns"><button type="button" class="btn primary" data-hr-act="start">${v && !isPracticeView(v) ? '이 반 설정 저장하고 설문으로' : '이 반으로 설문 만들기'}${raw(ICON.right)}</button></div>
        <p class="dim">학생 이름과 학번은 이 컴퓨터에서 먼저 가린 뒤 선생님이 고른 AI로 보냅니다.</p>
      </section>
      <aside class="side-stack">
        <section class="card">
          <h3 class="h3">저장된 반 이어 열기</h3>
          ${saved}
        </section>
        <section class="card soft">
          <h3 class="h3">응답 전에 해 보기</h3>
          <p class="dim">지어낸 학생 20명의 응답을 넣은 「연습 반」으로 2단계(생활역량 순서 · 표현 정하기 · 초안)를 먼저 해 볼 수 있습니다. 실제 반 자료와 섞이지 않습니다.</p>
          <button type="button" class="btn demo" data-hr-act="practice">연습 반으로 2단계 해 보기</button>
        </section>
      </aside>
    </div>`.s;

  const opened = (): boolean => !!hrView() && !isPracticeView(hrView());
  const save = async (partial: Record<string, unknown>): Promise<void> => {
    const now = hrView();
    if (opened() && now) setHrView(await hrApi.patchClass(now.id, partial));
  };

  on(root, 'click', '[data-hr-set]', (b) => {
    const name = b.dataset.hrSet!;
    const raw0 = b.dataset.val!;
    const val = name === 'grade' ? (Number(raw0) as Grade) : raw0;
    err = '';
    if (!opened()) {
      (draft as Record<string, unknown>)[name] = val;
      refresh();
      return;
    }
    void save({ [name]: val }).then(refresh, (e: unknown) => {
      err = failText(e, '반 설정을 저장하지 못했습니다.');
      refresh();
    });
  });
  root.querySelector<HTMLInputElement>('#hrClassNo')?.addEventListener('change', (e) => {
    const val = (e.target as HTMLInputElement).value.trim() || '1';
    if (!opened()) draft.classNo = val;
    else void save({ classNo: val }).then(refresh, (x: unknown) => ((err = failText(x, '반 설정을 저장하지 못했습니다.')), refresh()));
  });

  on(root, 'click', '[data-hr-act="start"]', (b) => {
    err = '';
    const classNo = root.querySelector<HTMLInputElement>('#hrClassNo')?.value.trim() || '1';
    void busy(b, '저장하는 중', async () => {
      if (opened()) await save({ classNo });
      else {
        draft.classNo = classNo;
        setHrView(await hrApi.createClass({ ...draft }));
      }
      await refreshHrClasses();
    }).then(
      () => show('hrSurvey'),
      (e: unknown) => {
        err = failText(e, '반을 만들지 못했습니다.');
        refresh();
      },
    );
  });

  on(root, 'click', '[data-hr-open]', (b) => {
    err = '';
    void busy(b, '여는 중', () => openHrClass(b.dataset.hrOpen!)).then(
      (cv) => show(cv.summary.students.length ? 'hrUpload' : 'hrSurvey'),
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
