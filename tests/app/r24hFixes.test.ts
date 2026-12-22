// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { emptyWork } from '../../src/app/store';
import { lockReason } from '../../src/app/steps.logic';

const ROOT = join(__dirname, '../..');
const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8');

describe('240 화면 확인 1차 결함 고침', () => {
  it('1. 잠긴 단계 이유 글이 칸 폭 안에 맞게 간결하게 줄어듦', () => {
    const w = emptyWork();
    w.survey = {
      title: '과학',
      fileName: 'a.xlsx',
      table: { sheetName: '', sheetNames: [], headers: [], rows: [] },
      detected: { columns: [], questions: [], students: [], missingIdentity: false },
      useQuestions: [],
      common: false,
      firstSemester: '',
    };
    const rPairs = lockReason(w, 'pairs')!;
    const rExpr = lockReason(w, 'expr')!;
    const rTone = lockReason(w, 'toneCheck')!;
    expect(rPairs).toBe('역량 순서를 먼저 확정해 주세요');
    expect(rExpr).toBe('역량 순서를 먼저 확정해 주세요');
    expect(rTone).toBe('역량 순서를 먼저 확정해 주세요');
    w.cup = { candidates: [{ name: '탐구', core: '지식정보처리', example: '' }], play: null, order: [0] };
    expect(lockReason(w, 'toneCheck')).toBe('문장 고르기를 먼저 마쳐 주세요');
  });

  it('2. 단계 상자 잠긴 칸도 2px 테두리를 갖고 이유 글이 줄임표 없이 표시됨', () => {
    const css = read('src/app/styles.studio.css');
    expect(css).toMatch(/\.app \.stage \.step\.step-btn\.lock\s*\{[^}]*border:\s*2px dashed/);
    expect(css).toMatch(/\.app \.stage \.step-btn \.step-why\s*\{[^}]*white-space:\s*normal/);
    expect(css).not.toMatch(/\.app \.stage \.step-btn \.step-why\s*\{[^}]*text-overflow:\s*ellipsis/);
  });

  it('3. 설정 「이 작업」 칸이 appKind()/appDef()에 따라 종합의견 반 정보를 구분 표시함', () => {
    const ts = read('src/app/screens/settings.ts');
    expect(ts).toContain('appDef(kind)');
    expect(ts).toContain('const isHr = kind === \'hr\'');
    expect(ts).toContain('세부능력 및 특기사항 작업의 파일 저장·불러오기·되돌리기는');
  });

  it('4. AI 연결 카드 설명이 비어 있지 않고 카드 아래 안내에 여백이 있음', () => {
    const choice = read('skills/seteuk-studio/scripts/backends/choice.ts');
    expect(choice).toMatch(/codex:[^}]+ready:\s*'바로 쓸 수 있습니다\. [^']+'/);
    expect(choice).toMatch(/claude:[^}]+ready:\s*'바로 쓸 수 있습니다\. [^']+'/);
    const css = read('src/app/styles.studio.css');
    expect(css).toMatch(/\.app \.ai-picker > \.ai-hint\s*\{\s*margin-top:\s*14px;/);
  });

  it('5. 대문(.home)이 작업 목록 화면과 같은 폭·양옆 여백을 가짐', () => {
    const css = read('src/app/screens/home.css');
    expect(css).toMatch(/\.home\s*\{[^}]*max-width:\s*1240px;[^}]*padding:\s*24px 32px 40px;/);
  });

  it('6. 응답 올리기 시트 안내 글 아래에 간격이 있음', () => {
    const ts = read('src/app/screens/upload.ts');
    expect(ts).toMatch(/class="up-hint" style="margin:8px 0 18px"/);
  });
});
