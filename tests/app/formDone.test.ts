/** 설문 만든 뒤 칸(두 작성기 공통 부품)과 1단계 화면 모양 규칙 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bindFormDone, formDonePanel, responsesUrlOf, sayNear } from '../../src/app/screens/formDone';

const SRC = join(__dirname, '../../src');

describe('설문 만든 뒤 칸', () => {
  it('응답 보기 주소는 편집 주소의 「응답」 탭이고, 편집 주소가 없으면 설문 번호로 만듦', () => {
    expect(responsesUrlOf('https://docs.google.com/forms/d/F1/edit')).toBe('https://docs.google.com/forms/d/F1/edit#responses');
    expect(responsesUrlOf('https://docs.google.com/forms/d/F1/edit#settings')).toBe('https://docs.google.com/forms/d/F1/edit#responses');
    expect(responsesUrlOf('', 'F 2')).toBe('https://docs.google.com/forms/d/F%202/edit#responses');
    expect(responsesUrlOf('', '')).toBe('');
  });

  it('주소·QR이 바로 보이고, 알림은 누른 단추 바로 옆에 뜸', async () => {
    const host = document.createElement('div');
    const info = { shareUrl: 'https://docs.google.com/forms/d/e/X/viewform', editUrl: 'https://docs.google.com/forms/d/X/edit', title: '생활 설문', subject: '2학년 3반', shareNote: '안내\nhttps://docs.google.com/forms/d/e/X/viewform' };
    host.innerHTML = formDonePanel(info).s;
    document.body.append(host);
    expect((host.querySelector('#fm-url') as HTMLInputElement).value).toBe(info.shareUrl);
    expect(host.querySelector('#fm-qr-box .qr-svg')).not.toBeNull();
    expect(host.textContent).not.toMatch(/지어낸|고치러 가기/);
    const copied: string[] = [];
    bindFormDone(host, () => info, async (t) => void copied.push(t));
    const btn = host.querySelector<HTMLElement>('#fm-copy-url')!;
    btn.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(copied).toEqual([info.shareUrl]);
    expect(btn.nextElementSibling?.textContent).toBe('주소를 복사했습니다.');
    // 실패하면 같은 자리에 빨간 글
    sayNear(btn, '복사하지 못했습니다.', true);
    expect(btn.nextElementSibling?.classList.contains('bad')).toBe(true);
    host.remove();
  });
});

describe('1단계 화면 모양', () => {
  it('설정 표의 .line 규칙이 테두리 칩(.chip.line)을 덮지 않음', () => {
    const css = readFileSync(join(SRC, 'app/styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).not.toMatch(/(^|\n)\.line\s*\{/);
    expect(css).toMatch(/\.line:not\(\.chip\)\s*\{[^}]*min-height: 58px/);
  });

  it('종합의견 1단계 화면은 본문 틀(body)을 붙이고, 정의 없는 class를 쓰지 않음', () => {
    for (const f of ['klass', 'questions', 'survey', 'upload']) {
      // 설명 글(주석)은 빼고 화면에 나가는 코드만 봄
      const ts = readFileSync(join(SRC, `homeroom/screens/${f}.ts`), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      expect(ts, f).toContain("root.classList.add('body')");
      expect(ts, f).not.toMatch(/hr-q\b|hr-class-row|side-stack|작성 시기|다른 학기 글|지어낸/);
    }
  });
  it('233: 종합의견 항목·메모에 다른 학기 글 칸이 없고, 문항 카드에 정의 없는 hr-fixed가 없고, 세특 화면 문구에 「지어낸」이 없음', () => {
    const code = (rel: string) => readFileSync(join(SRC, rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(code('homeroom/screens/items.ts')).not.toMatch(/hrPrev|다른 학기 글|hasPrevTerm|showPrev/);
    expect(code('homeroom/screens/questions.ts')).not.toContain('hr-fixed');
    for (const f of ['start', 'subject', 'pairs', 'toneCheck']) expect(code(`app/screens/${f}.ts`), f).not.toContain('지어낸');
    expect(code('app/copy.ts')).not.toContain('예전 세특');
  });
});
