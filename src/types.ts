/**
 * 앱 공통 타입(메인 소유). 화면을 맡은 대원은 자기 조각(「A 소유」「B 소유」 표시)만 고칩니다.
 * 저장되는 값은 모두 JSON으로 옮길 수 있어야 합니다(함수·Map·Set·Date 금지).
 */
import type { SheetTable, DetectedSurvey } from './survey/types';
import type { PolishChange, PolishFactSuspect } from './ai/tasks/polish';
import type { QualityIssue } from './rules/qualityRules';
import type { ToneDecision, TonePair, TonePick } from './ai/tasks/tone';
import type { TypoFix } from './rules/typo';
import type { SurveyItem, SurveyTemplate } from './forms/types';
import type { BankItem } from './curriculum/bank';
import type { Revision } from './curriculum/types';

export type Tab = 'subj' | 'club';

/** 설문 만들기: subject → questions → formMake. 세특 쓰기: upload → cup → pairs → toneCheck → work → export. tone·expr는 예전 저장본에만 있음 */
export type ScreenId = 'home' | 'start' | 'subject' | 'units' | 'questions' | 'formMake' | 'upload' | 'cup' | 'pairs' | 'toneCheck' | 'tone' | 'expr' | 'work' | 'export' | 'settings' | HrScreenId;

/** 행동특성 및 종합의견 작성기 화면(src/homeroom/steps.ts). 반 자료는 서버 반 파일에 있음 */
export type HrScreenId = 'hrClass' | 'hrQuestions' | 'hrSurvey' | 'hrUpload' | 'hrRank' | 'hrTone' | 'hrItems' | 'hrDrafts';

/** 단원에서 고른 수업 활동 하나. 설문 문항 하나가 됨 */
export interface ActivityPick {
  /** 그 활동을 묻는 문항의 id */
  id: string;
  name: string;
  /** 목록에 없어 선생님이 직접 적은 것 */
  own?: true;
}

/** 담은 단원 하나 */
export interface UnitPick {
  /** 단원의 id(src/curriculum) */
  id: string;
  /** 고른 활동. 비면 아직 담기지 않은 것. 활동을 고르기 전 방식으로 만든 설문에는 없음 */
  acts?: ActivityPick[];
  /** 예전 방식의 설문에만 있음: 고른 성취기준 부호 */
  codes?: string[];
  /** 예전 방식의 설문에만 있음: 한 줄로 적은 활동 */
  activity?: string;
}

/** 단원 고르기에서 정한 것. 선생님 화면에만 쓰고 구글 설문에는 보내지 않음 */
export interface FormUnits {
  grade?: 1 | 2 | 3;
  /** 담은 단원의 교육과정 개정 */
  revision?: Revision;
  picked: UnitPick[];
  /** 설문에 넣은 때의 모습. 없으면 아직 넣지 않음. key가 비면 기본 문항으로 시작한 것 */
  used?: {
    /** 설문에 들어 있는 단원과 활동. 문항을 빼면 함께 바뀜 */
    key: string;
    /** 미리 만든 문항(직접 적은 활동은 그 이름이 든 기본 문항) */
    source: BankItem[];
    /** 설문에 넣은 문항(되돌릴 때 씀) */
    items: SurveyItem[];
    /** AI가 만든 문항의 id → 그 활동 */
    made: Record<string, string>;
    /** 넣은 때 고른 것. 되돌릴 때 씀 */
    picked: UnitPick[];
    grade?: 1 | 2 | 3;
    revision?: Revision;
  };
}

/** 만들고 있거나 응답을 기다리는 설문 하나 */
export interface FormJob {
  id: string;
  /** 선생님이 고친 문항(기본판을 복사한 것) */
  template: SurveyTemplate;
  /** 처음 만든 시각(ISO) */
  createdAt: string;
  /** 고른 학년·단원·활동. 예전 저장본과 목록에 없는 과목에는 없음 */
  units?: FormUnits;
  /** 선생님 구글 계정에 만든 설문. 만들기 전에는 없음 */
  made?: { formId: string; editUrl: string; shareUrl: string; at: string };
}

