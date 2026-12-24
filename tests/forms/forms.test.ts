import { describe, expect, it } from 'vitest';
import {
  addItem, addOption, buildAppsScript, buildFormRequests, checkSurvey, createGoogleForm, editChoiceQuestion,
  editExample, editIntro, editTitle, editWriteQuestion, FormError, matchResponseColumns, moveItem, removeItem,
  removeOption, setChoiceMultiple, type FetchLike, type SurveyTemplate,
} from '../../src/forms';

const TOKEN = 'super-secret-token';

function sample(): SurveyTemplate {
  return {
    subject: '과학',
    title: '과학 수업 돌아보기',
    intro: '수업에서 한 일을 골라 주세요.',
    items: [
      {
        id: 'observe',
        competency: '관찰',
        choice: { question: '실험에서 무엇을 주로 했나요', multiple: false, options: ['측정', '기록'] },
        write: { question: '그때 눈에 띈 점을 적어 주세요' },
        example: '온도가 올라갈 때 기포가 늘었다',
        teacherHint: '관찰한 사실을 한 가지만',
      },
      {
        id: 'explain',
        competency: '설명',
        choice: { question: '결과를 어떻게 말했나요', multiple: true, options: ['표', '그래프', '글로'] },
        write: { question: '그렇게 말한 이유를 적어 주세요' },
      },
    ],
  };
}

describe('기본판 복제', () => {
  it('질문을 고쳐도 역량과 문항 이름은 따라가고 원본은 그대로', () => {
    const base = sample();
    const next = editChoiceQuestion(base, 'observe', '실험에서 맡은 일은 무엇이었나요');
    expect(next.items[0]).toMatchObject({ id: 'observe', competency: '관찰' });
    expect(next.items[0].choice!.question).toBe('실험에서 맡은 일은 무엇이었나요');
    expect(base.items[0].choice!.question).toBe('실험에서 무엇을 주로 했나요');
    next.items[0].choice!.options.push('토의');
    expect(base.items[0].choice!.options).toEqual(['측정', '기록']);
  });

  it('제목·안내·쓰기·보기·여러 개 고르기·순서를 고쳐도 역량은 문항을 따라감', () => {
    const base = sample();
    let next = editTitle(base, '과학 설문');
    next = editIntro(next, '한 가지만 골라 주세요.');
    next = editWriteQuestion(next, 'explain', '이유를 한 문장으로');
    next = setChoiceMultiple(next, 'observe', true);
    next = addOption(next, 'observe', '발표', 0);
    next = removeOption(next, 'explain', 2);
    next = moveItem(next, 'explain', 0);
    expect(base.title).toBe('과학 수업 돌아보기');
    expect(base.items.map((item) => item.id)).toEqual(['observe', 'explain']);
    expect(base.items[1].choice!.options).toEqual(['표', '그래프', '글로']);
    expect(next.items.map((item) => `${item.id}:${item.competency}`)).toEqual(['explain:설명', 'observe:관찰']);
    expect(next.items[1].choice).toMatchObject({ multiple: true, options: ['발표', '측정', '기록'] });
    expect(next.items[0].write.question).toBe('이유를 한 문장으로');
    expect(next.items[0].choice!.options).toEqual(['표', '그래프']);
  });

  it('문항을 더하고 빼도 남은 문항의 역량은 그대로', () => {
    const base = sample();
    const added = addItem(base, {
      id: 'share',
      competency: '나눔',
      choice: { question: '결과를 누구에게 말했나요', multiple: false, options: ['모둠', '전체'] },
      write: { question: '무엇을 전달했나요' },
    }, 1);
    expect(added.items.map((item) => item.competency)).toEqual(['관찰', '나눔', '설명']);
    expect(base.items).toHaveLength(2);
    const removed = removeItem(added, 'observe');
    expect(removed.items.map((item) => `${item.id}:${item.competency}`)).toEqual(['share:나눔', 'explain:설명']);
    expect(added.items).toHaveLength(3);
  });

  it('답의 예와 선생님 메모를 지워도 역량은 남음', () => {
    const next = editExample(sample(), 'observe', '  ');
    expect(next.items[0].example).toBeUndefined();
    expect(next.items[0].competency).toBe('관찰');
  });

  it('빈 질문, 보기 2개 미만, 같은 보기를 알려 줌', () => {
    const bad = sample();
    bad.items[0].choice!.question = '  ';
    bad.items[0].write.question = '';
    bad.items[0].choice!.options = ['측정', ' 측정 ', ' '];
    bad.items[1].choice!.options = ['표'];
    const issues = checkSurvey(bad);
    expect(issues.map((issue) => issue.code)).toEqual([
      'empty-question', 'empty-question', 'duplicate-option', 'few-options',
    ]);
    expect(issues.find((issue) => issue.code === 'duplicate-option')?.option).toBe('측정');
    expect(checkSurvey(sample())).toEqual([]);
  });
});

