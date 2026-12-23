/**
 * 종합의견 작성기의 두 단계. 세특(src/app/steps.logic.ts의 FORM_STEPS·WRITE_STEPS)과 같은 모양으로 둔다.
 * 1단계: 설문 만들기 / 2단계: 종합의견 쓰기(응답 올리기부터). 응답 전에도 2단계는 「연습 반」(꾸민 응답)으로 해 볼 수 있다.
 * 단계 막대 그리기는 세특 router.ts가 함. 앱 종류에 따라 이 목록을 고르는 연결은 공통 화면 갈래가 합쳐진 뒤 넣는다.
 */
import type { HrScreenId } from '../types';

export interface HrStep {
  id: HrScreenId;
  /** 단계 막대에 보이는 짧은 이름 */
  label: string;
  /** 「지금 할 일」 줄 */
  headline: string;
}

/** 1단계: 설문 만들기 */
export const HR_FORM_STEPS: HrStep[] = [
  { id: 'hrClass', label: '학년·반', headline: '학년과 반을 정하세요' },
  { id: 'hrQuestions', label: '문항 고치기', headline: '학생들에게 보낼 생활 설문 문항을 다듬으세요' },
  { id: 'hrSurvey', label: '설문 만들기', headline: '다듬은 설문을 구글 설문으로 만들고 학생에게 주소를 보내세요' },
];

/** 2단계: 종합의견 쓰기 */
export const HR_WRITE_STEPS: HrStep[] = [
  { id: 'hrUpload', label: '응답 올리기', headline: '설문 응답을 올리고 이름 가림 결과를 확인하세요' },
  { id: 'hrRank', label: '생활역량 순서', headline: '생활역량 우선순위를 끌어 옮겨 정하세요' },
  { id: 'hrTone', label: '표현 정하기', headline: '두 문장 중 마음에 드는 쪽 10개를 고르세요' },
  { id: 'hrItems', label: '항목·메모', headline: '초안에 쓸 답을 고르세요' },
  { id: 'hrDrafts', label: '초안·내보내기', headline: '완성된 초안을 읽고 엑셀용 파일(CSV)로 내보내세요' },
];

export const HR_STEPS: HrStep[] = [...HR_FORM_STEPS, ...HR_WRITE_STEPS];

export type HrGroup = 'form' | 'write';

export function hrGroupOf(id: string): HrGroup | null {
  if (HR_FORM_STEPS.some((s) => s.id === id)) return 'form';
  if (HR_WRITE_STEPS.some((s) => s.id === id)) return 'write';
  return null;
}

export const isHrScreen = (id: string): id is HrScreenId => HR_STEPS.some((s) => s.id === id);
