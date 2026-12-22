import type { AiCall } from '../verify/pipeline';
import { BackendError, ChoiceError, shutdownBackends, type AiId, type AiInfo, type AiStatus, type BackendAdapter } from '../../../skills/seteuk-studio/scripts/backends';

// 선생님이 구독해 쓰는 AI 프로그램과 이음. API 키는 받지 않음. AI 고르기는 세특과 하나(skills/seteuk-studio/scripts/backends의 AiChoice)를 같이 씀.

export { ChoiceError, isAiId, type AiId } from '../../../skills/seteuk-studio/scripts/backends';

export interface AiStatusView {
  chosen: AiId | null;
  chosenLabel: string | null;
  list: AiInfo[];
}

/** 서버가 쓰는 AI. 시험에서는 가짜로 바꿈 */
export interface AiLink {
  status(refresh?: boolean): Promise<AiStatusView>;
  choose(id: AiId): Promise<AiStatusView>;
  login(id: AiId): Promise<AiStatusView>;
  /** 고른 AI. 아직 없으면 null */
  current(): AiCall | null;
  close(): Promise<{ leftover: boolean }>;
}

/** 선생님에게 그대로 보여도 되는 실패 이유. stop이면 다른 학생도 부르지 않음 */
export function aiFailure(e: unknown): { message: string; stop: boolean } {
  if (!isBackendError(e)) return { message: 'AI가 답하지 않았습니다. 잠시 뒤 다시 만들어 주세요.', stop: false };
  if (e.noRetry) return { message: e.message, stop: true };
  if (e.code === 'not_logged_in') return { message: 'AI 로그인이 풀렸습니다. 설정에서 다시 로그인해 주세요.', stop: true };
  if (e.code === 'not_installed') return { message: 'AI 프로그램을 찾지 못했습니다. 설정에서 다시 확인해 주세요.', stop: true };
  if (e.code === 'timeout') return { message: 'AI가 정한 시간 안에 답하지 않았습니다. 다시 만들어 주세요.', stop: false };
  return { message: 'AI가 답을 내지 못했습니다. 잠시 뒤 다시 만들어 주세요.', stop: false };
}

/** 검증 시험을 통과한 모델 묶음(클로드는 Sonnet). 다른 회사는 그 프로그램의 기본 모델 */
const MODEL = 'light';

/** 세특과 같이 쓰는 AI 고르기(AiChoice) 가운데 여기서 쓰는 부분 */
export interface SharedChoice {
  status(refresh?: boolean): Promise<AiStatus>;
  choose(id: AiId): Promise<unknown>;
  login(id: AiId): Promise<void>;
  current(): BackendAdapter | null;
}

export function createAiLink(choice: SharedChoice): AiLink {
  const view = async (refresh = false): Promise<AiStatusView> => {
    const { chosen, list } = await choice.status(refresh);
    return { chosen, chosenLabel: list.find((x) => x.id === chosen)?.label ?? null, list };
  };
  return {
    status: view,
    choose: async (id) => {
      await choice.choose(id);
      return view();
    },
    login: async (id) => {
      await choice.login(id);
      return view();
    },
    current: () => {
      const adapter = choice.current();
      return adapter && ((req) => adapter.run({ model: MODEL, system: req.system, user: req.user, signal: req.signal }));
    },
    close: () => shutdownBackends(8000),
  };
}

/** 개발용 실행기(run.mjs)는 연결부를 따로 불러와 같은 오류라도 instanceof가 맞지 않을 수 있어 이름도 봄 */
const named = (e: unknown, name: string): boolean => typeof e === 'object' && e !== null && (e as { name?: unknown }).name === name;
const isBackendError = (e: unknown): e is BackendError => e instanceof BackendError || named(e, 'BackendError');
export const isChoiceError = (e: unknown): e is ChoiceError => e instanceof ChoiceError || named(e, 'ChoiceError');