function titlesOf(body: { requests: { createItem?: { item: { title: string } } }[] }): string[] {
  return body.requests.flatMap((req) => (req.createItem ? [req.createItem.item.title] : [])).reverse();
}

describe('구글 설문 요청', () => {
  it('학번·이름 다음에 하나 고르기, 여러 개 고르기, 장문을 넣음', () => {
    const plan = buildFormRequests(sample());
    expect(plan.createUrl).toBe('https://forms.googleapis.com/v1/forms?unpublished=true');
    expect(plan.createBody).toEqual({ info: { title: '과학 수업 돌아보기', documentTitle: '과학 수업 돌아보기' } });
    expect(plan.batchBody.requests[0]).toMatchObject({ updateFormInfo: { info: { description: '수업에서 한 일을 골라 주세요.' } } });
    expect(titlesOf(plan.batchBody as { requests: { createItem?: { item: { title: string } } }[] })).toEqual([
      '학번',
      '이름',
      '실험에서 무엇을 주로 했나요',
      '그때 눈에 띈 점을 적어 주세요',
      '결과를 어떻게 말했나요',
      '그렇게 말한 이유를 적어 주세요',
    ]);
    const creates = plan.batchBody.requests.filter((req) => 'createItem' in req);
    expect(creates.every((req) => 'createItem' in req && req.createItem.location.index === 0)).toBe(true);
    const choice = creates.map((req) => ('createItem' in req && 'questionItem' in req.createItem.item ? req.createItem.item.questionItem.question : null));
    const radio = choice.find((q) => q && 'choiceQuestion' in q && q.choiceQuestion?.type === 'RADIO');
    const checks = choice.find((q) => q && 'choiceQuestion' in q && q.choiceQuestion?.type === 'CHECKBOX');
    const paragraph = choice.find((q) => q && 'textQuestion' in q && q.textQuestion?.paragraph === true);
    const short = choice.find((q) => q && 'textQuestion' in q && q.textQuestion?.paragraph === false);
    expect(radio && 'choiceQuestion' in radio && radio.choiceQuestion.options.map((o) => ('value' in o ? o.value : '(기타)'))).toEqual(['측정', '기록']);
    expect(checks && 'choiceQuestion' in checks && checks.choiceQuestion.options.map((o) => ('value' in o ? o.value : '(기타)'))).toEqual(['표', '그래프', '글로']);
    expect(paragraph && 'required' in paragraph && paragraph.required).toBe(false);
    expect(short && 'required' in short && short.required).toBe(true);
    expect(radio?.required).toBe(false);
    expect(checks?.required).toBe(false);
    expect(JSON.stringify(plan)).not.toContain('온도가 올라갈 때');
    expect(JSON.stringify(plan)).not.toContain('관찰한 사실을');
    expect(plan.publishBody.publishSettings.publishState).toEqual({ isPublished: true, isAcceptingResponses: true });
  });
});

interface Call { url: string; method?: string; body?: string; auth?: string }

function fakeFetch(handler: (call: Call, index: number) => { status: number; json: unknown } | 'throw'): FetchLike & { calls: Call[] } {
  const calls: Call[] = [];
  const fn = (async (url, init) => {
    const call: Call = { url, method: init?.method, body: init?.body, auth: init?.headers?.Authorization };
    calls.push(call);
    const out = handler(call, calls.length - 1);
    if (out === 'throw') throw new Error('offline');
    return { ok: out.status >= 200 && out.status < 300, status: out.status, json: async () => out.json };
  }) as FetchLike & { calls: Call[] };
  fn.calls = calls;
  return fn;
}

