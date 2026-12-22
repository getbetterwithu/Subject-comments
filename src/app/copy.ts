/** 과목 세특 / 동아리 특기사항 탭별 화면 문구 표(한 곳에서 관리) */
import type { Tab } from '../types';

export interface ModeCopy {
  appName: string;
  tabName: string;
  recordShort: string;
  competency: string;
  cupTitle: string;
  titleLabel: string;
  defaultTitle: string;
  activityLabel: string;
  activityGroupLabel: string;
  activityEmptyHint: string;
  activityPlaceholder: string;
  pastRecord: string;
  pastRecordPlaceholder: string;
  tonePasteHelp: string;
  toneAnalyzedChip: (n: number) => string;
  toneRetryHint: string;
  toneEmptyGuide: string;
  todoUploadLoaded: string;
  todoCupPick: string;
  todoPairs: string;
  todoTone: string;
  todoExport: string;
  cupOrderLabel: string;
  saveFileName: string;
  saveWorkNoteSolo: string;
  /** 드라이브를 쓸 수 없을 때(구글 연결 ID 없음)의 saveWorkNoteSolo */
  saveWorkNoteFileOnly: string;
  driveTitleSuffix: string;
}

export const MODE_COPY: Record<Tab, ModeCopy> = {
  subj: {
    appName: '학생부 작업실',
    tabName: '세부능력 및 특기사항',
    recordShort: '세특',
    competency: '역량',
    cupTitle: '역량 순서 정하기',
    titleLabel: '과목명',
    defaultTitle: '과목',
    activityLabel: '수업 활동',
    activityGroupLabel: '참여한 수업 활동',
    activityEmptyHint: '발표·보고서·구술·인터뷰처럼 수업에서 한 활동을 입력해 주세요.',
    activityPlaceholder: '예: 모둠 발표',
    pastRecord: '예전에 작성한 세부능력 및 특기사항',
    pastRecordPlaceholder: '예전에 작성한 세부능력 및 특기사항을 붙여 넣어 주세요',
    tonePasteHelp: '엑셀·구글 시트에서 여러 칸을 끌어 복사해 붙여 넣으면 칸마다 예전에 작성한 세부능력 및 특기사항 하나로 나뉘어 들어갑니다.',
    toneAnalyzedChip: (n) => `예전에 작성한 세부능력 및 특기사항 ${n}편 분석`,
    toneRetryHint: '표현이 다르면 예전에 작성한 세부능력 및 특기사항을 고친 뒤 다시 분석해 주세요.',
    toneEmptyGuide: '예전에 작성한 세부능력 및 특기사항을 넣고 「표현 분석」을 누르면',
    todoUploadLoaded: '사용할 문항을 선택하고 수업 활동을 입력해 주세요',
    todoCupPick: '세특에 먼저 담고 싶은 역량 순으로 줄 세우세요',
    todoPairs: '두 문장 가운데 더 자연스럽게 읽히는 쪽을 고르세요',
    todoTone: '정한 표현을 확인하고 그대로 쓸지 다듬을지 정하세요',
    todoExport: '세특 초안을 엑셀로 내려받으세요',
    cupOrderLabel: '세특에 쓰는 역량 순서',
    saveFileName: '세특_작업.json',
    saveWorkNoteSolo: '작업과 만든 설문을 함께 보관합니다.',
    saveWorkNoteFileOnly: '작업과 만든 설문을 파일로 보관합니다.',
    driveTitleSuffix: '세특 작업',
  },
  club: {
    appName: '동아리 작업실',
    tabName: '동아리활동 특기사항',
    recordShort: '특기사항',
    competency: '활동 역량',
    cupTitle: '활동 역량 순서 정하기',
    titleLabel: '동아리명',
    defaultTitle: '동아리',
    activityLabel: '동아리 활동',
    activityGroupLabel: '참여한 동아리 활동',
    activityEmptyHint: '발표·기획·촬영·편집처럼 동아리에서 한 활동을 입력해 주세요.',
    activityPlaceholder: '예: 동아리 발표',
    pastRecord: '예전 특기사항',
    pastRecordPlaceholder: '예전에 쓴 특기사항을 붙여 넣어 주세요',
    tonePasteHelp: '엑셀·구글 시트에서 여러 칸을 끌어 복사해 붙여 넣으면 칸마다 예전 특기사항 하나로 나뉘어 들어갑니다.',
    toneAnalyzedChip: (n) => `예전 특기사항 ${n}편 분석`,
    toneRetryHint: '표현이 다르면 예전 특기사항을 고친 뒤 다시 분석해 주세요.',
    toneEmptyGuide: '예전 특기사항을 넣고 「표현 분석」을 누르면',
    todoUploadLoaded: '사용할 문항을 선택하고 동아리 활동을 입력해 주세요',
    todoCupPick: '특기사항에 먼저 담고 싶은 활동 역량 순으로 줄 세우세요',
    todoPairs: '두 문장 가운데 더 자연스럽게 읽히는 쪽을 고르세요',
    todoTone: '정한 표현을 확인하고 그대로 쓸지 다듬을지 정하세요',
    todoExport: '동아리 특기사항 초안을 엑셀로 내려받으세요',
    cupOrderLabel: '특기사항에 쓰는 활동 역량 순서',
    saveFileName: '동아리_특기사항_작업.json',
    saveWorkNoteSolo: '현재 동아리 작업을 파일이나 드라이브에 보관합니다.',
    saveWorkNoteFileOnly: '현재 동아리 작업을 파일로 보관합니다.',
    driveTitleSuffix: '동아리 특기사항 작업',
  },
};

export const copyOf = (t: Tab): ModeCopy => MODE_COPY[t];