/** 역량 후보 하나(키워드 전수조사 결과) */
export interface Competency {
  /** 후보 번호(1부터). 예전 저장본과 가짜 AI 후보에는 없음 */
  id?: number;
  /** 역량 이름. 예: 「인과관계로 생각하기」 */
  name: string;
  /** 6대 핵심역량 분류. 예: 「지식정보처리」 */
  core: string;
  /** 응답 속 예 한 줄 */
  example: string;
}

/* ───────── 1 설문 올리기 (A 소유) ───────── */
export interface SurveySlice {
  fileName: string;
  table: SheetTable;
  detected: DetectedSurvey;
  /** 초안 근거로 쓸 문항 번호 */
  useQuestions: number[];
  /** 같은 학번일 때 고른 응답(학번 → 시트 rows 위치). 없으면 마지막에 낸 응답 */
  dupPicks?: Record<string, number>;
  /** 과목명(과목 탭) 또는 동아리명(동아리 탭) */
  title: string;
  /** 「1·2학기 합산」(통년·공통과목) 여부. 켜면 1,500바이트, 끄면 한 학기 750바이트(학교급과 상관없음). 과목 탭만 */
  common: boolean;
  /** 1학기 세특(1·2학기 합산일 때 1,500에서 뺀 남은 분량 계산용, 선택) */
  firstSemester: string;
  /** 280: 학교급(교사가 화면에서 바꿈). 분량에는 영향을 주지 않음(분량은 common만 따름) */
  level?: 'middle' | 'high';
}

/* ───────── 2 역량 월드컵 (A 소유) ───────── */
export interface CupSlice {
  candidates: Competency[];
  /** 진행 중 대진 상태(화면이 정한 모양 그대로 저장) */
  play: unknown;
  /** 확정한 순서: candidates의 위치를 1위부터. 정하기 전에는 null */
  order: number[] | null;
  /** order 앞에서 몇 개를 세특에 쓰는지(나머지는 「쓰지 않음」). 없으면 전부 씀 */
  used?: number;
}

/* ───────── 3 말투 (B 소유) ───────── */
export interface ToneSlice {
  /** 예전 세특 여러 편 */
  samples: string[];
  /** 「다음」으로 넘어가 말투 살피기를 했는지 */
  used: boolean;
  /** 「건너뛰기」를 눌렀는지(단계 막대의 「건너뜀」 표시). 예전 저장본에는 없음 */
  skipped?: boolean;
}

/* ───────── 4 표현 월드컵 (B 소유) ───────── */
export interface VirtualStudent {
  /** 가상 이름 */
  name: string;
  /** 문항 번호 → 섞어 만든 답 */
  answers: Record<number, string>;
  /** 이 학생에게 보이는 역량 이름(역량 순서대로) */
  comps: string[];
}
export interface ExprSlice {
  students: VirtualStudent[];
  /** 진행 상태(화면이 정한 모양 그대로 저장) */
  play: unknown;
  /** 고른 문장 모음(가상 학생 순서 → 문장 순서). 초안에 원문 그대로 함께 감 */
  chosen: string[];
  /** 「더 다듬어볼게요」에 적은 요청 전부(오래된 것 → 최신). 뒤 문장·뒤 학생·초안으로 이어짐 */
  requests: string[];
}

/* ───────── 5 작업 표 (메인 소유) ───────── */
export type StudentStatus = '대기' | '초안' | '근거 부족' | '오류';