describe('가짜 fetch로 설문 만들기', () => {
  it('만들기, 문항 넣기, 게시를 순서대로 부름', async () => {
    const fetchImpl = fakeFetch((_call, i) => {
      if (i === 0) return { status: 200, json: { formId: 'form-1', responderUri: 'https://docs.google.com/forms/d/form-1/viewform' } };
      return { status: 200, json: {} };
    });
    const made = await createGoogleForm(sample(), TOKEN, fetchImpl);
    const calls = fetchImpl.calls;
    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      'POST https://forms.googleapis.com/v1/forms?unpublished=true',
      'POST https://forms.googleapis.com/v1/forms/form-1:batchUpdate',
      'POST https://forms.googleapis.com/v1/forms/form-1:setPublishSettings',
    ]);
    expect(calls.every((call) => call.auth === `Bearer ${TOKEN}`)).toBe(true);
    expect(made).toEqual({
      formId: 'form-1',
      editUrl: 'https://docs.google.com/forms/d/form-1/edit',
      responderUrl: 'https://docs.google.com/forms/d/form-1/viewform',
      published: true,
    });
  });

  it('빈 질문이면 구글에 보내지 않음', async () => {
    const fetchImpl = fakeFetch(() => { throw new Error('호출되면 안 됨'); });
    const bad = sample();
    bad.items[0].choice!.question = '';
    await expect(createGoogleForm(bad, TOKEN, fetchImpl)).rejects.toMatchObject({ kind: 'invalid' });
  });

  it('로그인이 끝났으면 다시 로그인하라고 하고 설문은 없음', async () => {
    const fetchImpl = fakeFetch(() => ({ status: 401, json: {} }));
    const err = await createGoogleForm(sample(), TOKEN, fetchImpl).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FormError);
    expect(err).toMatchObject({ kind: 'auth', partial: undefined });
    expect((err as FormError).message).toContain('다시 로그인');
    expect((err as FormError).message).not.toContain(TOKEN);
  });

  it('API가 꺼져 있으면 잠시 뒤 다시 시도하거나 Apps Script 글 복사를 안내함', async () => {
    const fetchImpl = fakeFetch(() => ({
      status: 403,
      json: { error: { status: 'PERMISSION_DENIED', message: 'Forms API has not been used in project 1 before or it is disabled.', errors: [{ reason: 'accessNotConfigured' }] } },
    }));
    const err = await createGoogleForm(sample(), TOKEN, fetchImpl).catch((e: unknown) => e) as FormError;
    expect(err.kind).toBe('api-disabled');
    expect(err.message).toContain('잠시 뒤 다시');
    expect(err.message).toContain('Apps Script 글 복사');
    expect(err.message).not.toContain('콘솔');
    expect(err.message).not.toContain('console.cloud.google.com');
    expect(err.message).not.toContain(TOKEN);
  });

  it('문항 넣기에 실패하면 제목만 있는 설문 주소를 알려 줌', async () => {
    const fetchImpl = fakeFetch((_call, i) => {
      if (i === 0) return { status: 200, json: { formId: 'half', responderUri: 'https://docs.google.com/forms/d/half/viewform' } };
      if (i === 1) return { status: 500, json: {} };
      return { status: 200, json: { items: [] } };
    });
    const err = await createGoogleForm(sample(), TOKEN, fetchImpl).catch((e: unknown) => e) as FormError;
    expect(err.kind).toBe('partial');
    expect(err.partial).toMatchObject({
      formId: 'half',
      phase: 'title-only',
      itemCount: 0,
      editUrl: 'https://docs.google.com/forms/d/half/edit',
    });
    expect(err.message).toContain('지워 주세요');
    expect(err.message).not.toContain(TOKEN);
    const calls = fetchImpl.calls;
    expect(calls[2].url).toContain('/forms/half?fields=');
    expect(calls[2].method).toBe('GET');
  });

  it('게시에 실패하면 문항은 있으나 응답을 받지 않는다고 알려 줌', async () => {
    const fetchImpl = fakeFetch((_call, i) => {
      if (i === 0) return { status: 200, json: { formId: 'ready' } };
      if (i === 1) return { status: 200, json: {} };
      return { status: 500, json: {} };
    });
    const err = await createGoogleForm(sample(), TOKEN, fetchImpl).catch((e: unknown) => e) as FormError;
    expect(err.partial?.phase).toBe('items-unpublished');
    expect(err.partial?.itemCount).toBe(6);
    expect(err.message).toContain('게시');
    expect(err.message).toContain('https://docs.google.com/forms/d/ready/edit');
    expect(err.message).not.toContain(TOKEN);
  });

  it('연결이 끊기면 설문이 생기기 전이라고 함', async () => {
    const fetchImpl = fakeFetch(() => 'throw');
    const err = await createGoogleForm(sample(), TOKEN, fetchImpl).catch((e: unknown) => e) as FormError;
    expect(err.kind).toBe('network');
    expect(err.message).toContain('만들어지지 않았습니다');
    expect(err.partial).toBeUndefined();
  });
});

