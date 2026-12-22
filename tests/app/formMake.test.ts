import { bootScript } from '../../skills/seteuk-studio/scripts/serve';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FormJob } from '../../src/types';
import type { FetchLike, SurveyTemplate } from '../../src/forms';
import { emptyState, setInitial, setMemoryOnly, state } from '../../src/app/store';
import { DriveError, LOGIN_FAILED } from '../../src/drive';
import { createGate, readConnectSrc, renderFormMake, type FormMakeEnv, type PageFacts } from '../../src/app/screens/formMake';

const TOKEN = 'test-token';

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
    ],
  };
}

const openPage: PageFacts = {
  protocol: 'https:',
  hostname: 'app.example',
  origin: 'https://app.example',
  pathname: '/',
  redirectUri: '',
  clientIdPresent: true,
  connectSrc: null,
};

function seed(made?: FormJob['made']): void {
  const next = emptyState();
  next.forms = [{ id: 'job-1', template: sample(), createdAt: '2026-12-21T00:00:00.000Z', ...(made ? { made } : {}) }];
  next.formId = 'job-1';
  setInitial(next);
}

function okFetch(calls: string[]): FetchLike {
  return async (url, init) => {
    calls.push(url);
    expect(init?.headers?.Authorization).toBe(`Bearer ${TOKEN}`);
    if (url.includes(':batchUpdate') || url.includes(':setPublishSettings')) return { ok: true, status: 200, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ formId: 'form-1', responderUri: 'https://docs.google.com/forms/d/form-1/viewform' }) };
  };
}

function mount(env: FormMakeEnv = {}): HTMLElement {
  const root = document.createElement('div');
  document.body.append(root);
  renderFormMake(root, { hasToken: () => false, openQuestions: () => undefined, page: openPage, ...env });
  return root;
}

beforeEach(() => {
  setMemoryOnly(true);
  document.body.innerHTML = '';
  document.head.querySelectorAll('meta[http-equiv="Content-Security-Policy"]').forEach((node) => node.remove());
});

afterEach(() => {
  setMemoryOnly(false);
});

