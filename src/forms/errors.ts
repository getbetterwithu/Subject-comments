/** 설문 만들기가 중간에 멈췄을 때, 이미 생긴 구글 설문 */
export interface PartialForm {
  formId: string;
  /** 선생님이 열어 확인하는 주소 */
  editUrl: string;
  /** 학생에게 주는 주소. 게시를 끝내기 전에는 응답이 들어가지 않을 수 있음 */
  responderUrl?: string;
  /**
   * title-only: 제목만 있고 문항 넣기에 실패.
   * items-unpublished: 문항은 들어갔으나 응답 받기를 켜지 못함.
   */
  phase: 'title-only' | 'items-unpublished';
  /** 확인한 문항 수. 확인하지 못했으면 없음 */
  itemCount?: number;
}

export type FormErrorKind =
  /** 제목·질문·보기가 비어 있어 구글에 보내지 않음 */
  | 'invalid'
  /** 연결 실패 */
  | 'network'
  /** 로그인 만료(401) */
  | 'auth'
  /** 권한 없음(403). API가 꺼진 경우는 api-disabled */
  | 'forbidden'
  /** 클라우드 프로젝트에서 Forms API가 꺼짐 */
  | 'api-disabled'
  /** 만든 설문을 다시 찾지 못함 */
  | 'notFound'
  /** 설문이 일부만 만들어짐. partial을 볼 것 */
  | 'partial'
  | 'unknown';

/** 선생님에게 그대로 보여도 되는 말. 접근 토큰은 담지 않음 */
export class FormError extends Error {
  readonly kind: FormErrorKind;
  readonly status?: number;
  readonly partial?: PartialForm;
  constructor(kind: FormErrorKind, message: string, extra?: { status?: number; partial?: PartialForm }) {
    super(message);
    this.name = 'FormError';
    this.kind = kind;
    if (extra?.status !== undefined) this.status = extra.status;
    if (extra?.partial) this.partial = extra.partial;
  }
}