describe('Apps Script', () => {
  it('따옴표·줄바꿈·백슬래시가 있어도 실행되고 문항이 유지됨', () => {
    const base = sample();
    base.title = '과학 "수업"';
    base.intro = '첫째 줄\n둘째 줄 \\ 끝';
    base.items[0].choice!.question = `그는 "안녕" 이라고\n말했다 \\ '끝' \u2028끝`;
    base.items[0].choice!.options = ['A"B', 'C\\D'];
    const script = buildAppsScript(base);
    expect(script).not.toContain('온도가 올라갈 때');
    expect(script).not.toContain('관찰한 사실을');
    const items: { kind: string; title?: string; required?: boolean; options?: string[] }[] = [];
    const form = {
      description: '',
      published: false,
      accepting: false,
      publishedAtCreate: undefined as boolean | undefined,
      setDescription(d: string) { this.description = d; return this; },
      addTextItem() { return this.builder('text'); },
      addCheckboxItem() { return this.builder('check'); },
      addMultipleChoiceItem() { return this.builder('radio'); },
      addParagraphTextItem() { return this.builder('paragraph'); },
      builder(kind: string) {
        const rec: { kind: string; title?: string; required?: boolean; options?: string[] } = { kind };
        items.push(rec);
        const builder = {
          setTitle(t: string) { rec.title = t; return builder; },
          setRequired(r: boolean) { rec.required = r; return builder; },
          setChoiceValues(v: string[]) { rec.options = [...v]; return builder; },
        };
        return builder;
      },
      setPublished(v: boolean) { this.published = v; return this; },
      setAcceptingResponses(v: boolean) { this.accepting = v; return this; },
      getPublishedUrl() { return 'https://docs.google.com/forms/d/script/viewform'; },
      getEditUrl() { return 'https://docs.google.com/forms/d/script/edit'; },
    };
    const FormApp = { create(title: string, published: boolean) { form.publishedAtCreate = published; expect(title).toBe('과학 "수업"'); return form; } };
    const logs: unknown[] = [];
    const Logger = { log(v: unknown) { logs.push(v); } };
    const run = new Function('FormApp', 'Logger', `${script}\ncreateSurvey();`);
    run(FormApp, Logger);
    expect(form.publishedAtCreate).toBe(false);
    expect(form.description).toBe('첫째 줄\n둘째 줄 \\ 끝');
    expect(form.published).toBe(true);
    expect(form.accepting).toBe(true);
    expect(items.map((item) => item.title)).toEqual([
      '학번',
      '이름',
      base.items[0].choice!.question,
      base.items[0].write.question,
      '결과를 어떻게 말했나요',
      '그렇게 말한 이유를 적어 주세요',
    ]);
    expect(items[2].options).toEqual(['A"B', 'C\\D']);
    expect(items[2].kind).toBe('radio');
    expect(items[4].kind).toBe('check');
    expect(logs).toEqual([form.getPublishedUrl(), form.getEditUrl()]);
  });
});

describe('응답 칸 짝짓기', () => {
  it('같은 제목은 역량의 고르기·쓰기로 잇고, 조금 다른 제목은 못 찾음', () => {
    const linked = matchResponseColumns(sample(), [
      '타임스탬프',
      '학번 (*)',
      '이름 *',
      '실험에서 무엇을 주로 했나요 (*)',
      '그때 눈에 띈 점을 적어 주세요',
      '결과를 어떻게 말했나요?',
      '그렇게 말한 이유를 적어 주세요 ',
      '추가 질문',
    ]);
    expect(linked.columns.map((col) => col.found ? `${col.part}:${col.competency ?? ''}` : 'miss')).toEqual([
      'miss',
      'id:',
      'name:',
      'choice:관찰',
      'write:관찰',
      'miss',
      'write:설명',
      'miss',
    ]);
    expect(linked.missing.map((row) => `${row.competency}:${row.part}`)).toEqual(['설명:choice']);
  });

  it('같은 질문이 두 번이면 역량을 단정하지 않음', () => {
    const base = sample();
    base.items[1].choice!.question = base.items[0].choice!.question;
    const linked = matchResponseColumns(base, [base.items[0].choice!.question]);
    expect(linked.columns[0].found).toBe(false);
    expect(linked.missing.map((row) => row.part)).toEqual(['choice', 'write', 'choice', 'write']);
  });
});