describe('만들기 가능 여부', () => {
  it('스킬이 실제로 거는 접속 정책이면 4780 화면에서 설문을 만들 수 있다', () => {
    const policy = /connect-src ([^";]+)/.exec(bootScript())![1]!;
    const gate = createGate({
      protocol: 'http:', hostname: '127.0.0.1', origin: 'http://127.0.0.1:4780', pathname: '/',
      redirectUri: '', clientIdPresent: true, connectSrc: [policy],
    });
    expect(gate).toMatchObject({ canCreate: true, reason: '' });
  });

  it('접속 정책에 구글 설문이 빠져 있으면 4780 화면에서도 만들기를 막고, 로그인 창 이동은 막지 않는다', () => {
    const gate = createGate({
      protocol: 'http:',
      hostname: '127.0.0.1',
      origin: 'http://127.0.0.1:4780',
      pathname: '/',
      redirectUri: '',
      clientIdPresent: true,
      connectSrc: ["https://127.0.0.1 'self'"],
    });
    expect(gate.canCreate).toBe(false);
    expect(gate.loginNavBlocked).toBe(false);
    expect(gate.redirectUri).toBe('http://127.0.0.1:4780/');
    const index = createGate({
      protocol: 'http:',
      hostname: '127.0.0.1',
      origin: 'http://127.0.0.1:4780',
      pathname: '/index.html',
      redirectUri: '',
      clientIdPresent: true,
      connectSrc: ["https://127.0.0.1 'self'"],
    });
    expect(index.redirectUri).toBe('http://127.0.0.1:4780/index.html');
  });

  it('빌드 화면의 접속 목록에도 구글 설문이 없으면 만들지 못한다', () => {
    const gate = createGate({
      ...openPage,
      connectSrc: ['https://api.anthropic.com https://generativelanguage.googleapis.com https://sheets.googleapis.com'],
    });
    expect(gate.canCreate).toBe(false);
  });

  it('접속 정책이 없으면 https 화면에서는 만들 수 있다', () => {
    expect(createGate(openPage).canCreate).toBe(true);
    expect(createGate({ ...openPage, protocol: 'file:', hostname: '', origin: 'null', connectSrc: null }).canCreate).toBe(false);
  });

  it('메타 정책에서 connect-src만 읽는다', () => {
    const meta = document.createElement('meta');
    meta.httpEquiv = 'Content-Security-Policy';
    meta.content = "connect-src https://127.0.0.1 'self'";
    document.head.append(meta);
    expect(readConnectSrc()).toEqual(["https://127.0.0.1 'self'"]);
  });
});

describe('설문 만들기 화면', () => {
  it('고친 설문이 없으면 만들지 않는다', () => {
    setInitial(emptyState());
    const root = mount();
    expect(root.textContent).toContain('고친 설문이 없습니다');
    expect((root.querySelector('#fm-create') as HTMLButtonElement).disabled).toBe(true);
  });

  it('만들기 전에 계정과 내용만 보이고, 지어낸 이름·시간·답의 예는 없다', () => {
    seed();
    const root = mount();
    expect(root.textContent).toContain('그때 고른 계정');
    expect(root.textContent).toContain('과학 수업 돌아보기');
    expect(root.textContent).toContain('학번 · 이름 · 고르기 1개 · 쓰기 1개');
    expect(root.textContent).toContain('실험에서 무엇을 주로 했나요');
    expect(root.textContent).not.toContain('김선생님');
    expect(root.textContent).not.toContain('예상 응답');
    expect(root.textContent).not.toContain('온도가 올라갈 때 기포가 늘었다');
    expect(root.textContent).not.toContain('관찰한 사실을 한 가지만');
    expect(root.textContent).toContain('function createSurvey');
  });

  it('제목을 고치면 설문에 반영하고, 비우면 구글에 보내지 않는다', async () => {
    seed();
    const calls: string[] = [];
    const requestToken = vi.fn(async () => ({ accessToken: TOKEN }));
    const root = mount({ requestToken, fetchImpl: okFetch(calls) });
    const input = root.querySelector('#fm-title') as HTMLInputElement;
    input.value = '고친 제목';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(state().forms?.[0]?.template.title).toBe('고친 제목');
    input.value = '   ';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    (root.querySelector('#fm-create') as HTMLButtonElement).click();
    await Promise.resolve();
    expect(calls).toEqual([]);
    expect(requestToken).not.toHaveBeenCalled();
    expect(root.textContent).toContain('설문 제목이 비어 있습니다');
  });

  it('단추를 누르기 전에는 만들지 않고, 만드는 중에는 단추를 끄며 made를 저장한다', async () => {
    seed();
    const calls: string[] = [];
    let release: (value: { accessToken: string }) => void = () => undefined;
    const requestToken = vi.fn(() => new Promise<{ accessToken: string }>((resolve) => {
      release = resolve;
    }));
    const root = mount({ requestToken, fetchImpl: okFetch(calls), now: () => '2026-12-21T03:00:00.000Z', copy: async () => undefined });
    expect(calls).toEqual([]);
    const first = root.querySelector('#fm-create') as HTMLButtonElement;
    first.click();
    const busy = root.querySelector('#fm-create') as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    expect(busy.textContent).toBe('설문을 만드는 중');
    expect(calls).toEqual([]);
    busy.click();
    release({ accessToken: TOKEN });
    await vi.waitFor(() => expect(state().forms?.[0]?.made?.shareUrl).toBe('https://docs.google.com/forms/d/form-1/viewform'));
    const made = state().forms?.[0]?.made;
    expect(made).toMatchObject({
      formId: 'form-1',
      editUrl: 'https://docs.google.com/forms/d/form-1/edit',
      shareUrl: 'https://docs.google.com/forms/d/form-1/viewform',
      at: '2026-12-21T03:00:00.000Z',
    });
    expect(requestToken).toHaveBeenCalledTimes(1);
    expect(calls.some((url) => url.startsWith('https://forms.googleapis.com/'))).toBe(true);
    expect(root.textContent).not.toContain(TOKEN);
    expect(root.textContent).toContain('학생에게 보낼 주소');
    expect(root.textContent).toContain('주소 복사');
    expect(root.textContent).toContain('설문 수정 바로가기');
    expect(root.textContent).toContain('학생 응답 바로가기');
    expect((root.querySelector('#fm-responses') as HTMLAnchorElement).href).toBe('https://docs.google.com/forms/d/form-1/edit#responses');
    expect(root.textContent).toContain('응답 다운로드(.csv)');
    expect(root.textContent).toContain('Sheets에 연결');
    expect(root.textContent).toContain('파일');
    expect(root.textContent).toContain('다운로드');
    expect(root.textContent).toContain('설문 결과 파일 선택');
    expect((root.querySelector('#fm-edit') as HTMLAnchorElement).href).toBe('https://docs.google.com/forms/d/form-1/edit');
  });

  it('이미 만든 설문은 테두리 단추로 낮아지고, 한 번 더 묻기 전에는 다시 만들지 않으며 안내·단계 이름을 지킨다', async () => {
    seed({ formId: 'old', editUrl: 'https://docs.google.com/forms/d/old/edit', shareUrl: 'https://docs.google.com/forms/d/old/viewform', at: '2026-12-21T01:00:00.000Z' });
    const calls: string[] = [];
    const requestToken = vi.fn(async () => ({ accessToken: TOKEN }));
    const root = mount({ requestToken, fetchImpl: okFetch(calls), now: () => '2026-12-21T04:00:00.000Z' });
    const button = root.querySelector('#fm-create') as HTMLButtonElement;
    expect(button.textContent).toBe('내 구글 계정에 설문 다시 만들기');
    expect(button.classList.contains('primary')).toBe(false);
    expect(button.classList.contains('btn')).toBe(true);
    expect(root.querySelector('#fm-school-note')?.textContent).toContain('학교 계정으로 만들었다면');
    expect(root.querySelector('#fm-school-note')?.textContent).toContain('게시됨');
    expect(root.textContent).toContain('「응답 올리기」 화면에서');
    expect(root.textContent).not.toContain('설문 올리기');
    button.click();
    expect(button.textContent).toBe('한 번 더 누르면 새 설문이 하나 더 생기고 앞 설문은 그대로 남습니다');
    expect(requestToken).not.toHaveBeenCalled();
    button.click();
    await vi.waitFor(() => expect(state().forms?.[0]?.made?.at).toBe('2026-12-21T04:00:00.000Z'));
    expect(requestToken).toHaveBeenCalledTimes(1);
  });

  it('주소 복사 단추는 학생 주소만 복사한다', async () => {
    seed();
    const calls: string[] = [];
    const copy = vi.fn(async () => undefined);
    const root = mount({ requestToken: async () => ({ accessToken: TOKEN }), fetchImpl: okFetch(calls), copy });
    (root.querySelector('#fm-create') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(root.querySelector('#fm-copy-url')).toBeTruthy());
    (root.querySelector('#fm-copy-url') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(copy).toHaveBeenCalledWith('https://docs.google.com/forms/d/form-1/viewform'));
    // 알림은 누른 단추 바로 옆에 뜸(화면 맨 위나 다른 칸이 아님)
    await vi.waitFor(() => expect((root.querySelector('#fm-copy-url') as HTMLElement).nextElementSibling?.textContent).toBe('주소를 복사했습니다.'));
    expect(root.querySelector('#fm-status')?.textContent ?? '').not.toContain('복사');
  });

  it('만든 뒤 칸: 응답·수정 바로가기는 같은 단추 모양으로 나란히, 크게 보기·그림으로 저장은 QR 옆에 작게', () => {
    seed({ formId: 'gf7', editUrl: 'https://docs.google.com/forms/d/gf7/edit', shareUrl: 'https://docs.google.com/forms/d/e/abc/viewform', at: '2026-12-21T01:00:00.000Z' });
    const root = mount({});
    const go = root.querySelector('.fm-go')!;
    expect([...go.querySelectorAll('a.btn')].map((a) => a.textContent)).toEqual(['학생 응답 바로가기', '설문 수정 바로가기']);
    expect((go.querySelector('#fm-responses') as HTMLAnchorElement).href).toBe('https://docs.google.com/forms/d/gf7/edit#responses');
    const side = root.querySelector('.fm-qr-side')!;
    expect(side.querySelector('.qr-paper svg.qr-svg')).not.toBeNull();
    expect([...side.querySelectorAll('button.btn.sm')].map((b) => b.textContent)).toEqual(['크게 보기', '그림으로 저장']);
    expect(root.textContent).toContain('샘플 과학 응답');
    expect(root.textContent).not.toContain('지어낸');
  });

  it('문항만 만들어지고 게시가 실패하면 고칠 주소를 보이고 made는 저장하지 않는다', async () => {
    seed();
    const fetchImpl: FetchLike = async (url) => {
      if (url.includes(':batchUpdate')) return { ok: false, status: 500, json: async () => ({}) };
      if (url.includes('fields=')) return { ok: true, status: 200, json: async () => ({ items: [] }) };
      return { ok: true, status: 200, json: async () => ({ formId: 'form-9', responderUri: 'https://docs.google.com/forms/d/form-9/viewform' }) };
    };
    const root = mount({ requestToken: async () => ({ accessToken: TOKEN }), fetchImpl });
    (root.querySelector('#fm-create') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(root.textContent).toContain('https://docs.google.com/forms/d/form-9/edit'));
    expect(state().forms?.[0]?.made).toBeUndefined();
    expect(root.textContent).not.toContain(TOKEN);
  });

  it('접속이 막힌 화면에서는 만들기 단추를 끄고 붙여 넣기 글을 보여 준다', () => {
    seed();
    const requestToken = vi.fn(async () => ({ accessToken: TOKEN }));
    const root = mount({
      requestToken,
      page: {
        protocol: 'http:',
        hostname: '127.0.0.1',
        origin: 'http://127.0.0.1:4780',
        pathname: '/',
        redirectUri: '',
        clientIdPresent: true,
        connectSrc: ["https://127.0.0.1 'self'"],
      },
    });
    const button = root.querySelector('#fm-create') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(root.textContent).toContain('로그인 창이 떠도 앱이 설문을 만들지 못합니다');
    expect(root.textContent).toContain('function createSurvey');
    button.click();
    expect(requestToken).not.toHaveBeenCalled();
  });

  it('로그인을 기다리는 동안 안내를 보이고, 시간이 지나면 「설문은 만들어지지 않았습니다」를 보임', async () => {
    seed();
    let rejectLogin!: (e: Error) => void;
    const requestToken = vi.fn(() => new Promise<{ accessToken: string }>((_, reject) => {
      rejectLogin = reject;
    }));
    const root = mount({ requestToken });
    (root.querySelector('#fm-create') as HTMLButtonElement).click();
    expect(root.querySelector('#fm-login-wait')?.textContent).toContain('계정을 고르고');
    expect(root.querySelector('#fm-login-wait')?.textContent).toContain('계속');
    expect(root.querySelector('#fm-login-wait')?.textContent).toContain('이 창을 닫지 마세요');

    rejectLogin(new DriveError('timeout', LOGIN_FAILED));
    await vi.waitFor(() => expect(root.querySelector('[role="alert"]')?.textContent).toContain('설문은 만들어지지 않았습니다'));
    expect(root.querySelector('#fm-login-wait')).toBeNull();
    expect(state().forms?.[0]?.made).toBeUndefined();
  });
});
