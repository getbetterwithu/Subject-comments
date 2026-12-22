// @vitest-environment node
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// 화면 파일(web/aiGate.js)은 브라우저 없이 판단과 문구만 시험함
// 저장소 맨 위. 옛 화면은 src/homeroom/web-old, 종합의견 코드는 src/homeroom
const root = join(import.meta.dirname, '..', '..');
const web = join(root, 'src', 'homeroom', 'web-old');
const page: { AiGate?: unknown } = {};
runInNewContext(readFileSync(join(web, 'aiGate.js'), 'utf8'), { window: page });
const Gate = page.AiGate as {
  TEXT: Record<string, string>;
  INSTALL_URL: Record<string, string>;
  gateOf(status: unknown): 'ready' | 'checking' | 'none';
  labelOf(state: string): string;
};
const list = (...states: string[]) => ({ chosen: null, list: ['codex', 'claude', 'antigravity'].map((id, i) => ({ id, label: id, state: states[i], hint: '' })) });

describe('AI 먼저 확인하기', () => {
  it('하나라도 쓸 수 있으면 막지 않음', () => {
    expect(Gate.gateOf(list('install', 'ready', 'login'))).toBe('ready');
    expect(Gate.gateOf(list('checking', 'ready', 'checking'))).toBe('ready');
  });
  it('아직 확인 중이면 확인 중, 다 확인했는데 없으면 막음', () => {
    expect(Gate.gateOf(null)).toBe('checking');
    expect(Gate.gateOf({ list: [] })).toBe('checking');
    expect(Gate.gateOf(list('install', 'checking', 'login'))).toBe('checking');
    expect(Gate.gateOf(list('install', 'login', 'install'))).toBe('none');
  });
  it('세 AI마다 상태 이름과 공식 설치 안내 주소가 있음', () => {
    expect([Gate.labelOf('install'), Gate.labelOf('login'), Gate.labelOf('checking')]).toEqual(['설치 필요', '로그인 필요', '확인 중']);
    for (const id of ['codex', 'claude', 'antigravity']) expect(Gate.INSTALL_URL[id]).toMatch(/^https:\/\//);
    expect(Gate.TEXT.title).toBe('AI 프로그램이 하나 있어야 글을 쓸 수 있습니다');
    expect(Gate.TEXT.recheck).toBe('다시 확인');
    expect(Object.values(Gate.TEXT).join(' ')).not.toMatch(/\uACAC\uC8FC|\uAE4C\uB2ED/);
  });
  it('화면은 aiGate.js를 먼저 읽고, 1단계 맨 위에 카드를 그리며, 연결 전에는 새 반을 만들지 않음', () => {
    const html = readFileSync(join(web, 'index.html'), 'utf8');
    expect(html.indexOf('aiGate.js')).toBeGreaterThan(-1);
    expect(html.indexOf('aiGate.js')).toBeLessThan(html.indexOf('src="app.js"'));
    const app = readFileSync(join(web, 'app.js'), 'utf8');
    expect(app).toMatch(/renderActionFeedbackBanner\(\) \+\s*renderAiGateCard\(\)/);
    // 확인 중이던 상태가 풀려 1단계를 다시 그릴 때 입력 중인 칸은 떠난 뒤에 그림
    expect(app).toContain('if (state.step === 1 && aiGate() !== before) redrawStep1Safely();');
    expect(app).toMatch(/if \(needAiFirst\(\)\) return null;\s*var next = Object\.assign\(\{\}, state\.draftSettings, partial\);/);
  });
});

describe('학교급 없음', () => {
  it('AI에 가는 말과 본보기 지시에 학교급을 박지 않음', () => {
    for (const f of ['src/homeroom/ai/tone.ts', 'src/homeroom/verify/messages.ts', 'src/homeroom/server/drafts.ts']) {
      expect(readFileSync(join(root, f), 'utf8')).not.toMatch(/고등학교|중학교/);
    }
  });
});