describe('접수35 단원 서술형 문항(고르기 없음)', () => {
  const item = { id: 'u-q', competency: '자료로 판단하기', unitId: 'u', write: { question: '일차함수 단원을 통해 배운 것 중 가장 기억에 남는 것을 써 주세요.' }, activities: ['두 요금제를 그래프로 비교하기'] };
  const tpl = { subject: '수학', title: '수학 설문', intro: '', items: [item] };
  it('구글 설문에는 쓰기 문항 하나만 가고, 떠올릴 활동은 그 문항 설명으로 붙음', () => {
    const reqs = buildFormRequests(tpl).batchBody.requests;
    const sent = JSON.stringify(reqs);
    expect(sent).not.toContain('choiceQuestion');
    expect(sent).toContain('"description":"떠올릴 활동: 두 요금제를 그래프로 비교하기"');
    expect(reqs).toHaveLength(3);
    expect(checkSurvey(tpl)).toEqual([]);
  });
  it('Apps Script 글도 고르기 없이 쓰기 문항과 설명만 만듦', () => {
    const code = buildAppsScript(tpl);
    expect(code).toContain('setHelpText');
    expect(code).toContain('if (item.choiceQuestion)');
  });
  it('고르기 질문이 없는 문항에서 보기를 고치려 하면 막음', () => {
    expect(() => addOption(tpl, 'u-q', '가')).toThrow('고르기 질문이 없는 문항');
  });
});

describe('접수39 단원 3칸 문항(묶음 제목, 고르기와 기타, 쓰기)', () => {
  const item = {
    id: 'u-q', competency: '자료로 판단하기', unitId: 'u', group: '일차함수와 그 그래프',
    choice: { question: '일차함수와 그 그래프 단원에서 가장 기억에 남는 활동은 무엇인가요?', multiple: false, options: ['두 요금제를 그래프로 비교하기'], other: true },
    write: { question: '일차함수와 그 그래프 단원에서 그 활동을 고른 이유, 하면서 알게 되거나 생각이 바뀐 점, 그 뒤에 더 찾아보거나 해 본 것이 있으면 함께 써 주세요.' },
    activities: ['두 요금제를 그래프로 비교하기'],
  };
  const tpl = { subject: '수학', title: '수학 설문', intro: '', items: [item] };
  it('구글 설문: 묶음 제목 칸, 하나만 고르기(보기 + 기타 칸), 쓰기 순서로 가고 떠올릴 활동 설명은 붙지 않음', () => {
    const reqs = buildFormRequests(tpl).batchBody.requests as { createItem?: { item: Record<string, unknown> & { title: string } } }[];
    // 요청은 보일 순서의 역순(모두 위치 0)
    const shown = reqs.flatMap((r) => (r.createItem ? [r.createItem.item] : [])).reverse();
    expect(shown.map((x) => x.title)).toEqual(['학번', '이름', item.group, item.choice.question, item.write.question]);
    expect(shown[2]).toEqual({ title: item.group, textItem: {} });
    const cq = (shown[3] as unknown as { questionItem: { question: { choiceQuestion: unknown } } }).questionItem.question.choiceQuestion;
    expect(cq).toEqual({ type: 'RADIO', options: [{ value: '두 요금제를 그래프로 비교하기' }, { isOther: true }], shuffle: false });
    expect(JSON.stringify(reqs)).not.toContain('떠올릴 활동');
    expect(checkSurvey(tpl)).toEqual([]);
  });
  it('Apps Script: 묶음 제목은 섹션 제목, 기타 칸을 켬', () => {
    const code = buildAppsScript(tpl);
    expect(code).toContain('if (item.group) form.addSectionHeaderItem().setTitle(item.group);');
    expect(code).toContain('if (item.other) choice.showOtherOption(true);');
    expect(code).toContain('\\"other\\":true');
    expect(code).toContain('\\"group\\":\\"일차함수와 그 그래프\\"');
  });
  it('응답 칸 짝짓기: 고르기와 쓰기가 각각 이어짐(기타 칸은 같은 고르기 칸)', () => {
    const r = matchResponseColumns(tpl, ['타임스탬프', '학번', '이름', item.choice.question, item.write.question]);
    expect(r.missing).toEqual([]);
    expect(r.columns.slice(3).map((c) => c.part)).toEqual(['choice', 'write']);
  });
  it('기타 칸이 없으면 보기 하나로는 막음', () => {
    const one = { ...tpl, items: [{ ...item, choice: { ...item.choice, other: false } }] };
    expect(checkSurvey(one).map((x) => x.code)).toEqual(['few-options']);
  });
});

