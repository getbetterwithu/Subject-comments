/**
 * 구글 설문 만들기(Forms API v1, fetch만 씀). 실제 호출은 하지 않고, 받은 fetch로만 보냄.
 * 순서: 응답을 받지 않는 빈 설문 → 학번·이름·문항 → 게시(응답 받기).
 * 문항을 넣다 실패하면 제목만 있는 설문이 드라이브에 남는다. 게시를 켜다 실패하면 문항은 있으나 응답이 안 들어온다.
 * 답의 예·선생님 메모는 학생 설문에 넣지 않음.
 */
import { creationBlocks } from './edit';
import { FormError, type PartialForm } from './errors';
import { hasChoice, type SurveyItem, type SurveyTemplate } from './types';

export const FORMS_API = 'https://forms.googleapis.com/v1/forms';
export const STUDENT_ID_TITLE = '학번';
export const STUDENT_NAME_TITLE = '이름';

export type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export interface FormRequests {
  /** POST. 응답을 아직 받지 않는 빈 설문 */
  createUrl: string;
  createBody: { info: { title: string; documentTitle: string } };
  /** formId를 받은 뒤 문항을 넣는 본문. 위치는 모두 0이고, 맨 앞 문항이 요청의 맨 뒤 */
  batchBody: { requests: FormBatchRequest[] };
  publishBody: {
    publishSettings: { publishState: { isPublished: true; isAcceptingResponses: true } };
    updateMask: 'publishState';
  };
  batchUrl(formId: string): string;
  publishUrl(formId: string): string;
  /** 실패 뒤 문항이 몇 개인지 보는 주소 */
  readUrl(formId: string): string;
}

export interface CreatedForm {
  formId: string;
  editUrl: string;
  responderUrl: string;
  published: true;
}

interface ChoiceRequest {
  createItem: {
    item: {
      title: string;
      questionItem: {
        question: {
          required: false;
          choiceQuestion: {
            type: 'RADIO' | 'CHECKBOX';
            options: ({ value: string } | { isOther: true })[];
            shuffle: false;
          };
        };
      };
    };
    location: { index: 0 };
  };
}

interface TextRequest {
  createItem: {
    item: {
      title: string;
      description?: string;
      questionItem: {
        question: {
          required: boolean;
          textQuestion: { paragraph: boolean };
        };
      };
    };
    location: { index: 0 };
  };
}

interface InfoRequest {
  updateFormInfo: {
    info: { description: string };
    updateMask: 'description';
  };
}

interface HeaderRequest {
  createItem: { item: { title: string; textItem: Record<string, never> }; location: { index: 0 } };
}

export type FormBatchRequest = InfoRequest | ChoiceRequest | TextRequest | HeaderRequest;

/** 고르기 없는 단원 서술형 문항 아래에 작게 보일 떠올릴 활동. 고르기가 있으면 보기가 곧 활동이라 붙이지 않음 */
export function activityNote(item: Pick<SurveyItem, 'activities' | 'choice'>): string {
  if (hasChoice(item)) return '';
  const names = (item.activities ?? []).map((a) => a.trim()).filter(Boolean);
  return names.length ? `떠올릴 활동: ${names.join(', ')}` : '';
}

export function editUrlOf(formId: string): string {
  return `https://docs.google.com/forms/d/${encodeURIComponent(formId)}/edit`;
}

export function responderUrlOf(formId: string): string {
  return `https://docs.google.com/forms/d/${encodeURIComponent(formId)}/viewform`;
}

function textRequest(title: string, paragraph: boolean, required: boolean, description = ''): TextRequest {
  return {
    createItem: {
      item: {
        title,
        ...(description ? { description } : {}),
        questionItem: { question: { required, textQuestion: { paragraph } } },
      },
      location: { index: 0 },
    },
  };
}

function choiceRequest(choice: NonNullable<SurveyItem['choice']>): ChoiceRequest {
  return {
    createItem: {
      item: {
        title: choice.question.trim(),
        questionItem: {
          question: {
            required: false,
            choiceQuestion: {
              type: choice.multiple ? 'CHECKBOX' : 'RADIO',
              options: [
                ...choice.options.map((value) => ({ value: value.trim() })).filter((o) => o.value !== ''),
                ...(choice.other ? [{ isOther: true as const }] : []),
              ],
              shuffle: false,
            },
          },
        },
      },
      location: { index: 0 },
    },
  };
}