export interface CompEvidence {
  name: string;
  /** 왜 이 역량인지 한 줄 */
  reason: string;
  /** 근거 문항 번호 */
  questions: number[];
}
export interface ReviewIssue {
  /** 2 = 기재요령, 3 = 근거 대조 */
  stage: 2 | 3;
  /** 초안 속 문제 문구 */
  quote: string;
  /** 무엇이 문제인지 한 줄 */
  message: string;
  /** 기재요령 조항(2단계) */
  basis?: string;
  /** 지적 상태(교정 뒤 반영됐는지). 없으면 open으로 봄 */
  status?: 'open' | 'applied' | 'dismissed';
  /** 인용을 지금 초안에서 찾았는지. false면 인용구를 따로 보임 */
  quoteFound?: boolean;
}
/** 초안 수정 이력 종류: 처음 초안 · 다시 만들기 · 자동 수정 · 직접 수정 · 되돌리기 */
export type DraftHistoryKind = 'initial' | 'redo' | 'auto' | 'manual' | 'restore';
/** 초안 수정 이력 한 건(오래된 것 → 최신 순 저장, 화면에는 최신이 위) */
export interface DraftHistoryEntry {
  kind: DraftHistoryKind;
  /** 이 수정을 만든 요청·사유(없으면 빈 문자열) */
  request: string;
  /** 그 시점의 초안 전문 */
  draft: string;
  /** 기록 시각(ISO) */
  at: string;
}
export interface StudentWork {
  draft: string;
  status: StudentStatus;
  /** 근거가 있는 역량(역량 순서로 정렬됨) */
  comps: CompEvidence[];
  /** 초안에 쓴 역량 이름(역량 순서대로) */
  picked: string[];
  /** 2·3단계 검수 결과. 아직 안 했으면 null */
  review: ReviewIssue[] | null;
  /** review를 받았을 때의 초안(고친 뒤에는 검수가 낡았음을 알기 위해) */
  reviewedDraft: string;
  /** 「다시 만들기」 입력칸에 지금 적힌 지시 */
  instruction: string;
  /** 이 학생에게 준 「다시 만들기」 지시 전부(오래된 것 → 최신). 다시 만들 때마다 쌓여 함께 감 */
  instructions: string[];
  /** 마지막 오류 한 줄 */
  error: string;
  /** 「다시 만들기」 직전의 초안 하나(「되돌리기」용) */
  prevDraft?: string;
  /** 초안 수정 이력(오래된 것 → 최신). 예전 작업 파일에는 없음 */
  history?: DraftHistoryEntry[];
  /** 선생님이 「봤음」으로 표시함 */
  seen?: boolean;
  /** 초안 단계에서 다시 써도 남은 품질 사유·경고(근거 인용·말투·문장 품질·순위). 예전 작업 파일에는 없음 */
  draftWarnings?: string[];
  /** 교정 단계 기록(원문·교정본·바뀐 곳·남은 위반). 예전 작업 파일에는 없음 */
  polishMeta?: PolishMeta;
  /** 응답 오타를 고친 기록(초안에 쓰기 전). 예전 작업 파일에는 없음 */
  typoFixes?: TypoFix[];
  /** 이 학생이 참여한 수업 활동(Work.activities 가운데 체크한 것, 글자 그대로). 예전 작업 파일에는 없음 */
  activityChecks?: string[];
  /** 「모든 학생 공통」 활동 가운데 이 학생만 뺀 것(결석 등). 예전 작업 파일에는 없음 */
  activityOff?: string[];
  /** 초안을 만들 때의 앞 단계 기준 지문(쓴 문항·역량 순서·말투). 예전 작업 파일에는 없음 */
  basisKey?: string;
}

/** 교정 단계 기록(원문·교정본·바뀐 곳·남은 위반) */
export interface PolishMeta {
  /** 예전 저장본에만 있음(초안 전문 사본). 새로 만들 때는 쓰지 않고 바뀐 곳(changes)만 남김 */
  originalDraft?: string;
  /** 예전 저장본에만 있음(교정본 전문 사본) */
  polishedDraft?: string;
  applied: boolean;
  changes: PolishChange[];
  factSuspects: PolishFactSuspect[];
  qualityWarnings: QualityIssue[];
  remainingBlocks: string[];
  unresolved: string[];
  callsUsed: number;
  capped: boolean;
  /** 자동 수정 → 재검수를 돈 횟수(7-6). 예전 저장본에는 없음 */
  rounds?: number;
  /** 받아들인 자동 수정 하나하나(고치기 전·뒤 초안과 이유). 수정 이력에 함께 보임. 예전 저장본에는 없음 */
  fixLog?: FixStep[];
  /** 자동으로 고친 문장 수(처음 초안과 마지막 초안 비교, 7-9). 예전 저장본에는 없음 */
  autoFixed?: number;
}

