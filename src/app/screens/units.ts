/** 단원 고르기 화면(설문 만들기 2단계). 단원마다 주로 한 활동을 고르면 단원마다 서술형 문항 하나가 바로 나옴. 고른 활동은 문항 아래 떠올릴 거리로 보임 */
import './units.css';
import type { FormJob, FormUnits, UnitPick } from '../../types';
import type { SurveyItem } from '../../forms/types';
import type { UnitQuestionsResult } from '../../ai/tasks/unitQuestions';
import { unitsOf } from '../../curriculum';
import { loadActivityBank, type ActivityBank } from '../../curriculum/activities';
import { usualGrade } from '../../curriculum/grades';
import type { Revision, SubjectUnits, Unit } from '../../curriculum/types';
import { ai, AiNotChosen } from '../ai';
import { registerScreen, refreshNav, setStepNext, show, showWithNote, type StepNext } from '../router';
import { local } from '../safeStorage';
import { state, update } from '../store';
import { aiLoad, html, on, raw, type Safe } from '../ui';
import { jobFrom } from './subject.logic';
import {
  activitiesOf, addOwn, changePicks, edited, entriesOf, matchPicks, missedOf, picksOf, planKey, planOf, putUnits, revisionNow, revisionOf, settled, slotsFor, tidy, toggleActivity,
  type Entry, type Grade, type Picked,
} from './units.logic';

const GRADE_KEY = 'seteuk.grade';
const lastGrade = (): Grade | null => {
  const n = Number(local().getItem(GRADE_KEY));
  return n === 1 || n === 2 || n === 3 ? n : null;
};

const job = (): FormJob | null => (state().forms ?? []).find((f) => f.id === state().formId) ?? null;

/** 읽은 활동 목록. null이면 아직 만들지 않은 과목 */
const banks = new Map<string, ActivityBank | null>();
/** 보낸 부탁. 기다리다 앞으로 돌아왔다가 그대로 다시 눌러도 AI를 두 번 부르지 않음 */
let asked: { key: string; since: number; result: Promise<UnitQuestionsResult> } | null = null;

const withPeriod = (s: string): string => (/[.!?]$/.test(s) ? s : `${s}.`);

