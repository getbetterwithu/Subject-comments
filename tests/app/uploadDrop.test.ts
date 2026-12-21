// 설문 끌어다 놓기: 화면 어디에 놓아도 앱을 벗어나지 않음, 놓는 자리 안내, 잘못된 형식·여러 파일 안내,
// 설문이 있을 때 교체(초안이 있으면 「초안 지우고 다른 파일」 확인), 과목·동아리 탭 같음. 합성 자료만 씀.
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import * as XLSX from 'xlsx';
import '../../src/app/screens/upload';
import '../../src/app/screens/cup';
import { mountShell, show, setTab } from '../../src/app/router';
import { state, replaceState, emptyState, clearAll, update, student } from '../../src/app/store';
import { setMock } from '../../src/app/ai';
import { setMockDelay } from '../../src/app/mockAi';
import { BAD_FILE_MESSAGE } from '../../src/app/screens/upload';

function xlsxFile(name: string, who = '학생가'): File {
  const aoa = [
    ['학번', '이름', '기억에 남는 활동은?'],
    ['10101', who, '철이 녹스는 산화 반응을 실험으로 관찰하고 원리를 정리함'],
    ['10102', '학생나', '자석 주위 철가루로 자기장 모양을 그려 보았음'],
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '설문');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new File([buf], name);
}

/** jsdom에는 DragEvent가 없어 Event에 dataTransfer를 붙여 보냄 */
function fire(type: string, target: EventTarget, files: File[] = [], types: string[] = ['Files']): Event {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'dataTransfer', { value: { files, types, dropEffect: 'none' } });
  target.dispatchEvent(e);
  return e;
}

const flush = async () => {
  for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 0));
};
const $ = (s: string) => document.querySelector(s) as HTMLElement | null;

describe('설문 끌어다 놓기', () => {
  beforeEach(async () => {
    setMock(true);
    setMockDelay(0);
    await clearAll();
    replaceState(emptyState());
    document.body.innerHTML = '<div id="app"></div>';
    mountShell(document.getElementById('app')!);
    show('upload');
  });

  it('끌고 들어오면 화면 전체 안내가 보이고, 나가면 사라짐', () => {
    fire('dragenter', document.body);
    const ov = $('#dropOverlay');
    expect(ov?.textContent).toContain('여기에 놓으면 설문을 올립니다');
    expect(ov?.getAttribute('role')).toBe('status');
    fire('dragleave', document.body);
    expect($('#dropOverlay')).toBeNull();
  });

  it('놓는 단추 밖(화면 아무 곳)에 놓아도 업로드되고 안내가 사라짐', async () => {
    fire('dragenter', document.body);
    const e = fire('drop', $('.h2')!, [xlsxFile('설문.xlsx')]);
    expect(e.defaultPrevented).toBe(true);
    expect($('#dropOverlay')).toBeNull();
    await flush();
    expect(state().works.subj.survey?.fileName).toBe('설문.xlsx');
  });

  it('다른 화면에 놓아도 기본 동작(파일 열기)이 막히고 아무것도 올리지 않음', () => {
    update((w) => {
      w.survey = { fileName: 'a.xlsx', table: { sheetName: 's', sheetNames: ['s'], headers: [], rows: [] }, detected: { columns: [], questions: [], students: [], missingIdentity: false }, useQuestions: [], title: '과학', common: false, firstSemester: '' };
    });
    show('cup');
    const over = fire('dragover', document.body);
    const drop = fire('drop', document.body, [xlsxFile('다른.xlsx')]);
    expect(over.defaultPrevented).toBe(true);
    expect(drop.defaultPrevented).toBe(true);
    expect(state().works.subj.survey?.fileName).toBe('a.xlsx');
  });

  it('허용 형식이 아니면 안내 문구', () => {
    fire('drop', document.body, [new File(['x'], '메모.txt')]);
    expect($('[role=alert]')?.textContent).toBe(`${BAD_FILE_MESSAGE} (놓은 파일: 메모.txt)`);
    expect(state().works.club.survey).toBeNull();
  });

  it('여러 파일이면 첫 번째만 쓰고 그렇다고 알림', async () => {
    fire('drop', document.body, [xlsxFile('첫째.xlsx'), xlsxFile('둘째.xlsx')]);
    await flush();
    expect(state().works.subj.survey?.fileName).toBe('첫째.xlsx');
    expect($('.up-note')?.textContent).toBe('파일 2개 가운데 첫 번째(첫째.xlsx)만 올립니다');
  });

  it('설문이 있고 초안이 없으면 놓은 파일로 바로 바꿈', async () => {
    fire('drop', document.body, [xlsxFile('처음.xlsx')]);
    await flush();
    fire('drop', document.body, [xlsxFile('바꿈.xlsx')]);
    await flush();
    expect(state().works.subj.survey?.fileName).toBe('바꿈.xlsx');
  });

  it('초안이 있으면 바로 바꾸지 않고 「초안 지우고 다른 파일」로 확인받음(취소하면 그대로)', async () => {
    fire('drop', document.body, [xlsxFile('처음.xlsx')]);
    await flush();
    update((w) => void (student(w, 0).draft = '초안임.'));
    show('upload');
    fire('drop', document.body, [xlsxFile('바꿈.xlsx')]);
    expect(state().works.subj.survey?.fileName).toBe('처음.xlsx');
    expect($('[data-act="dropConfirm"]')?.textContent).toBe('초안 지우고 다른 파일');
    $('[data-act="dropCancel"]')!.click();
    expect($('[data-act="dropConfirm"]')).toBeNull();
    expect(state().works.subj.survey?.fileName).toBe('처음.xlsx');

    fire('drop', document.body, [xlsxFile('바꿈.xlsx')]);
    $('[data-act="dropConfirm"]')!.click();
    await flush();
    expect(state().works.subj.survey?.fileName).toBe('바꿈.xlsx');
    expect(state().works.subj.students['0']?.draft ?? '').toBe('');
  });

  it('제거된 동아리 탭 전환은 무시하고 과목 응답을 올림', async () => {
    setTab('club');
    show('upload');
    fire('drop', document.body, [xlsxFile('동아리.csv'.replace('.csv', '.xlsx'))]);
    await flush();
    expect(state().works.subj.survey?.fileName).toBe('동아리.xlsx');
    expect(state().works.club.survey).toBeNull();
  });
});