/**
 * 학번·이름 다음에, 문항마다 쓰기(장문)를 넣는 요청. 고르기 질문이 있는 문항은 그 앞에 고르기(하나면 RADIO, 여러 개면 CHECKBOX, other면 기타 칸)를 넣는다.
 * 참고: Google Forms API v1의 ChoiceQuestion은 type·options·shuffle만 지원해 「최대 N개 선택」 검증(requireSelectAtMost)은 설정할 수 없으므로 질문 글로만 안내한다.
 * 묶음 제목(group)이 있으면 그 문항 앞에 제목만 있는 칸을 넣는다.
 * 단원 문항에 떠올릴 활동이 있으면 쓰기 문항의 설명으로 작게 보인다.
 * 빈 설문은 맨 앞(위치 0)에 끼워 넣는 것만 문서와 예시가 같다.
 * 요청은 적힌 순서대로 적용되므로, 화면에 보일 순서의 역으로 넣어 학번이 맨 위에 오게 한다.
 */
export function buildFormRequests(template: SurveyTemplate): FormRequests {
  const title = template.title.trim();
  const visible: FormBatchRequest[] = [
    textRequest(STUDENT_ID_TITLE, false, true),
    textRequest(STUDENT_NAME_TITLE, false, true),
  ];
  for (const item of template.items) {
    if (item.group?.trim()) visible.push({ createItem: { item: { title: item.group.trim(), textItem: {} }, location: { index: 0 } } });
    if (hasChoice(item)) visible.push(choiceRequest(item.choice));
    visible.push(textRequest(item.write.question.trim(), true, false, activityNote(item)));
  }
  const requests: FormBatchRequest[] = [];
  if (template.intro.trim() !== '') {
    requests.push({ updateFormInfo: { info: { description: template.intro }, updateMask: 'description' } });
  }
  requests.push(...visible.reverse());
  return {
    createUrl: `${FORMS_API}?unpublished=true`,
    createBody: { info: { title, documentTitle: title } },
    batchBody: { requests },
    publishBody: {
      publishSettings: { publishState: { isPublished: true, isAcceptingResponses: true } },
      updateMask: 'publishState',
    },
    batchUrl: (formId) => `${FORMS_API}/${encodeURIComponent(formId)}:batchUpdate`,
    publishUrl: (formId) => `${FORMS_API}/${encodeURIComponent(formId)}:setPublishSettings`,
    readUrl: (formId) => `${FORMS_API}/${encodeURIComponent(formId)}?fields=${encodeURIComponent('items(itemId)')}`,
  };
}

interface GoogleErrorBody {
  error?: {
    status?: string;
    message?: string;
    errors?: { reason?: string }[];
  };
}

function apiOff(body: GoogleErrorBody | null): boolean {
  const status = body?.error?.status ?? '';
  const message = body?.error?.message ?? '';
  const reason = (body?.error?.errors ?? []).some((e) => e.reason === 'accessNotConfigured' || e.reason === 'serviceDisabled');
  return status === 'SERVICE_DISABLED' || reason || /has not been used|it is disabled|API has not been used/i.test(message);
}

function failMessage(status: number, body: GoogleErrorBody | null): { kind: FormError['kind']; message: string } {
  if (status === 401) return { kind: 'auth', message: '구글 로그인이 끝났습니다. 다시 로그인한 뒤 설문을 만들어 주세요.' };
  if (status === 403 && apiOff(body)) {
    return {
      kind: 'api-disabled',
      message: '지금은 구글 설문 자동 만들기를 쓸 수 없습니다. 잠시 뒤 다시 만들어 보고, 계속 안 되면 같은 화면의 「앱에서 만들지 못할 때」에서 「Apps Script 글 복사」로 만들어 주세요.',
    };
  }
  if (status === 403) {
    return {
      kind: 'forbidden',
      message: '설문을 만들 권한이 없습니다. 다시 로그인해 주세요. 이 앱은 자기가 만들거나 연 파일만 다룰 수 있습니다. 그래도 안 되면 붙여 넣기용 Apps Script로 만들어 주세요.',
    };
  }
  if (status === 404) return { kind: 'notFound', message: '만든 설문을 다시 찾지 못했습니다.' };
  if (status === 400) return { kind: 'unknown', message: '설문 내용이 구글 형식에 맞지 않습니다. 제목, 질문, 보기를 확인한 뒤 다시 만들어 주세요.' };
  if (status === 429) return { kind: 'unknown', message: '구글이 요청을 잠시 막았습니다. 조금 뒤에 다시 만들어 주세요.' };
  if (status >= 500) return { kind: 'unknown', message: '구글 쪽 문제로 설문을 만들지 못했습니다. 조금 뒤에 다시 하거나, 붙여 넣기용 Apps Script로 만들어 주세요.' };
  return { kind: 'unknown', message: `설문을 만들지 못했습니다(${status}). 조금 뒤에 다시 하거나, 붙여 넣기용 Apps Script로 만들어 주세요.` };
}

