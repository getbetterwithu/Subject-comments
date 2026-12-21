/** 단원 고르기 화면(설문 만들기 2단계). 수업한 단원을 담으면 미리 만든 문항이 바로 나오고, 활동을 적은 단원의 문항만 AI가 그 활동에 맞게 고침 */
import './units.css';
import type { FormJob, FormUnits, UnitPick } from '../../types';
import type { SurveyItem } from '../../forms/types';
import type { PickedUnit, UnitQuestionsResult } from '../../ai/tasks/unitQuestions';
import { unitName, unitsOf } from '../../curriculum';
import { usualGrade } from '../../curriculum/grades';
import type { BankItem, QuestionBank } from '../../curriculum/bank';
import { loadQuestionBank } from '../../curriculum/questions';
import type { Revision, SubjectUnits, Unit } from '../../curriculum/types';
import { ai, AiNotChosen } from '../ai';
import { registerScreen, refreshNav, setStepNext, show, showWithNote, type StepNext } from '../router';
import { local } from '../safeStorage';
import { state, update } from '../store';
import { aiLoad, html, on, raw, type Safe } from '../ui';
import { jobFrom } from './subject.logic';
import {
  adaptedOf, edited, inBank, itemsFor, missedOf, picksOf, planKey, planOf, putUnits, revisionNow, revisionOf, selKey, settled, slotsFor, undoPicks, type Grade,
} from './units.logic';

const GRADE_KEY = 'seteuk.grade';
const lastGrade = (): Grade | null => {
  const n = Number(local().getItem(GRADE_KEY));
  return n === 1 || n === 2 || n === 3 ? n : null;
};

const job = (): FormJob | null => (state().forms ?? []).find((f) => f.id === state().formId) ?? null;

/** 읽은 문항 파일. null이면 아직 만들지 않은 과목 */
const banks = new Map<string, QuestionBank | null>();
/** 보낸 부탁. 기다리다 앞으로 돌아왔다가 그대로 다시 눌러도 AI를 두 번 부르지 않음 */
let asked: { key: string; since: number; result: Promise<UnitQuestionsResult> } | null = null;

const withPeriod = (s: string): string => (/[.!?]$/.test(s) ? s : `${s}.`);