describe('접수39 교차 검토: 같은 질문 글 미리 막기', () => {
  it('두 문항의 질문 글이 같으면 만들기 전에 알려 줌(설문 만들기와 문항 고치기 화면 모두)', async () => {
    const { checkSurvey } = await import('../../src/forms/edit');
    const { issuesOf } = await import('../../src/app/screens/questions.logic');
    const t = {
      subject: '과학', title: '과학 설문', intro: '',
      items: [
        { id: 'a', competency: '가', write: { question: '열 단원에서 그 활동을 고른 이유를 써 주세요.' } },
        { id: 'b', competency: '나', write: { question: ' 열 단원에서  그 활동을 고른 이유를 써 주세요. ' } },
        { id: 'c', competency: '다', write: { question: '다른 질문입니다.' } },
      ],
    };
    expect(checkSurvey(t as never).filter((x) => x.code === 'duplicate-question').map((x) => x.itemId)).toEqual(['b']);
    expect(issuesOf(t as never).map((x) => x.key)).toEqual(['1.write']);
    t.items[1]!.write.question = '고친 질문입니다.';
    expect(checkSurvey(t as never)).toEqual([]);
    expect(issuesOf(t as never)).toEqual([]);
  });
});

describe('접수44: 활동 최대 2개 체크박스와 단원 0개 막기', () => {
  it('Google Forms API v1은 CHECKBOX로 만들고 질문에 2개까지 안내하며, Apps Script는 requireSelectAtMost(2)를 붙임', () => {
    const tpl = {
      subject: '과학',
      title: '과학 설문',
      intro: '',
      items: [
        {
          id: 'u1-q',
          competency: '탐구',
          group: '열과 우리 생활',
          choice: {
            question: '‘열과 우리 생활’ 단원에서 가장 기억에 남는 활동을 2개까지 골라 주세요.',
            multiple: true,
            maxSelect: 2,
            options: ['열평형 실험하기', '단열재 비교하기', '열화상 관찰하기'],
            other: true,
          },
          write: {
            question: '‘열과 우리 생활’ 단원에서 고른 활동(1~2개)을 고른 이유, 하면서 알게 되거나 생각이 바뀐 점, 그 뒤에 더 찾아보거나 해 본 것이 있으면 함께 써 주세요.',
          },
        },
      ],
    };
    const reqs = buildFormRequests(tpl as never);
    const choiceReq = reqs.batchBody.requests.find((r) => 'createItem' in r && 'questionItem' in r.createItem.item && 'choiceQuestion' in r.createItem.item.questionItem.question);
    const cq = choiceReq && 'createItem' in choiceReq && 'questionItem' in choiceReq.createItem.item && 'choiceQuestion' in choiceReq.createItem.item.questionItem.question
      ? choiceReq.createItem.item.questionItem.question.choiceQuestion
      : undefined;
    expect(cq?.type).toBe('CHECKBOX');
    expect(cq?.options).toHaveLength(4);
    const code = buildAppsScript(tpl as never);
    expect(code).toContain('\\"multiple\\":true');
    expect(code).toContain('\\"maxSelect\\":2');
    expect(code).toContain('FormApp.createCheckboxValidation().requireSelectAtMost(item.maxSelect)');
    expect(code).toContain('최대 ');
  });

  it('단원이 0개(items가 빈 배열)면 설문 만들기를 막음', async () => {
    const { creationBlocks } = await import('../../src/forms/edit');
    const empty = { subject: '과학', title: '과학 설문', intro: '', items: [] };
    expect(creationBlocks(empty as never)).toContain('단원을 하나 이상 골라 주세요.');
  });
});