function partialNote(partial: PartialForm): string {
  const count = partial.itemCount === undefined
    ? ''
    : partial.phase === 'title-only'
      ? ` 확인해 보니 들어간 칸이 ${partial.itemCount}개입니다.`
      : ` 학번·이름을 포함해 넣은 칸은 ${partial.itemCount}개입니다.`;
  if (partial.phase === 'title-only') {
    return `설문 제목만 만들어졌고 문항은 들어가지 않았습니다. 학생에게는 아직 열려 있지 않습니다.${count} 이 주소에서 확인한 뒤, 쓸 내용이 없으면 드라이브에서 지워 주세요. ${partial.editUrl}`;
  }
  return `문항은 들어갔지만 아직 응답을 받지 않습니다.${count} 이 주소에서 설문을 연 뒤 게시(응답 받기)를 켜 주세요. ${partial.editUrl}`;
}

async function post(fetchImpl: FetchLike, token: string, url: string, body: unknown): Promise<{ status: number; json: unknown }> {
  let res: Awaited<ReturnType<FetchLike>>;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new FormError('network', '구글에 연결하지 못했습니다. 인터넷을 확인한 뒤 다시 만들어 주세요.');
  }
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  if (!res.ok) {
    const explained = failMessage(res.status, json as GoogleErrorBody | null);
    throw new FormError(explained.kind, explained.message, { status: res.status });
  }
  return { status: res.status, json };
}

async function countItems(fetchImpl: FetchLike, token: string, url: string): Promise<number | undefined> {
  try {
    const res = await fetchImpl(url, { method: 'GET', headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return undefined;
    const json = await res.json() as { items?: unknown[] };
    return Array.isArray(json.items) ? json.items.length : 0;
  } catch {
    return undefined;
  }
}

/**
 * 접근 토큰과 fetch로 설문을 만듦.
 * 질문·보기가 비어 있으면 구글에 보내지 않음.
 * 도중에 실패하면 FormError.partial에 이미 생긴 설문을 담음.
 */
export async function createGoogleForm(
  template: SurveyTemplate,
  accessToken: string,
  fetchImpl: FetchLike,
): Promise<CreatedForm> {
  const blocks = creationBlocks(template);
  if (blocks.length > 0) throw new FormError('invalid', blocks.join('\n'));
  const plan = buildFormRequests(template);
  let created: { formId?: string; responderUri?: string };
  try {
    const res = await post(fetchImpl, accessToken, plan.createUrl, plan.createBody);
    created = (res.json ?? {}) as { formId?: string; responderUri?: string };
  } catch (e) {
    if (e instanceof FormError && e.kind === 'network') {
      throw new FormError('network', `${e.message} 설문은 만들어지지 않았습니다.`);
    }
    throw e;
  }
  const formId = created.formId?.trim() ?? '';
  if (!formId) throw new FormError('unknown', '구글이 설문 번호를 돌려주지 않았습니다. 드라이브에 빈 설문이 생겼는지 확인해 주세요.');
  const partialBase = {
    formId,
    editUrl: editUrlOf(formId),
    responderUrl: created.responderUri || responderUrlOf(formId),
  };

  try {
    await post(fetchImpl, accessToken, plan.batchUrl(formId), plan.batchBody);
  } catch (e) {
    const itemCount = await countItems(fetchImpl, accessToken, plan.readUrl(formId));
    const partial: PartialForm = { ...partialBase, phase: 'title-only', ...(itemCount === undefined ? {} : { itemCount }) };
    const reason = e instanceof FormError ? e.message : '문항을 넣지 못했습니다.';
    const status = e instanceof FormError ? e.status : undefined;
    throw new FormError('partial', `${reason} ${partialNote(partial)}`, { status, partial });
  }

  try {
    await post(fetchImpl, accessToken, plan.publishUrl(formId), plan.publishBody);
  } catch (e) {
    const partial: PartialForm = {
      ...partialBase,
      phase: 'items-unpublished',
      itemCount: plan.batchBody.requests.filter((r) => 'createItem' in r).length,
    };
    const reason = e instanceof FormError ? e.message : '응답 받기를 켜지 못했습니다.';
    const status = e instanceof FormError ? e.status : undefined;
    throw new FormError('partial', `${reason} ${partialNote(partial)}`, { status, partial });
  }

  return { formId, editUrl: partialBase.editUrl, responderUrl: partialBase.responderUrl, published: true };
}