registerScreen({
  id: 'units',
  render(root) {
    root.classList.add('body');
    let area = '';
    /** 펼친 단원. 담은 단원은 펼쳐 두어, 다음 단계에 갔다 와도 고른 활동이 바로 보임(예전 방식으로 담은 단원은 접어 둠) */
    const open = new Set<string>((job()?.units?.picked ?? []).filter((p) => p.acts).map((p) => p.id));
    /** 성취기준을 펼친 단원 */
    const openStds = new Set<string>();
    /** 「직접 적기」 칸에 적고 아직 더하지 않은 글 */
    const typed = new Map<string, string>();
    /** 「다른 학년 단원」을 펼쳤는지. 누르기 전(null)에는 담은 단원이 그 안에 있을 때만 펼침 */
    let othersOpen: boolean | null = null;
    /** 고친 문항이 바뀐다고 확인받는 중 */
    let asking: { retry: boolean; basic: boolean } | null = null;
    /** 기다리는 중이면 그 차례(멈추면 결과를 화면에 쓰지 않음) */
    let waiting: object | null = null;

    interface View { f: FormJob; plan: FormUnits; grade: Grade | null; revision: Revision | null; data: SubjectUnits | null; picks: Picked[]; bank: ActivityBank | null | undefined; entries: Entry[]; acts: number }
    const look = (): View | null => {
      const f = job();
      if (!f) return null;
      const plan = planOf(f);
      const grade = plan.grade ?? lastGrade();
      const revision = revisionOf(plan, grade);
      const data = revision ? unitsOf(f.template.subject, revision) : null;
      const picks = picksOf(data, plan);
      const bank = revision ? banks.get(`${revision}-${f.template.subject}`) : undefined;
      return { f, plan, grade, revision, data, picks, bank, entries: entriesOf(f.template.subject, plan, picks, bank), acts: picks.reduce((n, p) => n + (p.acts?.length ?? 0), 0) };
    };

    const setPlan = (fn: (plan: FormUnits, v: View) => FormUnits): void => {
      const v = look();
      if (!v || v.f.made) return;
      const next = fn(v.plan, v);
      update((_w, s) => {
        const f = (s.forms ?? []).find((x) => x.id === s.formId);
        if (f) f.units = next;
      });
    };
    const setPicks = (fn: (list: UnitPick[], v: View) => UnitPick[]): void =>
      setPlan((plan, v) => ({ ...plan, ...(v.grade ? { grade: v.grade } : {}), ...(v.revision ? { revision: v.revision } : {}), picked: changePicks(plan, (list) => fn(list, v)) }));

    const loadBank = (): void => {
      const v = look();
      if (!v?.revision || v.bank !== undefined) return;
      const key = `${v.revision}-${v.f.template.subject}`;
      void loadActivityBank(v.f.template.subject, v.revision).catch(() => null).then((b) => {
        banks.set(key, b);
        if (!root.isConnected || waiting) return;
        const at = root.contains(document.activeElement) ? document.activeElement!.id : '';
        draw(at ? `[id="${at}"]` : undefined);
      });
    };

    /** 설문에 넣은 것과 달라진 것이 있는지 */
    const changed = (v: View): boolean => !settled(v.f);
    const slotsNow = (v: View) => slotsFor(v.f.template.subject, v.entries);

    const nav = (v: View): StepNext => {
      if (waiting) return { why: '직접 적은 활동의 문항을 만드는 중입니다' };
      const onNext = (): void => void go();
      if (!v.picks.length) return changed(v) ? { why: '활동을 고르거나 「기본 문항으로 시작」을 눌러 주세요' } : { why: '', onNext };
      return v.bank === undefined ? { why: '활동 목록을 불러오는 중입니다' } : { why: '', onNext };
    };

    /** 단추 위 한 줄: 다음으로 가면 무엇이 일어나는지 */
    const hint = (v: View): { text: string; ai?: boolean } => {
      if (!v.picks.length) return { text: '활동을 고르면 단원마다 서술형 문항이 하나씩 설문에 들어갑니다.' };
      if (v.bank === undefined) return { text: '활동 목록을 불러오는 중입니다.' };
      if (!changed(v)) return { text: '고른 활동의 문항이 설문에 들어 있습니다. 바꾸지 않고 넘어가면 고친 문항도 그대로 남습니다.' };
      const n = slotsNow(v).slots.length;
      return n ? { text: `직접 적은 활동 ${n}개의 문항은 AI가 만듭니다. 1~2분쯤 걸립니다.`, ai: true } : { text: '기다리지 않고 바로 넘어갑니다.' };
    };

    const countText = (v: View): string => `활동 ${v.acts}개 · 문항 ${v.entries.length}개`;

    const actRow = (u: Unit, id: string, name: string, on1: boolean, own = false): Safe =>
      html`<li><label class="un-act${on1 ? ' on' : ''}"><input type="checkbox" id="un-c-${id}" data-pick="${u.id}|${id}" ${on1 ? raw('checked') : ''}><span>${name}${own ? html` <span class="un-own">직접 적음</span>` : ''}</span></label></li>`;

    const unitRow = (u: Unit, v: View): Safe => {
      const p = v.picks.find((x) => x.unit.id === u.id);
      const acts = p?.acts ?? [];
      const list = activitiesOf(v.bank, u.id);
      // 고른 뒤 목록에서 사라진 활동도 고른 그대로 보임
      const extra = acts.filter((a) => !list.some((x) => x.id === a.id && x.activity === a.name));
      const isOpen = open.has(u.id);
      const stds = openStds.has(u.id);
      return html`<li class="un-unit${acts.length ? ' on' : ''}">
        <button type="button" class="un-unit-top" id="un-u-${u.id}" data-unit="${u.id}" aria-expanded="${String(isOpen)}">
          <span class="un-unit-text"><span class="un-name">${u.name}</span>${u.area === u.name ? '' : html`<span class="un-meta">${u.area}</span>`}</span>
          ${acts.length ? html`<span class="chip acc">활동 ${acts.length}개</span>` : ''}<span class="un-arrow" aria-hidden="true"></span></button>
        ${isOpen ? html`<div class="un-body">
          <p class="un-body-t" id="un-t-${u.id}">이 단원에서 주로 한 활동을 골라 주세요</p>
          ${acts.length ? '' : html`<p class="un-need">활동을 1개 이상 골라 주세요</p>`}
          ${list.length || extra.length ? html`<ul class="un-acts-list" aria-labelledby="un-t-${u.id}">${list.map((x) => actRow(u, x.id, x.activity, acts.some((a) => a.id === x.id && a.name === x.activity)))}${extra.map((a) => actRow(u, a.id, a.name, true, a.own))}</ul>` : ''}
          ${list.length ? '' : html`<p class="un-q un-soon">${v.bank === undefined ? '활동 목록을 불러오는 중입니다' : '활동 목록 준비 중 · 직접 적기'}</p>`}
          <form class="un-add" data-add="${u.id}"><label class="un-add-l" for="un-own-${u.id}">직접 적기</label>
            <input class="input" id="un-own-${u.id}" data-own="${u.id}" maxlength="60" autocomplete="off" placeholder="예: 모둠별로 자료를 찾아 발표하기" value="${typed.get(u.id) ?? ''}"><button type="submit" class="btn un-tap">더하기</button></form>
          ${u.standards.length ? html`<button type="button" class="btn sm un-tap" id="un-s-${u.id}" data-stds="${u.id}" aria-expanded="${String(stds)}">성취기준 ${u.standards.length}개 ${stds ? '접기' : '펼치기'}</button>
            ${stds ? html`<ul class="un-stds">${u.standards.map((s) => html`<li><span class="un-code">${s.code}</span>${s.short}</li>`)}</ul>` : ''}` : ''}
        </div>` : ''}
      </li>`;
    };

    const pickCard = (p: Picked, v: View): Safe => {
      const old = p.acts ? 0 : v.entries.filter((e) => e.unit.id === p.unit.id).length;
      return html`<li class="un-pick">
        <div class="un-pick-head"><span class="un-name">${p.unit.name}</span><button type="button" class="btn sm un-tap" data-drop="${p.unit.id}" aria-label="${p.unit.name} 단원 빼기">단원 빼기</button></div>
        ${p.acts
          ? html`<ul class="un-pick-acts">${p.acts.map((a) => html`<li><span>${a.name}${a.own ? html` <span class="un-own">직접 적음</span>` : ''}</span><button type="button" class="btn sm un-tap" data-out="${p.unit.id}|${a.id}" aria-label="${a.name} 빼기">빼기</button></li>`)}</ul>`
          : html`<p class="un-q">${old ? `전에 넣은 문항 ${old}개를 그대로 씁니다. 활동을 고르면 이 단원의 서술형 문항으로 바뀝니다.` : '왼쪽에서 활동을 고르면 이 단원의 서술형 문항이 들어갑니다.'}</p>`}
      </li>`;
    };

    const itemsHtml = (v: View): Safe => html`<div class="un-head"><h2 class="un-title" id="un-items-t">나올 문항</h2><span class="chip acc">${v.entries.length}개</span></div>
        ${v.entries.length > 6 ? html`<p class="un-lead">문항이 많으면 학생이 답하는 데 오래 걸립니다. 꼭 물을 활동인지 한 번 살펴봐 주세요.</p>` : ''}
        ${v.entries.length
          ? html`<ol class="un-items">${v.entries.map(({ unit, item, acts, needsAi }, i) => html`<li class="un-item"><div class="un-tags"><span class="un-no">문항 ${i + 1}</span><span class="chip">${unit.name}</span></div>
              ${needsAi && !(settled(v.f)) ? html`<p class="un-q"><span class="chip warn">AI가 만들 문항</span> 다음으로 넘어갈 때 질문을 만듭니다.</p>` : html`${item.choice ? html`<p class="un-q"><b>고르기</b> ${item.choice.question}</p>` : ''}<p class="un-q main">${item.write.question}</p>${acts?.length ? html`<p class="un-q un-acts-note">떠올릴 활동: ${acts.map((a) => a.name).join(', ')}</p>` : ''}`}</li>`)}</ol>`
          : html`<div class="un-empty">활동을 고르면 나올 문항이 여기에 보입니다</div>`}`;

    const goHtml = (v: View): Safe => {
      const h = hint(v);
      const missed = !changed(v) ? missedOf(v.f) : 0;
      return html`<p class="un-hint${h.ai ? ' ai' : ''}" id="un-hint">${h.text}</p>
        <button type="button" class="btn primary" data-act="go" ${nav(v).why || !v.picks.length ? raw('disabled') : ''}>문항 고치기로</button>
        ${missed ? html`<p class="un-q">직접 적은 활동 가운데 ${missed}개는 기본 문항입니다.</p><button type="button" class="btn" data-act="retry">AI로 다시 만들기</button>` : ''}
        ${v.picks.length ? '' : html`<button type="button" class="btn" data-act="basic">활동을 고르지 않고 기본 문항으로 시작</button>`}`;
    };

    /** 좁은 화면에서 아래에 붙는 띠(넓은 화면에서는 숨김) */
    const barHtml = (v: View): Safe => html`<p class="un-bar-n">${countText(v)}</p>
      <button type="button" class="btn" data-act="see">담은 단원 보기</button>
      <button type="button" class="btn primary" data-act="go" ${nav(v).why || !v.picks.length ? raw('disabled') : ''}>문항 고치기로</button>`;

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
      const { slots } = slotsNow(v);
      return html`<section class="un-card un-wait"><h2 class="un-title">직접 적은 활동의 문항을 만들고 있습니다</h2>
        <p class="un-lead">1~2분쯤 걸립니다. 다 만들면 문항 고치기가 바로 열립니다.</p>
        ${aiLoad('적은 활동을 읽고 문항을 만드는 중', { count: `문항 ${slots.length}개`, since: asked?.since ?? Date.now() })}
        <ul class="un-items">${slots.map((s) => html`<li>${s.unit.name}: ${s.activity}</li>`)}</ul>
        <div class="un-acts"><button type="button" class="btn" data-act="wait-back">단원 고르기로 돌아가기</button><button type="button" class="btn" data-act="wait-skip">기다리지 않고 기본 문항으로</button></div></section>`;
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
              ? html`<p class="un-lead">수업한 단원을 누르고 주로 한 활동을 골라 주세요. 단원 하나가 서술형 문항 하나가 되고, 고른 활동은 학생이 떠올릴 거리로 문항 아래에 보입니다.</p>${listHtml(seen, v)}`
              : html`<div class="un-empty">${v.grade ? '이 학년의 단원 자료가 없습니다. 기본 문항으로 시작해 주세요.' : '학년을 고르면 그 학년이 배우는 단원이 나옵니다'}</div>`}
          </section>
          <div class="un-side">
            <section class="un-card" aria-labelledby="un-basket-t">
              <div class="un-head"><h2 class="un-title" id="un-basket-t" tabindex="-1">담은 단원</h2><span class="chip acc" role="status">${countText(v)}</span></div>
              ${v.picks.length
                ? html`<ul class="un-basket">${v.picks.map((p) => pickCard(p, v))}</ul>`
                : html`<div class="un-empty">왼쪽에서 단원을 누르고 활동을 골라 주세요</div>`}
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
        if (f) putUnits(f, planOf(f), v.picks, v.entries, fresh);
      });
      if (note) showWithNote('questions', note);
      else show('questions');
    };

    async function go(opt: { sure?: boolean; retry?: boolean } = {}): Promise<void> {
      if (!waiting) takeTyped();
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
      const { slots, ids } = slotsNow(v);
      if (!slots.length) return put(v, []);

      const key = JSON.stringify([v.f.id, planKey(v.picks), ids]);
      if (asked?.key !== key) {
        const run = async (): Promise<UnitQuestionsResult> => {
          const tasks = ai();
          if (!tasks.unitQuestions) throw new Error('활동의 문항을 만들 수 없습니다');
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
          : 'AI가 문항을 만들지 못해';
        const more = !(why instanceof AiNotChosen) && why instanceof Error && /[가-힣]/.test(why.message) ? ` (${withPeriod(why.message)})` : '';
        return put(v, [], `${reason} 직접 적은 활동은 활동 이름을 넣은 기본 문항으로 넣었습니다.${more}`);
      }
      const lost = new Set(got.replaced.map((r) => r.no));
      // 짝을 보낸 순서대로 돌아오므로, 고른 활동의 id를 붙여 그 자리에 넣음
      const fresh = got.items.flatMap((x, i) => (ids[i] && !lost.has(slots[i]!.no) ? [{ ...x, id: ids[i]! }] : []));
      const short = ids.length - fresh.length;
      put(v, fresh, short
        ? `직접 적은 활동의 문항 ${fresh.length}개를 만들었고, ${short}개는 만들지 못해 활동 이름을 넣은 기본 문항으로 넣었습니다.`
        : `직접 적은 활동의 문항 ${fresh.length}개를 만들었습니다.`);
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
    /** 펼친 쪽에서 고르고 빼는 동안에는 저절로 접히지 않게 함 */
    const keepOthers = (id: string): void => {
      if (usualGrade(id) && usualGrade(id) !== look()?.grade) othersOpen = true;
    };
    on(root, 'click', '[data-unit]', (b) => {
      const id = b.dataset.unit!;
      if (!open.delete(id)) open.add(id);
      draw(`[data-unit="${id}"]`);
    });
    on(root, 'click', '[data-stds]', (b) => {
      const id = b.dataset.stds!;
      if (!openStds.delete(id)) openStds.add(id);
      draw(`[data-stds="${id}"]`);
    });
    on(root, 'change', '[data-pick]', (el) => {
      const [unitId, id] = el.dataset.pick!.split('|') as [string, string];
      const add = (el as HTMLInputElement).checked;
      asking = null;
      keepOthers(unitId);
      setPicks((list, v) => {
        const order = activitiesOf(v.bank, unitId);
        const listed = order.find((x) => x.id === id);
        const act = add ? listed && { id, name: listed.activity } : list.find((x) => x.id === unitId)?.acts?.find((a) => a.id === id);
        return act ? toggleActivity(list, unitId, act, order) : list;
      });
      draw(`[data-pick="${unitId}|${id}"]`);
      // 직접 적은 활동은 빼면 줄이 사라지므로 적는 칸으로 감
      if (!root.contains(document.activeElement)) root.querySelector<HTMLElement>(`[data-own="${unitId}"]`)?.focus({ preventScroll: true });
    });
    on(root, 'input', '[data-own]', (el) => void typed.set(el.dataset.own!, (el as HTMLInputElement).value));
    const addTyped = (unitId: string): void => {
      const text = typed.get(unitId) ?? '';
      typed.delete(unitId);
      if (!tidy(text)) return;
      keepOthers(unitId);
      setPicks((list, v) => addOwn(list, unitId, text, activitiesOf(v.bank, unitId)));
    };
    /** 「더하기」를 누르지 않고 다음으로 가도 적은 활동을 잃지 않음 */
    function takeTyped(): void {
      const seen = look()?.data?.units ?? [];
      for (const id of [...typed.keys()]) if (open.has(id) && seen.some((u) => u.id === id)) addTyped(id);
    }
    on(root, 'submit', '[data-add]', (el, ev) => {
      ev.preventDefault();
      asking = null;
      addTyped(el.dataset.add!);
      draw(`[data-own="${el.dataset.add}"]`);
    });
    on(root, 'click', '[data-out]', (b) => {
      const [unitId, id] = b.dataset.out!.split('|') as [string, string];
      asking = null;
      setPicks((list, v) => {
        const act = list.find((x) => x.id === unitId)?.acts?.find((a) => a.id === id);
        return act ? toggleActivity(list, unitId, act, activitiesOf(v.bank, unitId)) : list;
      });
      draw('[data-out]');
      if (!root.contains(document.activeElement)) root.querySelector<HTMLElement>('#un-basket-t')?.focus({ preventScroll: true });
    });
    on(root, 'click', '[data-drop]', (b) => {
      const id = b.dataset.drop!;
      asking = null;
      setPicks((list) => list.filter((x) => x.id !== id));
      draw('[data-drop]');
      if (!root.contains(document.activeElement)) root.querySelector<HTMLElement>('#un-basket-t')?.focus({ preventScroll: true });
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
          if (f) matchPicks(f);
        });
        show('questions');
      } else if (act === 'wait-back') {
        waiting = null;
        draw('[data-act="go"]');
      } else if (act === 'wait-skip') {
        waiting = null;
        const v = look();
        if (v) put(v, [], '직접 적은 활동은 활동 이름을 넣은 기본 문항으로 넣었습니다.');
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