/** 자동 수정 한 번(7-6) */
export interface FixStep {
  before: string;
  after: string;
  /** 이 수정으로 고치려던 지적 */
  reasons: string[];
  /** 이 수정에서 바뀐 곳(고치기 전·뒤 구절과 이유). 수정 이력의 사유로 보임 */
  changes?: PolishChange[];
}

/** 한 탭(과목 세특 또는 동아리 특기사항)의 작업 전체 */
export interface ToneWork {
 pairs: TonePair[]; seed: number; picks: TonePick[]; requests: string[];
 decision: ToneDecision | null; decidedKey: string; preview: string; confirmed: boolean; applied?: ToneDecision;
}

export interface Work {
  survey: SurveySlice | null;
  /** AI 전송 시 학번·이름 제외 */
  mask: boolean;
  cup: CupSlice | null;
  tone: ToneSlice;
  expr: ExprSlice | null;
  /** 문장 선택과 결정한 말투. 옛 저장본에는 없음 */
  pairs?: ToneWork;
  /** 말투 지침(말투 살피기 또는 표현 월드컵이 끝나면 채움). 초안 호출에 그대로 들어감 */
  styleGuide: string;
  /** 학생별 작업. 열쇠는 설문 표의 줄 번호(StudentResponse.row)를 글자로 */
  students: Record<string, StudentWork>;
  /** 작업 표에서 고른 학생(줄 번호) */
  selected: number | null;
  /** 수업 전체 활동 목록(발표·보고서 등, 선생님이 한 번 입력). 예전 작업 파일에는 없음 */
  activities?: string[];
  /** 「모든 학생 공통」으로 켠 활동(activities 가운데). 없으면 기본 목록 데이터의 공통 여부를 따름. 예전 작업 파일에는 없음 */
  commonActivities?: string[];
  /** 수업 활동 목록을 어느 과목(설문 제목) 응답으로 맞췄는지. 초안 만들기 직전 과목·활동 일치 검사에 씀. 예전 작업 파일에는 없음 */
  activitiesFor?: string;
  /** 48-10: 선생님이 「보통 낱말」로 확인한 말(사람 이름이 아님). 애매한 이름 후보로 가리지 않음. 예전 작업 파일에는 없음 */
  plainWords?: string[];
}

export interface AppState {
  /** 작업 파일 형식 표시 */
  app: 'seteuk-studio';
  /** 형식 버전 */
  version: 1;
  tab: Tab;
  screen: ScreenId;
  works: Record<Tab, Work>;
  /** 만들고 있거나 응답을 기다리는 설문(최신이 앞). 예전 작업 파일에는 없음 */
  forms?: FormJob[];
  /** 지금 고치고 있는 설문의 id */
  formId?: string | null;
  /** 마지막 자동 저장 시각(ISO) */
  savedAt: string | null;
}

/** 설정(키 제외). localStorage에 둠 */
export interface Settings {
  /** 「이 컴퓨터에 기억」 */
  remember: boolean;
  /** 초안·표현용 모델 */
  modelWrite: string;
  /** 키워드·검수용 모델 */
  modelLight: string;
  /** Gemini 키를 쓸 때의 모델(기본값 없음, 설정에서 직접 넣음) */
  geminiWrite: string;
  geminiLight: string;
  /** AI에 보낼 때 학번·이름 가리기. 모든 작업의 가림을 이 스위치 하나가 정함(Work.mask는 이 값을 따름) */
  maskDefault: boolean;
  /** 쓰지 않을 말(학교·행사 이름, 피하고 싶은 표현). 작업이 바뀌어도 남음. 예전 학교명·축제명 목록을 옮겨 받음 */
  avoidWords: string[];
}
