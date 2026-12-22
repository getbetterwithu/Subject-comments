// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WEB_OLD } from '../../src/homeroom/server/store';

// 브라우저 없이 web/app.js와 web/styles.css의 검토 반영 사항(1·3·4·5·6·7번)을 확인함.

const appJs = readFileSync(join(WEB_OLD, 'app.js'), 'utf8');
const stylesCss = readFileSync(join(WEB_OLD, 'styles.css'), 'utf8');

describe('화면 검토 반영 단위 확인', () => {
  it('1번: #s7AddMemo가 입력 중인 값을 state.memoDraft7에 저장하고 재렌더링 때 복원함', () => {
    expect(appJs).toContain("(state.memoDraft7 && state.memoDraft7.studentId === s.id) ? state.memoDraft7.draftMemo : s.memo.text");
    expect(appJs).toMatch(/var addMemoEl = \$\('#s7AddMemo', host\);[\s\S]*addMemoEl\.addEventListener\('input'/);
    expect(appJs).toMatch(/state\.memoDraft7 = \{ studentId: s\.id, prevMemo: s\.memo\.text, draftMemo: addMemoEl\.value \}/);
  });

  it('3번: 2.5초 요약 갱신이 입력 중(#s7DraftTa·#s7AddMemo·#memo6·#prev6) 전체 다시 그리기를 건너뛰고 검색 포커스를 복원함', () => {
    const start = appJs.indexOf('function syncSummaryPolling()');
    const block = appJs.slice(start, start + 2400).replace(/\r\n/g, '\n');
    expect(block).toContain('var typingIds = { s7DraftTa: 1, s7AddMemo: 1, memo6: 1, prev6: 1, stuSearch6: 1, stuSearch7: 1 };');
    expect(block).toContain("var editingBody = keepId === 's7DraftTa' || keepId === 's7AddMemo' || keepId === 'memo6' || keepId === 'prev6';");
    expect(block).toContain('if (editingBody) {\n              updateChrome();\n              syncSummaryPolling();\n              return;\n            }');
    expect(block).toContain('back.setSelectionRange(keepStart, keepEnd);');
  });

  it('4번: 시트 교체 확인과 설문 문구 검사가 구글 권한 창(googleToken)보다 먼저 실행됨', () => {
    const sheetStart = appJs.indexOf('async function sendSheet(url, replace)');
    const sheetBlock = appJs.slice(sheetStart, sheetStart + 700);
    expect(sheetBlock.indexOf('state.pendingReplace = { kind: \'sheet\', url: url };')).toBeGreaterThan(-1);
    expect(sheetBlock.indexOf('state.pendingReplace = { kind: \'sheet\', url: url };')).toBeLessThan(sheetBlock.indexOf('googleToken('));

    const formStart = appJs.indexOf("var makeBtn = $('#s2MakeForm', host);");
    const formBlock = appJs.slice(formStart, formStart + 1400);
    expect(formBlock.indexOf('hasProblem')).toBeGreaterThan(-1);
    expect(formBlock.indexOf('googleToken(')).toBeGreaterThan(-1);
    expect(formBlock.indexOf('if (hasProblem)')).toBeLessThan(formBlock.indexOf('googleToken('));
  });

  it('5번: OAuth 요청에 include_granted_scopes가 없음', () => {
    expect(appJs).not.toContain('include_granted_scopes');
  });

  it('6번: 7단계 자동 재생성 대상에 고친 글이 있으면 한 줄 안내 문구를 띄움', () => {
    expect(appJs).toContain('var hadEdited = sum.counts7.editedPending > 0;');
    expect(appJs).toContain("state.regenNotice7 = '바뀐 재료로 다시 씁니다. 고친 글은 이전 글로 남습니다.';");
  });

  it('7번: .draft-card p에 overflow-wrap: anywhere가 적용됨', () => {
    expect(stylesCss).toMatch(/\.draft-card p\s*\{[^}]*overflow-wrap:\s*anywhere;/);
  });
});