registerScreen({
  id: 'units',
  render(root) {
    root.classList.add('body');
    let area = '';
    const open = new Set<string>();
    /** 「다른 학년 단원」을 펼쳤는지. 누르기 전(null)에는 담은 단원이 그 안에 있을 때만 펼침 */
    let othersOpen: boolean | null = null;
    /** 고친 문항이 바뀐다고 확인받는 중 */
    let asking: { retry: boolean; basic: boolean } | null = null;
    /** 기다리는 중이면 그 차례(멈추면 결과를 화면에 쓰지 않음) */
    let waiting: object | null = null;

    interface View { f: FormJob; plan: FormUnits; grade: Grade | null; revision: Revision | null; data: SubjectUnits | null; picks: PickedUnit[]; bank: QuestionBank | null | undefined; source: BankItem[] }
    const look = (): View | null => {
      const f = job();
      if (!f) return null;
      const plan = planOf(f);
      const grade = plan.grade ?? lastGrade();
      const revision = revisionOf(plan, grade);
      const data = revision ? unitsOf(f.template.subject, revision) : null;
      const picks = picksOf(data, plan);
      const bank = revision ? banks.get(`${revision}-${f.template.subject}`) : undefined;
      return { f, plan, grade, revision, data, picks, bank, source: itemsFor(plan, picks, bank ?? null) };
    };

    /** 고른 것을 저장하고, 나올 문항을 함께 기억함(문항을 꺼낼 때마다 달라져도 화면은 그대로) */
    const setPlan = (fn: (plan: FormUnits, v: View) => FormUnits): void => {
      const v = look();
      if (!v || v.f.made) return;
      const next = fn(v.plan, v);
      update((_w, s) => {
        const f = (s.forms ?? []).find((x) => x.id === s.formId);
        if (f) f.units = next;
      });
      keepShown();
    };
    const keepShown = (): void => {
      const v = look();
      if (!v || v.f.made || !v.source.length || v.source === v.plan.used?.source || v.source === v.plan.shown?.source) return;
      const sel = selKey(v.picks);
      update((_w, s) => {
        const f = (s.forms ?? []).find((x) => x.id === s.formId);
        if (f) f.units = { ...planOf(f), shown: { sel, source: v.source } };
      });
    };
    const setPicks = (fn: (list: UnitPick[], v: View) => UnitPick[]): void =>
      setPlan((plan, v) => ({ ...plan, ...(v.grade ? { grade: v.grade } : {}), ...(v.revision ? { revision: v.revision } : {}), picked: fn(plan.picked.map((p) => ({ ...p })), v) }));

    const loadBank = (): void => {
      const v = look();
      if (!v?.revision || v.bank !== undefined) return;
      const key = `${v.revision}-${v.f.template.subject}`;
      void loadQuestionBank(v.f.template.subject, v.revision).catch(() => null).then((b) => {
        banks.set(key, b);
        if (!root.isConnected || waiting) return;
        keepShown();
        draw();
      });
    };

    /** 설문에 넣은 것과 달라진 것이 있는지(문항이 새로 준비된 단원이 있을 때도) */
    const changed = (v: View): boolean => !settled(v.f) || (v.picks.length > 0 && v.source !== v.plan.used?.source);
    const basicOnly = (v: View): boolean => v.picks.length > 0 && v.bank !== undefined && !v.source.length;

    const nav = (v: View): StepNext => {
      if (waiting) return { why: '활동에 맞게 문항을 고치는 중입니다' };
      const onNext = (): void => void go();
      if (!v.picks.length) return changed(v) ? { why: '단원을 담거나 「기본 문항으로 시작」을 눌러 주세요' } : { why: '', onNext };
      return v.bank === undefined ? { why: '문항을 불러오는 중입니다' } : { why: '', onNext };
    };

    /** 단추 위 한 줄: 다음으로 가면 무엇이 일어나는지 */
    const hint = (v: View): { text: string; ai?: boolean } => {
      if (!v.picks.length) return { text: '단원을 담으면 그 단원의 문항으로 설문을 시작합니다.' };
      if (v.bank === undefined) return { text: '문항을 불러오는 중입니다.' };
      if (basicOnly(v)) return { text: '담은 단원의 문항은 준비 중입니다. 기본 문항으로 시작해 내 수업에 맞게 고칠 수 있습니다.' };
      if (!changed(v)) return { text: '이 단원의 문항이 설문에 들어 있습니다. 바꾸지 않고 넘어가면 고친 문항도 그대로 남습니다.' };
      const n = slotsFor(v.f, v.picks, v.source).length;
      return n ? { text: `적은 활동에 맞게 AI가 문항 ${n}개를 고칩니다. 1~2분쯤 걸립니다.`, ai: true } : { text: '기다리지 않고 바로 넘어갑니다.' };
    };

    const unitRow = (u: Unit, v: View): Safe => {
      const p = v.picks.find((x) => x.unit.id === u.id);
      const codes = p?.codes;
      const n = codes?.length ?? u.standards.length;
      const soon = v.bank !== undefined && !inBank(v.bank, u.id);
      const isOpen = open.has(u.id);
      const place = u.area === u.name ? '' : `${u.area} · `;
      return html`<li class="un-unit${p ? ' on' : ''}">
        <div class="un-unit-top">
          <label class="un-chk"><input type="checkbox" data-unit="${u.id}" ${p ? raw('checked') : ''}>
            <span><span class="un-name">${u.name}</span><span class="un-meta">${place}성취기준 ${n === u.standards.length ? n : `${n}/${u.standards.length}`}개${soon ? html` · <span class="un-soon">문항 준비 중</span>` : ''}</span></span></label>
          ${u.standards.length ? html`<button type="button" class="btn sm un-tap" data-open="${u.id}" aria-expanded="${String(isOpen)}" aria-label="${u.name} 성취기준 ${isOpen ? '접기' : '펼치기'}">${isOpen ? '접기' : '성취기준'}</button>` : ''}
        </div>
        ${isOpen ? html`<div class="un-stds">${u.standards.map((s) => {
          const on1 = !!p && (!codes || codes.includes(s.code));
          return html`<label class="un-chk"><input type="checkbox" data-std="${u.id}|${s.code}" ${on1 ? raw('checked') : ''}><span class="${p && !on1 ? 'un-off' : ''}"><span class="un-code">${s.code}</span>${s.short}</span></label>`;
        })}</div>` : ''}
      </li>`;
    };

    const pickCard = (p: PickedUnit, v: View): Safe => {
      const soon = v.bank !== undefined && !inBank(v.bank, p.unit.id);
      return html`<li class="un-pick">
        <div class="un-pick-head"><span class="un-name">${p.unit.name}</span><button type="button" class="btn sm un-tap" data-drop="${p.unit.id}" aria-label="${p.unit.name} 빼기">빼기</button></div>
        ${soon
          ? html`<p class="un-q un-soon">이 단원의 문항은 준비 중입니다</p>`
          : html`<label class="un-act" for="un-act-${p.unit.id}">수업에서 실제로 한 활동 (선택)</label>
            <input class="input" id="un-act-${p.unit.id}" data-activity="${p.unit.id}" maxlength="120" autocomplete="off" placeholder="예: 모둠별로 자료를 찾아 발표함" value="${v.plan.picked.find((x) => x.id === p.unit.id)?.activity ?? ''}">`}
      </li>`;
    };

    const itemsHtml = (v: View): Safe => {
      const list = v.source.map((x) => ({ x, own: adaptedOf(v.plan, v.picks, x) }));
      return html`<div class="un-head"><h2 class="un-title" id="un-items-t">나올 문항</h2><span class="chip acc" role="status">${v.source.length}개</span></div>
        ${v.source.length > 6 ? html`<p class="un-lead">학생이 한 번에 답하기에 많을 수 있습니다. 꼭 물을 단원만 담아 주세요.</p>` : ''}
        ${list.length
          ? html`<ol class="un-items">${list.map(({ x, own }, i) => {
              const q: SurveyItem = own ?? x;
              const act = !own && v.picks.find((p) => p.unit.id === x.unitId)?.activity;
              return html`<li class="un-item"><div class="un-tags"><span class="un-no">문항 ${i + 1}</span><span class="chip acc">${unitName(x.unitId)}</span><span class="chip">${q.competency}</span>${own ? html`<span class="chip">활동에 맞게 고침</span>` : act ? html`<span class="chip warn">활동에 맞게 고칠 문항</span>` : ''}</div>
                <p class="un-q main">${q.choice.question}</p><p class="un-q">${q.write.question}</p></li>`;
            })}</ol>`
          : html`<div class="un-empty">${v.picks.length ? (v.bank === undefined ? '문항을 불러오는 중입니다' : '담은 단원의 문항은 준비 중입니다') : '단원을 담으면 나올 문항이 여기에 보입니다'}</div>`}`;
    };

    const goLabel = (v: View): string => (basicOnly(v) ? '기본 문항으로 시작' : '문항 고치기로');
    const goHtml = (v: View): Safe => {
      const h = hint(v);
      const missed = !changed(v) ? missedOf(v.f) : 0;
      return html`<p class="un-hint${h.ai ? ' ai' : ''}" id="un-hint">${h.text}</p>
        <button type="button" class="btn primary" data-act="go" ${nav(v).why || !v.picks.length ? raw('disabled') : ''}>${goLabel(v)}</button>
        ${missed ? html`<p class="un-q">적은 활동에 맞게 고치지 못한 문항이 ${missed}개 있습니다.</p><button type="button" class="btn" data-act="retry">활동에 맞게 다시 고치기</button>` : ''}
        ${v.picks.length ? '' : html`<button type="button" class="btn" data-act="basic">단원을 고르지 않고 기본 문항으로 시작</button>`}`;
    };

    /** 좁은 화면에서 아래에 붙는 띠(넓은 화면에서는 숨김) */
    const barHtml = (v: View): Safe => html`<p class="un-bar-n">단원 ${v.picks.length}개 · 문항 ${v.source.length}개</p>
      <button type="button" class="btn" data-act="see">담은 단원 보기</button>
      <button type="button" class="btn primary" data-act="go" ${nav(v).why || !v.picks.length ? raw('disabled') : ''}>${goLabel(v)}</button>`;

    /** 단원 목록. 보통 배우는 학년을 아는 과목은 고른 학년 것을 먼저 보이고 나머지는 접어 둠 */
    const listHtml = (seen: Unit[], v: View): Safe => {
      const rows = (list: Unit[]): Safe => html`<ul class="un-list">${list.map((u) => unitRow(u, v))}</ul>`;
      const others = seen.filter((u) => { const g = usualGrade(u.id); return !!g && !!v.grade && g !== v.grade; });
      if (!others.length) return rows(seen);
      const mine = seen.filter((u) => !others.includes(u));
      const n = others.filter((u) => v.picks.some((p) => p.unit.id === u.id)).length;
      const isOpen = othersOpen ?? n > 0;
      return html`${mine.length ? rows(mine) : html`<div class="un-empty">이 영역에는 중${v.grade} 때 보통 배우는 단원이 없습니다</div>`}
        <button type="button" class="btn un-tap un-more" data-act="others" aria-expanded="${String(isOpen)}">다른 학년 단원 ${others.length}개 ${isOpen ? '접기' : '펼치기'}${n && !isOpen ? ` · ${n}개 담음` : ''}</button>
        ${isOpen ? rows(others) : ''}`;
    };

    const askHtml = (): Safe => html`<div class="un-ask" role="group" aria-labelledby="un-ask-t">
      <p class="un-ask-t" id="un-ask-t">고친 문항이 새 문항으로 바뀝니다</p>
      <p>문항 고치기에서 고친 내용은 남지 않습니다. 설문 제목과 학생 안내문은 그대로 둡니다.</p>
      <div class="un-acts"><button type="button" class="btn primary" data-act="ask-ok">새 문항으로 바꾸기</button><button type="button" class="btn" data-act="ask-keep">고친 문항 그대로 쓰기</button><button type="button" class="btn ghost" data-act="ask-cancel">취소</button></div></div>`;

    const waitHtml = (v: View): Safe => {
      const slots = slotsFor(v.f, v.picks, v.source);
      return html`<section class="un-card un-wait"><h2 class="un-title">수업 활동에 맞게 문항을 고치고 있습니다</h2>
        <p class="un-lead">1~2분쯤 걸립니다. 다 고치면 문항 고치기가 바로 열립니다.</p>
        ${aiLoad('적은 활동을 읽고 고치는 중', { count: `문항 ${slots.length}개`, since: asked?.since ?? Date.now() })}
        <ul class="un-items">${slots.map((s) => html`<li>문항 ${s.no} · ${s.unit.name}: ${s.activity}</li>`)}</ul>
        <div class="un-acts"><button type="button" class="btn" data-act="wait-back">단원 고르기로 돌아가기</button><button type="button" class="btn" data-act="wait-skip">기다리지 않고 미리 만든 문항으로</button></div></section>`;
    };

    const setNav = (n: StepNext): void => {
      setStepNext(n);
      if (root.isConnected) refreshNav(n);
    };

    const draw = (focus?: string): void => {
      const v = look();
      if (!v) {
        setNav({ why: '과목을 먼저 골라 주세요' });
        root.innerHTML = html`<div class="un-page"><section class="un-card"><h2 class="un-title">시작한 설문이 없습니다</h2><p class="un-lead">먼저 과목을 골라 설문을 시작해 주세요.</p><button type="button" class="btn primary" data-go="subject">과목 고르기</button></section></div>`.s;
        return;
      }
      if (v.f.made) {
        setNav({});
        root.innerHTML = html`<div class="un-page"><section class="un-card"><h2 class="un-title">이미 만든 설문입니다</h2><p class="un-lead">구글에 만든 설문은 그대로 두고, 사본을 만들어 단원을 바꿀 수 있습니다.</p><button type="button" class="btn primary" data-act="copy">사본 만들어 단원 고르기</button></section></div>`.s;
        return;
      }
      setNav(nav(v));
      if (waiting) {
        root.innerHTML = html`<div class="un-page">${waitHtml(v)}</div>`.s;
        root.querySelector<HTMLElement>('[data-act="wait-back"]')?.focus();
        return;
      }
      const units = v.data?.units ?? [];
      const sideTop = root.querySelector('.un-side')?.scrollTop ?? 0;
      const areas = [...new Set(units.map((u) => u.area))];
      // 영역마다 단원이 하나뿐인 과목은 영역 단추가 단원 목록과 같으므로 두지 않음
      const byArea = areas.length > 1 && areas.length < units.length;
      if (!byArea || !areas.includes(area)) area = '';
      const seen = area ? units.filter((u) => u.area === area) : units;
      root.innerHTML = html`<div class="un-page">
        ${asking ? askHtml() : ''}
        <div class="un-top">
          <div class="un-grade"><span class="un-label" id="un-grade-t">학년</span>
            <div class="un-seg" role="group" aria-labelledby="un-grade-t">${([1, 2, 3] as const).map((g) => html`<button type="button" class="${v.grade === g ? 'on' : ''}" data-grade="${g}" aria-pressed="${String(v.grade === g)}">중${g}</button>`)}</div>
            ${v.revision ? html`<span class="chip">${v.revision} 개정 교육과정</span>` : ''}</div>
          ${byArea ? html`<div class="un-areas" role="group" aria-label="영역 고르기">${['', ...areas].map((a) => html`<button type="button" class="${area === a ? 'on' : ''}" data-area="${a}" aria-pressed="${String(area === a)}">${a || '전체'}</button>`)}</div>` : ''}
        </div>
        <div class="un-split">
          <section class="un-card" aria-labelledby="un-list-t">
            <div class="un-head"><h2 class="un-title" id="un-list-t">이번 학기에 수업한 단원</h2>${units.length ? html`<span class="chip">${units.length}개 단원</span>` : ''}</div>
            ${units.length
              ? html`<p class="un-lead">수업한 단원을 담아 주세요. 다루지 않은 성취기준은 단원을 펼쳐 뺄 수 있습니다.</p>${listHtml(seen, v)}`
              : html`<div class="un-empty">${v.grade ? '이 학년의 단원 자료가 없습니다. 기본 문항으로 시작해 주세요.' : '학년을 고르면 그 학년이 배우는 단원이 나옵니다'}</div>`}
          </section>
          <div class="un-side">
            <section class="un-card" aria-labelledby="un-basket-t">
              <div class="un-head"><h2 class="un-title" id="un-basket-t" tabindex="-1">담은 단원과 수업 활동</h2><span class="chip acc" role="status">${v.picks.length}개 담음</span></div>
              ${v.picks.length
                ? html`<p class="un-lead">단원마다 실제로 한 활동을 적으면 AI가 그 활동에 맞게 문항을 고칩니다. 비워 두면 미리 만든 문항을 바로 씁니다.</p><ul class="un-basket">${v.picks.map((p) => pickCard(p, v))}</ul>`
                : html`<div class="un-empty">왼쪽 목록에서 수업한 단원을 담아 주세요</div>`}
              <div class="un-go" id="un-go">${goHtml(v)}</div>
            </section>
            <section class="un-card" id="un-items" aria-labelledby="un-items-t">${itemsHtml(v)}</section>
          </div>
        </div>
        <div class="un-bar" id="un-bar" role="group" aria-label="담은 단원과 다음 단추">${barHtml(v)}</div></div>`.s;
      // 다시 그려도 오른쪽 칸을 내려 보던 자리를 지킴
      const side = root.querySelector('.un-side');
      if (side) side.scrollTop = sideTop;
      if (focus) root.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
      if (asking) root.querySelector('.un-ask')?.scrollIntoView?.({ block: 'nearest' });
    };

    /** 설문에 넣고 문항 고치기를 엶 */
    const put = (v: View, fresh: SurveyItem[], note = ''): void => {
      update((_w, s) => {
        const f = (s.forms ?? []).find((x) => x.id === v.f.id);
        if (f) putUnits(f, planOf(f), v.picks, v.source, fresh);
      });
      if (note) showWithNote('questions', note);
      else show('questions');
    };

    async function go(opt: { sure?: boolean; retry?: boolean } = {}): Promise<void> {
      const v = look();
      if (!v || waiting) return;
      const n = nav(v);
      if (n.why) return;
      if (!changed(v) && !opt.retry) return show('questions');
      if (!v.picks.length) return;
      if (!opt.sure && edited(v.f)) {
        asking = { retry: !!opt.retry, basic: false };
        return draw('[data-act="ask-ok"]');
      }
      asking = null;
      const slots = slotsFor(v.f, v.picks, v.source);
      if (!slots.length) return put(v, []);

      const key = JSON.stringify([v.f.id, planKey(v.picks), slots.map((s) => s.base!.id)]);
      if (asked?.key !== key) {
        const run = async (): Promise<UnitQuestionsResult> => {
          const tasks = ai();
          if (!tasks.unitQuestions) throw new Error('활동에 맞게 고칠 수 없습니다');
          return tasks.unitQuestions({ subject: v.f.template.subject, ...(v.grade ? { grade: v.grade } : {}), slots });
        };
        asked = { key, since: Date.now(), result: run() };
      }
      const mine = asked;
      const turn = (waiting = {});
      draw();
      let got: UnitQuestionsResult | null = null;
      let why: unknown;
      try {
        got = await mine.result;
      } catch (err) {
        why = err;
        // 실패한 부탁은 남기지 않아 다시 누르면 새로 부름
        if (asked === mine) asked = null;
      }
      // 그사이 멈추었거나 다른 화면·작업으로 갔으면 쓰지 않음. 받은 답은 asked에 남아 같은 것을 다시 누르면 바로 씀
      if (waiting !== turn || !root.isConnected || job()?.id !== v.f.id) return;
      waiting = null;
      if (asked === mine) asked = null;
      if (!got) {
        const reason = why instanceof AiNotChosen
          ? 'AI를 고르지 않아'
          : 'AI가 활동에 맞게 고치지 못해';
        const more = !(why instanceof AiNotChosen) && why instanceof Error && /[가-힣]/.test(why.message) ? ` (${withPeriod(why.message)})` : '';
        return put(v, [], `${reason} 미리 만든 문항을 넣었습니다.${more}`);
      }
      const lost = new Set(got.replaced.map((r) => r.itemId));
      const fresh = got.items.filter((x) => !lost.has(x.id));
      put(v, fresh, lost.size
        ? `문항 ${fresh.length}개를 활동에 맞게 고쳤고, ${lost.size}개는 고치지 못해 미리 만든 문항을 넣었습니다.`
        : `적은 활동에 맞게 문항 ${fresh.length}개를 고쳤습니다.`);
    }

    /** 단원 없이 과목의 기본 문항으로 시작 */
    const basic = (sure = false): void => {
      const v = look();
      if (!v || v.picks.length) return;
      if (!changed(v)) return show('questions');
      if (!sure && edited(v.f)) {
        asking = { retry: false, basic: true };
        return draw('[data-act="ask-ok"]');
      }
      put(v, []);
    };

    on(root, 'click', '[data-grade]', (b) => {
      const grade = Number(b.dataset.grade) as Grade;
      local().setItem(GRADE_KEY, String(grade));
      asking = null;
      othersOpen = null;
      setPlan((plan) => ({ ...plan, grade, revision: revisionNow(grade) }));
      draw(`[data-grade="${grade}"]`);
      loadBank();
    });
    on(root, 'click', '[data-area]', (b) => {
      area = b.dataset.area ?? '';
      draw(`[data-area="${area}"]`);
    });
    on(root, 'click', '[data-open]', (b) => {
      const id = b.dataset.open!;
      if (!open.delete(id)) open.add(id);
      draw(`[data-open="${id}"]`);
    });
    /** 펼친 쪽에서 담고 빼는 동안에는 저절로 접히지 않게 함 */
    const keepOthers = (id: string): void => {
      if (usualGrade(id) && usualGrade(id) !== look()?.grade) othersOpen = true;
    };
    const drop = (id: string): void => setPicks((list) => list.filter((x) => x.id !== id));
    on(root, 'change', '[data-unit]', (el) => {
      const id = el.dataset.unit!;
      asking = null;
      keepOthers(id);
      if ((el as HTMLInputElement).checked) setPicks((list) => [...list, { id }]);
      else drop(id);
      draw(`[data-unit="${id}"]`);
    });
    on(root, 'click', '[data-drop]', (b) => {
      const id = b.dataset.drop!;
      asking = null;
      drop(id);
      draw('[data-drop]');
      if (!root.contains(document.activeElement)) root.querySelector<HTMLElement>(`[data-unit="${id}"]`)?.focus({ preventScroll: true });
    });
    on(root, 'change', '[data-std]', (el) => {
      const [id, code] = el.dataset.std!.split('|') as [string, string];
      const add = (el as HTMLInputElement).checked;
      asking = null;
      keepOthers(id);
      setPicks((list, v) => {
        const all = v.data!.units.find((u) => u.id === id)!.standards.map((s) => s.code);
        const p = list.find((x) => x.id === id);
        // 담지 않은 단원의 성취기준을 누르면 그것만 골라 담음
        if (!p) return [...list, { id, codes: [code] }];
        const codes = all.filter((c) => (c === code ? add : !p.codes || p.codes.includes(c)));
        if (!codes.length) return list.filter((x) => x !== p);
        if (codes.length === all.length) delete p.codes;
        else p.codes = codes;
        return list;
      });
      draw(`[data-std="${id}|${code}"]`);
    });
    // 글자를 치는 동안에는 칸을 다시 그리지 않아 커서가 그대로 있음
    on(root, 'input', '[data-activity]', (el) => {
      const text = (el as HTMLInputElement).value;
      setPicks((list) => {
        const p = list.find((x) => x.id === el.dataset.activity);
        if (p && text.trim()) p.activity = text;
        else if (p) delete p.activity;
        return list;
      });
      const v = look();
      if (!v) return;
      root.querySelector('#un-go')!.innerHTML = goHtml(v).s;
      root.querySelector('#un-items')!.innerHTML = itemsHtml(v).s;
      root.querySelector('#un-bar')!.innerHTML = barHtml(v).s;
      setNav(nav(v));
    });
    on(root, 'click', '[data-act]', (b) => {
      const act = b.dataset.act;
      if (act === 'go') void go();
      else if (act === 'retry') void go({ retry: true });
      else if (act === 'basic') basic();
      else if (act === 'others') {
        othersOpen = b.getAttribute('aria-expanded') !== 'true';
        draw('[data-act="others"]');
      } else if (act === 'see') {
        const t = root.querySelector<HTMLElement>('#un-basket-t');
        t?.focus({ preventScroll: true });
        t?.scrollIntoView?.({ block: 'start' });
      } else if (act === 'ask-cancel') {
        asking = null;
        draw('[data-act="go"]');
      } else if (act === 'ask-ok' && asking) {
        if (asking.basic) basic(true);
        else void go({ sure: true, retry: asking.retry });
      } else if (act === 'ask-keep') {
        update((_w, s) => {
          const f = (s.forms ?? []).find((x) => x.id === s.formId);
          if (f) undoPicks(f);
        });
        show('questions');
      } else if (act === 'wait-back') {
        waiting = null;
        draw('[data-act="go"]');
      } else if (act === 'wait-skip') {
        waiting = null;
        const v = look();
        if (v) put(v, [], '활동에 맞게 고치지 않고 미리 만든 문항을 넣었습니다.');
      } else if (act === 'copy') {
        const f = job();
        if (!f?.made) return;
        const copy = jobFrom(f.template, f.units);
        update((_w, s) => {
          s.forms = [copy, ...(s.forms ?? [])];
          s.formId = copy.id;
        });
        draw();
        loadBank();
      }
    });
    on(root, 'click', '[data-go]', () => show('subject'));

    draw();
    loadBank();
  },
});
